import { ROTULOS_CATEGORIA_INSS } from '@sisdoc/contratos';
import { campo, data, escapar } from '../html';
import { formatarCpf } from '../formatacao';
import {
  CNPJ_SEMAD,
  MARCA_INSS_PROVISORIO,
  TEXTO_SEM_EMENDAS,
  type DadosDocumentoDtc,
} from '../dtc/dados-documento-dtc';
import { celulaDtcV1, dataCampoDtcV1, mesAnoDtcV1, TITULOS_DTC_V1 } from './campos-dtc-v1';

/** Seleciona título/anexo por tipo, mantendo marcas de prévia e texto INSS provisório. */
export function cabecalhoDtcV1(dados: DadosDocumentoDtc): string {
  const titulo = TITULOS_DTC_V1[dados.tipo];
  const numero = dados.numeroFormatado
    ? `DECLARAÇÃO ${escapar(dados.numeroFormatado)}`
    : 'DECLARAÇÃO SEM NÚMERO (PRÉVIA)';
  return `
<header>
  ${dados.classificacao === 'previa' ? '<p class="marca">PRÉVIA — SEM VALIDADE OFICIAL</p>' : ''}
  ${dados.tipo === 'DTC_INSS' ? `<p class="marca">${escapar(MARCA_INSS_PROVISORIO)}</p>` : ''}
  <p class="orgao">PREFEITURA MUNICIPAL DE SÃO LUÍS — PMSL</p>
  <p class="orgao">SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO — SEMAD</p>
  ${dados.tipo === 'DTC_COMISSIONADO' ? `<p>CNPJ ${escapar(CNPJ_SEMAD)}</p>` : ''}
  ${titulo.anexo ? `<p class="anexo">${escapar(titulo.anexo)}</p>` : ''}
  <h1>${escapar(titulo.titulo)}</h1>
  ${titulo.subtitulo ? `<p class="subtitulo">${escapar(titulo.subtitulo)}</p>` : ''}
  <p class="fundamento">Portaria MPS nº 154/2008-DOU de 16.05.2008</p>
  <p class="numero">${numero} — Processo nº ${dados.processo ? escapar(dados.processo) : 'não informado'}</p>
</header>`;
}

/** Monta dados completos do servidor; inclui nome do pai apenas no modelo INSS. */
export function dadosPessoaisDtcV1(dados: DadosDocumentoDtc): string {
  const { fonte } = dados;
  const linhaPai = dados.tipo === 'DTC_INSS' ? `<tr>${celulaDtcV1('Nome do pai', campo(fonte.nomePai), 6)}</tr>` : '';
  return `
<h2>Dados do servidor</h2>
<table class="dados"><tbody>
<tr>${celulaDtcV1('Nome', campo(fonte.nome), 4)}${celulaDtcV1('Matrícula', campo(fonte.matricula), 2)}</tr>
<tr>${celulaDtcV1('RG', campo(fonte.rg), 2)}${celulaDtcV1('Órgão expedidor', campo(fonte.rgOrgao), 2)}${celulaDtcV1('Data de expedição', dataCampoDtcV1(fonte.rgExpedicao), 2)}</tr>
<tr>${celulaDtcV1('CPF', escapar(formatarCpf(fonte.cpf)), 2)}${celulaDtcV1('Título de eleitor', campo(fonte.tituloEleitor), 2)}${celulaDtcV1('PIS/PASEP', campo(fonte.pisPasep), 2)}</tr>
<tr>${celulaDtcV1('Data de nascimento', dataCampoDtcV1(fonte.nascimento), 2)}${celulaDtcV1('Nome da mãe', campo(fonte.nomeMae), 4)}</tr>
${linhaPai}
<tr>${celulaDtcV1('Endereço', campo(fonte.endereco), 6)}</tr>
<tr>${celulaDtcV1('Cargo exercido', campo(fonte.cargo), 3)}${celulaDtcV1('Referência/Padrão', campo(fonte.referencia), 1)}${celulaDtcV1('Órgão', campo(fonte.orgao), 2)}</tr>
<tr>${celulaDtcV1('Regime jurídico', campo(fonte.regimeJuridico), 2)}${celulaDtcV1('Admissão', dataCampoDtcV1(fonte.admissao), 2)}${celulaDtcV1('Processo nº', campo(dados.processo), 2)}</tr>
</tbody></table>`;
}

/** Monta atos de nomeação/exoneração apenas para DTC de cargos comissionados. */
export function cargosComissionadosDtcV1(dados: DadosDocumentoDtc): string {
  if (dados.tipo !== 'DTC_COMISSIONADO') return '';
  const blocos = dados.conteudo.cargos
    .map(
      (cargo, indice) => `
<table class="dados cargo"><tbody>
<tr>${celulaDtcV1(`${indice + 1}º cargo em comissão exercido`, campo(cargo.cargo), 6)}</tr>
<tr>${celulaDtcV1('Decreto de nomeação', campo(cargo.decretoNomeacao), 2)}${celulaDtcV1('Publicação no Diário Oficial', campo(cargo.publicacaoNomeacao), 2)}${celulaDtcV1('Data de entrada em exercício', dataCampoDtcV1(cargo.dataEntradaExercicio), 2)}</tr>
<tr>${celulaDtcV1('Decreto de exoneração', campo(cargo.decretoExoneracao), 2)}${celulaDtcV1('Publicação no Diário Oficial', campo(cargo.publicacaoExoneracao), 2)}${celulaDtcV1('Data de encerramento/afastamento', dataCampoDtcV1(cargo.dataEncerramento), 2)}</tr>
</tbody></table>`,
    )
    .join('');
  return `<h2>Cargos em comissão</h2>${blocos}`;
}

/** Renderiza períodos calculados e relaciona cargo/categoria INSS pela ordem validada. */
export function periodosDtcV1(dados: DadosDocumentoDtc): string {
  const inss = dados.tipo === 'DTC_INSS';
  const linhas = dados.resultado.periodos
    .map((periodo) => {
      const informado = dados.conteudo.periodos[periodo.ordem - 1];
      const categoria = inss && informado?.categoria ? ROTULOS_CATEGORIA_INSS[informado.categoria] : '';
      return `<tr><td>${escapar(periodo.ordem)}º período</td><td>${escapar(data(periodo.inicioEfetivo))}</td><td>A</td><td>${escapar(data(periodo.fim))}</td>${
        inss
          ? `<td class="texto-celula">${escapar(informado?.cargo ?? '')}</td><td class="texto-celula">${escapar(categoria)}</td>`
          : ''
      }<td>${escapar(periodo.totais.diasBrutos)}</td><td>${escapar(periodo.totais.contribuicaoMunicipio)}</td><td>${escapar(periodo.totais.efetivoExercicio)}</td></tr>`;
    })
    .join('');
  return `
<h2>Períodos compreendidos nesta declaração</h2>
<table class="periodos"><thead><tr><th>Período</th><th>Início</th><th></th><th>Fim</th>${inss ? '<th>Cargo/função</th><th>Categoria funcional</th>' : ''}<th>Dias</th><th>Contribuição</th><th>Efetivo exercício</th></tr></thead>
<tbody>${linhas}</tbody></table>
<p class="texto"><strong>Períodos:</strong> ${escapar(dados.resultado.textoPeriodos)}</p>
<p class="texto"><strong>Total:</strong> ${escapar(dados.resultado.textoTotal || '0 dias')}</p>`;
}

/** Apresenta totais calculados e identifica linhas provisórias ou inferidas do modelo. */
export function totaisDtcV1(dados: DadosDocumentoDtc): string {
  const inferidas = dados.tipo !== 'DTC_IPAM';
  const linhas = dados.resultado.linhasTotais
    .map(
      (linha) =>
        `<tr><th class="rotulo-total">${escapar(linha.rotulo)}${
          linha.provisoria ? ' *' : ''
        }</th><td>${escapar(linha.anos)}</td><td>${escapar(linha.meses)}</td><td>${escapar(linha.diasRestantes)}</td><td>${escapar(linha.dias)}</td></tr>`,
    )
    .join('');
  return `
<h2>Totais</h2>
<table class="totais"><thead><tr><th>Tempo</th><th>Anos</th><th>Meses</th><th>Dias</th><th>Total em dias</th></tr></thead>
<tbody>${linhas}</tbody></table>
<p class="nota">* Linha provisória: ${inferidas ? 'estrutura inferida do modelo de referência e ' : ''}incorporações sem regra aprovada para este documento.</p>`;
}

/** Mostra contribuições IPAM nos tipos compatíveis, usando os períodos consultados da fonte. */
export function periodosIpamDtcV1(dados: DadosDocumentoDtc): string {
  if (dados.tipo === 'DTC_INSS') return '';
  const itens = dados.fonte.periodosIpam
    .map((periodo) => `<li>${escapar(mesAnoDtcV1(periodo.inicio))} A ${escapar(mesAnoDtcV1(periodo.fim))}</li>`)
    .join('');
  return `
<h2>Períodos no IPAM</h2>
${itens ? `<ul class="ipam">${itens}</ul>` : '<p>Não há períodos de contribuição ao IPAM registrados na fonte.</p>'}`;
}

/** Apresenta licenças, documentação e observações INSS escapadas, preservando indicação provisória. */
export function blocosInssDtcV1(dados: DadosDocumentoDtc): string {
  const inss = dados.conteudo.inss;
  if (dados.tipo !== 'DTC_INSS' || !inss) return '';
  const documentos = [
    inss.documentacao.nomeacao ? 'Ato de nomeação' : null,
    inss.documentacao.ctps ? 'Carteira de Trabalho e Previdência Social (CTPS)' : null,
    inss.documentacao.folha ? 'Folhas de pagamento' : null,
    inss.documentacao.frequencia ? 'Registros de frequência' : null,
    inss.documentacao.outros ? `Outros: ${inss.documentacao.outros}` : null,
  ].filter((item): item is string => item !== null);
  return `
<section class="bloco-inss">
<h2>Licenças e afastamentos <span class="provisorio">(texto provisório)</span></h2>
<p class="texto">${inss.licencas.possui ? 'SIM' : 'NÃO'}${inss.licencas.descricao ? ` — ${escapar(inss.licencas.descricao)}` : ''}</p>
<h2>Documentação-base <span class="provisorio">(texto provisório)</span></h2>
<ul>${documentos.map((item) => `<li>${escapar(item)}</li>`).join('')}</ul>
<h2>Observações <span class="provisorio">(texto provisório)</span></h2>
<p class="texto">${inss.observacao ? escapar(inss.observacao) : '&nbsp;'}</p>
</section>`;
}

/** Monta áreas de assinatura por tipo sem preencher assinaturas efetivas. */
export function assinaturasDtcV1(dados: DadosDocumentoDtc): string {
  const local = `SÃO LUÍS - MA: ${dados.dataEmissao ? escapar(data(dados.dataEmissao)) : '____/____/______'}`;
  if (dados.tipo === 'DTC_INSS') {
    return `
<section class="fechamento">
<p class="local">${local}</p>
<div class="assinaturas duas"><div class="assinatura">Analista técnico</div><div class="assinatura">Coordenador(a)</div></div>
<p class="sem-emendas">${escapar(TEXTO_SEM_EMENDAS)}</p>
</section>`;
  }
  return `
<section class="fechamento">
<p class="local">${local}</p>
<div class="assinaturas"><div class="assinatura">Responsável pelas informações</div><div class="assinatura">Visto</div></div>
<div class="assinaturas"><div class="assinatura">Assinatura do servidor</div><div class="assinatura">Assinatura e carimbo</div></div>
${dados.tipo === 'DTC_COMISSIONADO' ? '<div class="area-ipam"><p>INSTITUTO DE PREVIDÊNCIA E ASSISTÊNCIA DO MUNICÍPIO – IPAM</p><p class="nota">Área de uso do IPAM</p></div>' : ''}
<p class="sem-emendas">${escapar(TEXTO_SEM_EMENDAS)}</p>
</section>`;
}
