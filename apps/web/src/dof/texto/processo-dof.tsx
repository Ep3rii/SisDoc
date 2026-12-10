import { processoCorrespondeMascara } from '@sisdoc/contratos';
import type { JSX } from 'react';

type Props = {
  id: string;
  processo: string;
  remover: boolean;
  /** Processo gravado no rascunho (`null` sem rascunho ou sem processo). */
  salvo: string | null;
  /** Máscaras da instalação; `null` antes do primeiro salvamento (a API confere ao salvar). */
  mascaras: string[] | null;
  somenteLeitura: boolean;
  onAlterar: (processo: string, remover: boolean) => void;
};

/**
 * Número do processo na etapa "Texto e processo" (fatia 10): sem botão nem motivo próprios. A alteração entra na
 * gravação única do assistente, com o motivo único da gravação (FR-010, FR-011).
 */
export function ProcessoDof({ id, processo, remover, salvo, mascaras, somenteLeitura, onAlterar }: Props): JSX.Element {
  const numero = processo.trim().toUpperCase();
  const foraDaMascara =
    !remover &&
    numero !== '' &&
    mascaras !== null &&
    mascaras.length > 0 &&
    !mascaras.some((mascara) => processoCorrespondeMascara(numero, mascara));
  return (
    <section className="separado" aria-labelledby={`${id}-processo-titulo`}>
      <h4 id={`${id}-processo-titulo`}>Processo</h4>
      {mascaras === null ? (
        <p>O número é conferido com as máscaras configuradas ao salvar.</p>
      ) : mascaras.length ? (
        <p>
          Máscaras configuradas: {mascaras.join(', ')}. # representa um dígito, @ uma letra e * uma letra ou dígito.
        </p>
      ) : (
        <p className="aviso erro">
          Nenhuma máscara de processo está configurada. Solicite a configuração ao administrador.
          {!somenteLeitura && salvo && ' Um processo salvo ainda pode ser removido com confirmação.'}
        </p>
      )}
      <fieldset disabled={somenteLeitura}>
        <label>
          Número do processo
          <input
            id={`${id}-processo`}
            value={processo}
            maxLength={100}
            disabled={remover || mascaras?.length === 0}
            aria-invalid={foraDaMascara || undefined}
            aria-describedby={foraDaMascara ? `${id}-processo-erro` : undefined}
            onChange={(evento) => onAlterar(evento.target.value, remover)}
          />
        </label>
        {foraDaMascara && (
          <p className="aviso erro" id={`${id}-processo-erro`}>
            O número não corresponde às máscaras configuradas.
          </p>
        )}
        {salvo && (
          <label className="marcador">
            <input
              type="checkbox"
              checked={remover}
              onChange={(evento) => onAlterar(evento.target.checked ? '' : salvo, evento.target.checked)}
            />
            Confirmo a remoção do número de processo.
          </label>
        )}
      </fieldset>
    </section>
  );
}
