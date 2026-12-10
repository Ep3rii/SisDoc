import type { AjustesCadastro, AnoCalculo, RascunhoDof } from '@sisdoc/contratos';
import { useState, type Dispatch, type SetStateAction } from 'react';
import type { ValoresAno } from '../contexto-editor-dof';
import { valoresDe } from './comparacao-dof';

type Definir<T> = Dispatch<SetStateAction<T>>;

export type LancamentosDof = {
  ajustesCadastro: AjustesCadastro;
  setAjustesCadastro: Definir<AjustesCadastro>;
  inicio: string;
  setInicio: Definir<string>;
  fim: string;
  setFim: Definir<string>;
  valores: Record<number, ValoresAno>;
  setValores: Definir<Record<number, ValoresAno>>;
  abrangencias: Record<number, AnoCalculo['abrangencia']>;
  setAbrangencias: Definir<Record<number, AnoCalculo['abrangencia']>>;
  anteriorTs: string;
  setAnteriorTs: Definir<string>;
  anteriorPf: string;
  setAnteriorPf: Definir<string>;
  origemAnterior: string;
  setOrigemAnterior: Definir<string>;
  /** Células vazias que o operador mandou tratar como zero (FR-012): vale só para essas células. */
  vaziosConfirmados: ReadonlySet<string>;
  setVaziosConfirmados: Definir<ReadonlySet<string>>;
  /** O operador tentou avançar ou salvar com vazios: as células ficam destacadas. */
  destacarVazios: boolean;
  setDestacarVazios: Definir<boolean>;
};

/** O que o operador lança na etapa Lançamentos, a partir do rascunho aberto (ou da admissão, na DOF nova). */
export function useLancamentosDof(rascunhoInicial: RascunhoDof | undefined, admissao: string | null): LancamentosDof {
  const entrada = rascunhoInicial?.entrada;
  const [ajustesCadastro, setAjustesCadastro] = useState<AjustesCadastro>(entrada?.ajustesCadastro ?? {});
  const [inicio, setInicio] = useState(entrada?.inicio ?? admissao ?? '');
  const [fim, setFim] = useState(entrada?.fim ?? '');
  const [valores, setValores] = useState<Record<number, ValoresAno>>(() => valoresDe(entrada));
  const [abrangencias, setAbrangencias] = useState<Record<number, AnoCalculo['abrangencia']>>(() =>
    Object.fromEntries((entrada?.anos ?? []).map((ano) => [ano.ano, ano.abrangencia])),
  );
  const [anteriorTs, setAnteriorTs] = useState(entrada?.acumuladoAnterior?.ts.toString() ?? '');
  const [anteriorPf, setAnteriorPf] = useState(entrada?.acumuladoAnterior?.pf.toString() ?? '');
  const [origemAnterior, setOrigemAnterior] = useState(entrada?.acumuladoAnterior?.origem ?? '');
  const [vaziosConfirmados, setVaziosConfirmados] = useState<ReadonlySet<string>>(new Set());
  const [destacarVazios, setDestacarVazios] = useState(false);
  return {
    ajustesCadastro,
    setAjustesCadastro,
    inicio,
    setInicio,
    fim,
    setFim,
    valores,
    setValores,
    abrangencias,
    setAbrangencias,
    anteriorTs,
    setAnteriorTs,
    anteriorPf,
    setAnteriorPf,
    origemAnterior,
    setOrigemAnterior,
    vaziosConfirmados,
    setVaziosConfirmados,
    destacarVazios,
    setDestacarVazios,
  };
}
