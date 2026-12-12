import {
  pendenciasSchema,
  recentesSchema,
  tipoDocumentoSchema,
  type ContagemPendencia,
  type Pendencias,
  type Recentes,
} from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { parametrosModelo } from './fila-documentos';
import { parametrosVisibilidade, regraLinhaEmitir, regraVisibilidade, sqlClassificados } from './lista-documentos';
import { consultarAlvosRecentes, interpretarPedidosRecentes, resolverRecentes } from './recentes';

/**
 * Pendências do Início e "Continuar de onde parei" (fatia 8; contracts/pendencias.md §1-§2; R8). O painel do admin
 * (§3) fica em `painel-admin.ts`.
 * As pendências usam a mesma classificação e a mesma visibilidade de `GET /documentos/lista` (`sqlClassificados`,
 * `regraVisibilidade`), e "Prontas para emitir" a mesma regra de linha de "Emitir"; só devolvem números e
 * identificadores, sem auditoria (P7). Os recentes devolvem o rótulo com o nome só na resposta e auditam cada pessoa
 * resolvida.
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

const TIPOS_MODELO = tipoDocumentoSchema.options;

export class PendenciasService {
  constructor(private readonly banco: Pool) {}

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
      // Aprovação formal do modelo vigente de cada tipo: a mesma condição da emissão (consultarAprovacaoDof em
      // emissao-dof-gravacao.ts e consultarAprovacaoDtc em dtc/emissao-conferida-dtc.ts).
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
}
