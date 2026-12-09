import type {
  AtualizarBlocosDof,
  AtualizarProcessoDof,
  AtualizarRascunhoDof,
  ConferirDof,
  Configuracao,
  ConfirmarInicioDof,
  CriarRascunhoDof,
  DevolverConferidoDof,
  DevolverRascunhoDof,
  EmitirDof,
  EncaminharRascunhoDof,
  PaginaConferidosDof,
  PaginaCoordenadoresDof,
  PaginaEncaminhamentosDof,
  PaginaRascunhosDof,
  PreconferenciaDof,
  RascunhoDof,
  RecolherRascunhoDof,
  ResultadoConferenciaDof,
  ResultadoCopiaEmitido,
  ResultadoDevolucaoConferidoDof,
  ResultadoDevolucaoDof,
  ResultadoSalvarRascunhoDof,
  SalvarRascunhoDof,
  SituacaoEmissao,
  UltimaDevolucaoDof,
} from '@sisdoc/contratos';
import type { Pool } from 'pg';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { ProtetorDados } from '../../seguranca/protecao-dados';
import { ConsultasDof } from '../consulta-dof';
import type { DadosPrevia } from '../contexto-dof';
import { EmissaoDofService } from '../emissao-dof';
import { EscritaDof } from '../escrita-dof';
import { conferirRascunho, verificarPreconferencia } from './conferencia-rascunho';
import { confirmarInicio } from './confirmacao-inicio';
import { criarRascunho } from './criacao-rascunho';
import type { DependenciasRascunho } from './dependencias-rascunho';
import { devolverConferido } from './devolucao-conferido';
import { atualizarBlocos, atualizarCalculo, atualizarProcesso } from './edicao-rascunho';
import { devolverRascunho, encaminharRascunho, recolherRascunho } from './encaminhamento-rascunho';
import { salvarRascunhoCompleto } from './gravacao-unica';
import { listarConferidos, listarCoordenadores, listarEncaminhados, listarRascunhos } from './listagens-rascunho';
import { obterParaPrevia, obterRascunhoAuditado } from './previa-rascunho';
import { consultarUltimaDevolucao } from './ultima-devolucao-rascunho';

export { MOTIVO_CRIACAO_DOF } from './criacao-rascunho';

/**
 * Fachada das operações do rascunho de DOF: cada método delega à função da operação, que abre a própria
 * transação e recebe as dependências montadas aqui uma única vez (pool, protetor, consultas, escrita e máscaras).
 */
export class RascunhosService {
  private readonly dependencias: DependenciasRascunho;
  private readonly emissao: EmissaoDofService;

  /** Compõe consultas, escrita e emissão com pool/protetor únicos e máscaras configuradas. */
  constructor(banco: Pool, configuracao: Configuracao) {
    const protetor = new ProtetorDados(configuracao.chaves);
    const mascarasProcesso = configuracao.processos?.mascaras ?? [];
    const consulta = new ConsultasDof(protetor, mascarasProcesso);
    const escrita = new EscritaDof(protetor);
    this.emissao = new EmissaoDofService(banco, protetor, consulta, escrita);
    this.dependencias = { banco, protetor, consulta, escrita, mascarasProcesso };
  }

  async listar(sessao: SessaoAutenticada, ip: string, limite: number, cursor?: string): Promise<PaginaRascunhosDof> {
    return listarRascunhos(this.dependencias, sessao, ip, limite, cursor);
  }

  async listarCoordenadores(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<PaginaCoordenadoresDof> {
    return listarCoordenadores(this.dependencias, sessao, ip, limite, cursor);
  }

  async listarEncaminhados(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<PaginaEncaminhamentosDof> {
    return listarEncaminhados(this.dependencias, sessao, ip, limite, cursor);
  }

  async listarConferidos(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<PaginaConferidosDof> {
    return listarConferidos(this.dependencias, sessao, ip, limite, cursor);
  }

  async obter(sessao: SessaoAutenticada, ip: string, id: string): Promise<RascunhoDof> {
    return obterRascunhoAuditado(this.dependencias, sessao, ip, id);
  }

  async ultimaDevolucao(sessao: SessaoAutenticada, ip: string, id: string): Promise<UltimaDevolucaoDof> {
    return consultarUltimaDevolucao(this.dependencias, sessao, ip, id);
  }

  async obterParaPrevia(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    estado: 'rascunho' | 'conferido' = 'rascunho',
  ): Promise<DadosPrevia> {
    return obterParaPrevia(this.dependencias, sessao, ip, id, estado);
  }

  async verificarPreconferencia(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    provaFonte?: string,
  ): Promise<PreconferenciaDof> {
    return verificarPreconferencia(this.dependencias, sessao, ip, id, provaFonte);
  }

  async conferir(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: ConferirDof,
  ): Promise<ResultadoConferenciaDof> {
    return conferirRascunho(this.dependencias, sessao, ip, id, dados);
  }

  async devolverConferido(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: DevolverConferidoDof,
  ): Promise<ResultadoDevolucaoConferidoDof> {
    return devolverConferido(this.dependencias, sessao, ip, id, dados);
  }

  async criar(sessao: SessaoAutenticada, ip: string, dados: CriarRascunhoDof): Promise<RascunhoDof> {
    return criarRascunho(this.dependencias, sessao, ip, dados);
  }

  async salvarCompleto(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: SalvarRascunhoDof,
  ): Promise<ResultadoSalvarRascunhoDof> {
    return salvarRascunhoCompleto(this.dependencias, sessao, ip, id, dados);
  }

  async atualizar(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarRascunhoDof,
  ): Promise<RascunhoDof> {
    return atualizarCalculo(this.dependencias, sessao, ip, id, dados);
  }

  async atualizarBlocos(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarBlocosDof,
  ): Promise<RascunhoDof> {
    return atualizarBlocos(this.dependencias, sessao, ip, id, dados);
  }

  async atualizarProcesso(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarProcessoDof,
  ): Promise<RascunhoDof> {
    return atualizarProcesso(this.dependencias, sessao, ip, id, dados);
  }

  async confirmarInicio(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: ConfirmarInicioDof,
  ): Promise<RascunhoDof> {
    return confirmarInicio(this.dependencias, sessao, ip, id, dados);
  }

  async encaminhar(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: EncaminharRascunhoDof,
  ): Promise<RascunhoDof> {
    return encaminharRascunho(this.dependencias, sessao, ip, id, dados);
  }

  async recolher(sessao: SessaoAutenticada, ip: string, id: string, dados: RecolherRascunhoDof): Promise<RascunhoDof> {
    return recolherRascunho(this.dependencias, sessao, ip, id, dados);
  }

  async devolver(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: DevolverRascunhoDof,
  ): Promise<ResultadoDevolucaoDof> {
    return devolverRascunho(this.dependencias, sessao, ip, id, dados);
  }

  /** Encaminha emissão ao serviço coeso, preservando contrato público e autorização transacional. */
  emitir(sessao: SessaoAutenticada, ip: string, id: string, chave: string, dados: EmitirDof): Promise<SituacaoEmissao> {
    return this.emissao.emitir(sessao, ip, id, chave, dados);
  }

  /** Solicita cópia autorizada de emissão oficial sem modificar seu snapshot ou número. */
  copiar(sessao: SessaoAutenticada, ip: string, documentoId: string): Promise<ResultadoCopiaEmitido> {
    return this.emissao.copiar(sessao, ip, documentoId);
  }
}
