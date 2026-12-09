import type { AjustesCadastro, BlocoRascunhoDof } from '@sisdoc/contratos';
import { ErroApi } from '../../infraestrutura/api';
import { campos, type Campo } from '../contexto-editor-dof';
import { colagemValida, colarNaTabela, lerColagem } from './colagem-dof';
import type { LancamentosDof } from './use-lancamentos-dof';
import type { RascunhoEmEdicaoDof } from './use-rascunho-em-edicao-dof';

/** O render em que a alteração acontece: os anos, os vazios e a prévia são os que o operador está vendo. */
export type ContextoAlteracoesDof = Pick<LancamentosDof, 'setValores' | 'setVaziosConfirmados' | 'setAjustesCadastro'> &
  Pick<
    RascunhoEmEdicaoDof,
    'setMensagem' | 'setProcesso' | 'setRemoverProcesso' | 'setBlocos' | 'setPreviaRevisada'
  > & {
    anos: number[];
    vazios: string[];
    conteudoPrevia: string | null;
    onErro: (erro: unknown) => void;
  };

export type AlteracoesDof = {
  atualizarCelula: (ano: number, campo: Campo, valor: string) => void;
  colar: (ano: number, campo: Campo, texto: string) => boolean;
  confirmarVazios: (marcado: boolean) => void;
  alterarCadastro: (ajustes: AjustesCadastro) => void;
  alterarProcesso: (numero: string, remover: boolean) => void;
  alterarBlocos: (novos: BlocoRascunhoDof[]) => void;
  setRevisouPrevia: (marcado: boolean) => void;
};

/** Cola um bloco de valores (linhas e colunas de planilha) a partir da célula; só números inteiros não negativos. */
function colar(c: ContextoAlteracoesDof, ano: number, campo: Campo, texto: string): boolean {
  const matriz = lerColagem(texto);
  if (!colagemValida(matriz)) {
    c.onErro(new ErroApi(400, 'Só é possível colar números inteiros de dias (sem letras, datas ou sinais).'));
    return false;
  }
  if (matriz.length === 1 && matriz[0].length === 1) return false;
  const coluna = campos.findIndex(([atual]) => atual === campo);
  const linhaInicial = c.anos.indexOf(ano);
  c.setValores((anteriores) => colarNaTabela(anteriores, matriz, c.anos, linhaInicial, coluna));
  return true;
}

/** As alterações feitas pelo operador nas etapas; refeitas a cada render, como os dados que leem. */
export function criarAlteracoesDof(c: ContextoAlteracoesDof): AlteracoesDof {
  return {
    atualizarCelula: (ano, campo, valor) => {
      c.setValores((anteriores) => ({ ...anteriores, [ano]: { ...anteriores[ano], [campo]: valor } }));
      c.setMensagem('');
    },
    colar: (ano, campo, texto) => colar(c, ano, campo, texto),
    confirmarVazios: (marcado) => c.setVaziosConfirmados(marcado ? new Set(c.vazios) : new Set()),
    alterarCadastro: (ajustes) => c.setAjustesCadastro(ajustes),
    alterarProcesso: (numero, remover) => {
      c.setProcesso(numero);
      c.setRemoverProcesso(remover);
      c.setMensagem('');
    },
    alterarBlocos: (novos) => {
      c.setBlocos(novos);
      c.setMensagem('');
    },
    setRevisouPrevia: (marcado) => c.setPreviaRevisada(marcado ? c.conteudoPrevia : null),
  };
}
