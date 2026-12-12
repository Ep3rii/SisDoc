// Agenda do pull: horários fixos (hora local) ou intervalo, e o disjuntor de falhas seguidas.
import type { ConfiguracaoSincronizacao } from '@sisdoc/contratos';

/** Próximo pull: o próximo horário fixo (hora local) depois de `agora`, ou `agora` + intervalo. */
export function proximoPull(config: ConfiguracaoSincronizacao, agora: Date): Date {
  if (!config.horarios) return new Date(agora.getTime() + config.intervaloMinutos * 60000);
  const horarios = config.horarios;
  const candidatos = [0, 1]
    .flatMap((dias) =>
      horarios.map((horario) => {
        const [hora, minuto] = horario.split(':').map(Number);
        return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + dias, hora, minuto, 0, 0);
      }),
    )
    .filter((data) => data.getTime() > agora.getTime());
  // Sem valor inicial: em empate fica o primeiro candidato.
  return candidatos.reduce((menor, data) => (data < menor ? data : menor));
}

/** Período nominal entre pulls (maior intervalo entre horários fixos, ou o intervalo configurado). */
export function periodoMinutos(config: ConfiguracaoSincronizacao): number {
  if (!config.horarios) return config.intervaloMinutos;
  const minutos = config.horarios.map((h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3))).sort((a, b) => a - b);
  return Math.max(...minutos.map((m, i) => (i === 0 ? m + 1440 - minutos[minutos.length - 1] : m - minutos[i - 1])));
}

/** Disjuntor aberto: há suspensão registrada e ela ainda não venceu. */
export function estaSuspenso(suspensoAte: Date | null | undefined, agoraMs: number): suspensoAte is Date {
  return !!suspensoAte && suspensoAte.getTime() > agoraMs;
}

/** Pull atrasado: nunca houve sucesso ou o último passou de dois períodos nominais. */
export function pullAtrasado(
  config: ConfiguracaoSincronizacao,
  ultimoSucessoEm: Date | null | undefined,
  agoraMs: number,
): boolean {
  return !ultimoSucessoEm || agoraMs - ultimoSucessoEm.getTime() > 2 * periodoMinutos(config) * 60000;
}
