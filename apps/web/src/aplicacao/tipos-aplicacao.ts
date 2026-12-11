import type {
  AbaDocumentos,
  ContagemPendencia,
  RecenteArmazenado,
  RespostaSessao,
  SituacaoRecente,
  TipoDtc,
} from '@sisdoc/contratos';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Consulta } from '../cadastro/busca/memoria-busca';
import type { DicaDocumento, DocumentoInicial } from '../documentos/lista-documentos';
import type { Servidor } from '../dtc/contexto';
import type { EstadoPendencias } from '../inicio/pendencias-inicio';
import type { SECOES_ADMINISTRACAO, SECOES_DADOS } from './permissoes-rota';
import type { Rota } from './rotas';
import type { BaseLista, GrupoDocumento, UltimasListas } from './telas-rota';

export type Definir<T> = Dispatch<SetStateAction<T>>;
export type EstadoHistorico = Record<string, unknown>;
/** `push` e `externa` (hashchange, popstate, login) trocam a tela quando a chave muda; `replace` só troca o endereço. */
export type ModoRota = 'push' | 'replace' | 'externa';
export type AplicarRota = (destino: Rota, modo: ModoRota, estado?: EstadoHistorico) => void;
export type IrPara = (destino: Rota, estado?: EstadoHistorico) => boolean;
export type AoRota = (destino: Rota, modo: 'push' | 'replace', estado?: EstadoHistorico) => void;
export type TratarErro = (problema: unknown) => void;
export type SituacaoNaFicha = 'rascunho' | 'encaminhado' | 'conferido';

/** Alterações não salvas da tela aberta: a confirmação de saída e o aviso ao fechar a página dependem delas. */
export type PendenciaGlobal = {
  pendencias: RefObject<boolean>;
  alteracoesPendentes: boolean;
  registrarPendencia: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

export type SessaoAplicacao = {
  sessao: RespostaSessao | null;
  setSessao: Definir<RespostaSessao | null>;
  carregando: boolean;
  setCarregando: Definir<boolean>;
  mensagem: string;
  setMensagem: Definir<string>;
  erro: string;
  setErro: Definir<string>;
  /** Faixa global: só sessão expirada ou sistema fora do ar (FR-030). */
  faixa: string;
  setFaixa: Definir<string>;
  /** Usuário da sessão que expirou: outro usuário que entrar depois começa pelo Início, não na tela dele (LGPD). */
  usuarioExpirado: RefObject<string | null>;
  tratarErro: TratarErro;
  limparMensagens: () => void;
};

/** Dados que não vão ao endereço, só para a próxima tela: servidor da DTC nova, dica e rascunho da cópia. */
export type DadosProximaTela = {
  servidorDtc: Servidor | undefined;
  setServidorDtc: Definir<Servidor | undefined>;
  dicaDocumento: DicaDocumento | undefined;
  setDicaDocumento: Definir<DicaDocumento | undefined>;
  documentoInicial: DocumentoInicial | undefined;
  setDocumentoInicial: Definir<DocumentoInicial | undefined>;
  /** Pessoa da DOF nova aberta pela ficha (só o UUID, também no history.state). */
  pessoaNovaDof: string | undefined;
  setPessoaNovaDof: Definir<string | undefined>;
  /** Busca nova pedida: o termo fica só na memória da aba (memoriaBusca). */
  versaoBusca: number;
  setVersaoBusca: Definir<number>;
  limparDadosDaProximaTela: () => void;
};

export type EstadoRota = {
  rota: Rota;
  setRota: Definir<Rota>;
  /** Rota de quando a tela montou: a DOF nova continua montada quando o endereço vira o do documento salvo. */
  rotaMontada: Rota;
  setRotaMontada: Definir<Rota>;
  /** Chave da tela = tela + entidade (R11); muda só com pushState ou navegação externa, nunca com replaceState. */
  chave: string;
  setChave: Definir<string>;
  /** Recarga pedida para a mesma rota (clicar de novo no item do menu atual). */
  geracao: number;
  setGeracao: Definir<number>;
  trocaFoco: number;
  setTrocaFoco: Definir<number>;
  menuAberto: boolean;
  setMenuAberto: Definir<boolean>;
  chaveAtual: RefObject<string>;
  /** Hash já aplicado: o hashchange/popstate de uma troca feita aqui mesmo é ignorado. */
  hashAplicado: RefObject<string>;
  /** Posição, na pilha desta aba, da entrada aplicada: a saída recusada no Voltar/Avançar desfaz o movimento. */
  indiceAplicado: RefObject<number>;
  /** Tela + entidade aplicada (sem sub-rota): quando muda, o foco vai para o título da tela nova. */
  entidadeAtual: RefObject<string>;
  ultimaLista: RefObject<UltimasListas>;
};

export type NavegacaoAplicacao = EstadoRota & {
  aplicar: AplicarRota;
  ir: IrPara;
  aoRota: AoRota;
  /** Esquece a tela montada (login): a próxima rota aplicada monta a tela de novo. */
  esquecerTela: () => void;
  pedirFocoNoTitulo: () => void;
};

export type PendenciasAplicacao = {
  pendenciasInicio: EstadoPendencias | null;
  usuarioPendencias: string | null;
  setVersaoPendencias: Definir<number>;
  tentarDeNovoPendencias: () => void;
};

/** Tudo o que as ações da aplicação leem: estado e funções dos hooks da App. */
export type ContextoAcoes = PendenciaGlobal &
  SessaoAplicacao &
  DadosProximaTela &
  NavegacaoAplicacao & {
    podeSalvar: boolean;
  };

export type AcoesSessao = {
  sair: () => Promise<void>;
  entrar: (resultado: RespostaSessao) => void;
  encerrarLocal: (texto: string) => void;
  /** Sucesso de uma ação: limpa o erro e a faixa global de sistema fora do ar, que já não vale (FR-030). */
  informar: (texto: string) => void;
};

export type AcoesNavegacao = {
  navegar: (destino: Rota) => void;
  buscarServidor: (busca: Consulta) => void;
  abrirDocumentoPendente: (grupo: GrupoDocumento, documentoId: string, aba: AbaDocumentos) => void;
  abrirContagem: (aba: AbaDocumentos, contagem: ContagemPendencia, grupo?: GrupoDocumento) => void;
  abrirRecente: (item: RecenteArmazenado, situacao: SituacaoRecente | null) => void;
};

export type AcoesDocumentos = {
  abrirCopia: (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string) => void;
  abrirCopiaDaFicha: (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string) => void;
  abrirDocumentoDaFicha: (tipo: 'DOF' | TipoDtc, documentoId: string, situacao: SituacaoNaFicha) => void;
  novaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
  calcularDof: (pessoaId: string, vinculoId: string) => void;
  concluirDtc: (aviso: string) => void;
};

/** O que a App entrega ao layout e às telas: estado, ações e o que deriva da rota exibida. */
export type Aplicacao = ContextoAcoes &
  AcoesSessao &
  AcoesNavegacao &
  AcoesDocumentos &
  PendenciasAplicacao & {
    exibida: Rota;
    baseLista: BaseLista;
    secoesDados: (typeof SECOES_DADOS)[number][];
    secoesAdministracao: (typeof SECOES_ADMINISTRACAO)[number][];
  };
