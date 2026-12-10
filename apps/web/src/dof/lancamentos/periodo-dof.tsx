import type { JSX } from 'react';
import { AjustesDeclaracao } from '../../compartilhado/ajustes-declaracao';
import { dataTabela } from '../../compartilhado/datas-tabela';
import type { EditorDof } from '../use-editor-dof';

type Props = { e: EditorDof; bloqueado: boolean };

/** Dados do servidor recolhidos, com os ajustes desta declaração (não mudam o cadastro de origem). */
export function DadosServidorDof({ e, bloqueado }: Props): JSX.Element {
  return (
    <details className="orientacoes-dof">
      <summary>Dados do servidor · Ajustar nesta declaração</summary>
      <AjustesDeclaracao
        fonte={e.fonteReferencia}
        ajustes={e.ajustesCadastro}
        onAlterar={e.alterarCadastro}
        bloqueado={bloqueado}
      />
      {!e.referencia && <p role="status">Carregando referência cadastral completa...</p>}
    </details>
  );
}

/** Datas do período e, quando o cálculo pede, o acumulado anterior com a origem. */
export function PeriodoDof({ e, bloqueado }: Props): JSX.Element {
  return (
    <fieldset disabled={bloqueado}>
      <div className="grade">
        <label>
          Início do período
          <input type="date" value={e.inicio} required onChange={(evento) => e.setInicio(evento.target.value)} />
        </label>
        <label>
          Fim do período
          <input
            id={`${e.id}-fim`}
            type="date"
            value={e.fim}
            required
            onChange={(evento) => e.setFim(evento.target.value)}
          />
        </label>
      </div>
      {e.admissaoAtual && e.inicio && e.inicio < e.admissaoAtual && (
        <p className="aviso">
          O início será ajustado à admissão ({dataTabela(e.admissaoAtual)}); confirme o ajuste na etapa Concluir.
        </p>
      )}
      {e.acumuladoNecessario && <AcumuladoAnteriorDof e={e} />}
    </fieldset>
  );
}

function AcumuladoAnteriorDof({ e }: { e: EditorDof }): JSX.Element {
  return (
    <div className="grade separado">
      <label>
        T/S acumulado antes do período
        <input
          type="number"
          min="0"
          step="1"
          required
          value={e.anteriorTs}
          onChange={(evento) => e.setAnteriorTs(evento.target.value)}
        />
      </label>
      <label>
        P/F acumulado antes do período
        <input
          type="number"
          min="0"
          step="1"
          required
          value={e.anteriorPf}
          onChange={(evento) => e.setAnteriorPf(evento.target.value)}
        />
      </label>
      <label>
        Origem do acumulado anterior
        <input required value={e.origemAnterior} onChange={(evento) => e.setOrigemAnterior(evento.target.value)} />
      </label>
    </div>
  );
}
