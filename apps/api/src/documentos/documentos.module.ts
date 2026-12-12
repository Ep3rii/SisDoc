import { Module } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { RegistroEventos } from '../infraestrutura/registro-eventos';
import { BANCO, CONFIGURACAO } from '../injecao';
import { AdminDocumentosService } from './admin-documentos';
import { AdminDocumentosController } from './admin-documentos.controller';
import { DtcService } from './dtc/dtcs';
import { DtcController } from './dtc/dtcs.controller';
import { EmissoesService } from './emissoes';
import { EmissoesController } from './emissoes.controller';
import { RascunhosService } from './rascunhos/rascunhos';
import { RascunhosController } from './rascunhos/rascunhos.controller';
import { WorkerExclusaoDocumentos } from './worker-exclusao-documentos';
import { WorkerPdfEmissao } from './worker-pdf-emissao';
import { InteracoesService } from './interacoes';
import { InteracoesController } from './interacoes.controller';
import { ListaDocumentosService } from './lista-documentos';
import { PainelAdminService } from './painel-admin';
import { PendenciasService } from './pendencias';
import { PendenciasController } from './pendencias.controller';

/** Mantém rascunhos, DTC, emissões e worker no mesmo limite transacional e de ciclo de vida. */
@Module({
  controllers: [
    RascunhosController,
    EmissoesController,
    DtcController,
    AdminDocumentosController,
    InteracoesController,
    PendenciasController,
  ],
  providers: [
    {
      provide: ListaDocumentosService,
      useFactory: (banco: Pool) => new ListaDocumentosService(banco),
      inject: [BANCO],
    },
    { provide: InteracoesService, useFactory: (banco: Pool) => new InteracoesService(banco), inject: [BANCO] },
    {
      provide: PendenciasService,
      useFactory: (banco: Pool) => new PendenciasService(banco),
      inject: [BANCO],
    },
    {
      provide: PainelAdminService,
      useFactory: (banco: Pool, configuracao: Configuracao) => new PainelAdminService(banco, configuracao),
      inject: [BANCO, CONFIGURACAO],
    },
    {
      provide: RascunhosService,
      useFactory: (banco: Pool, configuracao: Configuracao) => new RascunhosService(banco, configuracao),
      inject: [BANCO, CONFIGURACAO],
    },
    {
      provide: EmissoesService,
      useFactory: (banco: Pool, configuracao: Configuracao) => new EmissoesService(banco, configuracao),
      inject: [BANCO, CONFIGURACAO],
    },
    {
      provide: AdminDocumentosService,
      useFactory: (banco: Pool, configuracao: Configuracao, registro: RegistroEventos) =>
        new AdminDocumentosService(banco, configuracao, registro),
      inject: [BANCO, CONFIGURACAO, RegistroEventos],
    },
    {
      provide: WorkerExclusaoDocumentos,
      useFactory: (banco: Pool, configuracao: Configuracao, registro: RegistroEventos) =>
        new WorkerExclusaoDocumentos(banco, configuracao, registro),
      inject: [BANCO, CONFIGURACAO, RegistroEventos],
    },
    {
      provide: DtcService,
      useFactory: (banco: Pool, configuracao: Configuracao) => new DtcService(banco, configuracao),
      inject: [BANCO, CONFIGURACAO],
    },
    {
      provide: WorkerPdfEmissao,
      useFactory: (banco: Pool, configuracao: Configuracao, registro: RegistroEventos) =>
        new WorkerPdfEmissao(banco, configuracao, registro),
      inject: [BANCO, CONFIGURACAO, RegistroEventos],
    },
  ],
})
export class DocumentosModule {}
