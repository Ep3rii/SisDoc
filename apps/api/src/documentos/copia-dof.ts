import { ServiceUnavailableException } from '@nestjs/common';
import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import {
  resultadoCopiaEmitidoSchema,
  snapshotEmissaoDofSchema,
  type CodigoBlocoDof,
  type ResultadoCopiaEmitido,
  type SnapshotEmissaoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { calcularDofNaTransacao } from '../calculos/calculos';
import { TEMPLATE_DOF_PROVISORIO, VERSAO_BLOCO_VAZIO } from '../esquema/constantes';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { perfilPermiteAcao } from '../seguranca/permissoes';
import { entradaOrdenada, mudancas, tentarBloqueioFonte } from './contexto-dof';
import type { ContextoEmissaoDof, DependenciasEmissaoDof } from './dependencias-emissao-dof';
import type { Falha, Tentativa } from './resultado-transacao';
import { decifrarSnapshotEmissao } from './snapshot-emissao';

type OrigemCopiaDof = {
  emissao_id: string;
  snapshot_cifrado: Buffer;
  criado_por: string;
  emitido_por: string;
  pessoa_id: string;
  admissao: string | null;
};
type ResultadoCalculoCopia = Extract<Awaited<ReturnType<typeof calcularDofNaTransacao>>, { resultado: unknown }>;
type VersoesVigentesDof = { template_id: string; regra_id: string };
/** Rascunho novo a gravar: a entrada da emissão reordenada e o cálculo refeito pela fonte atual. */
type CopiaDof = {
  id: string;
  origemId: string;
  entrada: SolicitarCalculoDof;
  resultado: ResultadoCalculoCopia['resultado'];
  snapshot: SnapshotEmissaoDof;
};

const SQL_ORIGEM_COPIA_DOF = `
        SELECT e.id AS emissao_id, e.snapshot_cifrado, d.criado_por, e.emitido_por, d.pessoa_id,
          to_char(v.data_admissao, 'YYYY-MM-DD') AS admissao
        FROM documentos.documento d
        JOIN documentos.emissao e ON e.documento_id = d.id
        JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        WHERE d.id = $1 AND d.tipo = 'DOF' AND d.status IN ('emitido', 'cancelado')
      `;
const SQL_VERSOES_VIGENTES_DOF = `
        SELECT t.id AS template_id, r.id AS regra_id
        FROM documentos.template_versao t CROSS JOIN documentos.regra_versao r
        WHERE t.tipo = 'DOF' AND t.versao = $1 AND r.codigo = $2 AND r.versao = $3
          AND r.configuracao = $4::jsonb
      `;
const SQL_INSERIR_DOCUMENTO_COPIADO = `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, resultado_calculo_cifrado,
          template_versao_id, regra_versao_id, substitui_id, criado_por, atualizado_por
        ) VALUES ($1, 'DOF', $2, $3, $4, $5, $6, $7, $8, $9, $9)
      `;
const SQL_INSERIR_PERIODO_COPIADO = `
        INSERT INTO documentos.documento_periodo (id, documento_id, ordem, inicio, fim)
        VALUES ($1, $2, 1, $3, $4)
      `;
const SQL_CATALOGO_BLOCOS_DOF = `
        SELECT v.id, t.codigo FROM documentos.bloco_texto t
        JOIN documentos.bloco_versao v ON v.bloco_id = t.id
        WHERE t.ativo AND t.codigo = ANY($1::text[]) AND v.versao = $2
          AND t.tipos_documento @> ARRAY['DOF']::text[]
      `;
const SQL_INSERIR_BLOCO_COPIADO = `
          INSERT INTO documentos.documento_bloco (id, documento_id, bloco_versao_id, ordem, ativo, texto_final_cifrado)
          VALUES ($1, $2, $3, $4, $5, $6)
        `;
const SQL_GRAVAR_PROCESSO_COPIADO = `
        UPDATE documentos.documento SET processo_cifrado = $1, atualizado_por = $2, atualizado_em = now(),
          revisao = revisao + 1 WHERE id = $3
      `;

/** Recusa auditada no documento de origem; a ausência vai sem pessoa, para não revelar a quem ele pertence. */
async function recusarCopia(
  contexto: ContextoEmissaoDof,
  documentoId: string,
  acao: 'copia_emissao_nao_encontrada' | 'copia_emissao_fonte_ocupada',
  pessoaId: string | null,
  falha: Falha,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, acao, 'documento', documentoId, pessoaId, ip);
  return { falha };
}

/** Autor ou emitente; os demais só com histórico de terceiros e permissão de criar rascunho. */
function podeCopiarEmissao(
  sessao: SessaoAutenticada,
  origem: Pick<OrigemCopiaDof, 'criado_por' | 'emitido_por'>,
): boolean {
  return (
    origem.criado_por === sessao.usuario.id ||
    origem.emitido_por === sessao.usuario.id ||
    (perfilPermiteAcao(sessao.usuario.papel, 'historico_terceiros') &&
      perfilPermiteAcao(sessao.usuario.papel, 'criar_rascunho'))
  );
}

/** O snapshot tem de ser da emissão e do documento consultados; o contrário é inconsistência (erro interno). */
function lerSnapshotDaOrigem(
  dependencias: DependenciasEmissaoDof,
  documentoId: string,
  origem: OrigemCopiaDof,
): SnapshotEmissaoDof {
  const snapshot = snapshotEmissaoDofSchema.parse(
    decifrarSnapshotEmissao(dependencias.protetor, origem.emissao_id, origem.snapshot_cifrado),
  );
  if (snapshot.documentoId !== documentoId || snapshot.emissaoId !== origem.emissao_id) {
    throw new Error('O snapshot não pertence à emissão consultada.');
  }
  return snapshot;
}

/** Recalcula pela admissão atual (ou a ajustada na emissão); a falta de admissão recusa sem auditoria. */
async function recalcularCopia(
  contexto: ContextoEmissaoDof,
  entrada: SolicitarCalculoDof,
  admissaoDaFonte: string | null,
): Promise<{ falha: Falha } | ResultadoCalculoCopia> {
  const admissao = entrada.ajustesCadastro?.admissao ?? admissaoDaFonte;
  if (!admissao) {
    return {
      falha: {
        tipo: 'conflito',
        mensagem: 'A admissão do vínculo não está informada na fonte. Solicite a correção antes de copiar.',
      },
    };
  }
  const calculo = await calcularDofNaTransacao(contexto.cliente, contexto.sessao, contexto.ip, entrada, admissao);
  if ('erro' in calculo) return { falha: { tipo: 'invalido', mensagem: calculo.erro } };
  if ('conflito' in calculo) return { falha: { tipo: 'conflito', mensagem: calculo.conflito } };
  return calculo;
}

async function consultarVersoesVigentesDof(cliente: PoolClient): Promise<VersoesVigentesDof> {
  const versoes = await cliente.query<VersoesVigentesDof>(SQL_VERSOES_VIGENTES_DOF, [
    TEMPLATE_DOF_PROVISORIO,
    REGRAS_PLANILHA.codigo,
    REGRAS_PLANILHA.versao,
    JSON.stringify(REGRAS_PLANILHA),
  ]);
  const versao = versoes.rows[0];
  if (!versao) throw new ServiceUnavailableException('As versões de cálculo e modelo não estão disponíveis.');
  return versao;
}

async function inserirDocumentoCopiado(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  copia: CopiaDof,
  versao: VersoesVigentesDof,
): Promise<void> {
  const { cliente, sessao } = contexto;
  const { escrita } = dependencias;
  const { id, entrada } = copia;
  await cliente.query(SQL_INSERIR_DOCUMENTO_COPIADO, [
    id,
    entrada.pessoaId,
    entrada.vinculoId,
    escrita.cifrar('documento', id, 'entrada_cifrada', entrada),
    escrita.cifrar('documento', id, 'resultado_calculo_cifrado', copia.resultado),
    versao.template_id,
    versao.regra_id,
    copia.origemId,
    sessao.usuario.id,
  ]);
  await cliente.query(SQL_INSERIR_PERIODO_COPIADO, [randomUUID(), id, entrada.inicio, entrada.fim]);
}

/** Blocos na ordem do snapshot, com novos UUIDs, ligados à versão vazia vigente de cada código. */
async function inserirBlocosCopiados(
  dependencias: DependenciasEmissaoDof,
  cliente: PoolClient,
  copia: CopiaDof,
): Promise<void> {
  const { blocos } = copia.snapshot;
  const codigos = [...new Set(blocos.map((bloco) => bloco.codigo))];
  const catalogo = await cliente.query<{ id: string; codigo: CodigoBlocoDof }>(SQL_CATALOGO_BLOCOS_DOF, [
    codigos,
    VERSAO_BLOCO_VAZIO,
  ]);
  if (catalogo.rows.length !== codigos.length) {
    throw new ServiceUnavailableException('As versões dos blocos não estão disponíveis para a cópia.');
  }
  const versoesBloco = new Map(catalogo.rows.map((item) => [item.codigo, item.id]));
  for (const [indice, bloco] of blocos.entries()) {
    const blocoId = randomUUID();
    await cliente.query(SQL_INSERIR_BLOCO_COPIADO, [
      blocoId,
      copia.id,
      versoesBloco.get(bloco.codigo),
      indice + 1,
      bloco.ativo,
      dependencias.escrita.cifrar('documento_bloco', blocoId, 'texto_final_cifrado', bloco.texto),
    ]);
  }
}

/** Processo da emissão, ajustes (entrada inteira e processo) com o motivo da cópia e auditoria do novo rascunho. */
async function registrarCopia(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  copia: CopiaDof,
): Promise<void> {
  const { cliente, sessao, ip } = contexto;
  const { escrita } = dependencias;
  const { id, entrada, snapshot } = copia;
  await cliente.query(SQL_GRAVAR_PROCESSO_COPIADO, [
    escrita.cifrar('documento', id, 'processo_cifrado', snapshot.processo),
    sessao.usuario.id,
    id,
  ]);
  const motivo = `Cópia da emissão ${snapshot.numeroFormatado}.`;
  await escrita.registrarAjustes(cliente, id, sessao.usuario.id, motivo, [
    ...mudancas(null, entrada),
    { campo: 'processo', anterior: null, novo: snapshot.processo },
  ]);
  await auditarConsultaFuncional(cliente, sessao, 'rascunho_copiado_de_emissao', 'documento', id, entrada.pessoaId, ip);
}

/** Cria pedido autorizado a partir do snapshot oficial, recalculando pela fonte atual e usando novos UUIDs de blocos. */
export async function copiarDofEmitida(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  documentoId: string,
): Promise<Tentativa<ResultadoCopiaEmitido>> {
  const { cliente, sessao } = contexto;
  const origem = (await cliente.query<OrigemCopiaDof>(SQL_ORIGEM_COPIA_DOF, [documentoId])).rows[0];
  if (!origem || !podeCopiarEmissao(sessao, origem)) {
    return recusarCopia(contexto, documentoId, 'copia_emissao_nao_encontrada', null, {
      tipo: 'nao_encontrado',
      mensagem: 'DOF emitida não encontrada para cópia.',
    });
  }
  const snapshot = lerSnapshotDaOrigem(dependencias, documentoId, origem);
  if (!(await tentarBloqueioFonte(cliente))) {
    return recusarCopia(contexto, documentoId, 'copia_emissao_fonte_ocupada', origem.pessoa_id, {
      tipo: 'conflito',
      mensagem: 'A fonte está sendo atualizada. Aguarde e tente copiar novamente.',
    });
  }
  const entrada = entradaOrdenada(snapshot.entrada);
  const calculo = await recalcularCopia(contexto, entrada, origem.admissao);
  if ('falha' in calculo) return calculo;
  const versao = await consultarVersoesVigentesDof(cliente);
  const copia: CopiaDof = { id: randomUUID(), origemId: documentoId, entrada, resultado: calculo.resultado, snapshot };
  await inserirDocumentoCopiado(dependencias, contexto, copia, versao);
  await inserirBlocosCopiados(dependencias, cliente, copia);
  await registrarCopia(dependencias, contexto, copia);
  const criado = await dependencias.consulta.linha(cliente, copia.id, sessao.usuario.id);
  if (!criado) throw new Error('Rascunho copiado não pôde ser recuperado.');
  return {
    valor: resultadoCopiaEmitidoSchema.parse({
      documentoId: copia.id,
      revisao: criado.revisao,
      origemEmissaoId: origem.emissao_id,
    }),
  };
}
