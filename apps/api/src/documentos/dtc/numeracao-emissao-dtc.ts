import type { SnapshotEmissaoDtc, TipoDtc } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { dataEmSaoPaulo } from '../../data';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import { registrarEmissao, reservarNumeroEmissao } from '../gravacao-emissao';
import type { LinhaDtc } from './linha-dtc';

/** Número oficial reservado para a emissão, com a data de emissão em São Paulo. */
export type NumeroReservadoDtc = { numero: number; ano: number; numeroFormatado: string; dataEmissao: string };

/** Emissão pronta para gravar: número reservado, snapshot validado e aprovação usada. */
export type EmissaoDtcParaGravar = {
  emissaoId: string;
  id: string;
  linha: LinhaDtc;
  numero: number;
  ano: number;
  numeroFormatado: string;
  chave: string;
  snapshot: SnapshotEmissaoDtc;
  aprovacaoId: string;
  usuarioId: string;
};

/** Reserva o próximo número do tipo no ano da emissão, travando a linha da numeração até o fim da transação. */
export async function reservarNumeroDtc(cliente: PoolClient, tipo: TipoDtc, agora: Date): Promise<NumeroReservadoDtc> {
  const dataEmissao = dataEmSaoPaulo(agora);
  const ano = Number(dataEmissao.slice(0, 4));
  // Sufixo vazio: a numeração oficial das DTCs não foi definida (decisão 023).
  const reservado = await reservarNumeroEmissao(cliente, tipo, ano, '', 'DTC');
  return { numero: reservado.numero, ano, numeroFormatado: reservado.numeroFormatado, dataEmissao };
}

/** Grava emissão, vínculo com a aprovação, pedido de PDF e a transição para emitido, nessa ordem. */
export async function gravarEmissaoDtc(
  cliente: PoolClient,
  protetor: ProtetorDados,
  emissao: EmissaoDtcParaGravar,
): Promise<void> {
  const { emissaoId, id, linha } = emissao;
  await registrarEmissao(cliente, {
    emissaoId,
    documentoId: id,
    tipo: linha.tipo,
    ano: emissao.ano,
    numero: emissao.numero,
    numeroFormatado: emissao.numeroFormatado,
    chave: emissao.chave,
    snapshotCifrado: protetor.cifrar(Buffer.from(JSON.stringify(emissao.snapshot), 'utf8'), {
      schema: 'documentos',
      tabela: 'emissao',
      registroId: emissaoId,
      campo: 'snapshot_cifrado',
    }),
    aprovacaoId: emissao.aprovacaoId,
    usuarioId: emissao.usuarioId,
    revisao: linha.revisao,
  });
}
