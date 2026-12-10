import { BRASAO_MUNICIPAL } from '../brasao';
import { celulaModelo } from '../celula-modelo';
import { campo, data, escapar } from '../html';
import type { DadosModeloDof } from '../modelo-dof';
import { tabelaFrequenciaDof } from './frequencia-modelo-dof';

/** Tabela de dados do servidor; sem fonte, usa nome e matrícula do rascunho e deixa os demais em branco. */
function tabelaDadosDof(dados: DadosModeloDof, variaveis: ReadonlyMap<string, string>): string {
  const { resultado, fonte } = dados;
  return `<table class="dados-modelo"><tbody>
<tr><th colspan="12">ÓRGÃO EXPEDIDOR: SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO - SEMAD</th></tr>
<tr>${celulaModelo('Nome do servidor', campo(fonte?.nome ?? dados.nome), 6)}${celulaModelo('Posse/Exercício', campo(data(resultado.admissaoConsiderada)), 3)}${celulaModelo('Regime jurídico', campo(fonte?.regimeJuridico), 3)}</tr>
<tr>${celulaModelo('CPF', campo(variaveis.get('cpf')), 2)}${celulaModelo('Data/Nasc.', fonte?.nascimento ? campo(data(fonte.nascimento)) : '&nbsp;', 2)}${celulaModelo('Nome da mãe', campo(fonte?.nomeMae), 8)}</tr>
<tr>${celulaModelo('Matrícula', campo(fonte?.matricula ?? dados.matricula), 2)}${celulaModelo('Vínculo', campo(fonte ? String(fonte.numeroVinculo) : null))}${celulaModelo('Situação', campo(fonte?.situacao), 2)}${celulaModelo('Cargo/Função/Atividade', campo(fonte?.cargo), 3)}${celulaModelo('Classe', '&nbsp;')}${celulaModelo('Nível', campo(fonte?.nivel))}${celulaModelo('Referência/Padrão', campo(fonte?.referencia), 2)}</tr>
<tr><th colspan="5">PERÍODO COMPREENDIDO NESTA DECLARAÇÃO</th>${celulaModelo('Órgão de origem', campo(fonte?.orgao), 7)}</tr>
<tr>${celulaModelo('Início', campo(data(resultado.periodo.inicioEfetivo)), 2)}${celulaModelo('Fim', campo(data(resultado.periodo.fim)), 3)}<td colspan="7" rowspan="2"><p class="fundamento">FONTE DE INFORMAÇÃO - SEMAD - COORDENAÇÃO DE ANÁLISE DE PROCESSOS</p></td></tr>
<tr>${celulaModelo('Processo nº', campo(dados.processo), 2)}${celulaModelo('Declaração', campo(dados.numeroFormatado ?? 'SEM NÚMERO (PRÉVIA)'), 3)}</tr>
</tbody></table>`;
}

/** Momento da consulta à fonte, mostrado só na prévia que tem fonte. */
function provaDaFonteDof(dados: DadosModeloDof): string {
  const { fonte } = dados;
  if (dados.classificacao !== 'previa' || !fonte) return '';
  return `<p class="prova-modelo">Fonte consultada em ${escapar(new Date(fonte.consultadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}. Mudanças posteriores na fonte são conferidas de novo ao conferir e ao emitir.</p>`;
}

/** Primeira folha: cabeçalho com brasão, dados, frequência, nota, avisos da prévia e prova da fonte. */
export function primeiraFolhaDof(
  dados: DadosModeloDof,
  variaveis: ReadonlyMap<string, string>,
  avisos: readonly string[],
): string {
  const previa = dados.classificacao === 'previa';
  return `${previa ? `<p class="aviso-modelo">PRÉVIA PROVISÓRIA — SEM VALIDADE OFICIAL. Revisão salva de referência: ${escapar(dados.revisao)}. Não é conferência nem emissão.</p>` : ''}
<header class="cabecalho-modelo"><img class="brasao" src="${BRASAO_MUNICIPAL}" alt="Brasão de São Luís">
<p>PREFEITURA DE SÃO LUÍS</p><p>SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO - SEMAD</p>
<h1>DECLARAÇÃO DE OCORRÊNCIAS FUNCIONAIS</h1></header>
<p class="fundamento">De acordo com a Portaria MPS nº 154/2008-DOU de 16.05.2008</p>
${tabelaDadosDof(dados, variaveis)}
${tabelaFrequenciaDof(dados.resultado)}
<div class="nota">NOTA &nbsp; T / S - TRATAMENTO DE SAÚDE<br>P / F - DOENÇA EM PESSOA DE FAMÍLIA<br>I / P - INTERESSE PARTICULAR</div>
${avisos.map((aviso) => `<p class="aviso-modelo">${escapar(aviso)}</p>`).join('')}
${provaDaFonteDof(dados)}`;
}

/** Segunda folha: ocorrências (blocos já renderizados), declaração, assinaturas e rodapé. */
export function segundaFolhaDof(dados: DadosModeloDof, blocosHtml: string, local: string): string {
  return `<table><tr><th>DESCRIÇÃO DAS OCORRÊNCIAS FUNCIONAIS<br>(ACESSO, AVERBAÇÕES, CARGOS, CONTRIBUIÇÃO PREVIDENCIÁRIA,<br>DESIGNAÇÕES, FALTAS, INCORPORAÇÕES, LICENÇAS, NOMEAÇÕES, PENALIDADES, PROMOÇÕES, ETC.)</th></tr></table>
<div class="ocorrencias">${blocosHtml}</div>
<div class="declaracao-modelo"><p>DECLARO, em face ao apurado, que o (a) interessado (a) conta com:</p>
${dados.resultado.declaracao.map((linha) => `<p>${escapar(linha)}</p>`).join('')}</div>
<table class="assinaturas-modelo"><tr>
<td>Analista<p class="local-modelo">${escapar(local)}</p><span class="linha-assinatura">Assinatura do (a) Servidor (a)</span></td>
<td>LAVREI A DECLARAÇÃO que não contém emendas, nem rasuras.<p class="local-modelo">${escapar(local)}</p><span class="linha-assinatura">Coordenador (a) de Análise de Processos</span></td>
<td>RATIFICO a presente Declaração.<p class="local-modelo">${escapar(local)}</p><span class="linha-assinatura">Secretário (a) Adjunto (a) Municipal de Administração</span></td>
</tr></table>
${dados.rodape ? `<p class="prova-modelo">${escapar(dados.rodape)}</p>` : ''}`;
}
