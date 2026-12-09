import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { ArmazenamentoPdf } from './armazenamento-pdf';
import { decifrarSnapshotEmissao } from './snapshot-emissao';

export type TipoEmissao = 'DOF' | 'DTC_IPAM' | 'DTC_COMISSIONADO' | 'DTC_INSS';
export type RenderizadorEmissao = (
  snapshot: unknown,
  contexto: { documentoId: string; emissaoId: string },
) => Promise<Buffer>;
export type RenderizadoresEmissao = Partial<Record<TipoEmissao, RenderizadorEmissao>>;
type Armazenar = Pick<ArmazenamentoPdf, 'gravar'>;
type Trabalho = {
  id: string;
  emissaoId: string;
  documentoId: string;
  tipo: TipoEmissao;
  snapshotCifrado: Buffer;
  posse: string;
};
export type ResultadoProcessamentoEmissao =
  | { estado: 'sem_trabalho' }
  | { estado: 'posse_perdida'; jobId: string; emissaoId: string }
  | { estado: 'falhou'; jobId: string; emissaoId: string }
  | { estado: 'concluido'; jobId: string; emissaoId: string; artefatoId: string };

export const MAXIMO_TENTATIVAS_PDF = 5;
const erroSanitizado = 'Falha ao gerar ou gravar o PDF da emissão; nova tentativa automática com o mesmo número.';
const erroTentativasEsgotadas =
  'O processamento do PDF excedeu o tempo repetidamente; tentativas automáticas encerradas.';

type LinhaTrabalho = {
  id: string;
  emissao_id: string;
  documento_id: string;
  tipo: TipoEmissao;
  snapshot_cifrado: Buffer;
  status: 'pendente' | 'processando';
  posse: string | null;
  posse_expira_em: Date | null;
};
/** Estado do advisory lock de sessão, compartilhado entre o processamento e a liberação no finally. */
type EstadoTrava = { obtida: boolean; falha: unknown };

// Posse expirada sem tentativas restantes: encerra como falha em vez de reivindicar sem fim.
// O gatilho job_pdf_exclusao_pendente recusa alterar jobs de documento em exclusão: ficam de fora.
const SQL_ENCERRAR_POSSES_ESGOTADAS = `
        UPDATE documentos.job_pdf j SET status = 'falhou', posse = NULL, posse_expira_em = NULL,
          erro_sanitizado = $2, atualizado_em = clock_timestamp()
        FROM documentos.emissao e
        WHERE e.id = j.emissao_id AND j.status = 'processando'
          AND j.posse_expira_em <= clock_timestamp() AND j.tentativas >= $1
          AND NOT EXISTS (
            SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = e.documento_id AND x.status = 'pendente'
          )
      `;
const SQL_PROXIMO_TRABALHO_PDF = `
        SELECT j.id, j.emissao_id, e.documento_id, e.tipo, e.snapshot_cifrado, j.status, j.posse, j.posse_expira_em
        FROM documentos.job_pdf j
        JOIN documentos.emissao e ON e.id = j.emissao_id
        JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
        JOIN documentos.documento d ON d.id = e.documento_id
        WHERE e.tipo = ANY($1::text[]) AND d.status IN ('emitido', 'cancelado')
          AND (j.status = 'pendente' OR
            (j.status = 'processando' AND (j.posse IS NULL OR j.posse_expira_em <= clock_timestamp())))
          -- Documento com exclusão administrativa pendente não é renderizado (o job seria só "posse perdida").
          AND NOT EXISTS (
            SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = d.id AND x.status = 'pendente'
          )
        ORDER BY j.criado_em, j.id
        FOR UPDATE OF j SKIP LOCKED LIMIT 1
      `;
const SQL_REIVINDICAR_TRABALHO = `
        UPDATE documentos.job_pdf SET status = 'processando', tentativas = tentativas + 1,
          erro_sanitizado = NULL, posse = $2, posse_expira_em = clock_timestamp() + $3::bigint * interval '1 millisecond',
          atualizado_em = clock_timestamp()
        WHERE id = $1
      `;
const SQL_TRABALHO_ELEGIVEL = `
          SELECT 1
          FROM documentos.documento d
          JOIN documentos.emissao e ON e.documento_id = d.id
          JOIN documentos.job_pdf j ON j.emissao_id = e.id
          WHERE d.id = $1 AND e.id = $2 AND j.id = $3
            AND j.status = 'processando' AND j.posse = $4
            AND NOT EXISTS (
              SELECT 1 FROM documentos.exclusao_documento x
              WHERE x.documento_id = d.id AND x.status = 'pendente'
            )
        `;

// Processa apenas emissões oficiais (com aprovação formal vinculada); jobs provisórios ficam fora deste worker.
export class ProcessadorPdfEmissao {
  constructor(
    private readonly banco: Pool,
    private readonly protetor: ProtetorDados,
    private readonly armazenamento: Armazenar,
    private readonly renderizadores: RenderizadoresEmissao,
    private readonly duracaoPosseMs: number,
  ) {
    if (!Number.isSafeInteger(duracaoPosseMs) || duracaoPosseMs < 1 || duracaoPosseMs > 2147483647) {
      throw new Error('A duração da posse do job de PDF é inválida.');
    }
  }

  private tipos(): TipoEmissao[] {
    return (Object.keys(this.renderizadores) as TipoEmissao[]).filter((tipo) => this.renderizadores[tipo]);
  }

  async reagendarFalhos(): Promise<number> {
    const tipos = this.tipos();
    if (tipos.length === 0) return 0;
    return transacao(this.banco, async (cliente) => {
      const atualizado = await cliente.query(
        `
        UPDATE documentos.job_pdf j SET status = 'pendente', atualizado_em = clock_timestamp()
        FROM documentos.emissao e, documentos.emissao_aprovacao a
        WHERE e.id = j.emissao_id AND a.emissao_id = e.id AND e.tipo = ANY($1::text[])
          AND j.status = 'falhou' AND j.tentativas < $2 AND j.posse IS NULL
          AND NOT EXISTS (SELECT 1 FROM documentos.artefato_pdf p WHERE p.job_id = j.id)
          AND j.atualizado_em <= clock_timestamp() - (least(j.tentativas, 5) * interval '2 seconds')
      `,
        [tipos, MAXIMO_TENTATIVAS_PDF],
      );
      return atualizado.rowCount ?? 0;
    });
  }

  private async reivindicar(): Promise<Trabalho | null> {
    const tipos = this.tipos();
    if (tipos.length === 0) return null;
    return transacao(this.banco, async (cliente) => {
      await cliente.query(SQL_ENCERRAR_POSSES_ESGOTADAS, [MAXIMO_TENTATIVAS_PDF, erroTentativasEsgotadas]);
      const consulta = await cliente.query<LinhaTrabalho>(SQL_PROXIMO_TRABALHO_PDF, [tipos]);
      const linha = consulta.rows[0];
      if (!linha) return null;
      const posse = randomUUID();
      const atualizacao = await cliente.query(SQL_REIVINDICAR_TRABALHO, [linha.id, posse, this.duracaoPosseMs]);
      if (atualizacao.rowCount !== 1) throw new Error('O job de PDF não pôde ser reivindicado.');
      return {
        id: linha.id,
        emissaoId: linha.emissao_id,
        documentoId: linha.documento_id,
        tipo: linha.tipo,
        snapshotCifrado: linha.snapshot_cifrado,
        posse,
      };
    });
  }

  private async concluir(trabalho: Trabalho, caminho: string, sha256: string): Promise<boolean> {
    return transacao(this.banco, async (cliente) => {
      const posse = await cliente.query(
        `
        SELECT 1 FROM documentos.job_pdf
        WHERE id = $1 AND emissao_id = $2 AND status = 'processando' AND posse = $3
          AND posse_expira_em > clock_timestamp()
        FOR UPDATE
      `,
        [trabalho.id, trabalho.emissaoId, trabalho.posse],
      );
      if (posse.rowCount !== 1) return false;
      await cliente.query(
        `
        INSERT INTO documentos.artefato_pdf (id, emissao_id, job_id, caminho_relativo, sha256)
        VALUES ($1, $2, $3, $4, $5)
      `,
        [trabalho.posse, trabalho.emissaoId, trabalho.id, caminho, Buffer.from(sha256, 'hex')],
      );
      const atualizado = await cliente.query(
        `
        UPDATE documentos.job_pdf SET status = 'concluido', posse = NULL, posse_expira_em = NULL,
          erro_sanitizado = NULL, atualizado_em = clock_timestamp() WHERE id = $1
      `,
        [trabalho.id],
      );
      if (atualizado.rowCount !== 1) throw new Error('O job de PDF não pôde ser concluído.');
      return true;
    });
  }

  private async falhar(trabalho: Trabalho): Promise<boolean> {
    return transacao(this.banco, async (cliente) => {
      const atualizado = await cliente.query(
        `
        UPDATE documentos.job_pdf SET status = 'falhou', posse = NULL, posse_expira_em = NULL,
          erro_sanitizado = $4, atualizado_em = clock_timestamp()
        WHERE id = $1 AND emissao_id = $2 AND status = 'processando' AND posse = $3
          AND posse_expira_em > clock_timestamp()
      `,
        [trabalho.id, trabalho.emissaoId, trabalho.posse, erroSanitizado],
      );
      return atualizado.rowCount === 1;
    });
  }

  /**
   * O advisory lock de sessão (compartilhado por documento) impede a exclusão administrativa durante a renderização.
   * A liberação fica num finally à parte: um erro ao desbloquear substitui o resultado, somado à falha se houve.
   */
  async processarUm(): Promise<ResultadoProcessamentoEmissao> {
    const trabalho = await this.reivindicar();
    if (!trabalho) return { estado: 'sem_trabalho' };
    const trava = await this.banco.connect();
    const estado: EstadoTrava = { obtida: false, falha: undefined };
    let resultado: ResultadoProcessamentoEmissao;
    try {
      resultado = await this.processarComTrava(trabalho, trava, estado);
    } finally {
      await this.liberarTrava(trava, trabalho, estado);
    }
    return resultado;
  }

  private async processarComTrava(
    trabalho: Trabalho,
    trava: PoolClient,
    estado: EstadoTrava,
  ): Promise<ResultadoProcessamentoEmissao> {
    try {
      await trava.query('SELECT pg_advisory_lock_shared(hashtextextended($1, 0))', [trabalho.documentoId]);
      estado.obtida = true;
      if (!(await this.confirmarElegibilidade(trabalho))) {
        return { estado: 'posse_perdida', jobId: trabalho.id, emissaoId: trabalho.emissaoId };
      }
      return await this.renderizarEGravar(trabalho);
    } catch (erro) {
      // Registrada antes de falhar(): se o desbloqueio também falhar, as duas falhas são relatadas juntas.
      estado.falha = erro;
      return this.registrarFalha(trabalho, erro);
    }
  }

  /** Já com o lock, confirma que o job continua nosso e que o documento não entrou em exclusão. */
  private confirmarElegibilidade(trabalho: Trabalho): Promise<boolean> {
    return transacao(this.banco, async (cliente) => {
      const consulta = await cliente.query(SQL_TRABALHO_ELEGIVEL, [
        trabalho.documentoId,
        trabalho.emissaoId,
        trabalho.id,
        trabalho.posse,
      ]);
      return consulta.rowCount === 1;
    });
  }

  private async renderizarEGravar(trabalho: Trabalho): Promise<ResultadoProcessamentoEmissao> {
    const renderizar = this.renderizadores[trabalho.tipo];
    if (!renderizar) throw new Error('Tipo de documento sem template de emissão.');
    const snapshot = decifrarSnapshotEmissao(this.protetor, trabalho.emissaoId, trabalho.snapshotCifrado);
    const pdf = await renderizar(snapshot, { documentoId: trabalho.documentoId, emissaoId: trabalho.emissaoId });
    const arquivo = await this.armazenamento.gravar(trabalho.posse, pdf);
    if (arquivo.caminhoRelativo !== `${trabalho.posse}.pdf` || !/^[0-9a-f]{64}$/.test(arquivo.sha256)) {
      throw new Error('Os metadados do artefato de PDF são inválidos.');
    }
    if (!(await this.concluir(trabalho, arquivo.caminhoRelativo, arquivo.sha256))) {
      return { estado: 'posse_perdida', jobId: trabalho.id, emissaoId: trabalho.emissaoId };
    }
    return { estado: 'concluido', jobId: trabalho.id, emissaoId: trabalho.emissaoId, artefatoId: trabalho.posse };
  }

  private async registrarFalha(trabalho: Trabalho, erro: unknown): Promise<ResultadoProcessamentoEmissao> {
    let atualizado: boolean;
    try {
      atualizado = await this.falhar(trabalho);
    } catch (erroAtualizacao) {
      throw new AggregateError([erro, erroAtualizacao], 'Falha no PDF e na atualização do job; consulte seu estado.', {
        cause: erroAtualizacao,
      });
    }
    if (!atualizado) return { estado: 'posse_perdida', jobId: trabalho.id, emissaoId: trabalho.emissaoId };
    return { estado: 'falhou', jobId: trabalho.id, emissaoId: trabalho.emissaoId };
  }

  /** release(falha) destrói a conexão quando houve falha, para o lock não sobreviver numa conexão reaproveitada. */
  private async liberarTrava(trava: PoolClient, trabalho: Trabalho, estado: EstadoTrava): Promise<void> {
    try {
      if (estado.obtida) {
        await trava.query('SELECT pg_advisory_unlock_shared(hashtextextended($1, 0))', [trabalho.documentoId]);
      }
    } catch (erroDesbloqueio) {
      if (estado.falha) {
        throw new AggregateError([estado.falha, erroDesbloqueio], 'Falha ao liberar o bloqueio do PDF.', {
          cause: erroDesbloqueio,
        });
      }
      throw erroDesbloqueio;
    } finally {
      trava.release(estado.falha instanceof Error ? estado.falha : undefined);
    }
  }
}
