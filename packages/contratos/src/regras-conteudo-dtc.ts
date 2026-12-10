import type { ConteudoDtc, TipoDtc } from './dtc';

export type ProblemaConteudoDtc = { caminho: string; mensagem: string };

type PeriodoOrdenado = ConteudoDtc['periodos'][number] & { indice: number };

/**
 * Regras de um período, na ordem em que a tela e a API as listam. O índice é o original (antes da ordenação), para
 * que caminho e mensagem apontem o período como o usuário o informou.
 */
function problemasDoPeriodo(
  tipo: TipoDtc,
  periodo: PeriodoOrdenado,
  anterior: PeriodoOrdenado | undefined,
): ProblemaConteudoDtc[] {
  const problemas: ProblemaConteudoDtc[] = [];
  if (periodo.fim < periodo.inicio) {
    problemas.push({
      caminho: `periodos.${periodo.indice}.fim`,
      mensagem: `O fim do ${periodo.indice + 1}º período é anterior ao início.`,
    });
  }
  if (anterior && periodo.inicio <= anterior.fim) {
    problemas.push({ caminho: `periodos.${periodo.indice}.inicio`, mensagem: 'Os períodos não podem se sobrepor.' });
  }
  if (tipo === 'DTC_INSS' && periodo.categoria === null) {
    problemas.push({
      caminho: `periodos.${periodo.indice}.categoria`,
      mensagem: `Informe a categoria funcional do ${periodo.indice + 1}º período.`,
    });
  }
  if (tipo !== 'DTC_INSS' && periodo.categoria !== null) {
    problemas.push({
      caminho: `periodos.${periodo.indice}.categoria`,
      mensagem: 'A categoria funcional só se aplica à DTC INSS.',
    });
  }
  if (tipo === 'DTC_INSS' && periodo.cargo === null) {
    problemas.push({
      caminho: `periodos.${periodo.indice}.cargo`,
      mensagem: `Informe o cargo/função do ${periodo.indice + 1}º período.`,
    });
  }
  if (tipo !== 'DTC_INSS' && periodo.cargo !== null) {
    problemas.push({
      caminho: `periodos.${periodo.indice}.cargo`,
      mensagem: 'O cargo/função por período só se aplica à DTC INSS.',
    });
  }
  return problemas;
}

/** A sobreposição compara cada período com o anterior na ordem de início. */
function problemasDosPeriodos(tipo: TipoDtc, periodos: ConteudoDtc['periodos']): ProblemaConteudoDtc[] {
  const problemas: ProblemaConteudoDtc[] = [];
  const ordenados = periodos
    .map((periodo, indice) => ({ ...periodo, indice }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
  for (const [posicao, periodo] of ordenados.entries()) {
    problemas.push(...problemasDoPeriodo(tipo, periodo, ordenados[posicao - 1]));
  }
  return problemas;
}

function problemasDosCargos(tipo: TipoDtc, cargos: ConteudoDtc['cargos']): ProblemaConteudoDtc[] {
  const problemas: ProblemaConteudoDtc[] = [];
  if (tipo === 'DTC_COMISSIONADO' && cargos.length < 1) {
    problemas.push({ caminho: 'cargos', mensagem: 'Informe ao menos um cargo em comissão (até três).' });
  }
  if (tipo !== 'DTC_COMISSIONADO' && cargos.length > 0) {
    problemas.push({ caminho: 'cargos', mensagem: 'Cargos em comissão só se aplicam à DTC Comissionado.' });
  }
  for (const [indice, cargo] of cargos.entries()) {
    const saida = [cargo.decretoExoneracao, cargo.publicacaoExoneracao, cargo.dataEncerramento];
    if (saida.some((valor) => valor !== null) && saida.some((valor) => valor === null)) {
      problemas.push({
        caminho: `cargos.${indice}.decretoExoneracao`,
        mensagem: `No ${indice + 1}º cargo, informe decreto, publicação e data de encerramento juntos, ou nenhum deles.`,
      });
    }
    if (cargo.dataEncerramento !== null && cargo.dataEncerramento < cargo.dataEntradaExercicio) {
      problemas.push({
        caminho: `cargos.${indice}.dataEncerramento`,
        mensagem: `No ${indice + 1}º cargo, o encerramento é anterior à entrada em exercício.`,
      });
    }
  }
  return problemas;
}

/** Descrição e "outros" são testados como falsy (texto vazio conta como ausente), não só como null. */
function problemasDoInss(tipo: TipoDtc, inss: ConteudoDtc['inss']): ProblemaConteudoDtc[] {
  if (tipo !== 'DTC_INSS') {
    return inss ? [{ caminho: 'inss', mensagem: 'Os dados de INSS só se aplicam à DTC INSS.' }] : [];
  }
  if (!inss) {
    return [{ caminho: 'inss', mensagem: 'Informe licenças, documentação-base e observações da DTC INSS.' }];
  }
  const problemas: ProblemaConteudoDtc[] = [];
  if (inss.licencas.possui && !inss.licencas.descricao) {
    problemas.push({
      caminho: 'inss.licencas.descricao',
      mensagem: 'Descreva as licenças/afastamentos (períodos e tipo).',
    });
  }
  if (!inss.licencas.possui && inss.licencas.descricao) {
    problemas.push({
      caminho: 'inss.licencas.descricao',
      mensagem: 'Remova a descrição ou marque que há licenças.',
    });
  }
  const documentacao = inss.documentacao;
  if (
    !documentacao.nomeacao &&
    !documentacao.ctps &&
    !documentacao.folha &&
    !documentacao.frequencia &&
    !documentacao.outros
  ) {
    problemas.push({ caminho: 'inss.documentacao', mensagem: 'Indique ao menos uma documentação-base.' });
  }
  return problemas;
}

/** Regras de forma por tipo, compartilhadas entre tela e servidor. */
export function validarConteudoDtc(tipo: TipoDtc, conteudo: ConteudoDtc): ProblemaConteudoDtc[] {
  return [
    ...problemasDosPeriodos(tipo, conteudo.periodos),
    ...problemasDosCargos(tipo, conteudo.cargos),
    ...problemasDoInss(tipo, conteudo.inss),
  ];
}
