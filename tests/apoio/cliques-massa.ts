// Massa fictícia comum aos testes de contagem de cliques (fluxos-cliques-*.test.ts): identificadores, o analista do
// auth/me, a ficha e o cadastro da servidora fictícia, 20 registros funcionais, 9 rubricas financeiras e 230 emissões
// antigas.
import { cpfSintetico } from './dados-sinteticos.js';

export const csrf = 'a'.repeat(43);
export const documentoNovo = '77777777-7777-4777-8777-777777777777';
export const coordenador = '88888888-8888-4888-8888-888888888888';
export const pessoas = ['11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999'];
export const vinculos = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
export const cpf = cpfSintetico(930000011);
export const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
export const situacao = {
  configurada: false,
  intervaloMinutos: null,
  horarios: null,
  emAndamento: false,
  ultimoSucessoEm: null,
  ultimaTentativaEm: null,
  proximoPrevistoEm: null,
  ultimoResultado: null,
  ultimaCargaId: null,
  falhasConsecutivas: 0,
  suspensoAte: null,
  avisoAtraso: false,
};
/** Usuário do auth/me nas duas APIs fictícias: o analista fictício que conduz os cliques. */
export const usuarioAnalistaFicticio = {
  id: '44444444-4444-4444-8444-444444444444',
  matricula: 'ANALISTA-FICTICIO',
  nome: 'Analista fictício',
  papel: 'analista',
  trocaSenhaObrigatoria: false,
};

/** Ficha da servidora fictícia 1, com um vínculo estatutário ativo; cada API informa o total do histórico. */
export function fichaServidoraFicticia(totalHistoricoFuncional: number): unknown {
  const vinculo = {
    id: vinculos[0],
    numeroVinculo: 1,
    situacao: 'ATIVO',
    categoria: null,
    regimeJuridico: 'ESTATUTARIO',
    tipoVinculo: null,
    cargo: 'Cargo fictício',
    classe: null,
    nivel: null,
    referencia: 'UNICA',
    setor: 'Setor fictício',
    orgao: 'Órgão fictício',
    unidadeExercicio: null,
    turno: null,
    jornadaSemanal: 40,
    admissao: '2005-03-01',
    desligamento: null,
  };
  return {
    pessoa: { id: pessoas[0], nome: 'Servidora fictícia 1', cpf },
    matriculas: [{ matricula: '15-1', matricula2: null, vinculos: [vinculo] }],
    dependentes: [],
    totalVinculos: 1,
    totalHistoricoFuncional,
  };
}

/** Cadastro do vínculo da servidora fictícia 1 nas referências. */
export const cadastroServidoraFicticia = {
  nome: 'Servidora fictícia 1',
  cpf,
  nascimento: null,
  nomeMae: null,
  nomePai: null,
  pisPasep: null,
  rgNumero: null,
  rgOrgao: null,
  rgExpedicao: null,
  tituloEleitor: null,
  endereco: null,
  matricula: '15-1',
  numeroVinculo: 1,
  situacao: 'ATIVO',
  regimeJuridico: null,
  cargo: null,
  classe: null,
  nivel: null,
  referencia: null,
  setor: null,
  orgaoCodigo: null,
  orgao: null,
  admissao: '2005-03-01',
  desligamento: null,
};
const TIPOS = ['FERIAS', 'FALTA', 'LICENCA_PREMIO', 'LICENCA_SAUDE', 'ABONO', 'PROGRESSAO', 'EVENTO'];

/** 20 registros funcionais fictícios em ordem de data de início (como a API devolve), com descrição e portaria. */
export const funcional = Array.from({ length: 20 }, (_, i) => {
  const tipo = TIPOS[i % TIPOS.length];
  const mes = String((i % 12) + 1).padStart(2, '0');
  const ano = 2010 + Math.floor(i / 2);
  return {
    id: String(i + 1),
    campos: {
      tipo,
      data_inicio: `${ano}-${mes}-01`,
      data_fim: `${ano}-${mes}-10`,
      dias: '10',
      codigo_ocorrencia: tipo === 'FALTA' ? 'F01' : null,
      portaria: `${i + 1}/${ano}`,
      aquisitivo_inicio: tipo === 'FERIAS' ? `${ano - 1}-01-01` : null,
      aquisitivo_fim: tipo === 'FERIAS' ? `${ano - 1}-12-31` : null,
      situacao: tipo === 'FERIAS' ? 'GOZADAS' : null,
      terco_constitucional: tipo === 'FERIAS' ? 'S' : null,
      evento_setor: tipo === 'EVENTO' ? 'Setor fictício' : null,
      evento_cargo: tipo === 'EVENTO' ? 'Cargo fictício' : null,
      evento_referencia: null,
      evento_jornada_semanal: null,
      descricao: `Registro funcional fictício número ${i + 1}`,
      observacao: null,
    },
  };
});
/** 230 emissões fictícias do analista, da mais recente (230) à mais antiga (1): a buscada é a primeira emitida. */
export const emissoesFicticias = Array.from({ length: 230 }, (_, i) => {
  const n = 230 - i;
  return {
    emissaoId: `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, '0')}`,
    documentoId: `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, '0')}`,
    tipo: 'DOF',
    numero: `N° ${n}P/2025`,
    emitidoEm: '2025-06-01T12:00:00.000Z',
    emitidoPorNome: 'Analista fictício',
    status: 'emitido',
    canceladoEm: null,
    pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
    autorNome: 'Analista fictício',
    conferencia: 'sem_conferencia',
    conferidoPorNome: null,
    conferidoEm: null,
    nome: `Servidora emitida ${n}`,
    matricula: `MT${n}`,
    revisao: 2,
    podeCopiar: true,
    podeCancelar: false,
    podeBaixar: true,
    podeExcluir: false,
    exclusaoEmAndamento: false,
  };
});

export const financeiro = ['SALARIO', 'COMISSAO', 'VANTAGEM'].flatMap((tipo, g) =>
  Array.from({ length: 3 }, (_, i) => ({
    id: String(100 + g * 10 + i),
    campos: {
      tipo,
      data_inicio: `202${i}-01-01`,
      data_fim: null,
      referencia: 'R1',
      vigencia_tabela: null,
      codigo: `C${g}${i}`,
      simbolo: null,
      descricao: `Rubrica fictícia ${g}-${i}`,
      valor: `${1000 + g * 100 + i}.25`,
      observacao: null,
    },
  })),
);
