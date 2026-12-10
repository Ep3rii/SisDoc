// Dependências e decifragens comuns às consultas do cadastro (busca, detalhe, ficha, referência).
import { cpfSchema } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { decifrarTexto, type ProtetorDados } from '../seguranca/protecao-dados';

/** O que toda operação de consulta do cadastro recebe: o pool e o protetor das chaves locais. */
export type DependenciasServidores = { banco: Pool; protetor: ProtetorDados };

/** Linha de nucleo.dependente como lida pela ficha e pela referência. */
export type LinhaDependente = {
  seq: number;
  nome_cifrado: Buffer;
  cpf_dependente_cifrado: Buffer | null;
  parentesco: string;
  data_nascimento: string;
};

/** CPF da pessoa decifrado e validado (lança se o valor guardado não for um CPF). */
export function cpfDecifrado(protetor: ProtetorDados, pessoaId: string, cifrado: Buffer): string {
  return cpfSchema.parse(decifrarTexto(protetor, pessoaId, 'pessoa', 'cpf_cifrado', cifrado));
}

/** Nome e CPF do dependente decifrados; o registro cifrado é identificado por pessoa e sequência. */
export function dependenteDecifrado(
  protetor: ProtetorDados,
  pessoaId: string,
  linha: LinhaDependente,
): { nome: string | null; cpf: string | null } {
  const registroId = `${pessoaId}/${linha.seq}`;
  return {
    nome: decifrarTexto(protetor, registroId, 'dependente', 'nome_cifrado', linha.nome_cifrado),
    cpf: decifrarTexto(protetor, registroId, 'dependente', 'cpf_dependente_cifrado', linha.cpf_dependente_cifrado),
  };
}
