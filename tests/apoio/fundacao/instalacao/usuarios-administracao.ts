import {
  paginaAuditoriaSchema,
  paginaUsuariosSchema,
  respostaSessaoSchema,
  usuarioAdministrativoSchema,
} from '@sisdoc/contratos';
import { createHash } from 'node:crypto';
import { expect } from 'vitest';
import { z } from 'zod';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { administradorTeste, caPem, senhaAdminNova, senhaComum } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';

export async function prepararAdministracaoDeUsuarios(ambiente: AmbienteFundacao) {
  const { portaHttps } = ambiente;

  const cliente = await conectarBanco(ambiente, 'migrador');
  const senhaInicial = 'SenhaInicialSintetica!12345';
  const senhaAlterada = 'SenhaAlteradaSintetica!12345';
  const senhaRedefinida = 'SenhaRedefinidaSintetica!12345';
  type SessaoTeste = { cookie: string; csrf: string; usuario: z.infer<typeof respostaSessaoSchema>['usuario'] };
  const entrar = async (matricula: string, senha: string): Promise<SessaoTeste> => {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/auth/login',
      corpo: { matricula, senha },
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    const dados = respostaSessaoSchema.parse(JSON.parse(resposta.corpo));
    const cookie = resposta.headers['set-cookie']?.[0].split(';')[0];
    if (!cookie) throw new Error('Cookie de sessão ausente.');
    return { cookie, ...dados };
  };
  const chamada = (sessao: SessaoTeste, metodo: 'GET' | 'POST' | 'PATCH', rota: string, corpo?: unknown) =>
    requisitarApi(portaHttps, caPem, { metodo, rota, corpo, cookie: sessao.cookie, csrf: sessao.csrf });
  const criar = async (sessao: SessaoTeste, matricula: string, papel: string) => {
    const resposta = await chamada(sessao, 'POST', '/api/v1/admin/usuarios', {
      matricula,
      nome: `Usuário sintético ${matricula}`,
      papel,
      senha: senhaInicial,
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    expect(resposta.corpo).not.toContain(senhaInicial);
    return usuarioAdministrativoSchema.parse(JSON.parse(resposta.corpo));
  };
  const completarTroca = async (matricula: string): Promise<SessaoTeste> => {
    const primeira = await entrar(matricula, senhaInicial);
    expect(primeira.usuario.trocaSenhaObrigatoria).toBe(true);
    const troca = await chamada(primeira, 'POST', '/api/v1/auth/trocar-senha', {
      senhaAtual: senhaInicial,
      senhaNova: senhaAlterada,
    });
    expect(troca.status, troca.corpo).toBe(200);
    return entrar(matricula, senhaAlterada);
  };
  const hashCookie = (sessao: SessaoTeste) =>
    createHash('sha256')
      .update(Buffer.from(sessao.cookie.slice(sessao.cookie.indexOf('=') + 1), 'base64url'))
      .digest();
  return {
    ambiente,
    chamada,
    cliente,
    completarTroca,
    criar,
    entrar,
    hashCookie,
    senhaAlterada,
    senhaInicial,
    senhaRedefinida,
  };
}

type Contexto = SaidaDe<typeof prepararAdministracaoDeUsuarios>;
type SessaoTeste = Awaited<ReturnType<Contexto['entrar']>>;
type UsuarioCriado = Awaited<ReturnType<Contexto['criar']>>;

export async function conferirCriacaoEPerfisDeUsuarios(contexto: Contexto) {
  const { entrar } = contexto;

  const admin = await entrar(administradorTeste.matricula, senhaAdminNova);
  await conferirConsultasEAutoalteracaoRecusadas(contexto, admin);
  const analista = await criarUsuariosEConferirRecusas(contexto, admin);
  await conferirPaginacaoDeUsuarios(contexto, admin, analista);
  const sessaoAnalista = await conferirPerfisSemAdministracao(contexto);
  await conferirAuditoriaPeloAdmin(contexto, admin, analista);
  const aposAtualizar = await redefinirEAtualizarAnalista(contexto, { admin, analista, sessaoAnalista });
  await conferirExpiracaoDasSessoes(contexto, aposAtualizar);

  return { ...contexto, admin };
}

/** Limite e cursor inválidos são recusados; o admin não se desativa nem perde o próprio perfil. */
async function conferirConsultasEAutoalteracaoRecusadas({ chamada }: Contexto, admin: SessaoTeste) {
  expect((await chamada(admin, 'GET', '/api/v1/admin/usuarios?limite=51')).status).toBe(400);
  expect((await chamada(admin, 'GET', '/api/v1/admin/usuarios?cursor=invalido')).status).toBe(400);
  expect((await chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${admin.usuario.id}`, { ativo: false })).status).toBe(
    409,
  );
  expect(
    (await chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${admin.usuario.id}`, { papel: 'analista' })).status,
  ).toBe(409);
}

/** Cria analista e coordenador; perfil removido, matrícula repetida e senha comum são recusados. */
async function criarUsuariosEConferirRecusas(contexto: Contexto, admin: SessaoTeste): Promise<UsuarioCriado> {
  const { chamada, criar, senhaInicial } = contexto;
  const analista = await criar(admin, 'ANALISTA-SINTETICO', 'analista');
  await criar(admin, 'COORDENADOR-SINTETICO', 'coordenador');
  const perfilRemovido = await chamada(admin, 'POST', '/api/v1/admin/usuarios', {
    matricula: 'PERFIL-REMOVIDO-SINTETICO',
    nome: 'Perfil removido sintético',
    papel: 'secretario_adjunto',
    senha: senhaInicial,
  });
  expect(perfilRemovido.status, perfilRemovido.corpo).toBe(400);
  const duplicado = await chamada(admin, 'POST', '/api/v1/admin/usuarios', {
    matricula: ' analista-sintetico ',
    nome: 'Outro sintético',
    papel: 'analista',
    senha: senhaInicial,
  });
  expect(duplicado.status, duplicado.corpo).toBe(409);
  expect(
    (
      await chamada(admin, 'POST', '/api/v1/admin/usuarios', {
        matricula: 'SENHA-COMUM',
        nome: 'Usuário sintético',
        papel: 'analista',
        senha: senhaComum,
      })
    ).status,
  ).toBe(400);
  return analista;
}

/** A paginação percorre os usuários sem repetir nenhum. */
async function conferirPaginacaoDeUsuarios({ chamada }: Contexto, admin: SessaoTeste, analista: UsuarioCriado) {
  const ids = new Set<string>();
  let cursor: string | null = null;
  do {
    const consulta: string = `/api/v1/admin/usuarios?limite=2${cursor ? `&cursor=${cursor}` : ''}`;
    const resposta = await chamada(admin, 'GET', consulta);
    expect(resposta.status, resposta.corpo).toBe(200);
    const pagina = paginaUsuariosSchema.parse(JSON.parse(resposta.corpo));
    expect(pagina.itens.length).toBeLessThanOrEqual(2);
    for (const usuario of pagina.itens) {
      expect(ids.has(usuario.id)).toBe(false);
      ids.add(usuario.id);
    }
    cursor = pagina.proximoCursor;
  } while (cursor);
  // Admin inicial, analista e coordenador; o perfil removido (decisão 030) é recusado acima.
  expect(ids.size).toBe(3);
  expect(ids.has(analista.id)).toBe(true);
}

/** Analista e coordenador trocam a senha inicial e não acessam usuários nem auditoria; devolve a sessão do analista. */
async function conferirPerfisSemAdministracao(contexto: Contexto): Promise<SessaoTeste> {
  const { chamada, completarTroca, senhaInicial } = contexto;
  const sessaoAnalista = await completarTroca('ANALISTA-SINTETICO');
  const sessaoCoordenador = await completarTroca('COORDENADOR-SINTETICO');
  // O perfil secretário adjunto deixou de existir (decisão 030); só os perfis ativos são verificados.
  for (const sessao of [sessaoAnalista, sessaoCoordenador]) {
    expect((await chamada(sessao, 'GET', '/api/v1/admin/usuarios')).status).toBe(403);
    expect(
      (
        await chamada(sessao, 'POST', '/api/v1/admin/usuarios', {
          matricula: 'NEGADO-SINTETICO',
          nome: 'Usuário sintético',
          papel: 'admin',
          senha: senhaInicial,
        })
      ).status,
    ).toBe(403);
  }
  for (const sessao of [sessaoAnalista, sessaoCoordenador]) {
    expect((await chamada(sessao, 'GET', '/api/v1/admin/auditoria')).status).toBe(403);
  }
  return sessaoAnalista;
}

/** O admin pagina a auditoria sem repetir eventos e vê a criação do analista. */
async function conferirAuditoriaPeloAdmin({ chamada }: Contexto, admin: SessaoTeste, analista: UsuarioCriado) {
  for (const sessao of [admin]) {
    const resposta = await chamada(sessao, 'GET', '/api/v1/admin/auditoria?limite=2');
    expect(resposta.status, resposta.corpo).toBe(200);
    const pagina = paginaAuditoriaSchema.parse(JSON.parse(resposta.corpo));
    expect(pagina.itens).toHaveLength(2);
    expect(pagina.proximoCursor).not.toBeNull();
    const seguinte = await chamada(sessao, 'GET', `/api/v1/admin/auditoria?limite=2&cursor=${pagina.proximoCursor}`);
    const proximaPagina = paginaAuditoriaSchema.parse(JSON.parse(seguinte.corpo));
    expect(proximaPagina.itens.every((evento) => !pagina.itens.some((primeiro) => primeiro.id === evento.id))).toBe(
      true,
    );
  }
  const consultaAuditoria = await chamada(admin, 'GET', '/api/v1/admin/auditoria?limite=50');
  const registros = paginaAuditoriaSchema.parse(JSON.parse(consultaAuditoria.corpo));
  expect(registros.itens.some((evento) => evento.acao === 'usuario_criado' && evento.entidadeId === analista.id)).toBe(
    true,
  );
}

/** Redefinir a senha e mudar o perfil derrubam as sessões do analista; devolve a sessão aberta depois. */
async function redefinirEAtualizarAnalista(
  contexto: Contexto,
  { admin, analista, sessaoAnalista }: { admin: SessaoTeste; analista: UsuarioCriado; sessaoAnalista: SessaoTeste },
): Promise<SessaoTeste> {
  const { chamada, entrar, senhaRedefinida } = contexto;
  const reset = await chamada(admin, 'POST', `/api/v1/admin/usuarios/${analista.id}/redefinir-senha`, {
    senha: senhaRedefinida,
  });
  expect(reset.status, reset.corpo).toBe(200);
  expect((await chamada(sessaoAnalista, 'GET', '/api/v1/auth/me')).status).toBe(401);
  const aposReset = await entrar('ANALISTA-SINTETICO', senhaRedefinida);
  expect(aposReset.usuario.trocaSenhaObrigatoria).toBe(true);
  const atualizado = await chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${analista.id}`, {
    nome: 'Analista sintético atualizado',
    papel: 'coordenador',
    email: 'sintetico@example.invalid',
  });
  expect(atualizado.status, atualizado.corpo).toBe(200);
  expect(usuarioAdministrativoSchema.parse(JSON.parse(atualizado.corpo)).papel).toBe('coordenador');
  expect((await chamada(aposReset, 'GET', '/api/v1/auth/me')).status).toBe(401);
  const aposAtualizar = await entrar('ANALISTA-SINTETICO', senhaRedefinida);
  expect(aposAtualizar.usuario.papel).toBe('coordenador');
  return aposAtualizar;
}

/** Sessões ociosas há mais de 30 minutos ou além do prazo absoluto expiram. */
async function conferirExpiracaoDasSessoes(contexto: Contexto, aposAtualizar: SessaoTeste) {
  const { chamada, cliente, entrar, hashCookie, senhaRedefinida } = contexto;
  await cliente.query("UPDATE seguranca.sessao SET ultimo_uso = now() - interval '31 minutes' WHERE id_hash = $1", [
    hashCookie(aposAtualizar),
  ]);
  expect((await chamada(aposAtualizar, 'GET', '/api/v1/auth/me')).status).toBe(401);
  const outraSessao = await entrar('ANALISTA-SINTETICO', senhaRedefinida);
  await cliente.query(
    `
        UPDATE seguranca.sessao SET criada_em = now() - interval '9 hours', expira_em = now() - interval '1 minute'
        WHERE id_hash = $1
      `,
    [hashCookie(outraSessao)],
  );
  expect((await chamada(outraSessao, 'GET', '/api/v1/auth/me')).status).toBe(401);
}
