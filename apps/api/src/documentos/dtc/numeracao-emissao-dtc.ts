import type { SnapshotEmissaoDtc, TipoDtc } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { dataEmSaoPaulo } from '../../data';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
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
  await cliente.query(
    `
        INSERT INTO documentos.numeracao (tipo, ano, sufixo) VALUES ($1, $2, '') ON CONFLICT (tipo, ano) DO NOTHING
      `,
    [tipo, ano],
  );
  const numeracao = await cliente.query<{ sufixo: string }>(
    `
        SELECT sufixo FROM documentos.numeracao WHERE tipo = $1 AND ano = $2 FOR UPDATE
      `,
    [tipo, ano],
  );
  if (!numeracao.rows[0]) throw new Error('A numeração da DTC não pôde ser reservada.');
  const reservado = await cliente.query<{ ultimo_numero: string }>(
    `
        UPDATE documentos.numeracao SET ultimo_numero = ultimo_numero + 1 WHERE tipo = $1 AND ano = $2
        RETURNING ultimo_numero::text
      `,
    [tipo, ano],
  );
  const numero = Number(reservado.rows[0].ultimo_numero);
  if (!Number.isSafeInteger(numero) || numero < 1) throw new Error('O número reservado para a DTC é inválido.');
  return { numero, ano, numeroFormatado: `N° ${numero}${numeracao.rows[0].sufixo}/${ano}`, dataEmissao };
}

/** Grava emissão, vínculo com a aprovação, pedido de PDF e a transição para emitido, nessa ordem. */
export async function gravarEmissaoDtc(
  cliente: PoolClient,
  protetor: ProtetorDados,
  emissao: EmissaoDtcParaGravar,
): Promise<void> {
  const { emissaoId, id, linha } = emissao;
  await cliente.query(
    `
        INSERT INTO documentos.emissao
          (id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
    [
      emissaoId,
      id,
      linha.tipo,
      emissao.ano,
      emissao.numero,
      emissao.numeroFormatado,
      emissao.chave,
      protetor.cifrar(Buffer.from(JSON.stringify(emissao.snapshot), 'utf8'), {
        schema: 'documentos',
        tabela: 'emissao',
        registroId: emissaoId,
        campo: 'snapshot_cifrado',
      }),
      emissao.usuarioId,
    ],
  );
  await cliente.query(
    `
        INSERT INTO documentos.emissao_aprovacao (emissao_id, aprovacao_id, tipo) VALUES ($1, $2, $3)
      `,
    [emissaoId, emissao.aprovacaoId, linha.tipo],
  );
  await cliente.query(
    `
        INSERT INTO documentos.job_pdf (id, emissao_id, status) VALUES ($1, $2, 'pendente')
      `,
    [randomUUID(), emissaoId],
  );
  const atualizado = await cliente.query(
    `
        UPDATE documentos.documento SET status = 'emitido', atualizado_por = $2, atualizado_em = now()
        WHERE id = $1 AND status = 'conferido' AND revisao = $3
      `,
    [id, emissao.usuarioId, linha.revisao],
  );
  if (atualizado.rowCount !== 1) throw new Error('A transição para emitido não pôde ser registrada.');
}
