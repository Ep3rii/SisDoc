import type { JSX } from 'react';
import { LIMITE_DOCUMENTO } from './filtros-auditoria';
import type { ConsultaAuditoria } from './use-consulta-auditoria';

type PropsFormulario = {
  consulta: ConsultaAuditoria;
  /** Ids gerados por `useId` em `Auditoria`, que continua dona deles. */
  idLimite: string;
  idAcao: string;
  exportando: boolean;
  onExportar: () => void;
};

export function FormularioAuditoria(props: PropsFormulario): JSX.Element {
  const { consulta, idLimite, exportando } = props;
  return (
    <form
      className="filtros-lista filtros-auditoria"
      role="search"
      aria-label="Filtros da auditoria"
      onSubmit={consulta.filtrar}
    >
      <CamposAuditoria {...props} />
      <div className="acoes">
        <button type="submit">Filtrar</button>
        <button type="button" className="secundario" onClick={consulta.limpar}>
          Limpar
        </button>
        <button type="button" className="secundario" disabled={exportando} onClick={props.onExportar}>
          {exportando ? 'Exportando...' : 'Exportar CSV'}
        </button>
      </div>
      <p id={idLimite} className="dica-filtros">
        {LIMITE_DOCUMENTO} Sem usuário, documento ou matrícula, o período vai até 92 dias; a exportação vai até 10.000
        linhas.
      </p>
    </form>
  );
}

function CamposAuditoria({ consulta, idLimite, idAcao }: PropsFormulario): JSX.Element {
  const { formulario, alterar, acoes } = consulta;
  return (
    <>
      <label>
        De
        <input type="date" value={formulario.de} onChange={(evento) => alterar('de', evento.target.value)} />
      </label>
      <label>
        Até
        <input type="date" value={formulario.ate} onChange={(evento) => alterar('ate', evento.target.value)} />
      </label>
      <label>
        Usuário (matrícula)
        <input
          value={formulario.usuario}
          maxLength={40}
          autoComplete="off"
          onChange={(evento) => alterar('usuario', evento.target.value)}
        />
      </label>
      <div className="campo-filtro">
        <label htmlFor={idAcao}>Ação</label>
        <select id={idAcao} value={formulario.acao} onChange={(evento) => alterar('acao', evento.target.value)}>
          <option value="">Todas</option>
          {acoes.map(([codigo, frase]) => (
            <option key={codigo} value={codigo}>
              {frase}
            </option>
          ))}
        </select>
      </div>
      <label>
        Documento (número)
        <input
          value={formulario.documento}
          maxLength={40}
          placeholder="N° 12P/2026"
          autoComplete="off"
          aria-describedby={idLimite}
          onChange={(evento) => alterar('documento', evento.target.value)}
        />
      </label>
      <label>
        Matrícula do servidor
        <input
          value={formulario.matricula}
          maxLength={15}
          autoComplete="off"
          onChange={(evento) => alterar('matricula', evento.target.value)}
        />
      </label>
    </>
  );
}
