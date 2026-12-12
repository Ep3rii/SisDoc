import { buscarServidoresQuerySchema, cpfSchema } from '@sisdoc/contratos';
import { ErroApi } from '../../infraestrutura/api';
import type { Consulta } from './memoria-busca';

const CPF_PONTUADO = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
const SO_DIGITOS_OU_MATRICULA = /^\d+(?:-\d+)*$/;

/**
 * Infere o critério pelo termo digitado. CPF pontuado é sempre tratado como CPF (válido ou não, para a
 * recusa dizer que o CPF está errado em vez de buscar por nome); 11 dígitos sem pontuação vão sem tipo,
 * porque podem ser CPF ou matrícula 2 (a matrícula tem no máximo 10 caracteres) e a API procura pelos dois;
 * demais números ou matrículas com sufixo são matrícula exata; o resto é nome.
 */
function inferirConsulta(q: string): Consulta {
  if (CPF_PONTUADO.test(q)) {
    const cpf = cpfSchema.safeParse(q);
    return { q: cpf.success ? cpf.data : q, tipo: 'cpf' };
  }
  if (/^\d{11}$/.test(q)) return { q };
  return { q, tipo: SO_DIGITOS_OU_MATRICULA.test(q) ? 'matricula' : 'nome' };
}

/** Consulta pronta para a busca, ou o erro 400 que explica a recusa do termo digitado (já sem espaços nas pontas). */
export function consultaValidada(digitado: string): Consulta | ErroApi {
  const consulta = inferirConsulta(digitado);
  const resultado = buscarServidoresQuerySchema.safeParse(consulta);
  if (!resultado.success || (consulta.tipo && !resultado.data.tipo) || !resultado.data.q)
    return new ErroApi(
      400,
      consulta.tipo === 'cpf'
        ? 'Informe um CPF válido: confira os dígitos verificadores.'
        : 'Informe nome com ao menos três caracteres, CPF ou matrícula exata, como 15-1.',
    );
  return resultado.data.tipo
    ? { q: resultado.data.q, tipo: resultado.data.tipo, termo: digitado }
    : { q: resultado.data.q, termo: digitado };
}
