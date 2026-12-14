// Etapas do cruzamento interno depois da leitura (spec 003, FR-022, FR-043; research.md R7, R9): (b) chaves,
// (c) integridade e (f) correspondências, cada uma lendo só as linhas que passaram pelas anteriores. Ao fim, a
// cascata compacta e as contagens por planilha. As etapas (d) e (e) entram na fatia 4.
import type { ClienteSql } from '../preparo/escritor-preparo';
import { registrarContagens } from '../comparacao/contagens';
import { atualizarEstatisticasPreparo } from '../preparo/estatisticas-preparo';
import { etapaArea } from '../regras/area/etapa-area';
import { gravarCascata } from '../regras/cascata';
import { etapaChaves } from '../regras/duplicidade/etapa-chaves';
import { etapaIntegridade } from '../regras/integridade/etapa-integridade';
import { consultar, vincularCausasDiretas } from '../regras/sql-preparo';
import { conferirCancelamento } from './cancelamento-carga';
import { registrarProgresso } from './progresso-carga';
import { mudarFase } from './transicoes-carga';

type Etapa = { fase: string; executar: (cliente: ClienteSql, cargaId: string) => Promise<void> };

const ETAPAS: readonly Etapa[] = [
  { fase: 'chaves', executar: etapaChaves },
  { fase: 'integridade', executar: etapaIntegridade },
  { fase: 'area', executar: etapaArea },
];

/** Progresso da etapa por planilha: as regras em SQL andam por planilha inteira, então a etapa é um lote só. */
async function registrarEtapaFeita(cliente: ClienteSql, cargaId: string, fase: string): Promise<void> {
  const contagens = await consultar<{ planilha: string; lidas: string }>(
    cliente,
    'SELECT planilha, lidas::text FROM importacao.carga_contagem WHERE carga_id = $1',
    [cargaId],
  );
  for (const { planilha, lidas } of contagens) {
    const linhas = Number(lidas);
    await registrarProgresso(cliente, cargaId, {
      planilha,
      fase,
      linhasTotal: linhas,
      linhasFeitas: linhas,
      lotesFeitos: 1,
    });
  }
}

export async function cruzarPreparo(cliente: ClienteSql, cargaId: string): Promise<void> {
  await vincularCausasDiretas(cliente, cargaId);
  for (const etapa of ETAPAS) {
    await conferirCancelamento(cliente, cargaId);
    await mudarFase(cliente, cargaId, etapa.fase);
    // Cada etapa muda estados e causas do preparo: as estatísticas são refeitas antes da seguinte.
    await atualizarEstatisticasPreparo(cliente);
    await etapa.executar(cliente, cargaId);
    await registrarEtapaFeita(cliente, cargaId, etapa.fase);
  }
  await gravarCascata(cliente, cargaId);
  await registrarContagens(cliente, cargaId);
}
