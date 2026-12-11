import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type JSX, type RefObject } from 'react';
import { AbasEtapas } from '../compartilhado/abas-etapas';
import { useAlturaRodape } from '../compartilhado/altura-rodape';
import { NOME_DOF } from '../compartilhado/glossario';
import { PainelPreviaAssistente } from '../compartilhado/previa-assistente';
import { PainelEmissao } from '../documentos/emissao';
import { AvisosRascunhoDof } from './assistente/avisos-rascunho-dof';
import { useFocoAssistenteDof, type TitulosEtapasDof } from './assistente/foco-assistente-dof';
import { PaineisEtapasDof } from './assistente/paineis-etapas-dof';
import { RodapeAssistenteDof } from './assistente/rodape-assistente-dof';
import { ETAPAS_ASSISTENTE, type Props } from './contexto-editor-dof';
import { useEditorDof, type EditorDof } from './use-editor-dof';

type Titulo = RefObject<HTMLHeadingElement | null>;

/**
 * Assistente da DOF em 3 etapas (fatia 10; US2; FR-010 a FR-014): Lançamentos, Texto e processo e Concluir, com uma
 * gravação única (botão ou Ctrl+S) e no máximo um motivo, indicador de alterações não salvas, totais ao vivo no rodapé
 * de uma linha e prévia recolhível. Trocar de etapa não grava nada; a etapa vai ao endereço por replaceState.
 */
export function AssistenteDof(props: Props): JSX.Element {
  const e = useEditorDof(props);
  const [emitida, setEmitida] = useState<SituacaoEmissao | null>(null);
  const [previaRecolhida, setPreviaRecolhida] = useState(false);
  const rodape = useRef<HTMLElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const titulos = {
    lancamentos: useRef<HTMLHeadingElement>(null),
    texto: useRef<HTMLHeadingElement>(null),
    concluir: useRef<HTMLHeadingElement>(null),
  };
  useFocoAssistenteDof(props.focarTitulo, e, titulo, titulos);
  // A altura do rodapé é medida antes do foco no título da DOF emitida: os dois dependem da emissão, nessa ordem.
  useAlturaRodape(rodape, emitida);
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (emitida) tituloEmitida.current?.focus();
  }, [emitida]);

  if (emitida) {
    return (
      <DofEmitida
        e={e}
        situacao={emitida}
        titulo={tituloEmitida}
        onFechar={() => {
          props.onPendente(false);
          props.onFechar();
        }}
      />
    );
  }
  return (
    <section
      className={`estudio-dof assistente-dof${previaRecolhida ? ' previa-recolhida' : ''}`}
      aria-labelledby="calculo-dof-titulo"
    >
      <div className="area-dof">
        <EditorEtapasDof
          e={e}
          props={props}
          titulo={titulo}
          titulos={titulos}
          onEmitido={(situacao) => {
            props.onPendente(false);
            setEmitida(situacao);
          }}
        />
        <PainelPreviaAssistente
          titulo="Prévia provisória da DOF"
          html={e.html}
          rodape={rodape}
          recolhida={previaRecolhida}
          onRecolher={setPreviaRecolhida}
          aviso={e.previaLocal.erro}
        />
      </div>
      <RodapeAssistenteDof e={e} rodape={rodape} />
    </section>
  );
}

/** Coluna do editor: cabeçalho, situação do rascunho, abas e os painéis das 3 etapas. */
function EditorEtapasDof({
  e,
  props,
  titulo,
  titulos,
  onEmitido,
}: {
  e: EditorDof;
  props: Props;
  titulo: Titulo;
  titulos: TitulosEtapasDof;
  onEmitido: (situacao: SituacaoEmissao) => void;
}): JSX.Element {
  return (
    <div className="editor-dof">
      <CabecalhoAssistenteDof
        e={e}
        titulo={titulo}
        rotuloFechar={rotuloFecharAssistente(props, e)}
        onFechar={() => {
          if (!props.confirmarSaida()) return;
          props.onPendente(false);
          props.onFechar();
        }}
      />
      <AvisosRascunhoDof e={e} />
      <AbasEtapas id={e.id} etapas={ETAPAS_ASSISTENTE} etapa={e.etapa} irPara={e.irPara} rotulo="Etapas da DOF" />
      <PaineisEtapasDof
        e={e}
        pessoaId={props.pessoaId}
        vinculoId={props.vinculoId}
        titulos={titulos}
        podeConferir={props.podeConferir ?? false}
        podeEmitir={props.podeEmitir ?? false}
        numeroVinculo={e.fonteCompleta?.numeroVinculo ?? null}
        onEmitido={onEmitido}
        onFechar={(mensagem) => {
          props.onPendente(false);
          props.onFechar(mensagem);
        }}
      />
      {e.mensagem && (
        <p className="aviso sucesso" role="status">
          {e.mensagem}
        </p>
      )}
    </div>
  );
}

/** Quem consulta um encaminhado volta à fila dele; um rascunho aberto volta aos rascunhos; a DOF nova só fecha. */
function rotuloFecharAssistente(props: Props, e: EditorDof): string {
  if (props.somenteLeitura && e.rascunho?.encaminhamento) return 'Voltar aos encaminhados';
  if (props.rascunhoInicial) return 'Voltar aos rascunhos';
  return 'Fechar';
}

function CabecalhoAssistenteDof({
  e,
  titulo,
  rotuloFechar,
  onFechar,
}: {
  e: EditorDof;
  titulo: Titulo;
  rotuloFechar: string;
  onFechar: () => void;
}): JSX.Element {
  return (
    <div className="cabecalho-assistente">
      <div>
        <p className="identificador-documento">DOF · {NOME_DOF}</p>
        <h2 id="calculo-dof-titulo" ref={titulo} tabIndex={-1}>
          DOF — {e.fonteEdicao.nome}
        </h2>
      </div>
      <button type="button" className="secundario" disabled={e.ocupado !== null} onClick={onFechar}>
        {rotuloFechar}
      </button>
    </div>
  );
}

function DofEmitida({
  e,
  situacao,
  titulo,
  onFechar,
}: {
  e: EditorDof;
  situacao: SituacaoEmissao;
  titulo: Titulo;
  onFechar: () => void;
}): JSX.Element {
  return (
    <section className="painel" aria-labelledby="dof-emitida-titulo">
      <h2 id="dof-emitida-titulo" ref={titulo} tabIndex={-1}>
        DOF emitida
      </h2>
      <p>
        {e.rascunho?.nome ?? e.nome} — matrícula {e.rascunho?.matricula ?? e.matricula}.
      </p>
      <PainelEmissao situacao={situacao} onErro={e.onErro} onLimpar={e.onLimpar} />
      <button type="button" className="secundario" onClick={onFechar}>
        Voltar às DOFs
      </button>
    </section>
  );
}
