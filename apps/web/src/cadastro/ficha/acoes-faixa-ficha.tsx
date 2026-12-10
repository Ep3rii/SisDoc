import { ROTULOS_DTC, type FichaServidor } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import {
  ID_MOTIVO_FAIXA,
  ID_TIPOS_NOVA_DTC,
  rotuloVinculo,
  TIPOS_DTC,
  type FichaEmTela,
  type VinculoComMatricula,
} from './tipos-ficha';

type PropsAcoes = { ficha: FichaEmTela };

/** Seletor de vínculo e, conforme o perfil, as ações de novo documento ou o aviso de só consulta. */
export function AcoesFaixaFicha({ ficha }: PropsAcoes): JSX.Element {
  const { vinculo, vinculos, ativo, escolherVinculo } = ficha;
  return (
    <div className="faixa-acoes">
      <label className="faixa-vinculo">
        Vínculo
        <select value={vinculo} onChange={(evento) => escolherVinculo(evento.target.value)}>
          {(vinculos.length > 1 || !ativo) && <option value="">Escolha o vínculo</option>}
          {vinculos.map((item) => (
            <option key={item.id} value={item.id}>
              {rotuloVinculo(item)}
            </option>
          ))}
        </select>
      </label>
      {ficha.props.podeSalvar ? (
        <BotoesNovoDocumento ficha={ficha} />
      ) : (
        <p className="faixa-perfil">Seu perfil consulta a ficha e os documentos, mas não cria documentos.</p>
      )}
    </div>
  );
}

function BotoesNovoDocumento({ ficha }: PropsAcoes): JSX.Element {
  const { ativo, motivo, escolha, copia, trocarContexto } = ficha;
  const { onLimpar, onCalcularDof } = ficha.props;
  const descricao = motivo ? ID_MOTIVO_FAIXA : undefined;
  return (
    <>
      <button
        type="button"
        disabled={!ativo}
        aria-describedby={descricao}
        onClick={() => {
          if (ativo)
            trocarContexto(() => {
              onLimpar();
              onCalcularDof(ativo.id);
            });
        }}
      >
        Nova DOF
      </button>
      <button
        type="button"
        ref={escolha.botaoNovaDtc}
        className="secundario"
        disabled={!ativo}
        aria-expanded={escolha.escolhendoTipo}
        aria-controls={ID_TIPOS_NOVA_DTC}
        aria-describedby={descricao}
        onClick={() => escolha.setEscolhendoTipo((atual) => !atual)}
      >
        Nova DTC <span aria-hidden="true">▾</span>
      </button>
      <button
        type="button"
        className="secundario"
        disabled={!ativo || copia.copiando}
        aria-describedby={descricao}
        onClick={() => void copia.copiarUltima(ativo)}
      >
        Nova DOF a partir da última emitida
      </button>
      <MotivoBloqueio id={ID_MOTIVO_FAIXA} motivo={motivo} />
    </>
  );
}

/** Grupo com um botão por tipo de DTC; abre o assistente com o servidor e o vínculo da faixa. */
export function TiposNovaDtc({
  ficha,
  ativo,
  detalhe,
}: PropsAcoes & { ativo: VinculoComMatricula; detalhe: FichaServidor }): JSX.Element {
  const { pessoaId, onNovaDtc } = ficha.props;
  return (
    <div id={ID_TIPOS_NOVA_DTC} className="acoes faixa-tipos" role="group" aria-label="Tipo da nova DTC">
      {TIPOS_DTC.map((tipo) => (
        <button
          type="button"
          className="secundario"
          key={tipo}
          onClick={() =>
            ficha.trocarContexto(() =>
              onNovaDtc(tipo, {
                pessoaId,
                vinculoId: ativo.id,
                nome: detalhe.pessoa.nome,
                matricula: ativo.matricula,
              }),
            )
          }
        >{`Nova ${ROTULOS_DTC[tipo]}`}</button>
      ))}
    </div>
  );
}
