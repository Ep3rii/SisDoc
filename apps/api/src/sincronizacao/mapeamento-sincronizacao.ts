// Item da API do pull → pacote interno da importação única (spec 000-baseline, contracts/api-pull.md).
// Cada item é o pacote de uma pessoa: pessoa, matrículas (com vínculos e históricos) e dependentes.
// Campos desconhecidos rejeitam a linha com motivo; nada é renomeado, completado ou inferido.
// Campo ausente é tratado como vazio (`null`), a mesma representação do arquivo.
import { COLUNAS_CARGA, type OcorrenciaCarga, type TabelaCarga } from '@sisdoc/contratos';
import { guardarChaveRecusada, validarRegistro, type PacoteInterno } from '../importacao/pacote';

type Objeto = Record<string, unknown>;

const CHAVES_ITEM = new Set(['pessoa', 'matriculas', 'dependentes', 'removido']);
const CHAVES_MATRICULA = new Set(['matricula', 'matricula_2', 'vinculos']);
export const MAXIMO_LINHAS_POR_ITEM = 5000;

function ehObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Preenche com `null` as colunas lógicas ausentes; chaves extras ficam para o schema estrito recusar. */
function completar(tabela: TabelaCarga, objeto: Objeto): Objeto {
  const completo: Objeto = { ...objeto };
  for (const coluna of COLUNAS_CARGA[tabela]) if (!(coluna in completo)) completo[coluna] = null;
  return completo;
}

/** Junta as chaves herdadas do nível acima; recusa a linha se ela trouxer valor diferente. */
function herdar(linha: Objeto, herdadas: Objeto): Objeto | string {
  for (const [chave, valor] of Object.entries(herdadas)) {
    if (chave in linha && linha[chave] !== valor) return `${chave} diferente do nível acima no item.`;
  }
  return { ...linha, ...herdadas };
}

export type ResultadoItem = {
  /** CPF da pessoa do item, quando válido; nunca exibido. */
  cpf: string | null;
  removido: boolean;
};

const objetos = (valor: unknown): Objeto[] => (Array.isArray(valor) ? valor.filter(ehObjeto) : []);

/**
 * Guarda as chaves de todas as linhas de um item que teve linha recusada: no modo completa, o que veio
 * no envio não é acusado como ausente, mesmo quando a linha (ou a pessoa do item) não pôde ser lida.
 */
function guardarChavesDoItem(item: Objeto, pacote: PacoteInterno): void {
  const pessoa = ehObjeto(item.pessoa) ? item.pessoa : {};
  guardarChaveRecusada('pessoa', pessoa, pacote);
  for (const matricula of objetos(item.matriculas)) {
    guardarChaveRecusada('matricula', matricula, pacote);
    for (const vinculo of objetos(matricula.vinculos)) {
      guardarChaveRecusada('vinculo', { ...vinculo, matricula: matricula.matricula }, pacote);
      for (const tabela of ['historico_funcional', 'historico_financeiro'] as const) {
        for (const linha of objetos(vinculo[tabela])) {
          guardarChaveRecusada(
            tabela,
            { ...linha, matricula: matricula.matricula, numero_vinculo: vinculo.numero_vinculo },
            pacote,
          );
        }
      }
    }
  }
  for (const dependente of objetos(item.dependentes))
    guardarChaveRecusada('dependente', { ...dependente, cpf_titular: pessoa.cpf }, pacote);
}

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

function lerItem(item: unknown, posicao: number, pacote: PacoteInterno, ocorrencias: OcorrenciaCarga[]): ResultadoItem {
  const prefixo = `Item ${posicao} do pull: `;
  const registrar = (ocorrencia: OcorrenciaCarga) =>
    ocorrencias.push({ ...ocorrencia, motivo: `${prefixo}${ocorrencia.motivo}`.slice(0, 500) });
  const rejeitar = (tabela: TabelaCarga, motivo: string): ResultadoItem => {
    registrar({ tabela, posicao, tipo: 'rejeitada', motivo });
    return { cpf: null, removido: false };
  };
  if (!ehObjeto(item)) return rejeitar('pessoa', 'o item não é um objeto.');
  const desconhecidas = Object.keys(item).filter((chave) => !CHAVES_ITEM.has(chave));
  if (desconhecidas.length)
    return rejeitar('pessoa', `campo desconhecido no item (${desconhecidas.slice(0, 5).join(', ')}).`);
  if (!ehObjeto(item.pessoa)) return rejeitar('pessoa', 'o campo pessoa é obrigatório.');
  if (item.removido !== undefined && typeof item.removido !== 'boolean')
    return rejeitar('pessoa', 'o campo removido deve ser verdadeiro ou falso.');

  if (item.removido === true) {
    // A pessoa deixou de existir na origem: só uma ocorrência para conferência; nada é apagado.
    const cpf = typeof item.pessoa.cpf === 'string' && /^\d{11}$/.test(item.pessoa.cpf) ? item.pessoa.cpf : null;
    if (!cpf) return rejeitar('pessoa', 'item removido sem CPF válido.');
    registrar({
      tabela: 'pessoa',
      posicao,
      tipo: 'removida',
      motivo: 'a pessoa deixou de existir na origem; nada foi apagado. Confira o cadastro.',
    });
    return { cpf, removido: true };
  }

  const matriculas = item.matriculas ?? [];
  const dependentes = item.dependentes ?? [];
  if (!Array.isArray(matriculas) || !Array.isArray(dependentes))
    return rejeitar('pessoa', 'matriculas e dependentes devem ser listas.');

  // O motivo recebe o prefixo do item: a validação já o monta no espaço que sobra dos 500 caracteres.
  const limite = 500 - prefixo.length;
  const pessoa = validarRegistro('pessoa', posicao, completar('pessoa', item.pessoa), limite);
  if ('ocorrencia' in pessoa) {
    registrar(pessoa.ocorrencia);
    return { cpf: null, removido: false };
  }
  pacote.pessoa.push(pessoa.registro);
  const cpf = pessoa.registro.dado.cpf;

  let linhas = 0;
  const adicionar = (tabela: TabelaCarga, bruto: unknown, herdadas: Objeto): void => {
    linhas += 1;
    if (linhas > MAXIMO_LINHAS_POR_ITEM) {
      if (linhas === MAXIMO_LINHAS_POR_ITEM + 1)
        rejeitar(tabela, `mais de ${MAXIMO_LINHAS_POR_ITEM} linhas no mesmo item; o restante foi ignorado.`);
      return;
    }
    if (!ehObjeto(bruto)) {
      rejeitar(tabela, `linha de ${tabela} não é um objeto.`);
      return;
    }
    const linha = herdar(bruto, herdadas);
    if (typeof linha === 'string') {
      rejeitar(tabela, linha);
      return;
    }
    const resultado = validarRegistro(tabela, posicao, completar(tabela, linha), limite);
    if ('ocorrencia' in resultado) {
      registrar(resultado.ocorrencia);
      return;
    }
    (pacote[tabela] as unknown[]).push(resultado.registro);
  };

  for (const matricula of matriculas) {
    if (!ehObjeto(matricula)) {
      rejeitar('matricula', 'matrícula não é um objeto.');
      continue;
    }
    const extras = Object.keys(matricula).filter((chave) => !CHAVES_MATRICULA.has(chave));
    if (extras.length) {
      rejeitar('matricula', `campo desconhecido na matrícula (${extras.slice(0, 5).join(', ')}).`);
      continue;
    }
    const numero = { matricula: matricula.matricula ?? null };
    adicionar('matricula', { matricula: numero.matricula, matricula_2: matricula.matricula_2 ?? null }, { cpf });
    const vinculos = matricula.vinculos ?? [];
    if (!Array.isArray(vinculos)) {
      rejeitar('vinculo', 'vinculos deve ser uma lista.');
      continue;
    }
    for (const vinculo of vinculos) {
      if (!ehObjeto(vinculo)) {
        rejeitar('vinculo', 'vínculo não é um objeto.');
        continue;
      }
      const { historico_funcional: funcional = [], historico_financeiro: financeiro = [], ...colunas } = vinculo;
      adicionar('vinculo', colunas, numero);
      const chave = { ...numero, numero_vinculo: colunas.numero_vinculo ?? null };
      for (const [tabela, lista] of [
        ['historico_funcional', funcional],
        ['historico_financeiro', financeiro],
      ] as const) {
        if (!Array.isArray(lista)) {
          rejeitar(tabela, `${tabela} deve ser uma lista.`);
          continue;
        }
        for (const linha of lista) adicionar(tabela, linha, chave);
      }
    }
  }
  for (const dependente of dependentes) adicionar('dependente', dependente, { cpf_titular: cpf });
  return { cpf, removido: false };
}
