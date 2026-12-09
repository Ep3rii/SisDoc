import {
  snapshotEmissaoDofSchema,
  snapshotEmissaoDtcSchema,
  type SnapshotEmissaoDof,
  type SnapshotEmissaoDtc,
} from '@sisdoc/contratos';
import { renderizarEmissaoDof, renderizarEmissaoDtc } from '@sisdoc/templates';
import type { Browser } from 'playwright';
import { gerarPdfDeHtml, type FormatoPdf } from './pdf-de-html';

const FORMATO_EMISSAO: FormatoPdf = {
  margem: { top: '14mm', right: '12mm', bottom: '16mm', left: '12mm' },
  cabecalho: '<div></div>',
  rodape:
    '<div style="width:100%;text-align:center;font:8px Arial,sans-serif;color:#333">Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>',
  mensagemFalhaEncerramento: 'Falha ao gerar o PDF da emissão e encerrar seu contexto.',
};

export async function renderizarPdfEmissaoDof(navegador: Browser, entrada: SnapshotEmissaoDof): Promise<Buffer> {
  return htmlParaPdf(navegador, renderizarEmissaoDof(snapshotEmissaoDofSchema.parse(entrada)));
}

export async function renderizarPdfEmissaoDtc(navegador: Browser, entrada: SnapshotEmissaoDtc): Promise<Buffer> {
  return htmlParaPdf(navegador, renderizarEmissaoDtc(snapshotEmissaoDtcSchema.parse(entrada)));
}

export async function htmlParaPdf(navegador: Browser, html: string): Promise<Buffer> {
  return gerarPdfDeHtml(navegador, () => html, FORMATO_EMISSAO);
}
