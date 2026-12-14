// npm run importacao-base — conferência da base de 18 tabelas pelo terminal (spec 003, contracts/
// cli-importacao-base.md): mesmo caminho da rota e mesma tarefa do processo filho, com a configuração da
// instalação. Usada no aceite e nas medições.
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import type { Configuracao, ConfiguracaoImportacao } from '@sisdoc/contratos';
import { Pool } from 'pg';
import { opcoesConexaoAplicativo } from '../../banco';
import { carregarConfiguracao, caminhoReal, estaDentro, raizRepositorio } from '../../configuracao';
import { dataEmSaoPaulo } from '../../data';
import { lerArgumentos, texto, type ArgumentosCli } from '../argumentos-cli';
import { detalharImportacao } from './consulta-importacoes';
import { pedirCancelamento } from './execucao/cancelamento-carga';
import { executarTarefa } from './execucao/processo-importacao';
import { AJUDA_IMPORTACAO_BASE, imprimirSituacao } from './importacao-base-terminal';
import { motivoRecusa } from './leitura/recusa-pacote';
import { abrirCarga } from './recebimento/abertura-carga';
import { receberPacote } from './recebimento/corpo-fluxo';

const SAIDA = { concluida: 0, erro: 1, recusada: 2, conflito: 3, interrompida: 4 } as const;

class ErroCli extends Error {}

function escrever(texto: string): void {
  process.stdout.write(`${texto}\n`);
}

function exigirImportacao(configuracao: Configuracao): ConfiguracaoImportacao {
  const importacao = configuracao.importacao;
  if (!importacao) throw new ErroCli('A importação da base não está configurada (bloco importacao).');
  if (!importacao.base18Liberada && importacao.ambiente !== 'teste')
    throw new ErroCli(
      'A importação da base não foi liberada; sem a liberação, só roda com importacao.ambiente "teste".',
    );
  return importacao;
}

async function usuarioAdmin(pool: Pool, matricula: string | undefined): Promise<string> {
  if (!matricula) throw new ErroCli('Informe --usuario com a matrícula de um administrador ativo.');
  const resultado = await pool.query<{ id: string }>(
    "SELECT id FROM seguranca.usuario WHERE upper(btrim(matricula)) = upper(btrim($1)) AND papel = 'admin' AND ativo",
    [matricula],
  );
  if (!resultado.rows[0]) throw new ErroCli('Usuário administrador ativo não encontrado para a matrícula informada.');
  return resultado.rows[0].id;
}

async function pacoteForaDoRepositorio(arquivo: string | undefined): Promise<string> {
  if (!arquivo) throw new ErroCli('Informe --pacote com o caminho do ZIP.');
  let real: string;
  try {
    real = await caminhoReal(path.resolve(arquivo));
  } catch {
    throw new ErroCli('Não foi possível localizar o pacote informado.');
  }
  if (estaDentro(real, await raizRepositorio())) throw new ErroCli('O pacote deve ficar fora do repositório.');
  return real;
}

async function conferir(pool: Pool, configuracao: Configuracao, argumentos: ArgumentosCli): Promise<number> {
  const importacao = exigirImportacao(configuracao);
  const pacote = await pacoteForaDoRepositorio(texto(argumentos, 'pacote'));
  const usuarioId = await usuarioAdmin(pool, texto(argumentos, 'usuario'));
  const id = randomUUID();
  const recebido = await receberPacote(createReadStream(pacote), importacao.diretorioPacotes, id);
  const envio = {
    id,
    usuarioId,
    recebido,
    dataCorte: texto(argumentos, 'data-corte'),
    hoje: dataEmSaoPaulo(new Date()),
  };
  const abertura = await abrirCarga(pool, envio);
  if (abertura.tipo === 'ocupada') {
    escrever(`Outra importação está em andamento: ${abertura.ativa.id} (${abertura.ativa.situacao}).`);
    return SAIDA.conflito;
  }
  if (abertura.tipo === 'recusada') {
    escrever(`Pacote recusado: ${motivoRecusa(abertura.recusa)}`);
    return SAIDA.recusada;
  }
  escrever(`Carga ${id}: conferindo.`);
  const desfecho = await executarTarefa({ configuracao, cargaId: id, tarefa: 'conferir' });
  const detalhe = await detalharImportacao(pool, id);
  if (detalhe) imprimirSituacao(detalhe, escrever);
  if (desfecho === 'conferida') return SAIDA.concluida;
  return desfecho === 'recusada' ? SAIDA.recusada : SAIDA.interrompida;
}

async function situacao(pool: Pool, id: string): Promise<number> {
  const detalhe = await detalharImportacao(pool, id);
  if (!detalhe) throw new ErroCli('Importação não encontrada.');
  imprimirSituacao(detalhe, escrever);
  return SAIDA.concluida;
}

async function cancelar(pool: Pool, id: string, argumentos: ArgumentosCli): Promise<number> {
  const usuarioId = await usuarioAdmin(pool, texto(argumentos, 'usuario'));
  const atual = await pedirCancelamento(pool, id, usuarioId);
  if (atual === null) {
    escrever('Só a importação em andamento pode ser cancelada.');
    return SAIDA.conflito;
  }
  escrever(`Cancelamento pedido; a carga ${id} para ao fim do lote em curso.`);
  return SAIDA.concluida;
}

async function executar(argumentos: ArgumentosCli): Promise<number> {
  if (argumentos.ajuda || Object.keys(argumentos).length === 0) {
    escrever(AJUDA_IMPORTACAO_BASE);
    return SAIDA.concluida;
  }
  const configuracao = await carregarConfiguracao();
  const pool = new Pool({ ...opcoesConexaoAplicativo(configuracao), max: 2 });
  try {
    const consulta = texto(argumentos, 'situacao');
    if (consulta) return await situacao(pool, consulta);
    const cancelamento = texto(argumentos, 'cancelar');
    if (cancelamento) return await cancelar(pool, cancelamento, argumentos);
    if (argumentos.conferir) return await conferir(pool, configuracao, argumentos);
    throw new ErroCli('Comando não reconhecido; use --ajuda.');
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  executar(lerArgumentos(process.argv.slice(2)))
    .then((codigo) => {
      process.exitCode = codigo;
    })
    .catch((erro: unknown) => {
      process.stderr.write(`${erro instanceof ErroCli ? erro.message : 'Falha inesperada na importação da base.'}\n`);
      process.exitCode = SAIDA.erro;
    });
}
