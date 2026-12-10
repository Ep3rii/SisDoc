import { CAMPOS_AJUSTE_CADASTRO, type AjustesCadastro } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from './datas-tabela';

type CampoCadastro = (typeof CAMPOS_AJUSTE_CADASTRO)[number];
type FonteAjustes = { nome: string; matricula: string; admissao: string | null };

/** Campos que o contrato exige como texto: vazios viram '' em vez de `null`. */
const CAMPOS_OBRIGATORIOS: readonly string[] = ['nome', 'cpf', 'matricula', 'admissao'];

function valorDigitado(campo: CampoCadastro[0], texto: string): string | null {
  return texto || (CAMPOS_OBRIGATORIOS.includes(campo) ? '' : null);
}

function semAjuste(ajustes: AjustesCadastro, campo: CampoCadastro[0]): AjustesCadastro {
  const novo = { ...ajustes };
  delete novo[campo];
  return novo;
}

type PropsCampoAjuste = {
  campo: CampoCadastro[0];
  rotulo: CampoCadastro[1];
  tipo: CampoCadastro[2];
  fonte: FonteAjustes;
  ajustes: AjustesCadastro;
  onAlterar: (valor: AjustesCadastro) => void;
};

function CampoAjuste({ campo, rotulo, tipo, fonte, ajustes, onAlterar }: PropsCampoAjuste): JSX.Element {
  const original = Reflect.get(fonte, campo) as string | null;
  const alterado = campo in ajustes;
  const valor = alterado ? ajustes[campo] : original;
  return (
    <div>
      <label>
        {rotulo}
        <input
          type={tipo}
          value={valor ?? ''}
          maxLength={campo === 'endereco' ? 500 : 200}
          onChange={(evento) => onAlterar({ ...ajustes, [campo]: valorDigitado(campo, evento.target.value) })}
        />
      </label>
      <small>
        Referência: {tipo === 'date' && original ? dataTabela(original) : (original ?? 'Não informado')}
        {alterado ? ' · Ajuste local' : ''}
      </small>
      {alterado && (
        <button type="button" className="secundario" onClick={() => onAlterar(semAjuste(ajustes, campo))}>
          Usar referência <span className="sr-only">para {rotulo}</span>
        </button>
      )}
    </div>
  );
}

export function AjustesDeclaracao({
  fonte,
  ajustes,
  onAlterar,
  bloqueado = false,
}: {
  fonte: FonteAjustes;
  ajustes: AjustesCadastro;
  onAlterar: (valor: AjustesCadastro) => void;
  bloqueado?: boolean;
}): JSX.Element {
  return (
    <section aria-label="Ajustar nesta declaração">
      <h3>Ajustar nesta declaração</h3>
      <p>Não altera o cadastro nem a fonte externa: os ajustes valem somente para esta declaração.</p>
      <fieldset disabled={bloqueado} className="dados-servidor">
        {CAMPOS_AJUSTE_CADASTRO.filter(([campo]) => campo in fonte).map(([campo, rotulo, tipo]) => (
          <CampoAjuste
            key={campo}
            campo={campo}
            rotulo={rotulo}
            tipo={tipo}
            fonte={fonte}
            ajustes={ajustes}
            onAlterar={onAlterar}
          />
        ))}
      </fieldset>
    </section>
  );
}
