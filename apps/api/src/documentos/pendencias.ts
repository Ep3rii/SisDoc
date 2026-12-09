import {
  painelAdminSchema,
  pendenciasSchema,
  recentesSchema,
  type Configuracao,
  type ContagemPendencia,
  type PainelAdmin,
  type Pendencias,
  type Recentes,
  type SituacaoAtualizacaoPainel,
} from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { periodoMinutos } from '../sincronizacao/sincronizacao';
import { parametrosModelo } from './fila-documentos';
import { parametrosVisibilidade, regraLinhaEmitir, regraVisibilidade, sqlClassificados } from './lista-documentos';
import { consultarAlvosRecentes, interpretarPedidosRecentes, resolverRecentes } from './recentes';

/**
 * Pendências do Início, "Continuar de onde parei" e painel do admin (fatia 8; contracts/pendencias.md §1-§3; R8, R11).
 * As pendências usam a mesma classificação e a mesma visibilidade de `GET /documentos/lista` (`sqlClassificados`,
 * `regraVisibilidade`), e "Prontas para emitir" a mesma regra de linha de "Emitir"; só devolvem números e
 * identificadores, sem auditoria (P7). Os recentes devolvem o rótulo com o nome só na resposta e auditam cada pessoa
 * resolvida. O painel do admin devolve só contagens e datas, sem auditoria.
 */
type Cartao = Exclude<keyof Pendencias, 'modeloAprovado'>;

/** Condição de cada cartão sobre as linhas visíveis; `$1` é o usuário da sessão. */
const CONDICOES: Record<Cartao, string> = {
  meusRascunhos: "criado_por = $1 AND situacao = 'rascunhos'",
  devolvidasAMim: "criado_por = $1 AND situacao = 'devolvidas'",
  encaminhadasPorMim: "situacao = 'encaminhadas' AND encaminhado_por = $1",
  aguardandoMinhaConferencia: "situacao = 'encaminhadas' AND destinatario_id = $1",
  prontasParaEmitir: `situacao = 'conferidas' AND ${regraLinhaEmitir('$1')} AND NOT COALESCE(conf_fonte_alterada, false)`,
  prontasComDadosAlterados: `situacao = 'conferidas' AND ${regraLinhaEmitir('$1')} AND COALESCE(conf_fonte_alterada, false)`,
};
const CARTOES = Object.keys(CONDICOES) as Cartao[];
/** Ação da matriz que dá cada cartão: sem ela, o cartão vem `null` (o admin recebe todos nulos). */
const ACAO_DO_CARTAO = {
  meusRascunhos: 'criar_rascunho',
  devolvidasAMim: 'criar_rascunho',
  encaminhadasPorMim: 'criar_rascunho',
  aguardandoMinhaConferencia: 'receber_encaminhamento',
  prontasParaEmitir: 'emitir',
  prontasComDadosAlterados: 'emitir',
} as const satisfies Record<Cartao, string>;

const TIPOS_MODELO = ['DOF', 'DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const;

export class PendenciasService {
  constructor(
    private readonly banco: Pool,
    private readonly configuracao: Configuracao,
  ) {}

  async pendencias(sessao: SessaoAutenticada): Promise<Pendencias> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const colunas = CARTOES.map(
        (cartao) => `count(*) FILTER (WHERE (${CONDICOES[cartao]}) AND tipo = 'DOF')::int AS "${cartao}_dof",
          count(*) FILTER (WHERE (${CONDICOES[cartao]}) AND tipo <> 'DOF')::int AS "${cartao}_dtc",
          (array_agg(id ORDER BY id) FILTER (WHERE ${CONDICOES[cartao]}))[1] AS "${cartao}_id",
          COALESCE(array_agg(DISTINCT tipo::text ORDER BY tipo::text) FILTER (WHERE (${CONDICOES[cartao]}) AND tipo <> 'DOF'),
            '{}'::text[]) AS "${cartao}_tipos"`,
      ).join(',\n          ');
      // Um snapshot só: a mesma classificação e a mesma visibilidade da lista (nunca divergem dos números das abas).
      const contagens = await cliente.query<Record<string, number | string | string[] | null>>(
        `
        WITH classificados AS (${sqlClassificados()}),
        visiveis AS (SELECT * FROM classificados WHERE ${regraVisibilidade('$1', '$2', '$3')})
        SELECT ${colunas} FROM visiveis`,
        parametrosVisibilidade(sessao),
      );
      const [templates, codigo, versao, configuracaoRegra] = parametrosModelo();
      // Aprovação formal do modelo vigente de cada tipo: a mesma condição da emissão (emissao-dof.ts, dtcs.ts).
      const aprovados = await cliente.query<{ tipo: string }>(
        `
        SELECT t.tipo FROM documentos.regra_versao r
        JOIN documentos.template_versao t ON t.versao = ($1::jsonb ->> t.tipo)
        JOIN documentos.aprovacao_modelo a ON a.tipo = t.tipo AND a.regra_versao_id = r.id AND a.template_versao_id = t.id
        WHERE r.codigo = $2 AND r.versao = $3 AND r.configuracao = $4::jsonb`,
        [templates, codigo, versao, configuracaoRegra],
      );
      const linha = contagens.rows[0];
      const contagem = (cartao: Cartao): ContagemPendencia | null => {
        if (!perfilPermiteAcao(sessao.usuario.papel, ACAO_DO_CARTAO[cartao])) return null;
        const DOF = Number(linha[`${cartao}_dof`]);
        const DTC = Number(linha[`${cartao}_dtc`]);
        const id = linha[`${cartao}_id`];
        const tipos = linha[`${cartao}_tipos`];
        // Tipos das DTCs contadas: o aviso do modelo sem aprovação (FR-018) cita só os que o cartão tem de fato.
        return {
          DOF,
          DTC,
          unicoDocumentoId: DOF + DTC === 1 && typeof id === 'string' ? id : null,
          tiposDtc: Array.isArray(tipos) ? tipos : [],
        } as ContagemPendencia;
      };
      const tiposAprovados = new Set(aprovados.rows.map((aprovado) => aprovado.tipo));
      return pendenciasSchema.parse({
        ...Object.fromEntries(CARTOES.map((cartao) => [cartao, contagem(cartao)])),
        modeloAprovado: Object.fromEntries(TIPOS_MODELO.map((tipo) => [tipo, tiposAprovados.has(tipo)])),
      });
    });
  }

  /**
   * Rótulos dos itens de "Continuar de onde parei" (§2). Servidor: a pessoa e, se pedido, o vínculo dela. Documento:
   * só os ativos que a lista desta sessão mostra (mesma visibilidade), do grupo pedido (`d:` DOF, `t:` DTC). O resto
   * vai para `descartados`, sem dizer o motivo. Uma linha de auditoria por pessoa resolvida.
   */
  async recentes(sessao: SessaoAutenticada, ip: string, itens: string[]): Promise<Recentes> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const pedidos = interpretarPedidosRecentes(itens);
      const alvos = await consultarAlvosRecentes(cliente, sessao, pedidos);
      const { resolvidos, descartados, pessoasResolvidas } = resolverRecentes(pedidos, alvos);
      for (const pessoaId of pessoasResolvidas) {
        await auditarConsultaFuncional(cliente, sessao, 'recentes_consultados', 'pessoa', pessoaId, pessoaId, ip);
      }
      return recentesSchema.parse({ itens: resolvidos, descartados });
    });
  }

  /**
   * Painel do admin (§3): última carga com o número de ocorrências, situação da atualização automática (configuração
   * do serviço + `pull_estado`), usuários bloqueados e exclusões pendentes ou com falha. "Com falha" =
   * `status = 'pendente' AND erro_sanitizado IS NOT NULL`; o papel do aplicativo não lê `erro_sanitizado`, e a única
   * escrita dele (`registrar_falha_exclusao_documento_admin`) também incrementa `tentativas`, que ele lê: na pendente,
   * `tentativas > 0` equivale à condição do contrato, sem mudar permissões do banco.
   */
  async painel(sessao: SessaoAutenticada): Promise<PainelAdmin> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('administrar_importacao'));
      const resultado = await cliente.query<{
        carga_id: string | null;
        canal: string | null;
        em: Date | null;
        situacao: string | null;
        ocorrencias: number | null;
        bloqueados: number;
        pendentes: number;
        com_falha: number;
        proximo_previsto_em: Date | null;
        suspenso_ate: Date | null;
        falhas_consecutivas: number | null;
        ultimo_sucesso_em: Date | null;
      }>(`
        SELECT c.id AS carga_id, c.canal, COALESCE(c.concluida_em, c.iniciada_em) AS em, c.situacao,
          (SELECT count(*)::int FROM importacao.carga_ocorrencia o WHERE o.carga_id = c.id) AS ocorrencias,
          (SELECT count(*)::int FROM seguranca.usuario u WHERE u.bloqueado_ate > now()) AS bloqueados,
          (SELECT count(*)::int FROM documentos.exclusao_documento x WHERE x.status = 'pendente') AS pendentes,
          (SELECT count(*)::int FROM documentos.exclusao_documento x WHERE x.status = 'pendente' AND x.tentativas > 0) AS com_falha,
          e.proximo_previsto_em, e.suspenso_ate, e.falhas_consecutivas, e.ultimo_sucesso_em
        FROM (SELECT 1) base
        LEFT JOIN LATERAL (SELECT * FROM importacao.carga ORDER BY iniciada_em DESC, id DESC LIMIT 1) c ON true
        LEFT JOIN importacao.pull_estado e ON e.id = 1`);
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

  /** Situação da atualização automática pela configuração do serviço (não pelo banco) e pelo estado do pull. */
  private atualizacao(estado: {
    proximo_previsto_em: Date | null;
    suspenso_ate: Date | null;
    falhas_consecutivas: number | null;
    ultimo_sucesso_em: Date | null;
  }): PainelAdmin['atualizacaoAutomatica'] {
    const config = this.configuracao.sincronizacao;
    if (!config) return { configurada: false, proximaEm: null, situacao: 'nao_configurada' };
    const agora = Date.now();
    let situacao: SituacaoAtualizacaoPainel = 'em_dia';
    if (estado.suspenso_ate && estado.suspenso_ate.getTime() > agora) situacao = 'suspensa';
    else if ((estado.falhas_consecutivas ?? 0) > 0) situacao = 'com_falha';
    else if (
      !estado.ultimo_sucesso_em ||
      agora - estado.ultimo_sucesso_em.getTime() > 2 * periodoMinutos(config) * 60000
    )
      situacao = 'atrasada';
    return { configurada: true, proximaEm: estado.proximo_previsto_em?.toISOString() ?? null, situacao };
  }
}
