import {
  painelAdminSchema,
  type Configuracao,
  type PainelAdmin,
  type SituacaoAtualizacaoPainel,
} from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { estaSuspenso, pullAtrasado } from '../sincronizacao/agenda-pull';

/** Estado do pull lido junto com o painel. */
type EstadoPullPainel = {
  proximo_previsto_em: Date | null;
  suspenso_ate: Date | null;
  falhas_consecutivas: number | null;
  ultimo_sucesso_em: Date | null;
};

type LinhaPainel = EstadoPullPainel & {
  carga_id: string | null;
  canal: string | null;
  em: Date | null;
  situacao: string | null;
  ocorrencias: number | null;
  bloqueados: number;
  pendentes: number;
  com_falha: number;
};

const SQL_PAINEL_ADMIN = `
        SELECT c.id AS carga_id, c.canal, COALESCE(c.concluida_em, c.iniciada_em) AS em, c.situacao,
          (SELECT count(*)::int FROM importacao.carga_ocorrencia o WHERE o.carga_id = c.id) AS ocorrencias,
          (SELECT count(*)::int FROM seguranca.usuario u WHERE u.bloqueado_ate > now()) AS bloqueados,
          (SELECT count(*)::int FROM documentos.exclusao_documento x WHERE x.status = 'pendente') AS pendentes,
          (SELECT count(*)::int FROM documentos.exclusao_documento x WHERE x.status = 'pendente' AND x.tentativas > 0) AS com_falha,
          e.proximo_previsto_em, e.suspenso_ate, e.falhas_consecutivas, e.ultimo_sucesso_em
        FROM (SELECT 1) base
        LEFT JOIN LATERAL (SELECT * FROM importacao.carga ORDER BY iniciada_em DESC, id DESC LIMIT 1) c ON true
        LEFT JOIN importacao.pull_estado e ON e.id = 1`;

/**
 * Painel do admin (fatia 8; contracts/pendencias.md §3; R11): só contagens e datas, sem auditoria. Lê a carga, a
 * sincronização, os bloqueios e as exclusões, por isso fica fora das pendências do Início.
 */
export class PainelAdminService {
  /** O relógio decide se a atualização automática está suspensa ou atrasada; por padrão, o do processo. */
  constructor(
    private readonly banco: Pool,
    private readonly configuracao: Configuracao,
    private readonly relogio: () => Date = () => new Date(),
  ) {}

  /**
   * Última carga com o número de ocorrências, situação da atualização automática (configuração do serviço +
   * `pull_estado`), usuários bloqueados e exclusões pendentes ou com falha. "Com falha" =
   * `status = 'pendente' AND erro_sanitizado IS NOT NULL`; o papel do aplicativo não lê `erro_sanitizado`, e a única
   * escrita dele (`registrar_falha_exclusao_documento_admin`) também incrementa `tentativas`, que ele lê: na pendente,
   * `tentativas > 0` equivale à condição do contrato, sem mudar permissões do banco.
   */
  async painel(sessao: SessaoAutenticada): Promise<PainelAdmin> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('administrar_importacao'));
      const resultado = await cliente.query<LinhaPainel>(SQL_PAINEL_ADMIN);
      const linha = resultado.rows[0];
      return painelAdminSchema.parse({
        ultimaCarga:
          linha.carga_id && linha.canal && linha.em && linha.situacao
            ? {
                id: linha.carga_id,
                canal: linha.canal,
                em: linha.em.toISOString(),
                situacao: linha.situacao,
                ocorrencias: linha.ocorrencias ?? 0,
              }
            : null,
        atualizacaoAutomatica: this.atualizacao(linha),
        usuariosBloqueados: linha.bloqueados,
        exclusoes: { pendentes: linha.pendentes, comFalha: linha.com_falha },
      });
    });
  }

  /**
   * Situação da atualização automática pela configuração do serviço (não pelo banco) e pelo estado do pull, com as
   * mesmas regras de suspensão e atraso da sincronização; a ordem é suspensa > com falha > atrasada > em dia.
   */
  private atualizacao(estado: EstadoPullPainel): PainelAdmin['atualizacaoAutomatica'] {
    const config = this.configuracao.sincronizacao;
    if (!config) return { configurada: false, proximaEm: null, situacao: 'nao_configurada' };
    const agora = this.relogio().getTime();
    let situacao: SituacaoAtualizacaoPainel = 'em_dia';
    if (estaSuspenso(estado.suspenso_ate, agora)) situacao = 'suspensa';
    else if ((estado.falhas_consecutivas ?? 0) > 0) situacao = 'com_falha';
    else if (pullAtrasado(config, estado.ultimo_sucesso_em, agora)) situacao = 'atrasada';
    return { configurada: true, proximaEm: estado.proximo_previsto_em?.toISOString() ?? null, situacao };
  }
}
