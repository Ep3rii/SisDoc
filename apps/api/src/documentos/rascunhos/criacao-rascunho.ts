import { ServiceUnavailableException } from '@nestjs/common';
import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import type { CriarRascunhoDof, RascunhoDof, ResultadoCalculoDof, SolicitarCalculoDof } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { transacao } from '../../banco';
import { calcularDofNaTransacao } from '../../calculos/calculos';
import { TEMPLATE_DOF_PROVISORIO } from '../../esquema/constantes';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import { entradaOrdenada, mudancas, type Mudanca } from '../contexto-dof';
import type { EscritaDof } from '../escrita-dof';
import { concluir, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho } from './dependencias-rascunho';
import { relerRascunhoDoAutor, inserirBlocos } from './gravacao-secoes';
import { exigirFonteLivre, MENSAGEM_FONTE_OCUPADA_SALVAR, validarProcessoContraMascaras } from './guardas-rascunho';
import type { BlocoDof } from './secoes-rascunho';

/** Texto fixo do registro da criação da DOF sem motivo (D4; o mesmo padrão da DTC). */
export const MOTIVO_CRIACAO_DOF = 'Criação do rascunho de DOF.';

type VersoesProvisorias = { template_id: string; regra_id: string };

async function buscarVersoesProvisorias(cliente: PoolClient): Promise<VersoesProvisorias> {
  const versoes = await cliente.query<VersoesProvisorias>(
    `
        SELECT t.id AS template_id, r.id AS regra_id
        FROM documentos.template_versao t CROSS JOIN documentos.regra_versao r
        WHERE t.tipo = 'DOF' AND t.versao = $1 AND r.codigo = $2 AND r.versao = $3
          AND r.configuracao = $4::jsonb
      `,
    [TEMPLATE_DOF_PROVISORIO, REGRAS_PLANILHA.codigo, REGRAS_PLANILHA.versao, JSON.stringify(REGRAS_PLANILHA)],
  );
  const versao = versoes.rows[0];
  if (!versao)
    throw new ServiceUnavailableException('As versões provisórias de cálculo e modelo não estão disponíveis.');
  return versao;
}

async function inserirDocumentoDof(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  calculo: { entrada: SolicitarCalculoDof; resultado: ResultadoCalculoDof },
  versao: VersoesProvisorias,
  usuarioId: string,
): Promise<void> {
  const { entrada, resultado } = calculo;
  await cliente.query(
    `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, resultado_calculo_cifrado,
          template_versao_id, regra_versao_id, criado_por, atualizado_por
        ) VALUES ($1, 'DOF', $2, $3, $4, $5, $6, $7, $8, $8)
      `,
    [
      id,
      entrada.pessoaId,
      entrada.vinculoId,
      escrita.cifrar('documento', id, 'entrada_cifrada', entrada),
      escrita.cifrar('documento', id, 'resultado_calculo_cifrado', resultado),
      versao.template_id,
      versao.regra_id,
      usuarioId,
    ],
  );
}

async function inserirPeriodoInicial(cliente: PoolClient, id: string, entrada: SolicitarCalculoDof): Promise<void> {
  await cliente.query(
    `
        INSERT INTO documentos.documento_periodo (id, documento_id, ordem, inicio, fim)
        VALUES ($1, $2, 1, $3, $4)
      `,
    [randomUUID(), id, entrada.inicio, entrada.fim],
  );
}

async function registrarBlocosIniciais(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  blocos: BlocoDof[],
): Promise<Mudanca[]> {
  if (blocos.length === 0) return [];
  await inserirBlocos(
    cliente,
    escrita,
    id,
    blocos.map((bloco, indice) => ({ bloco, ordem: indice + 1 })),
  );
  return blocos.map((bloco, indice) => ({
    campo: `blocos.${bloco.id}`,
    anterior: null,
    novo: { ...bloco, ordem: indice + 1 },
  }));
}

async function registrarProcessoInicial(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  processo: string | null,
): Promise<Mudanca[]> {
  if (processo === null) return [];
  await cliente.query('UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2 AND revisao = 1', [
    escrita.cifrar('documento', id, 'processo_cifrado', processo),
    id,
  ]);
  return [{ campo: 'processo', anterior: null, novo: processo }];
}

/** Cria rascunho autorizado calculado pela fonte bloqueada e registra período e ajustes na mesma transação. */
export async function criarRascunho(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  dados: CriarRascunhoDof,
): Promise<RascunhoDof> {
  const { escrita } = dependencias;
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('criar_rascunho'));
    const entrada = entradaOrdenada(dados.calculo);
    const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
      evento: 'rascunho_fonte_ocupada',
      alvo: 'vinculo',
      alvoId: entrada.vinculoId,
      pessoaId: null,
      mensagem: MENSAGEM_FONTE_OCUPADA_SALVAR,
    });
    if (fonteOcupada) return fonteOcupada;
    const processo = dados.processo ?? null;
    const processoInvalido = validarProcessoContraMascaras(processo, dependencias.mascarasProcesso);
    if (processoInvalido) return processoInvalido;
    const calculo = await calcularDofNaTransacao(cliente, sessao, ip, entrada, dados.admissaoEsperada);
    if ('erro' in calculo) return { falha: { tipo: 'invalido', mensagem: calculo.erro } };
    if ('conflito' in calculo) {
      const { vinculoId, pessoaId } = entrada;
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_admissao_alterada', 'vinculo', vinculoId, pessoaId, ip);
      return { falha: { tipo: 'conflito', mensagem: calculo.conflito } };
    }
    const versao = await buscarVersoesProvisorias(cliente);
    const id = randomUUID();
    await inserirDocumentoDof(
      cliente,
      escrita,
      id,
      { entrada, resultado: calculo.resultado },
      versao,
      sessao.usuario.id,
    );
    await inserirPeriodoInicial(cliente, id, entrada);
    // O primeiro salvamento é a criação, decidida pelo servidor (D4, R5): o motivo é dispensado e, sem ele,
    // fica registrado o texto fixo; quem e quando ficam em ajuste_campo.usuario_id/em e na auditoria.
    const motivo = dados.motivo ?? MOTIVO_CRIACAO_DOF;
    const alteracoes = mudancas(null, entrada);
    alteracoes.push(...(await registrarBlocosIniciais(cliente, escrita, id, dados.blocos ?? [])));
    alteracoes.push(...(await registrarProcessoInicial(cliente, escrita, id, processo)));
    await escrita.registrarAjustes(cliente, id, sessao.usuario.id, motivo, alteracoes);
    await auditarConsultaFuncional(cliente, sessao, 'rascunho_criado', 'documento', id, entrada.pessoaId, ip);
    const operacao = { cliente, sessao, ip, id };
    return {
      valor: await relerRascunhoDoAutor(dependencias, operacao, 'Rascunho recém-criado não pôde ser recuperado.'),
    };
  });
  return concluir(tentativa);
}
