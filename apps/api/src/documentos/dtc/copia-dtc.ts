import {
  resultadoCopiaEmitidoSchema,
  snapshotEmissaoDtcSchema,
  type ResultadoCopiaEmitido,
  type SnapshotEmissaoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import { calcularDtc } from '../../calculos/calculo-dtc';
import { dataEmSaoPaulo } from '../../data';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { perfilPermiteAcao } from '../../seguranca/permissoes';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import { tentarBloqueioFonte } from '../contexto-dof';
import type { Tentativa } from '../resultado-transacao';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { inserirRascunhoDtc } from './gravacao-dtc';
import { TIPOS_DTC } from './linha-dtc';
import { falhaDtc } from './recusas-dtc';
import { normalizarConteudoDtc } from './regras-dtc';

/** Emissão oficial da DTC de origem, com o snapshot ainda cifrado. */
type OrigemCopiaDtc = {
  emissao_id: string;
  snapshot_cifrado: Buffer;
  criado_por: string;
  emitido_por: string;
  pessoa_id: string;
  vinculo_id: string;
  tipo: TipoDtc;
  admissao: string | null;
};

async function consultarOrigemDaCopia(cliente: PoolClient, documentoId: string): Promise<OrigemCopiaDtc | undefined> {
  const origem = await cliente.query<OrigemCopiaDtc>(
    `
        SELECT e.id AS emissao_id, e.snapshot_cifrado, d.criado_por, e.emitido_por, d.pessoa_id, d.vinculo_id, d.tipo,
          to_char(v.data_admissao, 'YYYY-MM-DD') AS admissao
        FROM documentos.documento d
        JOIN documentos.emissao e ON e.documento_id = d.id
        JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        WHERE d.id = $1 AND d.tipo = ANY($2::text[]) AND d.status IN ('emitido', 'cancelado')
      `,
    [documentoId, TIPOS_DTC],
  );
  return origem.rows[0];
}

/** Autor, emitente ou perfil com histórico de terceiros que também cria rascunhos. */
function podeCopiarEmissao(sessao: SessaoAutenticada, origem: OrigemCopiaDtc): boolean {
  return (
    origem.criado_por === sessao.usuario.id ||
    origem.emitido_por === sessao.usuario.id ||
    (perfilPermiteAcao(sessao.usuario.papel, 'historico_terceiros') &&
      perfilPermiteAcao(sessao.usuario.papel, 'criar_rascunho'))
  );
}

/** Decifra e valida o snapshot; um snapshot de outra emissão é erro interno. */
function lerSnapshotDaCopia(protetor: ProtetorDados, origem: OrigemCopiaDtc, documentoId: string): SnapshotEmissaoDtc {
  const snapshot = snapshotEmissaoDtcSchema.parse(
    JSON.parse(
      protetor
        .decifrar(origem.snapshot_cifrado, {
          schema: 'documentos',
          tabela: 'emissao',
          registroId: origem.emissao_id,
          campo: 'snapshot_cifrado',
        })
        .toString('utf8'),
    ),
  );
  if (
    snapshot.documentoId !== documentoId ||
    snapshot.emissaoId !== origem.emissao_id ||
    snapshot.tipo !== origem.tipo
  ) {
    throw new Error('O snapshot não pertence à emissão consultada.');
  }
  return snapshot;
}

/** Cria novo pedido a partir de snapshot oficial, recalculando e exigindo novo processo e confirmação. */
export async function copiarEmitidoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  documentoId: string,
): Promise<Tentativa<ResultadoCopiaEmitido>> {
  const { cliente, sessao, ip } = contexto;
  const origem = await consultarOrigemDaCopia(cliente, documentoId);
  if (!origem || !podeCopiarEmissao(sessao, origem)) {
    await auditarConsultaFuncional(cliente, sessao, 'copia_emissao_nao_encontrada', 'documento', documentoId, null, ip);
    return falhaDtc('nao_encontrado', 'DTC emitida não encontrada para cópia.');
  }
  const snapshot = lerSnapshotDaCopia(dependencias.protetor, origem, documentoId);
  if (!(await tentarBloqueioFonte(cliente))) {
    return falhaDtc('conflito', 'A fonte está sendo atualizada. Aguarde e tente copiar novamente.');
  }
  const admissao = snapshot.conteudo.ajustesCadastro?.admissao ?? origem.admissao;
  if (!admissao) {
    return falhaDtc(
      'conflito',
      'A admissão do vínculo não está informada na fonte. Solicite a correção antes de copiar.',
    );
  }
  // A cópia é um novo pedido: processo e confirmação do início ajustado devem ser informados de novo.
  const conteudo = normalizarConteudoDtc({ ...snapshot.conteudo, processo: null, confirmarInicioAjustado: false });
  const calculo = calcularDtc(origem.tipo, conteudo, admissao, dataEmSaoPaulo(new Date()));
  if ('erro' in calculo) return falhaDtc('invalido', calculo.erro);
  const id = await inserirRascunhoDtc(cliente, dependencias.escrita, sessao, {
    tipo: origem.tipo,
    pessoaId: origem.pessoa_id,
    vinculoId: origem.vinculo_id,
    conteudo,
    resultado: calculo.resultado,
    motivo: `Cópia da emissão ${snapshot.numeroFormatado}.`,
  });
  await auditarConsultaFuncional(cliente, sessao, 'dtc_copiada', 'documento', id, origem.pessoa_id, ip);
  const criada = await dependencias.consulta.linha(cliente, sessao, id, { estados: ['rascunho'] });
  if (!criada) throw new Error('Cópia da DTC não pôde ser recuperada.');
  return {
    valor: resultadoCopiaEmitidoSchema.parse({
      documentoId: id,
      revisao: criada.revisao,
      origemEmissaoId: origem.emissao_id,
    }),
  };
}
