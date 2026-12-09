import type { Browser } from 'playwright';

/** Margens, cabeçalho e rodapé de cada tipo de PDF, e a mensagem quando a geração e o encerramento falham juntos. */
export type FormatoPdf = {
  margem: { top: string; right: string; bottom: string; left: string };
  cabecalho: string;
  rodape: string;
  mensagemFalhaEncerramento: string;
};

/**
 * Gera um PDF A4 a partir de HTML num contexto sem JavaScript, sem downloads e sem rede. O HTML é produzido só
 * depois de abrir a página, para que um erro na montagem encontre o contexto já criado e seja encerrado com ele.
 */
export async function gerarPdfDeHtml(
  navegador: Browser,
  produzirHtml: () => string,
  formato: FormatoPdf,
): Promise<Buffer> {
  const contexto = await navegador.newContext({ javaScriptEnabled: false, acceptDownloads: false });
  let pdf: Buffer;
  try {
    await contexto.route('**/*', (rota) => rota.abort('blockedbyclient'));
    const pagina = await contexto.newPage();
    await pagina.setContent(produzirHtml(), { waitUntil: 'load', timeout: 10000 });
    await pagina.emulateMedia({ media: 'print' });
    pdf = await pagina.pdf({
      format: 'A4',
      margin: formato.margem,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: formato.cabecalho,
      footerTemplate: formato.rodape,
      tagged: true,
    });
  } catch (erro) {
    try {
      await contexto.close();
    } catch (erroFechamento) {
      throw new AggregateError([erro, erroFechamento], formato.mensagemFalhaEncerramento, { cause: erroFechamento });
    }
    throw erro;
  }
  // Fora do try: no sucesso, um erro ao fechar o contexto propaga sozinho, sem AggregateError.
  await contexto.close();
  return pdf;
}
