import { TITULOS_BLOCOS_DOF, type SnapshotEmissaoDof } from '@sisdoc/contratos';
import { textoComVariaveisDof } from '../dof/texto-variaveis-dof';
import { celulasDaLinha, somarColuna } from '../formatacao';
import { campo, data, escapar } from '../html';

/** Cabeçalho textual da DOF v1, com número e processo do snapshot. */
export function cabecalhoDofV1(dados: SnapshotEmissaoDof): string {
  return `
<header>
  <p class="orgao">PREFEITURA MUNICIPAL DE SÃO LUÍS — PMSL</p>
  <p class="orgao">SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO — SEMAD</p>
  <p>Coordenação de Análise de Processos</p>
  <h1>DECLARAÇÃO DE OCORRÊNCIAS FUNCIONAIS</h1>
  <p class="fundamento">Portaria MPS nº 154/2008-DOU de 16.05.2008</p>
  <p class="numero">DECLARAÇÃO ${escapar(dados.numeroFormatado)} — Processo nº ${escapar(dados.processo)}</p>
</header>`;
}

/** Blocos ativos com variáveis substituídas; a v1 só emite, então qualquer variável inválida é recusada. */
export function blocosDofV1(dados: SnapshotEmissaoDof, variaveis: ReadonlyMap<string, string>): string {
  return dados.blocos
    .filter((bloco) => bloco.ativo)
    .map(
      (bloco) => `
<section class="bloco"><h3>${escapar(TITULOS_BLOCOS_DOF[bloco.codigo])}</h3><p class="texto">${textoComVariaveisDof(bloco.texto, variaveis, null)}</p></section>`,
    )
    .join('');
}

/** Tabela de dados do servidor no desenho da v1. */
export function dadosServidorDofV1(dados: SnapshotEmissaoDof, cpf: string): string {
  const { resultado, fonte } = dados;
  return `<table class="dados"><tbody>
<tr><td colspan="3"><span class="rotulo">Nome do servidor</span>${campo(fonte.nome)}</td><td><span class="rotulo">Posse/Exercício</span>${fonte.admissao ? escapar(data(fonte.admissao)) : '&nbsp;'}</td><td><span class="rotulo">Regime jurídico</span>${campo(fonte.regimeJuridico)}</td></tr>
<tr><td><span class="rotulo">CPF</span>${campo(cpf)}</td><td><span class="rotulo">Data de nascimento</span>${fonte.nascimento ? escapar(data(fonte.nascimento)) : '&nbsp;'}</td><td colspan="3"><span class="rotulo">Nome da mãe</span>${campo(fonte.nomeMae)}</td></tr>
<tr><td><span class="rotulo">Matrícula</span>${campo(fonte.matricula)}</td><td colspan="2"><span class="rotulo">Cargo/função/atividade</span>${campo(fonte.cargo)}</td><td><span class="rotulo">Nível</span>${campo(fonte.nivel)}</td><td><span class="rotulo">Referência/Padrão</span>${campo(fonte.referencia)}</td></tr>
<tr><td><span class="rotulo">Início do período</span>${escapar(data(resultado.periodo.inicioEfetivo))}</td><td><span class="rotulo">Fim do período</span>${escapar(data(resultado.periodo.fim))}</td><td colspan="3"><span class="rotulo">Órgão de origem</span>${campo(fonte.orgao)}</td></tr>
<tr><td colspan="3"><span class="rotulo">Processo nº</span>${escapar(dados.processo)}</td><td colspan="2"><span class="rotulo">Declaração nº</span>${escapar(dados.numeroFormatado)}</td></tr>
</tbody></table>`;
}

/** Linha de total da v1, com as deduções somadas do resultado existente, sem alterar o cálculo. */
function linhaTotalDofV1(resultado: SnapshotEmissaoDof['resultado']): string {
  const linhas = resultado.periodo.linhas;
  return `<tr class="total"><th>TOTAL</th>${celulasDaLinha([
    resultado.totais.diasBrutos,
    somarColuna(linhas, 'faltas'),
    somarColuna(linhas, 'ts'),
    somarColuna(linhas, 'pf'),
    somarColuna(linhas, 'ip'),
    somarColuna(linhas, 'outros'),
    resultado.totais.efetivoExercicio,
    resultado.totais.contribuicaoMunicipio,
    resultado.totais.pb,
    resultado.totais.pv,
    resultado.totais.licencaPremio,
  ])}</tr>`;
}

/** Período compreendido e tabela anual da v1, na ordem de colunas congelada. */
export function tabelaAnualDofV1(resultado: SnapshotEmissaoDof['resultado']): string {
  const linhas = resultado.periodo.linhas
    .map(
      (linha) =>
        `<tr>${celulasDaLinha([
          linha.ano,
          linha.diasBrutos,
          linha.faltas,
          linha.ts,
          linha.pf,
          linha.ip,
          linha.outros,
          linha.efetivoExercicio,
          linha.contribuicao,
          linha.pb,
          linha.pv,
          linha.licencaPremio,
        ])}</tr>`,
    )
    .join('');
  return `<h2>Período compreendido</h2>
<p>De ${escapar(data(resultado.periodo.inicioEfetivo))} a ${escapar(data(resultado.periodo.fim))}: ${escapar(resultado.totais.diasBrutos)} dias.</p>
<table class="anual"><thead><tr><th>Ano</th><th>Dias</th><th>Faltas</th><th>T/S</th><th>P/F</th><th>I/P</th><th>Outros</th><th>Efetivo exercício</th><th>Contribuição município</th><th>PB</th><th>PV</th><th>LIC/PRE</th></tr></thead>
<tbody>${linhas}${linhaTotalDofV1(resultado)}</tbody></table>`;
}

/** Declaração, local, assinaturas e rodapé da v1; o rodapé escapa regra e modelo no próprio corpo. */
export function fechamentoDofV1(dados: SnapshotEmissaoDof): string {
  const { resultado } = dados;
  const declaracao = resultado.declaracao.map((linha) => `<p class="linha-declaracao">${escapar(linha)}</p>`).join('');
  const local = `São Luís - MA, ${escapar(data(resultado.periodo.fim))}`;
  return `<p class="declaro">DECLARO, em face ao apurado, que o (a) interessado (a) conta com:</p>
${declaracao}
<p class="local">${local}</p>
<div class="assinaturas">
<div class="assinatura">Analista</div>
<div class="assinatura">Coordenador(a) de Análise de Processos</div>
<div class="assinatura">Secretário(a) Adjunto(a) Municipal de Administração</div>
</div>
<div class="servidor">Assinatura do (a) Servidor (a)</div>
<p class="rodape">SEMAD — Coordenação de Análise de Processos. Emitida em ${escapar(data(dados.dataEmissao))}; regra ${escapar(dados.regra.codigo)} ${escapar(dados.regra.versao)}; modelo ${escapar(dados.template.versao)}.</p>`;
}
