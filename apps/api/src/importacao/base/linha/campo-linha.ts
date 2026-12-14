// Avaliação de um campo na etapa (a) (spec 003, FR-023 a FR-026): espaços (G10), vazio (G5, G5a), codificação
// (G11a, G11b) e o formato do tipo (G6 a G9, G12, G13, K1 a K3, K8a). As regras de formato valem para todo
// campo preenchido, obrigatório ou não; o primeiro passo que recusa encerra o campo.
import { CAMPOS_G5A, type CampoPlanilha, type NomePlanilha } from '@sisdoc/contratos';
import { corrigirCodificacao } from './normalizacoes/codificacao';
import { lerCpf } from './normalizacoes/cpf';
import { lerData } from './normalizacoes/data';
import { apararEspacos } from './normalizacoes/espacos';
import { lerDecimal, lerInteiro } from './normalizacoes/numero';
import { rejeicao, semMudanca, type OcorrenciaLinha, type PassoCampo, type ValorCanonico } from './ocorrencia-linha';

export type CampoAvaliado = { valor: ValorCanonico; rejeitado: boolean; ocorrencias: OcorrenciaLinha[] };

function lerSimNao(campo: string, texto: string): PassoCampo {
  return texto === 'SIM' || texto === 'NÃO' ? semMudanca(texto) : { recusa: rejeicao('G12', campo, texto) };
}

/** Texto: o CPF passa antes por K1 a K3; o tamanho (G13) é medido no valor já normalizado. */
function lerTexto(campo: CampoPlanilha, texto: string): PassoCampo {
  const lido = campo.nome === 'cpf' ? lerCpf(campo.nome, texto) : semMudanca(texto);
  if ('recusa' in lido) return lido;
  if (campo.tamanho !== null && [...lido.texto].length > campo.tamanho)
    return { recusa: rejeicao('G13', campo.nome, texto) };
  return lido;
}

function lerPeloTipo(planilha: NomePlanilha, campo: CampoPlanilha, texto: string): PassoCampo {
  switch (campo.tipo) {
    case 'data':
      return lerData(campo.nome, texto);
    case 'decimal':
      return lerDecimal(campo.nome, texto);
    case 'inteiro':
      return lerInteiro(campo.nome, texto, planilha === 'vinculo' && campo.nome === 'cod_pessoa' ? 'K8a' : null);
    case 'sim_nao':
      return lerSimNao(campo.nome, texto);
    default:
      return lerTexto(campo, texto);
  }
}

function vazio(planilha: NomePlanilha, campo: CampoPlanilha, ocorrencias: OcorrenciaLinha[]): CampoAvaliado {
  if (campo.obrigatorio !== 'sim') return { valor: null, rejeitado: false, ocorrencias };
  const regra = planilha === 'pessoa' && CAMPOS_G5A.includes(campo.nome) ? 'G5a' : 'G5';
  return { valor: null, rejeitado: true, ocorrencias: [...ocorrencias, rejeicao(regra, campo.nome)] };
}

function canonico(campo: CampoPlanilha, texto: string): ValorCanonico {
  return campo.tipo === 'sim_nao' ? texto === 'SIM' : texto;
}

/** Texto longo (texto do OCR) não vai ao preparo nem ao núcleo: a etapa (a) não o confere. */
export function avaliarCampo(planilha: NomePlanilha, campo: CampoPlanilha, bruto: string): CampoAvaliado {
  if (campo.tipo === 'texto_longo') return { valor: null, rejeitado: false, ocorrencias: [] };
  const ocorrencias: OcorrenciaLinha[] = [];
  let texto = bruto;
  for (const passo of [apararEspacos, corrigirCodificacao, null] as const) {
    if (passo === null && texto === '') return vazio(planilha, campo, ocorrencias);
    const resultado = passo === null ? lerPeloTipo(planilha, campo, texto) : passo(campo.nome, texto);
    if ('recusa' in resultado) return { valor: null, rejeitado: true, ocorrencias: [...ocorrencias, resultado.recusa] };
    if (resultado.ocorrencia) ocorrencias.push(resultado.ocorrencia);
    texto = resultado.texto;
  }
  return { valor: canonico(campo, texto), rejeitado: false, ocorrencias };
}
