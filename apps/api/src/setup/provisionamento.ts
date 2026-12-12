import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client, type ClientConfig } from 'pg';
import { z } from 'zod';

/** Local padrão do arquivo com as credenciais do banco, fora do repositório, por sistema operacional. */
export function provisionamentoPadrao(
  plataforma: NodeJS.Platform = process.platform,
  ambiente: NodeJS.ProcessEnv = process.env,
): string {
  if (plataforma === 'win32') {
    return path.win32.join(ambiente.ProgramData ?? 'C:\\ProgramData', 'SisDoc', 'provisionamento', 'banco.json');
  }
  return path.posix.join('/etc', 'sisdoc', 'provisionamento', 'banco.json');
}

const credencialSchema = z.object({
  usuario: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/),
  senha: z.string().min(1),
});

/**
 * Credenciais do papel proprietário (usado pela aprovação de modelos e pela troca do banco, `recriar-banco`)
 * e do papel do aplicativo. A chave `migracao` dos arquivos existentes continua aceita.
 */
export const provisionamentoSchema = z.preprocess(
  (dados) => {
    if (dados && typeof dados === 'object' && !('proprietario' in dados) && 'migracao' in dados) {
      const { migracao, ...resto } = dados as Record<string, unknown>;
      return { ...resto, proprietario: migracao };
    }
    return dados;
  },
  z.object({
    host: z.string().min(1).default('127.0.0.1'),
    porta: z.number().int().min(1).max(65535),
    nome: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/),
    proprietario: credencialSchema,
    aplicativo: credencialSchema,
  }),
);
export type Provisionamento = z.infer<typeof provisionamentoSchema>;

/** Usa SISDOC_PROVISIONAMENTO quando definido; caso contrário, o local padrão do sistema. */
export function arquivoProvisionamento(): string {
  const arquivo = process.env.SISDOC_PROVISIONAMENTO ?? provisionamentoPadrao();
  if (!path.isAbsolute(arquivo)) throw new Error('SISDOC_PROVISIONAMENTO deve indicar um caminho absoluto.');
  return arquivo;
}

/** Lê e valida o arquivo de provisionamento sem expor credenciais nas mensagens de erro. */
export async function lerProvisionamento(arquivo: string): Promise<Provisionamento> {
  let conteudo: string;
  try {
    conteudo = await readFile(arquivo, 'utf8');
  } catch {
    throw new Error(`Não foi possível ler o arquivo de provisionamento do banco em ${arquivo}.`);
  }
  let dados: unknown;
  try {
    dados = JSON.parse(conteudo.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('O arquivo de provisionamento do banco não contém JSON válido.');
  }
  const resultado = provisionamentoSchema.safeParse(dados);
  if (!resultado.success) {
    throw new Error(
      'O arquivo de provisionamento deve conter host, porta, nome, proprietario{usuario,senha} e aplicativo{usuario,senha}.',
    );
  }
  return resultado.data;
}

/** Opções de conexão com o papel proprietário do banco, as mesmas para a aprovação de modelos e a troca do banco. */
export function opcoesConexaoProprietario(provisionamento: Provisionamento): ClientConfig {
  return {
    host: provisionamento.host,
    port: provisionamento.porta,
    database: provisionamento.nome,
    user: provisionamento.proprietario.usuario,
    password: provisionamento.proprietario.senha,
    connectionTimeoutMillis: 5000,
  };
}

/** Abre conexão com o papel proprietário do banco; o chamador encerra o cliente. */
export async function conectarProprietario(provisionamento: Provisionamento): Promise<Client> {
  const cliente = new Client(opcoesConexaoProprietario(provisionamento));
  try {
    await cliente.connect();
  } catch {
    await cliente.end().catch(() => undefined);
    throw new Error('Não foi possível conectar ao banco com a credencial proprietária do provisionamento.');
  }
  return cliente;
}
