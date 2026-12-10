import { MAXIMO_CARGOS_COMISSIONADOS, type CargoComissionado } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { cargoVazio, textoOuNulo } from '../contexto';
import { ordinal, type BaseEtapaDtc } from './base-etapa-dtc';

/** Etapa 3 do Comissionado · Cargos: até 3 cargos em comissão, com nomeação e, quando houver, exoneração. */
export function EtapaCargos({ id, numero, titulo, conteudo, bloqueado, alterar }: BaseEtapaDtc): JSX.Element {
  const alterarCargo = (indice: number, mudanca: Partial<CargoComissionado>): void =>
    alterar({
      ...conteudo,
      cargos: conteudo.cargos.map((cargo, posicao) => (posicao === indice ? { ...cargo, ...mudanca } : cargo)),
    });
  return (
    <>
      <h3 id={`${id}-titulo-cargos`} ref={titulo} tabIndex={-1}>
        {numero}. Cargos
      </h3>
      <p>
        Até {MAXIMO_CARGOS_COMISSIONADOS} cargos em comissão. Exoneração, publicação e encerramento vão juntos, ou
        nenhum deles.
      </p>
      {conteudo.cargos.map((cargo, indice) => (
        <CargoComissionadoFieldset
          key={indice}
          id={id}
          cargo={cargo}
          indice={indice}
          total={conteudo.cargos.length}
          bloqueado={bloqueado}
          onAlterar={(mudanca) => alterarCargo(indice, mudanca)}
          onRemover={() => alterar({ ...conteudo, cargos: conteudo.cargos.filter((_, posicao) => posicao !== indice) })}
        />
      ))}
      {conteudo.cargos.length < MAXIMO_CARGOS_COMISSIONADOS && !bloqueado && (
        <div className="acoes">
          <button
            type="button"
            className="secundario"
            onClick={() => alterar({ ...conteudo, cargos: [...conteudo.cargos, cargoVazio()] })}
          >
            Adicionar cargo
          </button>
        </div>
      )}
    </>
  );
}

/** Um cargo em comissão: nomeação, entrada em exercício e, quando houver, exoneração e encerramento. */
function CargoComissionadoFieldset({
  id,
  cargo,
  indice,
  total,
  bloqueado,
  onAlterar,
  onRemover,
}: {
  id: string;
  cargo: CargoComissionado;
  indice: number;
  total: number;
  bloqueado: boolean;
  onAlterar: (mudanca: Partial<CargoComissionado>) => void;
  onRemover: () => void;
}): JSX.Element {
  return (
    <fieldset className="grupo-formulario" disabled={bloqueado}>
      <legend>
        <strong>{ordinal(indice)} cargo em comissão</strong>
      </legend>
      <label>
        Cargo em comissão
        <input
          id={`${id}-c${indice}-cargo`}
          required
          maxLength={200}
          value={cargo.cargo}
          onChange={(evento) => onAlterar({ cargo: evento.target.value })}
        />
      </label>
      <div className="grade-busca">
        <NomeacaoCargoDtc cargo={cargo} onAlterar={onAlterar} />
        <ExoneracaoCargoDtc id={id} cargo={cargo} indice={indice} onAlterar={onAlterar} />
      </div>
      {total > 1 && !bloqueado && (
        <button type="button" className="perigo" onClick={onRemover}>
          Remover {ordinal(indice)} cargo
        </button>
      )}
    </fieldset>
  );
}

/** Decreto e publicação da nomeação e a entrada em exercício (obrigatórios). */
function NomeacaoCargoDtc({
  cargo,
  onAlterar,
}: {
  cargo: CargoComissionado;
  onAlterar: (mudanca: Partial<CargoComissionado>) => void;
}): JSX.Element {
  return (
    <>
      <label>
        Decreto de nomeação
        <input
          required
          maxLength={200}
          value={cargo.decretoNomeacao}
          onChange={(evento) => onAlterar({ decretoNomeacao: evento.target.value })}
        />
      </label>
      <label>
        Publicação da nomeação
        <input
          required
          maxLength={200}
          value={cargo.publicacaoNomeacao}
          onChange={(evento) => onAlterar({ publicacaoNomeacao: evento.target.value })}
        />
      </label>
      <label>
        Entrada em exercício
        <input
          type="date"
          required
          value={cargo.dataEntradaExercicio}
          onChange={(evento) => onAlterar({ dataEntradaExercicio: evento.target.value })}
        />
      </label>
    </>
  );
}

/** Decreto e publicação da exoneração e o encerramento: vão juntos, ou nenhum deles. */
function ExoneracaoCargoDtc({
  id,
  cargo,
  indice,
  onAlterar,
}: {
  id: string;
  cargo: CargoComissionado;
  indice: number;
  onAlterar: (mudanca: Partial<CargoComissionado>) => void;
}): JSX.Element {
  return (
    <>
      <label>
        Decreto de exoneração
        <input
          id={`${id}-c${indice}-exoneracao`}
          maxLength={200}
          value={cargo.decretoExoneracao ?? ''}
          onChange={(evento) => onAlterar({ decretoExoneracao: textoOuNulo(evento.target.value) })}
        />
      </label>
      <label>
        Publicação da exoneração
        <input
          maxLength={200}
          value={cargo.publicacaoExoneracao ?? ''}
          onChange={(evento) => onAlterar({ publicacaoExoneracao: textoOuNulo(evento.target.value) })}
        />
      </label>
      <label>
        Encerramento/afastamento
        <input
          type="date"
          value={cargo.dataEncerramento ?? ''}
          onChange={(evento) => onAlterar({ dataEncerramento: textoOuNulo(evento.target.value) })}
        />
      </label>
    </>
  );
}
