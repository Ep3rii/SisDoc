import { SIGLAS_TABELA } from './glossario';

/** Legenda visível das siglas da tabela anual, na mesma grafia para DOF e DTC (glossário; auditoria, achado 9). */
export function LegendaSiglas() {
  return (
    <section className="legenda-siglas" aria-label="Legenda das siglas">
      <dl>
        {SIGLAS_TABELA.map(([sigla, significado]) => (
          <div key={sigla}>
            <dt>{sigla}</dt>
            <dd>{significado}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
