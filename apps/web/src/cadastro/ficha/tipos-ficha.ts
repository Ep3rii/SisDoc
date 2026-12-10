import type { FichaServidor, TipoDtc, VinculoServidor } from '@sisdoc/contratos';
import type { AbaFicha } from '../../aplicacao/rotas';
import type { Servidor } from '../../dtc/contexto';
import type { Props, ProtecaoEdicao } from '../contexto';
import type { AbrirDocumentoServidor } from '../documentos-servidor';
import type { CopiaUltimaDof } from './use-copia-ultima-dof';
import type { EscolhaTipoDtc } from './use-escolha-tipo-dtc';

export type VinculoComMatricula = VinculoServidor & { matricula: string };

/** Cópia aberta pela aplicação: o rascunho criado abre direto, com o aviso da emissão de origem. */
export type AbrirCopia = (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string) => void;

export type PropsDetalhe = Props &
  ProtecaoEdicao & {
    pessoaId: string;
    /** Vínculo do endereço (fatia 6): escolhido ao abrir a ficha; depois, as trocas voltam ao endereço por `onVinculo`. */
    vinculoInicial: string | null;
    /** Aba do endereço (fatia 7); sem ela, Resumo. */
    aba?: AbaFicha;
    csrf: string;
    podeSalvar: boolean;
    onFechar: () => void;
    onNovaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
    /** "Nova DOF" abre a DOF nova pelo endereço próprio (`#/dofs/nova?vinculo=`, fatia 6). */
    onCalcularDof: (vinculoId: string) => void;
    /** Troca do vínculo escolhido: o endereço guarda o vínculo por replaceState, sem recarregar a ficha. */
    onVinculo: (vinculoId: string | null) => void;
    /** Troca de aba: o endereço guarda a aba por replaceState, sem remontar a tela. */
    onAba: (aba: AbaFicha) => void;
    /** Volta à lista de resultados guardada em memória, sem refazer a busca. */
    onVoltarResultados?: () => void;
    /** Abre um documento de "Documentos deste servidor" na lista do grupo (fatia 5). */
    onAbrirDocumento?: AbrirDocumentoServidor;
    /** Abre o rascunho criado por "a partir da última emitida" (fatia 7). */
    onAbrirCopia?: AbrirCopia;
  };

/** Mensagem própria para servidor sem vínculo, em vez de listas e seletores vazios. */
export const SEM_VINCULO =
  'Este servidor não tem vínculo cadastrado; não é possível calcular DOF nem preparar DTC. Avise o responsável pela importação.';
export const ESCOLHA_VINCULO = 'Escolha o vínculo.';
export const TIPOS_DTC = ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const;
/** Abas da ficha (FR-007), na ordem da spec; o id é o valor de `aba` no endereço (contracts/rotas-web.md §2). */
export const ABAS: ReadonlyArray<readonly [AbaFicha, string]> = [
  ['resumo', 'Resumo'],
  ['funcional', 'Histórico funcional'],
  ['financeiro', 'Histórico financeiro'],
  ['dependentes', 'Dependentes'],
  ['documentos', 'Documentos'],
];
/** Páginas de "Documentos deste servidor" lidas, no máximo, para achar a última DOF emitida do vínculo. */
export const PAGINAS_DOCUMENTOS = 10;
/** Grupo dos tipos da nova DTC: o mesmo id serve ao `aria-controls` e à checagem do Esc. */
export const ID_TIPOS_NOVA_DTC = 'tipos-nova-dtc-ficha';
export const ID_MOTIVO_FAIXA = 'motivo-faixa-ficha';

export function rotuloVinculo(v: VinculoComMatricula): string {
  return `Matrícula ${v.matricula} — vínculo ${v.numeroVinculo} — ${v.cargo}`;
}

/** Estado da ficha que a faixa e as abas mostram, calculado a cada render de `Detalhe`. */
export type FichaEmTela = {
  props: PropsDetalhe;
  detalhe: FichaServidor | null;
  lidoEm: Date | null;
  vinculo: string;
  vinculos: VinculoComMatricula[];
  ativo: VinculoComMatricula | undefined;
  motivo: string | null;
  escolha: EscolhaTipoDtc;
  copia: CopiaUltimaDof;
  trocarContexto: (acao: () => void) => void;
  escolherVinculo: (id: string) => void;
};
