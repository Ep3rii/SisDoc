import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import {
  BadRequestException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { papelSchema, type Configuracao } from '@sisdoc/contratos';
import { verify } from 'argon2';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import { ErroPoliticaSenha, gerarHashSenha, verificarSenha } from './senhas';
import { hashSessao, novoTokenSessao, referenciaSessao, tokenCsrf } from './tokens';
import type { Papel } from './permissoes';

/** Intervalo da varredura que registra na auditoria e remove as sessões vencidas. */
const INTERVALO_VARREDURA_MS = 5 * 60 * 1000;

/** Por que uma sessão ainda válida foi encerrada; a vencida é registrada como `sessao_expirada`. */
export type MotivoEncerramento = 'logout' | 'troca_senha' | 'administrador' | 'novo_login';

/** Sessões a remover: uma (pelo hash), todas de um usuário ou todas as vencidas. */
type AlvoEncerramento = { hash: Buffer } | { usuarioId: string } | 'vencidas';

/** Mesmas regras de `obterSessao`: 8 h desde o login ou 30 min sem uso. */
const CONDICAO_VENCIDA = "expira_em <= now() OR ultimo_uso <= now() - interval '30 minutes'";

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

type Limite = { escopo: 'ip' | 'matricula'; hash: Buffer; maximo: number };

function usuarioPublico(usuario: UsuarioIdentidade): UsuarioSessao {
  return {
    id: usuario.id,
    matricula: usuario.matricula,
    nome: usuario.nome,
    papel: papelSchema.parse(usuario.papel),
    trocaSenhaObrigatoria: usuario.troca_senha_obrigatoria,
  };
}

@Injectable()
export class AutenticacaoService implements OnModuleInit, OnModuleDestroy {
  private readonly hashFicticio: Promise<string>;
  private readonly chaveHmac: Buffer;
  private varredura?: NodeJS.Timeout;

  constructor(private readonly banco: Pool, private readonly configuracao: Configuracao) {
    this.chaveHmac = Buffer.from(configuracao.chaves.hmac, 'base64');
    this.hashFicticio = gerarHashSenha(randomBytes(32).toString('base64url'));
  }

  async onModuleInit(): Promise<void> {
    await this.hashFicticio;
    this.varredura = setInterval(() => {
      this.varrerSessoesVencidas().catch((erro: unknown) => {
        process.stderr.write(`Falha ao registrar sessões vencidas: ${erro instanceof Error ? erro.message : String(erro)}\n`);
      });
    }, INTERVALO_VARREDURA_MS);
    this.varredura.unref();
  }

  onModuleDestroy(): void {
    if (this.varredura) clearInterval(this.varredura);
  }

  /**
   * Remove sessões e registra o término de cada uma na mesma transação, com a referência do login.
   * A sessão que já tinha vencido é registrada como `sessao_expirada`, com o momento real do vencimento,
   * qualquer que seja o motivo da remoção. Devolve quantas sessões foram removidas.
   */
  async encerrarSessoes(
    cliente: PoolClient,
    alvo: AlvoEncerramento,
    motivo: MotivoEncerramento,
    ip: string | null,
  ): Promise<number> {
    const [condicao, parametros] = alvo === 'vencidas' ? [CONDICAO_VENCIDA, []]
      : 'hash' in alvo ? ['id_hash = $1', [alvo.hash]] : ['usuario_id = $1', [alvo.usuarioId]];
    const removidas = await cliente.query<{
      usuario_id: string; id_hash: Buffer; vencida: boolean; por_limite: boolean; fim: Date;
    }>(`
      WITH removidas AS (
        DELETE FROM seguranca.sessao WHERE ${condicao}
        RETURNING usuario_id, id_hash, expira_em, ultimo_uso
      )
      SELECT usuario_id, id_hash,
        (${CONDICAO_VENCIDA}) AS vencida,
        expira_em <= ultimo_uso + interval '30 minutes' AS por_limite,
        LEAST(expira_em, ultimo_uso + interval '30 minutes') AS fim
      FROM removidas
    `, parametros);
    for (const sessao of removidas.rows) {
      const referencia = referenciaSessao(sessao.id_hash, this.configuracao.chaves.hmac);
      if (sessao.vencida) {
        await cliente.query(`
          INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, detalhes)
          VALUES ($1, 'sessao_expirada', 'autenticacao',
            jsonb_build_object('sessao', $2::text, 'motivo', $3::text, 'fim', $4::timestamptz))
        `, [sessao.usuario_id, referencia, sessao.por_limite ? 'limite_8h' : 'inatividade', sessao.fim]);
      } else {
        await cliente.query(`
          INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip, detalhes)
          VALUES ($1, $2, 'autenticacao', $3, jsonb_build_object('sessao', $4::text, 'motivo', $5::text))
        `, [sessao.usuario_id, motivo === 'logout' ? 'logout' : 'sessao_encerrada', ip, referencia, motivo]);
      }
    }
    return removidas.rowCount ?? 0;
  }

  /** Registra o término das sessões vencidas (inatividade ou 8 h) e as remove. */
  async varrerSessoesVencidas(): Promise<number> {
    return transacao(this.banco, (cliente) => this.encerrarSessoes(cliente, 'vencidas', 'logout', null));
  }

  private hashLimite(escopo: Limite['escopo'], valor: string): Buffer {
    return createHmac('sha256', this.chaveHmac).update(`sisdoc/limite/${escopo}/v1\0`, 'utf8')
      .update(valor, 'utf8').digest();
  }

  private async verificarHash(hash: string, senha: string): Promise<boolean> {
    try {
      return await verify(hash, senha);
    } catch {
      throw new ServiceUnavailableException('Não foi possível verificar a credencial. Contate o administrador.');
    }
  }

  private async registrarAuditoria(
    cliente: PoolClient,
    usuarioId: string | null,
    acao: string,
    ip: string,
    detalhes: Record<string, string> = {},
  ): Promise<void> {
    await cliente.query(
      "INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip, detalhes) VALUES ($1, $2, 'autenticacao', $3, $4::jsonb)",
      [usuarioId, acao, ip, JSON.stringify(detalhes)],
    );
  }

  private async prepararLimites(cliente: PoolClient, matricula: string, ip: string): Promise<{ limites: Limite[]; bloqueado: boolean }> {
    const normalizada = (await cliente.query<{ valor: string }>(
      'SELECT upper(btrim($1::text)) AS valor', [matricula],
    )).rows[0].valor;
    const limites: Limite[] = [
      { escopo: 'ip', hash: this.hashLimite('ip', ip), maximo: 20 },
      { escopo: 'matricula', hash: this.hashLimite('matricula', normalizada), maximo: 5 },
    ];
    let bloqueado = false;
    for (const limite of limites) {
      await cliente.query(
        'INSERT INTO seguranca.limite_login (escopo, identificador_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [limite.escopo, limite.hash],
      );
      const resultado = await cliente.query<{
        falhas: number; bloqueado: boolean; janela_expirada: boolean; bloqueio_expirado: boolean;
      }>(`
        SELECT falhas, COALESCE(bloqueado_ate > now(), false) AS bloqueado,
          janela_inicio <= now() - interval '15 minutes' AS janela_expirada,
          COALESCE(bloqueado_ate <= now(), false) AS bloqueio_expirado
        FROM seguranca.limite_login WHERE escopo = $1 AND identificador_hash = $2 FOR UPDATE
      `, [limite.escopo, limite.hash]);
      const estado = resultado.rows[0];
      if (!estado.bloqueado && (estado.janela_expirada || estado.bloqueio_expirado)) {
        await cliente.query(`
          UPDATE seguranca.limite_login SET falhas = 0, janela_inicio = now(), bloqueado_ate = NULL
          WHERE escopo = $1 AND identificador_hash = $2
        `, [limite.escopo, limite.hash]);
      } else if (estado.bloqueado || estado.falhas >= limite.maximo) {
        bloqueado = true;
      }
    }
    return { limites, bloqueado };
  }

  private async falharLimites(cliente: PoolClient, limites: Limite[]): Promise<void> {
    for (const limite of limites) {
      await cliente.query(`
        UPDATE seguranca.limite_login
        SET falhas = falhas + 1,
          bloqueado_ate = CASE WHEN falhas + 1 >= $3 THEN now() + interval '15 minutes' ELSE bloqueado_ate END
        WHERE escopo = $1 AND identificador_hash = $2
      `, [limite.escopo, limite.hash, limite.maximo]);
    }
  }

  private async conferirCredencial<T>(
    matricula: string,
    senha: string,
    ip: string,
    acao: 'login' | 'troca_senha',
    usuarioObrigatorio: string | undefined,
    aoValidar: (cliente: PoolClient, usuario: UsuarioBanco) => Promise<T>,
    /** Detalhes sem dado pessoal gravados no evento de sucesso (ex.: referência da sessão criada). */
    detalhesSucesso: (saida: T) => Record<string, string> = () => ({}),
  ): Promise<T> {
    if (!isIP(ip)) throw new BadRequestException('Não foi possível identificar o endereço do cliente.');
    const resultado = await transacao(this.banco, async (cliente) => {
      const { limites, bloqueado } = await this.prepararLimites(cliente, matricula, ip);
      if (bloqueado) {
        await this.verificarHash(await this.hashFicticio, senha);
        await this.registrarAuditoria(cliente, usuarioObrigatorio ?? null, `${acao}_falhou`, ip);
        return null;
      }
      const consulta = await cliente.query<UsuarioBanco>(`
        SELECT id, matricula, nome, papel, senha_hash, ativo, troca_senha_obrigatoria, tentativas_falhas,
          COALESCE(bloqueado_ate > now(), false) AS bloqueado,
          COALESCE(bloqueado_ate <= now(), false) AS bloqueio_expirado
        FROM seguranca.usuario WHERE upper(btrim(matricula)) = upper(btrim($1::text)) FOR UPDATE
      `, [matricula]);
      const usuario = consulta.rows[0];
      const senhaValida = await this.verificarHash(usuario?.senha_hash ?? await this.hashFicticio, senha);
      if (!usuario || !senhaValida || !usuario.ativo || usuario.bloqueado ||
          (usuarioObrigatorio && usuario.id !== usuarioObrigatorio)) {
        await this.falharLimites(cliente, limites);
        if (usuario && !usuario.bloqueado) {
          const falhas = usuario.bloqueio_expirado ? 1 : usuario.tentativas_falhas + 1;
          await cliente.query(`
            UPDATE seguranca.usuario SET tentativas_falhas = $2,
              bloqueado_ate = CASE WHEN $2 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
            WHERE id = $1
          `, [usuario.id, falhas]);
        }
        await this.registrarAuditoria(cliente, usuarioObrigatorio ?? null, `${acao}_falhou`, ip);
        return null;
      }
      await cliente.query(`
        UPDATE seguranca.limite_login SET falhas = 0, janela_inicio = now(), bloqueado_ate = NULL
        WHERE escopo = 'matricula' AND identificador_hash = $1
      `, [limites[1].hash]);
      await cliente.query(`
        UPDATE seguranca.usuario SET tentativas_falhas = 0, bloqueado_ate = NULL,
          ultimo_login = CASE WHEN $2 = 'login' THEN now() ELSE ultimo_login END
        WHERE id = $1
      `, [usuario.id, acao]);
      const saida = await aoValidar(cliente, usuario);
      await this.registrarAuditoria(cliente, usuario.id, acao, ip, detalhesSucesso(saida));
      return saida;
    });
    if (resultado === null) throw new UnauthorizedException('Matrícula ou senha inválida.');
    return resultado;
  }

  async validarSenhaNova(senha: string): Promise<void> {
    const lista = this.configuracao.seguranca?.listaSenhas;
    if (!lista) throw new ServiceUnavailableException('Configure a lista local de senhas comuns antes de alterar senhas.');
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
      if (tokenAnterior) await this.encerrarSessoes(cliente, { hash: hashSessao(tokenAnterior) }, 'novo_login', ip);
      const token = novoTokenSessao();
      await cliente.query(`
        INSERT INTO seguranca.sessao (id_hash, usuario_id, expira_em, ultimo_uso, ip)
        VALUES ($1, $2, now() + interval '8 hours', now(), $3)
      `, [hashSessao(token), usuario.id, ip]);
      return { token, csrf: tokenCsrf(token, this.configuracao.chaves.hmac), usuario: usuarioPublico(usuario) };
    }, ({ token }) => ({ sessao: referenciaSessao(hashSessao(token), this.configuracao.chaves.hmac) }));
  }

  async obterSessao(token: string): Promise<SessaoAutenticada> {
    const hash = hashSessao(token);
    const resultado = await this.banco.query<UsuarioIdentidade>(`
      UPDATE seguranca.sessao s SET ultimo_uso = now()
      FROM seguranca.usuario u
      WHERE s.id_hash = $1 AND s.usuario_id = u.id AND u.ativo
        AND s.expira_em > now() AND s.ultimo_uso > now() - interval '30 minutes'
      RETURNING u.id, u.matricula, u.nome, u.papel, u.troca_senha_obrigatoria
    `, [hash]);
    if (!resultado.rows[0]) throw new UnauthorizedException('Sessão inválida ou expirada.');
    return {
      usuario: usuarioPublico(resultado.rows[0]),
      hash,
      csrf: tokenCsrf(token, this.configuracao.chaves.hmac),
    };
  }

  async sair(sessao: SessaoAutenticada, ip: string): Promise<void> {
    await transacao(this.banco, async (cliente) => {
      // Se a varredura removeu a sessão no mesmo instante, o ato de sair continua registrado.
      if (await this.encerrarSessoes(cliente, { hash: sessao.hash }, 'logout', ip) === 0) {
        await this.registrarAuditoria(cliente, sessao.usuario.id, 'logout', ip);
      }
    });
  }

  async registrarAcessoNegado(usuarioId: string, acao: string, ip: string): Promise<void> {
    await this.banco.query(`
      INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, detalhes, ip)
      VALUES ($1, 'acesso_negado', 'autorizacao', jsonb_build_object('acao', $2::text), $3)
    `, [usuarioId, acao, ip]);
  }

  async trocarSenha(sessao: SessaoAutenticada, senhaAtual: string, senhaNova: string, ip: string): Promise<void> {
    await this.validarSenhaNova(senhaNova);
    const senhaHash = await gerarHashSenha(senhaNova);
    await this.conferirCredencial(
      sessao.usuario.matricula, senhaAtual, ip, 'troca_senha', sessao.usuario.id,
      async (cliente, usuario) => {
        if (await this.verificarHash(usuario.senha_hash, senhaNova)) {
          throw new BadRequestException('A nova senha deve ser diferente da atual.');
        }
        await cliente.query(`
          UPDATE seguranca.usuario SET senha_hash = $2, troca_senha_obrigatoria = false
          WHERE id = $1
        `, [usuario.id, senhaHash]);
        await this.encerrarSessoes(cliente, { usuarioId: usuario.id }, 'troca_senha', ip);
        return true;
      },
    );
  }
}
