// Semeadura do cenário da busca de emissões (fatia 9): pessoas fictícias, a primeira DOF, a DTC conferida pelo
// coordenador, o lote de mais de 200 emissões e os ajustes de cancelamento, exclusão pendente e limites do período.
import {
  dadosFontePreviaDofSchema,
  documentoDtcSchema,
  preconferenciaDofSchema,
  previaDtcSchema,
  rascunhoDofSchema,
  situacaoEmissaoSchema,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { inserirFonteSintetica } from './fonte-sintetica.js';
import { anosDeclaradosEntre } from './periodos-sinteticos';
import type { ContextoDescartavel } from './rascunho-dof-descartavel';
import type { ServicoDescartavel } from './servico-descartavel';

export type ChaveBusca = 'analista' | 'analista2' | 'coordenador' | 'admin';
type Chave = ChaveBusca;
type Contexto = ContextoDescartavel<Chave>;
export type Emitida = SituacaoEmissao & { pessoa: number };
export type PessoaBusca = { pessoaId: string; vinculoId: string; matricula: string; cpf: string; nome: string };
/** Emissões de referência, preenchidas no beforeAll. */
export type ReferenciasBusca = {
  primeira: Emitida;
  conferidaPorCoordenador: Emitida;
  cancelada: Emitida;
  emExclusao: Emitida;
  limiteInicio: Emitida;
  limiteFim: Emitida;
};

export const MATRICULA_2 = '98765432100';

async function criarDtc(contexto: Contexto, pessoas: PessoaBusca[], indicePessoa: number, autor: Chave) {
  const { pessoaId, vinculoId } = pessoas[indicePessoa];
  const resposta = await contexto.api().requisitar({
    metodo: 'POST',
    rota: 'dtc',
    sessao: contexto.sessao(autor),
    corpo: {
      tipo: 'DTC_IPAM',
      pessoaId,
      vinculoId,
      confirmacaoDados: true,
      periodos: [
        { inicio: '1980-01-01', fim: '1984-12-31', categoria: null, cargo: null, anos: anosDeclaradosEntre(1980, 5) },
      ],
      cargos: [],
      processo: '1234/5678',
      confirmarInicioAjustado: false,
      inss: null,
    },
  });
  expect(resposta.status, resposta.corpo).toBe(201);
  return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
}

async function previaDtc(contexto: Contexto, id: string, quem: Chave) {
  const resposta = await contexto
    .api()
    .requisitar({ metodo: 'GET', rota: `dtc/${id}/previa`, sessao: contexto.sessao(quem) });
  expect(resposta.status, resposta.corpo).toBe(200);
  return previaDtcSchema.parse(JSON.parse(resposta.corpo));
}

/** DTC IPAM emitida direto pelo próprio autor ("Emitida sem conferência"). */
async function dtcEmitida(
  contexto: Contexto,
  pessoas: PessoaBusca[],
  indicePessoa: number,
  autor: Chave,
): Promise<Emitida> {
  const criada = await criarDtc(contexto, pessoas, indicePessoa, autor);
  const dados = await previaDtc(contexto, criada.id, autor);
  const resposta = await contexto.api().requisitar({
    metodo: 'POST',
    rota: `dtc/${criada.id}/emitir`,
    sessao: contexto.sessao(autor),
    chave: randomUUID(),
    corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, revisaoConfirmada: true },
  });
  expect(resposta.status, resposta.corpo).toBe(200);
  return { ...situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo)), pessoa: indicePessoa };
}

/** Sobe o serviço com os usuários, aprova os modelos e grava as 12 pessoas fictícias (a primeira com matrícula 2). */
export async function prepararServicoEPessoas(contexto: Contexto, pessoas: PessoaBusca[]): Promise<ServicoDescartavel> {
  const servico = await contexto.iniciar('emissoesbusca', [
    ['analista', 'analista'],
    ['analista2', 'analista'],
    ['coordenador', 'coordenador'],
    ['admin', 'admin'],
  ]);
  for (const tipo of ['DOF', 'DTC_IPAM'] as const) {
    await registrarAprovacaoModelo(servico.banco, {
      tipo,
      aprovadoPor: 'Aprovador fictício da busca',
      referenciaDecisao: 'Decisão sintética da fatia 9',
    });
  }
  for (let indice = 0; indice < 12; indice += 1) {
    const cpf = cpfSintetico(950000000 + indice);
    const nome =
      indice === 0 ? 'Pessoa Primeira Busca Fictícia' : `Pessoa Lote ${String.fromCharCode(65 + indice)} Fictícia`;
    const fonte = await inserirFonteSintetica(servico.banco, servico.protetor, {
      nome,
      cpf,
      matricula: `BUS${indice + 1}`,
    });
    pessoas.push({ ...fonte, cpf, nome });
  }
  await servico.banco.query('UPDATE nucleo.matricula SET matricula_2 = $1 WHERE matricula = $2', [MATRICULA_2, 'BUS1']);
  return servico;
}

/** A primeira emissão: DOF da pessoa 0, emitida direto pelo analista (o próprio autor). */
export async function emitirPrimeiraDof(contexto: Contexto, pessoa: PessoaBusca): Promise<Emitida> {
  const servico = contexto.api();
  const sessao = contexto.sessao('analista');
  const { pessoaId, vinculoId } = pessoa;
  const criada = await servico.requisitar({
    metodo: 'POST',
    rota: 'documentos',
    sessao,
    corpo: {
      calculo: {
        pessoaId,
        vinculoId,
        inicio: '1980-01-01',
        fim: '2024-12-31',
        confirmacaoDados: true,
        anos: anosDeclaradosEntre(1980, 45),
      },
      admissaoEsperada: '1980-01-01',
      processo: '1234/5678',
    },
  });
  expect(criada.status, criada.corpo).toBe(201);
  const rascunho = rascunhoDofSchema.parse(JSON.parse(criada.corpo));
  const previa = await servico.requisitar({ metodo: 'GET', rota: `documentos/${rascunho.id}/dados-previa`, sessao });
  const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
  const relatorio = await servico.requisitar({
    metodo: 'GET',
    rota: `documentos/${rascunho.id}/preconferencia`,
    sessao,
    provaFonte: fonte.provaFonte,
  });
  const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
  const emitida = await servico.requisitar({
    metodo: 'POST',
    rota: `documentos/${rascunho.id}/emitir`,
    sessao,
    chave: randomUUID(),
    corpo: {
      revisao: fonte.revisao,
      provaFonte: fonte.provaFonte,
      provaRelatorio: pre.provaRelatorio,
      revisaoConfirmada: true,
    },
  });
  expect(emitida.status, emitida.corpo).toBe(200);
  return { ...situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo)), pessoa: 0 };
}

/** DTC do analista conferida pelo coordenador e emitida por ele ("Conferida por"). */
export async function emitirConferidaPeloCoordenador(contexto: Contexto, pessoas: PessoaBusca[]): Promise<Emitida> {
  const servico = contexto.api();
  const doAnalista = await criarDtc(contexto, pessoas, 1, 'analista');
  const paraConferir = await previaDtc(contexto, doAnalista.id, 'coordenador');
  const conferida = await servico.requisitar({
    metodo: 'POST',
    rota: `dtc/${doAnalista.id}/conferir`,
    sessao: contexto.sessao('coordenador'),
    corpo: { revisao: paraConferir.documento.revisao, provaFonte: paraConferir.fonte.provaFonte, confirmar: true },
  });
  expect(conferida.status, conferida.corpo).toBe(200);
  const aposConferir = await previaDtc(contexto, doAnalista.id, 'coordenador');
  const emitidaCoordenador = await servico.requisitar({
    metodo: 'POST',
    rota: `dtc/${doAnalista.id}/emitir`,
    sessao: contexto.sessao('coordenador'),
    chave: randomUUID(),
    corpo: { revisao: aposConferir.documento.revisao, provaFonte: aposConferir.fonte.provaFonte },
  });
  expect(emitidaCoordenador.status, emitidaCoordenador.corpo).toBe(200);
  return { ...situacaoEmissaoSchema.parse(JSON.parse(emitidaCoordenador.corpo)), pessoa: 1 };
}

/** Mais de 200 emissões: o lote é do coordenador; algumas do analista e do outro analista. */
export async function emitirLote(contexto: Contexto, pessoas: PessoaBusca[], emitidas: Emitida[]): Promise<void> {
  const pedidos: Array<[number, Chave]> = [];
  for (let indice = 0; indice < 204; indice += 1)
    pedidos.push([1 + (indice % 11), indice % 34 === 0 ? 'analista2' : indice % 51 === 0 ? 'analista' : 'coordenador']);
  for (let inicio = 0; inicio < pedidos.length; inicio += 8) {
    emitidas.push(
      ...(await Promise.all(
        pedidos.slice(inicio, inicio + 8).map(([pessoa, autor]) => dtcEmitida(contexto, pessoas, pessoa, autor)),
      )),
    );
  }
}

/** Cancelada pelo admin; uma com exclusão pendente (o ciclo de exclusões não roda: a solicitação fica pendente). */
export async function cancelarESolicitarExclusao(
  contexto: Contexto,
  emitidas: Emitida[],
  referencias: ReferenciasBusca,
): Promise<void> {
  const servico = contexto.api();
  referencias.cancelada = emitidas[10];
  const cancelamento = await servico.requisitar({
    metodo: 'POST',
    rota: `documentos/${referencias.cancelada.documentoId}/cancelar`,
    sessao: contexto.sessao('admin'),
    corpo: { motivo: 'Cancelamento sintético da busca', confirmar: true },
  });
  expect(cancelamento.status, cancelamento.corpo).toBe(200);
  referencias.emExclusao = emitidas[11];
  const revisao = (
    await servico.banco.query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [
      referencias.emExclusao.documentoId,
    ])
  ).rows[0].revisao;
  await servico.banco.query('SELECT documentos.solicitar_exclusao_documento_admin($1, $2, $3, $4, $5)', [
    referencias.emExclusao.documentoId,
    contexto.idUsuario('admin'),
    revisao,
    'Exclusão sintética da busca de emissões',
    `EXCLUIR DOCUMENTO ${referencias.emExclusao.documentoId}`,
  ]);
}

/** Limites do período no fuso de São Paulo (UTC-3): 10/03/2025 00:00 e 09/03/2025 23:59:59,999. */
export async function ajustarLimitesDoPeriodo(
  servico: ServicoDescartavel,
  emitidas: Emitida[],
  referencias: ReferenciasBusca,
): Promise<void> {
  referencias.limiteInicio = emitidas[20];
  referencias.limiteFim = emitidas[21];
  await servico.banco.query('ALTER TABLE documentos.emissao DISABLE TRIGGER emissao_imutavel');
  try {
    await servico.banco.query("UPDATE documentos.emissao SET emitido_em = '2025-03-10T03:00:00Z' WHERE id = $1", [
      referencias.limiteInicio.emissaoId,
    ]);
    await servico.banco.query("UPDATE documentos.emissao SET emitido_em = '2025-03-10T02:59:59.999Z' WHERE id = $1", [
      referencias.limiteFim.emissaoId,
    ]);
  } finally {
    await servico.banco.query('ALTER TABLE documentos.emissao ENABLE TRIGGER emissao_imutavel');
  }
}
