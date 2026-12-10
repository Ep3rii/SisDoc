import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { BANCO, CONFIGURACAO } from '../injecao';
import { EncerramentoBanco } from './encerramento-banco';
import { HealthController } from './saude.controller';

@Global()
@Module({})
export class InfraestruturaModule {
  /** Registra uma única vez recursos externos, compartilhando somente pool e configuração. */
  static registrar(banco: Pool, configuracao: Configuracao): DynamicModule {
    return {
      module: InfraestruturaModule,
      controllers: [HealthController],
      providers: [
        { provide: BANCO, useValue: banco },
        { provide: CONFIGURACAO, useValue: configuracao },
        EncerramentoBanco,
      ],
      exports: [BANCO, CONFIGURACAO],
    };
  }
}
