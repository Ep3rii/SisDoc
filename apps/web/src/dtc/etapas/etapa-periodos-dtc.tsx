import {
  MAXIMO_PERIODOS_DTC,
  ROTULOS_CATEGORIA_INSS,
  type CategoriaFuncionalInss,
  type ConteudoDtc,
  type PeriodoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import type { JSX } from 'react';
import type { CampoAnual } from '../../compartilhado/glossario';
import { LegendaSiglas } from '../../compartilhado/legenda-siglas';
import { anosDoPeriodo } from '../anos-dtc';
import { periodoVazio } from '../contexto';
import { limiteDoCampo, ordinal, type BaseEtapaDtc } from './base-etapa-dtc';
import { GradePeriodo } from './grade-periodo-dtc';

/** O período alterado, com os anos refeitos pelas datas (os dias dos anos mantidos ficam). */
function comPeriodoAlterado(conteudo: ConteudoDtc, indice: number, mudanca: Partial<PeriodoDtc>): ConteudoDtc {
  const periodos = conteudo.periodos.map((periodo, posicao) => {
    if (posicao !== indice) return periodo;
    const atualizado = { ...periodo, ...mudanca };
    return { ...atualizado, anos: anosDoPeriodo(atualizado.inicio, atualizado.fim, atualizado.anos) };
  });
  return { ...conteudo, periodos };
}

/** Dias de um campo anual, inteiros entre zero e o limite do campo. */
function comAnoAlterado(
  conteudo: ConteudoDtc,
  indice: number,
  ano: number,
  campo: CampoAnual,
  valor: string,
): ConteudoDtc {
  const quantidade = Math.max(0, Math.min(limiteDoCampo(campo), Number.parseInt(valor, 10) || 0));
  return comPeriodoAlterado(conteudo, indice, {
    anos: conteudo.periodos[indice].anos.map((linha) =>
      linha.ano === ano ? { ...linha, [campo]: quantidade } : linha,
    ),
  });
}

/**
 * Etapa 2 · Períodos (fatia 12; US4): Início e Fim de cada período e a grade anual com cabeçalho agrupado (Deduções,
 * Incorporações), legenda das siglas e a coluna Ano fixa na rolagem horizontal. Mudar as datas refaz os anos sem perder
 * os dias dos anos mantidos.
 */
export function EtapaPeriodos({ id, numero, titulo, tipo, conteudo, bloqueado, alterar }: BaseEtapaDtc): JSX.Element {
  return (
    <>
      <h3 id={`${id}-titulo-periodos`} ref={titulo} tabIndex={-1}>
        {numero}. Períodos
      </h3>
      <p>
        Até {MAXIMO_PERIODOS_DTC} períodos ({conteudo.periodos.length} informado
        {conteudo.periodos.length === 1 ? '' : 's'}). A grade nasce das datas; os dias mudam os totais do rodapé e a
        prévia na hora, sem gravar.
      </p>
      <LegendaSiglas />
      <p className="nota-grade">
        Incorporações (PB, PV e Licença-prêmio) provisórias: informe os dias anuais conforme a documentação conferida.
      </p>
      {conteudo.periodos.map((periodo, indice) => (
        <PeriodoDtcFieldset
          key={indice}
          id={id}
          tipo={tipo}
          periodo={periodo}
          indice={indice}
          total={conteudo.periodos.length}
          bloqueado={bloqueado}
          onAlterarPeriodo={(mudanca) => alterar(comPeriodoAlterado(conteudo, indice, mudanca))}
          onAlterarAno={(ano, campo, valor) => alterar(comAnoAlterado(conteudo, indice, ano, campo, valor))}
          onRemover={() =>
            alterar({ ...conteudo, periodos: conteudo.periodos.filter((_, posicao) => posicao !== indice) })
          }
        />
      ))}
      {conteudo.periodos.length < MAXIMO_PERIODOS_DTC && !bloqueado && (
        <div className="acoes">
          <button
            type="button"
            className="secundario"
            onClick={() => alterar({ ...conteudo, periodos: [...conteudo.periodos, periodoVazio(tipo)] })}
          >
            Adicionar período
          </button>
        </div>
      )}
      <label className="marcador">
        <input
          type="checkbox"
          checked={conteudo.confirmarInicioAjustado}
          disabled={bloqueado}
          onChange={(evento) => alterar({ ...conteudo, confirmarInicioAjustado: evento.target.checked })}
        />
        Confirmo o ajuste do início à data de posse, se o cálculo o indicar
      </label>
    </>
  );
}

type PropsPeriodoDtc = {
  id: string;
  tipo: TipoDtc;
  periodo: PeriodoDtc;
  indice: number;
  total: number;
  bloqueado: boolean;
  onAlterarPeriodo: (mudanca: Partial<PeriodoDtc>) => void;
  onAlterarAno: (ano: number, campo: CampoAnual, valor: string) => void;
  onRemover: () => void;
};

/** Um período: datas (e, no INSS, cargo e categoria), a grade anual e a remoção quando há mais de um. */
function PeriodoDtcFieldset(props: PropsPeriodoDtc): JSX.Element {
  const { id, periodo, indice } = props;
  const sufixo = ` do ${ordinal(indice)} período`;
  return (
    <fieldset className="grupo-formulario periodo-dtc" disabled={props.bloqueado}>
      <legend>
        <strong>{ordinal(indice)} período</strong>
      </legend>
      <div className="grade-busca">
        <label>
          Início<span className="sr-only">{sufixo}</span>
          <input
            id={`${id}-p${indice}-inicio`}
            type="date"
            required
            value={periodo.inicio}
            onChange={(evento) => props.onAlterarPeriodo({ inicio: evento.target.value })}
          />
        </label>
        <label>
          Fim<span className="sr-only">{sufixo}</span>
          <input
            id={`${id}-p${indice}-fim`}
            type="date"
            required
            value={periodo.fim}
            onChange={(evento) => props.onAlterarPeriodo({ fim: evento.target.value })}
          />
        </label>
        {props.tipo === 'DTC_INSS' && (
          <CamposInssPeriodoDtc id={id} periodo={periodo} indice={indice} onAlterarPeriodo={props.onAlterarPeriodo} />
        )}
      </div>
      {periodo.anos.length > 0 ? (
        <GradePeriodo id={id} indice={indice} anos={periodo.anos} onAlterar={props.onAlterarAno} />
      ) : (
        <p className="aviso">Informe o início e o fim para montar a grade anual deste período.</p>
      )}
      {props.total > 1 && !props.bloqueado && (
        <button type="button" className="perigo" onClick={props.onRemover}>
          Remover {ordinal(indice)} período
        </button>
      )}
    </fieldset>
  );
}

/** Cargo/função e categoria funcional do período (só na DTC INSS). */
function CamposInssPeriodoDtc({
  id,
  periodo,
  indice,
  onAlterarPeriodo,
}: Pick<PropsPeriodoDtc, 'id' | 'periodo' | 'indice' | 'onAlterarPeriodo'>): JSX.Element {
  const sufixo = ` do ${ordinal(indice)} período`;
  return (
    <>
      <label>
        Cargo/função<span className="sr-only">{sufixo}</span>
        <input
          id={`${id}-p${indice}-cargo`}
          value={periodo.cargo ?? ''}
          maxLength={200}
          required
          onChange={(evento) => onAlterarPeriodo({ cargo: evento.target.value })}
        />
      </label>
      <label>
        Categoria funcional<span className="sr-only">{sufixo}</span>
        <select
          value={periodo.categoria ?? 'efetivo'}
          onChange={(evento) => onAlterarPeriodo({ categoria: evento.target.value as CategoriaFuncionalInss })}
        >
          {Object.entries(ROTULOS_CATEGORIA_INSS).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
