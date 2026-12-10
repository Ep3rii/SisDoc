import type { SnapshotEmissaoDtc } from '@sisdoc/contratos';
import { data, escapar } from './html';
import type { DadosDocumentoDtc } from './dtc/dados-documento-dtc';
import { TITULOS_DTC_V1 } from './dtc-v1/campos-dtc-v1';
import { tabelasAnuaisDtcV1 } from './dtc-v1/demonstrativo-anual-dtc-v1';
import { ESTILO_DOCUMENTO_DTC_V1 } from './dtc-v1/estilo-dtc-v1';
import {
  assinaturasDtcV1,
  blocosInssDtcV1,
  cabecalhoDtcV1,
  cargosComissionadosDtcV1,
  dadosPessoaisDtcV1,
  periodosDtcV1,
  periodosIpamDtcV1,
  totaisDtcV1,
} from './dtc-v1/secoes-dtc-v1';

export { CNPJ_SEMAD, TEXTO_SEM_EMENDAS, MARCA_INSS_PROVISORIO } from './dtc/dados-documento-dtc';
export type { DadosDocumentoDtc } from './dtc/dados-documento-dtc';

/** Compõe HTML DTC v1 sem scripts e com CSS fixo compartilhado entre prévia e emissão. */
export function renderizarDocumentoDtcV1(dados: DadosDocumentoDtc): string {
  const titulo = `${TITULOS_DTC_V1[dados.tipo].titulo} ${dados.numeroFormatado ?? '(prévia)'}`;
  const avisos =
    dados.classificacao === 'previa' && dados.resultado.avisos.length > 0
      ? `<section class="avisos"><h2>Avisos da prévia</h2><ul>${dados.resultado.avisos.map((aviso) => `<li>${escapar(aviso.mensagem)}</li>`).join('')}</ul></section>`
      : '';
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapar(titulo)}</title>
<style>${ESTILO_DOCUMENTO_DTC_V1}</style></head><body>
${cabecalhoDtcV1(dados)}
${avisos}
${dadosPessoaisDtcV1(dados)}
${cargosComissionadosDtcV1(dados)}
${periodosDtcV1(dados)}
${totaisDtcV1(dados)}
${periodosIpamDtcV1(dados)}
${blocosInssDtcV1(dados)}
${assinaturasDtcV1(dados)}
${dados.rodape ? `<p class="rodape">${escapar(dados.rodape)}</p>` : ''}
<h2 class="quebra">Demonstrativo anual por período</h2>
${tabelasAnuaisDtcV1(dados)}
</body></html>`;
}

/** Renderiza exclusivamente o snapshot salvo, sem consultar ou incorporar mudanças posteriores da fonte. */
export function renderizarEmissaoDtcV1(dados: SnapshotEmissaoDtc): string {
  return renderizarDocumentoDtcV1({
    classificacao: 'emissao',
    tipo: dados.tipo,
    numeroFormatado: dados.numeroFormatado,
    dataEmissao: dados.dataEmissao,
    processo: dados.processo,
    fonte: dados.fonte,
    conteudo: dados.conteudo,
    resultado: dados.resultado,
    rodape: `SEMAD — Emitida em ${data(dados.dataEmissao)}; regra ${dados.regra.codigo} ${dados.regra.versao}; modelo ${dados.template.versao}.`,
  });
}
