// Saída da CLI da importação da base (spec 003, contracts/cli-importacao-base.md): fase, progresso por planilha
// e contagens, sem valor de campo.
import type { CargaBaseDetalhe } from '@sisdoc/contratos';

export const AJUDA_IMPORTACAO_BASE = `Uso:
  npm run importacao-base -- --conferir --pacote <zip fora do repositório> --usuario <matrícula admin> [--data-corte AAAA-MM-DD]
  npm run importacao-base -- --situacao <id da carga>
  npm run importacao-base -- --cancelar <id da carga> --usuario <matrícula admin>
  npm run importacao-base -- --ajuda
A gravação (--gravar) e o desfazer (--desfazer) entram nas próximas versões.
Saída: 0 concluída; 2 pacote recusado; 3 conflito (outra carga ativa); 4 interrompida ou descartada; 1 erro.`;

/** Situação, fase, progresso e contagens da carga; nenhum valor de linha. */
export function imprimirSituacao(detalhe: CargaBaseDetalhe, escrever: (texto: string) => void): void {
  escrever(`Carga ${detalhe.id}: ${detalhe.situacao}${detalhe.fase ? ` (fase ${detalhe.fase})` : ''}`);
  if (detalhe.motivoRecusa) escrever(`  Recusa: ${detalhe.motivoRecusa}`);
  if (detalhe.motivoDescarte) escrever(`  Descarte: ${detalhe.motivoDescarte}`);
  for (const item of detalhe.progresso)
    escrever(
      `  ${item.planilha} [${item.fase}]: ${item.linhasFeitas}/${item.linhasTotal} linhas, ${item.lotesFeitos} lotes`,
    );
  for (const item of detalhe.contagens) escrever(`  ${item.planilha}: lidas ${item.lidas}`);
}
