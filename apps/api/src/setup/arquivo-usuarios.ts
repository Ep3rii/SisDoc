// Arquivo de usuários preservados entre instalações (spec 000-baseline,
// contracts/usuarios-e-instalacao.md): exportado do banco atual e importado pelo instalador.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client, PoolClient } from 'pg';
import { z } from 'zod';
import { papelSchema } from '@sisdoc/contratos';

export const FORMATO_USUARIOS = 'sisdoc-usuarios/1';

const usuarioExportadoSchema = z.strictObject({
  matricula: z.string().trim().min(1).max(100),
  nome: z.string().trim().min(1).max(200),
  email: z.string().max(320).nullable(),
  papel: papelSchema,
  /**
   * Hash de senha exatamente como está no banco de origem (argon2id); o instalador não conhece nem
   * recalcula a senha. Não se valida o formato: preservar é copiar sem alterar.
   */
  senha_hash: z.string().min(1).max(1024),
  ativo: z.boolean(),
  troca_senha_obrigatoria: z.boolean(),
});

export const arquivoUsuariosSchema = z
  .strictObject({
    formato: z.literal(FORMATO_USUARIOS),
    exportado_em: z.iso.datetime(),
    usuarios: z.array(usuarioExportadoSchema).min(1).max(10000),
  })
  .superRefine((arquivo, contexto) => {
    const matriculas = arquivo.usuarios.map((usuario) => usuario.matricula.toLowerCase());
    if (new Set(matriculas).size !== matriculas.length) {
      contexto.addIssue({ code: 'custom', path: ['usuarios'], message: 'O arquivo tem matrículas repetidas.' });
    }
    if (!arquivo.usuarios.some((usuario) => usuario.papel === 'admin' && usuario.ativo)) {
      contexto.addIssue({
        code: 'custom',
        path: ['usuarios'],
        message: 'O arquivo precisa de ao menos um administrador ativo.',
      });
    }
  });

export type ArquivoUsuarios = z.infer<typeof arquivoUsuariosSchema>;

export class ErroArquivoUsuarios extends Error {}

export function sha256(conteudo: Buffer | string): string {
  return createHash('sha256').update(conteudo).digest('hex');
}

/** Lê o arquivo, confere o SHA-256 informado pelo operador e valida o conteúdo. */
export async function lerArquivoUsuarios(caminho: string, sha256Esperado: string): Promise<ArquivoUsuarios> {
  let conteudo: Buffer;
  try {
    conteudo = await readFile(caminho);
  } catch {
    throw new ErroArquivoUsuarios('Não foi possível ler o arquivo de usuários.');
  }
  if (sha256(conteudo) !== sha256Esperado.trim().toLowerCase()) {
    throw new ErroArquivoUsuarios('O SHA-256 do arquivo de usuários não confere com o informado.');
  }
  let json: unknown;
  try {
    json = JSON.parse(conteudo.toString('utf8'));
  } catch {
    throw new ErroArquivoUsuarios('O arquivo de usuários não é um JSON válido.');
  }
  const resultado = arquivoUsuariosSchema.safeParse(json);
  if (!resultado.success) {
    throw new ErroArquivoUsuarios(
      `Arquivo de usuários inválido: ${resultado.error.issues[0]?.message ?? 'conteúdo inesperado'}`,
    );
  }
  return resultado.data;
}

/** Lê os usuários do banco atual no formato do arquivo (somente leitura). */
export async function lerUsuariosDoBanco(cliente: Client | PoolClient): Promise<ArquivoUsuarios> {
  const resultado = await cliente.query<z.infer<typeof usuarioExportadoSchema>>(`
    SELECT matricula, nome, email, papel, senha_hash, ativo, troca_senha_obrigatoria
    FROM seguranca.usuario ORDER BY matricula`);
  return arquivoUsuariosSchema.parse({
    formato: FORMATO_USUARIOS,
    exportado_em: new Date().toISOString(),
    usuarios: resultado.rows,
  });
}

/** Grava os usuários do arquivo num banco recém-criado, dentro da transação do instalador. */
export async function gravarUsuarios(cliente: Client, arquivo: ArquivoUsuarios, gerarId: () => string): Promise<void> {
  for (const usuario of arquivo.usuarios) {
    await cliente.query(
      `
      INSERT INTO seguranca.usuario (id, matricula, nome, email, senha_hash, papel, ativo, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        gerarId(),
        usuario.matricula,
        usuario.nome,
        usuario.email,
        usuario.senha_hash,
        usuario.papel,
        usuario.ativo,
        usuario.troca_senha_obrigatoria,
      ],
    );
  }
}
