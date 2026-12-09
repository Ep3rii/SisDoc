import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import {
  processoCorrespondeMascara,
  resultadoConferenciaDofSchema,
  resultadoDevolucaoConferidoDofSchema,
  resultadoDevolucaoDofSchema,
  resultadoSalvarRascunhoDofSchema,
  ultimaDevolucaoDofSchema,
  type AtualizarBlocosDof,
  type AtualizarProcessoDof,
  type AtualizarRascunhoDof,
  type CodigoBlocoDof,
  type ConferirDof,
  type Configuracao,
  type ConfirmarInicioDof,
  type CriarRascunhoDof,
  type DevolverConferidoDof,
  type DevolverRascunhoDof,
  type EmitirDof,
  type EncaminharRascunhoDof,
  type PaginaConferidosDof,
  type PaginaCoordenadoresDof,
  type PaginaEncaminhamentosDof,
  type PaginaRascunhosDof,
  type PreconferenciaDof,
  type RascunhoDof,
  type RecolherRascunhoDof,
  type ResultadoConferenciaDof,
  type ResultadoCopiaEmitido,
  type ResultadoDevolucaoConferidoDof,
  type ResultadoDevolucaoDof,
  type ResultadoCalculoDof,
  type ResultadoSalvarRascunhoDof,
  type SalvarRascunhoDof,
  type SecaoRascunhoDof,
  type SolicitarCalculoDof,
  type SituacaoEmissao,
  type UltimaDevolucaoDof,
} from '@sisdoc/contratos';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseError, type Pool, type PoolClient } from 'pg';
import { transacao } from '../banco';
import { calcularDofNaTransacao } from '../calculos/calculos';
import { TEMPLATE_DOF_PROVISORIO, VERSAO_BLOCO_VAZIO } from '../esquema/constantes';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { registrarConferenciaDof } from './conferencia-dof';
import { ConsultasDof } from './consulta-dof';
import {
  confirmacaoInicioProtegidaSchema,
  entradaOrdenada,
  mudancas,
  tentarBloqueioFonte,
  type DadosPrevia,
  type LinhaRascunho,
  type Mudanca,
} from './contexto-dof';
import { EmissaoDofService } from './emissao-dof';
import { EscritaDof } from './escrita-dof';
import { verificarPreconferenciaDof } from './preconferencia';
import { concluir, type Falha, type Tentativa } from './resultado-transacao';
import { MENSAGEM_SO_PARTICIPANTES, participaDoDocumento } from './participantes';

/** Texto fixo do registro da criação da DOF sem motivo (D4; o mesmo padrão da DTC). */
export const MOTIVO_CRIACAO_DOF = 'Criação do rascunho de DOF.';

export class RascunhosService {
  private readonly protetor: ProtetorDados;
  private readonly mascarasProcesso: string[];
  private readonly consulta: ConsultasDof;
  private readonly escrita: EscritaDof;
  private readonly emissao: EmissaoDofService;

  /** Compõe consultas, escrita e emissão com pool/protetor únicos e máscaras configuradas. */
  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
  ) {
    this.protetor = new ProtetorDados(configuracao.chaves);
    this.mascarasProcesso = configuracao.processos?.mascaras ?? [];
    this.consulta = new ConsultasDof(this.protetor, this.mascarasProcesso);
    this.escrita = new EscritaDof(this.protetor);
    this.emissao = new EmissaoDofService(this.banco, this.protetor, this.consulta, this.escrita);
  }

  /** Pagina rascunhos autorizados por UUID, ocultando exclusões pendentes e auditando a consulta. */
  async listar(sessao: SessaoAutenticada, ip: string, limite: number, cursor?: string): Promise<PaginaRascunhosDof> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const consulta = await cliente.query<
        Pick<LinhaRascunho, 'id' | 'pessoa_id' | 'vinculo_id' | 'nome' | 'matricula' | 'revisao' | 'atualizado_em'>
      >(
        `
        SELECT d.id, d.pessoa_id, d.vinculo_id, p.nome, v.matricula, d.revisao, d.atualizado_em
        FROM documentos.documento d
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        WHERE d.tipo = 'DOF' AND d.status = 'rascunho'
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND ($1::uuid IS NULL OR d.id > $1::uuid)
          ORDER BY d.id LIMIT $2
      `,
        [cursor ?? null, limite + 1],
      );
      await auditarConsultaFuncional(cliente, sessao, 'rascunhos_listados', 'documento', null, null, ip);
      return {
        itens: consulta.rows.slice(0, limite).map((linha) => ({
          id: linha.id,
          pessoaId: linha.pessoa_id,
          vinculoId: linha.vinculo_id,
          nome: linha.nome,
          matricula: linha.matricula,
          revisao: linha.revisao,
          atualizadoEm: linha.atualizado_em.toISOString(),
        })),
        proximoCursor: consulta.rows.length > limite ? consulta.rows[limite - 1].id : null,
      };
    });
  }

  /** Lista somente coordenadores ativos elegíveis a encaminhamento, excluindo o próprio usuário. */
  async listarCoordenadores(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<PaginaCoordenadoresDof> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const consulta = await cliente.query<{ id: string; nome: string; matricula: string }>(
        `
        SELECT id, nome, matricula FROM seguranca.usuario
        WHERE ativo AND papel = 'coordenador' AND id <> $1
          AND ($2::uuid IS NULL OR id > $2::uuid)
        ORDER BY id LIMIT $3
      `,
        [sessao.usuario.id, cursor ?? null, limite + 1],
      );
      await auditarConsultaFuncional(cliente, sessao, 'coordenadores_listados', 'usuario', null, null, ip);
      return {
        itens: consulta.rows.slice(0, limite),
        proximoCursor: consulta.rows.length > limite ? consulta.rows[limite - 1].id : null,
      };
    });
  }

  /** Pagina encaminhamentos ativos acessíveis ao destinatário ou à revisão administrativa. */
  async listarEncaminhados(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<PaginaEncaminhamentosDof> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('receber_encaminhamento'));
      // Fatia 3: a fila inclui DTCs encaminhadas (contracts/dtc-encaminhamento-e-devolucao.md §4).
      const consulta = await cliente.query<
        Pick<LinhaRascunho, 'id' | 'pessoa_id' | 'vinculo_id' | 'nome' | 'matricula' | 'revisao' | 'atualizado_em'> & {
          tipo: 'DOF' | 'DTC_IPAM' | 'DTC_COMISSIONADO' | 'DTC_INSS';
          autor_nome: string;
          encaminhado_em: Date;
        }
      >(
        `
        SELECT d.id, d.tipo, d.pessoa_id, d.vinculo_id, p.nome, v.matricula, d.revisao, d.atualizado_em,
          u.nome AS autor_nome, e.encaminhado_em
        FROM documentos.encaminhamento_dof e
        JOIN documentos.documento d ON d.id = e.documento_id
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        JOIN seguranca.usuario u ON u.id = d.criado_por
        WHERE e.destinatario_id = $1 AND e.recolhido_em IS NULL
          AND d.status = 'rascunho'
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND ($2::uuid IS NULL OR d.id > $2::uuid)
        ORDER BY d.id LIMIT $3
      `,
        [sessao.usuario.id, cursor ?? null, limite + 1],
      );
      await auditarConsultaFuncional(cliente, sessao, 'encaminhamentos_listados', 'documento', null, null, ip);
      return {
        itens: consulta.rows.slice(0, limite).map((linha) => ({
          id: linha.id,
          tipo: linha.tipo,
          pessoaId: linha.pessoa_id,
          vinculoId: linha.vinculo_id,
          nome: linha.nome,
          matricula: linha.matricula,
          revisao: linha.revisao,
          atualizadoEm: linha.atualizado_em.toISOString(),
          autorNome: linha.autor_nome,
          encaminhadoEm: linha.encaminhado_em.toISOString(),
        })),
        proximoCursor: consulta.rows.length > limite ? consulta.rows[limite - 1].id : null,
      };
    });
  }

  /** Pagina conferências disponíveis para emissão, respeitando autoria, destinatário e acesso administrativo. */
  async listarConferidos(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<PaginaConferidosDof> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('conferir'));
      const consulta = await cliente.query<
        Pick<LinhaRascunho, 'id' | 'pessoa_id' | 'vinculo_id' | 'nome' | 'matricula' | 'revisao' | 'atualizado_em'> & {
          autor_nome: string;
          conferido_por_nome: string;
          conferido_em: Date;
          fonte_selecionada_alterada: boolean;
        }
      >(
        `
        SELECT d.id, d.pessoa_id, d.vinculo_id, p.nome, v.matricula, d.revisao, d.atualizado_em,
          autor.nome AS autor_nome, conferente.nome AS conferido_por_nome, c.conferido_em,
          (c.revisao_pessoa <> p.revisao_fonte OR c.revisao_vinculo <> v.revisao_fonte) AS fonte_selecionada_alterada
        FROM documentos.documento d
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        JOIN documentos.conferencia_dof c ON c.documento_id = d.id AND c.revisao_documento = d.revisao
        JOIN seguranca.usuario autor ON autor.id = d.criado_por
        JOIN seguranca.usuario conferente ON conferente.id = c.conferido_por
        WHERE d.tipo = 'DOF' AND d.status = 'conferido'
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND (d.criado_por = $1 OR EXISTS (
            SELECT 1 FROM documentos.encaminhamento_dof e
            JOIN seguranca.usuario u ON u.id = e.destinatario_id
            WHERE e.documento_id = d.id AND e.destinatario_id = $1 AND e.recolhido_em IS NULL
              AND u.ativo AND u.papel = 'coordenador'
          ) OR ($4::boolean AND c.conferido_por = d.criado_por AND NOT EXISTS (
            SELECT 1 FROM documentos.encaminhamento_dof e WHERE e.documento_id = d.id AND e.recolhido_em IS NULL
          )))
          AND ($2::uuid IS NULL OR d.id > $2::uuid)
        ORDER BY d.id LIMIT $3
      `,
        [sessao.usuario.id, cursor ?? null, limite + 1, sessao.usuario.papel === 'coordenador'],
      );
      await auditarConsultaFuncional(cliente, sessao, 'conferidos_dof_listados', 'documento', null, null, ip);
      return {
        itens: consulta.rows.slice(0, limite).map((linha) => ({
          id: linha.id,
          pessoaId: linha.pessoa_id,
          vinculoId: linha.vinculo_id,
          nome: linha.nome,
          matricula: linha.matricula,
          revisao: linha.revisao,
          atualizadoEm: linha.atualizado_em.toISOString(),
          autorNome: linha.autor_nome,
          conferidoPorNome: linha.conferido_por_nome,
          conferidoEm: linha.conferido_em.toISOString(),
          fonteSelecionadaAlterada: linha.fonte_selecionada_alterada,
        })),
        proximoCursor: consulta.rows.length > limite ? consulta.rows[limite - 1].id : null,
      };
    });
  }

  /** Recupera DOF autorizada na transação existente e preserva auditoria de ausência antes de responder HTTP. */
  private async obterAuditado(sessao: SessaoAutenticada, ip: string, id: string): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'leitura', true, 'rascunho', true);
      await auditarConsultaFuncional(
        cliente,
        sessao,
        linha ? 'rascunho_aberto' : 'rascunho_nao_encontrado',
        'documento',
        id,
        linha?.pessoa_id ?? null,
        ip,
      );
      if (!linha) return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      return { valor: await this.consulta.apresentar(cliente, linha) };
    });
    return concluir(tentativa);
  }

  /** Obtém revisão salva completa por operação autenticada, sem abrir transação adicional nas consultas. */
  async obter(sessao: SessaoAutenticada, ip: string, id: string): Promise<RascunhoDof> {
    return this.obterAuditado(sessao, ip, id);
  }

  /** Recupera motivo cifrado da última devolução e audita corrupção conhecida como conflito. */
  async ultimaDevolucao(sessao: SessaoAutenticada, ip: string, id: string): Promise<UltimaDevolucaoDof> {
    const tentativa = await transacao<Tentativa<UltimaDevolucaoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'leitura', false, 'rascunho', true);
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      // Fatia 5 (contracts/dtc-encaminhamento-e-devolucao.md §2): ver o rascunho compartilhado não basta;
      // o motivo só vai a quem participa do documento, e a recusa fica auditada sem nenhum texto do motivo.
      if (!(await participaDoDocumento(cliente, sessao, id))) {
        await auditarConsultaFuncional(cliente, sessao, 'devolucao_dof_negada', 'documento', id, linha.pessoa_id, ip);
        return { falha: { tipo: 'proibido', mensagem: MENSAGEM_SO_PARTICIPANTES } };
      }
      const consulta = await cliente.query<{
        id: string;
        tipo: 'conferido' | 'encaminhamento';
        coordenador_nome: string;
        recolhido_em: Date;
        motivo_cifrado: Buffer;
      }>(
        `
        SELECT id, tipo, coordenador_nome, recolhido_em, motivo_cifrado FROM (
          SELECT v.id, 'conferido' AS tipo, u.nome AS coordenador_nome,
            v.devolvido_em AS recolhido_em, v.motivo_cifrado, 1 AS prioridade
          FROM documentos.devolucao_conferido_dof v
          JOIN seguranca.usuario u ON u.id = v.devolvido_por WHERE v.documento_id = $1
          UNION ALL
          SELECT e.id, 'encaminhamento' AS tipo, u.nome AS coordenador_nome,
            e.recolhido_em, e.motivo_cifrado, 0 AS prioridade
          FROM documentos.encaminhamento_dof e
          JOIN seguranca.usuario u ON u.id = e.recolhido_por
          -- Devolução = encerramento por quem não encaminhou (destinatário ou administrador),
          -- a mesma regra de consultaRetornosDocumentos em interacoes.ts.
          WHERE e.documento_id = $1 AND e.recolhido_por <> e.encaminhado_por AND e.recolhido_em IS NOT NULL
        ) devolucoes ORDER BY recolhido_em DESC, prioridade DESC, id DESC LIMIT 1
      `,
        [id],
      );
      const devolucao = consulta.rows[0];
      let motivo: unknown = null;
      if (devolucao) {
        try {
          motivo = this.consulta.ler(
            devolucao.tipo === 'conferido' ? 'devolucao_conferido_dof' : 'encaminhamento_dof',
            devolucao.id,
            'motivo_cifrado',
            devolucao.motivo_cifrado,
          );
        } catch (erro) {
          if (
            !(erro instanceof SyntaxError) &&
            (!(erro instanceof Error) || erro.message !== 'Dado protegido inválido ou corrompido.')
          )
            throw erro;
          await auditarConsultaFuncional(
            cliente,
            sessao,
            'devolucao_motivo_invalido',
            'documento',
            id,
            linha.pessoa_id,
            ip,
          );
          return {
            falha: {
              tipo: 'conflito',
              mensagem:
                'O motivo da devolução não pôde ser validado. Solicite a verificação de integridade e das chaves.',
            },
          };
        }
      }
      const resultado = ultimaDevolucaoDofSchema.safeParse({
        documentoId: id,
        revisao: linha.revisao,
        devolucao: devolucao
          ? {
              coordenadorNome: devolucao.coordenador_nome,
              devolvidoEm: devolucao.recolhido_em.toISOString(),
              motivo,
            }
          : null,
      });
      if (!resultado.success) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'devolucao_motivo_invalido',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: {
            tipo: 'conflito',
            mensagem:
              'O motivo da devolução não pôde ser validado. Solicite a verificação de integridade e das chaves.',
          },
        };
      }
      await auditarConsultaFuncional(cliente, sessao, 'devolucao_dof_consultada', 'documento', id, linha.pessoa_id, ip);
      return { valor: resultado.data };
    });
    return concluir(tentativa);
  }

  /** Protege documento/fonte com locks compartilhados e relê revisão antes de gerar prova da prévia. */
  async obterParaPrevia(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    estado: 'rascunho' | 'conferido' = 'rascunho',
  ): Promise<DadosPrevia> {
    const tentativa = await transacao<Tentativa<DadosPrevia>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const linha = await this.consulta.linha(
        cliente,
        id,
        sessao.usuario.id,
        'leitura',
        true,
        estado,
        estado === 'rascunho',
        estado === 'conferido',
      );
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (!(await tentarBloqueioFonte(cliente))) {
        await auditarConsultaFuncional(cliente, sessao, 'previa_fonte_ocupada', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e abra a prévia novamente.' },
        };
      }
      const atual = await this.consulta.linha(
        cliente,
        id,
        sessao.usuario.id,
        'leitura',
        true,
        estado,
        estado === 'rascunho',
        estado === 'conferido',
      );
      if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a abertura da prévia.');
      const leitura = await this.consulta.lerFonte(cliente, atual, estado);
      if ('erro' in leitura) {
        if (leitura.erro === 'identidade') {
          await auditarConsultaFuncional(
            cliente,
            sessao,
            'previa_identidade_invalida',
            'documento',
            id,
            atual.pessoa_id,
            ip,
          );
          return {
            falha: {
              tipo: 'conflito',
              mensagem:
                'A identidade protegida não pôde ser validada. Verifique as pendências e solicite a correção da fonte.',
            },
          };
        }
        await auditarConsultaFuncional(cliente, sessao, 'previa_fonte_invalida', 'documento', id, atual.pessoa_id, ip);
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'Os dados da fonte são inválidos. Solicite sua verificação antes de abrir a prévia.',
          },
        };
      }
      const { status: _status, ...conteudo } = await this.consulta.apresentar(cliente, atual);
      await auditarConsultaFuncional(
        cliente,
        sessao,
        estado === 'conferido' ? 'previa_conferido_dof_aberta' : 'previa_dof_aberta',
        'documento',
        id,
        atual.pessoa_id,
        ip,
      );
      return { valor: { conteudo, fonte: leitura.fonte, fonteSelecionadaAlterada: leitura.fonteSelecionadaAlterada } };
    });
    return concluir(tentativa);
  }

  /** Revalida prova e revisões sob lock e calcula bloqueios sem efetivar a conferência. */
  async verificarPreconferencia(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    provaFonte?: string,
  ): Promise<PreconferenciaDof> {
    const tentativa = await transacao<Tentativa<PreconferenciaDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('conferir'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'leitura', true);
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (!(await tentarBloqueioFonte(cliente))) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'preconferencia_fonte_ocupada',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e verifique novamente.' },
        };
      }
      const atual = await this.consulta.linha(cliente, id, sessao.usuario.id, 'leitura', true);
      if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a pré-conferência.');
      if (provaFonte !== undefined) {
        const revisoes = await this.consulta.consultarRevisoesFonte(cliente, atual);
        if (!this.consulta.fonteCorresponde(atual, revisoes, provaFonte)) {
          await auditarConsultaFuncional(
            cliente,
            sessao,
            'preconferencia_fonte_alterada',
            'documento',
            id,
            atual.pessoa_id,
            ip,
          );
          return {
            falha: {
              tipo: 'conflito',
              mensagem:
                'A fonte ou a revisão do rascunho mudou desde a prévia. Feche e reabra a prévia antes de verificar.',
            },
          };
        }
      }
      const rascunho = await this.consulta.apresentar(cliente, atual);
      const resultado = await verificarPreconferenciaDof(
        cliente,
        sessao,
        ip,
        rascunho,
        atual.regra_atual,
        this.protetor,
        provaFonte,
      );
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'preconferencia_verificada',
        'documento',
        id,
        atual.pessoa_id,
        ip,
      );
      return { valor: resultado };
    });
    return concluir(tentativa);
  }

  /** Confere revisão/provas em tempo constante e registra conferência e transição atomicamente. */
  async conferir(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: ConferirDof,
  ): Promise<ResultadoConferenciaDof> {
    const tentativa = await transacao<Tentativa<ResultadoConferenciaDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('conferir'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true);
      if (!linha || (sessao.usuario.papel !== 'coordenador' && linha.criado_por !== sessao.usuario.id)) {
        await auditarConsultaFuncional(cliente, sessao, 'conferencia_dof_nao_encontrada', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado para conferência.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'conferencia_dof_revisao_invalida',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'A revisão do rascunho mudou ou atingiu o limite. Reabra-o e verifique novamente.',
          },
        };
      }
      if (!(await tentarBloqueioFonte(cliente))) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'conferencia_dof_fonte_ocupada',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e verifique novamente.' },
        };
      }
      const atual = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true);
      if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a conferência.');
      const revisoes = await this.consulta.consultarRevisoesFonte(cliente, atual);
      if (!this.consulta.fonteCorresponde(atual, revisoes, dados.provaFonte)) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'conferencia_dof_fonte_alterada',
          'documento',
          id,
          atual.pessoa_id,
          ip,
        );
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'A fonte mudou desde a prévia. Feche e reabra a prévia antes de conferir.',
          },
        };
      }
      const conferido = await registrarConferenciaDof(
        cliente,
        sessao,
        ip,
        { consulta: this.consulta, protetor: this.protetor },
        atual,
        revisoes,
        dados.provaFonte,
        dados.provaRelatorio,
        { prefixoAuditoria: 'conferencia_dof', verbo: 'conferir' },
      );
      if ('falha' in conferido) return conferido;
      await auditarConsultaFuncional(cliente, sessao, 'dof_conferida', 'documento', id, atual.pessoa_id, ip);
      return {
        valor: resultadoConferenciaDofSchema.parse({
          documentoId: id,
          revisao: conferido.revisao,
          status: 'conferido',
          conferidoEm: conferido.conferidoEm.toISOString(),
        }),
      };
    });
    return concluir(tentativa);
  }

  /** Retorna DOF conferida a rascunho mediante revisão e motivo, preservando registro histórico. */
  async devolverConferido(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: DevolverConferidoDof,
  ): Promise<ResultadoDevolucaoConferidoDof> {
    const tentativa = await transacao<Tentativa<ResultadoDevolucaoConferidoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('receber_encaminhamento'));
      // Fatia 3 (R14): além do autor e do destinatário, qualquer coordenador ativo devolve a DOF conferida pelo
      // próprio autor sem encaminhamento aberto (o banco aceita desde validar_devolucao_conferido_dof da fatia 3).
      const linha = await this.consulta.linha(
        cliente,
        id,
        sessao.usuario.id,
        'alteracao',
        true,
        'conferido',
        false,
        true,
      );
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'conferido_dof_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'DOF conferida não encontrada.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'devolucao_conferido_dof_revisao_invalida',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'A revisão da DOF mudou ou atingiu o limite. Reabra a lista antes de devolver.',
          },
        };
      }
      const conferencia = await cliente.query<{ id: string }>(
        `
        SELECT id FROM documentos.conferencia_dof WHERE documento_id = $1 AND revisao_documento = $2
      `,
        [id, linha.revisao],
      );
      if (!conferencia.rows[0]) throw new Error('DOF conferida sem registro correspondente.');
      const devolucaoId = randomUUID();
      await cliente.query(
        `
        INSERT INTO documentos.devolucao_conferido_dof
          (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
        VALUES ($1, $2, $3, $4, $5)
      `,
        [
          devolucaoId,
          id,
          conferencia.rows[0].id,
          sessao.usuario.id,
          this.escrita.cifrar('devolucao_conferido_dof', devolucaoId, 'motivo_cifrado', dados.motivo),
        ],
      );
      const atualizado = await cliente.query<{ revisao: number; devolvido_em: Date }>(
        `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, atualizado_em = now(), revisao = revisao + 1
        WHERE id = $1 AND status = 'conferido' AND revisao = $3
        RETURNING revisao, (SELECT devolvido_em FROM documentos.devolucao_conferido_dof WHERE id = $4) AS devolvido_em
      `,
        [id, sessao.usuario.id, linha.revisao, devolucaoId],
      );
      if (!atualizado.rows[0]) throw new Error('A devolução da DOF conferida não pôde ser registrada.');
      const encaminhamento = await this.consulta.encaminhamento(cliente, id);
      if (encaminhamento) {
        await cliente.query(
          `
          UPDATE documentos.encaminhamento_dof SET recolhido_por = $2,
            recolhido_em = (SELECT devolvido_em FROM documentos.devolucao_conferido_dof WHERE id = $3),
            motivo_cifrado = $4 WHERE id = $1 AND recolhido_em IS NULL
        `,
          [
            encaminhamento.id,
            sessao.usuario.id,
            devolucaoId,
            this.escrita.cifrar('encaminhamento_dof', encaminhamento.id, 'motivo_cifrado', dados.motivo),
          ],
        );
      }
      await auditarConsultaFuncional(cliente, sessao, 'dof_conferida_devolvida', 'documento', id, linha.pessoa_id, ip);
      return {
        valor: resultadoDevolucaoConferidoDofSchema.parse({
          documentoId: id,
          revisao: atualizado.rows[0].revisao,
          status: 'rascunho',
          devolvidoEm: atualizado.rows[0].devolvido_em.toISOString(),
        }),
      };
    });
    return concluir(tentativa);
  }

  /** Insere blocos novos na transação existente, com a versão provisória do catálogo de cada código. */
  private async inserirBlocos(
    cliente: PoolClient,
    id: string,
    novos: Array<{ bloco: AtualizarBlocosDof['blocos'][number]; ordem: number }>,
  ): Promise<void> {
    if (novos.length === 0) return;
    const codigos = [...new Set(novos.map(({ bloco }) => bloco.codigo))];
    const catalogo = await cliente.query<{ id: string; codigo: CodigoBlocoDof }>(
      `
      SELECT v.id, t.codigo FROM documentos.bloco_texto t
      JOIN documentos.bloco_versao v ON v.bloco_id = t.id
      WHERE t.ativo AND t.codigo = ANY($1::text[]) AND v.versao = $2
        AND t.tipos_documento @> ARRAY['DOF']::text[]
    `,
      [codigos, VERSAO_BLOCO_VAZIO],
    );
    if (catalogo.rows.length !== codigos.length) {
      throw new ServiceUnavailableException('As versões provisórias dos blocos não estão disponíveis.');
    }
    const versoes = new Map(catalogo.rows.map((item) => [item.codigo, item.id]));
    for (const { bloco, ordem } of novos) {
      const versao = versoes.get(bloco.codigo);
      if (!versao) throw new Error('Versão de bloco provisório ausente.');
      const texto = this.escrita.cifrar('documento_bloco', bloco.id, 'texto_final_cifrado', bloco.texto);
      try {
        await cliente.query(
          `
          INSERT INTO documentos.documento_bloco
            (id, documento_id, bloco_versao_id, ordem, ativo, texto_final_cifrado)
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
          [bloco.id, id, versao, ordem, bloco.ativo, texto],
        );
      } catch (erro) {
        if (erro instanceof DatabaseError && erro.code === '23505' && erro.constraint === 'documento_bloco_pkey') {
          throw new ConflictException('Identificador de bloco já utilizado; reabra e adicione o bloco novamente.');
        }
        throw erro;
      }
    }
  }

  /** Cria rascunho autorizado calculado pela fonte bloqueada e registra período e ajustes na mesma transação. */
  async criar(sessao: SessaoAutenticada, ip: string, dados: CriarRascunhoDof): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('criar_rascunho'));
      const entrada = entradaOrdenada(dados.calculo);
      if (!(await tentarBloqueioFonte(cliente))) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'rascunho_fonte_ocupada',
          'vinculo',
          entrada.vinculoId,
          null,
          ip,
        );
        return {
          falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.' },
        };
      }
      const processo = dados.processo ?? null;
      if (processo !== null && this.mascarasProcesso.length === 0) {
        throw new ServiceUnavailableException(
          'Nenhuma máscara de processo foi configurada. Solicite a configuração ao administrador.',
        );
      }
      if (
        processo !== null &&
        !this.mascarasProcesso.some((mascara) => processoCorrespondeMascara(processo, mascara))
      ) {
        return {
          falha: { tipo: 'invalido', mensagem: 'O número do processo não corresponde às máscaras configuradas.' },
        };
      }
      const calculo = await calcularDofNaTransacao(cliente, sessao, ip, entrada, dados.admissaoEsperada);
      if ('erro' in calculo) return { falha: { tipo: 'invalido', mensagem: calculo.erro } };
      if ('conflito' in calculo) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'rascunho_admissao_alterada',
          'vinculo',
          entrada.vinculoId,
          entrada.pessoaId,
          ip,
        );
        return { falha: { tipo: 'conflito', mensagem: calculo.conflito } };
      }
      const versoes = await cliente.query<{ template_id: string; regra_id: string }>(
        `
        SELECT t.id AS template_id, r.id AS regra_id
        FROM documentos.template_versao t CROSS JOIN documentos.regra_versao r
        WHERE t.tipo = 'DOF' AND t.versao = $1 AND r.codigo = $2 AND r.versao = $3
          AND r.configuracao = $4::jsonb
      `,
        [TEMPLATE_DOF_PROVISORIO, REGRAS_PLANILHA.codigo, REGRAS_PLANILHA.versao, JSON.stringify(REGRAS_PLANILHA)],
      );
      const versao = versoes.rows[0];
      if (!versao)
        throw new ServiceUnavailableException('As versões provisórias de cálculo e modelo não estão disponíveis.');
      const id = randomUUID();
      await cliente.query(
        `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, resultado_calculo_cifrado,
          template_versao_id, regra_versao_id, criado_por, atualizado_por
        ) VALUES ($1, 'DOF', $2, $3, $4, $5, $6, $7, $8, $8)
      `,
        [
          id,
          entrada.pessoaId,
          entrada.vinculoId,
          this.escrita.cifrar('documento', id, 'entrada_cifrada', entrada),
          this.escrita.cifrar('documento', id, 'resultado_calculo_cifrado', calculo.resultado),
          versao.template_id,
          versao.regra_id,
          sessao.usuario.id,
        ],
      );
      await cliente.query(
        `
        INSERT INTO documentos.documento_periodo (id, documento_id, ordem, inicio, fim)
        VALUES ($1, $2, 1, $3, $4)
      `,
        [randomUUID(), id, entrada.inicio, entrada.fim],
      );
      // O primeiro salvamento é a criação, decidida pelo servidor (D4, R5): o motivo é dispensado e, sem ele,
      // fica registrado o texto fixo; quem e quando ficam em ajuste_campo.usuario_id/em e na auditoria.
      const motivo = dados.motivo ?? MOTIVO_CRIACAO_DOF;
      const alteracoes = mudancas(null, entrada);
      const blocos = dados.blocos ?? [];
      if (blocos.length > 0) {
        await this.inserirBlocos(
          cliente,
          id,
          blocos.map((bloco, indice) => ({ bloco, ordem: indice + 1 })),
        );
        for (const [indice, bloco] of blocos.entries()) {
          alteracoes.push({ campo: `blocos.${bloco.id}`, anterior: null, novo: { ...bloco, ordem: indice + 1 } });
        }
      }
      if (processo !== null) {
        await cliente.query('UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2 AND revisao = 1', [
          this.escrita.cifrar('documento', id, 'processo_cifrado', processo),
          id,
        ]);
        alteracoes.push({ campo: 'processo', anterior: null, novo: processo });
      }
      await this.escrita.registrarAjustes(cliente, id, sessao.usuario.id, motivo, alteracoes);
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_criado', 'documento', id, entrada.pessoaId, ip);
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id);
      if (!linha) throw new Error('Rascunho recém-criado não pôde ser recuperado.');
      return { valor: await this.consulta.apresentar(cliente, linha) };
    });
    return concluir(tentativa);
  }

  /**
   * Abre o rascunho para alteração na transação: trava o documento, confere a revisão e o encaminhamento. Comum às rotas
   * antigas (cálculo, blocos e processo) e à gravação única (fatia 10; R13).
   */
  private async abrirParaAlteracao(
    cliente: PoolClient,
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    revisao: number,
    mensagemEncaminhado: string,
  ): Promise<{ falha: Falha } | { linha: LinhaRascunho; anterior: RascunhoDof }> {
    const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
    if (!linha) {
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
      return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
    }
    if (linha.revisao !== revisao || linha.revisao === 2147483647) {
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_conflito', 'documento', id, linha.pessoa_id, ip);
      return {
        falha: {
          tipo: 'conflito',
          mensagem: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
        },
      };
    }
    const anterior = await this.consulta.apresentar(cliente, linha);
    if (anterior.encaminhamento) return { falha: { tipo: 'conflito', mensagem: mensagemEncaminhado } };
    return { linha, anterior };
  }

  /** Passo do cálculo, sem gravar: identidade fixa, anos removidos confirmados e as mudanças por campo. */
  private prepararCalculo(
    linha: LinhaRascunho,
    anterior: RascunhoDof,
    dados: { calculo: SolicitarCalculoDof; admissaoEsperada: string; anosRemovidosConfirmados?: number[] },
  ): { falha: Falha } | { entrada: SolicitarCalculoDof; alteracoes: Mudanca[] } {
    const entrada = entradaOrdenada(dados.calculo);
    if (entrada.pessoaId !== linha.pessoa_id || entrada.vinculoId !== linha.vinculo_id) {
      return { falha: { tipo: 'invalido', mensagem: 'Pessoa e vínculo do rascunho não podem ser alterados.' } };
    }
    const anosAtuais = new Set(entrada.anos.map((ano) => ano.ano));
    const anosRemovidos = anterior.entrada.anos
      .map((ano) => ano.ano)
      .filter((ano) => !anosAtuais.has(ano))
      .sort((a, b) => a - b);
    const anosConfirmados = [...(dados.anosRemovidosConfirmados ?? [])].sort((a, b) => a - b);
    if (
      anosRemovidos.length !== anosConfirmados.length ||
      anosRemovidos.some((ano, indice) => ano !== anosConfirmados[indice])
    ) {
      return { falha: { tipo: 'invalido', mensagem: 'Confirme explicitamente todos os anos removidos do rascunho.' } };
    }
    const alteracoes = mudancas(anterior.entrada, entrada);
    if (anterior.resultado.admissaoConsiderada !== dados.admissaoEsperada) {
      alteracoes.push({
        campo: 'admissao_considerada',
        anterior: anterior.resultado.admissaoConsiderada,
        novo: dados.admissaoEsperada,
      });
    }
    return { entrada, alteracoes };
  }

  /** Recalcula pela fonte bloqueada (regra atual exigida); não grava o documento. */
  private async calcularPasso(
    cliente: PoolClient,
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    linha: LinhaRascunho,
    entrada: SolicitarCalculoDof,
    admissaoEsperada: string,
  ): Promise<{ falha: Falha } | { resultado: ResultadoCalculoDof }> {
    if (!linha.regra_atual) {
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'rascunho_regra_incompativel',
        'documento',
        id,
        linha.pessoa_id,
        ip,
      );
      return {
        falha: {
          tipo: 'conflito',
          mensagem: 'A versão de regra deste rascunho não é a versão disponível para cálculo. Contate o administrador.',
        },
      };
    }
    const calculo = await calcularDofNaTransacao(cliente, sessao, ip, entrada, admissaoEsperada);
    if ('erro' in calculo) return { falha: { tipo: 'invalido', mensagem: calculo.erro } };
    if ('conflito' in calculo) {
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'rascunho_admissao_alterada',
        'documento',
        id,
        entrada.pessoaId,
        ip,
      );
      return { falha: { tipo: 'conflito', mensagem: calculo.conflito } };
    }
    return { resultado: calculo.resultado };
  }

  /** Grava entrada e resultado; a confirmação do início só é zerada aqui, quando o cálculo muda. Sem `revisao + 1`. */
  private async aplicarCalculo(
    cliente: PoolClient,
    id: string,
    entrada: SolicitarCalculoDof,
    resultado: ResultadoCalculoDof,
  ): Promise<void> {
    await cliente.query(
      `
      UPDATE documentos.documento SET entrada_cifrada = $1, resultado_calculo_cifrado = $2, confirmacao_inicio_cifrada = NULL
      WHERE id = $3
    `,
      [
        this.escrita.cifrar('documento', id, 'entrada_cifrada', entrada),
        this.escrita.cifrar('documento', id, 'resultado_calculo_cifrado', resultado),
        id,
      ],
    );
    await cliente.query(
      'UPDATE documentos.documento_periodo SET inicio = $1, fim = $2 WHERE documento_id = $3 AND ordem = 1',
      [entrada.inicio, entrada.fim, id],
    );
  }

  /** Passo dos blocos, sem gravar: preserva os existentes e lista as mudanças por bloco. */
  private prepararBlocos(
    anterior: RascunhoDof,
    blocos: AtualizarBlocosDof['blocos'],
  ):
    | { falha: Falha }
    | {
        alteracoes: Mudanca[];
        plano: Array<{ bloco: AtualizarBlocosDof['blocos'][number]; ordem: number; novo: boolean }>;
      } {
    const antigos = new Map(anterior.blocos.map((bloco, indice) => [bloco.id, { ...bloco, ordem: indice + 1 }]));
    const novos = new Map(blocos.map((bloco) => [bloco.id, bloco]));
    if ([...antigos.keys()].some((blocoId) => !novos.has(blocoId))) {
      return {
        falha: {
          tipo: 'invalido',
          mensagem: 'Blocos existentes não podem ser apagados; desative-os para preservá-los.',
        },
      };
    }
    if (blocos.some((bloco) => antigos.has(bloco.id) && antigos.get(bloco.id)?.codigo !== bloco.codigo)) {
      return { falha: { tipo: 'invalido', mensagem: 'O tipo de um bloco existente não pode ser alterado.' } };
    }
    const alteracoes: Mudanca[] = [];
    const plano: Array<{ bloco: AtualizarBlocosDof['blocos'][number]; ordem: number; novo: boolean }> = [];
    for (const [indice, bloco] of blocos.entries()) {
      const antigo = antigos.get(bloco.id) ?? null;
      const novo = { ...bloco, ordem: indice + 1 };
      if (JSON.stringify(antigo) !== JSON.stringify(novo)) {
        alteracoes.push({ campo: `blocos.${bloco.id}`, anterior: antigo, novo });
        plano.push({ bloco, ordem: indice + 1, novo: antigo === null });
      }
    }
    return { alteracoes, plano };
  }

  /** Grava os blocos alterados (texto cifrado) e insere os novos. Sem `revisao + 1`. */
  private async aplicarBlocos(
    cliente: PoolClient,
    id: string,
    plano: Array<{ bloco: AtualizarBlocosDof['blocos'][number]; ordem: number; novo: boolean }>,
  ): Promise<void> {
    for (const { bloco, ordem, novo } of plano) {
      if (novo) continue;
      const texto = this.escrita.cifrar('documento_bloco', bloco.id, 'texto_final_cifrado', bloco.texto);
      await cliente.query(
        `
        UPDATE documentos.documento_bloco SET ordem = $1, ativo = $2, texto_final_cifrado = $3
        WHERE id = $4 AND documento_id = $5
      `,
        [ordem, bloco.ativo, texto, bloco.id, id],
      );
    }
    await this.inserirBlocos(
      cliente,
      id,
      plano.filter((item) => item.novo),
    );
  }

  /** Passo do processo, sem gravar: confere as máscaras configuradas. */
  private prepararProcesso(
    anterior: RascunhoDof,
    processo: string | null,
  ): { falha: Falha } | { alteracoes: Mudanca[] } {
    if (processo !== null && this.mascarasProcesso.length === 0) {
      throw new ServiceUnavailableException(
        'Nenhuma máscara de processo foi configurada. Solicite a configuração ao administrador.',
      );
    }
    if (processo !== null && !this.mascarasProcesso.some((mascara) => processoCorrespondeMascara(processo, mascara))) {
      return {
        falha: { tipo: 'invalido', mensagem: 'O número do processo não corresponde às máscaras configuradas.' },
      };
    }
    return {
      alteracoes:
        anterior.processo === processo ? [] : [{ campo: 'processo', anterior: anterior.processo, novo: processo }],
    };
  }

  /** Grava o processo cifrado (ou a remoção). Sem `revisao + 1`. */
  private async aplicarProcesso(cliente: PoolClient, id: string, processo: string | null): Promise<void> {
    await cliente.query('UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2', [
      processo === null ? null : this.escrita.cifrar('documento', id, 'processo_cifrado', processo),
      id,
    ]);
  }

  /** O único `revisao + 1` de cada gravação, com autor e data. */
  private async avancarRevisao(
    cliente: PoolClient,
    id: string,
    usuarioId: string,
  ): Promise<{ revisao: number; atualizadoEm: Date }> {
    const atualizado = await cliente.query<{ revisao: number; atualizado_em: Date }>(
      `
      UPDATE documentos.documento SET atualizado_por = $1, atualizado_em = now(), revisao = revisao + 1 WHERE id = $2
      RETURNING revisao, atualizado_em
    `,
      [usuarioId, id],
    );
    if (!atualizado.rows[0]) throw new Error('A revisão do rascunho não pôde ser avançada.');
    return { revisao: atualizado.rows[0].revisao, atualizadoEm: atualizado.rows[0].atualizado_em };
  }

  /** Relê o rascunho gravado para a resposta das rotas antigas. */
  private async reler(cliente: PoolClient, sessao: SessaoAutenticada, id: string, erro: string): Promise<RascunhoDof> {
    const atualizado = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
    if (!atualizado) throw new Error(erro);
    return this.consulta.apresentar(cliente, atualizado);
  }

  /**
   * Gravação única do assistente (fatia 10; contracts/rascunho-dof-gravacao.md §2): uma transação que trava o documento,
   * confere a revisão, prepara todas as seções antes de gravar qualquer uma (uma seção inválida não deixa nada gravado),
   * pula as que não mudaram, faz um único `revisao + 1` e registra um ajuste por campo, todos com o mesmo motivo.
   */
  async salvarCompleto(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: SalvarRascunhoDof,
  ): Promise<ResultadoSalvarRascunhoDof> {
    const tentativa = await transacao<Tentativa<ResultadoSalvarRascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const aberto = await this.abrirParaAlteracao(
        cliente,
        sessao,
        ip,
        id,
        dados.revisao,
        'Recolha o encaminhamento antes de editar o rascunho.',
      );
      if ('falha' in aberto) return aberto;
      let { linha } = aberto;
      const { anterior } = aberto;
      const secoes: SecaoRascunhoDof[] = [];
      const alteracoes: Mudanca[] = [];
      let calculo: { entrada: SolicitarCalculoDof; resultado: ResultadoCalculoDof } | null = null;
      if (dados.calculo !== undefined && dados.admissaoEsperada !== undefined) {
        const preparo = this.prepararCalculo(linha, anterior, {
          calculo: dados.calculo,
          admissaoEsperada: dados.admissaoEsperada,
          ...(dados.anosRemovidosConfirmados ? { anosRemovidosConfirmados: dados.anosRemovidosConfirmados } : {}),
        });
        if ('falha' in preparo) return preparo;
        if (preparo.alteracoes.length > 0) {
          if (!(await tentarBloqueioFonte(cliente))) {
            await auditarConsultaFuncional(
              cliente,
              sessao,
              'rascunho_fonte_ocupada',
              'documento',
              id,
              linha.pessoa_id,
              ip,
            );
            return {
              falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.' },
            };
          }
          const atual = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
          if (!atual) throw new Error('Rascunho não pôde ser recuperado ao proteger a leitura da fonte.');
          linha = atual;
          const calculado = await this.calcularPasso(
            cliente,
            sessao,
            ip,
            id,
            linha,
            preparo.entrada,
            dados.admissaoEsperada,
          );
          if ('falha' in calculado) return calculado;
          calculo = { entrada: preparo.entrada, resultado: calculado.resultado };
          secoes.push('calculo');
          alteracoes.push(...preparo.alteracoes);
        }
      }
      let blocos: Extract<ReturnType<RascunhosService['prepararBlocos']>, { plano: unknown }>['plano'] | null = null;
      if (dados.blocos !== undefined) {
        const preparo = this.prepararBlocos(anterior, dados.blocos);
        if ('falha' in preparo) return preparo;
        if (preparo.alteracoes.length > 0) {
          blocos = preparo.plano;
          secoes.push('blocos');
          alteracoes.push(...preparo.alteracoes);
        }
      }
      let processo: { valor: string | null } | null = null;
      if (dados.processo !== undefined) {
        const preparo = this.prepararProcesso(anterior, dados.processo);
        if ('falha' in preparo) return preparo;
        if (preparo.alteracoes.length > 0) {
          processo = { valor: dados.processo };
          secoes.push('processo');
          alteracoes.push(...preparo.alteracoes);
        }
      }
      if (secoes.length === 0)
        return { falha: { tipo: 'conflito', mensagem: 'Nenhuma alteração foi identificada no rascunho.' } };
      // Tudo validado: só agora grava, na mesma transação.
      if (calculo) await this.aplicarCalculo(cliente, id, calculo.entrada, calculo.resultado);
      if (blocos) await this.aplicarBlocos(cliente, id, blocos);
      if (processo) await this.aplicarProcesso(cliente, id, processo.valor);
      const revisao = await this.avancarRevisao(cliente, id, sessao.usuario.id);
      await this.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, alteracoes);
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_salvo', 'documento', id, linha.pessoa_id, ip, {
        secoes,
      });
      return {
        valor: resultadoSalvarRascunhoDofSchema.parse({
          documentoId: id,
          revisao: revisao.revisao,
          salvoEm: revisao.atualizadoEm.toISOString(),
          secoesAlteradas: secoes,
        }),
      };
    });
    return concluir(tentativa);
  }

  /** Recalcula revisão editável, exige confirmação dos anos removidos e invalida confirmação do início anterior. */
  async atualizar(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarRascunhoDof,
  ): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      let linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_conflito', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
          },
        };
      }
      if (!linha.regra_atual) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'rascunho_regra_incompativel',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: {
            tipo: 'conflito',
            mensagem:
              'A versão de regra deste rascunho não é a versão disponível para cálculo. Contate o administrador.',
          },
        };
      }
      if (!(await tentarBloqueioFonte(cliente))) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_fonte_ocupada', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.' },
        };
      }
      const atual = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
      if (!atual) throw new Error('Rascunho não pôde ser recuperado ao proteger a leitura da fonte.');
      linha = atual;
      const anterior = await this.consulta.apresentar(cliente, linha);
      if (anterior.encaminhamento) {
        return { falha: { tipo: 'conflito', mensagem: 'Recolha o encaminhamento antes de editar o rascunho.' } };
      }
      const preparo = this.prepararCalculo(linha, anterior, dados);
      if ('falha' in preparo) return preparo;
      if (preparo.alteracoes.length === 0)
        return { falha: { tipo: 'conflito', mensagem: 'Nenhuma alteração foi identificada no rascunho.' } };
      const calculado = await this.calcularPasso(
        cliente,
        sessao,
        ip,
        id,
        linha,
        preparo.entrada,
        dados.admissaoEsperada,
      );
      if ('falha' in calculado) return calculado;
      await this.aplicarCalculo(cliente, id, preparo.entrada, calculado.resultado);
      await this.avancarRevisao(cliente, id, sessao.usuario.id);
      await this.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, preparo.alteracoes);
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'rascunho_editado',
        'documento',
        id,
        preparo.entrada.pessoaId,
        ip,
      );
      return { valor: await this.reler(cliente, sessao, id, 'Rascunho atualizado não pôde ser recuperado.') };
    });
    return concluir(tentativa);
  }

  /** Valida tipos/identidades e preserva blocos existentes, registrando reordenação, desativação e ajustes cifrados. */
  async atualizarBlocos(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarBlocosDof,
  ): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const aberto = await this.abrirParaAlteracao(
        cliente,
        sessao,
        ip,
        id,
        dados.revisao,
        'Recolha o encaminhamento antes de editar os blocos.',
      );
      if ('falha' in aberto) return aberto;
      const preparo = this.prepararBlocos(aberto.anterior, dados.blocos);
      if ('falha' in preparo) return preparo;
      if (preparo.alteracoes.length === 0)
        return { falha: { tipo: 'conflito', mensagem: 'Nenhuma alteração foi identificada nos blocos.' } };
      await this.aplicarBlocos(cliente, id, preparo.plano);
      await this.avancarRevisao(cliente, id, sessao.usuario.id);
      await this.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, preparo.alteracoes);
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'rascunho_blocos_editados',
        'documento',
        id,
        aberto.linha.pessoa_id,
        ip,
      );
      return {
        valor: await this.reler(cliente, sessao, id, 'Rascunho com blocos atualizados não pôde ser recuperado.'),
      };
    });
    return concluir(tentativa);
  }

  /** Valida máscaras configuradas e registra mudança cifrada do processo sob controle de revisão. */
  async atualizarProcesso(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarProcessoDof,
  ): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const aberto = await this.abrirParaAlteracao(
        cliente,
        sessao,
        ip,
        id,
        dados.revisao,
        'Recolha o encaminhamento antes de editar o processo.',
      );
      if ('falha' in aberto) return aberto;
      const preparo = this.prepararProcesso(aberto.anterior, dados.processo);
      if ('falha' in preparo) return preparo;
      if (preparo.alteracoes.length === 0) {
        return { falha: { tipo: 'conflito', mensagem: 'O número de processo não foi alterado.' } };
      }
      await this.aplicarProcesso(cliente, id, dados.processo);
      await this.avancarRevisao(cliente, id, sessao.usuario.id);
      await this.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, preparo.alteracoes);
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'rascunho_processo_editado',
        'documento',
        id,
        aberto.linha.pessoa_id,
        ip,
      );
      return {
        valor: await this.reler(cliente, sessao, id, 'Rascunho com processo atualizado não pôde ser recuperado.'),
      };
    });
    return concluir(tentativa);
  }

  /** Confirma início ajustado somente contra admissão/regra atuais e revisão não encaminhada. */
  async confirmarInicio(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: ConfirmarInicioDof,
  ): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_conflito', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
          },
        };
      }
      // A edição é compartilhada (decisão 030), mas a confirmação do início é do autor (decisão 012; desde a
      // fatia 2 o admin não escreve em documento). Confirmações antigas do admin continuam legíveis.
      if (linha.criado_por !== sessao.usuario.id) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'confirmacao_inicio_negada',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return { falha: { tipo: 'proibido', mensagem: 'Somente o autor do rascunho confirma o ajuste do início.' } };
      }
      if (!(await tentarBloqueioFonte(cliente))) {
        await auditarConsultaFuncional(
          cliente,
          sessao,
          'confirmacao_inicio_fonte_ocupada',
          'documento',
          id,
          linha.pessoa_id,
          ip,
        );
        return {
          falha: { tipo: 'conflito', mensagem: 'A fonte está sendo atualizada. Aguarde e tente confirmar novamente.' },
        };
      }
      const atual = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
      if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a confirmação do início.');
      const rascunho = await this.consulta.apresentar(cliente, atual);
      if (rascunho.encaminhamento) {
        return {
          falha: { tipo: 'conflito', mensagem: 'Recolha o encaminhamento antes de confirmar o ajuste do início.' },
        };
      }
      if (!atual.regra_atual || !rascunho.admissao || rascunho.admissao !== rascunho.resultado.admissaoConsiderada) {
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'A admissão ou a regra do rascunho mudou. Reabra e confira o cálculo antes de confirmar.',
          },
        };
      }
      if (rascunho.entrada.inicio >= rascunho.admissao) {
        return { falha: { tipo: 'invalido', mensagem: 'Este rascunho não possui início ajustado à admissão.' } };
      }
      if (rascunho.inicioAjustadoConfirmado) {
        return {
          falha: { tipo: 'conflito', mensagem: 'O ajuste do início já foi confirmado nesta versão do cálculo.' },
        };
      }
      const tempo = await cliente.query<{ confirmado_em: Date }>('SELECT now() AS confirmado_em');
      const confirmacao = confirmacaoInicioProtegidaSchema.parse({
        inicio: rascunho.entrada.inicio,
        admissao: rascunho.admissao,
        confirmadoPor: sessao.usuario.id,
        confirmadoEm: tempo.rows[0].confirmado_em.toISOString(),
      });
      await cliente.query(
        `
        UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1, atualizado_por = $2,
          atualizado_em = now(), revisao = revisao + 1 WHERE id = $3
      `,
        [this.escrita.cifrar('documento', id, 'confirmacao_inicio_cifrada', confirmacao), sessao.usuario.id, id],
      );
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'inicio_ajustado_confirmado',
        'documento',
        id,
        atual.pessoa_id,
        ip,
      );
      const confirmado = await this.consulta.linha(
        cliente,
        id,
        sessao.usuario.id,
        'alteracao',
        false,
        'rascunho',
        true,
      );
      if (!confirmado) throw new Error('Rascunho com início confirmado não pôde ser recuperado.');
      return { valor: await this.consulta.apresentar(cliente, confirmado) };
    });
    return concluir(tentativa);
  }

  /** Bloqueia coordenador ativo sem espera e registra encaminhamento após revalidar autoria e revisão. */
  async encaminhar(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: EncaminharRascunhoDof,
  ): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const proprio = await cliente.query(
        `
        SELECT 1 FROM documentos.documento
        WHERE id = $1 AND criado_por = $2 AND tipo = 'DOF' AND status = 'rascunho'
      `,
        [id, sessao.usuario.id],
      );
      if (proprio.rowCount !== 1) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (dados.destinatarioId === sessao.usuario.id) {
        return { falha: { tipo: 'invalido', mensagem: 'Selecione outro coordenador como destinatário.' } };
      }
      await cliente.query('SAVEPOINT destinatario_encaminhamento');
      let destinatario: { id: string } | undefined;
      try {
        const consulta = await cliente.query<{ id: string }>(
          `
          SELECT id FROM seguranca.usuario WHERE id = $1 AND ativo AND papel = 'coordenador' FOR UPDATE NOWAIT
        `,
          [dados.destinatarioId],
        );
        destinatario = consulta.rows[0];
        await cliente.query('RELEASE SAVEPOINT destinatario_encaminhamento');
      } catch (erro) {
        await cliente.query('ROLLBACK TO SAVEPOINT destinatario_encaminhamento');
        await cliente.query('RELEASE SAVEPOINT destinatario_encaminhamento');
        if (erro instanceof DatabaseError && erro.code === '55P03') {
          return {
            falha: { tipo: 'conflito', mensagem: 'O destinatário está em outra operação. Tente encaminhar novamente.' },
          };
        }
        throw erro;
      }
      if (!destinatario) {
        return { falha: { tipo: 'invalido', mensagem: 'Selecione um coordenador ativo para receber o rascunho.' } };
      }
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao');
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_conflito', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
          },
        };
      }
      if (await this.consulta.encaminhamento(cliente, id)) {
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'O rascunho já está encaminhado; recolha-o antes de encaminhar novamente.',
          },
        };
      }
      await cliente.query(
        `
        UPDATE documentos.documento SET atualizado_por = $1, atualizado_em = now(), revisao = revisao + 1 WHERE id = $2
      `,
        [sessao.usuario.id, id],
      );
      await cliente.query(
        `
        INSERT INTO documentos.encaminhamento_dof (id, documento_id, encaminhado_por, destinatario_id)
        VALUES ($1, $2, $3, $4)
      `,
        [randomUUID(), id, sessao.usuario.id, dados.destinatarioId],
      );
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_encaminhado', 'documento', id, linha.pessoa_id, ip, {
        destinatarioId: dados.destinatarioId,
      });
      const atualizado = await this.consulta.linha(cliente, id, sessao.usuario.id);
      if (!atualizado) throw new Error('Rascunho encaminhado não pôde ser recuperado.');
      return { valor: await this.consulta.apresentar(cliente, atualizado) };
    });
    return concluir(tentativa);
  }

  /** Encerra encaminhamento ativo sob lock do documento e mantém motivo cifrado e auditoria. */
  async recolher(sessao: SessaoAutenticada, ip: string, id: string, dados: RecolherRascunhoDof): Promise<RascunhoDof> {
    const tentativa = await transacao<Tentativa<RascunhoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao');
      if (!linha) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_conflito', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
          },
        };
      }
      const encaminhamento = await this.consulta.encaminhamento(cliente, id);
      if (!encaminhamento) {
        return { falha: { tipo: 'conflito', mensagem: 'O rascunho não possui encaminhamento ativo.' } };
      }
      await cliente.query(
        `
        UPDATE documentos.encaminhamento_dof
        SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2 WHERE id = $3
      `,
        [
          sessao.usuario.id,
          this.escrita.cifrar('encaminhamento_dof', encaminhamento.id, 'motivo_cifrado', dados.motivo),
          encaminhamento.id,
        ],
      );
      await cliente.query(
        `
        UPDATE documentos.documento SET atualizado_por = $1, atualizado_em = now(), revisao = revisao + 1 WHERE id = $2
      `,
        [sessao.usuario.id, id],
      );
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_recolhido', 'documento', id, linha.pessoa_id, ip, {
        destinatarioId: encaminhamento.destinatario_id,
      });
      const atualizado = await this.consulta.linha(cliente, id, sessao.usuario.id);
      if (!atualizado) throw new Error('Rascunho recolhido não pôde ser recuperado.');
      return { valor: await this.consulta.apresentar(cliente, atualizado) };
    });
    return concluir(tentativa);
  }

  /** Permite ao destinatário ou administrador devolver encaminhamento ativo com revisão e motivo. */
  async devolver(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: DevolverRascunhoDof,
  ): Promise<ResultadoDevolucaoDof> {
    const tentativa = await transacao<Tentativa<ResultadoDevolucaoDof>>(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('receber_encaminhamento'));
      const linha = await this.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true);
      const encaminhamento = linha ? await this.consulta.encaminhamento(cliente, id) : undefined;
      if (
        !linha ||
        !encaminhamento ||
        linha.criado_por === sessao.usuario.id ||
        encaminhamento.destinatario_id !== sessao.usuario.id
      ) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_nao_encontrado', 'documento', id, null, ip);
        return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
      }
      if (linha.revisao !== dados.revisao || linha.revisao === 2147483647) {
        await auditarConsultaFuncional(cliente, sessao, 'rascunho_conflito', 'documento', id, linha.pessoa_id, ip);
        return {
          falha: {
            tipo: 'conflito',
            mensagem: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
          },
        };
      }
      const encerrado = await cliente.query<{ recolhido_em: Date }>(
        `
        UPDATE documentos.encaminhamento_dof
        SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2
        WHERE id = $3 RETURNING recolhido_em
      `,
        [
          sessao.usuario.id,
          this.escrita.cifrar('encaminhamento_dof', encaminhamento.id, 'motivo_cifrado', dados.motivo),
          encaminhamento.id,
        ],
      );
      if (encerrado.rowCount !== 1) throw new Error('O encaminhamento não pôde ser devolvido.');
      await cliente.query(
        `
        UPDATE documentos.documento SET atualizado_por = $1, atualizado_em = now(), revisao = revisao + 1 WHERE id = $2
      `,
        [sessao.usuario.id, id],
      );
      await auditarConsultaFuncional(cliente, sessao, 'rascunho_devolvido', 'documento', id, linha.pessoa_id, ip, {
        destinatarioId: encaminhamento.destinatario_id,
      });
      return {
        valor: resultadoDevolucaoDofSchema.parse({
          documentoId: id,
          revisao: linha.revisao + 1,
          devolvidoEm: encerrado.rows[0].recolhido_em.toISOString(),
        }),
      };
    });
    return concluir(tentativa);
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
