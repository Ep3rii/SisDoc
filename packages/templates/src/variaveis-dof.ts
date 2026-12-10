import { formatarCpf } from './formatacao';
import { data } from './html';
import type { DadosFontePreviaDof, RascunhoDof } from '@sisdoc/contratos';

type CamposFonteVariaveisDof = Omit<
  Pick<
    DadosFontePreviaDof,
    | 'nome'
    | 'matricula'
    | 'cpf'
    | 'nascimento'
    | 'nomeMae'
    | 'regimeJuridico'
    | 'cargo'
    | 'nivel'
    | 'referencia'
    | 'orgao'
  >,
  'cpf'
> & { cpf: string | null };
type DadosVariaveisDof = Pick<RascunhoDof, 'nome' | 'matricula' | 'resultado' | 'processo'> & {
  fonte?: CamposFonteVariaveisDof;
};
export type ParteTextoDof =
  | { tipo: 'texto'; conteudo: string }
  | { tipo: 'variavel'; conteudo: string; nome: string }
  | { tipo: 'malformada'; conteudo: string };

/** Relaciona nomes de variáveis aos valores da fonte e resultado salvos; ausência permanece vazia. */
export function valoresVariaveisDof(dados: DadosVariaveisDof): ReadonlyMap<string, string> {
  const { resultado } = dados;
  const fonte = dados.fonte;
  return new Map<string, string>([
    ['nome', fonte?.nome ?? dados.nome],
    ['matricula', fonte?.matricula ?? dados.matricula],
    ['cpf', fonte?.cpf ? formatarCpf(fonte.cpf) : ''],
    ['nascimento', fonte?.nascimento ? data(fonte.nascimento) : ''],
    ['nome_mae', fonte?.nomeMae ?? ''],
    ['regime_juridico', fonte?.regimeJuridico ?? ''],
    ['cargo', fonte?.cargo ?? ''],
    ['nivel', fonte?.nivel ?? ''],
    ['referencia', fonte?.referencia ?? ''],
    ['orgao', fonte?.orgao ?? ''],
    ['processo', dados.processo ?? ''],
    ['admissao', data(resultado.admissaoConsiderada)],
    ['inicio', data(resultado.periodo.inicioEfetivo)],
    ['fim', data(resultado.periodo.fim)],
    ['dias_periodo', String(resultado.totais.diasBrutos)],
    ['tempo_contribuicao', String(resultado.totais.totalContribuicao)],
    ['efetivo_exercicio', String(resultado.totais.efetivoExercicio)],
  ]);
}

/** Acrescenta o texto comum acumulado entre o início pendente e o cursor, se houver. */
function acrescentarTextoPendente(partes: ParteTextoDof[], texto: string, inicio: number, cursor: number): void {
  if (cursor > inicio) partes.push({ tipo: 'texto', conteudo: texto.slice(inicio, cursor) });
}

/** Lê a expressão aberta por '{{' no cursor até o fechamento; uma terceira chave torna a expressão malformada. */
function lerExpressaoDof(texto: string, cursor: number, fechamento: number): { parte: ParteTextoDof; fim: number } {
  const chaveExtra = texto[fechamento + 2] === '}';
  const fim = fechamento + 2 + Number(chaveExtra);
  const conteudo = texto.slice(cursor, fim);
  const nome = texto.slice(cursor + 2, fechamento).trim();
  if (!chaveExtra && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(nome)) {
    return { parte: { tipo: 'variavel', conteudo, nome }, fim };
  }
  return { parte: { tipo: 'malformada', conteudo }, fim };
}

/** Tokeniza delimitadores em passagem progressiva, distinguindo texto, variável válida e expressão malformada. */
export function analisarTextoDof(texto: string): ParteTextoDof[] {
  const partes: ParteTextoDof[] = [];
  let inicio = 0;
  let cursor = 0;
  while (cursor < texto.length) {
    if (texto.startsWith('}}', cursor)) {
      acrescentarTextoPendente(partes, texto, inicio, cursor);
      partes.push({ tipo: 'malformada', conteudo: '}}' });
      cursor += 2;
      inicio = cursor;
      continue;
    }
    if (!texto.startsWith('{{', cursor)) {
      cursor += 1;
      continue;
    }
    acrescentarTextoPendente(partes, texto, inicio, cursor);
    const fechamento = texto.indexOf('}}', cursor + 2);
    if (fechamento < 0) {
      partes.push({ tipo: 'malformada', conteudo: texto.slice(cursor) });
      inicio = texto.length;
      break;
    }
    const { parte, fim } = lerExpressaoDof(texto, cursor, fechamento);
    partes.push(parte);
    cursor = fim;
    inicio = cursor;
  }
  if (inicio < texto.length) partes.push({ tipo: 'texto', conteudo: texto.slice(inicio) });
  return partes;
}

/** Verifica apenas blocos ativos e retorna nomes indisponíveis ordenados e presença de expressões malformadas. */
export function verificarVariaveisDof(dados: DadosVariaveisDof & Pick<RascunhoDof, 'blocos'>): {
  indisponiveis: string[];
  malformadas: boolean;
} {
  const valores = valoresVariaveisDof(dados);
  const indisponiveis = new Set<string>();
  let malformadas = false;
  const partes = dados.blocos.filter((bloco) => bloco.ativo).flatMap((bloco) => analisarTextoDof(bloco.texto));
  for (const parte of partes) {
    if (parte.tipo === 'malformada') malformadas = true;
    if (parte.tipo === 'variavel' && !valores.get(parte.nome)?.trim()) indisponiveis.add(parte.nome);
  }
  return { indisponiveis: [...indisponiveis].sort(), malformadas };
}
