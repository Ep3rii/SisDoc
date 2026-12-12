import type { RespostaSessao } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { detalheFalha } from '../../compartilhado/estado-conteudo';
import { api, ErroApi } from '../../infraestrutura/api';
import type { EstadoPendencias } from '../../inicio/pendencias-inicio';
import { temFilasDeDocumento } from '../permissoes-rota';
import type { Definir, PendenciasAplicacao, TratarErro } from '../tipos-aplicacao';

/**
 * Relê ao voltar à janela e no evento `sisdoc:alteracao`. O foco que só foi a um quadro da própria página (a prévia do
 * documento) e voltou não é "voltar à janela": a janela recebe blur/focus a cada ida e volta, e cada uma pediria as
 * pendências de novo. Devolve a função que para de escutar.
 */
function escutarRetornoAJanela(atualizar: () => void): () => void {
  let foiAoQuadro = false;
  const aoSair = (): void => {
    foiAoQuadro = document.activeElement instanceof HTMLIFrameElement;
  };
  const aoFocar = (): void => {
    if (foiAoQuadro) {
      foiAoQuadro = false;
      return;
    }
    atualizar();
  };
  window.addEventListener('blur', aoSair);
  window.addEventListener('focus', aoFocar);
  window.addEventListener('sisdoc:alteracao', atualizar);
  return () => {
    window.removeEventListener('blur', aoSair);
    window.removeEventListener('focus', aoFocar);
    window.removeEventListener('sisdoc:alteracao', atualizar);
  };
}

/**
 * Pendências (fatia 8; FR-003; contracts/pendencias.md §1): ao entrar, ao focar a janela e no evento sisdoc:alteracao,
 * sem polling. Só para quem tem fila (o admin vê o painel, sem filas nem contadores). A falha não usa a faixa global:
 * o Início mostra o erro no lugar dos cartões e o menu fica sem contadores; só a sessão expirada segue adiante.
 */
export function usePendenciasAplicacao(sessao: RespostaSessao | null, tratarErro: TratarErro): PendenciasAplicacao {
  const [pendenciasInicio, setPendenciasInicio] = useState<EstadoPendencias | null>(null);
  const [versaoPendencias, setVersaoPendencias] = useState(0);
  const usuarioPendencias = sessao && !sessao.usuario.trocaSenhaObrigatoria ? sessao.usuario.id : null;
  const papelPendencias = sessao?.usuario.papel ?? null;
  const temFilas = papelPendencias !== null && temFilasDeDocumento(papelPendencias);
  useEffect(() => {
    if (!usuarioPendencias || !temFilas) {
      setPendenciasInicio(null);
      return;
    }
    let ativo = true;
    let sequencia = 0;
    const atualizar = (): void => {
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
    atualizar();
    const pararDeEscutar = escutarRetornoAJanela(atualizar);
    return () => {
      ativo = false;
      pararDeEscutar();
    };
  }, [usuarioPendencias, temFilas, versaoPendencias, tratarErro]);
  /**
   * "Tentar de novo" das pendências: tira a falha antes de pedir de novo, para o clique ter retorno (sem dados, o
   * Início volta a "Carregando"; com dados, o aviso de desatualização some até a resposta), como no painel do admin.
   */
  const tentarDeNovoPendencias = (): void => {
    setPendenciasInicio((atual) => ({ dados: atual?.dados ?? null, falha: null }));
    setVersaoPendencias((atual) => atual + 1);
  };
  return { pendenciasInicio, usuarioPendencias, setVersaoPendencias, tentarDeNovoPendencias };
}

/** Entrar de novo no Início (vindo de outra tela) relê as pendências; a primeira tela já leu ao entrar no sistema. */
export function useReleituraNoInicio(
  tela: string,
  usuarioPendencias: string | null,
  setVersaoPendencias: Definir<number>,
): void {
  const telaPendencias = useRef<string | null>(null);
  useEffect(() => {
    const anterior = telaPendencias.current;
    telaPendencias.current = usuarioPendencias ? tela : null;
    if (usuarioPendencias && tela === 'inicio' && anterior !== null && anterior !== 'inicio')
      setVersaoPendencias((atual) => atual + 1);
  }, [tela, usuarioPendencias, setVersaoPendencias]);
}
