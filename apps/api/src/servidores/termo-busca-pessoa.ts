import { cpfSchema, normalizarNomeBusca, type TipoBuscaServidor } from '@sisdoc/contratos';
import type { ProtetorDados } from '../seguranca/protecao-dados';

/** Critérios de pessoa extraídos do termo; `null` quando o critério não vale para o termo ou o tipo pedido. */
export type TermoBuscaPessoa = { padraoNome: string | null; matricula: string | null; cpfHash: Buffer | null };

/**
 * Interpreta o termo da busca de pessoas (regras de `/servidores`, também usadas pela busca de emitidos): nome
 * normalizado com pelo menos 3 letras, escapado para `LIKE ... ESCAPE '#'`; CPF válido como HMAC; matrícula de
 * até 15 caracteres. Cada critério só vale quando o tipo pedido o admite (sem tipo, todos valem).
 */
export function interpretarTermoBuscaPessoa(
  termo: string,
  tipo: TipoBuscaServidor | undefined,
  protetor: ProtetorDados,
): TermoBuscaPessoa {
  const nome = normalizarNomeBusca(termo);
  const cpf = cpfSchema.safeParse(termo);
  const padraoNome = (tipo === 'nome' || !tipo) && nome.length >= 3 ? `%${nome.replace(/[#%_]/g, '#$&')}%` : null;
  const matricula = (tipo === 'matricula' || !tipo) && termo.length > 0 && termo.length <= 15 ? termo.trim() : null;
  const cpfHash = (tipo === 'cpf' || !tipo) && cpf.success ? protetor.hashCpf(cpf.data) : null;
  return { padraoNome, matricula, cpfHash };
}
