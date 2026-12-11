import { respostaSessaoSchema } from '@sisdoc/contratos';
import { verify } from 'argon2';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { administradorTeste, caPem, senhaAdmin, senhaAdminNova } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import { executarInterativo, iniciarServico, portaLivre } from '../processos';
import type { conferirCriacaoEPerfisDeUsuarios } from './usuarios-administracao';

type Contexto = SaidaDe<typeof conferirCriacaoEPerfisDeUsuarios>;

export async function conferirBloqueiosEUltimoAdmin(contexto: Contexto) {
  await conferirBloqueioPorMatricula(contexto);
  await conferirBloqueioPorIp(contexto);
  await criarUsuarioPelaLinhaDeComando(contexto);
  await conferirServicoSemListaDeSenhas(contexto);
  await conferirFalhasDeCredencialEDeBanco(contexto);
  await conferirUltimoAdminAtivo(contexto);
  await conferirAuditoriaSemSegredos(contexto);
}

/** Cinco falhas bloqueiam a matrícula, mesmo com a senha certa; vencido o bloqueio, o login volta. */
async function conferirBloqueioPorMatricula(contexto: Contexto) {
  const { admin, cliente, criar, entrar, senhaInicial } = contexto;
  const { portaHttps } = contexto.ambiente;
  const bloqueado = await criar(admin, 'BLOQUEIO-SINTETICO', 'analista');
  const falhas = await Promise.all(
    Array.from({ length: 5 }, () =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: 'BLOQUEIO-SINTETICO', senha: 'SenhaErradaFicticia!12345' },
      }),
    ),
  );
  expect(falhas.every((resposta) => resposta.status === 401)).toBe(true);
  const estadoBloqueio = await cliente.query<{ tentativas_falhas: number; bloqueado: boolean }>(
    `
        SELECT tentativas_falhas, bloqueado_ate > now() AS bloqueado FROM seguranca.usuario WHERE id = $1
      `,
    [bloqueado.id],
  );
  expect(estadoBloqueio.rows[0]).toEqual({ tentativas_falhas: 5, bloqueado: true });
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: 'BLOQUEIO-SINTETICO', senha: senhaInicial },
      })
    ).status,
  ).toBe(401);
  await cliente.query("UPDATE seguranca.usuario SET bloqueado_ate = now() - interval '1 second' WHERE id = $1", [
    bloqueado.id,
  ]);
  await cliente.query(`
        UPDATE seguranca.limite_login SET bloqueado_ate = now() - interval '1 second'
        WHERE escopo = 'matricula' AND bloqueado_ate IS NOT NULL
      `);
  expect((await entrar('BLOQUEIO-SINTETICO', senhaInicial)).usuario.id).toBe(bloqueado.id);
}

/** Vinte falhas do mesmo IP bloqueiam qualquer login dele, até o limite ser zerado. */
async function conferirBloqueioPorIp(contexto: Contexto) {
  const { cliente, senhaInicial } = contexto;
  const { portaHttps } = contexto.ambiente;
  await cliente.query(
    "UPDATE seguranca.limite_login SET falhas = 0, bloqueado_ate = NULL, janela_inicio = now() WHERE escopo = 'ip'",
  );
  const falhasIp = await Promise.all(
    Array.from({ length: 20 }, (_, indice) =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: `IP-INVALIDO-SINTETICO-${indice}`, senha: senhaInicial },
      }),
    ),
  );
  expect(falhasIp.every((resposta) => resposta.status === 401)).toBe(true);
  const estadoIp = await cliente.query<{ falhas: number; bloqueado: boolean }>(
    "SELECT falhas, bloqueado_ate > now() AS bloqueado FROM seguranca.limite_login WHERE escopo = 'ip'",
  );
  expect(estadoIp.rows).toEqual([{ falhas: 20, bloqueado: true }]);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
      })
    ).status,
  ).toBe(401);
  await cliente.query(
    "UPDATE seguranca.limite_login SET falhas = 0, bloqueado_ate = NULL, janela_inicio = now() WHERE escopo = 'ip'",
  );
}

/** O npm run usuario cria um analista com troca obrigatória, sem mostrar as senhas. */
async function criarUsuarioPelaLinhaDeComando(contexto: Contexto) {
  const { cliente, senhaInicial } = contexto;
  const { arquivoConfig } = contexto.ambiente;
  const saidaCli = await executarInterativo(
    'npm run usuario -- criar',
    [
      { texto: 'Matrícula do administrador: ', resposta: administradorTeste.matricula },
      { texto: 'Senha do administrador: ', resposta: senhaAdminNova },
      { texto: 'Matrícula do novo usuário: ', resposta: 'USUARIO-CLI-SINTETICO' },
      { texto: 'Nome do novo usuário: ', resposta: 'Usuário de linha de comando sintético' },
      { texto: 'E-mail do novo usuário (opcional): ', resposta: '' },
      { texto: 'Perfil (analista, coordenador ou admin): ', resposta: 'analista' },
      { texto: 'Senha inicial do novo usuário: ', resposta: senhaInicial },
      { texto: 'Confirme a senha inicial: ', resposta: senhaInicial },
      { texto: 'Digite CRIAR para confirmar: ', resposta: 'CRIAR' },
    ],
    { SISDOC_CONFIG: arquivoConfig },
    [senhaAdminNova, senhaInicial],
  );
  expect(saidaCli).toContain('Usuário criado.');
  expect(saidaCli).not.toContain(senhaAdminNova);
  expect(saidaCli).not.toContain(senhaInicial);
  const usuarioCli = await cliente.query<{ senha_hash: string; papel: string; troca_senha_obrigatoria: boolean }>(
    "SELECT senha_hash, papel, troca_senha_obrigatoria FROM seguranca.usuario WHERE matricula = 'USUARIO-CLI-SINTETICO'",
  );
  expect(usuarioCli.rows).toHaveLength(1);
  expect(usuarioCli.rows[0].papel).toBe('analista');
  expect(usuarioCli.rows[0].troca_senha_obrigatoria).toBe(true);
  expect(await verify(usuarioCli.rows[0].senha_hash, senhaInicial)).toBe(true);
}

/** Sem lista de senhas comuns, o login funciona, mas criar usuário dá 503. */
async function conferirServicoSemListaDeSenhas(contexto: Contexto) {
  const { senhaInicial } = contexto;
  const { arquivoConfig, temporario } = contexto.ambiente;
  const semLista = await carregarConfiguracao(arquivoConfig);
  delete semLista.seguranca;
  semLista.porta = await portaLivre();
  const arquivoSemLista = path.join(temporario, 'configuracao-sem-lista.json');
  await writeFile(arquivoSemLista, JSON.stringify(semLista), 'utf8');
  const encerrarSemLista = await iniciarServico(semLista.porta, caPem, arquivoSemLista);
  try {
    const loginSemLista = await requisitarApi(semLista.porta, caPem, {
      metodo: 'POST',
      rota: '/api/v1/auth/login',
      corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
    });
    expect(loginSemLista.status).toBe(200);
    const dadosSemLista = respostaSessaoSchema.parse(JSON.parse(loginSemLista.corpo));
    const cookieSemLista = loginSemLista.headers['set-cookie']?.[0].split(';')[0];
    if (!cookieSemLista) throw new Error('Cookie da configuração sem lista ausente.');
    const falhaLista = await requisitarApi(semLista.porta, caPem, {
      metodo: 'POST',
      rota: '/api/v1/admin/usuarios',
      cookie: cookieSemLista,
      csrf: dadosSemLista.csrf,
      corpo: {
        matricula: 'SEM-LISTA-SINTETICO',
        nome: 'Usuário sintético',
        papel: 'analista',
        senha: senhaInicial,
      },
    });
    expect(falhaLista.status).toBe(503);
    expect(falhaLista.corpo).toContain('Configure a lista local de senhas comuns');
    expect(
      (
        await requisitarApi(semLista.porta, caPem, {
          metodo: 'GET',
          rota: '/api/v1/auth/me',
          cookie: cookieSemLista,
        })
      ).status,
    ).toBe(200);
  } finally {
    await encerrarSemLista();
  }
}

/** Hash de senha inválido dá 503 e falha de banco dá 500, sem vazar a senha. */
async function conferirFalhasDeCredencialEDeBanco(contexto: Contexto) {
  const { admin, cliente, criar, senhaInicial } = contexto;
  const { portaHttps } = contexto.ambiente;
  const credencialInvalida = await criar(admin, 'HASH-INVALIDO-SINTETICO', 'analista');
  await cliente.query("UPDATE seguranca.usuario SET senha_hash = 'hash-ficticio-invalido' WHERE id = $1", [
    credencialInvalida.id,
  ]);
  const erroHash = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    corpo: { matricula: 'HASH-INVALIDO-SINTETICO', senha: senhaInicial },
  });
  expect(erroHash.status).toBe(503);
  expect(erroHash.corpo).toContain('Não foi possível verificar a credencial');
  await cliente.query('REVOKE SELECT ON seguranca.usuario FROM sisdoc_aplicativo');
  try {
    const falhaBanco = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/auth/login',
      corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
    });
    expect(falhaBanco.status).toBe(500);
    expect(falhaBanco.corpo).not.toContain(senhaAdminNova);
  } finally {
    await cliente.query('GRANT SELECT ON seguranca.usuario TO sisdoc_aplicativo');
  }
}

/** Dois admins se desativando ao mesmo tempo: só um consegue, e sobra um admin ativo. */
async function conferirUltimoAdminAtivo(contexto: Contexto) {
  const { admin, chamada, cliente, completarTroca, criar } = contexto;
  const adminNovo = await criar(admin, 'ADMIN-SECUNDARIO-SINTETICO', 'admin');
  const sessaoAdminNovo = await completarTroca('ADMIN-SECUNDARIO-SINTETICO');
  const respostas = await Promise.all([
    chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${admin.usuario.id}`, { ativo: false }),
    chamada(sessaoAdminNovo, 'PATCH', `/api/v1/admin/usuarios/${adminNovo.id}`, { ativo: false }),
  ]);
  expect(respostas.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
  const administradores = await cliente.query<{ total: string }>(
    "SELECT count(*) AS total FROM seguranca.usuario WHERE papel = 'admin' AND ativo",
  );
  expect(administradores.rows[0].total).toBe('1');
}

/** A auditoria tem as ações de sessão e administração, sem senhas, cookie nem CSRF. */
async function conferirAuditoriaSemSegredos(contexto: Contexto) {
  const { admin, cliente, senhaAlterada, senhaInicial, senhaRedefinida } = contexto;
  const eventos = await cliente.query<{ acao: string; registro: unknown }>(
    'SELECT acao, row_to_json(a) AS registro FROM seguranca.auditoria a ORDER BY id',
  );
  const acoes = eventos.rows.map((evento) => evento.acao);
  for (const acao of [
    'login',
    'logout',
    'troca_senha',
    'usuario_criado',
    'usuario_atualizado',
    'senha_redefinida',
    'acesso_negado',
    'auditoria_consultada',
  ]) {
    expect(acoes).toContain(acao);
  }
  const auditoria = JSON.stringify(eventos.rows);
  for (const segredo of [
    senhaAdmin,
    senhaAdminNova,
    senhaInicial,
    senhaAlterada,
    senhaRedefinida,
    admin.cookie,
    admin.csrf,
  ]) {
    expect(auditoria).not.toContain(segredo);
  }
}
