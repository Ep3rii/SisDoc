import { ultimaDevolucaoDtcSchema, type UltimaDevolucaoDtc } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import { dadoProtegidoInvalido } from '../dado-protegido';
import { MENSAGEM_SO_PARTICIPANTES, participaDoDocumento } from '../participantes';
import type { Tentativa } from '../resultado-transacao';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { falhaDtc, recusarDtcNaoEncontrada } from './recusas-dtc';

type DevolucaoDtc = {
  id: string;
  origem: 'conferida' | 'encaminhada';
  devolvido_por_nome: string;
  devolvido_em: Date;
  motivo_cifrado: Buffer;
};

/** A devolução mais recente entre a da DTC conferida e o encaminhamento devolvido pelo destinatário. */
async function consultarDevolucaoMaisRecente(cliente: PoolClient, id: string): Promise<DevolucaoDtc | undefined> {
  const consulta = await cliente.query<DevolucaoDtc>(
    `
        SELECT id, origem, devolvido_por_nome, devolvido_em, motivo_cifrado FROM (
          SELECT v.id, 'conferida' AS origem, u.nome AS devolvido_por_nome, v.devolvido_em, v.motivo_cifrado, 1 AS prioridade
          FROM documentos.devolucao_conferido_dtc v JOIN seguranca.usuario u ON u.id = v.devolvido_por
          WHERE v.documento_id = $1
          UNION ALL
          SELECT e.id, 'encaminhada' AS origem, u.nome AS devolvido_por_nome, e.recolhido_em, e.motivo_cifrado, 0 AS prioridade
          FROM documentos.encaminhamento_dof e JOIN seguranca.usuario u ON u.id = e.recolhido_por
          WHERE e.documento_id = $1 AND e.recolhido_em IS NOT NULL AND e.recolhido_por <> e.encaminhado_por
        ) devolucoes ORDER BY devolvido_em DESC, prioridade DESC, id DESC LIMIT 1
      `,
    [id],
  );
  return consulta.rows[0];
}

/** Motivo decifrado; undefined quando ilegível (JSON inválido ou dado protegido corrompido). Outros erros sobem. */
function lerMotivoDevolucaoDtc(protetor: ProtetorDados, devolucao: DevolucaoDtc): unknown {
  try {
    return JSON.parse(
      protetor
        .decifrar(devolucao.motivo_cifrado, {
          schema: 'documentos',
          tabela: devolucao.origem === 'conferida' ? 'devolucao_conferido_dtc' : 'encaminhamento_dof',
          registroId: devolucao.id,
          campo: 'motivo_cifrado',
        })
        .toString('utf8'),
    );
  } catch (erro) {
    if (erro instanceof SyntaxError || dadoProtegidoInvalido(erro)) return undefined;
    throw erro;
  }
}

/** Resposta validada pelo contrato; undefined quando o motivo é ilegível ou não passa no contrato. */
function montarUltimaDevolucaoDtc(
  protetor: ProtetorDados,
  id: string,
  revisao: number,
  devolucao: DevolucaoDtc | undefined,
): UltimaDevolucaoDtc | undefined {
  const motivo = devolucao ? lerMotivoDevolucaoDtc(protetor, devolucao) : null;
  if (motivo === undefined) return undefined;
  const resultado = ultimaDevolucaoDtcSchema.safeParse({
    documentoId: id,
    revisao,
    devolucao: devolucao
      ? {
          devolvidoPorNome: devolucao.devolvido_por_nome,
          devolvidoEm: devolucao.devolvido_em.toISOString(),
          origem: devolucao.origem,
          motivo,
        }
      : null,
  });
  return resultado.success ? resultado.data : undefined;
}

/**
 * Motivo da última devolução da DTC (fatia 5; contracts/dtc-encaminhamento-e-devolucao.md §1; R6): a última
 * linha, por data, entre a devolução da DTC conferida e o encaminhamento encerrado por quem não encaminhou
 * (o destinatário), na mesma regra da DOF e das listas. Só participantes leem (o admin nunca, P4); cada leitura
 * grava `devolucao_dtc_consultada`. Motivo ilegível vira conflito auditado, sem expor nada.
 */
export async function consultarUltimaDevolucaoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
): Promise<Tentativa<UltimaDevolucaoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const linha = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['rascunho', 'conferido'],
    compartilharRascunho: true,
  });
  if (!linha) return recusarDtcNaoEncontrada(contexto, id);
  if (!(await participaDoDocumento(cliente, sessao, id))) {
    await auditarConsultaFuncional(cliente, sessao, 'devolucao_dtc_negada', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('proibido', MENSAGEM_SO_PARTICIPANTES);
  }
  const devolucao = await consultarDevolucaoMaisRecente(cliente, id);
  const resultado = montarUltimaDevolucaoDtc(dependencias.protetor, id, linha.revisao, devolucao);
  if (!resultado) {
    await auditarConsultaFuncional(cliente, sessao, 'devolucao_motivo_invalido', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('conflito', 'Não foi possível ler o motivo registrado.');
  }
  await auditarConsultaFuncional(cliente, sessao, 'devolucao_dtc_consultada', 'documento', id, linha.pessoa_id, ip);
  return { valor: resultado };
}
