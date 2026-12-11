// Seções do formulário DTC atual (v3), compostas por renderizarDocumentoDtc. O renderer congelado da v1 tem as suas.
import { ROTULOS_CATEGORIA_INSS } from '@sisdoc/contratos';
import { celulaModelo } from '../celula-modelo';
import { celulasDaLinha, formatarCpf, MESES_POR_EXTENSO } from '../formatacao';
import { campo, data, escapar } from '../html';
import type { DadosDocumentoDtc } from './dados-documento-dtc';

/** Mantém campos vazios e formata somente datas presentes na fonte validada. */
export function dataCampo(valor: string | null | undefined): string {
  return valor ? campo(data(valor)) : '&nbsp;';
}

/** Renderiza dados pessoais completos; INSS utiliza identificação conjunta e filiação no formulário próprio. */
export function pessoais(dados: DadosDocumentoDtc): string {
  const f = dados.fonte;
  const cpf = campo(formatarCpf(f.cpf));
  const inss = dados.tipo === 'DTC_INSS';
  return `<h2 class="secao-titulo">DADOS PESSOAIS</h2><table class="dados-modelo"><tbody>
<tr>${celulaModelo('Nome do servidor', campo(f.nome), 3)}${celulaModelo('Matrícula nº', campo(f.matricula))}${celulaModelo('Vínculo', campo(String(f.numeroVinculo)))}${celulaModelo('Situação', campo(f.situacao))}</tr>
${
  inss
    ? `<tr>${celulaModelo('Documento de identificação/Órgão expedidor', campo([f.rg, f.rgOrgao].filter(Boolean).join(' / ')), 3)}${celulaModelo('CPF', cpf)}${celulaModelo('PIS/PASEP', campo(f.pisPasep), 2)}</tr>
<tr>${celulaModelo('Nome do pai / Nome da mãe', campo([f.nomePai, f.nomeMae].map((v) => v ?? 'Não informado').join('\n')), 4)}${celulaModelo('Data de nascimento', dataCampo(f.nascimento), 2)}</tr>`
    : `<tr>${celulaModelo('RG', campo(f.rg), 2)}${celulaModelo('Órgão expedidor', campo(f.rgOrgao), 2)}${celulaModelo('Data de expedição', dataCampo(f.rgExpedicao), 2)}</tr>
<tr>${celulaModelo('CPF', cpf, 2)}${celulaModelo('Título de eleitor', campo(f.tituloEleitor), 2)}${celulaModelo('PIS/PASEP', campo(f.pisPasep), 2)}</tr>
<tr>${celulaModelo('Data de nascimento', dataCampo(f.nascimento), 2)}${celulaModelo('Nome da mãe', campo(f.nomeMae), 4)}</tr>
<tr>${celulaModelo('Endereço', campo(f.endereco), 6)}</tr>`
}
</tbody></table>`;
}

/** Mantém três espaços de cargo no modelo comissionado sem limitar cargos adicionais informados. */
export function cargos(dados: DadosDocumentoDtc): string {
  if (dados.tipo !== 'DTC_COMISSIONADO') return '';
  const quantidade = Math.max(3, dados.conteudo.cargos.length);
  return `<table class="dados-modelo cargo-modelo"><tbody>${Array.from({ length: quantidade }, (_, indice) => {
    const c = dados.conteudo.cargos[indice];
    return `<tr><td rowspan="2"><span class="rotulo">Cargo em Comissão Exercido:</span><span class="valor">${campo(c?.cargo)}</span></td>
${celulaModelo('Decreto de Nomeação', campo(c?.decretoNomeacao))}${celulaModelo('Publicação no Diário Oficial', campo(c?.publicacaoNomeacao))}${celulaModelo('Data de Entrada em Exercício', dataCampo(c?.dataEntradaExercicio))}</tr>
<tr>${celulaModelo('Decreto de Exoneração', campo(c?.decretoExoneracao))}${celulaModelo('Publicação no Diário Oficial', campo(c?.publicacaoExoneracao))}${celulaModelo('Data de Encerramento / Afastamento', dataCampo(c?.dataEncerramento))}</tr>`;
  }).join('')}</tbody></table>`;
}

/** Mostra os períodos calculados sem inventar datas nas linhas vazias de referência. */
export function periodos(dados: DadosDocumentoDtc): string {
  const inss = dados.tipo === 'DTC_INSS';
  const quantidade = Math.max(inss || dados.tipo === 'DTC_COMISSIONADO' ? 4 : 1, dados.resultado.periodos.length);
  if (!inss)
    return (
      `<table class="periodos-modelo"><colgroup><col class="rotulo-periodo"><col><col class="separador-periodo"><col></colgroup><tbody>` +
      Array.from({ length: quantidade }, (_, indice) => {
        const p = dados.resultado.periodos[indice];
        return `<tr><td><strong>${indice + 1}º PERÍODO COMPREENDIDO NESTA DECLARAÇÃO:</strong></td>
<td>${p ? escapar(data(p.inicioEfetivo)) : '____/____/______'}</td><td>A</td><td>${p ? escapar(data(p.fim)) : '____/____/______'}</td></tr>`;
      }).join('') +
      `</tbody></table><p class="texto-modelo"><strong>${escapar(dados.resultado.textoTotal || '0 dias')}</strong></p>`
    );
  return `<table class="inss-periodos"><thead><tr><th colspan="5">PERÍODO(S) DE TEMPO DE CONTRIBUIÇÃO</th></tr>
<tr><th>SEQ.</th><th>DATA INÍCIO<br>DD/MM/AAAA</th><th>DATA FIM<br>DD/MM/AAAA</th><th>CARGO/FUNÇÃO</th><th>CATEGORIA FUNCIONAL</th></tr></thead>
<tbody>${Array.from({ length: quantidade }, (_, indice) => {
    const p = dados.resultado.periodos[indice];
    const informado = p ? dados.conteudo.periodos[p.ordem - 1] : undefined;
    const categorias = Object.entries(ROTULOS_CATEGORIA_INSS)
      .map(([codigo, rotulo]) => `(${informado?.categoria === codigo ? 'X' : ' '}) ${escapar(rotulo)}`)
      .join('\n');
    return `<tr><td>${indice + 1}</td><td>${p ? dataCampo(p.inicioEfetivo) : '&nbsp;'}</td><td>${p ? dataCampo(p.fim) : '&nbsp;'}</td><td>${campo(informado?.cargo)}</td><td class="categorias">${categorias}</td></tr>`;
  }).join('')}</tbody></table>`;
}

/** Preenche observações IPAM com os períodos da fonte, sem copiar períodos pessoais da imagem-modelo. */
export function ipam(dados: DadosDocumentoDtc): string {
  return `<p><strong>INSTITUTO DE PREVIDÊNCIA E ASSISTÊNCIA DO MUNICÍPIO - IPAM:</strong></p>${
    dados.fonte.periodosIpam.length
      ? dados.fonte.periodosIpam
          .map(
            (p) =>
              `<p>${MESES_POR_EXTENSO[Number(p.inicio.slice(5, 7)) - 1]}/${escapar(p.inicio.slice(0, 4))} A ${MESES_POR_EXTENSO[Number(p.fim.slice(5, 7)) - 1]}/${escapar(p.fim.slice(0, 4))}</p>`,
          )
          .join('')
      : '<p>Não há períodos de contribuição ao IPAM registrados na fonte.</p>'
  }`;
}

/** Formulário de informações adicionais INSS baseado nos campos confirmados pelo operador. */
export function adicionaisInss(dados: DadosDocumentoDtc): string {
  const inss = dados.conteudo.inss;
  if (!inss) throw new Error('Documento INSS sem informações adicionais.');
  const d = inss.documentacao;
  return `<h2 class="secao-titulo">INFORMAÇÕES ADICIONAIS/OCORRÊNCIAS</h2>
<table class="adicionais-modelo"><tbody>
<tr><td>LICENÇAS/<br>AFASTAMENTO</td><td><div class="licencas-modelo">
<p>No(s) período(s) acima discriminado(s), houve licença não remunerada ou afastamento, que acarretasse na suspensão do contrato de trabalho?</p>
<p>(${inss.licencas.possui ? ' ' : 'X'}) NÃO</p><p>(${inss.licencas.possui ? 'X' : ' '}) SIM.</p>
<p class="texto-modelo">${campo(inss.licencas.descricao)}</p>
<p>(Obs: descrever que tipo de licença/afastamento e a qual vínculo/período se referem as informações).</p></div></td></tr>
<tr><td>DOCUMENTAÇÃO E<br>FONTE DAS<br>INFORMAÇÕES</td><td><div class="documentacao-modelo">
<p>Os seguintes documentos serviram de base à presente declaração:</p>
<p>(${d.nomeacao ? 'X' : ' '}) Atos de nomeação e exoneração.<br>
(${d.ctps ? 'X' : ' '}) Contrato de Trabalho, registros em CTPS ou ficha funcional contemporâneos.<br>
(${d.folha ? 'X' : ' '}) Folhas de pagamento ou ficha financeira.<br>
(${d.frequencia ? 'X' : ' '}) Registros de frequência.<br>Outros: ${campo(d.outros)}</p></div></td></tr>
<tr><td>OBSERVAÇÕES</td><td><p class="texto-modelo"><strong>${campo(inss.observacao)}</strong></p></td></tr>
</tbody></table>`;
}

/** Usa data efetiva de emissão; prévias deixam a data em branco e não simulam assinatura. */
export function assinaturas(dados: DadosDocumentoDtc): string {
  const local = `São Luís - MA, ${dados.dataEmissao ? data(dados.dataEmissao) : '____/____/______'}`;
  if (dados.tipo === 'DTC_INSS')
    return `<h2 class="secao-titulo">ASSINATURA E RESPONSABILIDADE PELAS INFORMAÇÕES</h2>
<table class="assinaturas-modelo responsabilidade"><tbody>
<tr><td colspan="2">Declaro que os documentos que serviram de base para a emissão desta Declaração encontram-se à disposição do INSS para eventual consulta.</td></tr>
<tr><td>Lavrei a presente Declaração, que não contém emendas nem rasuras.<p class="local-modelo">${escapar(local)}</p><span class="linha-assinatura">Analista Técnico</span></td>
<td>Visto do Dirigente do Órgão competente.<p class="local-modelo">${escapar(local)}</p><span class="linha-assinatura">Coordenador (a) de Análise e Processos</span></td></tr></tbody></table>`;
  return `<table class="assinaturas-modelo"><tbody><tr>
<td>RESPONSÁVEL PELAS INFORMAÇÕES<span class="linha-assinatura">ASSINATURA DO SERVIDOR</span></td>
<td>VISTO<span class="linha-assinatura">ASSINATURA E CARIMBO DO SERVIDOR</span></td></tr>
<tr>${celulaModelo('LOCAL E DATA', campo(local), 2)}</tr></tbody></table>`;
}

/** Mantém o demonstrativo calculado disponível após o formulário, sem comprimir ou cortar períodos extensos. */
export function demonstrativo(dados: DadosDocumentoDtc): string {
  return `<div class="pagina-modelo demonstrativo-modelo"><h2>Demonstrativo anual por período</h2>
${dados.resultado.periodos
  .map(
    (p) => `<h3>${p.ordem}º período — ${escapar(data(p.inicioEfetivo))} A ${escapar(data(p.fim))}</h3>
<table class="frequencia"><thead><tr><th>Ano</th><th>Dias</th><th>Faltas</th><th>T/S</th><th>P/F</th><th>I/P</th><th>Outros</th><th>Contribuição</th><th>Efetivo exercício</th></tr></thead>
<tbody>${p.linhas
      .map(
        (l) =>
          `<tr>${celulasDaLinha([l.ano, l.diasBrutos, l.faltas, l.ts, l.pf, l.ip, l.outros, l.contribuicao, l.efetivoExercicio])}</tr>`,
      )
      .join('')}</tbody></table>`,
  )
  .join('')}
<h2>Totais calculados</h2><table><thead><tr><th>Tempo</th><th>Anos</th><th>Meses</th><th>Dias</th><th>Total em dias</th></tr></thead>
<tbody>${dados.resultado.linhasTotais.map((l) => `<tr><th>${escapar(l.rotulo)}${l.provisoria ? ' *' : ''}</th><td>${l.anos}</td><td>${l.meses}</td><td>${l.diasRestantes}</td><td>${l.dias}</td></tr>`).join('')}</tbody></table>
<p class="sem-emendas">* Incorporações sem regra aprovada para este documento.</p></div>`;
}
