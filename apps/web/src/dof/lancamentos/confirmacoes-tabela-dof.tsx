import type { JSX } from 'react';
import type { EditorDof } from '../use-editor-dof';

type Props = { e: EditorDof; bloqueado: boolean };

/** Campos vazios só viram zero com a confirmação explícita (FR-012); destacados depois de tentar avançar. */
export function ConfirmacaoVaziosDof({ e, bloqueado }: Props): JSX.Element | null {
  const totalVazios = e.vazios.length;
  if (totalVazios === 0) return null;
  const vaziosTodosConfirmados = e.vaziosPendentes.length === 0;
  const destacados = e.destacarVazios && e.vaziosPendentes.length;
  return (
    <div className={`separado${destacados ? ' aviso erro' : ''}`}>
      <p id={`${e.id}-vazios-texto`} role={destacados ? 'alert' : undefined}>
        {totalVazios} campo(s) vazio(s) na tabela
        {destacados ? ', destacados' : ''}. Nada é preenchido sozinho: preencha os valores ou marque a confirmação
        abaixo.
      </p>
      <label className="marcador">
        <input
          id={`${e.id}-vazios`}
          type="checkbox"
          checked={vaziosTodosConfirmados}
          disabled={bloqueado}
          aria-describedby={`${e.id}-vazios-texto`}
          onChange={(evento) => e.confirmarVazios(evento.target.checked)}
        />
        Tratar estes {totalVazios} campos vazios como zero
      </label>
    </div>
  );
}

/** Anos que saem do período alterado: a remoção do rascunho anterior pede confirmação. */
export function RemocaoAnosDof({ e, bloqueado }: Props): JSX.Element | null {
  if (e.anosExcluidos.length === 0 || !e.calculoAlterado) return null;
  return (
    <div className="separado">
      <p className="aviso erro">
        Salvar removerá {e.anosExcluidos.length} ano(s) do rascunho anterior: {e.anosExcluidos.join(', ')}. Os valores
        anteriores permanecerão no registro de ajustes.
      </p>
      <label className="marcador">
        <input
          id={`${e.id}-remocao`}
          type="checkbox"
          checked={e.confirmouRemocao}
          disabled={bloqueado}
          onChange={(evento) => e.setConfirmouRemocao(evento.target.checked)}
        />
        Confirmo a remoção desses anos do rascunho.
      </label>
    </div>
  );
}

/** Avisos do cálculo local e o erro que impede a prévia (este só depois de resolvidos os vazios). */
export function AvisosCalculoDof({ e }: { e: EditorDof }): JSX.Element {
  return (
    <>
      {e.previaLocal.resultado && e.previaLocal.resultado.avisos.length > 0 && (
        <ul className="avisos-calculo">
          {e.previaLocal.resultado.avisos.map((aviso, indice) => (
            <li key={`${aviso.codigo}-${indice}`}>{aviso.mensagem}</li>
          ))}
        </ul>
      )}
      {e.previaLocal.erro && e.vaziosPendentes.length === 0 && (
        <p className="aviso erro" role="status">
          {e.previaLocal.erro}
        </p>
      )}
    </>
  );
}
