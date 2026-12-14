/** Permissões da instalação: só o instalador administra; a conta de serviço lê e grava apenas pdf, logs e pacotes. */
export type Permissoes = {
  raiz(diretorio: string): Promise<void>;
  subdiretorio(diretorio: string, nome: string): Promise<void>;
  arquivoConfiguracao(arquivo: string): Promise<void>;
};

export const GRAVAVEIS_PELO_SERVICO = new Set<string>(['pdf', 'logs', 'pacotes']);
