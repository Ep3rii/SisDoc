import type { ItemEmissao } from '@sisdoc/contratos';
import { useCallback, useState, type RefObject } from 'react';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import type { usePendencias } from '../../compartilhado/pendencias';
import { api, ErroApi } from '../../infraestrutura/api';
import { baixarPdfEmissao } from '../emissao';
import { resumoCancelamento, resumoCopia } from './resumos-emitidos';
import type { BuscaEmitidos } from './use-busca-emitidos';

export type PropsAcoesEmitidos = {
  csrf: string;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  confirmarSaida: () => boolean;
  /** Abre direto o rascunho criado por "Copiar como rascunho" (`documentoId` da resposta), com a faixa "Cópia de". */
  onAbrirCopia?: (tipo: ItemEmissao['tipo'], documentoId: string, numero: string) => void;
};

type Pendencias = ReturnType<typeof usePendencias>;
type TrocarItem = (emissaoId: string, mudar: (item: ItemEmissao) => ItemEmissao) => void;

export type AcoesEmitidos = {
  ocupado: boolean;
  exclusao: ItemEmissao | null;
  fecharMenu: (focar: boolean) => void;
  baixar: (item: ItemEmissao) => Promise<void>;
  copiar: (item: ItemEmissao) => Promise<void>;
  cancelar: (item: ItemEmissao) => Promise<void>;
  iniciarExclusao: (item: ItemEmissao) => void;
  fecharExclusao: () => void;
  concluirExclusao: (estado: 'pendente' | 'concluido') => void;
};

type ContextoAcoes = {
  props: PropsAcoesEmitidos;
  busca: BuscaEmitidos;
  confirmar: Confirmar;
  ativa: RefObject<boolean>;
  setOcupado: (valor: boolean) => void;
  fecharMenu: (focar: boolean) => void;
  trocarItem: TrocarItem;
};

async function baixarEmitido({ props, busca, ativa, setOcupado }: ContextoAcoes, item: ItemEmissao): Promise<void> {
  try {
    props.onLimpar();
    setOcupado(true);
    const nome = await baixarPdfEmissao(item.emissaoId);
    if (ativa.current) busca.setMensagem(`Download iniciado: ${nome}.`);
  } catch (erro) {
    if (ativa.current) props.onErro(erro);
  } finally {
    if (ativa.current) setOcupado(false);
  }
}

async function copiarEmitido(contexto: ContextoAcoes, item: ItemEmissao): Promise<void> {
  const { props, busca, ativa, setOcupado } = contexto;
  contexto.fecharMenu(true);
  // A cópia abre outra tela: a saída é confirmada antes de criar o rascunho; recusada, nada é criado.
  if (props.onAbrirCopia && !props.confirmarSaida()) return;
  if (
    !(await contexto.confirmar({
      titulo: 'Copiar como rascunho',
      rotuloAcao: 'Criar rascunho',
      descricao: 'Cria um rascunho novo com os dados desta emissão. A emissão original não é alterada.',
      resumo: resumoCopia(item),
    }))
  )
    return;
  try {
    props.onLimpar();
    setOcupado(true);
    const resultado = await api.copiarEmitido(props.csrf, item.documentoId, item.tipo);
    if (resultado.origemEmissaoId !== item.emissaoId) {
      throw new ErroApi(0, 'Não foi possível confirmar a cópia. Consulte os rascunhos antes de tentar novamente.');
    }
    if (!ativa.current) return;
    if (props.onAbrirCopia) {
      props.onAbrirCopia(item.tipo, resultado.documentoId, item.numero);
      return;
    }
    busca.setMensagem(`Cópia de ${item.numero}: rascunho novo criado a partir da emissão. Ele está em Rascunhos.`);
  } catch (erro) {
    if (ativa.current) props.onErro(erro);
  } finally {
    if (ativa.current) setOcupado(false);
  }
}

async function cancelarEmitido(contexto: ContextoAcoes, item: ItemEmissao): Promise<void> {
  const { props, busca, ativa, setOcupado } = contexto;
  contexto.fecharMenu(true);
  const motivo = await contexto.confirmar({
    titulo: 'Cancelar emissão',
    rotuloAcao: `Cancelar emissão ${item.numero}`,
    perigo: true,
    descricao:
      'O cancelamento é definitivo: o documento continua registrado, o número não é reutilizado e o motivo fica registrado.',
    resumo: resumoCancelamento(item),
    motivo: { rotulo: 'Motivo do cancelamento', maximo: 2000 },
  });
  if (motivo === null) return;
  try {
    props.onLimpar();
    setOcupado(true);
    const resultado = await api.cancelarEmitido(props.csrf, item.documentoId, { motivo, confirmar: true });
    if (resultado.emissaoId !== item.emissaoId || resultado.status !== 'cancelado') {
      throw new ErroApi(
        0,
        'Não foi possível confirmar o cancelamento. Consulte Documentos emitidos antes de tentar novamente.',
      );
    }
    if (!ativa.current) return;
    // A linha muda no lugar: o filtro, a página e a posição continuam (US6 cena 4).
    contexto.trocarItem(item.emissaoId, (atual) => ({
      ...atual,
      status: 'cancelado',
      canceladoEm: resultado.canceladoEm,
      podeCancelar: false,
    }));
    busca.setMensagem(`Emissão ${item.numero} cancelada. O número não é reutilizado.`);
  } catch (erro) {
    if (ativa.current) props.onErro(erro);
  } finally {
    if (ativa.current) setOcupado(false);
  }
}

/** Exclusão concluída: a linha sai; pendente (PDF a remover): a linha fica, sem ações, como "Exclusão em andamento". */
function concluirExclusaoEmitido(
  busca: BuscaEmitidos,
  trocarItem: TrocarItem,
  alvo: ItemEmissao,
  estado: 'pendente' | 'concluido',
): void {
  if (estado === 'concluido') {
    busca.setDados((atual) =>
      atual ? { ...atual, itens: atual.itens.filter((item) => item.emissaoId !== alvo.emissaoId) } : atual,
    );
    busca.setMensagem(`Documento ${alvo.numero} apagado fisicamente; número preservado e auditoria registrada.`);
    return;
  }
  trocarItem(alvo.emissaoId, (atual) => ({
    ...atual,
    exclusaoEmAndamento: true,
    podeCopiar: false,
    podeCancelar: false,
    podeExcluir: false,
    podeBaixar: false,
  }));
  busca.setMensagem(`Exclusão de ${alvo.numero} solicitada; a remoção segura do PDF ainda está pendente.`);
}

/** Gestos das linhas de Documentos emitidos: baixar, copiar, cancelar e excluir (pelo diálogo). */
export function useAcoesEmitidos(
  busca: BuscaEmitidos,
  confirmar: Confirmar,
  props: PropsAcoesEmitidos,
  ativa: RefObject<boolean>,
  pendencias: Pendencias,
): AcoesEmitidos {
  const [ocupado, setOcupado] = useState(false);
  const [exclusao, setExclusao] = useState<ItemEmissao | null>(null);
  const { setDados, menu, setMenu } = busca;
  const trocarItem = useCallback<TrocarItem>(
    (emissaoId, mudar) => {
      setDados((atual) =>
        atual
          ? { ...atual, itens: atual.itens.map((item) => (item.emissaoId === emissaoId ? mudar(item) : item)) }
          : atual,
      );
    },
    [setDados],
  );
  /** Fecha o menu e devolve o foco ao "Mais ações", que vira a origem do diálogo seguinte (foco de volta ao fechar). */
  function fecharMenu(focar: boolean): void {
    const ancora = menu?.ancora;
    setMenu(null);
    if (focar && ancora?.isConnected) ancora.focus();
  }
  const contexto: ContextoAcoes = { props, busca, confirmar, ativa, setOcupado, fecharMenu, trocarItem };
  return {
    ocupado,
    exclusao,
    fecharMenu,
    baixar: (item) => baixarEmitido(contexto, item),
    copiar: (item) => copiarEmitido(contexto, item),
    cancelar: (item) => cancelarEmitido(contexto, item),
    iniciarExclusao: (item) => {
      fecharMenu(true);
      props.onLimpar();
      busca.setMensagem('');
      setExclusao(item);
    },
    fecharExclusao: () => {
      pendencias.parte('exclusao')(false);
      setExclusao(null);
    },
    concluirExclusao: (estado) => {
      if (!exclusao) return;
      pendencias.parte('exclusao')(false);
      setExclusao(null);
      concluirExclusaoEmitido(busca, trocarItem, exclusao, estado);
    },
  };
}
