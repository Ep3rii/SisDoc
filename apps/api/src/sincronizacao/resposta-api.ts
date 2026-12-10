// Leitura e classificação da resposta HTTP da API externa; mensagens fixas, sem repetir o conteúdo recebido.
import { paginaApiPullSchema, type PaginaApiPull } from '@sisdoc/contratos';
import { ErroApiExterna } from './erro-api-externa';

const LIMITE_CORPO_BYTES = 10 * 1024 * 1024;

export function interpretarRetryAfter(valor: string | null, agora = Date.now()): number | null {
  if (!valor) return null;
  const texto = valor.trim();
  if (/^\d{1,6}$/.test(texto)) return Number(texto) * 1000;
  const data = Date.parse(texto);
  if (Number.isNaN(data)) return null;
  return Math.max(0, data - agora);
}

export async function lerCorpoLimitado(resposta: Response): Promise<string> {
  if (!resposta.body) return '';
  const leitor = resposta.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > LIMITE_CORPO_BYTES) {
      await leitor.cancel().catch(() => undefined);
      throw new ErroApiExterna('A API externa devolveu uma página maior que o limite aceito.', false);
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString('utf8');
}

/** Qualquer status diferente de 200 descarta o corpo e vira o erro correspondente. */
export async function exigirStatus200(resposta: Response): Promise<void> {
  if (resposta.status === 200) return;
  await resposta.body?.cancel().catch(() => undefined);
  if (resposta.status === 429) {
    const espera = interpretarRetryAfter(resposta.headers.get('retry-after'));
    throw new ErroApiExterna('A API externa limitou a taxa de requisições (429).', true, espera ?? undefined);
  }
  if (resposta.status === 401 || resposta.status === 403) {
    throw new ErroApiExterna('A API externa recusou a credencial configurada; revise o arquivo de token.', false);
  }
  if (resposta.status >= 500) {
    throw new ErroApiExterna(`A API externa respondeu com falha temporária (${resposta.status}).`, true);
  }
  throw new ErroApiExterna(`A API externa respondeu com status inesperado (${resposta.status}).`, false);
}

/** Erro já classificado passa adiante; tempo esgotado e falha de rede podem ser repetidos. */
export function traduzirFalhaConexao(erro: unknown): ErroApiExterna {
  if (erro instanceof ErroApiExterna) return erro;
  if (erro instanceof Error && (erro.name === 'TimeoutError' || erro.name === 'AbortError')) {
    return new ErroApiExterna('A API externa não respondeu dentro do tempo limite.', true);
  }
  return new ErroApiExterna('Não foi possível conectar à API externa.', true);
}

export function comoErroApiExterna(erro: unknown): ErroApiExterna {
  return erro instanceof ErroApiExterna
    ? erro
    : new ErroApiExterna('Falha inesperada ao consultar a API externa.', false);
}

export function validarPaginaRecebida(corpo: string, limitePagina: number): PaginaApiPull {
  let dados: unknown;
  try {
    dados = JSON.parse(corpo);
  } catch {
    throw new ErroApiExterna('A API externa devolveu uma página que não é JSON válido.', false);
  }
  const pagina = paginaApiPullSchema.safeParse(dados);
  if (!pagina.success) {
    throw new ErroApiExterna('A API externa devolveu uma página fora do contrato esperado.', false);
  }
  if (pagina.data.itens.length > limitePagina) {
    throw new ErroApiExterna('A API externa devolveu mais itens que o limite solicitado.', false);
  }
  return pagina.data;
}
