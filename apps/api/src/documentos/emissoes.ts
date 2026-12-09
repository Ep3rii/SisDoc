import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import {
  historicoEmissoesSchema,
  interpretarNumeroEmissao,
  type CancelarEmitido,
  type Configuracao,
  type ConsultaEmissoes,
  type ConsultaHistorico,
  type HistoricoEmissoes,
  type PaginaEmissoes,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { transacao } from '../banco';
import { dataEmSaoPaulo } from '../data';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { ArmazenamentoPdf } from './armazenamento-pdf';
import { buscarPaginaEmissoes, filtrosUsados, tiposDaBusca } from './busca-emissoes';
import { nomePdf } from './nome-pdf';
import { concluir, type Falha, type Tentativa } from './resultado-transacao';
import {
  apresentarSituacao,
  consultarSituacaoEmissao,
  consultaSituacao,
  itemHistorico,
  podeConsultarTodas,
  podeVerEmissao,
  tiposPorGrupo,
  type LinhaSituacao,
} from './situacao-emissao';
import { decifrarSnapshotEmissao } from './snapshot-emissao';

export { conferenciaLiteral, consultarSituacaoEmissao } from './situacao-emissao';

export type PdfEmissao = { nome: string; conteudo: Buffer };
type LinhaPdf = LinhaSituacao & { snapshot_cifrado: Buffer };

// O nome é o único campo do snapshot usado aqui; vale para DOF e DTC.
const nomeSnapshotSchema = z.looseObject({ nome: z.string().min(1) });

/** Cliente da transação, sessão, IP e o alvo auditado (a emissão no PDF, o documento no cancelamento). */
type AlvoRecusa = { cliente: PoolClient; sessao: SessaoAutenticada; ip: string; id: string };

/** Recusa do download auditada na emissão; a ausência vai sem pessoa, para não revelar a quem ela pertence. */
async function recusarPdf(
  alvo: AlvoRecusa,
  acao: 'pdf_nao_encontrado' | 'pdf_indisponivel' | 'pdf_integridade_falhou',
  pessoaId: string | null,
  falha: Falha,
): Promise<{ falha: Falha }> {
  await auditarConsultaFuncional(alvo.cliente, alvo.sessao, acao, 'emissao', alvo.id, pessoaId, alvo.ip);
  return { falha };
}

async function recusarCancelamento(
  alvo: AlvoRecusa,
  acao: 'cancelamento_emitido_nao_encontrado' | 'cancelamento_emitido_recusado',
  pessoaId: string | null,
  falha: Falha,
): Promise<{ falha: Falha }> {
  await auditarConsultaFuncional(alvo.cliente, alvo.sessao, acao, 'documento', alvo.id, pessoaId, alvo.ip);
  return { falha };
}

export class EmissoesService {
  private readonly protetor: ProtetorDados;
  private readonly armazenamento: ArmazenamentoPdf | null;

  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
  ) {
    this.protetor = new ProtetorDados(configuracao.chaves);
    const diretorio = configuracao.pdf?.diretorio;
    this.armazenamento = diretorio ? new ArmazenamentoPdf(diretorio) : null;
  }

  private nomeDoSnapshot(emissaoId: string, cifrado: Buffer): string {
    return nomeSnapshotSchema.parse(decifrarSnapshotEmissao(this.protetor, emissaoId, cifrado)).nome;
  }

  async situacao(sessao: SessaoAutenticada, ip: string, id: string): Promise<SituacaoEmissao> {
    const tentativa = await transacao<Tentativa<SituacaoEmissao>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_emissoes'));
      const consulta = await cliente.query<LinhaSituacao>(`${consultaSituacao} WHERE e.id = $1`, [id]);
      const linha = consulta.rows[0];
      const visivel =
        linha && (podeVerEmissao(sessao, linha) || perfilPermiteAcao(sessao.usuario.papel, 'cancelar_emitido'));
      if (!linha || !visivel) {
        await auditarConsultaFuncional(cliente, sessao, 'emissao_nao_encontrada', 'emissao', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Emissão não encontrada.' } };
      }
      await auditarConsultaFuncional(cliente, sessao, 'emissao_consultada', 'emissao', id, linha.pessoa_id, ip);
      return { valor: apresentarSituacao(linha) };
    });
    return concluir(tentativa);
  }

  async pdf(sessao: SessaoAutenticada, ip: string, id: string): Promise<PdfEmissao> {
    if (!this.armazenamento) {
      throw new ServiceUnavailableException(
        'O diretório de PDFs não está configurado. Solicite a verificação da instalação.',
      );
    }
    const armazenamento = this.armazenamento;
    const tentativa = await transacao<Tentativa<PdfEmissao>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_emissoes'));
      const consulta = await cliente.query<LinhaPdf>(
        `
        ${consultaSituacao.replace('SELECT e.id,', 'SELECT e.snapshot_cifrado, e.id,')} WHERE e.id = $1
      `,
        [id],
      );
      const linha = consulta.rows[0];
      const recusa = { cliente, sessao, ip, id };
      if (!linha || !podeVerEmissao(sessao, linha)) {
        return recusarPdf(recusa, 'pdf_nao_encontrado', null, {
          tipo: 'nao_encontrado',
          mensagem: 'Emissão não encontrada.',
        });
      }
      if (linha.pdf_status !== 'concluido' || !linha.artefato_id || !linha.sha256) {
        return recusarPdf(recusa, 'pdf_indisponivel', linha.pessoa_id, {
          tipo: 'conflito',
          mensagem: 'O PDF ainda não está disponível. Aguarde a geração e tente novamente.',
        });
      }
      // Lock compartilhado do documento: a exclusão administrativa não remove o arquivo durante a leitura.
      await cliente.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [linha.documento_id]);
      const nome = await this.nomeComColisao(cliente, linha);
      let conteudo: Buffer;
      try {
        conteudo = await armazenamento.ler(linha.artefato_id, linha.sha256.toString('hex'));
      } catch {
        return recusarPdf(recusa, 'pdf_integridade_falhou', linha.pessoa_id, {
          tipo: 'conflito',
          mensagem:
            'O arquivo PDF armazenado não pôde ser validado. Solicite ao administrador a verificação de integridade.',
        });
      }
      await auditarConsultaFuncional(cliente, sessao, 'pdf_baixado', 'emissao', id, linha.pessoa_id, ip);
      return { valor: { nome, conteudo } };
    });
    return concluir(tentativa);
  }

  /**
   * Nome do arquivo com o número de colisão: as emissões oficiais anteriores do mesmo tipo e do mesmo dia (São
   * Paulo) cujo nome-base coincide, mais um.
   */
  private async nomeComColisao(cliente: PoolClient, linha: LinhaPdf): Promise<string> {
    const nome = this.nomeDoSnapshot(linha.id, linha.snapshot_cifrado);
    const mesmoDia = await cliente.query<{ id: string; snapshot_cifrado: Buffer }>(
      `
        SELECT e.id, e.snapshot_cifrado FROM documentos.emissao e
        JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
        WHERE e.tipo = $1 AND (e.emitido_em AT TIME ZONE 'America/Sao_Paulo')::date = $2::date
          AND (e.emitido_em, e.id) < (SELECT r.emitido_em, r.id FROM documentos.emissao r WHERE r.id = $3)
      `,
      [linha.tipo, dataEmSaoPaulo(linha.emitido_em), linha.id],
    );
    const base = nomePdf({ nome, tipo: linha.tipo, emitidoEm: linha.emitido_em, colisao: 1 });
    const anteriores = mesmoDia.rows.filter(
      (outra) =>
        nomePdf({
          nome: this.nomeDoSnapshot(outra.id, outra.snapshot_cifrado),
          tipo: linha.tipo,
          emitidoEm: linha.emitido_em,
          colisao: 1,
        }) === base,
    ).length;
    return nomePdf({ nome, tipo: linha.tipo, emitidoEm: linha.emitido_em, colisao: anteriores + 1 });
  }

  async historico(sessao: SessaoAutenticada, ip: string, consulta: ConsultaHistorico): Promise<HistoricoEmissoes> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_emissoes'));
      const todos = consulta.escopo === 'todos';
      // Mesma frase da busca, mas 400 e dentro da transação: o contrato antigo desta rota.
      if (todos && !podeConsultarTodas(sessao.usuario.papel)) {
        throw new BadRequestException('Seu perfil consulta apenas as próprias emissões.');
      }
      const linhas = await cliente.query<LinhaSituacao>(
        `
        ${consultaSituacao}
        WHERE e.tipo = ANY($1::text[]) AND ($2::boolean OR d.criado_por = $3 OR e.emitido_por = $3)
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
        ORDER BY e.emitido_em DESC, e.id DESC LIMIT $4
      `,
        [tiposPorGrupo[consulta.tipo], todos, sessao.usuario.id, todos ? 50 : 5],
      );
      await auditarConsultaFuncional(
        cliente,
        sessao,
        todos ? 'historico_geral_consultado' : 'historico_consultado',
        'emissao',
        null,
        null,
        ip,
      );
      const itens = linhas.rows.map((linha) => itemHistorico(sessao, linha));
      return historicoEmissoesSchema.parse({ grupo: consulta.tipo, escopo: consulta.escopo, itens });
    });
  }

  /**
   * `GET /emissoes` (fatia 9; contracts/emitidos-busca.md; R7): busca paginada por cursor (`emitido_em DESC, id DESC`)
   * no escopo do perfil, por número, nome atual, CPF, matrícula, período (dias de São Paulo, limites sargáveis), tipo e
   * situação. A auditoria guarda só os nomes dos filtros usados, nunca os valores.
   */
  async buscar(sessao: SessaoAutenticada, ip: string, consulta: ConsultaEmissoes): Promise<PaginaEmissoes> {
    const todos = consulta.escopo === 'todos';
    if (todos && !podeConsultarTodas(sessao.usuario.papel)) {
      throw new ForbiddenException('Seu perfil consulta apenas as próprias emissões.');
    }
    const numero = consulta.numero ? interpretarNumeroEmissao(consulta.numero) : null;
    const pedido = { consulta, todos, numero, tipos: tiposDaBusca(consulta, numero), filtros: filtrosUsados(consulta) };
    const tentativa = await transacao<Tentativa<PaginaEmissoes>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_emissoes'));
      return buscarPaginaEmissoes(cliente, { sessao, ip, protetor: this.protetor }, pedido);
    });
    return concluir(tentativa);
  }

  async cancelar(
    sessao: SessaoAutenticada,
    ip: string,
    documentoId: string,
    dados: CancelarEmitido,
  ): Promise<SituacaoEmissao> {
    const tentativa = await transacao<Tentativa<SituacaoEmissao>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('cancelar_emitido'));
      const documento = await cliente.query<{ status: string; pessoa_id: string; emissao_id: string | null }>(
        `
        SELECT d.status, d.pessoa_id, a.emissao_id FROM documentos.documento d
        LEFT JOIN documentos.emissao e ON e.documento_id = d.id
        LEFT JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
        WHERE d.id = $1 FOR UPDATE OF d
      `,
        [documentoId],
      );
      const linha = documento.rows[0];
      const recusa = { cliente, sessao, ip, id: documentoId };
      if (!linha || !linha.emissao_id) {
        return recusarCancelamento(recusa, 'cancelamento_emitido_nao_encontrado', null, {
          tipo: 'nao_encontrado',
          mensagem: 'Documento emitido não encontrado.',
        });
      }
      if (linha.status !== 'emitido') {
        return recusarCancelamento(recusa, 'cancelamento_emitido_recusado', linha.pessoa_id, {
          tipo: 'conflito',
          mensagem: 'O documento já está cancelado.',
        });
      }
      const atualizado = await cliente.query(
        `
        UPDATE documentos.documento SET status = 'cancelado', cancelado_por = $2, cancelado_em = now(),
          motivo_cancelamento_cifrado = $3, atualizado_por = $2, atualizado_em = now()
        WHERE id = $1 AND status = 'emitido'
      `,
        [documentoId, sessao.usuario.id, this.cifrarMotivoCancelamento(documentoId, dados.motivo)],
      );
      if (atualizado.rowCount !== 1) throw new Error('O cancelamento do documento emitido não pôde ser registrado.');
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'documento_emitido_cancelado',
        'documento',
        documentoId,
        linha.pessoa_id,
        ip,
      );
      return { valor: await consultarSituacaoEmissao(cliente, linha.emissao_id) };
    });
    return concluir(tentativa);
  }

  private cifrarMotivoCancelamento(documentoId: string, motivo: string): Buffer {
    return this.protetor.cifrar(Buffer.from(motivo, 'utf8'), {
      schema: 'documentos',
      tabela: 'documento',
      registroId: documentoId,
      campo: 'motivo_cancelamento_cifrado',
    });
  }
}

/** Bloqueio comum DOF/DTC: aprovação formal de regra e modelo é obrigatória. */
export const MENSAGEM_SEM_APROVACAO =
  'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.';
