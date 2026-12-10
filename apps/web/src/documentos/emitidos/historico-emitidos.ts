import type { FiltrosBuscaEmissoes } from '../../infraestrutura/documentos.api';
import { numeroComAno } from './filtros-emitidos';

const CHAVE_CURSORES = 'cursoresEmitidos';
const CHAVE_ASSINATURA = 'assinaturaEmitidos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Assinatura da busca no history.state: um resumo numérico (FNV-1a, em hexadecimal) dos filtros, em que o termo entra
 * só como "havia termo"; o history.state guarda só identificadores (contracts/rotas-web.md §4).
 */
function assinatura(consulta: FiltrosBuscaEmissoes): string {
  const texto = JSON.stringify({
    ...consulta,
    q: consulta.q ? 1 : 0,
    numero: consulta.numero && !numeroComAno(consulta.numero) ? 1 : (consulta.numero ?? 0),
  });
  let resumo = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) resumo = Math.imul(resumo ^ texto.charCodeAt(i), 0x01000193) >>> 0;
  return resumo.toString(16);
}

/** Pilha de cursores guardada na entrada do histórico, se for da mesma busca. */
export function cursoresGuardados(consulta: FiltrosBuscaEmissoes): Array<string | undefined> {
  const estado: unknown = window.history.state;
  if (!estado || typeof estado !== 'object') return [undefined];
  const registro = estado as Record<string, unknown>;
  const pilha = registro[CHAVE_CURSORES];
  if (
    registro[CHAVE_ASSINATURA] !== assinatura(consulta) ||
    !Array.isArray(pilha) ||
    pilha[0] !== null ||
    !pilha.slice(1).every((cursor) => typeof cursor === 'string' && UUID.test(cursor))
  )
    return [undefined];
  return pilha.map((cursor: string | null) => cursor ?? undefined);
}

/** A pilha de cursores vai à entrada do histórico (só UUIDs), com a assinatura da busca, para Voltar/F5 na mesma página. */
export function guardarCursoresNoHistorico(
  pilha: ReadonlyArray<string | undefined>,
  consulta: FiltrosBuscaEmissoes,
): void {
  const estado: unknown = window.history.state;
  window.history.replaceState(
    {
      ...(estado && typeof estado === 'object' ? estado : {}),
      [CHAVE_CURSORES]: pilha.map((item) => item ?? null),
      [CHAVE_ASSINATURA]: assinatura(consulta),
    },
    '',
    window.location.href,
  );
}
