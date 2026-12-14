// Casos de regra injetados na base de 18 tabelas fictícia (spec 003, T030): cada função devolve uma cópia
// alterada (planilha ou lista de arquivos) com um único caso, para os testes de disparo das regras do
// pacote (P1 a P4) e do formato (G1 a G3).
import type { ArquivoSintetico, PlanilhaSintetica } from './base18-sintetica';

/** P1: um arquivo com nome fora da lista do contrato. */
export function comNomeForaDaLista(
  arquivos: readonly ArquivoSintetico[],
  nome = 'planilha_extra.csv',
): ArquivoSintetico[] {
  return [...arquivos, { nome, conteudo: () => [Buffer.from('coluna;outra\n1;2\n', 'utf8')] }];
}

/** P2: sem a planilha informada. */
export function semArquivo(arquivos: readonly ArquivoSintetico[], nome: string): ArquivoSintetico[] {
  return arquivos.filter((arquivo) => arquivo.nome !== nome);
}

/** P3: a mesma planilha repetida em outra pasta do ZIP. */
export function comDuplicadaEmPasta(
  arquivos: readonly ArquivoSintetico[],
  nome: string,
  pasta = 'copia/',
): ArquivoSintetico[] {
  const original = arquivos.find((arquivo) => arquivo.nome === nome);
  if (!original) throw new Error(`Arquivo ${nome} ausente da base sintética.`);
  return [...arquivos, { ...original, pasta }];
}

/** P4: arquivo sem nenhum byte. */
export function arquivoVazio(nome: string): ArquivoSintetico {
  return { nome, conteudo: () => [] };
}

/** P4: bytes fora de UTF-8 (0xFF nunca aparece em UTF-8) inseridos depois do cabeçalho. */
export function comBytesForaDeUtf8(arquivo: ArquivoSintetico): ArquivoSintetico {
  return {
    ...arquivo,
    conteudo: async function* () {
      let primeiro = true;
      for await (const pedaco of arquivo.conteudo()) {
        yield pedaco;
        if (primeiro) yield Buffer.from([0x41, 0xff, 0xfe, 0x42]);
        primeiro = false;
      }
    },
  };
}

function semPosicao<T>(valores: readonly T[], posicao: number): T[] {
  return valores.filter((_, indice) => indice !== posicao);
}

/** G1: a coluna do dicionário some do cabeçalho e das linhas. */
export function semColuna(planilha: PlanilhaSintetica, coluna: string): PlanilhaSintetica {
  const posicao = planilha.colunas.indexOf(coluna);
  if (posicao < 0) throw new Error(`Coluna ${coluna} ausente da planilha ${planilha.arquivo}.`);
  return {
    ...planilha,
    colunas: semPosicao(planilha.colunas, posicao),
    linhas: function* () {
      for (const linha of planilha.linhas()) yield semPosicao(linha, posicao);
    },
  };
}

/** G2: uma coluna a mais, fora do dicionário, no fim do cabeçalho e das linhas. */
export function comColunaAMais(planilha: PlanilhaSintetica, coluna = 'coluna_extra'): PlanilhaSintetica {
  return {
    ...planilha,
    colunas: [...planilha.colunas, coluna],
    linhas: function* () {
      for (const linha of planilha.linhas()) yield [...linha, 'valor extra'];
    },
  };
}

/** G3: a linha de dados de número `ordem` (1 = primeira depois do cabeçalho) com um campo a mais ou a menos. */
export function comLinhaDesalinhada(
  planilha: PlanilhaSintetica,
  ordem: number,
  tipo: 'mais' | 'menos',
): PlanilhaSintetica {
  return {
    ...planilha,
    linhas: function* () {
      let atual = 0;
      for (const linha of planilha.linhas()) {
        atual += 1;
        if (atual !== ordem) yield linha;
        else yield tipo === 'mais' ? [...linha, 'sobra'] : linha.slice(0, -1);
      }
    },
  };
}
