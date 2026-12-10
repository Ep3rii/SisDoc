import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import { carimbo } from '../carimbo';
import type { OpcoesRecriacao } from './contratos-troca';
import { ErroRecriacao } from './erro-recriacao';
import { FerramentasPg } from './ferramentas-pg';

/** Estado e recursos de uma troca, compartilhados por todos os passos e pela reversão. */
export interface ExecucaoTroca {
  opcoes: OpcoesRecriacao;
  agora: () => Date;
  raiz: string;
  raizArquivada: string;
  marca: string;
  nomeOperacao: string;
  /**
   * Muda quando a instalação é arquivada (passo 6) e quando volta no lugar (reversão): o log e os
   * arquivos de erro das ferramentas seguem sempre a pasta atual. Nunca guarde uma cópia deste valor.
   */
  pastaOperacao: string;
  pg: FerramentasPg;
  registrar(texto: string): Promise<void>;
  conectar(): Promise<Client>;
  concluir(passo: number): Promise<void>;
}

export function criarExecucao(opcoes: OpcoesRecriacao): ExecucaoTroca {
  const agora = opcoes.agora ?? (() => new Date());
  const { interacao, provisionamento } = opcoes;
  const raiz = path.resolve(opcoes.raiz);
  const marca = carimbo(agora());
  const pastaOperacao = path.join(raiz, 'backup', `recriar-banco-${marca}`);
  const execucao: ExecucaoTroca = {
    opcoes,
    agora,
    raiz,
    raizArquivada: `${raiz}-anterior-${marca}`,
    marca,
    nomeOperacao: path.basename(pastaOperacao),
    pastaOperacao,
    pg: new FerramentasPg(opcoes.binariosPg, () => execucao.pastaOperacao),
    async registrar(texto) {
      const linha = `${agora().toISOString()} ${texto}`;
      interacao.informar(texto);
      await appendFile(path.join(execucao.pastaOperacao, 'recriar-banco.log'), `${linha}\n`, { mode: 0o600 }).catch(
        () => undefined,
      );
    },
    async conectar() {
      const cliente = new Client({
        host: provisionamento.host,
        port: provisionamento.porta,
        database: provisionamento.nome,
        user: provisionamento.proprietario.usuario,
        password: provisionamento.proprietario.senha,
        connectionTimeoutMillis: 5000,
      });
      cliente.on('error', () => undefined);
      try {
        await cliente.connect();
      } catch {
        await cliente.end().catch(() => undefined);
        throw new ErroRecriacao('Não foi possível conectar ao banco com a credencial do papel proprietário.');
      }
      return cliente;
    },
    async concluir(passo) {
      await opcoes.aoConcluirPasso?.(passo);
    },
  };
  return execucao;
}
