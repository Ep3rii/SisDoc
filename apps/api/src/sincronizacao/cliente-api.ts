import { readFile } from 'node:fs/promises';
import type { ConfiguracaoSincronizacao, PaginaApiPull } from '@sisdoc/contratos';
import { ErroApiExterna } from './erro-api-externa';
import {
  comoErroApiExterna,
  exigirStatus200,
  lerCorpoLimitado,
  traduzirFalhaConexao,
  validarPaginaRecebida,
} from './resposta-api';

// Caminho histórico das importações: a mesma classe, sem cópia, para o instanceof continuar valendo.
export { ErroApiExterna } from './erro-api-externa';
export { interpretarRetryAfter } from './resposta-api';

export const MAXIMO_REPETICOES_API = 3;
const LIMITE_RETRY_AFTER_MS = 60000;

export interface OpcoesClienteApi {
  esperar?: (ms: number) => Promise<void>;
  lerCredencial?: (arquivo: string) => Promise<string>;
}

/** `alteradoDesde` ausente = busca completa; nas páginas seguintes é o `proximo_cursor` recebido. */
export interface PedidoPagina {
  alteradoDesde?: string | null;
}

type ResultadoTentativa = { pagina: PaginaApiPull } | { falha: ErroApiExterna };

const esperarPadrao = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class ClienteApiSincronizacao {
  private readonly esperar: (ms: number) => Promise<void>;
  private readonly lerCredencial: (arquivo: string) => Promise<string>;
  private token: string | null | undefined;

  constructor(
    private readonly configuracao: ConfiguracaoSincronizacao,
    opcoes: OpcoesClienteApi = {},
  ) {
    this.esperar = opcoes.esperar ?? esperarPadrao;
    this.lerCredencial = opcoes.lerCredencial ?? ((arquivo) => readFile(arquivo, 'utf8'));
  }

  private async credencial(): Promise<string | null> {
    if (this.token !== undefined) return this.token;
    const arquivo = this.configuracao.credencialArquivo;
    if (!arquivo) {
      this.token = null;
      return null;
    }
    let conteudo: string;
    try {
      conteudo = await this.lerCredencial(arquivo);
    } catch {
      throw new ErroApiExterna('Não foi possível ler o arquivo de credencial da sincronização.', false);
    }
    const token = conteudo.trim();
    if (!/^[\x21-\x7e]{8,4096}$/.test(token)) {
      throw new ErroApiExterna('O arquivo de credencial da sincronização não contém um token válido.', false);
    }
    this.token = token;
    return token;
  }

  private endereco(pedido: PedidoPagina): URL {
    const base = this.configuracao.url.endsWith('/') ? this.configuracao.url : `${this.configuracao.url}/`;
    const endereco = new URL('v1/pessoas', base);
    if (pedido.alteradoDesde) endereco.searchParams.set('alterado_desde', pedido.alteradoDesde);
    endereco.searchParams.set('limite', String(Math.min(this.configuracao.limitePagina, 50)));
    return endereco;
  }

  /** Só a rede e o corpo passam pela tradução de falha de conexão; a credencial é lida antes. */
  private async baixarCorpo(pedido: PedidoPagina, token: string | null): Promise<string> {
    const cabecalhos: Record<string, string> = { Accept: 'application/json' };
    if (token) cabecalhos.Authorization = `Bearer ${token}`;
    try {
      const resposta = await fetch(this.endereco(pedido), {
        method: 'GET',
        headers: cabecalhos,
        redirect: 'error',
        signal: AbortSignal.timeout(this.configuracao.timeoutMs),
      });
      await exigirStatus200(resposta);
      return await lerCorpoLimitado(resposta);
    } catch (erro) {
      throw traduzirFalhaConexao(erro);
    }
  }

  private async tentar(pedido: PedidoPagina): Promise<PaginaApiPull> {
    const token = await this.credencial();
    const corpo = await this.baixarCorpo(pedido, token);
    return validarPaginaRecebida(corpo, this.configuracao.limitePagina);
  }

  private async tentarCapturando(pedido: PedidoPagina): Promise<ResultadoTentativa> {
    try {
      return { pagina: await this.tentar(pedido) };
    } catch (erro) {
      return { falha: comoErroApiExterna(erro) };
    }
  }

  private async esperarAntesDeRepetir(falha: ErroApiExterna, tentativa: number): Promise<void> {
    if (!falha.repetivel || tentativa >= MAXIMO_REPETICOES_API) throw falha;
    const espera = falha.esperaSugeridaMs ?? this.configuracao.esperaRepeticaoMs * 2 ** tentativa;
    if (espera > LIMITE_RETRY_AFTER_MS) {
      throw new ErroApiExterna('A API externa pediu uma pausa maior que o limite aceito; tente mais tarde.', false);
    }
    await this.esperar(espera);
  }

  async buscarPagina(pedido: PedidoPagina = {}): Promise<PaginaApiPull> {
    for (let tentativa = 0; ; tentativa += 1) {
      const resultado = await this.tentarCapturando(pedido);
      if ('pagina' in resultado) return resultado.pagina;
      await this.esperarAntesDeRepetir(resultado.falha, tentativa);
    }
  }
}
