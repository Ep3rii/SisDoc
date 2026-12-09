import { codigoBlocoDofSchema, type CodigoBlocoDof, type ReferenciaServidor } from '@sisdoc/contratos';
import { useRef, useState, type JSX } from 'react';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { useTelaAtiva } from '../../compartilhado/tela-ativa';
import { consultarHistoricoFuncional } from '../historico-funcional';
import { OpcoesTipoBlocoDof } from './bloco-dof';

type Evento = ReferenciaServidor['registros'][number];

type Props = {
  pessoaId: string;
  vinculoId: string;
  somenteLeitura: boolean;
  /** Id do motivo único dos botões "Adicionar ao rascunho", gerado no BlocosDof. */
  idMotivoSugestao: string;
  onAdicionar: (evento: Evento, codigo: CodigoBlocoDof) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

type EventosHistoricoDof = {
  /** `null` até a primeira página ser carregada a pedido do operador. */
  eventos: Evento[] | null;
  cursor: string | undefined;
  proximoCursor: string | null;
  /** Cursor da página que falhou, para a nova tentativa repetir a mesma página. */
  cursorFalha: string | undefined;
  carregando: boolean;
  falha: boolean;
  carregar: (cursor?: string) => Promise<void>;
};

/** Campos do evento copiados para a sugestão, na ordem do texto. */
const CAMPOS_SUGESTAO: ReadonlyArray<readonly [campo: string, rotulo: string]> = [
  ['tipo', 'Tipo registrado'],
  ['data_inicio', 'Início'],
  ['data_fim', 'Fim'],
  ['portaria', 'Ato'],
  ['codigo_ocorrencia', 'Código da ocorrência'],
  ['descricao', 'Descrição'],
  ['observacao', 'Observação'],
];

/** Texto revisável do bloco a partir do evento: só os campos preenchidos, com os espaços normalizados. */
export function textoSugestaoBloco(evento: Evento): string {
  return CAMPOS_SUGESTAO.map(([campo, rotulo]) => {
    const valor = evento.campos[campo]?.replace(/\s+/g, ' ').trim() || null;
    return valor ? `${rotulo}: ${valor}` : null;
  })
    .filter((linha): linha is string => linha !== null)
    .join('\n');
}

/** Sugestões revisáveis do histórico funcional: o operador escolhe o destino e o evento; nada entra sozinho. */
export function SugestoesHistoricoDof({
  pessoaId,
  vinculoId,
  somenteLeitura,
  idMotivoSugestao,
  onAdicionar,
  onErro,
  onLimpar,
}: Props): JSX.Element {
  const [codigoSugestao, setCodigoSugestao] = useState<CodigoBlocoDof | ''>('');
  const historico = useEventosHistoricoDof(pessoaId, vinculoId, onErro);
  const { eventos } = historico;
  /** Um só motivo para os botões "Adicionar ao rascunho" de cada evento, junto do seletor do destino (FR-032). */
  const motivoSugestao =
    eventos?.length && !codigoSugestao && !somenteLeitura
      ? 'Escolha o destino da sugestão para adicionar um evento.'
      : null;
  return (
    <details className="separado">
      <summary>Sugestões revisáveis do histórico funcional</summary>
      <p>
        Copie dados de um evento para um bloco inativo. Escolha o tipo manualmente; a sugestão não calcula períodos ou
        direitos. Revise e edite antes de ativar.
      </p>
      <fieldset disabled={somenteLeitura || historico.carregando}>
        <DestinoSugestaoDof codigo={codigoSugestao} onCodigo={setCodigoSugestao} />
        <MotivoBloqueio id={idMotivoSugestao} motivo={motivoSugestao} />
        {eventos === null && !historico.falha && (
          <button
            type="button"
            className="secundario"
            onClick={() => {
              onLimpar();
              void historico.carregar();
            }}
          >
            {historico.carregando ? 'Carregando eventos...' : 'Carregar eventos funcionais'}
          </button>
        )}
        {eventos !== null && (
          <PaginaEventosHistoricoDof
            historico={{ ...historico, eventos }}
            codigoSugestao={codigoSugestao}
            descricao={motivoSugestao ? idMotivoSugestao : undefined}
            onAdicionar={onAdicionar}
            onLimpar={onLimpar}
          />
        )}
        {historico.falha && <FalhaEventosHistoricoDof historico={historico} onLimpar={onLimpar} />}
      </fieldset>
    </details>
  );
}

/** Páginas do histórico funcional para as sugestões; as respostas atrasadas ou de outra página são descartadas. */
function useEventosHistoricoDof(
  pessoaId: string,
  vinculoId: string,
  onErro: (erro: unknown) => void,
): EventosHistoricoDof {
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [proximoCursor, setProximoCursor] = useState<string | null>(null);
  const [cursorFalha, setCursorFalha] = useState<string | undefined>();
  const [carregando, setCarregando] = useState(false);
  const [falha, setFalha] = useState(false);
  const requisicaoEventos = useRef(0);
  const ativa = useTelaAtiva();

  async function carregar(pedido?: string): Promise<void> {
    const requisicao = ++requisicaoEventos.current;
    setCarregando(true);
    setFalha(false);
    try {
      const dados = await consultarHistoricoFuncional(
        pessoaId,
        vinculoId,
        pedido,
        'Os eventos consultados não correspondem ao vínculo deste rascunho.',
      );
      if (!ativa.current || requisicao !== requisicaoEventos.current) return;
      setEventos(dados.registros);
      setCursor(pedido);
      setProximoCursor(dados.proximoCursor);
      setCursorFalha(undefined);
    } catch (erro: unknown) {
      if (ativa.current && requisicao === requisicaoEventos.current) {
        setFalha(true);
        setCursorFalha(pedido);
        onErro(erro);
      }
    } finally {
      if (ativa.current && requisicao === requisicaoEventos.current) setCarregando(false);
    }
  }
  return { eventos, cursor, proximoCursor, cursorFalha, carregando, falha, carregar };
}

/** Destino da sugestão: só um tipo do contrato; outro valor volta a "sem destino". */
function DestinoSugestaoDof({
  codigo,
  onCodigo,
}: {
  codigo: CodigoBlocoDof | '';
  onCodigo: (codigo: CodigoBlocoDof | '') => void;
}): JSX.Element {
  return (
    <label>
      Destino da sugestão
      <select
        value={codigo}
        onChange={(evento) => {
          const escolhido = codigoBlocoDofSchema.safeParse(evento.target.value);
          onCodigo(escolhido.success ? escolhido.data : '');
        }}
      >
        <option value="">Escolha o tipo de bloco</option>
        <OpcoesTipoBlocoDof />
      </select>
    </label>
  );
}

function EventoHistoricoDof({
  evento,
  codigoSugestao,
  descricao,
  onAdicionar,
}: {
  evento: Evento;
  codigoSugestao: CodigoBlocoDof | '';
  descricao: string | undefined;
  onAdicionar: (evento: Evento, codigo: CodigoBlocoDof) => void;
}): JSX.Element {
  return (
    <section className="grupo-formulario">
      <h5>{evento.campos.tipo || 'Evento sem tipo informado'}</h5>
      <p>
        {[[evento.campos.data_inicio, evento.campos.data_fim].filter(Boolean).join(' a '), evento.campos.portaria]
          .filter(Boolean)
          .join(' · ') || 'Sem data ou ato informado'}
      </p>
      <button
        type="button"
        className="secundario"
        disabled={!codigoSugestao}
        aria-describedby={descricao}
        onClick={() => {
          if (codigoSugestao) onAdicionar(evento, codigoSugestao);
        }}
      >
        Adicionar ao rascunho como bloco inativo
      </button>
    </section>
  );
}

function PaginaEventosHistoricoDof({
  historico,
  codigoSugestao,
  descricao,
  onAdicionar,
  onLimpar,
}: {
  historico: EventosHistoricoDof & { eventos: Evento[] };
  codigoSugestao: CodigoBlocoDof | '';
  /** Id do motivo de bloqueio, só quando há motivo. */
  descricao: string | undefined;
  onAdicionar: (evento: Evento, codigo: CodigoBlocoDof) => void;
  onLimpar: () => void;
}): JSX.Element {
  const { eventos, cursor, proximoCursor, carregar } = historico;
  return (
    <>
      <p role="status">{eventos.length} evento(s) nesta página do histórico funcional.</p>
      {eventos.map((evento) => (
        <EventoHistoricoDof
          key={evento.id}
          evento={evento}
          codigoSugestao={codigoSugestao}
          descricao={descricao}
          onAdicionar={onAdicionar}
        />
      ))}
      <div className="acoes">
        <button
          type="button"
          className="secundario"
          disabled={!cursor}
          onClick={() => {
            onLimpar();
            void carregar();
          }}
        >
          Primeira página de eventos
        </button>
        <button
          type="button"
          className="secundario"
          disabled={!proximoCursor}
          onClick={() => {
            onLimpar();
            void carregar(proximoCursor ?? undefined);
          }}
        >
          Próxima página de eventos
        </button>
      </div>
    </>
  );
}

function FalhaEventosHistoricoDof({
  historico,
  onLimpar,
}: {
  historico: EventosHistoricoDof;
  onLimpar: () => void;
}): JSX.Element {
  return (
    <>
      <p className="aviso erro" role="alert">
        Não foi possível carregar esta página do histórico funcional.
      </p>
      <button
        type="button"
        className="secundario"
        onClick={() => {
          onLimpar();
          void historico.carregar(historico.cursorFalha);
        }}
      >
        Tentar carregar eventos novamente
      </button>
    </>
  );
}
