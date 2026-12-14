// Pulso do processo da importação (spec 003, R1): enquanto a tarefa roda, `pulso_em` é renovado; ao subir, a
// API trata como parada a carga ativa sem pulso há mais de 2 minutos.
import type { ClienteSql } from '../preparo/escritor-preparo';

export const INTERVALO_PULSO_MS = 10_000;
/** Carga ativa sem pulso há mais que isto é tratada como parada do serviço (R1). */
export const LIMITE_SEM_PULSO_SEGUNDOS = 120;

export async function registrarPulso(cliente: ClienteSql, cargaId: string): Promise<void> {
  await cliente.query('UPDATE importacao.carga SET pulso_em = now() WHERE id = $1', [cargaId]);
}

export type Pulso = { parar: () => void };

/** Renova o pulso a cada intervalo, numa conexão do pool (a conexão da tarefa pode estar ocupada num lote). */
export function iniciarPulso(cliente: ClienteSql, cargaId: string, intervaloMs = INTERVALO_PULSO_MS): Pulso {
  const temporizador = setInterval(() => {
    registrarPulso(cliente, cargaId).catch(() => undefined);
  }, intervaloMs);
  temporizador.unref();
  return { parar: () => clearInterval(temporizador) };
}
