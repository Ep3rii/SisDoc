import {
  OBSERVACAO_PADRAO_INSS,
  type CargoComissionado,
  type ConteudoDtc,
  type DadosInss,
  type PeriodoDtc,
  type RespostaSessao,
  type TipoDtc,
} from '@sisdoc/contratos';

export type Papel = RespostaSessao['usuario']['papel'];

export type Servidor = { pessoaId: string; vinculoId: string; nome: string; matricula: string };

/** Inicia período ainda não validado com categoria padrão apenas no formulário INSS. */
export function periodoVazio(tipo: TipoDtc): PeriodoDtc {
  return {
    inicio: '',
    fim: '',
    anos: [],
    categoria: tipo === 'DTC_INSS' ? 'efetivo' : null,
    cargo: tipo === 'DTC_INSS' ? '' : null,
  };
}

/** Cria campos independentes de nomeação e exoneração para um cargo em comissão. */
export function cargoVazio(): CargoComissionado {
  return {
    cargo: '',
    decretoNomeacao: '',
    publicacaoNomeacao: '',
    dataEntradaExercicio: '',
    decretoExoneracao: null,
    publicacaoExoneracao: null,
    dataEncerramento: null,
  };
}

/** Preenche a documentação-base inicial sem afirmar sua conferência pelo operador. */
export function inssPadrao(): DadosInss {
  return {
    licencas: { possui: false, descricao: null },
    documentacao: { nomeacao: true, ctps: false, folha: true, frequencia: true, outros: null },
    observacao: OBSERVACAO_PADRAO_INSS,
  };
}

/** Prepara conteúdo de formulário sem salvar documento ou confirmar ajuste de admissão. */
export function conteudoInicial(tipo: TipoDtc): ConteudoDtc {
  return {
    periodos: [periodoVazio(tipo)],
    cargos: tipo === 'DTC_COMISSIONADO' ? [cargoVazio()] : [],
    inss: tipo === 'DTC_INSS' ? inssPadrao() : null,
    processo: null,
    confirmarInicioAjustado: false,
  };
}

/** Representa campo opcional vazio como null, preservando o texto não vazio informado. */
export function textoOuNulo(valor: string): string | null {
  return valor.trim() ? valor : null;
}

/** Formata data ISO já validada para exibição, sinalizando ausência com travessão. */
export function dataBr(valor: string | null): string {
  return valor ? valor.split('-').reverse().join('/') : '—';
}
