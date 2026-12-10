import type { SituacaoSincronizacao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { agenda } from './consulta-sincronizacao';

export type TipoAtualizacao = 'completa' | 'incremental';

type PropsPainel = {
  situacao: SituacaoSincronizacao;
  enviando: boolean;
  /** Último resultado já nos termos do glossário (traduzido por quem chama), ou "—". */
  resultadoTraduzido: string;
  onIniciar: (tipo: TipoAtualizacao) => void;
  onAtualizar: () => void;
};

/**
 * Motivo dos botões bloqueados, em texto ao lado deles (FR-032). Sem configuração, o aviso acima já explica;
 * com uma atualização em andamento, o motivo aparece junto dos botões; nada durante o envio.
 */
export function motivoDaAtualizacao(situacao: SituacaoSincronizacao, enviando: boolean): string | null {
  if (!situacao.configurada || enviando) return null;
  return situacao.emAndamento ? 'Há uma atualização em andamento; aguarde e recarregue a situação.' : null;
}

export function descricaoDaAtualizacao(situacao: SituacaoSincronizacao, motivo: string | null): string | undefined {
  if (!situacao.configurada) return 'aviso-pull-nao-configurado';
  return motivo ? 'motivo-atualizar' : undefined;
}

export function PainelAtualizacao(props: PropsPainel): JSX.Element {
  const { situacao } = props;
  return (
    <div className="painel">
      {!situacao.configurada ? (
        <p className="aviso atraso" id="aviso-pull-nao-configurado">
          A atualização automática não está configurada. Preencha o bloco <code>sincronizacao</code> da configuração
          externa e reinicie o serviço. A importação por arquivo continua funcionando.
        </p>
      ) : (
        <DadosAtualizacao situacao={situacao} resultadoTraduzido={props.resultadoTraduzido} />
      )}
      <AcoesAtualizacao {...props} />
    </div>
  );
}

function DadosAtualizacao({
  situacao,
  resultadoTraduzido,
}: Pick<PropsPainel, 'situacao' | 'resultadoTraduzido'>): JSX.Element {
  return (
    <dl>
      <dt>Agenda</dt>
      <dd>Atualização {agenda(situacao)}</dd>
      <dt>Próxima prevista</dt>
      <dd>{dataTabela(situacao.proximoPrevistoEm)}</dd>
      <dt>Última atualização concluída</dt>
      <dd>
        {dataTabela(situacao.ultimoSucessoEm)}
        {situacao.avisoAtraso && <span className="etiqueta"> · atrasada</span>}
      </dd>
      <dt>Última tentativa</dt>
      <dd>
        {dataTabela(situacao.ultimaTentativaEm)}
        {situacao.emAndamento && <span className="etiqueta"> · em andamento</span>}
      </dd>
      <dt>Resultado</dt>
      <dd>{resultadoTraduzido}</dd>
      <dt>Falhas seguidas</dt>
      <dd>
        {situacao.falhasConsecutivas}
        {situacao.suspensoAte && <span className="etiqueta"> · suspensa até {dataTabela(situacao.suspensoAte)}</span>}
      </dd>
    </dl>
  );
}

function AcoesAtualizacao({ situacao, enviando, onIniciar, onAtualizar }: PropsPainel): JSX.Element {
  const motivoAtualizar = motivoDaAtualizacao(situacao, enviando);
  const descricaoAtualizar = descricaoDaAtualizacao(situacao, motivoAtualizar);
  return (
    <div className="acoes">
      <button
        type="button"
        disabled={enviando || !situacao.configurada || situacao.emAndamento}
        aria-describedby={descricaoAtualizar}
        onClick={() => onIniciar('incremental')}
      >
        Atualizar agora
      </button>
      <button
        type="button"
        className="secundario"
        disabled={enviando || !situacao.configurada || situacao.emAndamento}
        aria-describedby={descricaoAtualizar}
        onClick={() => onIniciar('completa')}
      >
        Atualizar e conferir ausências
      </button>
      <MotivoBloqueio id="motivo-atualizar" motivo={motivoAtualizar} />
      <button type="button" className="secundario" onClick={onAtualizar}>
        Recarregar situação
      </button>
    </div>
  );
}
