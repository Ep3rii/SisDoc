// Ensaio da troca do banco da Produção (spec 000-baseline, US2, T060): banco com o esquema antigo
// e 3 usuários sintéticos, roteiro completo do `recriar-banco` e reversão forçada.
// Exige pg_dump/pg_restore/initdb/pg_ctl do PostgreSQL 16 (SISDOC_PG_BIN ou local padrão); sem eles a suíte é pulada.
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contarLinhas, ErroRecriacao, recriarBanco } from '../apps/api/dist/setup/recriar-banco.js';
import {
  ferramentasPg16,
  login,
  prepararEnsaioTroca,
  binariosPg,
  senhaAplicativo,
  senhaMigrador,
  USUARIOS,
  volumeMb,
  windows,
} from './apoio/ensaio-troca';

const disponivel = ferramentasPg16();
if (!disponivel)
  process.stderr.write(
    `Ensaio da troca pulado: PostgreSQL 16 (pg_dump, pg_restore, initdb, pg_ctl) não encontrado em ${binariosPg}.\n`,
  );

describe.skipIf(!disponivel)('troca do banco da Produção (ensaio)', () => {
  const ensaio = prepararEnsaioTroca();
  const { comoMigrador, prepararInstalacaoAntiga, servicos, opcoes, limparRaizes } = ensaio;

  it('roteiro completo: backup verificado, banco novo vazio e os 3 usuários entram com as senhas de antes', async () => {
    await prepararInstalacaoAntiga();
    await servicos.iniciar();
    const inicio = Date.now();
    const execucao = opcoes();
    const resultado = await recriarBanco(execucao);
    const duracaoMs = Date.now() - inicio;
    expect(resultado.situacao, resultado.falha).toBe('concluida');
    expect(duracaoMs).toBeLessThan(30 * 60 * 1000);
    process.stdout.write(
      `Ensaio da troca (volume sintético ${volumeMb} MB): roteiro ${(duracaoMs / 1000).toFixed(1)} s, ` +
        `indisponibilidade ${((resultado.indisponibilidadeMs ?? 0) / 1000).toFixed(1)} s, dump SHA-256 ${resultado.hashDump}.\n`,
    );
    for (const linha of execucao.mensagens) process.stdout.write(`  ${linha}\n`);
    expect(resultado.usuarios).toBe(3);
    // Confirmações digitadas nos passos destrutivos e no login de teste.
    expect(execucao.perguntas.map((texto) => texto.split(':')[0])).toEqual([
      'Passo 4',
      'Passo 5',
      'Passo 6',
      expect.stringContaining('Entre no SisDoc'),
    ]);

    // Backup: dump verificado por restauração completa, guardado na instalação arquivada (e cifrado no Windows).
    const arquivadas = (await readdir(path.dirname(ensaio.raiz))).filter((nome) =>
      nome.startsWith(`${path.basename(ensaio.raiz)}-anterior-`),
    );
    expect(arquivadas).toHaveLength(1);
    const pastaOperacao = path.join(
      path.dirname(ensaio.raiz),
      arquivadas[0],
      'backup',
      path.basename(resultado.pastaOperacao),
    );
    const arquivos = await readdir(pastaOperacao);
    expect(arquivos).toContain('sisdoc.dump');
    if (windows) expect(arquivos).toContain('sisdoc.dump.dpapi');
    expect(arquivos.some((nome) => nome.startsWith('verificacao-restauracao'))).toBe(false);
    const log = await readFile(path.join(pastaOperacao, 'recriar-banco.log'), 'utf8');
    expect(log).toMatch(/Passo 1 concluído: .*SHA-256 [0-9a-f]{64}.*conferidas por restauração temporária/);
    expect(log).toContain('Passo 9 concluído');
    for (const usuario of USUARIOS) {
      expect(log).not.toContain(usuario.matricula);
      expect(log).not.toContain(usuario.nome);
    }
    expect(log).not.toContain(senhaMigrador);
    expect(log).not.toContain(senhaAplicativo);
    expect(
      existsSync(
        path.join(
          ensaio.raiz,
          'logs',
          `recriar-banco-${path.basename(resultado.pastaOperacao).replace('recriar-banco-', '')}.log`,
        ),
      ),
    ).toBe(true);

    // Banco novo: esquema novo, sem servidores, com os 3 usuários e as senhas de antes.
    await comoMigrador(async (cliente) => {
      expect((await cliente.query('SELECT count(*)::int AS n FROM nucleo.pessoa')).rows[0].n).toBe(0);
      expect((await cliente.query('SELECT count(*)::int AS n FROM seguranca.usuario')).rows[0].n).toBe(3);
      expect((await cliente.query("SELECT to_regclass('importacao.carga') IS NOT NULL AS existe")).rows[0].existe).toBe(
        true,
      );
      expect((await cliente.query("SELECT to_regnamespace('legado') IS NULL AS ausente")).rows[0].ausente).toBe(true);
      // Spec 003, fatia 1 (T011): o esquema novo traz o núcleo ampliado, a importação ampliada e o preparo vazio.
      const novas = await cliente.query<{ ausentes: string[] }>(`
        SELECT array_agg(nome) FILTER (WHERE to_regclass(nome) IS NULL) AS ausentes FROM unnest(ARRAY[
          'nucleo.evento', 'nucleo.lancamento_financeiro', 'nucleo.avaliacao', 'importacao.versao_artefato',
          'importacao.carga_arquivo', 'preparo.pessoa', 'preparo.lancamento_financeiro']) AS nome`);
      expect(novas.rows[0].ausentes).toBeNull();
      const preparo = await contarLinhas(cliente);
      const doPreparo = [...preparo.entries()].filter(([nome]) => nome.startsWith('preparo.'));
      expect(doPreparo).toHaveLength(18);
      expect(doPreparo.filter(([, linhas]) => linhas > 0)).toEqual([]);
      // Fatia 3 da 002 (T057): o recriar-banco entrega o esquema novo (B1/B2, contracts/bloqueio-banco.md).
      const gatilho = await cliente.query<{ eventos: string[] }>(`
        SELECT array_agg(event_manipulation::text ORDER BY event_manipulation) AS eventos FROM information_schema.triggers
        WHERE event_object_schema = 'documentos' AND event_object_table = 'documento_cargo_comissionado'
          AND trigger_name = 'cargo_encaminhado'`);
      expect(gatilho.rows[0].eventos).toEqual(['DELETE', 'INSERT', 'UPDATE']);
      const emissao = (
        await cliente.query<{ corpo: string }>(
          "SELECT pg_get_functiondef('documentos.validar_emissao_aprovacao()'::regprocedure) AS corpo",
        )
      ).rows[0].corpo;
      expect(emissao).toContain("u.papel = 'analista' AND u.id = dados.autor");
      expect(emissao).not.toContain("'admin'");
      const encaminhamento = (
        await cliente.query<{ corpo: string }>(
          "SELECT pg_get_functiondef('documentos.validar_encaminhamento_dof()'::regprocedure) AS corpo",
        )
      ).rows[0].corpo;
      expect(encaminhamento).toContain('tipo_documento IS NULL');
      expect(encaminhamento).not.toContain("'admin'");
    });
    for (const usuario of USUARIOS) {
      expect(await login(ensaio.portaApi, usuario.matricula, usuario.senha), usuario.papel).toBe(200);
    }
    expect(await login(ensaio.portaApi, USUARIOS[0].matricula, 'SenhaErradaFicticia!99')).toBe(401);
  }, 600000);

  it('para na verificação, sem mudar nada, com carga ativa ou linha no preparo, e segue sem elas (spec 003)', async () => {
    await limparRaizes();
    await prepararInstalacaoAntiga();
    await servicos.iniciar();
    // Banco que já tem o preparo e as cargas novas, como estará na Produção depois da fatia 1 da spec 003.
    await comoMigrador(async (cliente) => {
      await cliente.query('CREATE SCHEMA preparo; CREATE UNLOGGED TABLE preparo.pessoa (linha integer)');
      await cliente.query('CREATE SCHEMA importacao; CREATE TABLE importacao.carga (situacao text)');
      await cliente.query('INSERT INTO preparo.pessoa VALUES (2)');
    });
    const antes = await comoMigrador((cliente) => contarLinhas(cliente));
    await expect(recriarBanco(opcoes())).rejects.toThrow(/preparo/);
    await comoMigrador(async (cliente) => {
      await cliente.query('DELETE FROM preparo.pessoa');
      await cliente.query("INSERT INTO importacao.carga VALUES ('gravando')");
    });
    await expect(recriarBanco(opcoes())).rejects.toThrow(/carga .*gravando/);
    // Nada mudou: mesmas tabelas e contagens (com a carga ativa no lugar da linha do preparo) e nenhum backup.
    const depois = await comoMigrador((cliente) => contarLinhas(cliente));
    expect([...depois.keys()]).toEqual([...antes.keys()]);
    expect(depois.get('preparo.pessoa')).toBe(0);
    expect(await readdir(path.join(ensaio.raiz, 'backup'))).toEqual([]);
    expect(ensaio.aplicacao).not.toBeNull();
    await comoMigrador((cliente) => cliente.query("UPDATE importacao.carga SET situacao = 'gravada'"));
    const resultado = await recriarBanco(opcoes());
    expect(resultado.situacao, resultado.falha).toBe('concluida');
  }, 600000);

  for (const passoFalho of [5, 7]) {
    it(`reverte banco, instalação e Caddyfile quando o roteiro falha depois do passo ${passoFalho}`, async () => {
      await limparRaizes();
      await prepararInstalacaoAntiga();
      const configAntes = await readFile(path.join(ensaio.raiz, 'config', 'aplicacao.json'), 'utf8');
      const contagensAntes = await comoMigrador((cliente) => contarLinhas(cliente));
      await servicos.iniciar();
      const execucao = opcoes({
        aoConcluirPasso: async (passo) => {
          // Simula um Caddyfile alterado depois do backup, para exercitar a restauração dele.
          if (passo === 3 && passoFalho === 7) await writeFile(ensaio.caddyfile, 'alterado\n');
          if (passo === passoFalho) throw new ErroRecriacao('Falha forçada pelo ensaio.');
        },
      });
      const inicio = Date.now();
      const resultado = await recriarBanco(execucao);
      process.stdout.write(
        `Ensaio da reversão após o passo ${passoFalho} (volume sintético ${volumeMb} MB): ` +
          `roteiro + reversão ${((Date.now() - inicio) / 1000).toFixed(1)} s, ` +
          `indisponibilidade ${((resultado.indisponibilidadeMs ?? 0) / 1000).toFixed(1)} s.\n`,
      );
      expect(resultado.situacao, resultado.falha).toBe('revertida');
      expect(resultado.falha).toBe('Falha forçada pelo ensaio.');
      expect(execucao.perguntas.at(-1)).toContain('REVERTER');

      // Banco de volta: mesmas tabelas e mesmas contagens do esquema antigo.
      const contagensDepois = await comoMigrador((cliente) => contarLinhas(cliente));
      expect([...contagensDepois.entries()]).toEqual([...contagensAntes.entries()]);
      expect([...contagensDepois.keys()].some((nome) => nome.startsWith('legado.'))).toBe(true);
      // Instalação anterior no lugar; a nova (se chegou a existir) fica separada como "-falha-".
      expect(await readFile(path.join(ensaio.raiz, 'config', 'aplicacao.json'), 'utf8')).toBe(configAntes);
      const irmas = (await readdir(path.dirname(ensaio.raiz))).filter((nome) =>
        nome.startsWith(path.basename(ensaio.raiz)),
      );
      expect(irmas.some((nome) => nome.includes('-anterior-'))).toBe(false);
      expect(irmas.some((nome) => nome.includes('-falha-'))).toBe(passoFalho === 7);
      expect(await readFile(ensaio.caddyfile, 'utf8')).toContain('reverse_proxy');
      const log = await readFile(
        path.join(ensaio.raiz, 'backup', path.basename(resultado.pastaOperacao), 'recriar-banco.log'),
        'utf8',
      );
      expect(log).toContain('Reversão concluída');
      expect(log).toContain('7b55c93c');
      // Serviços continuam parados até o código voltar ao commit anterior.
      expect(ensaio.aplicacao).toBeNull();
    }, 600000);
  }
});
