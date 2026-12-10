import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { SEM_FILTRO_PROPRIAS, type Formulario, type TipoFiltro } from './filtros-emitidos';
import type { BuscaEmitidos } from './use-busca-emitidos';

type Props = {
  busca: BuscaEmitidos;
  podeTodos: boolean;
  /** Prefixo dos ids dos campos de seleção (o `useId` fica na tela). */
  idCampo: string;
  idErroNumero: string;
};

function CamposTextoEmitidos({ busca, idCampo, idErroNumero }: Omit<Props, 'podeTodos'>): JSX.Element {
  const { formulario, alterar, erroNumero } = busca;
  return (
    <>
      <label>
        Número
        <input
          name="numero"
          value={formulario.numero}
          maxLength={20}
          placeholder="N° 12P/2026"
          autoComplete="off"
          aria-invalid={erroNumero ? true : undefined}
          aria-describedby={erroNumero ? idErroNumero : undefined}
          onChange={(evento) => alterar('numero', evento.target.value)}
        />
      </label>
      <label>
        Nome, CPF ou matrícula
        <input
          name="q"
          value={formulario.q}
          maxLength={200}
          autoComplete="off"
          onChange={(evento) => alterar('q', evento.target.value)}
        />
      </label>
      <div className="campo-filtro">
        <label htmlFor={`${idCampo}-busca`}>Buscar por</label>
        <select
          id={`${idCampo}-busca`}
          value={formulario.tipoBusca}
          onChange={(evento) => alterar('tipoBusca', evento.target.value as Formulario['tipoBusca'])}
        >
          <option value="">Nome, CPF ou matrícula</option>
          <option value="nome">Só nome</option>
          <option value="cpf">Só CPF</option>
          <option value="matricula">Só matrícula</option>
        </select>
      </div>
    </>
  );
}

function CampoEscopoEmitidos({ busca, idCampo }: Pick<Props, 'busca' | 'idCampo'>): JSX.Element {
  return (
    <div className="campo-filtro">
      <label htmlFor={`${idCampo}-escopo`}>Escopo</label>
      <select
        id={`${idCampo}-escopo`}
        value={busca.formulario.escopo}
        onChange={(evento) => busca.alterar('escopo', evento.target.value === 'proprio' ? 'proprio' : 'todos')}
      >
        <option value="todos">Todas as emissões</option>
        <option value="proprio">Só as minhas</option>
      </select>
    </div>
  );
}

function CamposClassificacaoEmitidos({ busca, podeTodos, idCampo }: Omit<Props, 'idErroNumero'>): JSX.Element {
  const { formulario, alterar } = busca;
  return (
    <>
      <div className="campo-filtro">
        <label htmlFor={`${idCampo}-tipo`}>Tipo</label>
        <select
          id={`${idCampo}-tipo`}
          value={formulario.tipo}
          onChange={(evento) => alterar('tipo', evento.target.value as TipoFiltro)}
        >
          <option value="">Todos</option>
          <option value="DOF">DOF</option>
          <option value="DTC">DTCs (todas)</option>
          {(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const).map((tipo) => (
            <option key={tipo} value={tipo}>
              {ROTULOS_DTC[tipo]}
            </option>
          ))}
        </select>
      </div>
      <div className="campo-filtro">
        <label htmlFor={`${idCampo}-situacao`}>Situação</label>
        <select
          id={`${idCampo}-situacao`}
          value={formulario.situacao}
          onChange={(evento) => alterar('situacao', evento.target.value as Formulario['situacao'])}
        >
          <option value="">Todas</option>
          <option value="emitido">Emitidas</option>
          <option value="cancelado">Canceladas</option>
        </select>
      </div>
      <label>
        Emitida de
        <input type="date" value={formulario.de} onChange={(evento) => alterar('de', evento.target.value)} />
      </label>
      <label>
        até
        <input type="date" value={formulario.ate} onChange={(evento) => alterar('ate', evento.target.value)} />
      </label>
      {podeTodos && <CampoEscopoEmitidos busca={busca} idCampo={idCampo} />}
    </>
  );
}

/** Busca de Documentos emitidos: número, termo, tipo, situação, período e, para quem vê todas, o escopo. */
export function FormularioBuscaEmitidos(props: Props): JSX.Element {
  const { busca, podeTodos, idErroNumero } = props;
  const semFiltroProprias = podeTodos && busca.formulario.escopo === 'todos' && busca.aplicada.escopo === 'proprio';
  return (
    <form
      className="filtros-lista filtros-emitidos"
      role="search"
      aria-label="Busca de documentos emitidos"
      onSubmit={busca.buscar}
    >
      <CamposTextoEmitidos busca={busca} idCampo={props.idCampo} idErroNumero={idErroNumero} />
      <CamposClassificacaoEmitidos busca={busca} podeTodos={podeTodos} idCampo={props.idCampo} />
      <div className="acoes">
        <button type="submit">Buscar</button>
        <button type="button" className="secundario" onClick={busca.limparFiltros}>
          Limpar
        </button>
      </div>
      {busca.erroNumero && (
        <p id={idErroNumero} className="aviso erro" role="alert">
          {busca.erroNumero}
        </p>
      )}
      {semFiltroProprias && <p className="dica-filtros">{SEM_FILTRO_PROPRIAS}</p>}
    </form>
  );
}
