// Regras do pacote avaliadas antes de ler as linhas (spec 003, contracts/pacote-zip.md, seção 3): P1 a P3 sobre
// os nomes do diretório central, data de corte (FR-005) e formato antigo (D11). Toda recusa leva a regra e o
// nome do arquivo, nunca valor de campo (FR-004).
import { ARQUIVO_MANIFESTO, PLANILHAS_BASE, reconhecerArquivo, type NomePlanilha } from '@sisdoc/contratos';
import type { ClienteSql } from '../preparo/escritor-preparo';
import { RecusaPacote } from './recusa-pacote';

export type ArquivoDoPacote = { caminho: string; nome: string; planilha: NomePlanilha; ano: number | null };

export type NomesConferidos = { arquivos: readonly ArquivoDoPacote[]; manifesto: string | null };

function chaveDoArquivo(arquivo: ArquivoDoPacote): string {
  return arquivo.ano === null ? arquivo.planilha : `${arquivo.planilha}/${arquivo.ano}`;
}

/** P1 (nome fora da lista), P3 (repetido, inclusive em pastas diferentes) e P2 (planilha ou ano ausente). */
export function conferirNomes(entradas: readonly { caminho: string; nome: string }[]): NomesConferidos {
  const arquivos: ArquivoDoPacote[] = [];
  const vistos = new Set<string>();
  let manifesto: string | null = null;
  for (const entrada of entradas) {
    if (entrada.nome === ARQUIVO_MANIFESTO && manifesto !== null)
      throw new RecusaPacote('P3', entrada.nome, 'arquivo repetido no pacote');
    if (entrada.nome === ARQUIVO_MANIFESTO) {
      manifesto = entrada.caminho;
      continue;
    }
    const reconhecido = reconhecerArquivo(entrada.nome);
    if (!reconhecido) throw new RecusaPacote('P1', entrada.nome, 'nome de arquivo fora da lista do pacote');
    const arquivo = { ...entrada, ...reconhecido };
    if (vistos.has(chaveDoArquivo(arquivo))) throw new RecusaPacote('P3', entrada.nome, 'arquivo repetido no pacote');
    vistos.add(chaveDoArquivo(arquivo));
    arquivos.push(arquivo);
  }
  for (const planilha of PLANILHAS_BASE.filter((item) => !item.porAno)) {
    if (!vistos.has(planilha.nome)) throw new RecusaPacote('P2', planilha.arquivo, 'planilha ausente do pacote');
  }
  if (!arquivos.some((arquivo) => arquivo.ano !== null))
    throw new RecusaPacote('P2', 'lancamento_financeiro_<aaaa>.csv', 'nenhum ano do financeiro no pacote');
  return { arquivos, manifesto };
}

/** P2, até a P16: todo ano do financeiro que já existe no banco precisa vir no pacote. */
export function conferirAnosDoBanco(arquivos: readonly ArquivoDoPacote[], anosNoBanco: readonly number[]): void {
  const anos = new Set(arquivos.map((arquivo) => arquivo.ano));
  const ausente = anosNoBanco.find((ano) => !anos.has(ano));
  if (ausente !== undefined)
    throw new RecusaPacote(
      'P2',
      `lancamento_financeiro_${ausente}.csv`,
      'falta um ano do financeiro que já existe no banco',
    );
}

export async function anosFinanceiroNoBanco(cliente: ClienteSql): Promise<number[]> {
  const resultado = (await cliente.query('SELECT DISTINCT ano FROM nucleo.lancamento_financeiro ORDER BY ano')) as {
    rows: { ano: number }[];
  };
  return resultado.rows.map((linha) => Number(linha.ano));
}

const DATA = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** Data de corte (FR-005): obrigatória, válida e não posterior à data do envio (`hoje`, `aaaa-mm-dd`). */
export function conferirDataCorte(texto: string | undefined, hoje: string): string {
  if (texto === undefined || texto === '')
    throw new RecusaPacote('DATA_CORTE', null, 'informe a data de corte (o pacote não traz manifesto)');
  const partes = DATA.exec(texto);
  const data = partes ? new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]))) : null;
  if (!data || data.toISOString().slice(0, 10) !== texto)
    throw new RecusaPacote('DATA_CORTE', null, 'data de corte inválida');
  if (texto > hoje) throw new RecusaPacote('DATA_CORTE', null, 'data de corte posterior à data do envio');
  return texto;
}

/** D11: o núcleo não pode ter registros gravados pelo pacote de 6 tabelas (R15). */
export async function conferirFormatoAntigo(cliente: ClienteSql): Promise<void> {
  const resultado = (await cliente.query(
    `SELECT EXISTS (
       SELECT 1 FROM importacao.carga c
        WHERE c.formato = 'pacote6' AND c.situacao <> 'desfeita'
          AND (EXISTS (SELECT 1 FROM nucleo.pessoa p WHERE p.carga_id = c.id)
               OR EXISTS (SELECT 1 FROM nucleo.vinculo v WHERE v.carga_id = c.id))
     ) AS antigo`,
  )) as { rows: { antigo: boolean }[] };
  if (resultado.rows[0]?.antigo)
    throw new RecusaPacote('FORMATO', null, 'o banco tem registros gravados pelo pacote de 6 tabelas');
}
