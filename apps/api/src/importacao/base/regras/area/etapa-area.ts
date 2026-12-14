// Etapa (f) do cruzamento interno, parte das correspondências (spec 003, FR-014, FR-059, FR-064): X3 a X6 por
// junção com os itens da versão de cada tipo fixada na carga quando ela foi criada (a vigente naquele momento,
// em `versoes_correspondencia`). Sem versão registrada (P5), toda linha do tipo é rejeitada. X5 leva a cascata
// das filhas do vínculo.
import type { NomePlanilha } from '@sisdoc/contratos';
import type { ClienteSql } from '../../preparo/escritor-preparo';
import { propagarCascata } from '../cascata';
import { aplicarRegraSql } from '../regra-sql';
import { consultar } from '../sql-preparo';

export type TipoCorrespondencia = 'afastamento' | 'ferias_status' | 'cod_vinculo' | 'tipo_mudanca';

type RegraArea = { regra: string; tipo: TipoCorrespondencia; planilha: NomePlanilha; campo: string };

export const REGRAS_CORRESPONDENCIA: readonly RegraArea[] = [
  { regra: 'X3', tipo: 'afastamento', planilha: 'afastamento_licenca', campo: 'tipo_afastamento' },
  { regra: 'X4', tipo: 'ferias_status', planilha: 'ferias', campo: 'status' },
  { regra: 'X5', tipo: 'cod_vinculo', planilha: 'vinculo', campo: 'cod_vinculo' },
  { regra: 'X6', tipo: 'tipo_mudanca', planilha: 'historico_vinculo', campo: 'tipo_mudanca' },
];

/** Versões fixadas na carga, por tipo (o número da versão, ou nulo sem versão registrada). */
async function versoesDaCarga(cliente: ClienteSql, cargaId: string): Promise<Record<string, number | null>> {
  const linhas = await consultar<{ versoes: Record<string, number | null> | null }>(
    cliente,
    'SELECT versoes_correspondencia AS versoes FROM importacao.carga WHERE id = $1',
    [cargaId],
  );
  return linhas[0]?.versoes ?? {};
}

async function aplicarCorrespondencia(
  cliente: ClienteSql,
  cargaId: string,
  regra: RegraArea,
  versao: number | null,
): Promise<void> {
  const semItem = `NOT EXISTS (SELECT 1 FROM importacao.correspondencia_item i
                     JOIN importacao.correspondencia_versao v ON v.id = i.versao_id
                    WHERE v.tipo = $3 AND v.versao = $2 AND i.codigo_origem = p.${regra.campo}::text)`;
  await aplicarRegraSql(cliente, cargaId, {
    regra: regra.regra,
    planilha: regra.planilha,
    campo: regra.campo,
    efeito: 'rejeitada',
    condicao: versao === null ? 'true' : semItem,
    valor: `p.${regra.campo}`,
    parametros: versao === null ? [] : [versao, regra.tipo],
  });
}

export async function etapaArea(cliente: ClienteSql, cargaId: string): Promise<void> {
  const versoes = await versoesDaCarga(cliente, cargaId);
  for (const regra of REGRAS_CORRESPONDENCIA)
    await aplicarCorrespondencia(cliente, cargaId, regra, versoes[regra.tipo] ?? null);
  await propagarCascata(cliente);
}
