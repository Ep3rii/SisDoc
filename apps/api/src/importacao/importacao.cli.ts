// npm run importacao — importação única pelo terminal (spec 000-baseline, contracts/layout-carga.md).
import { tabelaCargaSchema, type RelatorioCarga, type TabelaCarga } from '@sisdoc/contratos';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Client } from 'pg';
import { z } from 'zod';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { lerArgumentos, texto, type ArgumentosCli } from './argumentos-cli';
import type { ResultadoCarga } from './carga/opcoes-carga';
import { processarCarga } from './carga-nucleo';
import { ErroImportacao, hashPacote } from './estado-importacao';
import { ErroPacote, lerPacote, type PacoteLido } from './pacote';
import { conectarAplicacao, lerArquivo } from './recursos-cli';
import { atualizarEstatisticasNucleo } from './estatisticas';
import { desfazerCarga } from './rollback-importacao';

/** Contagens por tabela e até 50 ocorrências (sem dado pessoal em claro). */
export function imprimirRelatorio(relatorio: RelatorioCarga, gravou: boolean): void {
  process.stdout.write(`Modo da carga: ${relatorio.modo} | ${gravou ? 'GRAVADA' : 'validação (nada foi gravado)'}\n`);
  for (const [tabela, c] of Object.entries(relatorio.contagens)) {
    process.stdout.write(
      `  ${tabela}: linhas ${c.linhas} | incluir ${c.incluir} | alterar ${c.alterar} | inalteradas ${c.inalteradas}` +
        ` | rejeitadas ${c.rejeitadas} | divergentes ${c.divergentes}\n`,
    );
  }
  const exibidas = relatorio.ocorrencias.slice(0, 50);
  for (const item of exibidas)
    process.stdout.write(
      `  [${item.tipo}] ${item.tabela}${item.posicao ? ` linha ${item.posicao}` : ''}: ${item.motivo}\n`,
    );
  const restantes = relatorio.ocorrencias.length - exibidas.length + relatorio.ocorrenciasOmitidas;
  if (restantes > 0) process.stdout.write(`  ... e mais ${restantes} ocorrência(s); use --relatorio <arquivo.json>.\n`);
}

const AJUDA = `Uso:
  npm run importacao -- --arquivo <pacote.zip|pacote.xlsx|tabela.csv> [--tabela <tabela>] [--aba <aba>]
                        [--completa] --usuario <matrícula admin> [--commit] [--relatorio <arquivo.json>]
  npm run importacao -- --desfazer <id da carga> --usuario <matrícula admin>
Pacote: XLSX com uma aba por tabela, ZIP com um arquivo por tabela, ou um arquivo com --tabela.
Tabelas: pessoa, matricula, vinculo, dependente, historico_funcional, historico_financeiro.
Sem --commit a carga apenas valida e nada é gravado.`;

async function usuarioAdmin(cliente: Client, matricula: string | undefined): Promise<string> {
  if (!matricula) throw new Error('Informe --usuario com a matrícula de um administrador ativo.');
  const resultado = await cliente.query<{ id: string }>(
    "SELECT id FROM seguranca.usuario WHERE upper(btrim(matricula)) = upper(btrim($1)) AND papel = 'admin' AND ativo",
    [matricula],
  );
  if (!resultado.rows[0]) throw new Error('Usuário administrador ativo não encontrado para a matrícula informada.');
  return resultado.rows[0].id;
}

type OpcoesArquivo = {
  arquivo: string;
  tabela: TabelaCarga | undefined;
  aba: string | undefined;
  modo: 'incremental' | 'completa';
  gravar: boolean;
};

async function executar(): Promise<void> {
  const argumentos = lerArgumentos(process.argv.slice(2));
  if (argumentos.ajuda || Object.keys(argumentos).length === 0) {
    process.stdout.write(`${AJUDA}\n`);
    return;
  }
  const { cliente, protetor } = await conectarAplicacao();
  try {
    const usuarioId = await usuarioAdmin(cliente, texto(argumentos, 'usuario'));
    const desfazer = texto(argumentos, 'desfazer');
    if (desfazer) {
      await desfazerPeloTerminal(cliente, protetor, usuarioId, desfazer);
      return;
    }
    await importarPeloTerminal(cliente, protetor, usuarioId, argumentos);
  } finally {
    await cliente.end();
  }
}

async function desfazerPeloTerminal(
  cliente: Client,
  protetor: ProtetorDados,
  usuarioId: string,
  desfazer: string,
): Promise<void> {
  const carga = z.uuid().safeParse(desfazer);
  if (!carga.success) throw new Error('Informe o identificador (UUID) da carga em --desfazer.');
  await cliente.query('BEGIN');
  try {
    const resultado = await desfazerCarga(cliente, protetor, carga.data);
    await cliente.query(
      `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id) VALUES ($1, 'carga_desfeita', 'carga', $2)`,
      [usuarioId, carga.data],
    );
    await cliente.query('COMMIT');
    await atualizarEstatisticasNucleo(cliente);
    process.stdout.write(
      `Carga ${resultado.cargaId} desfeita: ${resultado.removidos} removido(s), ${resultado.restaurados} restaurado(s).\n`,
    );
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  }
}

/** Só `--completa` e `--commit` sem valor ativam a opção; `--commit=sim` continua apenas validando. */
function opcoesDoArquivo(argumentos: ArgumentosCli): OpcoesArquivo {
  const arquivo = texto(argumentos, 'arquivo');
  if (!arquivo) throw new Error('Informe --arquivo.');
  const tabela = texto(argumentos, 'tabela') ? tabelaCargaSchema.parse(texto(argumentos, 'tabela')) : undefined;
  const aba = texto(argumentos, 'aba');
  const modo = argumentos.completa === true ? 'completa' : 'incremental';
  const gravar = argumentos.commit === true;
  return { arquivo, tabela, aba, modo, gravar };
}

async function importarPeloTerminal(
  cliente: Client,
  protetor: ProtetorDados,
  usuarioId: string,
  argumentos: ArgumentosCli,
): Promise<void> {
  const opcoes = opcoesDoArquivo(argumentos);
  const conteudo = await lerArquivo(opcoes.arquivo);
  const lido = lerPacote(conteudo, opcoes.tabela, opcoes.aba);
  const { relatorio, cargaId } = await cargaEmTransacao(cliente, protetor, usuarioId, opcoes, conteudo, lido);
  if (opcoes.gravar && cargaId) await atualizarEstatisticasNucleo(cliente);
  imprimirRelatorio(relatorio, cargaId !== null);
  if (cargaId) process.stdout.write(`Carga gravada: ${cargaId}\n`);
  // Lido só depois da carga: um --relatorio sem valor falha após o COMMIT, como sempre foi.
  const relatorioArquivo = texto(argumentos, 'relatorio');
  if (relatorioArquivo) await writeFile(path.resolve(relatorioArquivo), JSON.stringify(relatorio, null, 2), 'utf8');
  if (!opcoes.gravar) process.stdout.write('Validação concluída. Para gravar, repita o comando com --commit.\n');
}

/** Sem --commit a transação é revertida mesmo no sucesso: a validação nunca grava. */
async function cargaEmTransacao(
  cliente: Client,
  protetor: ProtetorDados,
  usuarioId: string,
  opcoes: OpcoesArquivo,
  conteudo: Buffer,
  lido: PacoteLido,
): Promise<ResultadoCarga> {
  await cliente.query('BEGIN');
  try {
    const resultado = await processarCarga(cliente, protetor, lido.pacote, {
      canal: 'arquivo',
      modo: opcoes.modo,
      usuarioId,
      gravar: opcoes.gravar,
      hashPacote: hashPacote(conteudo, opcoes.modo, opcoes.tabela, opcoes.aba),
      tabelas: lido.tabelas,
      ocorrenciasLeitura: lido.ocorrencias,
    });
    await cliente.query(opcoes.gravar ? 'COMMIT' : 'ROLLBACK');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  }
}

if (require.main === module) {
  executar().catch((erro: unknown) => {
    const conhecido =
      erro instanceof ErroImportacao || erro instanceof ErroPacote || (erro instanceof Error && !('code' in erro));
    process.stderr.write(
      `${conhecido && erro instanceof Error ? erro.message : 'Falha inesperada na importação; nada foi gravado.'}\n`,
    );
    process.exitCode = 1;
  });
}
