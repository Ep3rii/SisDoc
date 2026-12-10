import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import {
  BadRequestException,
  Injectable,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { papelSchema, type Configuracao } from '@sisdoc/contratos';
import { verify } from 'argon2';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import { falharLimites, prepararLimites, zerarLimiteMatricula, type LimiteLogin } from './limites-login';
import { ErroPoliticaSenha, gerarHashSenha, verificarSenha } from './senhas';
import { hashSessao, novoTokenSessao, tokenCsrf } from './tokens';
import type { Papel } from './permissoes';

type UsuarioBanco = {
  id: string;
  matricula: string;
  nome: string;
  papel: Papel;
  senha_hash: string;
  ativo: boolean;
  troca_senha_obrigatoria: boolean;
  tentativas_falhas: number;
  bloqueado: boolean;
  bloqueio_expirado: boolean;
};
type UsuarioIdentidade = Pick<UsuarioBanco, 'id' | 'matricula' | 'nome' | 'papel' | 'troca_senha_obrigatoria'>;

export type UsuarioSessao = {
  id: string;
  matricula: string;
  nome: string;
  papel: Papel;
  trocaSenhaObrigatoria: boolean;
};

export type SessaoAutenticada = {
  usuario: UsuarioSessao;
  hash: Buffer;
  csrf: string;
};

function usuarioPublico(usuario: UsuarioIdentidade): UsuarioSessao {
  return {
    id: usuario.id,
    matricula: usuario.matricula,
    nome: usuario.nome,
    papel: papelSchema.parse(usuario.papel),
    trocaSenhaObrigatoria: usuario.troca_senha_obrigatoria,
  };
}

async function verificarHashSenha(hash: string, senha: string): Promise<boolean> {
  try {
    return await verify(hash, senha);
  } catch {
    throw new ServiceUnavailableException('Não foi possível verificar a credencial. Contate o administrador.');
  }
}

// O nome registrarAuditoria e a união 'login' | 'troca_senha' escrita nas assinaturas são lidos pela análise
// estática dos códigos de auditoria (tests/apoio/codigos-auditoria.ts); um alias de tipo não seria resolvido.
async function registrarAuditoria(
  cliente: PoolClient,
  usuarioId: string | null,
  acao: string,
  ip: string,
): Promise<void> {
  await cliente.query(
    "INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip) VALUES ($1, $2, 'autenticacao', $3)",
    [usuarioId, acao, ip],
  );
}

async function lerUsuarioParaLogin(cliente: PoolClient, matricula: string): Promise<UsuarioBanco | undefined> {
  const consulta = await cliente.query<UsuarioBanco>(
    `
        SELECT id, matricula, nome, papel, senha_hash, ativo, troca_senha_obrigatoria, tentativas_falhas,
          COALESCE(bloqueado_ate > now(), false) AS bloqueado,
          COALESCE(bloqueado_ate <= now(), false) AS bloqueio_expirado
        FROM seguranca.usuario WHERE upper(btrim(matricula)) = upper(btrim($1::text)) FOR UPDATE
      `,
    [matricula],
  );
  return consulta.rows[0];
}

function credencialAceita(
  usuario: UsuarioBanco | undefined,
  senhaValida: boolean,
  usuarioObrigatorio: string | undefined,
): usuario is UsuarioBanco {
  return !(
    !usuario ||
    !senhaValida ||
    !usuario.ativo ||
    usuario.bloqueado ||
    (usuarioObrigatorio && usuario.id !== usuarioObrigatorio)
  );
}

/** Conta a falha nos limites e no usuário (bloqueio de 15 min a partir de 5) e audita a tentativa. */
async function recusarCredencial(
  cliente: PoolClient,
  limites: LimiteLogin[],
  usuario: UsuarioBanco | undefined,
  usuarioObrigatorio: string | undefined,
  acao: 'login' | 'troca_senha',
  ip: string,
): Promise<void> {
  await falharLimites(cliente, limites);
  if (usuario && !usuario.bloqueado) {
    const falhas = usuario.bloqueio_expirado ? 1 : usuario.tentativas_falhas + 1;
    await cliente.query(
      `
            UPDATE seguranca.usuario SET tentativas_falhas = $2,
              bloqueado_ate = CASE WHEN $2 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
            WHERE id = $1
          `,
      [usuario.id, falhas],
    );
  }
  await registrarAuditoria(cliente, usuarioObrigatorio ?? null, `${acao}_falhou`, ip);
}

/** Zera o limite da matrícula (limites[1]) e as tentativas do usuário; o último login só conta no login. */
async function aceitarCredencial(
  cliente: PoolClient,
  limites: LimiteLogin[],
  usuario: UsuarioBanco,
  acao: 'login' | 'troca_senha',
): Promise<void> {
  await zerarLimiteMatricula(cliente, limites[1]);
  await cliente.query(
    `
        UPDATE seguranca.usuario SET tentativas_falhas = 0, bloqueado_ate = NULL,
          ultimo_login = CASE WHEN $2 = 'login' THEN now() ELSE ultimo_login END
        WHERE id = $1
      `,
    [usuario.id, acao],
  );
}

@Injectable()
export class AutenticacaoService implements OnModuleInit {
  private readonly hashFicticio: Promise<string>;
  private readonly chaveHmac: Buffer;

  constructor(
    private readonly banco: Pool,
    private readonly configuracao: Configuracao,
  ) {
    this.chaveHmac = Buffer.from(configuracao.chaves.hmac, 'base64');
    this.hashFicticio = gerarHashSenha(randomBytes(32).toString('base64url'));
  }

  async onModuleInit(): Promise<void> {
    await this.hashFicticio;
  }

  private async conferirCredencial<T>(
    matricula: string,
    senha: string,
    ip: string,
    acao: 'login' | 'troca_senha',
    usuarioObrigatorio: string | undefined,
    aoValidar: (cliente: PoolClient, usuario: UsuarioBanco) => Promise<T>,
  ): Promise<T> {
    if (!isIP(ip)) throw new BadRequestException('Não foi possível identificar o endereço do cliente.');
    // A falha devolve null para a transação confirmar os contadores; a recusa só é lançada depois.
    const resultado = await transacao(this.banco, async (cliente) => {
      const { limites, bloqueado } = await prepararLimites(cliente, this.chaveHmac, matricula, ip);
      if (bloqueado) {
        // Mesmo bloqueado, a verificação roda para o tempo de resposta não revelar o bloqueio.
        await verificarHashSenha(await this.hashFicticio, senha);
        await registrarAuditoria(cliente, usuarioObrigatorio ?? null, `${acao}_falhou`, ip);
        return null;
      }
      const usuario = await lerUsuarioParaLogin(cliente, matricula);
      const senhaValida = await verificarHashSenha(usuario?.senha_hash ?? (await this.hashFicticio), senha);
      if (!credencialAceita(usuario, senhaValida, usuarioObrigatorio)) {
        await recusarCredencial(cliente, limites, usuario, usuarioObrigatorio, acao, ip);
        return null;
      }
      await aceitarCredencial(cliente, limites, usuario, acao);
      const saida = await aoValidar(cliente, usuario);
      await registrarAuditoria(cliente, usuario.id, acao, ip);
      return saida;
    });
    if (resultado === null) throw new UnauthorizedException('Matrícula ou senha inválida.');
    return resultado;
  }

  async validarSenhaNova(senha: string): Promise<void> {
    const lista = this.configuracao.seguranca?.listaSenhas;
    if (!lista)
      throw new ServiceUnavailableException('Configure a lista local de senhas comuns antes de alterar senhas.');
    try {
      await verificarSenha(senha, lista);
    } catch (erro) {
      if (!(erro instanceof ErroPoliticaSenha)) throw erro;
      if (erro.codigo === 'invalida') throw new BadRequestException(erro.message);
      throw new ServiceUnavailableException(erro.message);
    }
  }

  async entrar(
    matricula: string,
    senha: string,
    ip: string,
    tokenAnterior?: string,
  ): Promise<{ token: string; csrf: string; usuario: UsuarioSessao }> {
    return this.conferirCredencial(matricula, senha, ip, 'login', undefined, async (cliente, usuario) => {
      if (tokenAnterior)
        await cliente.query('DELETE FROM seguranca.sessao WHERE id_hash = $1', [hashSessao(tokenAnterior)]);
      const token = novoTokenSessao();
      await cliente.query(
        `
        INSERT INTO seguranca.sessao (id_hash, usuario_id, expira_em, ultimo_uso, ip)
        VALUES ($1, $2, now() + interval '8 hours', now(), $3)
      `,
        [hashSessao(token), usuario.id, ip],
      );
      return { token, csrf: tokenCsrf(token, this.configuracao.chaves.hmac), usuario: usuarioPublico(usuario) };
    });
  }

  async obterSessao(token: string): Promise<SessaoAutenticada> {
    const hash = hashSessao(token);
    const resultado = await this.banco.query<UsuarioIdentidade>(
      `
      UPDATE seguranca.sessao s SET ultimo_uso = now()
      FROM seguranca.usuario u
      WHERE s.id_hash = $1 AND s.usuario_id = u.id AND u.ativo
        AND s.expira_em > now() AND s.ultimo_uso > now() - interval '30 minutes'
      RETURNING u.id, u.matricula, u.nome, u.papel, u.troca_senha_obrigatoria
    `,
      [hash],
    );
    if (!resultado.rows[0]) throw new UnauthorizedException('Sessão inválida ou expirada.');
    return {
      usuario: usuarioPublico(resultado.rows[0]),
      hash,
      csrf: tokenCsrf(token, this.configuracao.chaves.hmac),
    };
  }

  async sair(sessao: SessaoAutenticada, ip: string): Promise<void> {
    await transacao(this.banco, async (cliente) => {
      await cliente.query('DELETE FROM seguranca.sessao WHERE id_hash = $1', [sessao.hash]);
      await registrarAuditoria(cliente, sessao.usuario.id, 'logout', ip);
    });
  }

  async registrarAcessoNegado(usuarioId: string, acao: string, ip: string): Promise<void> {
    await this.banco.query(
      `
      INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, detalhes, ip)
      VALUES ($1, 'acesso_negado', 'autorizacao', jsonb_build_object('acao', $2::text), $3)
    `,
      [usuarioId, acao, ip],
    );
  }

  async trocarSenha(sessao: SessaoAutenticada, senhaAtual: string, senhaNova: string, ip: string): Promise<void> {
    await this.validarSenhaNova(senhaNova);
    const senhaHash = await gerarHashSenha(senhaNova);
    await this.conferirCredencial(
      sessao.usuario.matricula,
      senhaAtual,
      ip,
      'troca_senha',
      sessao.usuario.id,
      async (cliente, usuario) => {
        if (await verificarHashSenha(usuario.senha_hash, senhaNova)) {
          throw new BadRequestException('A nova senha deve ser diferente da atual.');
        }
        await cliente.query(
          `
          UPDATE seguranca.usuario SET senha_hash = $2, troca_senha_obrigatoria = false
          WHERE id = $1
        `,
          [usuario.id, senhaHash],
        );
        await cliente.query('DELETE FROM seguranca.sessao WHERE usuario_id = $1', [usuario.id]);
        return true;
      },
    );
  }
}
