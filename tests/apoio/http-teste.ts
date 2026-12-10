// Pedido HTTP de teste à API em loopback, sem agente compartilhado; quem chama monta os cabeçalhos.
import http, { type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http';

export type RespostaHttp = { status: number | undefined; corpo: string; headers: IncomingHttpHeaders };

export function requisitarHttp(
  porta: number,
  pedido: {
    metodo: 'GET' | 'POST';
    rota: string;
    corpo?: string | Buffer;
    cabecalhos: OutgoingHttpHeaders;
    timeoutMs: number;
    /** Texto da mensagem de tempo esgotado ("Tempo esgotado em <descricao>."). */
    descricao: string;
  },
): Promise<RespostaHttp> {
  return new Promise((resolve, reject) => {
    const requisicao = http.request(
      {
        host: '127.0.0.1',
        port: porta,
        path: `/api/v1/${pedido.rota}`,
        method: pedido.metodo,
        agent: false,
        timeout: pedido.timeoutMs,
        headers: pedido.cabecalhos,
      },
      (resposta) => {
        const partes: Buffer[] = [];
        resposta.on('data', (parte: Buffer) => partes.push(parte));
        resposta.on('end', () =>
          resolve({
            status: resposta.statusCode,
            corpo: Buffer.concat(partes).toString('utf8'),
            headers: resposta.headers,
          }),
        );
        resposta.on('error', reject);
      },
    );
    requisicao.once('timeout', () => requisicao.destroy(new Error(`Tempo esgotado em ${pedido.descricao}.`)));
    requisicao.once('error', reject);
    requisicao.end(pedido.corpo);
  });
}
