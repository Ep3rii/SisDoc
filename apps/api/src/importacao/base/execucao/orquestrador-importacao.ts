// Orquestrador do processo da importação (spec 003, R1): cria o processo filho com o limite de memória da
// configuração e prioridade de CPU abaixo do normal, guarda as amostras de memória e, se o filho morrer no meio
// da conferência, trata a carga como parada do serviço (o mesmo que a recuperação ao subir faria).
import { fork, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { OnModuleDestroy } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import type { RegistroEventos } from '../../../infraestrutura/registro-eventos';
import { esvaziarPreparo } from '../preparo/limpeza-preparo';
import { apagarPacote, caminhoPacote } from '../recebimento/limpeza-pacotes';
import type { MensagemProcesso, PedidoTarefa, TarefaImportacao } from './processo-importacao';
import { descartarCarga } from './transicoes-carga';

export type MemoriaProcesso = { picoRssMb: number; picoHeapMb: number; amostras: number };

const ENTRADA = path.join(__dirname, 'processo-importacao.js');

export class OrquestradorImportacao implements OnModuleDestroy {
  private readonly processos = new Map<string, ChildProcess>();
  private readonly memorias = new Map<string, MemoriaProcesso>();

  constructor(
    private readonly banco: Pool,
    private readonly configuracao: Configuracao,
    private readonly registro: RegistroEventos,
  ) {}

  /** Cria o processo da tarefa; o desfecho aparece na carga, no banco. */
  iniciar(cargaId: string, tarefa: TarefaImportacao): void {
    const memoria = this.configuracao.importacao?.memoriaProcessoMb ?? 512;
    const filho = fork(ENTRADA, [], { execArgv: [`--max-old-space-size=${memoria}`], stdio: 'ignore' });
    this.processos.set(cargaId, filho);
    this.memorias.set(cargaId, { picoRssMb: 0, picoHeapMb: 0, amostras: 0 });
    this.baixarPrioridade(filho);
    filho.on('message', (mensagem: MensagemProcesso) => this.receber(cargaId, mensagem));
    filho.once('exit', (codigo) => {
      this.processos.delete(cargaId);
      this.aoTerminar(cargaId, codigo).catch(() => undefined);
    });
    const pedido: PedidoTarefa = { tipo: 'iniciar', configuracao: this.configuracao, cargaId, tarefa };
    filho.send(pedido);
    this.registro.informacao('importacao_processo_iniciado', { carga: cargaId, tarefa });
  }

  /** Processo em execução da carga (para diagnóstico e testes). */
  processo(cargaId: string): ChildProcess | undefined {
    return this.processos.get(cargaId);
  }

  memoria(cargaId: string): MemoriaProcesso | undefined {
    return this.memorias.get(cargaId);
  }

  onModuleDestroy(): void {
    for (const filho of this.processos.values()) filho.kill();
    this.processos.clear();
  }

  private baixarPrioridade(filho: ChildProcess): void {
    if (filho.pid === undefined) return;
    try {
      os.setPriority(filho.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      this.registro.aviso('importacao_prioridade_nao_ajustada', { carga: filho.pid });
    }
  }

  private receber(cargaId: string, mensagem: MensagemProcesso): void {
    const atual = this.memorias.get(cargaId);
    if (mensagem.tipo !== 'memoria' || !atual) return;
    atual.picoRssMb = Math.max(atual.picoRssMb, mensagem.rssMb);
    atual.picoHeapMb = Math.max(atual.picoHeapMb, mensagem.heapMb);
    atual.amostras += 1;
  }

  /** Filho que saiu com a conferência em andamento: a carga é descartada como parada do serviço. */
  private async aoTerminar(cargaId: string, codigo: number | null): Promise<void> {
    const atual = await this.banco.query<{ situacao: string }>('SELECT situacao FROM importacao.carga WHERE id = $1', [
      cargaId,
    ]);
    if (atual.rows[0]?.situacao !== 'conferindo') return;
    // Limpa antes de mudar a situação, como a tarefa: quem vê `descartada` já não acha pacote nem preparo.
    const diretorio = this.configuracao.importacao?.diretorioPacotes;
    if (diretorio) await apagarPacote(caminhoPacote(diretorio, cargaId));
    await esvaziarPreparo(this.banco);
    if (!(await descartarCarga(this.banco, cargaId, 'parada_do_servico'))) return;
    this.registro.aviso('importacao_processo_parou', { carga: cargaId, codigo: codigo ?? -1 });
  }
}
