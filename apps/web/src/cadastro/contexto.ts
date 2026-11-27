import {
  type TipoBuscaServidor
} from '@sisdoc/contratos';


export type Props = { onErro: (erro: unknown) => void; onLimpar: () => void };

export type ProtecaoEdicao = { onPendente: (valor: boolean) => void; confirmarSaida: () => boolean };

/** Sem tipo: 11 dígitos sem pontuação, que podem ser CPF ou matrícula 2 (a API procura pelos dois). */
export type Consulta = { q: string; tipo?: TipoBuscaServidor };
