// Ambiente descartável da importação da base de 18 tabelas (spec 003, T031): PostgreSQL e SisDoc instalados do
// zero, a API em loopback com o bloco `importacao` (pacotes numa pasta temporária, `base18Liberada`, ambiente de
// teste) e os usuários admin, analista e coordenador. Tudo fictício; nada toca a Produção.
import { createReadStream, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { cargaBaseDetalheSchema, type CargaBaseDetalhe, type SituacaoCargaBase } from '@sisdoc/contratos';
import { afterAll, beforeAll } from 'vitest';
import { origemTeste } from './ambiente-servico';
import { CODIGOS_VINCULO, STATUS_FERIAS, TIPOS_AFASTAMENTO, TIPOS_MUDANCA } from './base18-coerentes';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './servico-descartavel';

export type OpcoesAmbienteBase = {
  prefixo: string;
  /** Valores do bloco `importacao` além do diretório de pacotes (padrão: liberada e ambiente de teste). */
  importacao?: Record<string, unknown>;
  /** Registra as correspondências X3 a X6 dos códigos da base sintética (padrão: sim). */
  correspondencias?: boolean;
};

export type TipoCorrespondencia = 'afastamento' | 'ferias_status' | 'cod_vinculo' | 'tipo_mudanca';

/** Itens aprovados (fictícios) que cobrem os códigos da base sintética limpa. */
export const CORRESPONDENCIAS_SINTETICAS: Readonly<Record<TipoCorrespondencia, Record<string, unknown>>> = {
  afastamento: Object.fromEntries(TIPOS_AFASTAMENTO.map((codigo) => [codigo, { tipo: 'afastamento' }])),
  ferias_status: Object.fromEntries(STATUS_FERIAS.map((codigo) => [codigo, { situacao: 'GOZADAS' }])),
  cod_vinculo: Object.fromEntries(
    CODIGOS_VINCULO.map((codigo) => [codigo, { regime_juridico: 'estatutario', tipo_vinculo: 'efetivo' }]),
  ),
  tipo_mudanca: Object.fromEntries(TIPOS_MUDANCA.map((codigo) => [codigo, { tipo: 'movimentacao' }])),
};

export type RespostaEnvio = { status: number | undefined; corpo: string; json: Record<string, unknown> | null };

export type OpcoesEnvioPacote = {
  dataCorte?: string;
  usuario?: 'admin' | 'analista' | 'coordenador';
  tipoConteudo?: string;
};

/**
 * Intervalo entre as leituras da situação. Cada leitura abre uma conexão nova; com intervalo curto, as
 * conferências longas deixam milhares de portas em TIME_WAIT e esgotam as do Windows (ERR_NO_BUFFER_SPACE).
 */
const INTERVALO_CONSULTA_MS = 1000;

type Estado = { servico: ServicoDescartavel | null; sessoes: Map<string, SessaoTeste>; ids: Map<string, string> };

function servicoDe(estado: Estado): ServicoDescartavel {
  if (!estado.servico) throw new Error('Ambiente da importação da base não iniciado.');
  return estado.servico;
}

function lerJson(corpo: string): Record<string, unknown> | null {
  try {
    return JSON.parse(corpo) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** POST do ZIP em fluxo, lido do disco, como a tela envia (`application/octet-stream`). */
async function enviarPacote(estado: Estado, arquivo: string, opcoes: OpcoesEnvioPacote = {}): Promise<RespostaEnvio> {
  const servico = servicoDe(estado);
  const sessao = estado.sessoes.get(opcoes.usuario ?? 'admin');
  if (!sessao) throw new Error('Sessão sintética ausente.');
  const consulta = opcoes.dataCorte === undefined ? '' : `?dataCorte=${encodeURIComponent(opcoes.dataCorte)}`;
  const tamanho = (await stat(arquivo)).size;
  return new Promise((resolve, reject) => {
    const pedido = http.request(
      {
        host: '127.0.0.1',
        port: servico.portaHttp,
        path: `/api/v1/admin/importacoes${consulta}`,
        method: 'POST',
        agent: false,
        timeout: 600_000,
        headers: {
          Origin: origemTeste,
          Cookie: sessao.cookie,
          'X-CSRF-Token': sessao.csrf,
          'Content-Type': opcoes.tipoConteudo ?? 'application/octet-stream',
          'Content-Length': tamanho,
        },
      },
      (resposta) => {
        const partes: Buffer[] = [];
        resposta.on('data', (parte: Buffer) => partes.push(parte));
        resposta.on('end', () => {
          const corpo = Buffer.concat(partes).toString('utf8');
          resolve({ status: resposta.statusCode, corpo, json: lerJson(corpo) });
        });
        resposta.on('error', reject);
      },
    );
    pedido.once('timeout', () => pedido.destroy(new Error('Tempo esgotado no envio do pacote.')));
    pedido.once('error', reject);
    createReadStream(arquivo).pipe(pedido);
  });
}

async function detalhe(estado: Estado, id: string): Promise<CargaBaseDetalhe> {
  const resposta = await servicoDe(estado).requisitar({
    metodo: 'GET',
    rota: `admin/importacoes/${id}`,
    sessao: estado.sessoes.get('admin'),
  });
  if (resposta.status !== 200) throw new Error(`Detalhe da carga: ${resposta.status} ${resposta.corpo}`);
  return cargaBaseDetalheSchema.parse(JSON.parse(resposta.corpo));
}

/** Espera a carga chegar a uma das situações (ou o tempo acabar). */
async function esperarSituacao(
  estado: Estado,
  id: string,
  situacoes: readonly SituacaoCargaBase[],
  limiteMs = 120_000,
): Promise<CargaBaseDetalhe> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const atual = await detalhe(estado, id);
    if (situacoes.includes(atual.situacao)) return atual;
    if (Date.now() > fim) throw new Error(`A carga ficou em ${atual.situacao}, esperava ${situacoes.join(' ou ')}.`);
    await new Promise((resolver) => setTimeout(resolver, INTERVALO_CONSULTA_MS));
  }
}

/** Grava uma versão nova da correspondência, direto no banco descartável (a tela entra na fatia 8). */
async function registrarCorrespondencia(
  estado: Estado,
  tipo: TipoCorrespondencia,
  itens: Readonly<Record<string, unknown>>,
): Promise<{ id: string; versao: number }> {
  const banco = servicoDe(estado).banco;
  const versao = await banco.query(
    `INSERT INTO importacao.correspondencia_versao (tipo, versao, referencia_aprovacao, registrada_por)
     SELECT $1, coalesce(max(versao), 0) + 1, 'Aprovação fictícia de teste', $2
       FROM importacao.correspondencia_versao WHERE tipo = $1
     RETURNING id::text, versao`,
    [tipo, estado.ids.get('admin')],
  );
  const { id } = versao.rows[0] as { id: string; versao: number };
  for (const [codigo, valor] of Object.entries(itens))
    await banco.query(
      'INSERT INTO importacao.correspondencia_item (versao_id, codigo_origem, valor) VALUES ($1, $2, $3)',
      [id, codigo, JSON.stringify(valor)],
    );
  return versao.rows[0] as { id: string; versao: number };
}

function blocoImportacao(opcoes: OpcoesAmbienteBase) {
  return (json: Record<string, unknown>, temporario: string) => {
    const diretorioPacotes = path.join(temporario, 'pacotes');
    mkdirSync(diretorioPacotes, { recursive: true });
    return {
      ...json,
      importacao: { diretorioPacotes, base18Liberada: true, ambiente: 'teste', ...opcoes.importacao },
    };
  };
}

/** Registra o beforeAll e o afterAll do ambiente no describe que a chama e devolve os acessos a ele. */
export function prepararAmbienteImportacaoBase(opcoes: OpcoesAmbienteBase) {
  const estado: Estado = { servico: null, sessoes: new Map(), ids: new Map() };

  beforeAll(async () => {
    estado.servico = await iniciarServicoDescartavel(opcoes.prefixo, {
      tempoLimite: 120_000,
      ajustarConfiguracao: blocoImportacao(opcoes),
    });
    for (const papel of ['admin', 'analista', 'coordenador'] as const) {
      const usuario = await estado.servico.criarUsuario(papel, papel);
      estado.sessoes.set(papel, usuario.sessao);
      estado.ids.set(papel, usuario.id);
    }
    if (opcoes.correspondencias !== false)
      for (const [tipo, itens] of Object.entries(CORRESPONDENCIAS_SINTETICAS))
        await registrarCorrespondencia(estado, tipo as TipoCorrespondencia, itens);
  }, 300_000);

  afterAll(async () => {
    await estado.servico?.encerrar();
  }, 120_000);

  return {
    servico: () => servicoDe(estado),
    sessao: (papel: 'admin' | 'analista' | 'coordenador' = 'admin') => estado.sessoes.get(papel) as SessaoTeste,
    usuarioId: (papel: 'admin' | 'analista' | 'coordenador' = 'admin') => estado.ids.get(papel) as string,
    enviarPacote: (arquivo: string, opcoesEnvio?: OpcoesEnvioPacote) => enviarPacote(estado, arquivo, opcoesEnvio),
    detalhe: (id: string) => detalhe(estado, id),
    esperarSituacao: (id: string, situacoes: readonly SituacaoCargaBase[], limiteMs?: number) =>
      esperarSituacao(estado, id, situacoes, limiteMs),
    diretorioPacotes: () => path.join(servicoDe(estado).temporario, 'pacotes'),
    registrarCorrespondencia: (tipo: TipoCorrespondencia, itens: Readonly<Record<string, unknown>>) =>
      registrarCorrespondencia(estado, tipo, itens),
  };
}
