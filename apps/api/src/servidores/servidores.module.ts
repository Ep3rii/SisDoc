import { Module } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { BANCO, CONFIGURACAO } from '../injecao';
import { ServidoresService } from './servidores';
import { ServidoresController } from './servidores.controller';

/** Consulta do cadastro local (pessoa, matrícula, vínculo); correção de dado acontece na origem (R7). */
@Module({
  controllers: [ServidoresController],
  providers: [
    {
      provide: ServidoresService,
      useFactory: (banco: Pool, configuracao: Configuracao) => new ServidoresService(banco, configuracao),
      inject: [BANCO, CONFIGURACAO],
    },
  ],
})
export class ServidoresModule {}
