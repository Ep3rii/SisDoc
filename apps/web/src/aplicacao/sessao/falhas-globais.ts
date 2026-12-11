import type { RespostaSessao } from '@sisdoc/contratos';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { memoriaBusca } from '../../cadastro/busca/memoria-busca';
import { RECORRER_ADMIN } from '../../compartilhado/estado-conteudo';
import { memoriaFiltros } from './memoria-filtros';
import { ErroApi } from '../../infraestrutura/api';
import { SEM_CONEXAO } from '../../infraestrutura/http';

/** Sistema fora do ar: sem conexão ou o proxy sem resposta da API (502, 504). Um 503 com o motivo do serviço fica na tela. */
export function sistemaForaDoAr(problema: unknown): boolean {
  return (
    problema instanceof ErroApi &&
    ((problema.status === 0 && problema.message.startsWith(SEM_CONEXAO)) ||
      problema.status === 502 ||
      problema.status === 504)
  );
}

/** Faixa de falta de conexão: diz a quem recorrer conforme o perfil (FR-030). */
export function textoForaDoAr(papel: string | null): string {
  return (
    'Sem conexão com o SisDoc: o sistema está fora do ar ou a rede caiu. Verifique a conexão e tente de novo; ' +
    `as alterações não salvas continuam na tela. ${papel === 'admin' ? RECORRER_ADMIN : 'Se continuar, contate o administrador.'}`
  );
}

/** A busca e os filtros da sessão anterior não sobram para quem entrar depois. */
export function limparMemoriasDaAba(): void {
  memoriaBusca.limpar();
  memoriaFiltros.limpar();
}

/** O que um erro global mexe: mensagens, faixa, sessão e o que a sessão lembra. */
export type AlvoErro = {
  setMensagem: Dispatch<SetStateAction<string>>;
  setErro: Dispatch<SetStateAction<string>>;
  setFaixa: Dispatch<SetStateAction<string>>;
  setSessao: Dispatch<SetStateAction<RespostaSessao | null>>;
  temSessao: RefObject<boolean>;
  papelSessao: RefObject<string | null>;
  usuarioSessao: RefObject<string | null>;
  usuarioExpirado: RefObject<string | null>;
  pendencias: RefObject<boolean>;
  registrarPendencia: (valor: boolean) => void;
};

function expirarSessao(alvo: AlvoErro): void {
  const pendente = alvo.pendencias.current;
  alvo.usuarioExpirado.current = alvo.usuarioSessao.current;
  alvo.setSessao(null);
  // A busca anterior não sobra para quem entrar depois; o endereço continua, para voltar a ele após o login.
  limparMemoriasDaAba();
  alvo.registrarPendencia(false);
  alvo.setErro('');
  alvo.setFaixa(
    pendente
      ? 'A sessão expirou. As alterações não salvas foram descartadas; entre novamente.'
      : 'A sessão expirou. Entre novamente para continuar.',
  );
}

/** Faixa global só para sessão expirada ou sistema fora do ar (FR-030); os demais erros ficam na tela. */
export function aplicarErroGlobal(problema: unknown, alvo: AlvoErro): void {
  alvo.setMensagem('');
  if (problema instanceof ErroApi && problema.status === 401 && alvo.temSessao.current) {
    expirarSessao(alvo);
    return;
  }
  if (sistemaForaDoAr(problema)) {
    alvo.setErro('');
    alvo.setFaixa(textoForaDoAr(alvo.papelSessao.current));
    return;
  }
  alvo.setFaixa('');
  alvo.setErro(problema instanceof Error ? problema.message : 'Erro inesperado. Contate o administrador.');
}
