import type { OnModuleDestroy, OnApplicationBootstrap } from '@nestjs/common';
import { snapshotEmissaoDofSchema, snapshotEmissaoDtcSchema, type Configuracao, type TipoDtc } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import type { Browser } from 'playwright';
import { RegistroEventos } from '../infraestrutura/registro-eventos';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { ArmazenamentoPdf } from './armazenamento-pdf';
import { renderizarPdfEmissaoDof, renderizarPdfEmissaoDtc } from './pdf-emissao-dof';
import { ProcessadorPdfEmissao, type RenderizadorEmissao } from './processador-pdf-emissao';

const INTERVALO_MS = 1000;
const POSSE_MS = 120000;
const LOTE_MAXIMO = 10;

export class WorkerPdfEmissao implements OnApplicationBootstrap, OnModuleDestroy {
  private temporizador: NodeJS.Timeout | undefined;
  private execucao: Promise<void> | undefined;
  private navegador: Promise<Browser> | undefined;
  private encerrando = false;
  private readonly processador: ProcessadorPdfEmissao | undefined;
  private readonly registro: RegistroEventos;

  constructor(banco: Pool, configuracao: Configuracao, registro: RegistroEventos = new RegistroEventos()) {
    this.registro = registro.paraContexto('PDF');
    if (!configuracao.pdf) return;
    const dtc =
      (tipo: TipoDtc): RenderizadorEmissao =>
      async (snapshot, contexto) => {
        const dados = snapshotEmissaoDtcSchema.parse(snapshot);
        if (
          dados.tipo !== tipo ||
          dados.documentoId !== contexto.documentoId ||
          dados.emissaoId !== contexto.emissaoId
        ) {
          throw new Error('O snapshot não pertence à emissão processada.');
        }
        return renderizarPdfEmissaoDtc(await this.obterNavegador(), dados);
      };
    this.processador = new ProcessadorPdfEmissao(
      banco,
      new ProtetorDados(configuracao.chaves),
      new ArmazenamentoPdf(configuracao.pdf.diretorio),
      {
        DOF: async (snapshot, contexto) => {
          const dados = snapshotEmissaoDofSchema.parse(snapshot);
          if (dados.documentoId !== contexto.documentoId || dados.emissaoId !== contexto.emissaoId) {
            throw new Error('O snapshot não pertence à emissão processada.');
          }
          return renderizarPdfEmissaoDof(await this.obterNavegador(), dados);
        },
        DTC_IPAM: dtc('DTC_IPAM'),
        DTC_COMISSIONADO: dtc('DTC_COMISSIONADO'),
        DTC_INSS: dtc('DTC_INSS'),
      },
      POSSE_MS,
    );
  }

  private obterNavegador(): Promise<Browser> {
    if (!this.navegador) {
      this.navegador = import('playwright').then(({ chromium }) => chromium.launch({ headless: true }));
      this.navegador.catch(() => {
        this.navegador = undefined;
      });
    }
    return this.navegador.then((navegador) => {
      if (navegador.isConnected()) return navegador;
      this.navegador = undefined;
      return this.obterNavegador();
    });
  }

  onApplicationBootstrap(): void {
    if (!this.processador || process.env.SISDOC_WORKER_PDF === 'desligado') return;
    this.temporizador = setInterval(() => {
      if (this.execucao || this.encerrando) return;
      this.execucao = this.ciclo().finally(() => {
        this.execucao = undefined;
      });
    }, INTERVALO_MS);
    this.temporizador.unref();
  }

  async ciclo(): Promise<void> {
    if (!this.processador) return;
    try {
      await this.processador.reagendarFalhos();
      await this.processarLote(this.processador);
    } catch {
      this.registro.erro('pdf_ciclo_falhou');
    }
  }

  /** Até LOTE_MAXIMO PDFs por ciclo, parando quando a fila esvazia ou o módulo começa a encerrar. */
  private async processarLote(processador: ProcessadorPdfEmissao): Promise<void> {
    for (let indice = 0; indice < LOTE_MAXIMO && !this.encerrando; indice += 1) {
      const resultado = await processador.processarUm();
      if (resultado.estado === 'sem_trabalho') break;
      if (resultado.estado === 'falhou') {
        this.registro.aviso('pdf_emissao_falhou', { emissaoId: resultado.emissaoId });
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.encerrando = true;
    if (this.temporizador) clearInterval(this.temporizador);
    if (this.execucao) await this.execucao;
    const navegador = this.navegador;
    this.navegador = undefined;
    if (navegador) {
      try {
        await (await navegador).close();
      } catch {
        // O navegador pode já ter sido encerrado; nada a liberar.
      }
    }
  }
}
