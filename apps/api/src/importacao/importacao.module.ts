import { Module } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { RegistroEventos } from '../infraestrutura/registro-eventos';
import { BANCO, CONFIGURACAO } from '../injecao';
import { OrquestradorImportacao } from './base/execucao/orquestrador-importacao';
import { RecuperacaoImportacaoAoSubir } from './base/execucao/recuperacao-ao-subir';
import { ImportacoesController } from './base/importacoes.controller';
import { ImportacoesService } from './base/importacoes.service';
import { ImportacaoService } from './importacao';
import { ImportacaoController } from './importacao.controller';

/**
 * Encapsula a importação única por arquivo: o pacote de 6 tabelas (carga, ocorrências e desfazer) e a base de 18
 * tabelas (envio, conferência no processo filho e recuperação ao subir), sem agendar acesso externo.
 */
@Module({
  controllers: [ImportacaoController, ImportacoesController],
  providers: [
    {
      provide: ImportacaoService,
      useFactory: (banco: Pool, configuracao: Configuracao) => new ImportacaoService(banco, configuracao),
      inject: [BANCO, CONFIGURACAO],
    },
    {
      provide: OrquestradorImportacao,
      useFactory: (banco: Pool, configuracao: Configuracao, registro: RegistroEventos) =>
        new OrquestradorImportacao(banco, configuracao, registro.paraContexto('Importacao')),
      inject: [BANCO, CONFIGURACAO, RegistroEventos],
    },
    {
      provide: ImportacoesService,
      useFactory: (banco: Pool, configuracao: Configuracao, orquestrador: OrquestradorImportacao) =>
        new ImportacoesService(banco, configuracao, orquestrador),
      inject: [BANCO, CONFIGURACAO, OrquestradorImportacao],
    },
    {
      provide: RecuperacaoImportacaoAoSubir,
      useFactory: (banco: Pool, configuracao: Configuracao, registro: RegistroEventos) =>
        new RecuperacaoImportacaoAoSubir(
          banco,
          configuracao.importacao?.diretorioPacotes ?? null,
          registro.paraContexto('Importacao'),
        ),
      inject: [BANCO, CONFIGURACAO, RegistroEventos],
    },
  ],
})
export class ImportacaoModule {}
