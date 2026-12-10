import { z } from 'zod';
import { configuracaoProcessosSchema, configuracaoSchema } from '@sisdoc/contratos';

const identificador = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
  .max(63);
const porta = z.number().int().min(1).max(65535);
const caminho = z.string().min(1);
export const opcoesSchema = z
  .strictObject({
    raiz: caminho,
    porta,
    banco: z.strictObject({
      porta,
      nome: identificador,
      migrador: identificador,
      senhaMigrador: z.string().min(12),
      usuario: identificador,
      senha: z.string().min(12),
    }),
    /** Endereço HTTPS atendido pelo proxy (ex.: https://sisdoc.local); a API não termina TLS. */
    origemPublica: configuracaoSchema.shape.proxy.shape.origemPublica,
    /** Windows: SID da conta do serviço. Linux: nome do usuário do sistema que executa o serviço. */
    contaServico: z.string().trim().min(1).max(256),
    listaSenhas: caminho,
    processos: configuracaoProcessosSchema.optional(),
    /** Primeiro administrador; ausente quando os usuários vêm de um arquivo exportado. */
    administrador: z
      .strictObject({
        matricula: z.string().trim().min(1).max(100),
        nome: z.string().trim().min(3).max(200),
        senha: z.string().min(10).max(1024),
      })
      .optional(),
    /** Usuários preservados de outra instalação (``npm run exportar-usuarios``), com o SHA-256 conferido. */
    usuarios: z
      .strictObject({
        arquivo: caminho,
        sha256: z
          .string()
          .trim()
          .regex(/^[0-9a-fA-F]{64}$/),
      })
      .optional(),
  })
  .refine(
    (opcoes) => (opcoes.administrador === undefined) !== (opcoes.usuarios === undefined),
    'Informe o administrador ou o arquivo de usuários, e não os dois.',
  );

export type OpcoesInstalacao = z.input<typeof opcoesSchema>;
export type OpcoesInstalacaoValidadas = z.infer<typeof opcoesSchema>;
