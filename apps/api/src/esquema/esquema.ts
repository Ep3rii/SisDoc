import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Client } from 'pg';

/** Arquivo copiado para o build ao lado deste módulo (ver script `build` de @sisdoc/api). */
export const ARQUIVO_ESQUEMA = path.join(__dirname, 'esquema.sql');

const PAPEL_VALIDO = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/**
 * Cria todo o banco do SisDoc (schemas, tabelas, funções, gatilhos, privilégios e dados iniciais)
 * a partir do esquema consolidado. Deve ser chamada uma única vez, em banco vazio, pelo papel
 * proprietário e dentro de uma transação aberta pelo chamador; as configurações de sessão do
 * arquivo são locais a essa transação.
 */
export async function aplicarEsquema(cliente: Client, papelAplicativo: string): Promise<void> {
  if (!PAPEL_VALIDO.test(papelAplicativo)) throw new Error('Papel do aplicativo inválido para o esquema.');
  // LF em qualquer sistema: corpos de funções entram no catálogo byte a byte, independentemente do checkout.
  const modelo = (await readFile(ARQUIVO_ESQUEMA, 'utf8')).replace(/\r\n/g, '\n');
  await cliente.query(modelo.replaceAll('{{PAPEL_APLICATIVO}}', `"${papelAplicativo}"`));
  // O arquivo ajusta search_path, row_security etc. só para a carga; o restante da transação volta ao padrão.
  const configuracoes = new Set([
    'search_path',
    ...[...modelo.matchAll(/^SET LOCAL (\w+) = /gm)].map((item) => item[1]),
  ]);
  for (const nome of configuracoes) await cliente.query(`SET LOCAL ${nome} TO DEFAULT`);
}
