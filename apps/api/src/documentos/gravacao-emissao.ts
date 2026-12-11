import type { TipoDtc } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

/** Tipo de documento com numeração oficial e emissão gravada. */
type TipoEmissao = 'DOF' | TipoDtc;

/** Aprovação formal vigente da regra do documento e do modelo oficial do tipo emitido. */
export type AprovacaoEmissao = {
  id: string;
  aprovado_por: string;
  referencia_decisao: string;
  aprovado_em: Date;
  regra_id: string;
  regra_codigo: string;
  regra_versao: string;
  template_id: string;
  template_versao: string;
  autor_id: string;
  autor_nome: string;
};

/** Número oficial reservado na numeração do tipo e ano. */
export type NumeroReservadoEmissao = { numero: number; numeroFormatado: string };

/** Emissão pronta para gravar, com o snapshot já cifrado para o próprio `emissaoId`. */
export type RegistroEmissao = {
  emissaoId: string;
  documentoId: string;
  tipo: TipoEmissao;
  ano: number;
  numero: number;
  numeroFormatado: string;
  chave: string;
  snapshotCifrado: Buffer;
  aprovacaoId: string;
  usuarioId: string;
  revisao: number;
};

const SQL_CRIAR_NUMERACAO = `
      INSERT INTO documentos.numeracao (tipo, ano, sufixo) VALUES ($1, $2, $3) ON CONFLICT (tipo, ano) DO NOTHING
    `;
const SQL_TRAVAR_NUMERACAO = `
      SELECT sufixo FROM documentos.numeracao WHERE tipo = $1 AND ano = $2 FOR UPDATE
    `;
const SQL_AVANCAR_NUMERACAO = `
      UPDATE documentos.numeracao SET ultimo_numero = ultimo_numero + 1 WHERE tipo = $1 AND ano = $2
      RETURNING ultimo_numero::text
    `;
const SQL_INSERIR_EMISSAO = `
      INSERT INTO documentos.emissao
        (id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `;
const SQL_INSERIR_APROVACAO_EMISSAO = `
      INSERT INTO documentos.emissao_aprovacao (emissao_id, aprovacao_id, tipo) VALUES ($1, $2, $3)
    `;
const SQL_INSERIR_JOB_PDF = `
      INSERT INTO documentos.job_pdf (id, emissao_id, status) VALUES ($1, $2, 'pendente')
    `;
const SQL_MARCAR_EMITIDO = `
      UPDATE documentos.documento SET status = 'emitido', atualizado_por = $2, atualizado_em = now()
      WHERE id = $1 AND status = 'conferido' AND revisao = $3
    `;

/**
 * Reserva o próximo número do tipo no ano, travando a linha da numeração até o fim da transação. O sufixo
 * inicial só vale para a primeira emissão do ano; depois vale o sufixo gravado na numeração.
 */
export async function reservarNumeroEmissao(
  cliente: PoolClient,
  tipo: TipoEmissao,
  ano: number,
  sufixoInicial: string,
  rotulo: 'DOF' | 'DTC',
): Promise<NumeroReservadoEmissao> {
  await cliente.query(SQL_CRIAR_NUMERACAO, [tipo, ano, sufixoInicial]);
  const numeracao = await cliente.query<{ sufixo: string }>(SQL_TRAVAR_NUMERACAO, [tipo, ano]);
  if (!numeracao.rows[0]) throw new Error(`A numeração da ${rotulo} não pôde ser reservada.`);
  const reservado = await cliente.query<{ ultimo_numero: string }>(SQL_AVANCAR_NUMERACAO, [tipo, ano]);
  const numero = Number(reservado.rows[0].ultimo_numero);
  if (!Number.isSafeInteger(numero) || numero < 1) throw new Error(`O número reservado para a ${rotulo} é inválido.`);
  return { numero, numeroFormatado: `N° ${numero}${numeracao.rows[0].sufixo}/${ano}` };
}

/** Grava emissão, vínculo com a aprovação, pedido de PDF e a transição para emitido, nessa ordem. */
export async function registrarEmissao(cliente: PoolClient, emissao: RegistroEmissao): Promise<void> {
  const { emissaoId, documentoId, tipo } = emissao;
  await cliente.query(SQL_INSERIR_EMISSAO, [
    emissaoId,
    documentoId,
    tipo,
    emissao.ano,
    emissao.numero,
    emissao.numeroFormatado,
    emissao.chave,
    emissao.snapshotCifrado,
    emissao.usuarioId,
  ]);
  await cliente.query(SQL_INSERIR_APROVACAO_EMISSAO, [emissaoId, emissao.aprovacaoId, tipo]);
  await cliente.query(SQL_INSERIR_JOB_PDF, [randomUUID(), emissaoId]);
  const atualizado = await cliente.query(SQL_MARCAR_EMITIDO, [documentoId, emissao.usuarioId, emissao.revisao]);
  if (atualizado.rowCount !== 1) throw new Error('A transição para emitido não pôde ser registrada.');
}
