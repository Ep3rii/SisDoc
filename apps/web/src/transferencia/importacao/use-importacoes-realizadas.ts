import { ocorrenciaCargaSchema, type CargaResumo, type OcorrenciaCarga } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { z } from 'zod';
import { dataTabela } from '../../compartilhado/datas-tabela';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { useFocoAposRecarga } from '../../compartilhado/foco-apos-recarga';
import { usePaginacaoCursor } from '../../compartilhado/paginacao';
import { requisitar, validar } from '../../infraestrutura/api';
import { paginaCargasSchema, type PaginaCargas } from './esquemas-importacao';
import { nomeModo, nomesCanal, totais } from './nomes-importacao';

export type PropsRealizadas = {
  csrf: string;
  versao: number;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
  onAlterada: () => void;
};

export type OcorrenciasAbertas = { id: string; canal: CargaResumo['canal']; itens: OcorrenciaCarga[] };

export type ImportacoesRealizadas = {
  pagina: PaginaCargas | null;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  falha: string | null;
  detalhe: OcorrenciasAbertas | null;
  ocupado: boolean;
  tabela: RefObject<HTMLDivElement | null>;
  atualizarLista: RefObject<HTMLButtonElement | null>;
  verOcorrencias: (id: string, canal: CargaResumo['canal']) => Promise<void>;
  desfazer: (carga: CargaResumo) => Promise<void>;
};

/** Página de importações (limite 20) relida pela versão do pai; o foco pós-recarga é declarado antes da leitura. */
function usePaginaCargas(
  versao: number,
  onErro: PropsRealizadas['onErro'],
  alvoFoco: () => HTMLElement | null,
): Pick<ImportacoesRealizadas, 'pagina' | 'paginacao' | 'falha'> & { focarListaAposRecarga: () => void } {
  const [pagina, setPagina] = useState<PaginaCargas | null>(null);
  const paginacao = usePaginacaoCursor();
  const [falha, setFalha] = useState<string | null>(null);
  const { cursor } = paginacao;
  /** Desfeita a importação, a lista é relida e o botão "Desfazer" some: o foco vai à lista (ou a "Atualizar lista"). */
  const focarListaAposRecarga = useFocoAposRecarga(pagina !== null, alvoFoco);
  useEffect(() => {
    let ativa = true;
    setFalha(null);
    setPagina(null);
    const consulta = new URLSearchParams({ limite: '20', ...(cursor ? { cursor } : {}) });
    // Sessão expirada segue o tratamento global (volta ao login); as demais falhas ficam só no painel.
    requisitar(`admin/cargas?${consulta}`)
      .then((dados) => {
        if (ativa) setPagina(validar(paginaCargasSchema, dados));
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [cursor, versao, onErro]);
  return { pagina, paginacao, falha, focarListaAposRecarga };
}

function confirmarDesfazer(confirmar: Confirmar, carga: CargaResumo): Promise<boolean> {
  const soma = totais(carga.contagens);
  return confirmar({
    titulo: 'Desfazer importação',
    rotuloAcao: 'Desfazer importação',
    perigo: true,
    descricao: 'Os registros incluídos por esta importação são removidos e os alterados voltam ao valor anterior.',
    resumo: [
      ['Início', dataTabela(carga.iniciadaEm)],
      ['Canal', nomesCanal[carga.canal]],
      ['Modo', nomeModo(carga.modo, carga.canal)],
      ['Responsável', carga.usuario ?? 'Não identificado'],
      ['Incluídos', soma.incluir],
      ['Alterados', soma.alterar],
    ],
  });
}

export function useImportacoesRealizadas(props: PropsRealizadas, confirmar: Confirmar): ImportacoesRealizadas {
  const { csrf, onErro, onMensagem, onAlterada } = props;
  const [detalhe, setDetalhe] = useState<OcorrenciasAbertas | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const tabela = useRef<HTMLDivElement>(null);
  const atualizarLista = useRef<HTMLButtonElement>(null);
  const lista = usePaginaCargas(props.versao, onErro, () => tabela.current ?? atualizarLista.current);
  async function verOcorrencias(id: string, canal: CargaResumo['canal']): Promise<void> {
    try {
      setDetalhe({
        id,
        canal,
        itens: validar(z.array(ocorrenciaCargaSchema), await requisitar(`admin/cargas/${id}/ocorrencias`)),
      });
    } catch (erro) {
      onErro(erro);
    }
  }
  async function desfazer(carga: CargaResumo): Promise<void> {
    if (!(await confirmarDesfazer(confirmar, carga))) return;
    setOcupado(true);
    try {
      await requisitar(`admin/cargas/${carga.id}/desfazer`, 'POST', undefined, csrf);
      onMensagem('Importação desfeita.');
      lista.focarListaAposRecarga();
      onAlterada();
    } catch (erro) {
      onErro(erro);
    } finally {
      setOcupado(false);
    }
  }
  return { ...lista, detalhe, ocupado, tabela, atualizarLista, verOcorrencias, desfazer };
}
