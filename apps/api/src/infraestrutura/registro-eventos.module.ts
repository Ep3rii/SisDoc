import { Global, Module } from '@nestjs/common';
import { RegistroEventos } from './registro-eventos';

/**
 * Registro de eventos (Q13) compartilhado por todos os domínios. Fica num módulo global próprio, e não
 * nos exports do InfraestruturaModule, porque aquele módulo exporta só o pool e a configuração
 * (contrato conferido em tests/modulos-api.test.ts). A instância é criada aqui, sem dependências.
 */
@Global()
@Module({
  providers: [{ provide: RegistroEventos, useValue: new RegistroEventos() }],
  exports: [RegistroEventos],
})
export class RegistroEventosModule {}
