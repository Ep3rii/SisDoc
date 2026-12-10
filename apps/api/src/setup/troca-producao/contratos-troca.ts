import type { Provisionamento } from '../provisionamento';

/** Serviços do sistema operacional (SisDoc, proxy e PostgreSQL). */
export interface ServicosTroca {
  verificarPresentes(): Promise<void>;
  parar(): Promise<void>;
  iniciar(): Promise<void>;
}

/** Terminal do administrador. `confirmar` devolve true só quando a resposta é exatamente `esperado`. */
export interface InteracaoTroca {
  confirmar(texto: string, esperado: string): Promise<boolean>;
  informar(texto: string): void;
}

export interface OpcoesRecriacao {
  /** Raiz da instalação atual (pasta com config, pdf, logs, backup). */
  raiz: string;
  caddyfile: string;
  provisionamento: Provisionamento;
  /** Pasta com pg_dump, pg_restore, initdb e pg_ctl do PostgreSQL 16. */
  binariosPg: string;
  /** Conta do serviço passada ao instalador (SID no Windows, usuário no Linux). */
  contaServico: string;
  servicos: ServicosTroca;
  interacao: InteracaoTroca;
  /** Pré-condição do checkout (main limpo e compilado); o CLI verifica, os testes não. */
  verificarCheckout?: () => Promise<void>;
  /** Passo 8: saúde da aplicação depois de subir os serviços. Padrão: loopback e HTTPS. */
  verificarSaude?: (porta: number, origemPublica: string, interacao: InteracaoTroca) => Promise<void>;
  /** Chamado ao fim de cada passo concluído (usado pelo ensaio para forçar falhas). */
  aoConcluirPasso?: (passo: number) => Promise<void> | void;
  /** Commit anterior à atualização, citado nas instruções de reversão. */
  commitAnterior?: string;
  agora?: () => Date;
}

export interface ResultadoRecriacao {
  situacao: 'concluida' | 'revertida' | 'falhou';
  pastaOperacao: string;
  arquivoLog: string;
  /** Do passo 4 (parada) ao passo 8 (serviços de volta) ou ao fim da reversão. */
  indisponibilidadeMs: number | null;
  usuarios: number;
  hashDump: string;
  hashUsuarios: string;
  /** Última falha, já sem dado pessoal. */
  falha?: string;
}
