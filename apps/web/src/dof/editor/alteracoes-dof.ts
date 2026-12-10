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
function colar(contexto: ContextoAlteracoesDof, ano: number, campo: Campo, texto: string): boolean {
  const matriz = lerColagem(texto);
  if (!colagemValida(matriz)) {
    contexto.onErro(new ErroApi(400, 'Só é possível colar números inteiros de dias (sem letras, datas ou sinais).'));
    return false;
  }
  if (matriz.length === 1 && matriz[0].length === 1) return false;
  const coluna = campos.findIndex(([atual]) => atual === campo);
  const linhaInicial = contexto.anos.indexOf(ano);
  contexto.setValores((anteriores) => colarNaTabela(anteriores, matriz, contexto.anos, linhaInicial, coluna));
  return true;
}

/** As alterações feitas pelo operador nas etapas; refeitas a cada render, como os dados que leem. */
export function criarAlteracoesDof(contexto: ContextoAlteracoesDof): AlteracoesDof {
  return {
    atualizarCelula: (ano, campo, valor) => {
      contexto.setValores((anteriores) => ({ ...anteriores, [ano]: { ...anteriores[ano], [campo]: valor } }));
      contexto.setMensagem('');
    },
    colar: (ano, campo, texto) => colar(contexto, ano, campo, texto),
    confirmarVazios: (marcado) => contexto.setVaziosConfirmados(marcado ? new Set(contexto.vazios) : new Set()),
    alterarCadastro: (ajustes) => contexto.setAjustesCadastro(ajustes),
    alterarProcesso: (numero, remover) => {
      contexto.setProcesso(numero);
      contexto.setRemoverProcesso(remover);
      contexto.setMensagem('');
    },
    alterarBlocos: (novos) => {
      contexto.setBlocos(novos);
      contexto.setMensagem('');
    },
    setRevisouPrevia: (marcado) => contexto.setPreviaRevisada(marcado ? contexto.conteudoPrevia : null),
  };
}
