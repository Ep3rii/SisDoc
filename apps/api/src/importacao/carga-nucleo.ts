// Importação única (spec 000-baseline): valida referências, compara com o banco, grava a carga
// e registra a imagem anterior para desfazer. Comum aos canais arquivo e API.
// Nada é corrigido, completado ou inferido (princípio II); sem campo de origem (princípio I).
import { randomUUID } from 'node:crypto';
import type { ClientBase } from 'pg';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import {
  carregarCargasProtegidas,
  iniciarApuracao,
  montarRelatorio,
  type ContextoPlanejamento,
} from './carga/apuracao-carga';
import { apontarAusentesDoModoCompleta } from './carga/ausentes-completa';
import { chavesRecusadasDoPacote } from './carga/chaves-recusadas';
import { gravarCarga } from './carga/gravacao-carga';
import type { OpcoesCarga, ResultadoCarga } from './carga/opcoes-carga';
import { planejarDependentes } from './carga/plano-dependente';
import { planejarHistorico } from './carga/plano-historico';
import { planejarMatriculas } from './carga/plano-matricula';
import { planejarPessoas } from './carga/plano-pessoa';
import { planejarVinculos } from './carga/plano-vinculo';
import { CHAVE_BLOQUEIO_IMPORTACAO } from './estado-importacao';
import type { PacoteInterno } from './pacote';

export type { OpcoesCarga, ResultadoCarga } from './carga/opcoes-carga';

/** Processa um pacote: valida, compara e, se pedido, grava como uma carga. */
export async function processarCarga(
  cliente: ClientBase,
  protetor: ProtetorDados,
  pacote: PacoteInterno,
  opcoes: OpcoesCarga,
): Promise<ResultadoCarga> {
  await cliente.query('SELECT pg_advisory_xact_lock($1, $2)', [...CHAVE_BLOQUEIO_IMPORTACAO]);
  const cargaId = randomUUID();
  const contexto: ContextoPlanejamento = {
    cliente,
    protetor,
    pacote,
    opcoes,
    cargaId,
    agora: new Date().toISOString(),
    apuracao: iniciarApuracao(pacote, opcoes, await carregarCargasProtegidas(cliente, opcoes.protegerArquivoDesde)),
    recusadas: chavesRecusadasDoPacote(pacote),
  };
  // A ordem das etapas importa: cada uma usa as pessoas, matrículas e vínculos aceitos nas anteriores.
  const pessoas = await planejarPessoas(contexto);
  const matriculas = await planejarMatriculas(contexto, pessoas.pessoaPorCpf);
  const vinculos = await planejarVinculos(contexto, matriculas);
  const dependentes = await planejarDependentes(contexto, pessoas.pessoaPorCpf);
  for (const tabela of ['historico_funcional', 'historico_financeiro'] as const) {
    await planejarHistorico(contexto, tabela, matriculas.matriculasDivergentes, vinculos.vinculosValidos);
  }
  if (opcoes.modo === 'completa') {
    await apontarAusentesDoModoCompleta(contexto, { ...pessoas, ...matriculas, ...vinculos, ...dependentes });
  }
  const { relatorio, totalMudancas } = montarRelatorio(opcoes, contexto.apuracao);
  const registrarOcorrencias = opcoes.gravarComOcorrencias === true && contexto.apuracao.ocorrencias.length > 0;
  if (!opcoes.gravar || (totalMudancas === 0 && !registrarOcorrencias)) return { relatorio, cargaId: null };
  await gravarCarga(cliente, protetor, cargaId, opcoes, contexto.apuracao);
  return { relatorio, cargaId };
}
