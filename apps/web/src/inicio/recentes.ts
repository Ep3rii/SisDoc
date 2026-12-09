import { recentesArmazenadosSchema, type RecenteArmazenado } from '@sisdoc/contratos';

/**
 * "Continuar de onde parei" no navegador (fatia 8; FR-024; research.md R11; contracts/rotas-web.md §4): chave por
 * usuário (`sisdoc:recentes:{usuarioId}`), até 5 itens `{ t, id, v?, em }`, só identificadores e a data de abertura.
 * Nome, CPF, matrícula e termo de busca nunca entram aqui: os rótulos vêm de `GET /recentes`, só na memória da tela.
 * Toda leitura e escrita fica em try/catch (armazenamento bloqueado, cota, modo privado) e a leitura valida com Zod:
 * conteúdo fora do formato é descartado e apagado.
 */
export type NovoRecente = { t: 'servidor'; id: string; v?: string } | { t: 'dof' | 'dtc'; id: string };

const MAXIMO = 5;
const chave = (usuarioId: string) => `sisdoc:recentes:${usuarioId}`;

function gravar(usuarioId: string, itens: RecenteArmazenado[]): void {
  try {
    if (itens.length) localStorage.setItem(chave(usuarioId), JSON.stringify(itens));
    else localStorage.removeItem(chave(usuarioId));
  } catch {
    // Sem armazenamento disponível: "Continuar de onde parei" só fica vazio.
  }
}

/** Itens guardados, do mais recente ao mais antigo; vazio quando não há, quando falha ou quando o formato não confere. */
export function lerRecentes(usuarioId: string): RecenteArmazenado[] {
  try {
    const texto = localStorage.getItem(chave(usuarioId));
    if (!texto) return [];
    const lido = recentesArmazenadosSchema.safeParse(JSON.parse(texto));
    if (lido.success) return lido.data;
  } catch {
    // JSON inválido ou armazenamento bloqueado: cai na limpeza abaixo.
  }
  gravar(usuarioId, []);
  return [];
}

/** Põe o item aberto no topo (sem repetir o mesmo servidor ou documento), com a data de agora. */
export function registrarRecente(usuarioId: string, item: NovoRecente): void {
  const atuais = lerRecentes(usuarioId).filter((atual) => atual.t !== item.t || atual.id !== item.id);
  const em = new Date().toISOString();
  const novo: RecenteArmazenado =
    item.t === 'servidor'
      ? { t: 'servidor', id: item.id, ...(item.v ? { v: item.v } : {}), em }
      : { t: item.t, id: item.id, em };
  gravar(usuarioId, [novo, ...atuais].slice(0, MAXIMO));
}

/** Parâmetro `item` de `GET /recentes`: `s:{pessoaId}[:{vinculoId}]`, `d:{id}` (DOF) ou `t:{id}` (DTC). */
export function parametroRecente(item: RecenteArmazenado): string {
  if (item.t === 'servidor') return `s:${item.id}${item.v ? `:${item.v}` : ''}`;
  return `${item.t === 'dof' ? 'd' : 't'}:${item.id}`;
}

/** Tira do armazenamento os itens que a API descartou (sem acesso ou inexistentes). */
export function descartarRecentes(usuarioId: string, descartados: readonly string[]): void {
  if (!descartados.length) return;
  gravar(
    usuarioId,
    lerRecentes(usuarioId).filter((item) => !descartados.includes(parametroRecente(item))),
  );
}
