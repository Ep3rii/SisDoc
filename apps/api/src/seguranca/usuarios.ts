import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  papelSchema,
  situacaoSessaoSchema,
  type AtualizarUsuario,
  type CriarUsuario,
  type PaginaAuditoria,
  type PaginaSessoes,
  type PaginaUsuarios,
  type SituacaoSessao,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import { DatabaseError, type Pool, type PoolClient } from 'pg';
import { transacao } from '../banco';
import { AutenticacaoService, type SessaoAutenticada } from './autenticacao';
import { papeisPermitidos } from './permissoes';
import { gerarHashSenha } from './senhas';
import { confirmarSessao } from './sessao-transacao';

type UsuarioBanco = {
  id: string;
  matricula: string;
  nome: string;
  email: string | null;
  papel: string;
  ativo: boolean;
  troca_senha_obrigatoria: boolean;
};

function usuarioAdministrativo(usuario: UsuarioBanco): UsuarioAdministrativo {
  return {
    id: usuario.id,
    matricula: usuario.matricula,
    nome: usuario.nome,
    email: usuario.email,
    papel: papelSchema.parse(usuario.papel),
    ativo: usuario.ativo,
    trocaSenhaObrigatoria: usuario.troca_senha_obrigatoria,
  };
}

async function registrarEvento(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  acao: string,
  entidade: string,
  entidadeId: string | null,
  ip: string,
  campos: readonly string[] = [],
): Promise<void> {
  await cliente.query(`
    INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, ip, detalhes)
    VALUES ($1, $2, $3, $4, $5, jsonb_build_object('campos', $6::text[]))
  `, [sessao.usuario.id, acao, entidade, entidadeId, ip, campos]);
}

async function bloquearAdministracao(cliente: PoolClient): Promise<void> {
  await cliente.query('SELECT pg_advisory_xact_lock(1936286851, 2001)');
}

export class UsuariosService {
  constructor(private readonly banco: Pool, private readonly autenticacao: AutenticacaoService) {}

  async listar(sessao: SessaoAutenticada, ip: string, limite: number, cursor?: string): Promise<PaginaUsuarios> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('gerenciar_usuarios'));
      const resultado = await cliente.query<UsuarioBanco>(`
        SELECT id, matricula, nome, email, papel, ativo, troca_senha_obrigatoria
        FROM seguranca.usuario WHERE ($1::uuid IS NULL OR id > $1::uuid)
        ORDER BY id LIMIT $2
      `, [cursor ?? null, limite + 1]);
      await registrarEvento(cliente, sessao, 'usuarios_listados', 'usuario', null, ip);
      return {
        itens: resultado.rows.slice(0, limite).map(usuarioAdministrativo),
        proximoCursor: resultado.rows.length > limite ? resultado.rows[limite - 1].id : null,
      };
    });
  }

  async criar(sessao: SessaoAutenticada, ip: string, dados: CriarUsuario): Promise<UsuarioAdministrativo> {
    await this.autenticacao.validarSenhaNova(dados.senha);
    const senhaHash = await gerarHashSenha(dados.senha);
    try {
      return await transacao(this.banco, async (cliente) => {
        await bloquearAdministracao(cliente);
        await confirmarSessao(cliente, sessao, papeisPermitidos('gerenciar_usuarios'));
        const resultado = await cliente.query<UsuarioBanco>(`
          INSERT INTO seguranca.usuario (id, matricula, nome, email, senha_hash, papel)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id, matricula, nome, email, papel, ativo, troca_senha_obrigatoria
        `, [randomUUID(), dados.matricula, dados.nome, dados.email ?? null, senhaHash, dados.papel]);
        const usuario = usuarioAdministrativo(resultado.rows[0]);
        await registrarEvento(cliente, sessao, 'usuario_criado', 'usuario', usuario.id, ip);
        return usuario;
      });
    } catch (erro) {
      if (erro instanceof DatabaseError && erro.code === '23505'
          && ['usuario_matricula_normalizada', 'usuario_matricula_key'].includes(erro.constraint ?? '')) {
        throw new ConflictException('Já existe um usuário com essa matrícula.');
      }
      throw erro;
    }
  }

  async atualizar(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    dados: AtualizarUsuario,
  ): Promise<UsuarioAdministrativo> {
    return transacao(this.banco, async (cliente) => {
      await bloquearAdministracao(cliente);
      await confirmarSessao(cliente, sessao, papeisPermitidos('gerenciar_usuarios'));
      const consulta = await cliente.query<UsuarioBanco>(`
        SELECT id, matricula, nome, email, papel, ativo, troca_senha_obrigatoria
        FROM seguranca.usuario WHERE id = $1 FOR UPDATE
      `, [id]);
      const atual = consulta.rows[0];
      if (!atual) throw new NotFoundException('Usuário não encontrado.');
      const papel = dados.papel ?? atual.papel;
      const ativo = dados.ativo ?? atual.ativo;
      if (atual.papel === 'admin' && atual.ativo && (papel !== 'admin' || !ativo)) {
        const outros = await cliente.query<{ existe: boolean }>(`
          SELECT EXISTS (SELECT 1 FROM seguranca.usuario WHERE id <> $1 AND papel = 'admin' AND ativo) AS existe
        `, [id]);
        if (!outros.rows[0].existe) {
          throw new ConflictException('Mantenha ao menos um administrador ativo.');
        }
      }
      const resultado = await cliente.query<UsuarioBanco>(`
        UPDATE seguranca.usuario SET nome = $2, email = $3, papel = $4, ativo = $5
        WHERE id = $1
        RETURNING id, matricula, nome, email, papel, ativo, troca_senha_obrigatoria
      `, [id, dados.nome ?? atual.nome, dados.email === undefined ? atual.email : dados.email, papel, ativo]);
      if (papel !== atual.papel || ativo !== atual.ativo) {
        // O término fica no nome de quem perdeu a sessão; o ato do administrador é o `usuario_atualizado`.
        await this.autenticacao.encerrarSessoes(cliente, { usuarioId: id }, 'administrador', null);
      }
      await registrarEvento(cliente, sessao, 'usuario_atualizado', 'usuario', id, ip, Object.keys(dados));
      return usuarioAdministrativo(resultado.rows[0]);
    });
  }

  async redefinirSenha(sessao: SessaoAutenticada, ip: string, id: string, senha: string): Promise<void> {
    await this.autenticacao.validarSenhaNova(senha);
    const senhaHash = await gerarHashSenha(senha);
    await transacao(this.banco, async (cliente) => {
      await bloquearAdministracao(cliente);
      await confirmarSessao(cliente, sessao, papeisPermitidos('gerenciar_usuarios'));
      const resultado = await cliente.query(`
        UPDATE seguranca.usuario SET senha_hash = $2, troca_senha_obrigatoria = true,
          tentativas_falhas = 0, bloqueado_ate = NULL
        WHERE id = $1 RETURNING id
      `, [id, senhaHash]);
      if (resultado.rowCount !== 1) throw new NotFoundException('Usuário não encontrado.');
      await this.autenticacao.encerrarSessoes(cliente, { usuarioId: id }, 'administrador', null);
      await registrarEvento(cliente, sessao, 'senha_redefinida', 'usuario', id, ip);
    });
  }

  async listarAuditoria(sessao: SessaoAutenticada, ip: string, limite: number, cursor?: string): Promise<PaginaAuditoria> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_auditoria'));
      const resultado = await cliente.query<{
        id: string; usuario_id: string | null; nome: string | null; matricula: string | null;
        acao: string; entidade: string; entidade_id: string | null; em: Date;
      }>(`
        SELECT a.id, a.usuario_id, u.nome, u.matricula, a.acao, a.entidade,
          CASE WHEN a.entidade = 'usuario' THEN a.entidade_id ELSE NULL END AS entidade_id, a.em
        FROM seguranca.auditoria a
        LEFT JOIN seguranca.usuario u ON u.id = a.usuario_id
        WHERE ($1::bigint IS NULL OR a.id < $1::bigint)
        ORDER BY a.id DESC LIMIT $2
      `, [cursor ?? null, limite + 1]);
      await registrarEvento(cliente, sessao, 'auditoria_consultada', 'auditoria', null, ip);
      return {
        itens: resultado.rows.slice(0, limite).map((evento) => ({
          id: evento.id,
          usuarioId: evento.usuario_id,
          usuarioNome: evento.nome,
          usuarioMatricula: evento.matricula,
          acao: evento.acao,
          entidade: evento.entidade,
          entidadeId: evento.entidade_id,
          em: evento.em.toISOString(),
        })),
        proximoCursor: resultado.rows.length > limite ? resultado.rows[limite - 1].id : null,
      };
    });
  }

  /**
   * Sessões de acesso, da mais recente para a mais antiga: quem entrou, de que IP, quando entrou,
   * quando saiu (ou venceu) e por quanto tempo. Liga cada login ao seu término pela referência opaca
   * da sessão; logins anteriores a esse registro aparecem como "não registrado".
   */
  async listarSessoes(sessao: SessaoAutenticada, ip: string, limite: number, cursor?: string): Promise<PaginaSessoes> {
    // Sessões vencidas e ainda não varridas apareceriam como ativas.
    await this.autenticacao.varrerSessoesVencidas();
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_auditoria'));
      const resultado = await cliente.query<{
        id: string; nome: string | null; matricula: string | null; ip: string | null; inicio: Date;
        referencia: string | null; motivo: string | null; fim: Date | null; agora: Date;
      }>(`
        WITH logins AS (
          SELECT id, usuario_id, ip, em, detalhes->>'sessao' AS referencia
          FROM seguranca.auditoria
          WHERE acao = 'login' AND ($1::bigint IS NULL OR id < $1::bigint)
          ORDER BY id DESC LIMIT $2
        ), fins AS (
          SELECT DISTINCT ON (e.detalhes->>'sessao') e.detalhes->>'sessao' AS referencia,
            e.detalhes->>'motivo' AS motivo, COALESCE((e.detalhes->>'fim')::timestamptz, e.em) AS fim
          FROM seguranca.auditoria e
          WHERE e.acao IN ('logout', 'sessao_encerrada', 'sessao_expirada')
            AND e.id > (SELECT min(id) FROM logins)
            AND e.detalhes->>'sessao' IN (SELECT referencia FROM logins WHERE referencia IS NOT NULL)
          ORDER BY e.detalhes->>'sessao', e.id
        )
        SELECT l.id, u.nome, u.matricula, host(l.ip) AS ip, l.em AS inicio, l.referencia,
          f.motivo, f.fim, now() AS agora
        FROM logins l
        LEFT JOIN seguranca.usuario u ON u.id = l.usuario_id
        LEFT JOIN fins f ON f.referencia = l.referencia
        ORDER BY l.id DESC
      `, [cursor ?? null, limite + 1]);
      await registrarEvento(cliente, sessao, 'sessoes_consultadas', 'auditoria', null, ip);
      const segundos = (de: Date, ate: Date) => Math.max(0, Math.round((ate.getTime() - de.getTime()) / 1000));
      return {
        itens: resultado.rows.slice(0, limite).map((linha) => {
          const situacao: SituacaoSessao = linha.referencia === null ? 'nao_registrado'
            : linha.motivo === null ? 'ativa' : situacaoSessaoSchema.parse(linha.motivo);
          return {
            id: linha.id,
            usuarioNome: linha.nome,
            usuarioMatricula: linha.matricula,
            ip: linha.ip,
            inicio: linha.inicio.toISOString(),
            fim: linha.fim?.toISOString() ?? null,
            duracaoSegundos: situacao === 'nao_registrado' ? null
              : segundos(linha.inicio, linha.fim ?? linha.agora),
            situacao,
          };
        }),
        proximoCursor: resultado.rows.length > limite ? resultado.rows[limite - 1].id : null,
      };
    });
  }
}
