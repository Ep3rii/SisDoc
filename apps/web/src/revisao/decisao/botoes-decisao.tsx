import type { JSX } from 'react';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import type { ItemDocumento } from '../../documentos/item-documento';
import type { AcoesDecisao } from './use-acoes-decisao';

type Props = {
  id: string;
  rotulo: string;
  acoes: AcoesDecisao;
  proxima: ItemDocumento | null;
  revisado: boolean;
  onRevisado: (valor: boolean) => void;
};

/** Os motivos de bloqueio: um só, ligado aos dois botões, quando é o mesmo; senão, um por botão. */
function MotivosDecisao({ id, acoes }: Pick<Props, 'id' | 'acoes'>): JSX.Element {
  const { permissoes, motivoComum, motivoConferir, motivoEmitir } = acoes;
  if (motivoComum) return <MotivoBloqueio id={`${id}-motivo-comum`} motivo={motivoComum} />;
  return (
    <>
      {permissoes.podeConferir && <MotivoBloqueio id={`${id}-motivo-conferir`} motivo={motivoConferir} />}
      {permissoes.podeEmitir && <MotivoBloqueio id={`${id}-motivo-emitir`} motivo={motivoEmitir} />}
    </>
  );
}

function BotoesConferirEmitir({ id, rotulo, acoes, proxima }: Omit<Props, 'revisado' | 'onRevisado'>): JSX.Element {
  const { permissoes, ocupado, motivoComum, motivoConferir, motivoEmitir } = acoes;
  const idMotivoConferir = motivoComum ? `${id}-motivo-comum` : `${id}-motivo-conferir`;
  const idMotivoEmitir = motivoComum ? `${id}-motivo-comum` : `${id}-motivo-emitir`;
  return (
    <div className="acoes acoes-decisao">
      {permissoes.podeConferir && (
        <button
          type="button"
          disabled={motivoConferir !== null || ocupado !== null}
          aria-describedby={motivoConferir ? idMotivoConferir : undefined}
          onClick={() => void acoes.conferir()}
        >
          {ocupado === 'conferir' ? 'Conferindo...' : 'Conferir'}
        </button>
      )}
      {permissoes.podeEmitir && (
        <button
          type="button"
          className={permissoes.podeConferir ? 'secundario' : undefined}
          disabled={motivoEmitir !== null || ocupado !== null}
          aria-describedby={motivoEmitir ? idMotivoEmitir : undefined}
          onClick={() => void acoes.emitir(false)}
        >
          {ocupado === 'emitir' ? 'Emitindo...' : `Emitir ${rotulo}`}
        </button>
      )}
      {permissoes.podeEmitir && proxima && (
        <button
          type="button"
          className="secundario"
          disabled={motivoEmitir !== null || ocupado !== null}
          aria-describedby={motivoEmitir ? idMotivoEmitir : undefined}
          onClick={() => void acoes.emitir(true)}
        >
          Emitir e abrir a próxima
        </button>
      )}
    </div>
  );
}

/** "Revisei a prévia", conferir e emitir (o primário é conferir, quando há), os motivos e "Devolver ao autor". */
export function BotoesDecisao({ id, rotulo, acoes, proxima, revisado, onRevisado }: Props): JSX.Element {
  const { permissoes, ocupado } = acoes;
  return (
    <>
      {permissoes.decide && (
        <label className="marcador">
          <input
            type="checkbox"
            checked={revisado}
            disabled={ocupado !== null || !acoes.situacao.prontaPrevia}
            onChange={(evento) => onRevisado(evento.target.checked)}
          />
          Revisei a prévia
        </label>
      )}
      {permissoes.decide && <BotoesConferirEmitir id={id} rotulo={rotulo} acoes={acoes} proxima={proxima} />}
      <MotivosDecisao id={id} acoes={acoes} />
      {permissoes.podeDevolver && (
        <div className="acoes">
          <button
            type="button"
            className="secundario"
            disabled={ocupado !== null}
            onClick={() => void acoes.devolver()}
          >
            {ocupado === 'devolver' ? 'Devolvendo...' : 'Devolver ao autor'}
          </button>
        </div>
      )}
    </>
  );
}
