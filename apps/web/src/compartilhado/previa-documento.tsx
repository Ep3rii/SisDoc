import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';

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

export function PreviaDocumento({ html, titulo, rodape, recolhivel = false, recolhida = false, onRecolher }: Props) {
  const destino = useRef<HTMLDivElement>(null);
  const idJanela = useId();
  const [largura, setLargura] = useState(794);
  const [modo, setModo] = useState<'largura' | 'pagina' | 'manual'>('largura');
  const [zoom, setZoom] = useState(1);
  const [altura, setAltura] = useState(320);
  const atualizarDimensoes = useCallback(() => {
    const elemento = destino.current;
    if (!elemento) return;
    const limite = rodape?.current ? rodape.current.getBoundingClientRect().top : window.innerHeight - 24;
    setLargura(elemento.clientWidth);
    setAltura(
      window.innerWidth <= 900
        ? Math.max(240, Math.floor(window.innerHeight * 0.65))
        : Math.max(
            240,
            Math.min(Math.floor(window.innerHeight * 0.65), limite - elemento.getBoundingClientRect().top - 16),
          ),
    );
  }, [rodape]);
  useLayoutEffect(atualizarDimensoes, [atualizarDimensoes, html, recolhida]);
  useEffect(() => {
    const elemento = destino.current;
    if (!elemento) return undefined;
    const atualizar = atualizarDimensoes;
    atualizar();
    const observer = new ResizeObserver(atualizar);
    observer.observe(elemento);
    if (elemento.parentElement) observer.observe(elemento.parentElement);
    const painel = elemento.closest('.painel-previa, .previa-documento');
    if (painel) observer.observe(painel);
    if (rodape?.current) observer.observe(rodape.current);
    window.addEventListener('resize', atualizar);
    window.addEventListener('scroll', atualizar, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', atualizar);
      window.removeEventListener('scroll', atualizar);
    };
  }, [atualizarDimensoes, recolhida, rodape]);
  const escala = modo === 'manual' ? zoom : Math.min(largura / 794, modo === 'pagina' ? altura / 1123 : 2);
  const alternar = recolhivel ? (
    <button
      type="button"
      className="secundario"
      aria-expanded={!recolhida}
      aria-controls={idJanela}
      onClick={() => onRecolher?.(!recolhida)}
    >
      {recolhida ? 'Mostrar prévia' : 'Recolher prévia'}
    </button>
  ) : null;
  if (recolhida) return <div className="visualizador-previa recolhida">{alternar}</div>;
  return (
    <div className="visualizador-previa">
      <div className="acoes controles-previa" role="group" aria-label="Exibição da prévia">
        {alternar}
        <button type="button" className="secundario" onClick={() => setModo('largura')}>
          Ajustar à largura
        </button>
        <button type="button" className="secundario" onClick={() => setModo('pagina')}>
          Página inteira
        </button>
        <label>
          Zoom
          <select
            value={modo === 'manual' ? zoom : ''}
            onChange={(e) => {
              setZoom(Number(e.target.value));
              setModo('manual');
            }}
          >
            <option value="" disabled>
              Automático
            </option>
            {[0.5, 0.75, 1, 1.25, 1.5].map((valor) => (
              <option key={valor} value={valor}>
                {valor * 100}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="janela-previa"
        id={idJanela}
        ref={destino}
        role="region"
        aria-label={titulo}
        tabIndex={0}
        style={{ height: altura }}
      >
        <div style={{ width: 794 * escala, height: altura, margin: '0 auto' }}>
          {/* Um iframe novo a cada conteúdo: trocar o srcDoc de um iframe já carregado cria entrada no histórico do
            navegador, e o Voltar passaria a voltar só a prévia, sem sair da tela nem pedir confirmação. */}
          <iframe
            key={html}
            title={titulo}
            sandbox=""
            srcDoc={html}
            style={{
              width: 794,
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
