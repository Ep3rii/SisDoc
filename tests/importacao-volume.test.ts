// Importação única pelo canal arquivo (spec 000-baseline, US4): volume de 40 mil linhas e 64 usuários simultâneos.
import { randomUUID } from 'node:crypto';
import { respostaSessaoSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { gerarPacoteSintetico, type PacoteSintetico } from './apoio/modelo-sintetico';
import { zipDoPacote } from './apoio/pacote-arquivos';
import { EM_CI } from './apoio/tempo.js';
import { prepararAmbienteImportacao, senhaUsuarios, type Sessao } from './apoio/ambiente-importacao';

describe('Importação única pelo canal arquivo', () => {
  const amb = prepararAmbienteImportacao();
  const { banco, requisitar, gravar, contar } = amb;

  /** Cria 64 usuários de carga do papel e entra com cada um, um por vez; devolve as sessões na ordem. */
  async function entrarComoUsuariosDeCarga(papel: string, senhaHash: string): Promise<Sessao[]> {
    const sessoes: Sessao[] = [];
    for (let indice = 0; indice < 64; indice += 1) {
      const matricula = `CARGA-${papel}-${indice}`;
      await banco().query(
        `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
        VALUES ($1, $2, 'Usuário de carga fictício', $3, $4, false)`,
        [randomUUID(), matricula, senhaHash, papel],
      );
      const login = await requisitar({
        metodo: 'POST',
        rota: 'auth/login',
        tipoConteudo: 'application/json',
        corpo: Buffer.from(JSON.stringify({ matricula, senha: senhaUsuarios })),
      });
      expect(login.status, login.corpo).toBe(200);
      if (!login.cookie) throw new Error('Sessão de carga ausente.');
      sessoes.push({ cookie: login.cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
    }
    return sessoes;
  }

  it('valida e grava 40 mil linhas por tabela sem alterar nenhum valor', async () => {
    const pacote: PacoteSintetico = gerarPacoteSintetico({
      pessoas: 40_000,
      inicio: 1_000_000,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 1,
    });
    pacote.dependente = [];
    const relatorio = await gravar(zipDoPacote(pacote));
    expect(relatorio.contagens.pessoa).toMatchObject({ linhas: 40_000, incluir: 40_000, rejeitadas: 0 });
    expect(relatorio.contagens.historico_financeiro).toMatchObject({ linhas: 40_000, incluir: 40_000 });
    const amostra = pacote.pessoa[39_999];
    const linha = (
      await banco().query('SELECT nome FROM nucleo.pessoa WHERE cpf_hash = $1', [amb.protetor.hashCpf(amostra.cpf)])
    ).rows[0];
    expect(linha.nome).toBe(amostra.nome);
    expect(cpfSintetico(1)).toHaveLength(11);
  }, 600_000);

  it('atende 64 usuários simultâneos por perfil e mistos sobre 20 mil vínculos via HTTPS', async () => {
    const volume = gerarPacoteSintetico({ pessoas: 17_000, inicio: 3_000_000, historicosPorVinculo: 1 });
    volume.dependente = [];
    await gravar(zipDoPacote(volume));
    expect(await contar('vinculo')).toBeGreaterThanOrEqual(20_000);
    // A carga atualiza as estatísticas do núcleo ao confirmar (ANALYZE explícito, não o autovacuum):
    // sem elas a busca por nome usa um plano que junta todas as pessoas e estoura a fila do pool.
    const semAnalise = await banco().query<{ relname: string }>(`SELECT relname FROM pg_stat_user_tables
      WHERE schemaname = 'nucleo' AND relname IN ('pessoa', 'matricula', 'vinculo', 'historico_funcional', 'historico_financeiro')
        AND last_analyze IS NULL`);
    expect(semAnalise.rows.map((linha) => linha.relname)).toEqual([]);
    const senhaHash = await gerarHashSenha(senhaUsuarios);
    const grupos = new Map<string, Sessao[]>();
    for (const papel of ['analista', 'coordenador', 'admin'])
      grupos.set(papel, await entrarComoUsuariosDeCarga(papel, senhaHash));
    // 64 sessões mistas: 22 de analistas e 21 de cada outro perfil.
    grupos.set(
      'mistos',
      [...grupos.values()].flatMap((sessoes, indice) => sessoes.slice(0, indice === 0 ? 22 : 21)),
    );
    const vinculo = (
      await banco().query<{ pessoa_id: string; id: string }>(
        'SELECT pessoa_id::text, id::text FROM nucleo.vinculo WHERE matricula = $1 AND numero_vinculo = 1',
        [volume.vinculo[0].matricula],
      )
    ).rows[0];
    for (const [perfil, sessoes] of grupos) {
      expect(new Set(sessoes.map((s) => s.cookie)).size).toBe(64);
      const tempos: number[] = [];
      for (const rota of [
        'auth/me',
        'servidores?q=PESSOA&tipo=nome&limite=50',
        `servidores/${vinculo.pessoa_id}/referencias?vinculoId=${vinculo.id}`,
      ]) {
        await Promise.all(
          sessoes.map(async (sessao) => {
            const inicio = performance.now();
            const resposta = await requisitar({ metodo: 'GET', rota, sessao });
            tempos.push(performance.now() - inicio);
            expect(resposta.status, `${perfil}: ${rota}: ${resposta.corpo}`).toBe(200);
          }),
        );
      }
      tempos.sort((a, b) => a - b);
      const p95 = tempos[Math.ceil(tempos.length * 0.95) - 1];
      const maximo = tempos[tempos.length - 1];
      process.stdout.write(
        `Carga HTTPS: perfil=${perfil}, usuários=64, requisições=${tempos.length}, erros=0, p95=${p95.toFixed(1)} ms, máximo=${maximo.toFixed(1)} ms.\n`,
      );
      // Latência sob 64 requisições simultâneas só é medida localmente (hardware do servidor);
      // no CI vale apenas a ausência de erros e de espera residual no pool.
      if (!EM_CI) {
        expect(p95).toBeLessThan(5000);
        expect(maximo).toBeLessThan(10000);
      }
      expect(amb.poolAplicativo?.waitingCount).toBe(0);
    }
  }, 600_000);
});
