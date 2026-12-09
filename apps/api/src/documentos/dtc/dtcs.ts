import type {
  AtualizarDtc,
  ConferirDtc,
  Configuracao,
  ConsultaDtc,
  CriarDtc,
  DevolverDtc,
  DocumentoDtc,
  EmitirDtc,
  EncaminharDocumento,
  PaginaDtc,
  PreviaDtc,
  RecolherDocumento,
  ResultadoCopiaEmitido,
  ResultadoTransicaoDtc,
  SituacaoEmissao,
  UltimaDevolucaoDtc,
} from '@sisdoc/contratos';
import { DatabaseError, type Pool } from 'pg';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos, type Acao } from '../../seguranca/permissoes';
import { ProtetorDados } from '../../seguranca/protecao-dados';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import { EscritaDof } from '../escrita-dof';
import { concluir, FalhaComDesfazimento, type Tentativa } from '../resultado-transacao';
import { conferirDtc } from './conferencia-dtc';
import { ConsultasDtc } from './consulta-dtc';
import { copiarEmitidoDtc } from './copia-dtc';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { devolverConferidaDtc } from './devolucao-conferida-dtc';
import { atualizarDtc, criarDtc } from './edicao-dtc';
import { executarEmissaoDtc } from './emissao-dtc';
import { devolverEncaminhamentoDtc, encaminharDtc, recolherEncaminhamentoDtc } from './encaminhamento-dtc';
import { abrirPreviaDtc, obterDtc } from './leitura-dtc';
import { listarDtc } from './lista-dtc';
import { consultarUltimaDevolucaoDtc } from './ultima-devolucao-dtc';

/** Duas emissões concorrentes com a mesma chave: a perdedora relê a emissão já gravada. */
function chaveDeEmissaoRepetida(erro: unknown): boolean {
  return erro instanceof DatabaseError && erro.code === '23505' && erro.constraint === 'emissao_chave_idempotencia_key';
}

/**
 * Fachada da DTC: só ela abre transações. Cada método abre exatamente uma, confirma a sessão com o papel da ação
 * e delega à função da operação; falhas esperadas viram HTTP só depois do commit, para a auditoria da recusa ficar.
 */
export class DtcService {
  private readonly dependencias: DependenciasDtc;

  /** Compõe consultas e escrita com o mesmo protetor; apenas este serviço abre transações e decide transições. */
  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
  ) {
    const protetor = new ProtetorDados(configuracao.chaves);
    this.dependencias = {
      protetor,
      consulta: new ConsultasDtc(protetor, configuracao.processos?.mascaras ?? []),
      escrita: new EscritaDof(protetor),
    };
  }

  /** Abre a transação, confirma a sessão para a ação e converte a tentativa em resposta depois do commit. */
  private async executar<T>(
    sessao: SessaoAutenticada,
    ip: string,
    acao: Acao,
    operacao: (contexto: ContextoOperacaoDtc) => Promise<Tentativa<T>>,
  ): Promise<T> {
    const tentativa = await transacao<Tentativa<T>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos(acao));
      return operacao({ cliente, sessao, ip });
    });
    return concluir(tentativa);
  }

  /** Lista até 50 documentos visíveis, excluindo exclusões pendentes e auditando a consulta. */
  listar(sessao: SessaoAutenticada, ip: string, consulta: ConsultaDtc): Promise<PaginaDtc> {
    return this.executar(sessao, ip, 'consultar_documentos', (contexto) => listarDtc(contexto, consulta));
  }

  /** Recupera revisão salva autorizada e mantém auditoria inclusive quando não encontrada. */
  obter(sessao: SessaoAutenticada, ip: string, id: string): Promise<DocumentoDtc> {
    return this.executar(sessao, ip, 'consultar_documentos', (contexto) => obterDtc(this.dependencias, contexto, id));
  }

  /** Motivo da última devolução, só para participantes e auditado (fatia 5). */
  ultimaDevolucao(sessao: SessaoAutenticada, ip: string, id: string): Promise<UltimaDevolucaoDtc> {
    return this.executar(sessao, ip, 'consultar_documentos', (contexto) =>
      consultarUltimaDevolucaoDtc(this.dependencias, contexto, id),
    );
  }

  /** Valida fonte e processo, calcula e cria rascunho sem conferir ou emitir implicitamente. */
  criar(sessao: SessaoAutenticada, ip: string, dados: CriarDtc): Promise<DocumentoDtc> {
    return this.executar(sessao, ip, 'criar_rascunho', (contexto) => criarDtc(this.dependencias, contexto, dados));
  }

  /** Trava a revisão autorizada, recalcula pela admissão atual e audita alterações com motivo. */
  atualizar(sessao: SessaoAutenticada, ip: string, id: string, dados: AtualizarDtc): Promise<DocumentoDtc> {
    return this.executar(sessao, ip, 'editar_rascunho', (contexto) =>
      atualizarDtc(this.dependencias, contexto, id, dados),
    );
  }

  /** Lê revisão e fonte sob locks compartilhados e entrega prova usada na conferência/emissão. */
  previa(sessao: SessaoAutenticada, ip: string, id: string): Promise<PreviaDtc> {
    return this.executar(sessao, ip, 'consultar_documentos', (contexto) =>
      abrirPreviaDtc(this.dependencias, contexto, id),
    );
  }

  /** Confere somente revisão e fonte correspondentes à prévia, registrando prova da nova revisão. */
  conferir(sessao: SessaoAutenticada, ip: string, id: string, dados: ConferirDtc): Promise<ResultadoTransicaoDtc> {
    return this.executar(sessao, ip, 'conferir', (contexto) => conferirDtc(this.dependencias, contexto, id, dados));
  }

  /** Devolve conferido a rascunho com motivo cifrado, limpando conferência atual sem apagar seu histórico. */
  devolver(sessao: SessaoAutenticada, ip: string, id: string, dados: DevolverDtc): Promise<ResultadoTransicaoDtc> {
    return this.executar(sessao, ip, 'receber_encaminhamento', (contexto) =>
      devolverConferidaDtc(this.dependencias, contexto, id, dados),
    );
  }

  /** Emite com aprovação formal, fonte conferida, número e snapshot atômicos; repetições não duplicam emissão. */
  async emitir(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    chave: string,
    dados: EmitirDtc,
  ): Promise<SituacaoEmissao> {
    /** Executa tentativa completa; só conflito na chave única permite nova leitura idempotente. */
    const tentar = (): Promise<SituacaoEmissao> =>
      this.executar(sessao, ip, 'emitir', (contexto) =>
        executarEmissaoDtc(this.dependencias, contexto, id, chave, dados),
      );
    try {
      return await tentar();
    } catch (erro) {
      // A transação já foi desfeita; a recusa chega ao operador com a mensagem dela (409), não como erro interno.
      if (erro instanceof FalhaComDesfazimento) return concluir({ falha: erro.falha });
      if (chaveDeEmissaoRepetida(erro)) return tentar();
      throw erro;
    }
  }

  /** Encaminha a DTC em rascunho do próprio autor a um coordenador ativo (fatia 3). */
  encaminhar(sessao: SessaoAutenticada, ip: string, id: string, dados: EncaminharDocumento): Promise<DocumentoDtc> {
    return this.executar(sessao, ip, 'editar_rascunho', (contexto) =>
      encaminharDtc(this.dependencias, contexto, id, dados),
    );
  }

  /** Retira o encaminhamento ativo (autor ou quem encaminhou), com motivo cifrado e auditoria. */
  recolher(sessao: SessaoAutenticada, ip: string, id: string, dados: RecolherDocumento): Promise<DocumentoDtc> {
    return this.executar(sessao, ip, 'editar_rascunho', (contexto) =>
      recolherEncaminhamentoDtc(this.dependencias, contexto, id, dados),
    );
  }

  /** O destinatário devolve ao autor a DTC encaminhada a ele, com motivo cifrado e auditoria. */
  devolverEncaminhamento(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: RecolherDocumento,
  ): Promise<DocumentoDtc> {
    return this.executar(sessao, ip, 'receber_encaminhamento', (contexto) =>
      devolverEncaminhamentoDtc(this.dependencias, contexto, id, dados),
    );
  }

  /** Cria novo pedido a partir de snapshot oficial, recalculando e exigindo novo processo e confirmação. */
  copiar(sessao: SessaoAutenticada, ip: string, documentoId: string): Promise<ResultadoCopiaEmitido> {
    return this.executar(sessao, ip, 'criar_rascunho', (contexto) =>
      copiarEmitidoDtc(this.dependencias, contexto, documentoId),
    );
  }
}
