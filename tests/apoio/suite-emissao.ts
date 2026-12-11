// Suíte descartável da emissão da DOF: serviço com o worker de PDF conduzido pelos testes, os cinco usuários
// sintéticos e os passos do fluxo (rascunho, encaminhamento, conferência e emissão). Com aprovacaoDof, o beforeAll
// registra a aprovação sintética da DOF, o estado em que os testes fora da cadeia de numeração rodavam.
import path from 'node:path';
import {
  dadosFontePreviaDofSchema,
  preconferenciaDofSchema,
  previaConferidaDofSchema,
  rascunhoDofSchema,
  resultadoConferenciaDofSchema,
  type AjustesCadastro,
  type RascunhoDof,
} from '@sisdoc/contratos';
import { expect } from 'vitest';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { criarContextoDescartavel, USUARIOS_COMPLETOS } from './rascunho-dof-descartavel';
import { acessoSuite, anosComFaltasEm1983, registrarCicloDaSuite, type AcessoSuite } from './suite-acesso';

export type SuiteEmissao = ReturnType<typeof usarSuiteEmissao>;

type AlvoEmissao = { documentoId: string; revisao: number; provaFonte: string };

/** Cria a DOF de 45 anos (início em 1979 quando ajustado) com os ajustes de cadastro, se houver. */
async function criarDof45Anos(
  { requisitar, sessao, criarFonte }: AcessoSuite,
  nome: string,
  autor: string,
  { ajustesCadastro, inicioAjustado }: { ajustesCadastro?: AjustesCadastro; inicioAjustado: boolean },
): Promise<RascunhoDof> {
  const { pessoaId, vinculoId } = await criarFonte(nome);
  const calculo = {
    ...(ajustesCadastro ? { ajustesCadastro } : {}),
    pessoaId,
    vinculoId,
    inicio: inicioAjustado ? '1979-01-01' : '1980-01-01',
    fim: '2024-12-31',
    confirmacaoDados: true,
    anos: anosComFaltasEm1983(),
  };
  const criado = await requisitar({
    metodo: 'POST',
    rota: 'documentos',
    sessao: sessao(autor),
    corpo: {
      calculo,
      admissaoEsperada: ajustesCadastro?.admissao ?? '1980-01-01',
      motivo: 'Cálculo sintético de 45 anos',
    },
  });
  expect(criado.status, criado.corpo).toBe(201);
  return rascunhoDofSchema.parse(JSON.parse(criado.corpo));
}

/** A confirmação do início é do autor (decisão 012); o admin deixou de escrever em documentos (fatia 2). */
async function confirmarInicio(
  { requisitar, sessao }: AcessoSuite,
  rascunho: RascunhoDof,
  autor: string,
): Promise<RascunhoDof> {
  const confirmado = await requisitar({
    metodo: 'POST',
    rota: `documentos/${rascunho.id}/confirmar-inicio`,
    sessao: sessao(autor),
    corpo: { revisao: rascunho.revisao, confirmar: true },
  });
  expect(confirmado.status, confirmado.corpo).toBe(201);
  const confirmadoDof = rascunhoDofSchema.parse(JSON.parse(confirmado.corpo));
  expect(confirmadoDof.inicioAjustadoConfirmado).toBe(true);
  return confirmadoDof;
}

// Cria a DOF com processo (e, se pedido, início ajustado confirmado pelo próprio autor); devolve id e revisão.
async function prepararRascunho(
  acesso: AcessoSuite,
  nome: string,
  autor: string,
  ajustesCadastro?: AjustesCadastro,
  inicioAjustado = false,
): Promise<{
  documentoId: string;
  revisao: number;
}> {
  const { requisitar, sessao } = acesso;
  let rascunho = await criarDof45Anos(acesso, nome, autor, { ajustesCadastro, inicioAjustado });
  if (inicioAjustado) rascunho = await confirmarInicio(acesso, rascunho, autor);
  const processo = await requisitar({
    metodo: 'PATCH',
    rota: `documentos/${rascunho.id}/processo`,
    sessao: sessao(autor),
    corpo: { revisao: rascunho.revisao, processo: '1234/5678', motivo: 'Processo fictício' },
  });
  expect(processo.status, processo.corpo).toBe(200);
  return { documentoId: rascunho.id, revisao: rascunhoDofSchema.parse(JSON.parse(processo.corpo)).revisao };
}

// Encaminha o rascunho ao coordenador indicado e devolve a nova revisão.
async function encaminhar(
  { requisitar, sessao, idUsuario }: AcessoSuite,
  documentoId: string,
  revisao: number,
  autor: string,
  destinatario: string,
): Promise<number> {
  const encaminhado = await requisitar({
    metodo: 'POST',
    rota: `documentos/${documentoId}/encaminhar`,
    sessao: sessao(autor),
    corpo: { revisao, destinatarioId: idUsuario(destinatario) },
  });
  expect(encaminhado.status, encaminhado.corpo).toBe(201);
  return rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
}

// Provas da prévia e da pré-conferência que a emissão direta exige (contracts/permissoes-e-emissao.md §3).
async function provasPreconferencia(
  { requisitar, sessao }: AcessoSuite,
  documentoId: string,
  quem: string,
): Promise<{
  revisao: number;
  provaFonte: string;
  provaRelatorio: string;
}> {
  const previa = await requisitar({
    metodo: 'GET',
    rota: `documentos/${documentoId}/dados-previa`,
    sessao: sessao(quem),
  });
  expect(previa.status, previa.corpo).toBe(200);
  const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
  const relatorio = await requisitar({
    metodo: 'GET',
    rota: `documentos/${documentoId}/preconferencia`,
    sessao: sessao(quem),
    provaFonte: fonte.provaFonte,
  });
  expect(relatorio.status, relatorio.corpo).toBe(200);
  const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
  expect(pre.bloqueios).toEqual([]);
  if (!pre.provaRelatorio) throw new Error('Pré-conferência sem prova do relatório.');
  return { revisao: fonte.revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio };
}

/** O coordenador abre a prévia, roda a pré-conferência, confere e lê a prévia conferida; devolve a prova atual. */
async function conferirComoCoordenador(
  { requisitar, sessao }: AcessoSuite,
  documentoId: string,
  revisao: number,
  coordenador: string,
): Promise<AlvoEmissao> {
  const previa = await requisitar({
    metodo: 'GET',
    rota: `documentos/${documentoId}/dados-previa`,
    sessao: sessao(coordenador),
  });
  expect(previa.status, previa.corpo).toBe(200);
  const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
  const relatorio = await requisitar({
    metodo: 'GET',
    rota: `documentos/${documentoId}/preconferencia`,
    sessao: sessao(coordenador),
    provaFonte: fonte.provaFonte,
  });
  expect(relatorio.status, relatorio.corpo).toBe(200);
  const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
  expect(pre.bloqueios).toEqual([]);
  const conferido = await requisitar({
    metodo: 'POST',
    rota: `documentos/${documentoId}/conferir`,
    sessao: sessao(coordenador),
    corpo: { revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio, confirmar: true },
  });
  expect(conferido.status, conferido.corpo).toBe(201);
  const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
  const previaConferida = await requisitar({
    metodo: 'GET',
    rota: `documentos/${documentoId}/dados-previa-conferida`,
    sessao: sessao(coordenador),
  });
  expect(previaConferida.status, previaConferida.corpo).toBe(200);
  const dados = previaConferidaDofSchema.parse(JSON.parse(previaConferida.corpo));
  expect(dados.revisao).toBe(resultado.revisao);
  return { documentoId, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
}

// Cria, completa e encaminha a DOF ao coordenador, que a confere; devolve a prova atual para emitir.
// Com o mesmo usuário como autor e coordenador, o coordenador confere o próprio rascunho sem encaminhar.
async function prepararConferida(
  acesso: AcessoSuite,
  nome = 'Pessoa Emissão Fictícia',
  autor = 'analista',
  coordenador = 'coordenador',
  ajustesCadastro?: AjustesCadastro,
): Promise<AlvoEmissao> {
  const preparado = await prepararRascunho(acesso, nome, autor, ajustesCadastro, Boolean(ajustesCadastro?.admissao));
  let revisao = preparado.revisao;
  if (autor !== coordenador) revisao = await encaminhar(acesso, preparado.documentoId, revisao, autor, coordenador);
  return conferirComoCoordenador(acesso, preparado.documentoId, revisao, coordenador);
}

function emitir({ requisitar, sessao }: AcessoSuite, alvo: AlvoEmissao, chave: string, quem = 'coordenador') {
  return requisitar({
    metodo: 'POST',
    rota: `documentos/${alvo.documentoId}/emitir`,
    sessao: sessao(quem),
    chave,
    corpo: { revisao: alvo.revisao, provaFonte: alvo.provaFonte },
  });
}

export function usarSuiteEmissao(opcoes: { aprovacaoDof: boolean }) {
  const contexto = criarContextoDescartavel();
  const acesso = acessoSuite(contexto, { baseCpf: 910000000, prefixoMatricula: 'E' });
  const worker = registrarCicloDaSuite(
    contexto,
    async () => {
      const servico = await contexto.iniciar('emissao', USUARIOS_COMPLETOS);
      expect(servico.config.pdf?.diretorio.toLowerCase()).toBe(path.join(servico.raiz, 'pdf').toLowerCase());
      return servico;
    },
    async (servico) => {
      if (!opcoes.aprovacaoDof) return;
      // A mesma aprovação que o teste "emite DOF com mais de 41 anos" registra na cadeia de numeração.
      await registrarAprovacaoModelo(servico.banco, {
        tipo: 'DOF',
        aprovadoPor: 'Aprovador fictício de testes',
        referenciaDecisao: 'docs/decisoes/022 (sintética)',
      });
    },
  );
  return {
    ...acesso,
    worker,
    prepararRascunho: prepararRascunho.bind(undefined, acesso),
    encaminhar: encaminhar.bind(undefined, acesso),
    provasPreconferencia: provasPreconferencia.bind(undefined, acesso),
    prepararConferida: prepararConferida.bind(undefined, acesso),
    emitir: emitir.bind(undefined, acesso),
  };
}
