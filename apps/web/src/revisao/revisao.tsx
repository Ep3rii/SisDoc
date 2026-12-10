import type { JSX } from 'react';
import { avisoDoTipo } from '../compartilhado/aviso-aprovacao-modelo';
import { SELOS_SITUACAO } from '../compartilhado/glossario';
import { PainelEmissao } from '../documentos/emissao';
import { ConteudoPrevia } from './dados-revisao';
import { PainelDecisao } from './painel-decisao';
import { previaDoItem } from './previa-revisao';
import { useRevisao, type PropsRevisao } from './use-revisao';

/**
 * Tela única de revisão (fatia 11; US3 cenas 1, 2, 5 e 7; FR-015 a FR-019): prévia legível à esquerda e painel de
 * decisão à direita, para DOF e DTC, encaminhada ou conferida. As ações vêm das flags do item (matriz + regra de linha);
 * o admin só consulta. Um 409 recarrega o documento pelas listas e esconde o que deixou de valer.
 */
export function Revisao(props: PropsRevisao): JSX.Element {
  const { csrf, papel, emissaoAnterior = null, onErro, onLimpar, onPendente } = props;
  const { item, indisponivel, previa, falha, proxima, aviso, titulo, rotulo, setVersao, gestos } = useRevisao(props);
  return (
    <section className="revisao" aria-labelledby="revisao-titulo">
      <p className="identificador-documento">
        Revisão · {indisponivel ? 'Indisponível' : SELOS_SITUACAO[item.situacao]}
      </p>
      <h2 id="revisao-titulo" ref={titulo} tabIndex={-1}>
        {rotulo} — {item.nome}
      </h2>
      {emissaoAnterior && (
        <section className="emissao-anterior" aria-label="Emissão anterior">
          <h3>Emissão anterior</h3>
          <PainelEmissao situacao={emissaoAnterior} onErro={onErro} onLimpar={onLimpar} />
        </section>
      )}
      {/* Região de aviso sempre montada, fora do painel remontado: o resultado da ação é anunciado uma vez. */}
      <div className="aviso-revisao" role="status">
        {aviso && <p className="aviso sucesso">{aviso}</p>}
      </div>
      <div className="revisao-corpo">
        <div className="painel-previa previa-documento">
          <p>
            Prévia sem validade oficial: usa a fonte atual, que pode ter mudado desde a conferência.
            {avisoDoTipo(item.tipo) ? ` ${avisoDoTipo(item.tipo)}` : ''}
          </p>
          <ConteudoPrevia
            falha={falha}
            tituloErro="Não foi possível carregar a prévia."
            html={previaDoItem(previa, item) ? previa.html : null}
            rotulo={rotulo}
            onTentarDeNovo={() => {
              onLimpar();
              setVersao((atual) => atual + 1);
            }}
          />
        </div>
        <PainelDecisao
          key={`${item.id}|${item.revisao}|${item.situacao}`}
          item={item}
          papel={papel}
          csrf={csrf}
          previa={previa}
          indisponivel={indisponivel}
          proxima={proxima}
          {...gestos}
          onErro={onErro}
          onLimpar={onLimpar}
          onPendente={onPendente}
        />
      </div>
    </section>
  );
}
