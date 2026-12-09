// Documentos emitidos (fatia 9; US6; FR-025, FR-026; SC-004; contracts/emitidos-busca.md; contracts/rotas-web.md §4).
// Busca no servidor por número, nome, CPF, matrícula, período, tipo e situação, no escopo de cada perfil, com paginação
// por cursor. Cada linha tem uma altura, "Baixar PDF" e "Mais ações" pelas flags da API (copiar, cancelar, excluir).
// Filtros por nome, CPF ou matrícula (e o número sem ano) ficam só na memória; os demais vão ao endereço por
// replaceState; a pilha de cursores vai ao history.state (só UUIDs).
import {
  interpretarNumeroEmissao,
  perfilPermiteAcao,
  ROTULOS_DTC,
  type ItemEmissao,
  type Papel,
  type PaginaEmissoes,
  type TipoDtc,
} from '@sisdoc/contratos';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { FiltrosEmitidos } from '../aplicacao/rotas';
import { dataTabela } from '../compartilhado/datas-tabela';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { usePendencias } from '../compartilhado/pendencias';
import { api, ErroApi } from '../infraestrutura/api';
import type { FiltrosBuscaEmissoes } from '../infraestrutura/documentos.api';
import { baixarPdfEmissao, rotuloPdf } from './emissao';
import { ExclusaoDocumento } from './exclusao-documento';
import { memoriaFiltros, type MemoriaEmitidos } from './memoria-filtros';

type TipoFiltro = '' | 'DOF' | 'DTC' | TipoDtc;
type Formulario = {
  numero: string;
  q: string;
  tipoBusca: MemoriaEmitidos['tipoBusca'];
  tipo: TipoFiltro;
  situacao: '' | 'emitido' | 'cancelado';
  de: string;
  ate: string;
  escopo: 'proprio' | 'todos';
};

type Props = {
  csrf: string;
  papel: Papel;
  /** Filtros do endereço (§2): escopo, grupo, tipo, situação, número com ano e período. */
  filtros: FiltrosEmitidos;
  /** Novos filtros do endereço (replaceState, sem remontar a tela). */
  onFiltros: (filtros: FiltrosEmitidos) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
  /** Abre direto o rascunho criado por "Copiar como rascunho" (`documentoId` da resposta), com a faixa "Cópia de". */
  onAbrirCopia?: (tipo: ItemEmissao['tipo'], documentoId: string, numero: string) => void;
};

const SEM_FILTRO_PROPRIAS = 'Sem número, nome, CPF, matrícula ou período, a lista mostra só as suas emissões.';
const NUMERO_INVALIDO = 'Informe o número no formato N° 12P/2026, 12P/2026 ou 12.';
const CHAVE_CURSORES = 'cursoresEmitidos';
const CHAVE_ASSINATURA = 'assinaturaEmitidos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const nomeTipo = (tipo: ItemEmissao['tipo']) => (tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[tipo]);
const situacaoDe = (item: ItemEmissao) =>
  item.exclusaoEmAndamento ? 'Exclusão em andamento' : item.status === 'cancelado' ? 'Cancelada' : 'Emitida';

/** Número com ano na forma canônica do endereço ("N° 12P/2026"); sem ano, `null` (fica só na memória). */
function numeroComAno(texto: string): string | null {
  const numero = interpretarNumeroEmissao(texto);
  return numero?.ano ? `N° ${numero.numero}${numero.somenteDof ? 'P' : ''}/${numero.ano}` : null;
}

function formularioInicial(filtros: FiltrosEmitidos, podeTodos: boolean): Formulario {
  const memoria = memoriaFiltros.emitidos();
  return {
    numero:
      (filtros.numero && interpretarNumeroEmissao(filtros.numero) ? filtros.numero : null) ?? memoria.numeroSemAno,
    q: memoria.q,
    tipoBusca: memoria.tipoBusca,
    tipo: filtros.tipo ?? filtros.grupo ?? '',
    situacao: filtros.situacao ?? '',
    de: filtros.de ?? '',
    ate: filtros.ate ?? '',
    escopo: podeTodos ? (filtros.escopo ?? 'todos') : 'proprio',
  };
}

/** Consulta da API a partir do formulário: o escopo geral só roda com número, termo ou período (R7; auditoria R7). */
function consultaDe(formulario: Formulario, podeTodos: boolean): FiltrosBuscaEmissoes {
  const numero = formulario.numero.trim();
  const canonico = numero ? (numeroComAno(numero) ?? numero) : '';
  const q = formulario.q.trim();
  const temFiltro = Boolean(canonico || q || formulario.de || formulario.ate);
  const grupo = formulario.tipo === 'DOF' ? 'DOF' : formulario.tipo ? 'DTC' : undefined;
  const tipo = formulario.tipo && formulario.tipo !== 'DOF' && formulario.tipo !== 'DTC' ? formulario.tipo : undefined;
  return {
    escopo: podeTodos && formulario.escopo === 'todos' && temFiltro ? 'todos' : 'proprio',
    ...(grupo ? { grupo } : {}),
    ...(tipo ? { tipo } : {}),
    ...(formulario.situacao ? { situacao: formulario.situacao } : {}),
    ...(canonico ? { numero: canonico } : {}),
    ...(q ? { q } : {}),
    ...(q && formulario.tipoBusca ? { tipoBusca: formulario.tipoBusca } : {}),
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
  };
}

/** Filtros que vão ao endereço: nunca o termo; o número só com ano; o escopo só quando difere do padrão. */
function filtrosDoEndereco(formulario: Formulario, podeTodos: boolean): FiltrosEmitidos {
  const numero = numeroComAno(formulario.numero.trim());
  const grupo = formulario.tipo === 'DOF' ? 'DOF' : formulario.tipo ? 'DTC' : undefined;
  const tipo = formulario.tipo && formulario.tipo !== 'DOF' && formulario.tipo !== 'DTC' ? formulario.tipo : undefined;
  return {
    ...(podeTodos && formulario.escopo === 'proprio' ? { escopo: 'proprio' as const } : {}),
    ...(grupo ? { grupo } : {}),
    ...(tipo ? { tipo } : {}),
    ...(formulario.situacao ? { situacao: formulario.situacao } : {}),
    ...(numero ? { numero } : {}),
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
  };
}

const chaveFiltros = (filtros: FiltrosEmitidos) =>
  JSON.stringify([
    filtros.escopo,
    filtros.grupo,
    filtros.tipo,
    filtros.situacao,
    filtros.numero,
    filtros.de,
    filtros.ate,
  ]);
/**
 * Assinatura da busca no history.state: um resumo numérico (FNV-1a, em hexadecimal) dos filtros, em que o termo entra
 * só como "havia termo"; o history.state guarda só identificadores (contracts/rotas-web.md §4).
 */
function assinatura(consulta: FiltrosBuscaEmissoes): string {
  const texto = JSON.stringify({
    ...consulta,
    q: consulta.q ? 1 : 0,
    numero: consulta.numero && !numeroComAno(consulta.numero) ? 1 : (consulta.numero ?? 0),
  });
  let resumo = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) resumo = Math.imul(resumo ^ texto.charCodeAt(i), 0x01000193) >>> 0;
  return resumo.toString(16);
}

/** Pilha de cursores guardada na entrada do histórico, se for da mesma busca. */
function cursoresGuardados(consulta: FiltrosBuscaEmissoes): Array<string | undefined> {
  const estado: unknown = window.history.state;
  if (!estado || typeof estado !== 'object') return [undefined];
  const registro = estado as Record<string, unknown>;
  const pilha = registro[CHAVE_CURSORES];
  if (
    registro[CHAVE_ASSINATURA] !== assinatura(consulta) ||
    !Array.isArray(pilha) ||
    pilha[0] !== null ||
    !pilha.slice(1).every((cursor) => typeof cursor === 'string' && UUID.test(cursor))
  )
    return [undefined];
  return pilha.map((cursor: string | null) => cursor ?? undefined);
}

/**
 * Menu "Mais ações" num quadro fixo sobre a página (a tabela rola na horizontal e cortaria um menu dentro dela). O
 * quadro acompanha o botão ao rolar ou redimensionar; fecha com Esc, clique fora ou foco fora.
 */
function MenuAcoes({
  ancora,
  rotulo,
  onFechar,
  children,
}: {
  ancora: HTMLElement;
  rotulo: string;
  onFechar: (focar: boolean) => void;
  children: ReactNode;
}) {
  const quadro = useRef<HTMLDivElement>(null);
  const [, setMovimento] = useState(0);
  const fechar = useRef(onFechar);
  fechar.current = onFechar;
  const retangulo = ancora.getBoundingClientRect();
  const largura = 208;
  const posicao = {
    top: retangulo.bottom + 4,
    left: Math.max(8, Math.min(retangulo.right - largura, window.innerWidth - largura - 8)),
  };
  useLayoutEffect(() => {
    quadro.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        evento.preventDefault();
        fechar.current(true);
      }
    };
    const clique = (evento: MouseEvent) => {
      const alvo = evento.target as Node;
      if (!quadro.current?.contains(alvo) && !ancora.contains(alvo)) fechar.current(false);
    };
    const mover = () => setMovimento((atual) => atual + 1);
    document.addEventListener('keydown', tecla);
    document.addEventListener('mousedown', clique);
    window.addEventListener('resize', mover);
    window.addEventListener('scroll', mover, true);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('mousedown', clique);
      window.removeEventListener('resize', mover);
      window.removeEventListener('scroll', mover, true);
    };
  }, [ancora]);
  return createPortal(
    <div
      ref={quadro}
      role="group"
      aria-label={rotulo}
      className="menu-acoes"
      style={{ top: posicao.top, left: posicao.left, width: largura }}
      onBlur={(evento) => {
        const destino = evento.relatedTarget as Node | null;
        if (destino && !quadro.current?.contains(destino) && !ancora.contains(destino)) fechar.current(false);
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/**
 * Diálogo da exclusão física: o operador digita o número; Esc ou "Fechar" pedem confirmação se houver texto. Ao fechar,
 * o foco volta a "Mais ações"; se o botão sumiu (linha removida ou "Exclusão em andamento"), vai a `focoSemOrigem`.
 */
function DialogoExclusao({
  item,
  csrf,
  onErro,
  onConcluido,
  onFechar,
  onPendente,
  confirmarSaida,
  focoSemOrigem,
}: {
  item: ItemEmissao;
  csrf: string;
  onErro: (erro: unknown) => void;
  confirmarSaida: () => boolean;
  onConcluido: (estado: 'pendente' | 'concluido') => void;
  onFechar: () => void;
  onPendente: (valor: boolean) => void;
  focoSemOrigem: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  const [pendente, setPendente] = useState(false);
  const fechar = () => {
    if (!pendente || confirmarSaida()) onFechar();
  };
  const semOrigem = useRef(focoSemOrigem);
  useEffect(() => {
    semOrigem.current = focoSemOrigem;
  }, [focoSemOrigem]);
  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return undefined;
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    elemento.showModal();
    return () => {
      elemento.close();
      if (origem?.isConnected) origem.focus();
      else semOrigem.current();
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialogo}
      className="painel dialogo-usuario"
      aria-labelledby={idTitulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <h2 id={idTitulo}>Excluir documento</h2>
      <dl className="dados-servidor resumo-confirmacao">
        <div>
          <dt>Documento</dt>
          <dd>{nomeTipo(item.tipo)}</dd>
        </div>
        <div>
          <dt>Número</dt>
          <dd className="nowrap">{item.numero}</dd>
        </div>
        <div>
          <dt>Servidor</dt>
          <dd>
            {item.nome ?? '—'}
            {item.matricula ? (
              <>
                {' '}
                · <span className="nowrap">matrícula {item.matricula}</span>
              </>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Emitida em</dt>
          <dd className="nowrap">{dataTabela(item.emitidoEm)}</dd>
        </div>
      </dl>
      <ExclusaoDocumento
        emDialogo
        csrf={csrf}
        documentoId={item.documentoId}
        revisao={item.revisao}
        numeroConfirmacao={item.numero}
        descricao={`${nomeTipo(item.tipo)} ${item.numero}`}
        onErro={onErro}
        onPendente={(valor) => {
          setPendente(valor);
          onPendente(valor);
        }}
        onConcluido={(resultado) => onConcluido(resultado.estado)}
      />
      <div className="acoes">
        <button type="button" className="secundario" onClick={fechar}>
          Fechar
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

export function Emitidos({
  csrf,
  papel,
  filtros,
  onFiltros,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
  onAbrirCopia,
}: Props) {
  const podeTodos = perfilPermiteAcao(papel, 'historico_terceiros') || perfilPermiteAcao(papel, 'cancelar_emitido');
  const [formulario, setFormulario] = useState<Formulario>(() => formularioInicial(filtros, podeTodos));
  const [aplicada, setAplicada] = useState<FiltrosBuscaEmissoes>(() =>
    consultaDe(formularioInicial(filtros, podeTodos), podeTodos),
  );
  const paginacao = usePaginacaoCursor(cursoresGuardados(aplicada));
  const [dados, setDados] = useState<PaginaEmissoes | null>(null);
  const [falha, setFalha] = useState<{ texto: string; conflito: boolean } | null>(null);
  const [versao, setVersao] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [erroNumero, setErroNumero] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; ancora: HTMLButtonElement } | null>(null);
  const [exclusao, setExclusao] = useState<ItemEmissao | null>(null);
  const refMensagem = useRef<HTMLParagraphElement>(null);
  const refTitulo = useRef<HTMLHeadingElement>(null);
  const escrito = useRef(chaveFiltros(filtros));
  const ativa = useRef(true);
  const pendencias = usePendencias(onPendente);
  const confirmar = useConfirmacao();
  const idErroNumero = useId();
  const idCampo = useId();
  const { cursor, pilha, reiniciar } = paginacao;

  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);

  // Endereço trocado de fora (hash digitado, Voltar/Avançar na mesma tela): o formulário e a busca seguem o endereço.
  useEffect(() => {
    const chave = chaveFiltros(filtros);
    if (chave === escrito.current) return;
    escrito.current = chave;
    const novo = formularioInicial(filtros, podeTodos);
    setFormulario(novo);
    setAplicada(consultaDe(novo, podeTodos));
    reiniciar();
  }, [filtros, podeTodos, reiniciar]);

  // A pilha de cursores vai à entrada do histórico (só UUIDs), com a assinatura da busca, para Voltar/F5 na mesma página.
  useEffect(() => {
    const estado: unknown = window.history.state;
    window.history.replaceState(
      {
        ...(estado && typeof estado === 'object' ? estado : {}),
        [CHAVE_CURSORES]: pilha.map((item) => item ?? null),
        [CHAVE_ASSINATURA]: assinatura(aplicada),
      },
      '',
      window.location.href,
    );
  }, [pilha, aplicada]);

  useEffect(() => {
    let corrente = true;
    setDados(null);
    setFalha(null);
    setMenu(null);
    // Leitura atrasada não sobrescreve a tela depois de outra busca, página ou saída (corrente = false).
    api
      .buscarEmissoes(aplicada, cursor)
      .then((resultado) => {
        if (corrente) setDados(resultado);
      })
      .catch((erro: unknown) => {
        if (corrente)
          setFalha({ texto: falhaDaLista(erro, onErro), conflito: erro instanceof ErroApi && erro.status === 409 });
      });
    return () => {
      corrente = false;
    };
  }, [aplicada, cursor, versao, onErro]);

  const alterar = <K extends keyof Formulario>(campo: K, valor: Formulario[K]) =>
    setFormulario((atual) => ({ ...atual, [campo]: valor }));

  function buscar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const numero = formulario.numero.trim();
    if (numero && !interpretarNumeroEmissao(numero)) {
      setErroNumero(NUMERO_INVALIDO);
      return;
    }
    setErroNumero(null);
    onLimpar();
    setMensagem('');
    memoriaFiltros.guardarEmitidos({
      q: formulario.q.trim(),
      tipoBusca: formulario.tipoBusca,
      numeroSemAno: numero && !numeroComAno(numero) ? numero : '',
    });
    const enderecado = filtrosDoEndereco(formulario, podeTodos);
    escrito.current = chaveFiltros(enderecado);
    onFiltros(enderecado);
    reiniciar();
    setAplicada(consultaDe(formulario, podeTodos));
    setVersao((atual) => atual + 1);
  }

  function limparFiltros() {
    memoriaFiltros.guardarEmitidos({ q: '', tipoBusca: '', numeroSemAno: '' });
    const vazio: Formulario = {
      numero: '',
      q: '',
      tipoBusca: '',
      tipo: '',
      situacao: '',
      de: '',
      ate: '',
      escopo: podeTodos ? 'todos' : 'proprio',
    };
    setFormulario(vazio);
    setErroNumero(null);
    escrito.current = chaveFiltros({});
    onFiltros({});
    reiniciar();
    setAplicada(consultaDe(vazio, podeTodos));
  }

  const trocarItem = useCallback((emissaoId: string, mudar: (item: ItemEmissao) => ItemEmissao) => {
    setDados((atual) =>
      atual
        ? { ...atual, itens: atual.itens.map((item) => (item.emissaoId === emissaoId ? mudar(item) : item)) }
        : atual,
    );
  }, []);

  /** Fecha o menu e devolve o foco ao "Mais ações", que vira a origem do diálogo seguinte (foco de volta ao fechar). */
  function fecharMenu(focar: boolean) {
    const ancora = menu?.ancora;
    setMenu(null);
    if (focar && ancora?.isConnected) ancora.focus();
  }

  async function baixar(item: ItemEmissao) {
    try {
      onLimpar();
      setOcupado(true);
      const nome = await baixarPdfEmissao(item.emissaoId);
      if (ativa.current) setMensagem(`Download iniciado: ${nome}.`);
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  async function copiar(item: ItemEmissao) {
    fecharMenu(true);
    // A cópia abre outra tela: a saída é confirmada antes de criar o rascunho; recusada, nada é criado.
    if (onAbrirCopia && !confirmarSaida()) return;
    if (
      !(await confirmar({
        titulo: 'Copiar como rascunho',
        rotuloAcao: 'Criar rascunho',
        descricao: 'Cria um rascunho novo com os dados desta emissão. A emissão original não é alterada.',
        resumo: [
          ['Documento', nomeTipo(item.tipo)],
          ['Número', <span className="nowrap">{item.numero}</span>],
          ['Servidor', item.nome ?? '—'],
          ['Matrícula', <span className="nowrap">{item.matricula ?? '—'}</span>],
        ],
      }))
    )
      return;
    try {
      onLimpar();
      setOcupado(true);
      const resultado = await api.copiarEmitido(csrf, item.documentoId, item.tipo);
      if (resultado.origemEmissaoId !== item.emissaoId) {
        throw new ErroApi(0, 'Não foi possível confirmar a cópia. Consulte os rascunhos antes de tentar novamente.');
      }
      if (!ativa.current) return;
      if (onAbrirCopia) {
        onAbrirCopia(item.tipo, resultado.documentoId, item.numero);
        return;
      }
      setMensagem(`Cópia de ${item.numero}: rascunho novo criado a partir da emissão. Ele está em Rascunhos.`);
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  async function cancelar(item: ItemEmissao) {
    fecharMenu(true);
    const motivo = await confirmar({
      titulo: 'Cancelar emissão',
      rotuloAcao: `Cancelar emissão ${item.numero}`,
      perigo: true,
      descricao:
        'O cancelamento é definitivo: o documento continua registrado, o número não é reutilizado e o motivo fica registrado.',
      resumo: [
        ['Documento', nomeTipo(item.tipo)],
        ['Número', <span className="nowrap">{item.numero}</span>],
        [
          'Servidor',
          <>
            {item.nome ?? '—'}
            {item.matricula ? (
              <>
                {' '}
                · <span className="nowrap">matrícula {item.matricula}</span>
              </>
            ) : null}
          </>,
        ],
        ['Emitida em', <span className="nowrap">{dataTabela(item.emitidoEm)}</span>],
      ],
      motivo: { rotulo: 'Motivo do cancelamento', maximo: 2000 },
    });
    if (motivo === null) return;
    try {
      onLimpar();
      setOcupado(true);
      const resultado = await api.cancelarEmitido(csrf, item.documentoId, { motivo, confirmar: true });
      if (resultado.emissaoId !== item.emissaoId || resultado.status !== 'cancelado') {
        throw new ErroApi(
          0,
          'Não foi possível confirmar o cancelamento. Consulte Documentos emitidos antes de tentar novamente.',
        );
      }
      if (!ativa.current) return;
      // A linha muda no lugar: o filtro, a página e a posição continuam (US6 cena 4).
      trocarItem(item.emissaoId, (atual) => ({
        ...atual,
        status: 'cancelado',
        canceladoEm: resultado.canceladoEm,
        podeCancelar: false,
      }));
      setMensagem(`Emissão ${item.numero} cancelada. O número não é reutilizado.`);
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  const semFiltroProprias = podeTodos && formulario.escopo === 'todos' && aplicada.escopo === 'proprio';
  const linhas = dados?.itens ?? [];
  return (
    <section className="painel" aria-labelledby="emitidos-titulo">
      <h2 id="emitidos-titulo" ref={refTitulo} tabIndex={-1}>
        Documentos emitidos
      </h2>
      <form
        className="filtros-lista filtros-emitidos"
        role="search"
        aria-label="Busca de documentos emitidos"
        onSubmit={buscar}
      >
        <label>
          Número
          <input
            name="numero"
            value={formulario.numero}
            maxLength={20}
            placeholder="N° 12P/2026"
            autoComplete="off"
            aria-invalid={erroNumero ? true : undefined}
            aria-describedby={erroNumero ? idErroNumero : undefined}
            onChange={(evento) => alterar('numero', evento.target.value)}
          />
        </label>
        <label>
          Nome, CPF ou matrícula
          <input
            name="q"
            value={formulario.q}
            maxLength={200}
            autoComplete="off"
            onChange={(evento) => alterar('q', evento.target.value)}
          />
        </label>
        <div className="campo-filtro">
          <label htmlFor={`${idCampo}-busca`}>Buscar por</label>
          <select
            id={`${idCampo}-busca`}
            value={formulario.tipoBusca}
            onChange={(evento) => alterar('tipoBusca', evento.target.value as Formulario['tipoBusca'])}
          >
            <option value="">Nome, CPF ou matrícula</option>
            <option value="nome">Só nome</option>
            <option value="cpf">Só CPF</option>
            <option value="matricula">Só matrícula</option>
          </select>
        </div>
        <div className="campo-filtro">
          <label htmlFor={`${idCampo}-tipo`}>Tipo</label>
          <select
            id={`${idCampo}-tipo`}
            value={formulario.tipo}
            onChange={(evento) => alterar('tipo', evento.target.value as TipoFiltro)}
          >
            <option value="">Todos</option>
            <option value="DOF">DOF</option>
            <option value="DTC">DTCs (todas)</option>
            {(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const).map((tipo) => (
              <option key={tipo} value={tipo}>
                {ROTULOS_DTC[tipo]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo-filtro">
          <label htmlFor={`${idCampo}-situacao`}>Situação</label>
          <select
            id={`${idCampo}-situacao`}
            value={formulario.situacao}
            onChange={(evento) => alterar('situacao', evento.target.value as Formulario['situacao'])}
          >
            <option value="">Todas</option>
            <option value="emitido">Emitidas</option>
            <option value="cancelado">Canceladas</option>
          </select>
        </div>
        <label>
          Emitida de
          <input type="date" value={formulario.de} onChange={(evento) => alterar('de', evento.target.value)} />
        </label>
        <label>
          até
          <input type="date" value={formulario.ate} onChange={(evento) => alterar('ate', evento.target.value)} />
        </label>
        {podeTodos && (
          <div className="campo-filtro">
            <label htmlFor={`${idCampo}-escopo`}>Escopo</label>
            <select
              id={`${idCampo}-escopo`}
              value={formulario.escopo}
              onChange={(evento) => alterar('escopo', evento.target.value === 'proprio' ? 'proprio' : 'todos')}
            >
              <option value="todos">Todas as emissões</option>
              <option value="proprio">Só as minhas</option>
            </select>
          </div>
        )}
        <div className="acoes">
          <button type="submit">Buscar</button>
          <button type="button" className="secundario" onClick={limparFiltros}>
            Limpar
          </button>
        </div>
        {erroNumero && (
          <p id={idErroNumero} className="aviso erro" role="alert">
            {erroNumero}
          </p>
        )}
        {semFiltroProprias && <p className="dica-filtros">{SEM_FILTRO_PROPRIAS}</p>}
      </form>
      {mensagem && (
        <p ref={refMensagem} className="aviso sucesso" role="status" tabIndex={-1}>
          {mensagem}
        </p>
      )}
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar Documentos emitidos."
          detalhe={falha.texto}
          onTentarDeNovo={() => {
            onLimpar();
            if (falha.conflito && pilha.length > 1) reiniciar();
            else setVersao((atual) => atual + 1);
          }}
        />
      ) : !dados ? (
        <EstadoConteudo tipo="carregando" texto="Carregando documentos emitidos..." />
      ) : (
        <>
          {linhas.length === 0 ? (
            <EstadoConteudo
              tipo="vazio"
              texto={
                aplicada.escopo === 'proprio' && !aplicada.numero && !aplicada.q && !aplicada.de && !aplicada.ate
                  ? 'Você ainda não tem emissões nesta lista.'
                  : 'Nenhuma emissão encontrada com estes filtros.'
              }
              proximo={
                podeTodos
                  ? 'Busque por número, nome, CPF, matrícula ou período para ver todas as emissões.'
                  : 'Confira o número, o termo ou o período e busque de novo.'
              }
            />
          ) : (
            <div
              className="tabela tabela-emitidos"
              role="region"
              aria-label="Documentos emitidos encontrados"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Tipo</th>
                    <th scope="col">Número</th>
                    <th scope="col">Servidor</th>
                    <th scope="col">Emitida em</th>
                    <th scope="col">Situação</th>
                    <th scope="col">PDF</th>
                    <th scope="col">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((item) => {
                    const temMenu =
                      !item.exclusaoEmAndamento && (item.podeCopiar || item.podeCancelar || item.podeExcluir);
                    const aberto = menu?.id === item.emissaoId;
                    const idMenu = `menu-acoes-${item.emissaoId}`;
                    return (
                      <tr key={item.emissaoId}>
                        <td>{nomeTipo(item.tipo)}</td>
                        <td>{item.numero}</td>
                        <td className="celula-servidor">
                          <span className="servidor-linha">
                            <span className="servidor-nome" title={item.nome ?? undefined}>
                              {item.nome ?? '—'}
                            </span>
                            {item.matricula && <span className="servidor-matricula">{` · ${item.matricula}`}</span>}
                          </span>
                        </td>
                        <td>{dataTabela(item.emitidoEm)}</td>
                        <td>{situacaoDe(item)}</td>
                        <td>{item.exclusaoEmAndamento ? '—' : rotuloPdf(item)}</td>
                        <td>
                          <div className="acoes-linha">
                            {item.podeBaixar && (
                              <button
                                type="button"
                                className="secundario"
                                disabled={ocupado}
                                onClick={() => void baixar(item)}
                              >
                                Baixar PDF<span className="sr-only"> da emissão {item.numero}</span>
                              </button>
                            )}
                            {temMenu && (
                              <button
                                type="button"
                                className="secundario"
                                aria-expanded={aberto}
                                aria-controls={aberto ? idMenu : undefined}
                                disabled={ocupado}
                                onClick={(evento) => {
                                  const ancora = evento.currentTarget;
                                  setMenu((atual) =>
                                    atual?.id === item.emissaoId ? null : { id: item.emissaoId, ancora },
                                  );
                                }}
                              >
                                Mais ações<span className="sr-only"> da emissão {item.numero}</span>
                              </button>
                            )}
                            {aberto && menu && (
                              <MenuAcoes
                                ancora={menu.ancora}
                                rotulo={`Ações da emissão ${item.numero}`}
                                onFechar={fecharMenu}
                              >
                                <div id={idMenu}>
                                  {item.podeCopiar && (
                                    <button type="button" className="secundario" onClick={() => void copiar(item)}>
                                      Copiar como rascunho
                                    </button>
                                  )}
                                  {item.podeCancelar && item.status === 'emitido' && (
                                    <button type="button" className="secundario" onClick={() => void cancelar(item)}>
                                      Cancelar emissão…
                                    </button>
                                  )}
                                  {item.podeExcluir && (
                                    <button
                                      type="button"
                                      className="perigo"
                                      onClick={() => {
                                        fecharMenu(true);
                                        onLimpar();
                                        setMensagem('');
                                        setExclusao(item);
                                      }}
                                    >
                                      Excluir…
                                    </button>
                                  )}
                                </div>
                              </MenuAcoes>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Paginacao
            rotulo="Páginas de documentos emitidos"
            indice={paginacao.indice}
            tamanho={25}
            quantidade={linhas.length}
            temProxima={Boolean(dados.proximoCursor)}
            onAnterior={paginacao.voltar}
            onProxima={() => {
              if (dados.proximoCursor) paginacao.avancar(dados.proximoCursor);
            }}
          />
        </>
      )}
      {exclusao && (
        <DialogoExclusao
          item={exclusao}
          csrf={csrf}
          onErro={onErro}
          confirmarSaida={confirmarSaida}
          focoSemOrigem={() => (refMensagem.current ?? refTitulo.current)?.focus()}
          onPendente={pendencias.parte('exclusao')}
          onFechar={() => {
            pendencias.parte('exclusao')(false);
            setExclusao(null);
          }}
          onConcluido={(estado) => {
            const alvo = exclusao;
            pendencias.parte('exclusao')(false);
            setExclusao(null);
            if (estado === 'concluido') {
              setDados((atual) =>
                atual ? { ...atual, itens: atual.itens.filter((item) => item.emissaoId !== alvo.emissaoId) } : atual,
              );
              setMensagem(`Documento ${alvo.numero} apagado fisicamente; número preservado e auditoria registrada.`);
            } else {
              trocarItem(alvo.emissaoId, (atual) => ({
                ...atual,
                exclusaoEmAndamento: true,
                podeCopiar: false,
                podeCancelar: false,
                podeExcluir: false,
                podeBaixar: false,
              }));
              setMensagem(`Exclusão de ${alvo.numero} solicitada; a remoção segura do PDF ainda está pendente.`);
            }
          }}
        />
      )}
    </section>
  );
}
