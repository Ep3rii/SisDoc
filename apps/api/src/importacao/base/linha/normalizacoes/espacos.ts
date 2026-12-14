// G10: espaço no início ou no fim do valor é retirado, com a ocorrência `normalizada` (spec 003, FR-024).
import { normalizacao, semMudanca, type PassoCampo } from '../ocorrencia-linha';

export function apararEspacos(campo: string, texto: string): PassoCampo {
  const aparado = texto.trim();
  return aparado === texto
    ? semMudanca(texto)
    : { texto: aparado, ocorrencia: normalizacao('G10', campo, texto, aparado) };
}
