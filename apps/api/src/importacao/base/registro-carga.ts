// Registro da carga da base no envio (spec 003, FR-032, FR-046, FR-064): versões do de-para, do catálogo e das
// correspondências, arquivos reconhecidos, a conferência anterior substituída e o preparo esvaziado, numa
// transação. A recusa antes da leitura também fica registrada, com a regra e o arquivo.
import { createHash } from 'node:crypto';
import { CONTEUDO_CATALOGO, DEPARA_BASE, serializarArtefato, VERSAO_CATALOGO, VERSAO_DEPARA } from '@sisdoc/contratos';
import type { ArquivoDoPacote } from './leitura/regras-pacote';
import type { ClienteSql } from './preparo/escritor-preparo';
import { esvaziarPreparo } from './preparo/limpeza-preparo';

export type NovaCarga = {
  id: string;
  usuarioId: string;
  hashPacote: string;
  dataCorte: string;
  manifesto: boolean;
};

const ARTEFATOS = [
  { tipo: 'depara', versao: VERSAO_DEPARA, conteudo: DEPARA_BASE },
  { tipo: 'catalogo', versao: VERSAO_CATALOGO, conteudo: CONTEUDO_CATALOGO },
] as const;

/** Grava cada versão na primeira conferência dela; a mesma versão com outro conteúdo é um erro de build. */
async function registrarVersoes(cliente: ClienteSql): Promise<void> {
  for (const artefato of ARTEFATOS) {
    const texto = serializarArtefato(artefato.conteudo);
    const sha256 = createHash('sha256').update(texto, 'utf8').digest('hex');
    await cliente.query(
      `INSERT INTO importacao.versao_artefato (tipo, versao, sha256, conteudo) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (tipo, versao) DO NOTHING`,
      [artefato.tipo, artefato.versao, sha256, texto],
    );
    const gravado = (await cliente.query(
      'SELECT sha256 FROM importacao.versao_artefato WHERE tipo = $1 AND versao = $2',
      [artefato.tipo, artefato.versao],
    )) as { rows: { sha256: string }[] };
    if (gravado.rows[0]?.sha256 !== sha256) throw new Error(`A versão ${artefato.versao} do ${artefato.tipo} mudou.`);
  }
}

/** Versão vigente de cada tipo de correspondência (a mais recente), ou nulo se ainda não houver. */
async function versoesCorrespondencia(cliente: ClienteSql): Promise<Record<string, number | null>> {
  const resultado = (await cliente.query(
    `SELECT t.tipo, (SELECT max(v.versao) FROM importacao.correspondencia_versao v WHERE v.tipo = t.tipo) AS versao
       FROM unnest(ARRAY['afastamento', 'ferias_status', 'cod_vinculo', 'tipo_mudanca']) AS t(tipo)`,
  )) as { rows: { tipo: string; versao: number | null }[] };
  return Object.fromEntries(resultado.rows.map((linha) => [linha.tipo, linha.versao]));
}

/**
 * Cria a carga `conferindo` (o índice único recusa a segunda ativa), descarta a conferência `conferida` que ainda
 * exista e esvazia o preparo. Roda dentro da transação de quem chama.
 */
export async function criarCargaConferindo(
  cliente: ClienteSql,
  carga: NovaCarga,
  arquivos: readonly ArquivoDoPacote[],
): Promise<void> {
  await registrarVersoes(cliente);
  await cliente.query(
    `UPDATE importacao.carga SET situacao = 'descartada', motivo_descarte = 'substituida', concluida_em = now()
      WHERE situacao = 'conferida'`,
  );
  await cliente.query(
    `INSERT INTO importacao.carga
            (id, canal, modo, formato, usuario_id, hash_pacote, situacao, fase, data_corte, manifesto,
             versao_depara, versao_catalogo, versoes_correspondencia, pulso_em)
     VALUES ($1, 'arquivo', 'completa', 'base18', $2, $3, 'conferindo', 'recebendo', $4, $5, $6, $7, $8::jsonb, now())`,
    [
      carga.id,
      carga.usuarioId,
      carga.hashPacote,
      carga.dataCorte,
      carga.manifesto,
      VERSAO_DEPARA,
      VERSAO_CATALOGO,
      JSON.stringify(await versoesCorrespondencia(cliente)),
    ],
  );
  for (const arquivo of arquivos)
    await cliente.query(
      'INSERT INTO importacao.carga_arquivo (carga_id, nome, planilha, ano) VALUES ($1, $2, $3, $4)',
      [carga.id, arquivo.nome, arquivo.planilha, arquivo.ano],
    );
  await esvaziarPreparo(cliente);
}

/** Recusa antes da leitura (diretório central, manifesto, formato antigo): a carga fica `recusada`. */
export async function registrarRecusa(cliente: ClienteSql, carga: NovaCarga, motivo: string): Promise<void> {
  await cliente.query(
    `INSERT INTO importacao.carga
            (id, canal, modo, formato, usuario_id, hash_pacote, situacao, data_corte, manifesto, motivo_recusa,
             concluida_em)
     VALUES ($1, 'arquivo', 'completa', 'base18', $2, $3, 'recusada', $4, $5, $6, now())`,
    [carga.id, carga.usuarioId, carga.hashPacote, carga.dataCorte, carga.manifesto, motivo],
  );
}
