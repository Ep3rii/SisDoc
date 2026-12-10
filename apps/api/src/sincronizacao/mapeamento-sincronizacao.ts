// Item da API do pull → pacote interno da importação única (spec 000-baseline, contracts/api-pull.md).
// Cada item é o pacote de uma pessoa: pessoa, matrículas (com vínculos e históricos) e dependentes.
// Campos desconhecidos rejeitam a linha com motivo; nada é renomeado, completado ou inferido.
// Campo ausente é tratado como vazio (`null`), a mesma representação do arquivo.
import type { OcorrenciaCarga } from '@sisdoc/contratos';
import { validarRegistro, type PacoteInterno } from '../importacao/pacote';
import { guardarChavesDoItem } from './chaves-item-recusado';
import {
  adicionarLinha,
  completar,
  criarContextoItem,
  ehObjeto,
  registrar,
  rejeitar,
  type ContextoItem,
  type Objeto,
  type ResultadoItem,
} from './item-pull';

export { MAXIMO_LINHAS_POR_ITEM, type ResultadoItem } from './item-pull';

const CHAVES_ITEM = new Set(['pessoa', 'matriculas', 'dependentes', 'removido']);
const CHAVES_MATRICULA = new Set(['matricula', 'matricula_2', 'vinculos']);

/**
 * Acrescenta ao pacote as linhas de um item. `posicao` é o número do item no pull e identifica
 * todas as suas linhas nas ocorrências (sem dado pessoal).
 */
export function adicionarItemAoPacote(
  item: unknown,
  posicao: number,
  pacote: PacoteInterno,
  ocorrencias: OcorrenciaCarga[],
): ResultadoItem {
  const antes = ocorrencias.length;
  const resultado = lerItem(item, posicao, pacote, ocorrencias);
  if (!resultado.removido && ocorrencias.length > antes && ehObjeto(item)) guardarChavesDoItem(item, pacote);
  return resultado;
}

/** Confere a forma do item; devolve o item e a pessoa, ou o motivo da recusa. */
function validarCabecalho(item: unknown): { item: Objeto; pessoa: Objeto } | string {
  if (!ehObjeto(item)) return 'o item não é um objeto.';
  const desconhecidas = Object.keys(item).filter((chave) => !CHAVES_ITEM.has(chave));
  if (desconhecidas.length) return `campo desconhecido no item (${desconhecidas.slice(0, 5).join(', ')}).`;
  if (!ehObjeto(item.pessoa)) return 'o campo pessoa é obrigatório.';
  if (item.removido !== undefined && typeof item.removido !== 'boolean')
    return 'o campo removido deve ser verdadeiro ou falso.';
  return { item, pessoa: item.pessoa };
}

/** A pessoa deixou de existir na origem: só uma ocorrência para conferência; nada é apagado. */
function lerItemRemovido(contexto: ContextoItem, pessoa: Objeto): ResultadoItem {
  const cpf = typeof pessoa.cpf === 'string' && /^\d{11}$/.test(pessoa.cpf) ? pessoa.cpf : null;
  if (!cpf) return rejeitar(contexto, 'pessoa', 'item removido sem CPF válido.');
  registrar(contexto, {
    tabela: 'pessoa',
    posicao: contexto.posicao,
    tipo: 'removida',
    motivo: 'a pessoa deixou de existir na origem; nada foi apagado. Confira o cadastro.',
  });
  return { cpf, removido: true };
}

function lerHistorico(
  contexto: ContextoItem,
  tabela: 'historico_funcional' | 'historico_financeiro',
  lista: unknown,
  chave: Objeto,
): void {
  if (!Array.isArray(lista)) {
    rejeitar(contexto, tabela, `${tabela} deve ser uma lista.`);
    return;
  }
  for (const linha of lista) adicionarLinha(contexto, tabela, linha, chave);
}

function lerVinculo(contexto: ContextoItem, vinculo: unknown, numero: Objeto): void {
  if (!ehObjeto(vinculo)) {
    rejeitar(contexto, 'vinculo', 'vínculo não é um objeto.');
    return;
  }
  // O padrão `= []` vale só para ausente (undefined); `null` segue adiante e é recusado como não lista.
  const { historico_funcional: funcional = [], historico_financeiro: financeiro = [], ...colunas } = vinculo;
  adicionarLinha(contexto, 'vinculo', colunas, numero);
  const chave = { ...numero, numero_vinculo: colunas.numero_vinculo ?? null };
  lerHistorico(contexto, 'historico_funcional', funcional, chave);
  lerHistorico(contexto, 'historico_financeiro', financeiro, chave);
}

function lerMatricula(contexto: ContextoItem, matricula: unknown, cpf: string): void {
  if (!ehObjeto(matricula)) {
    rejeitar(contexto, 'matricula', 'matrícula não é um objeto.');
    return;
  }
  const extras = Object.keys(matricula).filter((chave) => !CHAVES_MATRICULA.has(chave));
  if (extras.length) {
    rejeitar(contexto, 'matricula', `campo desconhecido na matrícula (${extras.slice(0, 5).join(', ')}).`);
    return;
  }
  const numero = { matricula: matricula.matricula ?? null };
  adicionarLinha(
    contexto,
    'matricula',
    { matricula: numero.matricula, matricula_2: matricula.matricula_2 ?? null },
    { cpf },
  );
  const vinculos = matricula.vinculos ?? [];
  if (!Array.isArray(vinculos)) {
    rejeitar(contexto, 'vinculo', 'vinculos deve ser uma lista.');
    return;
  }
  for (const vinculo of vinculos) lerVinculo(contexto, vinculo, numero);
}

function lerItem(item: unknown, posicao: number, pacote: PacoteInterno, ocorrencias: OcorrenciaCarga[]): ResultadoItem {
  const contexto = criarContextoItem(posicao, pacote, ocorrencias);
  const cabecalho = validarCabecalho(item);
  if (typeof cabecalho === 'string') return rejeitar(contexto, 'pessoa', cabecalho);
  if (cabecalho.item.removido === true) return lerItemRemovido(contexto, cabecalho.pessoa);

  const matriculas = cabecalho.item.matriculas ?? [];
  const dependentes = cabecalho.item.dependentes ?? [];
  if (!Array.isArray(matriculas) || !Array.isArray(dependentes))
    return rejeitar(contexto, 'pessoa', 'matriculas e dependentes devem ser listas.');

  const pessoa = validarRegistro('pessoa', posicao, completar('pessoa', cabecalho.pessoa), contexto.limite);
  if ('ocorrencia' in pessoa) {
    registrar(contexto, pessoa.ocorrencia);
    return { cpf: null, removido: false };
  }
  pacote.pessoa.push(pessoa.registro);
  const cpf = pessoa.registro.dado.cpf;
  for (const matricula of matriculas) lerMatricula(contexto, matricula, cpf);
  for (const dependente of dependentes) adicionarLinha(contexto, 'dependente', dependente, { cpf_titular: cpf });
  return { cpf, removido: false };
}
