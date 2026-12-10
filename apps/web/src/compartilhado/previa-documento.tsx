import { useId, useRef, useState, type JSX, type RefObject } from 'react';
import { BotaoRecolherPrevia, ControlesPrevia } from './controles-previa';
import { escalaPrevia, LARGURA_PAGINA, useDimensoesPrevia, type ModoPrevia } from './dimensoes-previa';

type Props = {
  html: string;
  titulo: string;
  /**
   * Rodapé fixo da tela (ex.: a barra de totais do assistente), passado por quem monta a prévia: a altura da janela
   * para antes dele. Sem ele, a prévia usa a altura da janela do navegador (nada de `querySelector` global).
   */
  rodape?: RefObject<HTMLElement | null>;
  /** Mostra "Recolher prévia"/"Mostrar prévia" (FR-010); recolhida, a prévia não é montada. */
  recolhivel?: boolean;
  recolhida?: boolean;
  onRecolher?: (recolhida: boolean) => void;
};

export function PreviaDocumento({
  html,
  titulo,
  rodape,
  recolhivel = false,
  recolhida = false,
  onRecolher,
}: Props): JSX.Element {
  const destino = useRef<HTMLDivElement>(null);
  const idJanela = useId();
  const [modo, setModo] = useState<ModoPrevia>('largura');
  const [zoom, setZoom] = useState(1);
  const dimensoes = useDimensoesPrevia(destino, rodape, html, recolhida);
  const { altura } = dimensoes;
  const escala = escalaPrevia(modo, zoom, dimensoes);
  const alternar = recolhivel ? (
    <BotaoRecolherPrevia recolhida={recolhida} controla={idJanela} onRecolher={onRecolher} />
  ) : null;
  if (recolhida) return <div className="visualizador-previa recolhida">{alternar}</div>;
  return (
    <div className="visualizador-previa">
      <ControlesPrevia alternar={alternar} modo={modo} zoom={zoom} onModo={setModo} onZoom={setZoom} />
      <div
        className="janela-previa"
        id={idJanela}
        ref={destino}
        role="region"
        aria-label={titulo}
        tabIndex={0}
        style={{ height: altura }}
      >
        <div style={{ width: LARGURA_PAGINA * escala, height: altura, margin: '0 auto' }}>
          {/* Um iframe novo a cada conteúdo: trocar o srcDoc de um iframe já carregado cria entrada no histórico do
            navegador, e o Voltar passaria a voltar só a prévia, sem sair da tela nem pedir confirmação. */}
          <iframe
            key={html}
            title={titulo}
            sandbox=""
            srcDoc={html}
            style={{
              width: LARGURA_PAGINA,
              height: altura / Math.max(escala, 0.1),
              transform: `scale(${escala})`,
              transformOrigin: 'top left',
              margin: 0,
            }}
          />
        </div>
      </div>
    </div>
  );
}
