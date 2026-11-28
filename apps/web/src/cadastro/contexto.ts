import {
  type TipoBuscaServidor
} from '@sisdoc/contratos';


export type Props = { onErro: (erro: unknown) => void; onLimpar: () => void };

export type ProtecaoEdicao = { onPendente: (valor: boolean) => void; confirmarSaida: () => boolean };

/**
 * Sem tipo: 11 dígitos sem pontuação, que podem ser CPF ou matrícula 2 (a API procura pelos dois).
 * `termo` é o texto como o operador digitou, para continuar no campo depois da busca; fica só na
 * memória da aba (nunca em URL, título ou armazenamento do navegador).
 */
export type Consulta = { q: string; tipo?: TipoBuscaServidor; termo?: string };
