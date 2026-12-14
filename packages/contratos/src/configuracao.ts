// Arquivo de configuração da instalação (porta, banco, proxy, chaves e serviços opcionais).
import { z } from 'zod';
import { configuracaoImportacaoSchema } from './importacao-base/configuracao-importacao';
import { configuracaoProcessosSchema } from './processo';
import { configuracaoSincronizacaoSchema } from './sincronizacao';

const porta = z.number().int().min(1).max(65535);
const chave = z.string().regex(/^[A-Za-z0-9+/]{43}=$/);
/** Origem HTTPS sem caminho; URL inválida é rejeitada pela validação, sem lançar exceção. */
const origemHttps = z.url({ protocol: /^https$/ }).refine((valor) => {
  try {
    return new URL(valor).origin === valor;
  } catch {
    return false;
  }
});

export const configuracaoSchema = z.strictObject({
  porta,
  banco: z.strictObject({
    host: z.literal('127.0.0.1'),
    porta,
    nome: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .max(63),
    usuario: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .max(63),
    senha: z.string().min(1),
  }),
  /** Endereço HTTPS que o navegador usa; o TLS termina no proxy e a API escuta HTTP em loopback. */
  proxy: z.strictObject({
    origemPublica: origemHttps,
  }),
  chaves: z.strictObject({
    cifra: chave,
    hmac: chave,
  }),
  seguranca: z
    .strictObject({
      listaSenhas: z.string().min(1),
    })
    .optional(),
  processos: configuracaoProcessosSchema.optional(),
  pdf: z
    .strictObject({
      diretorio: z.string().min(1),
    })
    .optional(),
  sincronizacao: configuracaoSincronizacaoSchema.optional(),
  /** Importação da base de 18 tabelas (spec 003); sem o bloco, a importação aparece como não configurada. */
  importacao: configuracaoImportacaoSchema.optional(),
});

export type Configuracao = z.infer<typeof configuracaoSchema>;
