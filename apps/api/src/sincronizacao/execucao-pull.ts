// Etapas de um pull: ler todas as páginas, montar o pacote e gravar pela importação única.
import { TABELAS_CARGA, type ConfiguracaoSincronizacao, type ModoPull, type OcorrenciaCarga } from '@sisdoc/contratos';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { processarCarga } from '../importacao/carga-nucleo';
import { pacoteVazio, type PacoteInterno } from '../importacao/pacote';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { proximoPull } from './agenda-pull';
import type { ClienteApiSincronizacao } from './cliente-api';
import { ErroApiExterna } from './erro-api-externa';
import { auditarPullConcluido, registrarSucessoPull } from './estado-pull';
import { adicionarItemAoPacote } from './mapeamento-sincronizacao';
import { resumirPull } from './situacao-pull';

const MAXIMO_PAGINAS = 100000;
const MAXIMO_ITENS = 200000;

export type PacoteDoPull = {
  pacote: PacoteInterno;
  ocorrencias: OcorrenciaCarga[];
  hashPacote: string;
};

export type DadosGravacaoPull = PacoteDoPull & {
  modoEfetivo: ModoPull;
  usuarioId: string | null;
  quantidadeItens: number;
  cursorFinal: string | null;
  protegerArquivoDesde: Date | null;
};

/** Lê as páginas até `proximo_cursor` nulo; no modo incremental começa do cursor guardado. */
export async function buscarItensDaApi(
  cliente: ClienteApiSincronizacao,
  modoEfetivo: ModoPull,
  cursor: string | null,
): Promise<{ itens: unknown[]; cursorFinal: string }> {
  const itens: unknown[] = [];
  let alteradoDesde = modoEfetivo === 'incremental' ? cursor : null;
  for (let pagina = 0; ; pagina += 1) {
    if (pagina >= MAXIMO_PAGINAS)
      throw new ErroApiExterna('A API externa devolveu páginas demais; o pull foi interrompido.', false);
    const resposta = await cliente.buscarPagina({ alteradoDesde });
    itens.push(...resposta.itens);
    if (itens.length > MAXIMO_ITENS) throw new ErroApiExterna('A API externa devolveu itens demais em um pull.', false);
    if (resposta.proximo_cursor === null) return { itens, cursorFinal: resposta.cursor_final };
    if (resposta.proximo_cursor === alteradoDesde)
      throw new ErroApiExterna('A API externa repetiu o cursor da página.', false);
    alteradoDesde = resposta.proximo_cursor;
  }
}

export function montarPacoteDoPull(itens: unknown[]): PacoteDoPull {
  const pacote = pacoteVazio();
  const ocorrencias: OcorrenciaCarga[] = [];
  itens.forEach((item, indice) => adicionarItemAoPacote(item, indice + 1, pacote, ocorrencias));
  const hashPacote = createHash('sha256').update(JSON.stringify(itens)).digest('hex');
  return { pacote, ocorrencias, hashPacote };
}

/** Carga, estado de sucesso e auditoria na mesma transação; devolve se a carga gravou mudanças. */
export function gravarResultadoPull(
  banco: Pool,
  protetor: ProtetorDados,
  config: ConfiguracaoSincronizacao,
  dados: DadosGravacaoPull,
  relogio: () => Date,
): Promise<boolean> {
  return transacao(banco, async (conexao) => {
    const { relatorio, cargaId } = await processarCarga(conexao, protetor, dados.pacote, {
      canal: 'api',
      modo: dados.modoEfetivo,
      usuarioId: dados.usuarioId,
      gravar: true,
      hashPacote: dados.hashPacote,
      tabelas: TABELAS_CARGA,
      ocorrenciasLeitura: dados.ocorrencias,
      protegerArquivoDesde: dados.protegerArquivoDesde,
      gravarComOcorrencias: true,
    });
    const resumo = resumirPull(dados.modoEfetivo, dados.quantidadeItens, relatorio, cargaId !== null);
    const agora = relogio();
    await registrarSucessoPull(conexao, {
      cursorFinal: dados.cursorFinal,
      agora,
      proximoPrevisto: proximoPull(config, agora),
      resumo,
      cargaId,
    });
    await auditarPullConcluido(conexao, dados.usuarioId, cargaId, {
      modo: dados.modoEfetivo,
      itens: dados.quantidadeItens,
      agendado: dados.usuarioId === null,
    });
    return cargaId !== null;
  });
}
