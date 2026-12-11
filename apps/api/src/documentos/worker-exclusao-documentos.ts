import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { RegistroEventos } from '../infraestrutura/registro-eventos';
import { ArmazenamentoPdf } from './armazenamento-pdf';
import { processarSolicitacaoExclusao } from './exclusao-documento';

const INTERVALO_MS = 1500;
const TENTATIVAS_CICLO = 5;

/**
 * Worker em segundo plano das exclusões de documento pendentes (as que a rota não concluiu na hora). Desligado
 * com `SISDOC_WORKER_EXCLUSAO=desligado`; o encerramento do módulo interrompe o lote entre uma solicitação e outra.
 */
export class WorkerExclusaoDocumentos implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly armazenamento: ArmazenamentoPdf | null;
  private temporizador: NodeJS.Timeout | undefined;
  private execucao: Promise<void> | undefined;
  private encerrando = false;
  private readonly registro: RegistroEventos;

  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
    registro: RegistroEventos = new RegistroEventos(),
  ) {
    this.registro = registro.paraContexto('Exclusao');
    this.armazenamento = configuracao.pdf ? new ArmazenamentoPdf(configuracao.pdf.diretorio) : null;
  }

  onApplicationBootstrap(): void {
    if (process.env.SISDOC_WORKER_EXCLUSAO === 'desligado') return;
    this.temporizador = setInterval(() => {
      if (this.execucao || this.encerrando) return;
      this.execucao = this.ciclo().finally(() => {
        this.execucao = undefined;
      });
    }, INTERVALO_MS);
    this.temporizador.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.encerrando = true;
    if (this.temporizador) clearInterval(this.temporizador);
    if (this.execucao) await this.execucao;
  }

  private async ciclo(): Promise<void> {
    try {
      const ids = await transacao(this.banco, async (cliente) => {
        const resultado = await cliente.query<{ id: string }>(
          'SELECT * FROM documentos.listar_exclusoes_pendentes_admin($1)',
          [TENTATIVAS_CICLO],
        );
        return resultado.rows.map((linha) => linha.id);
      });
      await this.processarPendentes(ids);
    } catch {
      this.registro.erro('exclusao_ciclo_falhou');
    }
  }

  /** Processa em sequência, parando no encerramento do módulo; o restante fica para o próximo ciclo. */
  private async processarPendentes(ids: string[]): Promise<void> {
    for (const id of ids) {
      if (this.encerrando) break;
      await processarSolicitacaoExclusao(this.banco, this.armazenamento, this.registro, id);
    }
  }
}
