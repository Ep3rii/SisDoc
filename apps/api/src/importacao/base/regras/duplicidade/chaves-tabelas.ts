// Chave de cada tabela (spec 003, FR-020; fonte detalhada, quadro "Chave de cada tabela"): declarada ou natural
// composta. A `chave_bruta` do preparo leva o nome da planilha, então `ferias.movi_id` e `ato_funcional.id_ato`
// com o mesmo número nunca colidem. A chave da pessoa usa o HMAC do CPF, nunca o CPF em claro.
import type { NomePlanilha } from '@sisdoc/contratos';
import type { ClienteSql } from '../../preparo/escritor-preparo';

export const CHAVES_TABELAS: Readonly<Record<NomePlanilha, readonly string[]>> = {
  pessoa: ['cpf_hash'],
  vinculo: ['matricula'],
  historico_vinculo: ['matricula', 'data_movimento', 'tipo_mudanca'],
  historico_cargo: ['matricula', 'data_inicio'],
  ferias: ['movi_id'],
  afastamento_licenca: ['matricula', 'tipo_afastamento', 'data_inicio', 'data_fim', 'ato_numero'],
  ato_funcional: ['id_ato'],
  documento_digitalizado: ['id_documento'],
  evento: ['cod_evento'],
  lancamento_financeiro: ['matricula', 'ano', 'mes', 'tipo_folha', 'cod_evento'],
  estagio_probatorio: ['matricula'],
  avaliacao: ['id_avaliacao'],
  avaliacao_fator: ['id_avaliacao', 'fator'],
  fator_avaliacao: ['cod_fator'],
  progressao: ['matricula', 'data_processamento'],
  promocao: ['matricula', 'data_processamento'],
  capacitacao_titulacao: ['matricula', 'tipo', 'titulo_curso', 'instituicao', 'carga_horaria', 'data_conclusao'],
  comissao_desenvolvimento: ['matricula_membro', 'mandato_inicio'],
};

/** Componente vazio conta como valor (vazio = vazio); a chave inteira vazia fica nula e nunca repete. */
export function expressaoChave(planilha: NomePlanilha, alias: string): string {
  const partes = CHAVES_TABELAS[planilha].map((coluna) =>
    coluna === 'cpf_hash' ? `encode(${alias}.cpf_hash, 'hex')` : `${alias}.${coluna}`,
  );
  const algum = partes.map((parte) => `${parte} IS NOT NULL`).join(' OR ');
  const texto = partes.map((parte) => `coalesce((${parte})::text, '')`).join(` || '|' || `);
  return `CASE WHEN ${algum} THEN '${planilha}|' || ${texto} END`;
}

/** Preenche a `chave_bruta` das linhas que passaram pela etapa (a). */
export async function preencherChaves(cliente: ClienteSql, planilha: NomePlanilha): Promise<void> {
  await cliente.query(
    `UPDATE preparo.${planilha} p SET chave_bruta = ${expressaoChave(planilha, 'p')} WHERE p.estado = 'formato_ok'`,
  );
}
