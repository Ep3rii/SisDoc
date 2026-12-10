import type { AbaDocumentos, ContagemPendencia, RecenteArmazenado, SituacaoRecente } from '@sisdoc/contratos';
import { memoriaBusca, type Consulta } from '../../cadastro/contexto';
import type { DicaDocumento } from '../../documentos/lista-documentos';
import type { Rota } from '../rotas';
import { rotaDoDocumentoNaAba, type GrupoDocumento } from '../telas-rota';
import type { AcoesNavegacao, ContextoAcoes } from '../tipos-aplicacao';

/** Grupo de destino de uma contagem sem grupo definido: só quando um dos dois tem documentos. */
function grupoDaContagem(contagem: ContagemPendencia): GrupoDocumento | null {
  if (contagem.DOF > 0 && contagem.DTC === 0) return 'DOF';
  if (contagem.DTC > 0 && contagem.DOF === 0) return 'DTC';
  return null;
}

/** Ações de navegação, recriadas a cada render (como antes): nenhuma entra em dependência de efeito. */
export function criarAcoesNavegacao(contexto: ContextoAcoes): AcoesNavegacao {
  const { confirmarSaida, registrarPendencia } = contexto;
  /** Navega pelo menu ou por um botão de tela, limpando os dados que só valiam para a tela anterior. */
  const navegar = (destino: Rota): void => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    contexto.limparDadosDaProximaTela();
    contexto.ir(destino);
  };
  /** Busca pedida no cabeçalho ou no Início: termo só na memória da aba; resultados em `#/servidores`. */
  const buscarServidor = (busca: Consulta): void => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    memoriaBusca.iniciar(busca);
    contexto.setVersaoBusca((atual) => atual + 1);
    contexto.limparMensagens();
    // Busca nova: o foco vai para o título "Resultados da busca", também quando já se está nos resultados.
    contexto.pedirFocoNoTitulo();
    if (window.location.hash !== '#/servidores') contexto.aplicar({ tela: 'servidores' }, 'push');
  };
  /**
   * Documento de um cartão, de um contador ou de "Continuar de onde parei" (fatia 8): a aba vai como dica, só na
   * memória, para a lista do grupo achar o item; o conferido abre na revisão.
   */
  const abrirDocumentoPendente = (grupo: GrupoDocumento, documentoId: string, aba: AbaDocumentos): void => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    const dica: DicaDocumento = { aba };
    contexto.ultimaLista.current[grupo] = dica;
    contexto.setServidorDtc(undefined);
    contexto.setDicaDocumento(dica);
    contexto.setDocumentoInicial(undefined);
    contexto.ir(rotaDoDocumentoNaAba(grupo, documentoId, aba));
  };
  /**
   * Destino de uma contagem (FR-023): um documento só abre o documento; um grupo só, a lista da aba; no cartão com
   * os dois grupos, cada botão leva à lista do seu grupo. Do menu, sem grupo definido (zero ou os dois), vai ao Início.
   */
  const abrirContagem = (aba: AbaDocumentos, contagem: ContagemPendencia, grupo?: GrupoDocumento): void => {
    if (contagem.unicoDocumentoId) {
      abrirDocumentoPendente(contagem.DOF === 1 ? 'DOF' : 'DTC', contagem.unicoDocumentoId, aba);
      return;
    }
    const destino = grupo ?? grupoDaContagem(contagem);
    navegar(destino ? { tela: 'lista', grupo: destino, aba } : { tela: 'inicio' });
  };
  const abrirRecente = (item: RecenteArmazenado, situacao: SituacaoRecente | null): void => {
    if (item.t === 'servidor') {
      navegar({ tela: 'servidor', pessoaId: item.id, ...(item.v ? { vinculo: item.v } : {}) });
      return;
    }
    abrirDocumentoPendente(item.t === 'dof' ? 'DOF' : 'DTC', item.id, situacao ?? 'rascunhos');
  };
  return { navegar, buscarServidor, abrirDocumentoPendente, abrirContagem, abrirRecente };
}
