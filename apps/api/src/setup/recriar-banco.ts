// Troca do banco da Produção pelo esquema novo (spec 000-baseline, contracts/troca-producao.md).
// Roteiro em 9 passos com backup verificado, preservação dos usuários e reversão guiada.
// Nada aqui grava dado pessoal no log: só passos, horários, contagens, tamanhos e hashes.
// Os passos ficam em troca-producao/; este módulo os encadeia e é o ponto de entrada público.
import type { OpcoesRecriacao, ResultadoRecriacao } from './troca-producao/contratos-troca';
import { criarExecucao } from './troca-producao/execucao-troca';
import { executarPasso1, executarPasso2, executarPasso3 } from './troca-producao/passos-backup';
import { executarPassos4a9, type AndamentoTroca } from './troca-producao/passos-troca';
import { verificarPreCondicoes } from './troca-producao/pre-condicoes-troca';
import { tratarFalhaDaTroca } from './troca-producao/reversao-troca';

export { carimbo } from './carimbo';
export { esvaziarBanco } from './troca-producao/banco-troca';
export { contarLinhas } from './troca-producao/contagem-linhas';
export type {
  InteracaoTroca,
  OpcoesRecriacao,
  ResultadoRecriacao,
  ServicosTroca,
} from './troca-producao/contratos-troca';
export { ErroRecriacao } from './troca-producao/erro-recriacao';
export { aguardarSaude, verificarSaudePadrao } from './troca-producao/verificacao-saude';

/** Executa o roteiro completo. Falha antes do passo 4 não muda nada; a partir dele, oferece a reversão. */
export async function recriarBanco(opcoes: OpcoesRecriacao): Promise<ResultadoRecriacao> {
  const execucao = criarExecucao(opcoes);
  // Pré-condições e passos 1 a 3 só leem e copiam: uma falha aqui propaga sem oferecer reversão.
  const configuracao = await verificarPreCondicoes(execucao);
  const backup = await executarPasso1(execucao, configuracao);
  const hashCaddy = await executarPasso2(execucao);
  const usuarios = await executarPasso3(execucao);
  const dados = { configuracao, backup, hashCaddy, usuarios };
  const andamento: AndamentoTroca = { passo: 4, inicioIndisponibilidade: null, arquivada: false, bancoAlterado: false };
  try {
    // O await é obrigatório: sem ele, a rejeição escaparia deste catch e a reversão não seria oferecida.
    return await executarPassos4a9(execucao, andamento, dados);
  } catch (erro) {
    return tratarFalhaDaTroca(execucao, andamento, erro, dados);
  }
}
