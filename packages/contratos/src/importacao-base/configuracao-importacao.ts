// Bloco `importacao` de aplicacao.json (spec 003, contracts/configuracao.md, seção 1; research.md R1, R2, R22).
import { z } from 'zod';

export const configuracaoImportacaoSchema = z.strictObject({
  /** Onde o pacote recebido fica só durante a leitura (FR-067): absoluto, fora do repositório e do PDF. */
  diretorioPacotes: z.string().min(1),
  /** Liga o envio e a gravação da base (R22); na Produção, só o responsável liga, depois do SC-012. */
  base18Liberada: z.boolean().default(false),
  /** Com `teste`, a CLI roda sem a liberação (medição e aceite no servidor de teste). */
  ambiente: z.enum(['producao', 'teste']).default('producao'),
  /** `--max-old-space-size` do processo filho. */
  memoriaProcessoMb: z.number().int().min(256).max(2048).default(512),
  /** Folga entre lotes, se a medição do SC-005 pedir. */
  pausaEntreLotesMs: z.number().int().min(0).max(5000).default(0),
  /** O banco só permite apagar ocorrências de conferências descartadas depois de 30 dias (R24). */
  retencaoDescartadasDias: z.number().int().min(30).max(365).default(30),
});

export type ConfiguracaoImportacao = z.infer<typeof configuracaoImportacaoSchema>;
