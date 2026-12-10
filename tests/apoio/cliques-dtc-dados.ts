// DTC fictícia dos objetivos (d) e (e) da contagem de cliques (fluxos-cliques-dtc.test.ts).
import { documentoDtcSchema, type ConteudoDtc, type DocumentoDtc, type TipoDtc } from '@sisdoc/contratos';
import { calcularDtc } from '../../apps/api/dist/calculos/calculo-dtc.js';
import { pessoas, vinculos } from './cliques-massa.js';

export const dtcId = '12121212-1212-4212-8212-121212121212';
export const motivoDevolucao = 'Rever as faltas de 2021 no período fictício.';

/** DTC fictícia (IPAM, salvo outro tipo; um período de 2021), no formato de `documentoDtcSchema`. */
export function dtcFicticia(conteudo: ConteudoDtc, revisao: number, tipo: TipoDtc = 'DTC_IPAM'): DocumentoDtc {
  const calculo = calcularDtc(tipo, conteudo, '2005-03-01', '2026-01-01');
  if ('erro' in calculo) throw new Error(calculo.erro);
  return documentoDtcSchema.parse({
    id: dtcId,
    tipo,
    pessoaId: pessoas[0],
    vinculoId: vinculos[0],
    nome: 'Servidora fictícia 1',
    matricula: '15-1',
    numeroVinculo: 1,
    admissao: '2005-03-01',
    status: 'rascunho',
    revisao,
    criadoEm: '2026-01-01T12:00:00.000Z',
    atualizadoEm: '2026-01-01T12:00:00.000Z',
    autorNome: 'Analista fictício',
    conferidoPorNome: null,
    conferidoEm: null,
    conteudo,
    resultado: calculo.resultado,
    mascarasProcesso: ['####/####'],
    pendencias: [],
    encaminhamento: null,
  });
}
export const conteudoDevolvido: ConteudoDtc = {
  periodos: [
    {
      inicio: '2021-01-01',
      fim: '2021-12-31',
      cargo: null,
      categoria: null,
      anos: [
        {
          ano: 2021,
          abrangencia: 'ano_civil',
          faltas: 2,
          ts: 0,
          pf: 0,
          ip: 0,
          outros: 0,
          pb: 0,
          pv: 0,
          licencaPremio: 0,
        },
      ],
    },
  ],
  cargos: [],
  inss: null,
  processo: null,
  confirmarInicioAjustado: false,
};
