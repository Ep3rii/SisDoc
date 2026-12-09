import { perfilPermiteAcao, type Papel, type SituacaoEmissao } from '@sisdoc/contratos';
import { useCallback, useEffect, useRef, useState } from 'react';
import { avisoDoTipo } from '../compartilhado/aviso-aprovacao-modelo';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { SELOS_SITUACAO } from '../compartilhado/glossario';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { PainelEmissao } from '../documentos/emissao';
import { api } from '../infraestrutura/api';
import {
  carregarPrevia,
  ehConflito,
  procurarItem,
  rotuloTipo,
  type GrupoDocumento,
  type ItemDocumento,
  type PreviaRevisao,
} from './comum';
import { PainelDecisao } from './painel-decisao';

type Props = {
  item: ItemDocumento;
  grupo: GrupoDocumento;
  csrf: string;
  papel: Papel;
  /** Emissão feita por "Emitir e abrir a próxima" no documento anterior: o número e a situação do PDF ficam à vista. */
  emissaoAnterior?: SituacaoEmissao | null;
  /** Abre outro documento da lista (a próxima), com a emissão anterior. */
  onAbrir: (item: ItemDocumento, emissaoAnterior: SituacaoEmissao | null) => void;
  /** Abre o rascunho no assistente (autor do encaminhado, ou quem edita o rascunho). */
  onAbrirNoAssistente: (item: ItemDocumento) => void;
  onVoltar: (aviso?: string) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
};

/**
 * Tela única de revisão (fatia 11; US3 cenas 1, 2, 5 e 7; FR-015 a FR-019): prévia legível à esquerda e painel de
 * decisão à direita, para DOF e DTC, encaminhada ou conferida. As ações vêm das flags do item (matriz + regra de linha);
 * o admin só consulta. Um 409 recarrega o documento pelas listas e esconde o que deixou de valer.
 */
export function Revisao({
  item: inicial,
  grupo,
  csrf,
  papel,
  emissaoAnterior = null,
  onAbrir,
  onAbrirNoAssistente,
  onVoltar,
  onErro,
  onLimpar,
  onPendente,
}: Props) {
  const [item, setItem] = useState(inicial);
  const [indisponivel, setIndisponivel] = useState(false);
  const [previa, setPrevia] = useState<PreviaRevisao | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [proxima, setProxima] = useState<ItemDocumento | null>(null);
  const [aviso, setAviso] = useState('');
  const titulo = useRef<HTMLHeadingElement>(null);
  /** Uma prévia de outra revisão relê o documento uma vez; se persistir, a falha fica na tela (sem laço de recargas). */
  const recarregouPelaPrevia = useRef(false);
  /** Depois de conferir (ou de um 409), o painel é remontado e o botão acionado some: o foco volta ao título. */
  const focarAposRecarga = useRef(false);
  const ativo = useRef(true);
  const avisarErro = useRef(onErro);
  avisarErro.current = onErro;
  useEffect(() => {
    ativo.current = true;
    return () => {
      ativo.current = false;
    };
  }, []);

  // Foco no título da revisão ao abrir (glossário da auditoria, "Foco"), se nada mais estiver com o foco.
  useEffect(() => {
    const atual = document.activeElement;
    if (!atual || atual === document.body || atual.closest('aside.barra-lateral')) titulo.current?.focus();
  }, []);

  useEffect(() => {
    if (!focarAposRecarga.current) return;
    focarAposRecarga.current = false;
    const atual = document.activeElement;
    if (!atual || atual === document.body) titulo.current?.focus();
  }, [versao]);

  // Quem confere ou emite um rascunho de DOF precisa da verificação de pendências vinculada à fonte da prévia.
  const verificar = item.acoes.conferir || item.acoes.emitir;
  useEffect(() => {
    if (indisponivel) return undefined;
    let corrente = true;
    setPrevia(null);
    setFalha(null);
    carregarPrevia(item, verificar)
      .then((resultado) => {
        if (corrente) {
          recarregouPelaPrevia.current = false;
          setPrevia(resultado);
        }
      })
      .catch((erro: unknown) => {
        if (!corrente) return;
        if (ehConflito(erro) && !recarregouPelaPrevia.current) {
          recarregouPelaPrevia.current = true;
          avisarErro.current(erro);
          void recarregar();
          return;
        }
        recarregouPelaPrevia.current = false;
        setFalha(falhaDaLista(erro, avisarErro.current));
      });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a prévia acompanha o documento, a revisão e a situação
  }, [item.id, item.revisao, item.situacao, verificar, versao, indisponivel]);

  // "Emitir e abrir a próxima" (FR-019): o próximo documento da mesma aba que esta sessão pode emitir e está elegível.
  const podeEmitir = item.acoes.emitir && !indisponivel;
  useEffect(() => {
    if (!podeEmitir || !perfilPermiteAcao(papel, 'emitir')) {
      setProxima(null);
      return undefined;
    }
    let corrente = true;
    api
      .listarDocumentos({ grupo, aba: item.situacao, pagina: 1, ordem: 'atualizadoEm', direcao: 'desc', limite: 50 })
      .then((lista) => {
        if (!corrente) return;
        setProxima(
          lista.itens.find(
            (outro) => outro.id !== item.id && outro.acoes.emitir && (outro.emissao?.elegivel ?? true),
          ) ?? null,
        );
      })
      .catch(() => {
        if (corrente) setProxima(null);
      });
    return () => {
      corrente = false;
    };
  }, [podeEmitir, papel, grupo, item.id, item.situacao]);

  /** Relê o documento pelas listas (depois de conferir ou de um 409): ações e revisão novas, ou indisponível. */
  const recarregar = useCallback(async () => {
    try {
      const novo = await procurarItem(grupo, item.id, item.situacao, item.tipo === 'DOF' ? undefined : item.tipo);
      if (!ativo.current) return;
      if (novo) setItem(novo);
      else setIndisponivel(true);
      setVersao((atual) => atual + 1);
    } catch (erro) {
      if (ativo.current) avisarErro.current(erro);
    }
  }, [grupo, item.id, item.situacao, item.tipo]);

  const alterou = () => window.dispatchEvent(new Event('sisdoc:alteracao'));
  const rotulo = rotuloTipo(item.tipo);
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
          {falha !== null ? (
            <EstadoConteudo
              tipo="erro"
              titulo="Não foi possível carregar a prévia."
              detalhe={falha}
              onTentarDeNovo={() => {
                onLimpar();
                setVersao((atual) => atual + 1);
              }}
            />
          ) : previa && previa.documentoId === item.id && previa.revisao === item.revisao ? (
            <PreviaDocumento titulo={`Prévia da ${rotulo}`} html={previa.html} />
          ) : (
            <EstadoConteudo tipo="carregando" texto="Carregando a prévia..." />
          )}
        </div>
        <PainelDecisao
          key={`${item.id}|${item.revisao}|${item.situacao}`}
          item={item}
          papel={papel}
          csrf={csrf}
          previa={previa}
          indisponivel={indisponivel}
          proxima={proxima}
          onConferido={() => {
            setAviso(`${rotulo} conferida. Ela segue para emissão em Conferidas.`);
            alterou();
            focarAposRecarga.current = true;
            void recarregar();
          }}
          onEmitido={(situacao, abrirProxima) => {
            alterou();
            setAviso('');
            if (!abrirProxima || !proxima) return false;
            onAbrir(proxima, situacao);
            return true;
          }}
          onDevolvido={(mensagem) => {
            alterou();
            onVoltar(mensagem);
          }}
          onConflito={() => {
            setAviso('');
            focarAposRecarga.current = true;
            void recarregar();
          }}
          onAbrirProxima={() => {
            if (proxima) onAbrir(proxima, null);
          }}
          onAbrirNoAssistente={() => onAbrirNoAssistente(item)}
          onVoltar={() => onVoltar()}
          onErro={onErro}
          onLimpar={onLimpar}
          onPendente={onPendente}
        />
      </div>
    </section>
  );
}
