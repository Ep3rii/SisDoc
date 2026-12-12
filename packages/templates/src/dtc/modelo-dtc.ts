import { BRASAO_MUNICIPAL } from '../brasao';
import { celulaModelo } from '../celula-modelo';
import { ESTILO_MODELOS_OFICIAIS } from '../estilo-modelos-oficiais';
import { campo, escapar } from '../html';
import { CNPJ_SEMAD, TEXTO_SEM_EMENDAS, type DadosDocumentoDtc } from './dados-documento-dtc';
import { adicionaisInss, assinaturas, cargos, demonstrativo, ipam, pessoais, periodos } from './secoes-modelo-dtc';

export const ESTILO_DOCUMENTO_DTC = ESTILO_MODELOS_OFICIAIS;

/** Compõe o formulário local por tipo; a prévia não se torna emissão e o cálculo é um anexo separado. */
export function renderizarDocumentoDtc(dados: DadosDocumentoDtc): string {
  const inss = dados.tipo === 'DTC_INSS';
  const comissionado = dados.tipo === 'DTC_COMISSIONADO';
  const previa = dados.classificacao === 'previa';
  const titulo = inss ? 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO AO RGPS – DTC' : 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO';
  const aviso = previa
    ? `<p class="aviso-modelo">PRÉVIA — SEM VALIDADE OFICIAL. Não é conferência nem emissão.</p>${dados.resultado.avisos
        .map((a) => `<p class="aviso-modelo">${escapar(a.mensagem)}</p>`)
        .join('')}`
    : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapar(titulo)} ${escapar(dados.numeroFormatado ?? '(prévia)')}</title>
<style>${ESTILO_DOCUMENTO_DTC}</style></head><body>
<div class="pagina-modelo ${inss ? 'inss-modelo' : 'dtc-formulario'}">
${aviso}<header class="cabecalho-modelo"><img class="brasao" src="${BRASAO_MUNICIPAL}" alt="Brasão de São Luís">
<p>PREFEITURA DE SÃO LUÍS</p><p>SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO - SEMAD</p>
${!inss ? `<p>ANEXO ${comissionado ? 'VIII' : 'III'}</p>` : ''}<h1>${titulo}</h1>
${comissionado ? '<p class="fundamento">PARA FINS DE OBTENÇÃO DE BENEFÍCIO JUNTO AO INSS</p>' : ''}
<p>${escapar(dados.numeroFormatado ?? 'SEM NÚMERO (PRÉVIA)')}</p></header>
<table class="dados-modelo"><tr>${celulaModelo('Órgão emitente', campo('SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO - SEMAD'), 4)}${celulaModelo('CNPJ', campo(CNPJ_SEMAD), 2)}</tr></table>
${pessoais(dados)}
<h2 class="secao-titulo">DADOS FUNCIONAIS &nbsp; PROCESSO Nº ${escapar(dados.processo ?? 'não informado')}</h2>
${
  inss
    ? periodos(dados)
    : comissionado
      ? cargos(dados)
      : `<table class="dados-modelo"><tbody>
<tr>${celulaModelo('Cargo exercido', campo(dados.fonte.cargo))}</tr><tr><td><span class="rotulo">PERÍODO COMPREENDIDO NESTA DECLARAÇÃO:</span>${periodos(dados)}</td></tr></tbody></table>`
}
${
  inss
    ? '</div><div class="pagina-modelo inss-modelo">' + adicionaisInss(dados) + assinaturas(dados)
    : assinaturas(dados) +
      `<div class="observacoes-modelo"><h2>OBSERVAÇÕES E OCORRÊNCIAS:</h2>${comissionado ? periodos(dados) : ''}${ipam(dados)}</div>`
}
<p class="sem-emendas">${escapar(TEXTO_SEM_EMENDAS)}</p>
${dados.rodape ? `<p class="prova-modelo">${escapar(dados.rodape)}</p>` : ''}
</div>${demonstrativo(dados)}</body></html>`;
}
