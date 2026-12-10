// Corpo sintético das DTCs nos máximos: quatro períodos com ocorrências no primeiro e no segundo ano, três cargos
// em comissão e os dados do INSS. Dados exclusivamente fictícios.
import { OBSERVACAO_PADRAO_INSS, type TipoDtc } from '@sisdoc/contratos';
import { semCampos } from './objetos';

export const PERIODOS_MAXIMOS = [
  ['1980-01-01', '1984-12-31'],
  ['1986-01-01', '1990-12-31'],
  ['1992-01-01', '1996-12-31'],
  ['1998-01-01', '2002-12-31'],
] as const;

export const CATEGORIAS = ['efetivo', 'comissionado', 'contratado', 'servico_prestado'] as const;

export function periodo(inicio: string, fim: string, tipo: TipoDtc, indice: number) {
  const anoInicio = Number(inicio.slice(0, 4));
  const anoFim = Number(fim.slice(0, 4));
  return {
    inicio,
    fim,
    anos: Array.from({ length: anoFim - anoInicio + 1 }, (_, posicao) => ({
      ano: anoInicio + posicao,
      abrangencia: 'intervalo_declarado',
      faltas: posicao === 1 ? 3 : 0,
      ts: 0,
      pf: 0,
      ip: 0,
      outros: 0,
      pb: posicao === 0 ? 2 : 0,
      pv: posicao === 0 ? 3 : 0,
      licencaPremio: posicao === 0 ? 4 : 0,
    })),
    categoria: tipo === 'DTC_INSS' ? CATEGORIAS[indice % CATEGORIAS.length] : null,
    cargo:
      tipo === 'DTC_INSS'
        ? `Cargo fictício de período ${indice + 1} com denominação extensa para quebra de linha`
        : null,
  };
}

export const CARGOS_MAXIMOS = [1, 2, 3].map((ordem) => ({
  cargo: `Assessor fictício especial nível ${ordem} da coordenação sintética`,
  decretoNomeacao: `Decreto fictício nº ${100 + ordem}/1985`,
  publicacaoNomeacao: `DOM fictício de 0${ordem}/02/1985`,
  dataEntradaExercicio: `198${ordem}-03-0${ordem}`,
  decretoExoneracao: ordem === 3 ? null : `Decreto fictício nº ${200 + ordem}/1990`,
  publicacaoExoneracao: ordem === 3 ? null : `DOM fictício de 1${ordem}/05/1990`,
  dataEncerramento: ordem === 3 ? null : `199${ordem}-05-1${ordem}`,
}));

export const INSS_FICTICIO = {
  licencas: {
    possui: true,
    descricao:
      'Licença fictícia para tratamento de saúde de 01/03/1987 a 30/04/1987; licença fictícia sem vencimentos de 01/06/1993 a 31/07/1993.',
  },
  documentacao: { nomeacao: true, ctps: true, folha: true, frequencia: true, outros: 'Ficha funcional fictícia' },
  observacao: OBSERVACAO_PADRAO_INSS,
};

export function corpoDtc(tipo: TipoDtc, fonte: { pessoaId: string; vinculoId: string }, quantidade = 4) {
  return {
    tipo,
    ...fonte,
    confirmacaoDados: true,
    periodos: PERIODOS_MAXIMOS.slice(0, quantidade).map(([inicio, fim], indice) => periodo(inicio, fim, tipo, indice)),
    cargos: tipo === 'DTC_COMISSIONADO' ? CARGOS_MAXIMOS : [],
    inss: tipo === 'DTC_INSS' ? INSS_FICTICIO : null,
    processo: '1234/5678',
    confirmarInicioAjustado: false,
  };
}

/** O corpo da DTC sem os campos que só a criação aceita: é o conteúdo que a edição (PATCH /dtc/:id) envia. */
export function conteudoEditavelDtc(tipo: TipoDtc, fonte: { pessoaId: string; vinculoId: string }, quantidade = 4) {
  return semCampos(corpoDtc(tipo, fonte, quantidade), ['tipo', 'pessoaId', 'vinculoId', 'confirmacaoDados']);
}
