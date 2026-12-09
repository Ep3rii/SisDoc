import {
  perfilPermiteAcao,
  type AbaDocumentos,
  type ContagemPendencia,
  type RecenteArmazenado,
  type RespostaSessao,
  type SituacaoRecente,
  type TipoDtc,
} from '@sisdoc/contratos';
import { Component, Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Login, TrocaSenha } from '../autenticacao/acesso';
import { BuscaGlobal } from '../cadastro/busca-global';
import { memoriaBusca, type Consulta } from '../cadastro/contexto';
import { memoriaFiltros } from '../documentos/memoria-filtros';
import type { Servidor } from '../dtc/contexto';
import type { DicaDocumento, DocumentoInicial } from '../documentos/lista-documentos';
import '../compartilhado/estilos.css';
import { ProvedorConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { detalheFalha, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { NOME_DOF } from '../compartilhado/glossario';
import { api, ErroApi } from '../infraestrutura/api';
import { Inicio, type EstadoPendencias } from '../inicio/inicio';
import { registrarRecente, type NovoRecente } from '../inicio/recentes';
import { AvisoSincronizacao, EstadoSincronizacao, SincronizacaoAdmin } from '../transferencia/sincronizacao';
import {
  hashRota,
  lerRota,
  NOMES_ABAS,
  podeAbrirRota,
  rotaDaSecao,
  SECOES_ADMINISTRACAO,
  SECOES_DADOS,
  secoesPermitidas,
  telaDeAdministracao,
  telaDeDados,
  tituloRota,
  tituloSisdoc,
  type Rota,
} from './rotas';

const Usuarios = lazy(() => import('../administracao/usuarios').then((m) => ({ default: m.Usuarios })));
const Auditoria = lazy(() => import('../administracao/auditoria').then((m) => ({ default: m.Auditoria })));
const Servidores = lazy(() => import('../cadastro/servidores').then((m) => ({ default: m.Servidores })));
const Emitidos = lazy(() => import('../documentos/emitidos').then((m) => ({ default: m.Emitidos })));
const ListaDocumentosTela = lazy(() =>
  import('../documentos/lista-documentos').then((m) => ({ default: m.ListaDocumentosTela })),
);
const NovaDof = lazy(() => import('../dof/nova-dof').then((m) => ({ default: m.NovaDof })));
const NovaDtc = lazy(() => import('../dtc/nova-dtc').then((m) => ({ default: m.NovaDtc })));
const ImportacaoAdmin = lazy(() => import('../transferencia/importacao').then((m) => ({ default: m.ImportacaoAdmin })));
const nomesPerfis = { admin: 'Administrador', analista: 'Analista', coordenador: 'Coordenador' };

/** Sistema fora do ar: sem conexão ou o proxy sem resposta da API (502, 504). Um 503 com o motivo do serviço fica na tela. */
function sistemaForaDoAr(problema: unknown): boolean {
  return (
    problema instanceof ErroApi &&
    ((problema.status === 0 && problema.message.startsWith('Não foi possível conectar ao SisDoc')) ||
      problema.status === 502 ||
      problema.status === 504)
  );
}

class ProtecaoTela extends Component<{ children: ReactNode; confirmarSaida: () => boolean }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  render() {
    if (this.state.falhou)
      return (
        <section className="aviso erro" role="alert">
          <h2>Não foi possível abrir esta tela.</h2>
          <p>Verifique a conexão e recarregue a aplicação. Alterações não salvas não serão recuperadas.</p>
          <button
            type="button"
            onClick={() => {
              if (this.props.confirmarSaida()) window.location.reload();
            }}
          >
            Recarregar aplicação
          </button>
        </section>
      );
    return this.props.children;
  }
}

/** Rota do endereço atual; o caminho antigo sem hash (`/rascunhos`) também vale. */
function rotaDoEndereco(): Rota {
  return lerRota(window.location.hash || `#${window.location.pathname}`);
}

/** UUID guardado no history.state da entrada atual (pessoa da DOF ou DTC nova); nada além de identificadores. */
function uuidDoHistorico(chave: string): string | undefined {
  const estado: unknown = window.history.state;
  if (!estado || typeof estado !== 'object') return undefined;
  const valor = (estado as Record<string, unknown>)[chave];
  return typeof valor === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(valor)
    ? valor
    : undefined;
}

/** Seleção da fila de emissão (fatia 11) guardada no history.state da entrada: só UUIDs, no máximo 200. */
function filaDoHistorico(): string[] {
  const estado: unknown = window.history.state;
  if (!estado || typeof estado !== 'object') return [];
  const valor = (estado as Record<string, unknown>).filaEmissao;
  if (!Array.isArray(valor)) return [];
  return valor
    .filter(
      (id): id is string =>
        typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id),
    )
    .slice(0, 200);
}

/** Chave do history.state com a posição da entrada na pilha desta aba (só um número). */
const CHAVE_INDICE = 'indiceSisdoc';
/** Posição da entrada atual na pilha, gravada por `aplicar`; ausente numa entrada criada por hash digitado. */
function indiceDoHistorico(): number | undefined {
  const estado: unknown = window.history.state;
  if (!estado || typeof estado !== 'object') return undefined;
  const valor = (estado as Record<string, unknown>)[CHAVE_INDICE];
  return typeof valor === 'number' && Number.isInteger(valor) ? valor : undefined;
}
/** Estado da entrada com a posição na pilha, preservando o resto (pessoaNova, cursoresBusca). */
function comIndice(estado: unknown, indice: number): Record<string, unknown> {
  return {
    ...(estado && typeof estado === 'object' ? (estado as Record<string, unknown>) : {}),
    [CHAVE_INDICE]: indice,
  };
}

type GrupoDocumento = 'DOF' | 'DTC';
type BaseLista = { aba: AbaDocumentos; tipo?: TipoDtc };
const grupoDaRota = (rota: Rota): GrupoDocumento | null =>
  rota.tela === 'lista' ||
  rota.tela === 'nova' ||
  rota.tela === 'documento' ||
  rota.tela === 'revisao' ||
  rota.tela === 'lote'
    ? rota.grupo
    : null;

/** Itens do menu por objetivo (FR-003): título e subtítulo; Dados e Administração só para quem a matriz autoriza. */
type ItemMenu = { id: string; titulo: string; subtitulo: string; destino: Rota; ativo: (rota: Rota) => boolean };
const ITENS_MENU: ItemMenu[] = [
  {
    id: 'inicio',
    titulo: 'Início',
    subtitulo: 'Buscar servidor e começar o trabalho',
    destino: { tela: 'inicio' },
    ativo: (rota) => rota.tela === 'inicio',
  },
  {
    id: 'servidores',
    titulo: 'Servidores',
    subtitulo: 'Resultados da busca e ficha do servidor',
    destino: { tela: 'servidores' },
    ativo: (rota) => rota.tela === 'servidores' || rota.tela === 'servidor',
  },
  {
    id: 'dofs',
    titulo: 'DOFs',
    subtitulo: NOME_DOF,
    destino: { tela: 'lista', grupo: 'DOF', aba: 'rascunhos' },
    ativo: (rota) => grupoDaRota(rota) === 'DOF',
  },
  {
    id: 'dtcs',
    titulo: 'DTCs',
    subtitulo: 'Tempo de contribuição: IPAM, Comissionado e INSS',
    destino: { tela: 'lista', grupo: 'DTC', aba: 'rascunhos' },
    ativo: (rota) => grupoDaRota(rota) === 'DTC',
  },
  {
    id: 'emitidos',
    titulo: 'Documentos emitidos',
    subtitulo: 'Consultar, baixar e copiar emissões',
    destino: { tela: 'emitidos', filtros: {} },
    ativo: (rota) => rota.tela === 'emitidos',
  },
];

/** Um nível da trilha: os de cima levam à rota; o último é a tela atual (`aria-current="page"`). */
type NivelTrilha = { rotulo: string; destino?: Rota };

/**
 * Trilha mínima derivada da rota (fatia 7, T124a; plan.md:456): grupo › aba › documento; Servidores › Ficha;
 * Dados/Administração › seção. Telas de um nível só (Início, Resultados, Documentos emitidos) não têm trilha. O nível
 * da aba no documento só aparece quando a lista de origem é conhecida (sem ela, depois do F5, a trilha não inventa).
 */
function trilhaDa(
  rota: Rota,
  listaDe: (grupo: GrupoDocumento) => BaseLista | null,
  primeiraSecao: { dados: Rota | null; administracao: Rota | null },
): NivelTrilha[] {
  const titulo = (destino: Rota) => tituloRota(destino).replace(/ · SisDoc$/, '');
  const grupo = grupoDaRota(rota);
  if (grupo) {
    const nomeGrupo = grupo === 'DOF' ? 'DOFs' : 'DTCs';
    const inicioGrupo: NivelTrilha = { rotulo: nomeGrupo, destino: { tela: 'lista', grupo, aba: 'rascunhos' } };
    const nivelLista = (base: BaseLista): NivelTrilha => ({
      rotulo: NOMES_ABAS[base.aba],
      destino:
        grupo === 'DTC' && base.tipo
          ? { tela: 'lista', grupo, aba: base.aba, tipo: base.tipo }
          : { tela: 'lista', grupo, aba: base.aba },
    });
    if (rota.tela === 'lista') return [inicioGrupo, { rotulo: NOMES_ABAS[rota.aba] }];
    // Revisão (fatia 11): a lista de onde veio (Encaminhadas, Conferidas...); sem ela (F5, endereço colado), a trilha não
    // inventa a aba, como no documento: a revisão também abre rascunhos e encaminhadas.
    if (rota.tela === 'revisao') {
      const base = listaDe(grupo);
      return [inicioGrupo, ...(base ? [nivelLista(base)] : []), { rotulo: titulo(rota) }];
    }
    if (rota.tela === 'lote') return [inicioGrupo, nivelLista({ aba: 'conferidas' }), { rotulo: titulo(rota) }];
    if (rota.tela === 'documento') {
      const base = listaDe(grupo);
      return [inicioGrupo, ...(base ? [nivelLista(base)] : []), { rotulo: titulo(rota) }];
    }
    return [inicioGrupo, { rotulo: titulo(rota) }];
  }
  if (rota.tela === 'servidor')
    return [{ rotulo: 'Servidores', destino: { tela: 'servidores' } }, { rotulo: titulo(rota) }];
  if (telaDeDados(rota.tela) && primeiraSecao.dados)
    return [{ rotulo: 'Dados', destino: primeiraSecao.dados }, { rotulo: titulo(rota) }];
  if (telaDeAdministracao(rota.tela) && primeiraSecao.administracao) {
    return [{ rotulo: 'Administração', destino: primeiraSecao.administracao }, { rotulo: titulo(rota) }];
  }
  return [];
}

/**
 * Compõe navegação por perfil, sessão e proteção global de alterações não salvas. O hash é a fonte da verdade
 * (fatia 6; contracts/rotas-web.md; R11): a tela é derivada da rota; troca de tela ou de entidade usa pushState com
 * confirmação de saída; troca de sub-rota (aba da ficha, vínculo, etapa) usa replaceState sem remontar a tela.
 */
export function App() {
  const [sessao, setSessao] = useState<RespostaSessao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');
  /** Faixa global: só sessão expirada ou sistema fora do ar (FR-030). */
  const [faixa, setFaixa] = useState('');
  const temSessao = useRef(false);
  /** Perfil da sessão: a faixa de falta de conexão diz a quem recorrer conforme o perfil (FR-030). */
  const papelSessao = useRef<string | null>(null);
  const [rota, setRota] = useState<Rota>(rotaDoEndereco);
  /** Rota de quando a tela montou: a DOF nova continua montada quando o endereço vira o do documento salvo. */
  const [rotaMontada, setRotaMontada] = useState<Rota>(rotaDoEndereco);
  /** Chave da tela = tela + entidade (R11); muda só com pushState ou navegação externa, nunca com replaceState. */
  const [chave, setChave] = useState('');
  const chaveAtual = useRef('');
  /** Recarga pedida para a mesma rota (clicar de novo no item do menu atual). */
  const [geracao, setGeracao] = useState(0);
  /** Hash já aplicado: o hashchange/popstate de uma troca feita aqui mesmo é ignorado. */
  const hashAplicado = useRef('');
  /** Posição, na pilha desta aba, da entrada aplicada: a saída recusada no Voltar/Avançar desfaz o movimento. */
  const indiceAplicado = useRef(0);
  /** Tela + entidade aplicada (sem sub-rota): quando muda, o foco vai para o título da tela nova. */
  const entidadeAtual = useRef('');
  const [trocaFoco, setTrocaFoco] = useState(0);
  /** Usuário da sessão que expirou: outro usuário que entrar depois começa pelo Início, não na tela dele (LGPD). */
  const usuarioExpirado = useRef<string | null>(null);
  const usuarioSessao = useRef<string | null>(null);
  /** Aba e tipo da última lista de cada grupo: o documento aberto dela fica na mesma tela (Voltar não recarrega). */
  const ultimaLista = useRef<Record<GrupoDocumento, BaseLista | null>>({ DOF: null, DTC: null });
  /** Busca nova pedida: o termo fica só na memória da aba (memoriaBusca). */
  const [versaoBusca, setVersaoBusca] = useState(0);
  /** Dados que não vão ao endereço, só para a próxima tela: servidor da DTC nova, dica e rascunho da cópia. */
  const [servidorDtc, setServidorDtc] = useState<Servidor | undefined>();
  const [dicaDocumento, setDicaDocumento] = useState<DicaDocumento | undefined>();
  const [documentoInicial, setDocumentoInicial] = useState<DocumentoInicial | undefined>();
  /** Pessoa da DOF nova aberta pela ficha (só o UUID, também no history.state). */
  const [pessoaNovaDof, setPessoaNovaDof] = useState<string | undefined>();
  const [menuAberto, setMenuAberto] = useState(false);
  /** Pendências do Início e dos contadores do menu (fatia 8): uma leitura só, sem polling. */
  const [pendenciasInicio, setPendenciasInicio] = useState<EstadoPendencias | null>(null);
  const [versaoPendencias, setVersaoPendencias] = useState(0);
  const [alteracoesPendentes, setAlteracoesPendentes] = useState(false);
  const pendencias = useRef(false);
  const registrarPendencia = useCallback((valor: boolean) => {
    pendencias.current = valor;
    setAlteracoesPendentes(valor);
  }, []);
  const confirmarSaida = useCallback(
    () =>
      !pendencias.current ||
      window.confirm(
        'Há alterações não salvas. Se uma gravação estiver em andamento, ela ainda poderá ser concluída. Deseja sair mesmo assim?',
      ),
    [],
  );
  const tratarErro = useCallback(
    (problema: unknown) => {
      setMensagem('');
      // Faixa global só para sessão expirada ou sistema fora do ar (FR-030); os demais erros ficam na tela.
      if (problema instanceof ErroApi && problema.status === 401 && temSessao.current) {
        const pendente = pendencias.current;
        usuarioExpirado.current = usuarioSessao.current;
        setSessao(null);
        // A busca anterior não sobra para quem entrar depois; o endereço continua, para voltar a ele após o login.
        memoriaBusca.limpar();
        memoriaFiltros.limpar();
        registrarPendencia(false);
        setErro('');
        setFaixa(
          pendente
            ? 'A sessão expirou. As alterações não salvas foram descartadas; entre novamente.'
            : 'A sessão expirou. Entre novamente para continuar.',
        );
        return;
      }
      if (sistemaForaDoAr(problema)) {
        setErro('');
        setFaixa(
          'Sem conexão com o SisDoc: o sistema está fora do ar ou a rede caiu. Verifique a conexão e tente de novo; ' +
            `as alterações não salvas continuam na tela. ${papelSessao.current === 'admin' ? RECORRER_ADMIN : 'Se continuar, contate o administrador.'}`,
        );
        return;
      }
      setFaixa('');
      setErro(problema instanceof Error ? problema.message : 'Erro inesperado. Contate o administrador.');
    },
    [registrarPendencia],
  );
  useEffect(() => {
    temSessao.current = sessao !== null;
    papelSessao.current = sessao?.usuario.papel ?? null;
    usuarioSessao.current = sessao?.usuario.id ?? null;
  }, [sessao]);

  // Pendências (fatia 8; FR-003; contracts/pendencias.md §1): ao entrar, ao focar a janela e no evento sisdoc:alteracao,
  // sem polling. Só para quem tem fila (o admin vê o painel, sem filas nem contadores). A falha não usa a faixa global:
  // o Início mostra o erro no lugar dos cartões e o menu fica sem contadores; só a sessão expirada segue adiante.
  const usuarioPendencias = sessao && !sessao.usuario.trocaSenhaObrigatoria ? sessao.usuario.id : null;
  const papelPendencias = sessao?.usuario.papel ?? null;
  const temFilas =
    papelPendencias !== null &&
    (['criar_rascunho', 'receber_encaminhamento', 'emitir'] as const).some((acao) =>
      perfilPermiteAcao(papelPendencias, acao),
    );
  useEffect(() => {
    if (!usuarioPendencias || !temFilas) {
      setPendenciasInicio(null);
      return;
    }
    let ativo = true;
    let sequencia = 0;
    const atualizar = () => {
      const pedido = ++sequencia;
      api
        .pendencias()
        .then((dados) => {
          if (ativo && pedido === sequencia) setPendenciasInicio({ dados, falha: null });
        })
        .catch((problema: unknown) => {
          if (!ativo || pedido !== sequencia) return;
          if (problema instanceof ErroApi && problema.status === 401) {
            tratarErro(problema);
            return;
          }
          setPendenciasInicio((atual) => ({ dados: atual?.dados ?? null, falha: detalheFalha(problema) }));
        });
    };
    // O foco que só foi a um quadro da própria página (a prévia do documento) e voltou não é "voltar à janela": a
    // janela recebe blur/focus a cada ida e volta, e cada uma pediria as pendências de novo.
    let foiAoQuadro = false;
    const aoSair = () => {
      foiAoQuadro = document.activeElement instanceof HTMLIFrameElement;
    };
    const aoFocar = () => {
      if (foiAoQuadro) {
        foiAoQuadro = false;
        return;
      }
      atualizar();
    };
    atualizar();
    window.addEventListener('blur', aoSair);
    window.addEventListener('focus', aoFocar);
    window.addEventListener('sisdoc:alteracao', atualizar);
    return () => {
      ativo = false;
      window.removeEventListener('blur', aoSair);
      window.removeEventListener('focus', aoFocar);
      window.removeEventListener('sisdoc:alteracao', atualizar);
    };
  }, [usuarioPendencias, temFilas, versaoPendencias, tratarErro]);

  const limparMensagens = useCallback(() => {
    setErro('');
    setMensagem('');
    setFaixa('');
  }, []);

  /** Chave da tela: a lista e o documento aberto dela compartilham a tela; as demais telas, por tela + entidade. */
  const chaveDe = useCallback((destino: Rota): string => {
    const grupo = grupoDaRota(destino);
    if (grupo) {
      if (destino.tela === 'lista') return `${grupo}|${destino.aba}|${destino.tipo ?? ''}`;
      if (destino.tela === 'lote') return `${grupo}|lote`;
      // A DOF e a DTC novas são telas próprias (fora da lista); continuam montadas quando o primeiro salvamento troca o
      // endereço (fatia 12 para a DTC).
      if (destino.tela === 'nova') return `${grupo}|nova`;
      // Sem lista anterior (F5, login, endereço colado): a mesma chave da lista a que o Voltar do documento leva
      // (Rascunhos, como `baseLista`), para o aviso de sucesso do Voltar não sumir com a tela remontada.
      const base = ultimaLista.current[grupo] ?? { aba: 'rascunhos' };
      return `${grupo}|${base.aba}|${base.tipo ?? ''}`;
    }
    if (destino.tela === 'inicio' || destino.tela === 'servidores' || destino.tela === 'servidor') return 'cadastro';
    if (destino.tela === 'importar' || destino.tela === 'importacoes') return 'importacao';
    return destino.tela;
  }, []);
  /** Tela + entidade, sem sub-rota (etapa, aba da ficha, vínculo): a troca dela leva o foco ao título. */
  const entidadeDe = useCallback(
    (destino: Rota): string => {
      switch (destino.tela) {
        case 'servidor':
          return `servidor|${destino.pessoaId}`;
        case 'documento':
        case 'revisao':
          return `${destino.tela}|${destino.grupo}|${destino.id}`;
        case 'nova':
          return `nova|${destino.grupo}`;
        case 'importar':
        case 'importacoes':
          return 'importacao';
        default:
          return chaveDe(destino) === destino.tela ? destino.tela : `${destino.tela}|${chaveDe(destino)}`;
      }
    },
    [chaveDe],
  );

  /**
   * Aplica a rota. `push` e `externa` (hashchange, popstate, login) trocam a tela quando a chave muda; `replace` só
   * troca o endereço da mesma tela, sem remontar (aba da ficha, vínculo, etapa, documento recém-salvo).
   */
  const aplicar = useCallback(
    (destino: Rota, modo: 'push' | 'replace' | 'externa', estado?: Record<string, unknown>) => {
      const hash = hashRota(destino);
      if (modo === 'push') {
        indiceAplicado.current += 1;
        window.history.pushState(comIndice(estado, indiceAplicado.current), '', hash);
      } else if (modo === 'replace') {
        window.history.replaceState(comIndice(estado ?? window.history.state, indiceAplicado.current), '', hash);
      } else {
        // Entrada vinda de fora: a posição gravada nela (Voltar, Avançar, F5) ou, no hash digitado, a seguinte à atual.
        const indice = indiceDoHistorico();
        if (indice === undefined) {
          indiceAplicado.current += 1;
          window.history.replaceState(comIndice(window.history.state, indiceAplicado.current), '', hash);
        } else indiceAplicado.current = indice;
      }
      hashAplicado.current = hash;
      if (destino.tela === 'lista')
        ultimaLista.current[destino.grupo] = { aba: destino.aba, ...(destino.tipo ? { tipo: destino.tipo } : {}) };
      setRota(destino);
      if (modo === 'replace') return;
      // Troca de tela já confirmada (ou sem alteração não salva): a pendência da tela anterior não vale mais.
      registrarPendencia(false);
      setMenuAberto(false);
      const novaChave = chaveDe(destino);
      // Tela ou entidade nova (também dentro da mesma chave: Início → Resultados → Ficha, lista → documento): foco no título.
      const novaEntidade = entidadeDe(destino);
      if (entidadeAtual.current !== novaEntidade) {
        entidadeAtual.current = novaEntidade;
        setTrocaFoco((atual) => atual + 1);
      }
      if (chaveAtual.current !== novaChave) {
        chaveAtual.current = novaChave;
        limparMensagens();
        setRotaMontada(destino);
        setChave(novaChave);
      }
    },
    [chaveDe, entidadeDe, registrarPendencia, limparMensagens],
  );

  /** Troca de tela ou de entidade: pede confirmação quando há alteração não salva (contracts/rotas-web.md §1). */
  const ir = useCallback(
    (destino: Rota, estado?: Record<string, unknown>): boolean => {
      if (!confirmarSaida()) return false;
      const hash = hashRota(destino);
      if (hash === window.location.hash && !estado) {
        // Mesmo endereço (clique no item do menu atual): recarrega a tela, como antes.
        registrarPendencia(false);
        limparMensagens();
        setMenuAberto(false);
        setGeracao((atual) => atual + 1);
        return true;
      }
      aplicar(destino, 'push', estado);
      return true;
    },
    [aplicar, confirmarSaida, registrarPendencia, limparMensagens],
  );

  /** Endereço pedido por uma tela: sub-rota por replaceState; troca de tela ou de entidade por pushState. */
  const aoRota = useCallback(
    (destino: Rota, modo: 'push' | 'replace', estado?: Record<string, unknown>) => {
      if (modo === 'replace') aplicar(destino, 'replace', estado);
      else ir(destino, estado);
    },
    [aplicar, ir],
  );

  /** Lê o endereço atual (início, login, hashchange): forma canônica por replaceState, sem parâmetro desconhecido. */
  const lerEndereco = useCallback(() => {
    const destino = rotaDoEndereco();
    const canonico = hashRota(destino);
    if (window.location.pathname !== '/' || window.location.hash !== canonico) {
      const atual: unknown = window.history.state;
      window.history.replaceState(atual && typeof atual === 'object' ? atual : null, '', `/${canonico}`);
    }
    return destino;
  }, []);

  // Voltar, Avançar e hash digitado: a tela segue o endereço, com confirmação se houver alteração não salva.
  const aoMudarEndereco = useRef<() => void>(() => {});
  const desfazendo = useRef(false);
  aoMudarEndereco.current = () => {
    if (window.location.hash === hashAplicado.current) {
      desfazendo.current = false;
      return;
    }
    // Volta pedida por `history.go` depois de uma saída recusada: o hashchange do movimento original ainda chega.
    if (desfazendo.current) return;
    if (!sessao || sessao.usuario.trocaSenhaObrigatoria) {
      hashAplicado.current = window.location.hash;
      return;
    }
    if (!confirmarSaida()) {
      // Recusada no Voltar/Avançar: desfaz o movimento (a entrada de destino fica intacta, com o history.state dela);
      // o popstate dessa volta chega com o hash aplicado e é ignorado. Hash digitado (entrada nova, sem posição):
      // a própria entrada nova volta ao endereço aplicado.
      const indice = indiceDoHistorico();
      if (indice !== undefined && indice !== indiceAplicado.current) {
        desfazendo.current = true;
        window.history.go(indiceAplicado.current - indice);
      } else {
        if (indice === undefined) indiceAplicado.current += 1;
        window.history.replaceState(comIndice(window.history.state, indiceAplicado.current), '', hashAplicado.current);
      }
      return;
    }
    setServidorDtc(undefined);
    setDicaDocumento(undefined);
    setDocumentoInicial(undefined);
    setPessoaNovaDof(uuidDoHistorico('pessoaNova'));
    aplicar(lerEndereco(), 'externa');
  };
  useEffect(() => {
    const mudar = () => aoMudarEndereco.current();
    window.addEventListener('hashchange', mudar);
    window.addEventListener('popstate', mudar);
    return () => {
      window.removeEventListener('hashchange', mudar);
      window.removeEventListener('popstate', mudar);
    };
  }, []);

  useEffect(() => {
    // "/" leva à busca do cabeçalho (ou à do Início); fora de campos de texto, sem buscar: a busca só roda com Enter.
    function focarBusca(evento: KeyboardEvent) {
      if (evento.key !== '/' || evento.ctrlKey || evento.altKey || evento.metaKey || evento.isComposing) return;
      const alvo = evento.target;
      if (alvo instanceof HTMLElement && (alvo.closest('input, textarea, select') || alvo.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      const campo =
        document.querySelector<HTMLInputElement>('.busca-inicio input[name="q"]') ??
        document.querySelector<HTMLInputElement>('.cabecalho input[name="q"]');
      if (campo) {
        evento.preventDefault();
        campo.focus();
      }
    }
    window.addEventListener('keydown', focarBusca);
    return () => window.removeEventListener('keydown', focarBusca);
  }, []);

  useEffect(() => {
    /** Solicita confirmação nativa ao fechar a página enquanto houver edição pendente. */
    function antesDeSair(evento: BeforeUnloadEvent) {
      if (pendencias.current) {
        evento.preventDefault();
        evento.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', antesDeSair);
    return () => window.removeEventListener('beforeunload', antesDeSair);
  }, []);

  useEffect(() => {
    let ativa = true;
    api
      .sessao()
      .then((resultado) => {
        if (!ativa) return;
        setSessao(resultado);
        setPessoaNovaDof(uuidDoHistorico('pessoaNova'));
        aplicar(lerEndereco(), 'externa');
      })
      .catch((problema: unknown) => {
        if (ativa && (!(problema instanceof ErroApi) || problema.status !== 401)) tratarErro(problema);
      })
      .finally(() => {
        if (ativa) setCarregando(false);
      });
    return () => {
      ativa = false;
    };
  }, [tratarErro, aplicar, lerEndereco]);

  // Entrar de novo no Início (vindo de outra tela) relê as pendências; a primeira tela já leu ao entrar no sistema.
  const telaPendencias = useRef<string | null>(null);
  useEffect(() => {
    const anterior = telaPendencias.current;
    telaPendencias.current = usuarioPendencias ? rota.tela : null;
    if (usuarioPendencias && rota.tela === 'inicio' && anterior !== null && anterior !== 'inicio')
      setVersaoPendencias((atual) => atual + 1);
  }, [rota.tela, usuarioPendencias]);

  // Título por tela, sem dado pessoal (contracts/rotas-web.md §1).
  const podeAbrir = sessao ? podeAbrirRota(sessao.usuario.papel, rota) : true;
  useEffect(() => {
    document.title = carregando
      ? tituloSisdoc('Carregando')
      : !sessao
        ? tituloSisdoc('Entrar')
        : sessao.usuario.trocaSenhaObrigatoria
          ? tituloSisdoc('Troca de senha')
          : !podeAbrir
            ? tituloSisdoc('Sem acesso')
            : tituloRota(rota);
  }, [carregando, sessao, podeAbrir, rota]);

  // Foco no título da tela nova (glossário da auditoria, §6 "Foco"), salvo quando a própria tela já pôs o foco num campo.
  const primeiraTela = useRef(true);
  useEffect(() => {
    if (!sessao || !chave) return;
    if (primeiraTela.current) {
      primeiraTela.current = false;
      return;
    }
    let quadros = 0;
    let pedido = 0;
    const tentar = () => {
      const ativo = document.activeElement;
      const livre = !ativo || ativo === document.body || Boolean(ativo.closest('aside, .menu-toggle'));
      if (!livre) return;
      // O título da área (Dados, Administração) não é o da tela: o foco vai para o título da seção aberta.
      const titulo = document.querySelector<HTMLElement>('.conteudo h2:not(.sr-only):not(.titulo-area)');
      if (titulo) {
        if (!titulo.hasAttribute('tabindex')) titulo.setAttribute('tabindex', '-1');
        titulo.focus();
        return;
      }
      if (++quadros < 120) pedido = requestAnimationFrame(tentar);
    };
    pedido = requestAnimationFrame(tentar);
    return () => cancelAnimationFrame(pedido);
  }, [trocaFoco, chave, geracao, sessao]);

  /** Encerra sessão no servidor somente após confirmar descarte de alterações pendentes. */
  async function sair() {
    if (!sessao || !confirmarSaida()) return;
    try {
      await api.sair(sessao.csrf);
      setSessao(null);
      memoriaBusca.limpar();
      memoriaFiltros.limpar();
      registrarPendencia(false);
      setErro('');
      setMensagem('Sessão encerrada.');
      // Saída explícita: quem entrar depois começa pelo Início, não no endereço da sessão anterior.
      window.history.replaceState(null, '', '#/inicio');
      hashAplicado.current = '#/inicio';
    } catch (problema) {
      tratarErro(problema);
    }
  }
  /** Depois do login (inclusive por sessão expirada), volta ao endereço em que o operador estava (§1). */
  const entrar = (resultado: RespostaSessao) => {
    memoriaBusca.limpar();
    memoriaFiltros.limpar();
    setSessao(resultado);
    setErro('');
    setFaixa('');
    setMensagem('');
    setServidorDtc(undefined);
    setDicaDocumento(undefined);
    setDocumentoInicial(undefined);
    // Outro usuário depois da sessão expirada começa pelo Início, como depois de "Sair": a ficha, o documento ou a
    // DTC nova (pessoa no history.state) da sessão anterior não abrem para quem não os pediu (LGPD).
    if (usuarioExpirado.current !== null && usuarioExpirado.current !== resultado.usuario.id) {
      window.history.replaceState(null, '', '#/inicio');
    }
    usuarioExpirado.current = null;
    setPessoaNovaDof(uuidDoHistorico('pessoaNova'));
    chaveAtual.current = '';
    setChave('');
    aplicar(lerEndereco(), 'externa');
  };
  const encerrarLocal = (texto: string) => {
    setSessao(null);
    memoriaBusca.limpar();
    memoriaFiltros.limpar();
    setErro('');
    setMensagem(texto);
  };
  /** Sucesso de uma ação: limpa o erro e a faixa global de sistema fora do ar, que já não vale (FR-030). */
  const informar = (texto: string) => {
    setErro('');
    setFaixa('');
    setMensagem(texto);
  };
  /** Navega pelo menu ou por um botão de tela, limpando os dados que só valiam para a tela anterior. */
  const navegar = (destino: Rota) => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    setServidorDtc(undefined);
    setDicaDocumento(undefined);
    setDocumentoInicial(undefined);
    ir(destino);
  };
  /** Busca pedida no cabeçalho ou no Início: termo só na memória da aba; resultados em `#/servidores`. */
  const buscarServidor = (busca: Consulta) => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    memoriaBusca.iniciar(busca);
    setVersaoBusca((atual) => atual + 1);
    limparMensagens();
    // Busca nova: o foco vai para o título "Resultados da busca", também quando já se está nos resultados.
    setTrocaFoco((atual) => atual + 1);
    if (window.location.hash !== '#/servidores') aplicar({ tela: 'servidores' }, 'push');
  };
  /** "Copiar como rascunho": abre direto o rascunho criado, com o aviso da origem; a saída já foi confirmada. */
  const abrirCopia = (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string) => {
    const grupo: GrupoDocumento = tipo === 'DOF' ? 'DOF' : 'DTC';
    ultimaLista.current[grupo] = { aba: 'rascunhos', ...(tipo !== 'DOF' ? { tipo } : {}) };
    setDocumentoInicial({ tipo, id: documentoId });
    registrarPendencia(false);
    aplicar(
      grupo === 'DOF' ? { tela: 'documento', grupo, id: documentoId } : { tela: 'documento', grupo, id: documentoId },
      'push',
    );
    // Faixa "Cópia de" seguida do número oficial (US6 cena 2).
    setMensagem(`Cópia de ${numero}: rascunho novo criado a partir da emissão. A emissão original não foi alterada.`);
  };
  /**
   * Linha de "Documentos deste servidor" (fatia 5): abre o documento pelo endereço próprio (fatia 6). A aba da
   * situação e o tipo vão como dica, só na memória: a lista do grupo acha o item e as ações dele.
   */
  const abrirDocumentoDaFicha = (
    tipo: 'DOF' | TipoDtc,
    documentoId: string,
    situacao: 'rascunho' | 'encaminhado' | 'conferido',
  ) => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    const aba: AbaDocumentos =
      situacao === 'conferido' ? 'conferidas' : situacao === 'encaminhado' ? 'encaminhadas' : 'rascunhos';
    const grupo: GrupoDocumento = tipo === 'DOF' ? 'DOF' : 'DTC';
    const dica: DicaDocumento = { aba, ...(tipo !== 'DOF' ? { tipo } : {}) };
    ultimaLista.current[grupo] = dica;
    setDicaDocumento(dica);
    setDocumentoInicial(undefined);
    ir(
      situacao === 'conferido'
        ? { tela: 'revisao', grupo, id: documentoId }
        : grupo === 'DOF'
          ? { tela: 'documento', grupo, id: documentoId }
          : { tela: 'documento', grupo, id: documentoId },
    );
  };
  /**
   * Documento de um cartão, de um contador ou de "Continuar de onde parei" (fatia 8): a aba vai como dica, só na
   * memória, para a lista do grupo achar o item; o conferido abre na revisão.
   */
  const abrirDocumentoPendente = (grupo: GrupoDocumento, documentoId: string, aba: AbaDocumentos) => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    const dica: DicaDocumento = { aba };
    ultimaLista.current[grupo] = dica;
    setServidorDtc(undefined);
    setDicaDocumento(dica);
    setDocumentoInicial(undefined);
    ir(
      aba === 'conferidas'
        ? { tela: 'revisao', grupo, id: documentoId }
        : grupo === 'DOF'
          ? { tela: 'documento', grupo, id: documentoId }
          : { tela: 'documento', grupo, id: documentoId },
    );
  };
  /**
   * Destino de uma contagem (FR-023): um documento só abre o documento; um grupo só, a lista da aba; no cartão com
   * os dois grupos, cada botão leva à lista do seu grupo. Do menu, sem grupo definido (zero ou os dois), vai ao Início.
   */
  const abrirContagem = (aba: AbaDocumentos, contagem: ContagemPendencia, grupo?: GrupoDocumento) => {
    if (contagem.unicoDocumentoId) {
      abrirDocumentoPendente(contagem.DOF === 1 ? 'DOF' : 'DTC', contagem.unicoDocumentoId, aba);
      return;
    }
    const destino =
      grupo ?? (contagem.DOF > 0 && contagem.DTC === 0 ? 'DOF' : contagem.DTC > 0 && contagem.DOF === 0 ? 'DTC' : null);
    navegar(destino ? { tela: 'lista', grupo: destino, aba } : { tela: 'inicio' });
  };
  /**
   * "Tentar de novo" das pendências: tira a falha antes de pedir de novo, para o clique ter retorno (sem dados, o
   * Início volta a "Carregando"; com dados, o aviso de desatualização some até a resposta), como no painel do admin.
   */
  const tentarDeNovoPendencias = () => {
    setPendenciasInicio((atual) => ({ dados: atual?.dados ?? null, falha: null }));
    setVersaoPendencias((atual) => atual + 1);
  };
  const abrirRecente = (item: RecenteArmazenado, situacao: SituacaoRecente | null) => {
    if (item.t === 'servidor') {
      navegar({ tela: 'servidor', pessoaId: item.id, ...(item.v ? { vinculo: item.v } : {}) });
      return;
    }
    abrirDocumentoPendente(item.t === 'dof' ? 'DOF' : 'DTC', item.id, situacao ?? 'rascunhos');
  };
  // Botões pela matriz única de @sisdoc/contratos (FR-035): nenhum papel fixo no código da tela.
  const podeSalvar = Boolean(sessao && perfilPermiteAcao(sessao.usuario.papel, 'criar_rascunho'));
  const secoesDados = sessao ? secoesPermitidas(SECOES_DADOS, sessao.usuario.papel) : [];
  const secoesAdministracao = sessao ? secoesPermitidas(SECOES_ADMINISTRACAO, sessao.usuario.papel) : [];
  const itensMenu: ItemMenu[] = [
    ...ITENS_MENU,
    ...(secoesDados.length
      ? [
          {
            id: 'dados',
            titulo: 'Dados',
            subtitulo: 'Importar planilhas e atualização automática',
            destino: rotaDaSecao(secoesDados[0][0]),
            ativo: (atual: Rota) => telaDeDados(atual.tela),
          },
        ]
      : []),
    ...(secoesAdministracao.length
      ? [
          {
            id: 'administracao',
            titulo: 'Administração',
            subtitulo: 'Usuários e auditoria',
            destino: rotaDaSecao(secoesAdministracao[0][0]),
            ativo: (atual: Rota) => telaDeAdministracao(atual.tela),
          },
        ]
      : []),
  ];
  /** A DOF e a DTC novas continuam montadas depois do primeiro salvamento, quando o endereço vira o do documento. */
  const exibida: Rota =
    rotaMontada.tela === 'nova' &&
    rota.tela === 'documento' &&
    rota.grupo === rotaMontada.grupo &&
    chave === chaveDe(rotaMontada)
      ? rotaMontada
      : rota;
  const grupoExibido = grupoDaRota(exibida);
  // "Continuar de onde parei" (fatia 8; FR-024): o servidor ou o documento aberto vai ao navegador só por identificadores.
  const recenteExibido: NovoRecente | null =
    !sessao || sessao.usuario.trocaSenhaObrigatoria || !podeAbrirRota(sessao.usuario.papel, exibida)
      ? null
      : exibida.tela === 'servidor'
        ? { t: 'servidor', id: exibida.pessoaId, ...(exibida.vinculo ? { v: exibida.vinculo } : {}) }
        : exibida.tela === 'documento' || exibida.tela === 'revisao'
          ? { t: exibida.grupo === 'DOF' ? 'dof' : 'dtc', id: exibida.id }
          : null;
  const chaveRecente = recenteExibido
    ? [recenteExibido.t, recenteExibido.id, recenteExibido.t === 'servidor' ? (recenteExibido.v ?? '') : ''].join('|')
    : '';
  const usuarioRecentes = sessao?.usuario.id ?? null;
  const recenteAtual = useRef(recenteExibido);
  recenteAtual.current = recenteExibido;
  useEffect(() => {
    if (usuarioRecentes && recenteAtual.current) registrarRecente(usuarioRecentes, recenteAtual.current);
  }, [usuarioRecentes, chaveRecente]);
  const baseLista: BaseLista =
    exibida.tela === 'lista'
      ? { aba: exibida.aba, ...(exibida.tipo ? { tipo: exibida.tipo } : {}) }
      : exibida.tela === 'lote'
        ? { aba: 'conferidas' }
        : grupoExibido
          ? (ultimaLista.current[grupoExibido] ?? dicaDocumento ?? { aba: 'rascunhos' })
          : { aba: 'rascunhos' };

  /**
   * Contadores do menu (FR-003): "Devolvidas a mim" e, só para quem recebe encaminhamentos, "Aguardando minha
   * conferência". Mesmo destino do cartão; sem leitura própria (usam as pendências da aplicação).
   */
  function contadoresMenu() {
    const dados = pendenciasInicio?.dados;
    if (!dados) return null;
    const contadores = (
      [
        ['Devolvidas a mim', 'devolvidas', dados.devolvidasAMim],
        ['Aguardando minha conferência', 'encaminhadas', dados.aguardandoMinhaConferencia],
      ] as const
    ).flatMap(([titulo, aba, contagem]) => (contagem ? [{ titulo, aba, contagem }] : []));
    if (!contadores.length) return null;
    return (
      <div className="contadores-menu">
        {contadores.map(({ titulo, aba, contagem }) => (
          <button key={titulo} type="button" className="contador-menu" onClick={() => abrirContagem(aba, contagem)}>
            {`${titulo}: `}
            <span className="contador-aba">{contagem.DOF + contagem.DTC}</span>
          </button>
        ))}
      </div>
    );
  }

  function secoes(
    rotulo: string,
    titulo: string,
    lista: ReadonlyArray<readonly [string, string, string]>,
    atual: (tela: string) => boolean,
  ) {
    return (
      <>
        <h2 className="titulo-area">{titulo}</h2>
        <nav className="abas-documentos" aria-label={rotulo}>
          {lista.map(([destino, nome]) => (
            <button
              type="button"
              className="secundario"
              key={destino}
              aria-current={atual(destino) ? 'page' : undefined}
              onClick={() => navegar(rotaDaSecao(destino as 'importar' | 'atualizacao' | 'usuarios' | 'auditoria'))}
            >
              {nome}
            </button>
          ))}
        </nav>
      </>
    );
  }

  /** Trilha da tela exibida (T124a), em `<nav aria-label="Trilha">`, com o último nível em `aria-current="page"`. */
  function trilha(papel: RespostaSessao['usuario']['papel']) {
    if (!podeAbrirRota(papel, exibida)) return null;
    const niveis = trilhaDa(exibida, (grupo) => ultimaLista.current[grupo], {
      dados: secoesDados[0] ? rotaDaSecao(secoesDados[0][0]) : null,
      administracao: secoesAdministracao[0] ? rotaDaSecao(secoesAdministracao[0][0]) : null,
    });
    if (!niveis.length) return null;
    return (
      <nav className="trilha" aria-label="Trilha">
        <ol>
          {niveis.map((nivel, indice) => (
            <li key={`${indice}-${nivel.rotulo}`}>
              {indice > 0 && (
                <span className="separador-trilha" aria-hidden="true">
                  ›
                </span>
              )}
              {indice < niveis.length - 1 && nivel.destino ? (
                <button type="button" className="link-trilha" onClick={() => navegar(nivel.destino!)}>
                  {nivel.rotulo}
                </button>
              ) : (
                <span aria-current={indice === niveis.length - 1 ? 'page' : undefined}>{nivel.rotulo}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
    );
  }

  function tela(papel: RespostaSessao['usuario']['papel'], csrf: string) {
    if (!podeAbrirRota(papel, exibida))
      return (
        <section className="painel sem-acesso" aria-labelledby="sem-acesso-titulo">
          <h2 id="sem-acesso-titulo" tabIndex={-1}>
            Sem acesso
          </h2>
          <p>
            Seu perfil não permite abrir esta tela. Se o acesso for necessário para o seu trabalho, peça ao
            administrador.
          </p>
          <button type="button" onClick={() => navegar({ tela: 'inicio' })}>
            Voltar ao Início
          </button>
        </section>
      );
    switch (exibida.tela) {
      case 'inicio':
      case 'servidores':
      case 'servidor':
        return (
          <Servidores
            csrf={csrf}
            podeSalvar={podeSalvar}
            rota={exibida}
            versaoBusca={versaoBusca}
            inicio={
              <Inicio
                papel={papel}
                usuarioId={sessao!.usuario.id}
                pendencias={pendenciasInicio}
                onAbrirContagem={abrirContagem}
                onAbrirRecente={abrirRecente}
                onIr={navegar}
                onTentarDeNovo={tentarDeNovoPendencias}
                onErro={tratarErro}
              />
            }
            onRota={aoRota}
            onBuscar={buscarServidor}
            onNovaDtc={(tipo, servidor) => {
              if (!podeSalvar || !confirmarSaida()) return;
              registrarPendencia(false);
              setServidorDtc(servidor);
              ir({ tela: 'nova', grupo: 'DTC', vinculo: servidor.vinculoId, tipo }, { pessoaNova: servidor.pessoaId });
            }}
            onCalcularDof={(pessoaId, vinculoId) => {
              if (!confirmarSaida()) return;
              registrarPendencia(false);
              setPessoaNovaDof(pessoaId);
              ir({ tela: 'nova', grupo: 'DOF', vinculo: vinculoId }, { pessoaNova: pessoaId });
            }}
            onAbrirDocumento={abrirDocumentoDaFicha}
            {...(podeSalvar
              ? {
                  onAbrirCopia: (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string) => {
                    setServidorDtc(undefined);
                    setDicaDocumento(undefined);
                    abrirCopia(tipo, documentoId, numero);
                  },
                }
              : {})}
            onErro={tratarErro}
            onLimpar={limparMensagens}
            onPendente={registrarPendencia}
            confirmarSaida={confirmarSaida}
          />
        );
      case 'nova':
        if (exibida.grupo === 'DOF')
          return (
            <NovaDof
              pessoaId={pessoaNovaDof ?? uuidDoHistorico('pessoaNova') ?? null}
              vinculoId={exibida.vinculo ?? null}
              csrf={csrf}
              papel={papel}
              onRota={aoRota}
              onErro={tratarErro}
              onLimpar={limparMensagens}
              onPendente={registrarPendencia}
              confirmarSaida={confirmarSaida}
            />
          );
        // Fatia 12 (US4 cena 2): a DTC nova abre pela ficha, com o tipo e o vínculo, direto no assistente por etapas.
        return (
          <NovaDtc
            pessoaId={servidorDtc?.pessoaId ?? uuidDoHistorico('pessoaNova') ?? null}
            servidor={servidorDtc ?? null}
            vinculoId={exibida.vinculo ?? null}
            tipo={exibida.tipo ?? null}
            csrf={csrf}
            papel={papel}
            onRota={aoRota}
            onConcluida={(aviso) => {
              registrarPendencia(false);
              if (ir({ tela: 'lista', grupo: 'DTC', aba: 'conferidas' })) informar(aviso);
            }}
            onErro={tratarErro}
            onLimpar={limparMensagens}
            onPendente={registrarPendencia}
            confirmarSaida={confirmarSaida}
          />
        );
      case 'lista':
      case 'documento':
      case 'revisao':
      case 'lote':
        return lista(papel, csrf);
      case 'emitidos':
        return (
          <Emitidos
            csrf={csrf}
            papel={papel}
            filtros={exibida.filtros}
            onFiltros={(filtros) => aplicar({ tela: 'emitidos', filtros }, 'replace')}
            onErro={tratarErro}
            onLimpar={limparMensagens}
            onPendente={registrarPendencia}
            confirmarSaida={confirmarSaida}
            {...(podeSalvar ? { onAbrirCopia: abrirCopia } : {})}
          />
        );
      case 'importar':
      case 'importacoes':
      case 'atualizacao':
        return (
          <>
            {secoes('Seções de Dados', 'Dados', secoesDados, (destino) =>
              destino === 'importar'
                ? exibida.tela === 'importar' || exibida.tela === 'importacoes'
                : destino === exibida.tela,
            )}
            {exibida.tela === 'atualizacao' ? (
              <SincronizacaoAdmin csrf={csrf} onErro={tratarErro} onMensagem={informar} />
            ) : (
              <ImportacaoAdmin
                csrf={csrf}
                aba={exibida.tela === 'importacoes' ? 'realizadas' : 'importar'}
                onAba={(aba) => aplicar({ tela: aba === 'realizadas' ? 'importacoes' : 'importar' }, 'replace')}
                onErro={tratarErro}
                onMensagem={informar}
              />
            )}
          </>
        );
      case 'usuarios':
      case 'auditoria':
        return (
          <>
            {secoes(
              'Seções da Administração',
              'Administração',
              secoesAdministracao,
              (destino) => destino === exibida.tela,
            )}
            {exibida.tela === 'usuarios' ? (
              <Usuarios
                sessao={sessao!}
                onErro={tratarErro}
                onMensagem={informar}
                onSessaoEncerrada={encerrarLocal}
                onPendente={registrarPendencia}
                confirmarSaida={confirmarSaida}
              />
            ) : (
              <Auditoria
                filtros={exibida.filtros}
                onFiltros={(filtros) => aplicar({ tela: 'auditoria', filtros }, 'replace')}
                onErro={tratarErro}
              />
            )}
          </>
        );
    }
  }

  function lista(papel: RespostaSessao['usuario']['papel'], csrf: string) {
    const grupo = grupoExibido ?? 'DOF';
    const documento =
      exibida.tela === 'documento'
        ? { id: exibida.id, ...(exibida.etapa ? { etapa: exibida.etapa } : {}) }
        : exibida.tela === 'revisao'
          ? { id: exibida.id, revisao: true }
          : undefined;
    return (
      <ListaDocumentosTela
        grupo={grupo}
        aba={baseLista.aba}
        {...(grupo === 'DTC' && baseLista.tipo ? { tipo: baseLista.tipo } : {})}
        csrf={csrf}
        papel={papel}
        {...(documento ? { documento } : {})}
        {...(exibida.tela === 'lote' ? { fila: filaDoHistorico() } : {})}
        {...(dicaDocumento ? { dica: dicaDocumento } : {})}
        {...(documentoInicial ? { documentoInicial } : {})}
        onRota={aoRota}
        onBuscarServidor={() => navegar({ tela: 'inicio' })}
        onErro={tratarErro}
        onLimpar={limparMensagens}
        onPendente={registrarPendencia}
        confirmarSaida={confirmarSaida}
      />
    );
  }

  return (
    <ProvedorConfirmacao>
      <div className={`pagina${sessao ? '' : ' sem-sessao'}`}>
        {sessao && (
          <aside className={`barra-lateral${menuAberto ? ' aberta' : ''}`} aria-label="Menu principal">
            <div className="identidade">
              <span className="marca">SisDoc</span>
              <span>SEMAD · Declarações funcionais</span>
            </div>
            {sessao && !sessao.usuario.trocaSenhaObrigatoria && (
              <>
                <button
                  type="button"
                  className="menu-toggle"
                  aria-expanded={menuAberto}
                  aria-controls="navegacao-principal"
                  onClick={() => setMenuAberto((valor) => !valor)}
                >
                  Menu
                </button>
                <nav id="navegacao-principal" aria-label="Navegação">
                  {itensMenu.map((item) => (
                    <Fragment key={item.id}>
                      <button
                        type="button"
                        aria-current={item.ativo(rota) ? 'page' : undefined}
                        aria-describedby={`menu-${item.id}-subtitulo`}
                        onClick={() => navegar(item.destino)}
                      >
                        <span className="titulo-menu">{item.titulo}</span>
                        <span className="subtitulo-menu" id={`menu-${item.id}-subtitulo`} aria-hidden="true">
                          {item.subtitulo}
                        </span>
                      </button>
                      {item.id === 'inicio' && contadoresMenu()}
                    </Fragment>
                  ))}
                </nav>
              </>
            )}
            {sessao && (
              <div className="usuario-local">
                <p>
                  Conectado como <strong>{sessao.usuario.nome}</strong> — {nomesPerfis[sessao.usuario.papel]}.
                </p>
                <button type="button" className="secundario" onClick={sair}>
                  Sair
                </button>
              </div>
            )}
          </aside>
        )}
        <div className="area-principal">
          <header className="cabecalho">
            {sessao && !sessao.usuario.trocaSenhaObrigatoria ? (
              <BuscaGlobal onBuscar={buscarServidor} onErro={tratarErro} />
            ) : (
              <span>Declarações funcionais e de tempo de contribuição</span>
            )}
            {sessao && !sessao.usuario.trocaSenhaObrigatoria ? (
              <EstadoSincronizacao key={`estado-${chave}-${geracao}`} />
            ) : (
              <span
                className="estado-fonte"
                role="status"
                tabIndex={0}
                title="Acesse o SisDoc para verificar a situação da sincronização."
                aria-label="Acesse o SisDoc para verificar a situação da sincronização."
              >
                <span className="ponto-status atencao" aria-hidden="true" />
              </span>
            )}
          </header>
          {faixa && (
            <div className="faixa-global aviso erro" role="alert">
              {faixa}
            </div>
          )}
          {!sessao && (erro || mensagem) && (
            <div className="mensagens-sessao">
              {erro && (
                <p className="aviso erro" role="alert">
                  {erro}
                </p>
              )}
              {mensagem && (
                <p className="aviso sucesso" role="status">
                  {mensagem}
                </p>
              )}
            </div>
          )}
          <main>
            <div className="conteudo">
              <h1 className="sr-only">DOF e DTC</h1>
              {sessao && erro && (
                <p className="aviso erro" role="alert">
                  {erro}
                </p>
              )}
              {sessao && mensagem && (
                <p className="aviso sucesso" role="status">
                  {mensagem}
                </p>
              )}
              {carregando ? (
                <p role="status">Verificando sessão...</p>
              ) : !sessao ? (
                <Login onEntrar={entrar} onErro={tratarErro} />
              ) : sessao.usuario.trocaSenhaObrigatoria ? (
                <TrocaSenha
                  sessao={sessao}
                  onConcluir={() => encerrarLocal('Senha alterada. Entre novamente.')}
                  onErro={tratarErro}
                />
              ) : chave ? (
                <ProtecaoTela key={`${chave}-${geracao}`} confirmarSaida={confirmarSaida}>
                  <Suspense fallback={<p role="status">Carregando tela...</p>}>
                    {alteracoesPendentes && (
                      <p className="etiqueta" role="status">
                        Há alterações não salvas.
                      </p>
                    )}
                    <AvisoSincronizacao key={`situacao-${chave}-${geracao}`} />
                    {trilha(sessao.usuario.papel)}
                    {tela(sessao.usuario.papel, sessao.csrf)}
                  </Suspense>
                </ProtecaoTela>
              ) : null}
            </div>
          </main>
        </div>
      </div>
    </ProvedorConfirmacao>
  );
}
