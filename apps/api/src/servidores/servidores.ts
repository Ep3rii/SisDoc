// Consulta do cadastro no modelo de dados alvo (spec 000-baseline, US3). Somente leitura:
// correção de dado acontece na origem e chega por carga (princípio II, decisão R7).
import type {
  BuscarServidoresQuery,
  Configuracao,
  DetalheServidor,
  DocumentosServidor,
  FichaServidor,
  PaginaBuscaServidores,
  ReferenciaServidor,
  ReferenciaServidorQuery,
} from '@sisdoc/contratos';
import type { Pool } from 'pg';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { buscarServidores } from './busca-servidores';
import type { DependenciasServidores } from './dependencias-servidores';
import { detalharServidor, fichaServidor } from './detalhe-servidor';
import { documentosDoServidor } from './documentos-servidor';
import { referenciaServidor } from './referencia-servidor';

export class ServidoresService {
  private readonly dependencias: DependenciasServidores;

  constructor(banco: Pool, configuracao: Configuracao) {
    this.dependencias = { banco, protetor: new ProtetorDados(configuracao.chaves) };
  }

  /** Busca por nome, CPF, matrícula ou matrícula 2; uma linha por vínculo. */
  buscar(sessao: SessaoAutenticada, ip: string, consulta: BuscarServidoresQuery): Promise<PaginaBuscaServidores> {
    return buscarServidores(this.dependencias, sessao, ip, consulta);
  }

  /** Pessoa com suas matrículas e, em cada matrícula, seus vínculos. */
  detalhar(sessao: SessaoAutenticada, ip: string, pessoaId: string): Promise<DetalheServidor> {
    return detalharServidor(this.dependencias, sessao, ip, pessoaId);
  }

  /** Detalhe, dependentes e contagens para a ficha do servidor. */
  ficha(sessao: SessaoAutenticada, ip: string, pessoaId: string): Promise<FichaServidor> {
    return fichaServidor(this.dependencias, sessao, ip, pessoaId);
  }

  /** Dados da fonte de um vínculo e uma página de históricos ou dependentes. */
  referencia(
    sessao: SessaoAutenticada,
    ip: string,
    pessoaId: string,
    consulta: ReferenciaServidorQuery,
  ): Promise<ReferenciaServidor> {
    return referenciaServidor(this.dependencias, sessao, ip, pessoaId, consulta);
  }

  documentos(
    sessao: SessaoAutenticada,
    ip: string,
    pessoaId: string,
    limite: number,
    cursor?: string,
  ): Promise<DocumentosServidor> {
    return documentosDoServidor(this.dependencias, sessao, ip, pessoaId, limite, cursor);
  }
}
