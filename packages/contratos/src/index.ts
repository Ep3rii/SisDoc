import { z } from 'zod';
import { configuracaoProcessosSchema } from './processo';
import { configuracaoSincronizacaoSchema } from './sincronizacao';

export * from './dominio';
export * from './autenticacao';
export * from './identificadores';
export * from './paginacao';
export * from './servidores';
export * from './calculo';
export * from './blocos-dof';
export * from './encaminhamento-documento';
export * from './previa-dof';
export * from './conferencia-dof';
export * from './rascunho-dof';
export * from './processo';
export * from './emissao';
export * from './dtc';
export * from './regras-conteudo-dtc';
export * from './documento-dtc';
export * from './operacoes-dtc';
export * from './snapshot-emissao-dtc';
export * from './sincronizacao';
export * from './ajustes-cadastro';
export * from './lista-documentos';
export * from './modelo';
export * from './carga';
export * from './mensagens-validacao';
export * from './rotulos-carga';
export * from './permissoes';
export * from './pendencias';
export * from './frases-auditoria';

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
});

export type Configuracao = z.infer<typeof configuracaoSchema>;
