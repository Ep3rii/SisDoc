import { dadosPdfProvisorioDofSchema, type DadosPdfProvisorioDof } from '@sisdoc/contratos';
import { renderizarPreviaDof } from '@sisdoc/templates';
import type { Browser } from 'playwright';
import { gerarPdfDeHtml, type FormatoPdf } from './pdf-de-html';

const FORMATO_PROVISORIO: FormatoPdf = {
  margem: { top: '16mm', right: '9mm', bottom: '16mm', left: '9mm' },
  cabecalho:
    '<div style="width:100%;text-align:center;font:8px Arial,sans-serif;color:#555">PRÉVIA PROVISÓRIA — SEM VALIDADE OFICIAL</div>',
  rodape:
    '<div style="width:100%;text-align:center;font:8px Arial,sans-serif;color:#555">Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>',
  mensagemFalhaEncerramento: 'Falha ao gerar o PDF provisório e encerrar seu contexto.',
};

export async function renderizarPdfProvisorioDof(navegador: Browser, entrada: DadosPdfProvisorioDof): Promise<Buffer> {
  // O parse vem antes de abrir o contexto: entrada inválida não chega a criar recursos no navegador.
  const dados = dadosPdfProvisorioDofSchema.parse(entrada);
  return gerarPdfDeHtml(navegador, () => renderizarPreviaDof(dados), FORMATO_PROVISORIO);
}
