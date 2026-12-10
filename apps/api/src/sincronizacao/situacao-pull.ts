// Situação do pull para a tela e resumo sem dado pessoal para a tela e a auditoria.
import type { ConfiguracaoSincronizacao, ModoPull, RelatorioCarga, SituacaoSincronizacao } from '@sisdoc/contratos';
import { estaSuspenso, periodoMinutos } from './agenda-pull';
import type { LinhaEstado } from './estado-pull';

export const MENSAGEM_NAO_CONFIGURADA =
  'O pull da API externa não está configurado; ' +
  'preencha o bloco "sincronizacao" da configuração externa e reinicie o serviço.';
export const MENSAGEM_PULL_EM_ANDAMENTO = 'Já existe um pull em andamento; aguarde a conclusão.';
export const LIMITE_FALHAS_DISJUNTOR = 5;

export function montarSituacao(
  config: ConfiguracaoSincronizacao | undefined,
  estado: LinhaEstado | null,
  agora: number,
  emAndamento: boolean,
): SituacaoSincronizacao {
  const iso = (data: Date | null | undefined): string | null => (data ? data.toISOString() : null);
  const suspensoAte = estado?.suspenso_ate;
  const suspenso = estaSuspenso(suspensoAte, agora) ? suspensoAte : null;
  return {
    configurada: !!config,
    intervaloMinutos: config && !config.horarios ? config.intervaloMinutos : null,
    horarios: config?.horarios ?? null,
    emAndamento,
    ultimoSucessoEm: iso(estado?.ultimo_sucesso_em),
    ultimaTentativaEm: iso(estado?.ultima_tentativa_em),
    proximoPrevistoEm: config ? iso(estado?.proximo_previsto_em) : null,
    ultimoResultado: estado?.ultimo_resultado ?? null,
    ultimaCargaId: estado?.ultima_carga_id ?? null,
    falhasConsecutivas: estado?.falhas_consecutivas ?? 0,
    suspensoAte: iso(suspenso),
    avisoAtraso:
      !!config &&
      (!estado?.ultimo_sucesso_em || agora - estado.ultimo_sucesso_em.getTime() > 2 * periodoMinutos(config) * 60000),
  };
}

/** Resumo sem dado pessoal para a tela e a auditoria. */
export function resumirPull(modo: ModoPull, itens: number, relatorio: RelatorioCarga, gravou: boolean): string {
  const somar = (campo: 'incluir' | 'alterar'): number =>
    Object.values(relatorio.contagens).reduce((t, c) => t + (c?.[campo] ?? 0), 0);
  const ocorrencias = relatorio.ocorrencias.length + relatorio.ocorrenciasOmitidas;
  const lidos = `Pull ${modo}: ${itens} ${itens === 1 ? 'item lido' : 'itens lidos'}`;
  if (!gravou) return `${lidos}; sem mudanças.`;
  return `${lidos}, ${somar('incluir')} inclusões, ${somar('alterar')} alterações, ${ocorrencias} ocorrências para conferência.`;
}
