// Importação da base de 18 tabelas pela tela (spec 003, contracts/importacoes-api.md, seções 1 a 3, 5 e 6):
// recebe o ZIP em fluxo, confere o diretório central, cria a carga e entrega a conferência ao processo filho.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { NotFoundException } from '@nestjs/common';
import type {
  CargaBaseDetalhe,
  Configuracao,
  ConfiguracaoImportacao,
  PaginaImportacoes,
  RespostaAcaoImportacao,
  RespostaEnvioImportacao,
  SituacaoCargaBase,
} from '@sisdoc/contratos';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../../banco';
import { dataEmSaoPaulo } from '../../data';
import { ProblemaComDados } from '../../problemas';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import { acaoImportacao, auditarImportacao } from './auditoria-importacao';
import { detalharImportacao, listarImportacoes } from './consulta-importacoes';
import { pedirCancelamento } from './execucao/cancelamento-carga';
import { cargaAtiva } from './execucao/exclusividade-carga';
import type { OrquestradorImportacao } from './execucao/orquestrador-importacao';
import { descartarCarga } from './execucao/transicoes-carga';
import { motivoRecusa } from './leitura/recusa-pacote';
import { esvaziarPreparo } from './preparo/limpeza-preparo';
import { abrirCarga } from './recebimento/abertura-carga';
import { conferirCabecalhosPacote, receberPacote } from './recebimento/corpo-fluxo';

export type Solicitante = { sessao: SessaoAutenticada; ip: string };

export class ImportacoesService {
  constructor(
    private readonly banco: Pool,
    private readonly configuracao: Configuracao,
    private readonly orquestrador: OrquestradorImportacao,
    private readonly agora: () => Date = () => new Date(),
  ) {}

  private confirmar(cliente: PoolClient, sessao: SessaoAutenticada) {
    return confirmarSessao(cliente, sessao, papeisPermitidos('administrar_importacao'));
  }

  /** Bloco `importacao` presente e liberado (R22); senão 403 com o motivo. */
  private liberada(): ConfiguracaoImportacao {
    const importacao = this.configuracao.importacao;
    if (!importacao)
      throw new ProblemaComDados(403, 'A importação da base não está configurada.', { motivo: 'nao_configurada' });
    if (!importacao.base18Liberada)
      throw new ProblemaComDados(403, 'A importação da base ainda não foi liberada.', { motivo: 'nao_liberada' });
    return importacao;
  }

  private async exigirSemCargaAtiva(cliente: PoolClient | Pool): Promise<void> {
    const ativa = await cargaAtiva(cliente);
    if (ativa) throw new ProblemaComDados(409, 'Outra importação está em andamento.', { ...ativa });
  }

  async enviar(
    quem: Solicitante,
    req: IncomingMessage,
    dataCorte: string | undefined,
  ): Promise<RespostaEnvioImportacao> {
    const importacao = this.liberada();
    conferirCabecalhosPacote(req);
    await transacao(this.banco, (cliente) => this.confirmar(cliente, quem.sessao));
    await this.exigirSemCargaAtiva(this.banco);
    const id = randomUUID();
    const recebido = await receberPacote(req, importacao.diretorioPacotes, id);
    const envio = { id, usuarioId: quem.sessao.usuario.id, recebido, dataCorte, hoje: dataEmSaoPaulo(this.agora()) };
    const abertura = await abrirCarga(this.banco, envio, (cliente, pacote) =>
      auditarImportacao(cliente, quem, acaoImportacao.enviada, id, {
        bytes: recebido.bytes,
        sha256: recebido.sha256,
        manifesto: pacote.manifesto,
      }),
    );
    if (abertura.tipo === 'ocupada')
      throw new ProblemaComDados(409, 'Outra importação está em andamento.', { ...abertura.ativa });
    if (abertura.tipo === 'recusada') {
      if (abertura.registrada)
        await auditarImportacao(this.banco, quem, acaoImportacao.recusada, id, { regra: abertura.recusa.regra });
      throw new ProblemaComDados(422, motivoRecusa(abertura.recusa), {
        regra: abertura.recusa.regra,
        arquivo: abertura.recusa.arquivo,
      });
    }
    this.orquestrador.iniciar(id, 'conferir');
    return { id, situacao: 'conferindo' as const };
  }

  async listar(
    quem: Solicitante,
    consulta: { limite: number; cursor?: string; situacao?: SituacaoCargaBase },
  ): Promise<PaginaImportacoes> {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, quem.sessao);
      const pagina = await listarImportacoes(cliente, consulta);
      await auditarImportacao(cliente, quem, acaoImportacao.consultadas, null, {});
      return pagina;
    });
  }

  async detalhar(quem: Solicitante, id: string): Promise<CargaBaseDetalhe> {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, quem.sessao);
      const detalhe = await detalharImportacao(cliente, id);
      if (!detalhe) throw new NotFoundException('Importação não encontrada.');
      return detalhe;
    });
  }

  /** Conferência: descartada pelo processo ao fim do lote em curso (FR-044). Gravação: entra na fatia 5. */
  async cancelar(quem: Solicitante, id: string): Promise<RespostaAcaoImportacao> {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, quem.sessao);
      const situacao = await pedirCancelamento(cliente, id, quem.sessao.usuario.id);
      if (situacao === null) await this.recusarAcao(cliente, id, 'Só a conferência em andamento pode ser cancelada.');
      await auditarImportacao(cliente, quem, acaoImportacao.cancelada, id, {});
      return { id, situacao: situacao as SituacaoCargaBase };
    });
  }

  /** Só a conferência `conferida`: vira `descartada` e o preparo é esvaziado (FR-067). */
  async descartar(quem: Solicitante, id: string): Promise<RespostaAcaoImportacao> {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, quem.sessao);
      if (!(await descartarCarga(cliente, id, 'cancelada', ['conferida'])))
        await this.recusarAcao(cliente, id, 'Só a conferência concluída pode ser descartada.');
      await esvaziarPreparo(cliente);
      await auditarImportacao(cliente, quem, acaoImportacao.descartada, id, {});
      return { id, situacao: 'descartada' as const };
    });
  }

  /** 404 se a carga não existe; 409 com a situação atual se existe em outra situação. */
  private async recusarAcao(cliente: PoolClient, id: string, mensagem: string): Promise<never> {
    const atual = await cliente.query<{ situacao: string }>('SELECT situacao FROM importacao.carga WHERE id = $1', [
      id,
    ]);
    if (atual.rows.length === 0) throw new NotFoundException('Importação não encontrada.');
    throw new ProblemaComDados(409, mensagem, { id, situacao: atual.rows[0].situacao });
  }
}
