import { semProvaDaFonte, type PreviaDtc } from '@sisdoc/contratos';
import { renderizarDocumentoDtc } from './dtc/modelo-dtc';

/** Usa dados da revisão salva em formulário sem número, data ou assinatura simulados. */
export function renderizarPreviaDtc(previa: Pick<PreviaDtc, 'documento' | 'fonte'>): string {
  return renderizarDocumentoDtc({
    classificacao: 'previa',
    tipo: previa.documento.tipo,
    numeroFormatado: null,
    dataEmissao: null,
    processo: previa.documento.conteudo.processo,
    fonte: semProvaDaFonte(previa.fonte),
    conteudo: previa.documento.conteudo,
    resultado: previa.documento.resultado,
    rodape: `Prévia da revisão ${previa.documento.revisao}; regra provisória ${previa.documento.resultado.regra.codigo} ${previa.documento.resultado.regra.versao}.`,
  });
}
