import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

// API externa simulada, 100% fictícia, só para testes locais em loopback (127.0.0.1, porta aleatória).
// Atende o contrato de specs/000-baseline/contracts/api-pull.md: GET /v1/pessoas?alterado_desde=&limite=.
// Cada mudança ganha uma versão crescente; o cursor opaco guarda a versão e o modo da busca.

export type RegraFalhaSimulada =
  | { tipo: 'status'; status: number; retryAfter?: string }
  | { tipo: 'travar' }
  | { tipo: 'reset' }
  | { tipo: 'json_invalido' };

export interface PedidoSimulado {
  numero: number;
  alteradoDesde: string | null;
  limite: number;
  autorizado: boolean;
}

type Registro = { item: Record<string, unknown>; versao: number; removido: boolean };

export interface ApiSimulada {
  url: string;
  requisicoes: PedidoSimulado[];
  filaFalhas: RegraFalhaSimulada[];
  regraFalha: ((pedido: PedidoSimulado) => RegraFalhaSimulada | null) | null;
  /** Inclui ou substitui o item da pessoa (pela chave `pessoa.cpf`). */
  definir(item: Record<string, unknown>): void;
  /** Marca a pessoa como removida na origem (próximo incremental devolve `removido: true`). */
  remover(cpf: string): void;
  encerrar(): Promise<void>;
}

function responderJson(
  resposta: ServerResponse,
  status: number,
  corpo: unknown,
  cabecalhos: Record<string, string> = {},
) {
  resposta.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...cabecalhos });
  resposta.end(typeof corpo === 'string' ? corpo : JSON.stringify(corpo));
}

function cpfDe(item: Record<string, unknown>): string {
  const pessoa = item.pessoa as Record<string, unknown> | undefined;
  if (!pessoa || typeof pessoa.cpf !== 'string') throw new Error('Item fictício sem pessoa.cpf.');
  return pessoa.cpf;
}

export async function iniciarApiSimulada(
  opcoes: { token?: string; itens?: Record<string, unknown>[] } = {},
): Promise<ApiSimulada> {
  const registros = new Map<string, Registro>();
  let versao = 0;
  const api: ApiSimulada = {
    url: '',
    requisicoes: [],
    filaFalhas: [],
    regraFalha: null,
    definir(item) {
      versao += 1;
      registros.set(cpfDe(item), { item: structuredClone(item), versao, removido: false });
    },
    remover(cpf) {
      const atual = registros.get(cpf);
      if (!atual) throw new Error('Pessoa fictícia inexistente na API simulada.');
      versao += 1;
      registros.set(cpf, { ...atual, versao, removido: true });
    },
    encerrar: async () => undefined,
  };
  for (const item of opcoes.itens ?? []) api.definir(item);

  const tratar = (requisicao: IncomingMessage, resposta: ServerResponse) => {
    const endereco = new URL(requisicao.url ?? '/', 'http://127.0.0.1');
    if (requisicao.method !== 'GET' || endereco.pathname !== '/v1/pessoas') {
      responderJson(resposta, 404, { erro: 'rota inexistente' });
      return;
    }
    const limiteTexto = endereco.searchParams.get('limite') ?? '50';
    const limite = /^\d{1,3}$/.test(limiteTexto) ? Number(limiteTexto) : NaN;
    const pedido: PedidoSimulado = {
      numero: api.requisicoes.length + 1,
      alteradoDesde: endereco.searchParams.get('alterado_desde'),
      limite,
      autorizado: !opcoes.token || requisicao.headers.authorization === `Bearer ${opcoes.token}`,
    };
    api.requisicoes.push(pedido);
    const falha = api.filaFalhas.shift() ?? api.regraFalha?.(pedido) ?? null;
    if (falha?.tipo === 'travar') return;
    if (falha?.tipo === 'reset') {
      requisicao.socket.destroy();
      return;
    }
    if (falha?.tipo === 'json_invalido') {
      responderJson(resposta, 200, '{"itens": [');
      return;
    }
    if (falha?.tipo === 'status') {
      responderJson(
        resposta,
        falha.status,
        { erro: 'falha simulada' },
        falha.retryAfter === undefined ? {} : { 'Retry-After': falha.retryAfter },
      );
      return;
    }
    if (!pedido.autorizado) {
      responderJson(resposta, 401, { erro: 'token ausente ou inválido' });
      return;
    }
    if (!Number.isInteger(limite) || limite < 1 || limite > 50) {
      responderJson(resposta, 400, { erro: 'limite entre 1 e 50' });
      return;
    }
    // Cursor: "c<versão>" continua uma busca completa; "s<versão>" é incremental (inclui removidos).
    let completa = true;
    let desde = 0;
    if (pedido.alteradoDesde) {
      const cursor = /^([cs])(\d{1,9})$/.exec(pedido.alteradoDesde);
      if (!cursor) {
        responderJson(resposta, 400, { erro: 'cursor inválido' });
        return;
      }
      completa = cursor[1] === 'c';
      desde = Number(cursor[2]);
    }
    const candidatos = [...registros.values()]
      .filter((registro) => registro.versao > desde && !(completa && registro.removido))
      .sort((a, b) => a.versao - b.versao);
    const pagina = candidatos.slice(0, limite);
    const ultima = pagina[pagina.length - 1];
    responderJson(resposta, 200, {
      itens: pagina.map((registro) =>
        registro.removido
          ? { pessoa: { cpf: cpfDe(registro.item) }, removido: true }
          : { ...registro.item, removido: false },
      ),
      proximo_cursor: candidatos.length > limite && ultima ? `${completa ? 'c' : 's'}${ultima.versao}` : null,
      cursor_final: `s${versao}`,
    });
  };

  const servidor = createServer(tratar);
  await new Promise<void>((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = servidor.address() as AddressInfo;
  api.url = `http://127.0.0.1:${port}`;
  api.encerrar = () =>
    new Promise<void>((resolve) => {
      servidor.closeAllConnections();
      servidor.close(() => resolve());
    });
  return api;
}

export function cpfFicticioSimulado(indice: number): string {
  const digitos = String(indice).padStart(9, '0').split('').map(Number);
  for (let posicao = 9; posicao <= 10; posicao += 1) {
    const soma = digitos.reduce((total, digito, i) => total + digito * (posicao + 1 - i), 0);
    const verificador = (soma * 10) % 11;
    digitos.push(verificador === 10 ? 0 : verificador);
  }
  return digitos.join('');
}

/** Pessoa fictícia no contrato do pull: uma matrícula, um vínculo, um registro em cada histórico. */
export function pessoaFicticia(
  indice: number,
  mudancas: { nome?: string; cargo?: string } = {},
): Record<string, unknown> {
  const numero = String(indice).padStart(4, '0');
  return {
    pessoa: {
      cpf: cpfFicticioSimulado(700000000 + indice),
      nome: mudancas.nome ?? `Servidor Ficticio API ${numero}`,
      data_nascimento: '1960-01-01',
      nome_mae: `Mae Ficticia API ${numero}`,
      end_cidade: 'Cidade Ficticia',
    },
    matriculas: [
      {
        matricula: `A${numero}`,
        vinculos: [
          {
            numero_vinculo: 1,
            situacao: 'ATIVO',
            regime_juridico: 'ESTATUTARIO',
            data_admissao: '1990-01-01',
            cargo_codigo: 'C1',
            cargo_descricao: mudancas.cargo ?? 'Cargo ficticio',
            orgao: 'Orgao ficticio',
            historico_funcional: [
              { id: 800000 + indice, tipo: 'FERIAS', data_inicio: '2020-01-02', data_fim: '2020-01-31', dias: 30 },
            ],
            historico_financeiro: [
              { id: 900000 + indice, tipo: 'SALARIO', data_inicio: '2020-01-01', valor: '1234.50' },
            ],
          },
        ],
      },
    ],
    dependentes: [],
  };
}
