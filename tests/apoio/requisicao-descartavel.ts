// Pedido HTTP à API de uma instalação descartável (tests/apoio/servico-descartavel.ts), em JSON, com a sessão,
// o CSRF e os cabeçalhos opcionais da DOF e da idempotência.
import http from 'node:http';
import { origemTeste } from './ambiente-servico';
import type { PedidoTeste, RespostaTeste } from './servico-descartavel';

function cabecalhosDoPedido(pedido: PedidoTeste, conteudo: string | undefined): Record<string, string> {
  const cookie = pedido.sessao?.cookie ?? pedido.cookie;
  return {
    Origin: origemTeste,
    ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(cookie ? { Cookie: cookie } : {}),
    ...(pedido.sessao ? { 'X-CSRF-Token': pedido.sessao.csrf } : {}),
    ...(pedido.provaFonte === undefined ? {} : { 'X-Sisdoc-Fonte-Dof': pedido.provaFonte }),
    ...(pedido.chave === undefined ? {} : { 'Idempotency-Key': pedido.chave }),
  };
}

export function requisitarServicoDescartavel(
  portaHttp: number,
  tempoLimite: number,
  pedido: PedidoTeste,
): Promise<RespostaTeste> {
  const conteudo = pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo);
  return new Promise((resolve, reject) => {
    const requisicao = http.request(
      {
        host: '127.0.0.1',
        port: portaHttp,
        path: `${pedido.web ? '/' : '/api/v1/'}${pedido.rota}`,
        method: pedido.metodo,
        agent: false,
        timeout: tempoLimite,
        headers: cabecalhosDoPedido(pedido, conteudo),
      },
      (resposta) => {
        const partes: Buffer[] = [];
        resposta.on('data', (parte: Buffer) => partes.push(parte));
        resposta.on('end', () => {
          const bruto = Buffer.concat(partes);
          resolve({ status: resposta.statusCode, corpo: bruto.toString('utf8'), bruto, headers: resposta.headers });
        });
        resposta.on('error', reject);
      },
    );
    requisicao.once('timeout', () =>
      requisicao.destroy(new Error(`Tempo esgotado em ${pedido.metodo} ${pedido.rota}.`)),
    );
    requisicao.once('error', reject);
    requisicao.end(conteudo);
  });
}
