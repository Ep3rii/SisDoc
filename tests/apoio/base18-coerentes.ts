// Valores coerentes da base de 18 tabelas fictícia (spec 003, fatia 3): os campos que as regras das etapas (a),
// (b), (c) e (f) conferem recebem valores que não disparam nenhuma regra, para que a base limpa não tenha
// rejeição nem aviso. Os demais campos continuam sorteados pelo tipo; nada vem de dado real.
import { LETRAS_PADRAO, type NomePlanilha } from '@sisdoc/contratos';
import { inteiroEntre, type ServidorSintetico, type Sorteio } from './base18-valores';

type Valores = Record<string, string>;
type Coerentes = (servidor: ServidorSintetico, ordem: number, sorteio: Sorteio) => Valores;

/** Códigos com correspondência registrada pelo ambiente de teste (X3 a X6). */
export const CODIGOS_VINCULO = ['1', '2', '3'] as const;
export const TIPOS_MUDANCA = ['ADMISSÃO', 'PROGRESSÃO', 'PROMOÇÃO'] as const;
export const TIPOS_AFASTAMENTO = ['LICENÇA MÉDICA', 'LICENÇA PRÊMIO'] as const;
export const STATUS_FERIAS = ['ABERTA', 'FECHADA', 'RETIFICADA'] as const;

const doIndice = <T>(lista: readonly T[], indice: number): T => lista[indice % lista.length];

/** PIS/PASEP fictício com dígito verificador válido (N4). */
export function pisSintetico(indice: number): string {
  const base = String(1200000000 + indice)
    .padStart(10, '0')
    .slice(-10);
  const pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const soma = base.split('').reduce((total, digito, posicao) => total + Number(digito) * pesos[posicao], 0);
  const resto = 11 - (soma % 11);
  return `${base}${resto >= 10 ? 0 : resto}`;
}

const data = (ano: number, mes: number, dia: number): string =>
  `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

function pessoa(servidor: ServidorSintetico, _ordem: number, sorteio: Sorteio): Valores {
  return {
    data_nascimento: data(
      inteiroEntre(sorteio, 1950, 1980),
      inteiroEntre(sorteio, 1, 12),
      inteiroEntre(sorteio, 1, 28),
    ),
    endereco_cep: String(10000000 + servidor.indice),
    pis_pasep: pisSintetico(servidor.indice),
    nome_social: '',
  };
}

/** Descrições derivadas do código, para que cada código tenha uma só descrição (K23). */
function vinculo(servidor: ServidorSintetico, _ordem: number, sorteio: Sorteio): Valores {
  const codVinculo = doIndice(CODIGOS_VINCULO, servidor.indice);
  const cargo = String(100 + (servidor.indice % 7));
  const unidade = String(10 + (servidor.indice % 5));
  return {
    data_admissao: data(inteiroEntre(sorteio, 2005, 2020), inteiroEntre(sorteio, 1, 12), inteiroEntre(sorteio, 1, 28)),
    cod_vinculo: codVinculo,
    vinculo: `VINCULO ${codVinculo}`,
    cod_cargo_atual: cargo,
    cargo_atual: `CARGO ${cargo}`,
    cod_cargo_efetivo: cargo,
    cargo_efetivo: `CARGO ${cargo}`,
    letra_padrao: doIndice(LETRAS_PADRAO, servidor.indice),
    horas_semanais: doIndice(['20', '30', '40'], servidor.indice),
    cod_unidade: unidade,
    unidade: `UNIDADE ${unidade}`,
    sigla_unidade: `UN${unidade}`,
    cod_local: `${unidade}0`,
    local: `LOCAL ${unidade}0`,
    situacao_atual: 'ATIVO',
  };
}

function historicoVinculo(servidor: ServidorSintetico, ordem: number): Valores {
  return {
    data_movimento: data(2000 + ordem * 5, 3, 1),
    tipo_mudanca: doIndice(TIPOS_MUDANCA, servidor.indice + ordem),
    cod_vinculo: doIndice(CODIGOS_VINCULO, servidor.indice),
  };
}

function historicoCargo(servidor: ServidorSintetico, ordem: number): Valores {
  return {
    data_inicio: data(2000 + ordem * 5, 1, 1),
    data_fim: data(2004 + ordem * 5, 12, 31),
    letra_padrao: doIndice(LETRAS_PADRAO, servidor.indice + ordem),
    classe: doIndice(['I', 'II', 'III'], servidor.indice),
  };
}

function ferias(servidor: ServidorSintetico, ordem: number): Valores {
  const ano = 2015 + ordem;
  return {
    data_inicio: data(ano, 7, 1),
    data_fim: data(ano, 7, 30),
    qtd_dias: '30',
    aquisitivo_inicio: data(ano - 1, 1, 1),
    aquisitivo_fim: data(ano - 1, 12, 31),
    status: doIndice(STATUS_FERIAS, servidor.indice),
  };
}

function afastamento(servidor: ServidorSintetico): Valores {
  return {
    tipo_afastamento: doIndice(TIPOS_AFASTAMENTO, servidor.indice),
    data_inicio: data(2019, 3, 1),
    data_fim: data(2019, 3, 15),
    suspende_estagio: 'NÃO',
  };
}

function avaliacao(): Valores {
  return {
    tipo: 'DESEMPENHO ANUAL',
    nota_autoavaliacao: '80.00',
    nota_chefia: '80.00',
    divergencia_maior_20: 'NÃO',
    nota_final: '80.00',
  };
}

function progressao(servidor: ServidorSintetico): Valores {
  const posicao = servidor.indice % (LETRAS_PADRAO.length - 1);
  return {
    padrao_anterior: LETRAS_PADRAO[posicao],
    padrao_novo: LETRAS_PADRAO[posicao + 1],
    inicio_intersticio: data(2015, 1, 1),
    media_avaliacoes: '85.00',
    data_processamento: data(2018, 6, 1),
    data_efeito_financeiro: data(2018, 7, 1),
    resultado: 'CONCEDIDA',
  };
}

function promocao(): Valores {
  return {
    classe_anterior: 'I',
    classe_nova: 'II',
    inicio_intersticio: data(2014, 1, 1),
    media_3_ultimas: '60.00',
    data_processamento: data(2017, 6, 1),
    data_efeito_financeiro: '',
    resultado: 'NEGADA',
  };
}

const COERENTES: Readonly<Partial<Record<NomePlanilha, Coerentes>>> = {
  pessoa,
  vinculo,
  historico_vinculo: historicoVinculo,
  historico_cargo: historicoCargo,
  ferias,
  afastamento_licenca: afastamento,
  ato_funcional: () => ({ tipo_ato: 'PORTARIA', origem: 'SIARH' }),
  documento_digitalizado: () => ({ status_ocr: 'PROCESSADO', conferido_por: '', data_conferencia: '' }),
  evento: (_servidor, ordem) => ({ tipo_evento: ordem % 2 === 0 ? 'PROVENTO' : 'DESCONTO' }),
  estagio_probatorio: () => ({
    data_inicio: data(2010, 1, 1),
    data_fim_prevista: data(2013, 1, 1),
    dias_suspensos: '0',
    resultado: 'EM ANDAMENTO',
    data_estabilidade: '',
  }),
  avaliacao,
  avaliacao_fator: (_servidor, _ordem, sorteio) => ({ nota: `${inteiroEntre(sorteio, 50, 100)}.00` }),
  progressao,
  promocao,
  capacitacao_titulacao: () => ({ tipo: 'CURSO' }),
  comissao_desenvolvimento: () => ({
    forma_ingresso: 'ELEITO',
    mandato_inicio: data(2020, 1, 1),
    mandato_fim: data(2022, 12, 31),
  }),
};

/** Campos coerentes da linha `ordem` (a partir de 1) do servidor na planilha; vazio para os demais campos. */
export function camposCoerentes(
  nome: NomePlanilha,
  servidor: ServidorSintetico,
  ordem: number,
  sorteio: Sorteio,
): Valores {
  return COERENTES[nome]?.(servidor, ordem, sorteio) ?? {};
}
