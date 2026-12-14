// Entrada do processo da importação (spec 003, R1): a API o cria com `child_process.fork` e lhe passa só a
// configuração, o id da carga e a tarefa. Ele abre o próprio pool (2 conexões) e conversa com a API pelo banco;
// pelo canal do fork vão só as amostras de memória e o desfecho (números, sem dado de linha).
import type { Configuracao } from '@sisdoc/contratos';
import { Pool } from 'pg';
import { opcoesConexaoAplicativo } from '../../../banco';
import { ProtetorDados } from '../../../seguranca/protecao-dados';
import { conferirPacote, type DesfechoConferencia } from './tarefa-conferencia';

export type TarefaImportacao = 'conferir';

export type PedidoTarefa = { tipo: 'iniciar'; configuracao: Configuracao; cargaId: string; tarefa: TarefaImportacao };

export type MensagemProcesso =
  { tipo: 'memoria'; rssMb: number; heapMb: number } | { tipo: 'fim'; desfecho: DesfechoConferencia | 'falha' };

export const INTERVALO_AMOSTRA_MEMORIA_MS = 500;

/** Roda a tarefa com um pool próprio; usada pelo processo filho e pela CLI. */
export async function executarTarefa(pedido: Omit<PedidoTarefa, 'tipo'>): Promise<DesfechoConferencia> {
  const importacao = pedido.configuracao.importacao;
  if (!importacao) throw new Error('A importação da base não está configurada.');
  const pool = new Pool({ ...opcoesConexaoAplicativo(pedido.configuracao), max: 2 });
  try {
    return await conferirPacote(
      { pool, protetor: new ProtetorDados(pedido.configuracao.chaves), importacao },
      pedido.cargaId,
    );
  } finally {
    await pool.end();
  }
}

export function amostraMemoria(): MensagemProcesso {
  const uso = process.memoryUsage();
  return { tipo: 'memoria', rssMb: uso.rss / 1024 ** 2, heapMb: uso.heapUsed / 1024 ** 2 };
}

function enviar(mensagem: MensagemProcesso): void {
  if (process.connected) process.send?.(mensagem);
}

function atenderPedido(pedido: PedidoTarefa): void {
  const amostras = setInterval(() => enviar(amostraMemoria()), INTERVALO_AMOSTRA_MEMORIA_MS);
  enviar(amostraMemoria());
  executarTarefa(pedido)
    .then((desfecho) => enviar({ tipo: 'fim', desfecho }))
    .catch(() => enviar({ tipo: 'fim', desfecho: 'falha' }))
    .finally(() => {
      clearInterval(amostras);
      process.disconnect?.();
    });
}

if (require.main === module) {
  // Sem a API (serviço parado ou derrubado), o processo para; a carga fica sem pulso e é recuperada ao subir.
  process.once('disconnect', () => process.exit(0));
  process.once('message', (mensagem: PedidoTarefa) => atenderPedido(mensagem));
}
