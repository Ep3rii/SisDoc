import { perfilPermiteAcao } from '@sisdoc/contratos';
import { useCallback, useEffect, useRef, useState, type JSX, type RefObject } from 'react';
import '../compartilhado/estilos.css';
import { ProvedorConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { criarAcoesDocumentos } from './acoes/acoes-documentos';
import { criarAcoesNavegacao } from './acoes/acoes-navegacao';
import { criarAcoesSessao } from './acoes/acoes-sessao';
import { LayoutAplicacao } from './layout/layout-aplicacao';
import { useAtalhoBusca } from './navegacao/use-atalho-busca';
import { useEnderecoExterno } from './navegacao/use-endereco-externo';
import { useNavegacao } from './navegacao/use-navegacao';
import { useRegistroRecente } from './navegacao/use-registro-recente';
import { useFocoNoTitulo, useTituloDocumento } from './navegacao/use-titulo-e-foco';
import { usePendenciasAplicacao, useReleituraNoInicio } from './pendencias/use-pendencias-aplicacao';
import { podeAbrirRota, SECOES_ADMINISTRACAO, SECOES_DADOS, secoesPermitidas } from './permissoes-rota';
import { useSessaoAplicacao } from './sessao/use-sessao-aplicacao';
import { useSessaoInicial } from './sessao/use-sessao-inicial';
import { baseListaExibida, recenteDaRota, rotaExibida } from './telas-rota';
import type { DadosProximaTela, PendenciaGlobal } from './tipos-aplicacao';
import type { Servidor } from '../dtc/contexto';
import type { DicaDocumento, DocumentoInicial } from '../documentos/lista-documentos';

/** Alterações não salvas da tela aberta e a única confirmação nativa de saída (R12: resposta síncrona). */
function usePendenciaGlobal(): PendenciaGlobal {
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
  return { pendencias, alteracoesPendentes, registrarPendencia, confirmarSaida };
}

/** Solicita confirmação nativa ao fechar a página enquanto houver edição pendente. */
function useAvisoAoFecharPagina(pendencias: RefObject<boolean>): void {
  useEffect(() => {
    function antesDeSair(evento: BeforeUnloadEvent): void {
      if (!pendencias.current) return;
      evento.preventDefault();
      evento.returnValue = '';
    }
    window.addEventListener('beforeunload', antesDeSair);
    return () => window.removeEventListener('beforeunload', antesDeSair);
  }, [pendencias]);
}

/** Dados que não vão ao endereço, só para a próxima tela; sem efeitos. */
function useDadosProximaTela(): DadosProximaTela {
  const [versaoBusca, setVersaoBusca] = useState(0);
  const [servidorDtc, setServidorDtc] = useState<Servidor | undefined>();
  const [dicaDocumento, setDicaDocumento] = useState<DicaDocumento | undefined>();
  const [documentoInicial, setDocumentoInicial] = useState<DocumentoInicial | undefined>();
  const [pessoaNovaDof, setPessoaNovaDof] = useState<string | undefined>();
  const limparDadosDaProximaTela = (): void => {
    setServidorDtc(undefined);
    setDicaDocumento(undefined);
    setDocumentoInicial(undefined);
  };
  return {
    servidorDtc,
    setServidorDtc,
    dicaDocumento,
    setDicaDocumento,
    documentoInicial,
    setDocumentoInicial,
    pessoaNovaDof,
    setPessoaNovaDof,
    versaoBusca,
    setVersaoBusca,
    limparDadosDaProximaTela,
  };
}

/**
 * Compõe navegação por perfil, sessão e proteção global de alterações não salvas. Os hooks seguem a ordem original
 * dos efeitos (sessão, pendências, endereço, atalho, fechar a página, sessão inicial, releitura, título, foco,
 * recentes): os efeitos dos filhos rodam antes, e os da App, nesta ordem.
 */
export function App(): JSX.Element {
  const pendencia = usePendenciaGlobal();
  const { registrarPendencia, confirmarSaida } = pendencia;
  const sessaoApp = useSessaoAplicacao(registrarPendencia, pendencia.pendencias);
  const { sessao, tratarErro } = sessaoApp;
  const proxima = useDadosProximaTela();
  const pendenciasApp = usePendenciasAplicacao(sessao, tratarErro);
  const navegacao = useNavegacao(registrarPendencia, sessaoApp.limparMensagens, confirmarSaida);
  const { rota, aplicar, chave, ultimaLista } = navegacao;
  const { hashAplicado, indiceAplicado } = navegacao;
  useEnderecoExterno({ sessao, confirmarSaida, aplicar, hashAplicado, indiceAplicado, proxima });
  useAtalhoBusca();
  useAvisoAoFecharPagina(pendencia.pendencias);
  const { setSessao, setCarregando } = sessaoApp;
  useSessaoInicial({ tratarErro, aplicar, setSessao, setPessoaNovaDof: proxima.setPessoaNovaDof, setCarregando });
  useReleituraNoInicio(rota.tela, pendenciasApp.usuarioPendencias, pendenciasApp.setVersaoPendencias);
  const podeAbrir = sessao ? podeAbrirRota(sessao.usuario.papel, rota) : true;
  useTituloDocumento(sessaoApp.carregando, sessao, podeAbrir, rota);
  useFocoNoTitulo(navegacao.trocaFoco, chave, navegacao.geracao, sessao);
  const exibida = rotaExibida(rota, navegacao.rotaMontada, chave, ultimaLista.current);
  useRegistroRecente(sessao?.usuario.id ?? null, recenteDaRota(sessao, exibida));
  // Botões pela matriz única de @sisdoc/contratos (FR-035): nenhum papel fixo no código da tela.
  const podeSalvar = Boolean(sessao && perfilPermiteAcao(sessao.usuario.papel, 'criar_rascunho'));
  const contexto = { ...pendencia, ...sessaoApp, ...proxima, ...navegacao, podeSalvar };
  const acoesSessao = criarAcoesSessao(contexto);
  const aplicacao = {
    ...contexto,
    ...acoesSessao,
    ...criarAcoesNavegacao(contexto),
    ...criarAcoesDocumentos(contexto, acoesSessao.informar),
    ...pendenciasApp,
    exibida,
    baseLista: baseListaExibida(exibida, ultimaLista.current, proxima.dicaDocumento),
    secoesDados: sessao ? secoesPermitidas(SECOES_DADOS, sessao.usuario.papel) : [],
    secoesAdministracao: sessao ? secoesPermitidas(SECOES_ADMINISTRACAO, sessao.usuario.papel) : [],
  };
  return (
    <ProvedorConfirmacao>
      <LayoutAplicacao aplicacao={aplicacao} />
    </ProvedorConfirmacao>
  );
}
