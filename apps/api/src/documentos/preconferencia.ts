import { isDeepStrictEqual } from 'node:util';
import { nivelDof } from '@sisdoc/calculo';
import { preconferenciaDofSchema, type PreconferenciaDof, type RascunhoDof } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { calcularDofNaTransacao } from '../calculos/calculos';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { lerCpfDof } from './identidade-fonte-dof';
import {
  aplicarAjustesNaFonte,
  assinarRelatorioDof,
  lerNomeMaeComAjuste,
  relatorioInicial,
  verificarCadastro,
  verificarCamposReferencia,
  verificarCpf,
  verificarIdadeCarga,
  verificarInicioEProcesso,
  verificarNivel,
  verificarNomeMae,
  verificarVariaveis,
  type LinhaFontePreconferencia,
  type RelatorioPreconferencia,
} from './verificacoes-preconferencia-dof';

async function consultarFontePreconferencia(
  cliente: PoolClient,
  rascunho: RascunhoDof,
): Promise<LinhaFontePreconferencia> {
  const consulta = await cliente.query<LinhaFontePreconferencia>(
    `
    SELECT p.cpf_cifrado, p.cpf_hash, to_char(p.data_nascimento, 'YYYY-MM-DD') AS nascimento,
      p.nome_mae_cifrado,
      v.matricula, v.regime_juridico, v.cargo_descricao AS cargo, v.referencia, v.orgao AS orgao_nome,
      to_char(v.data_admissao, 'YYYY-MM-DD') AS admissao,
      c.concluida_em AS sincronizado_em, c.concluida_em < now() - interval '24 hours' AS desatualizado,
      c.concluida_em > now() + interval '5 minutes' AS data_futura, now() AS verificado_em
    FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id
    LEFT JOIN importacao.carga c ON c.id = v.carga_id
    WHERE p.id = $1 AND v.id = $2
  `,
    [rascunho.pessoaId, rascunho.vinculoId],
  );
  const fonte = consulta.rows[0];
  if (!fonte) throw new Error('Pessoa ou vínculo do rascunho deixou de existir.');
  return fonte;
}

/** O período gravado tem de ser um só e igual ao da entrada do cálculo. */
async function verificarPeriodo(
  cliente: PoolClient,
  relatorio: RelatorioPreconferencia,
  rascunho: RascunhoDof,
): Promise<void> {
  const periodos = await cliente.query<{ ordem: number; inicio: string; fim: string }>(
    `
    SELECT ordem, to_char(inicio, 'YYYY-MM-DD') AS inicio, to_char(fim, 'YYYY-MM-DD') AS fim
    FROM documentos.documento_periodo WHERE documento_id = $1 ORDER BY ordem
  `,
    [rascunho.id],
  );
  if (
    periodos.rows.length !== 1 ||
    periodos.rows[0].ordem !== 1 ||
    periodos.rows[0].inicio !== rascunho.entrada.inicio ||
    periodos.rows[0].fim !== rascunho.entrada.fim
  ) {
    relatorio.bloqueios.push({
      codigo: 'periodo_inconsistente',
      mensagem: 'O período gravado não corresponde à entrada do cálculo. Reabra e corrija o rascunho.',
    });
  }
}

/** Recalcula só com a regra vigente e a mesma admissão considerada; o resultado salvo tem de ser idêntico. */
async function verificarCalculo(
  cliente: PoolClient,
  operacao: { sessao: SessaoAutenticada; ip: string; regraAtual: boolean },
  relatorio: RelatorioPreconferencia,
  rascunho: RascunhoDof,
  admissao: string | null,
): Promise<void> {
  const { bloqueios } = relatorio;
  if (!operacao.regraAtual) {
    bloqueios.push({
      codigo: 'regra_incompativel',
      mensagem: 'A versão da regra do rascunho não está disponível para validação.',
    });
    return;
  }
  if (!admissao || admissao !== rascunho.resultado.admissaoConsiderada) return;
  const calculo = await calcularDofNaTransacao(cliente, operacao.sessao, operacao.ip, rascunho.entrada, admissao);
  if ('erro' in calculo || 'conflito' in calculo) {
    bloqueios.push({
      codigo: 'calculo_invalido',
      mensagem: 'O cálculo não passou na validação atual. Recalcule e confira os lançamentos.',
    });
  } else if (!isDeepStrictEqual(calculo.resultado, rascunho.resultado)) {
    bloqueios.push({
      codigo: 'calculo_divergente',
      mensagem: 'O resultado salvo difere do recálculo. Reabra e confira os lançamentos.',
    });
  }
}

export async function verificarPreconferenciaDof(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  ip: string,
  rascunho: RascunhoDof,
  regraAtual: boolean,
  protetor: ProtetorDados,
  provaFonte?: string,
): Promise<PreconferenciaDof> {
  const fonte = await consultarFontePreconferencia(cliente, rascunho);
  const ajustes = rascunho.entrada.ajustesCadastro;
  aplicarAjustesNaFonte(fonte, ajustes);
  const relatorio = relatorioInicial();
  const cpf = lerCpfDof(protetor, rascunho.pessoaId, fonte.cpf_cifrado, fonte.cpf_hash);
  verificarCpf(relatorio, cpf);
  const nomeMae = lerNomeMaeComAjuste(protetor, rascunho.pessoaId, fonte.nome_mae_cifrado, ajustes);
  verificarNomeMae(relatorio, nomeMae);
  const nivel = nivelDof(fonte.referencia ?? '');
  verificarNivel(relatorio, nivel);
  verificarCadastro(relatorio, rascunho, fonte, ajustes);
  verificarCamposReferencia(relatorio, fonte, nomeMae);
  verificarIdadeCarga(relatorio, fonte);
  await verificarPeriodo(cliente, relatorio, rascunho);
  await verificarCalculo(cliente, { sessao, ip, regraAtual }, relatorio, rascunho, fonte.admissao);
  verificarInicioEProcesso(relatorio, rascunho);
  verificarVariaveis(relatorio, rascunho, fonte, { cpf, nomeMae, nivel, ajustes });
  return preconferenciaDofSchema.parse({
    documentoId: rascunho.id,
    revisao: rascunho.revisao,
    verificadoEm: fonte.verificado_em.toISOString(),
    status: 'nao_conferido',
    conferenciaDisponivel: true,
    fontePreviaValidada: provaFonte !== undefined,
    provaRelatorio: assinarRelatorioDof(protetor, sessao, rascunho, provaFonte, relatorio),
    bloqueios: relatorio.bloqueios,
    avisos: relatorio.avisos,
  });
}
