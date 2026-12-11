// Regra do termo de busca por tipo, comum à busca de servidores e à consulta de emissões (contracts/emitidos-busca.md:
// `q` segue as regras da busca de servidores). Interna, fora do index.ts.
import { z } from 'zod';
import { cpfSchema } from '../dominio';
import { normalizarNomeBusca } from '../identificadores';

export const tipoBuscaSchema = z.enum(['nome', 'cpf', 'matricula']);
export type TipoBusca = z.infer<typeof tipoBuscaSchema>;

/** Nome com ao menos 3 caracteres pesquisáveis, CPF válido e matrícula de até 15, nesta ordem e sempre em `q`. */
export function validarTermoBusca(tipo: TipoBusca | undefined, q: string, contexto: z.RefinementCtx): void {
  if (tipo === 'nome' && normalizarNomeBusca(q).length < 3) {
    contexto.addIssue({
      code: 'custom',
      path: ['q'],
      message: 'Informe ao menos três caracteres para buscar por nome.',
    });
  }
  if (tipo === 'cpf' && !cpfSchema.safeParse(q).success) {
    contexto.addIssue({ code: 'custom', path: ['q'], message: 'Informe um CPF válido.' });
  }
  if (tipo === 'matricula' && q.length > 15) {
    contexto.addIssue({ code: 'custom', path: ['q'], message: 'Matrícula excede o limite permitido.' });
  }
}
