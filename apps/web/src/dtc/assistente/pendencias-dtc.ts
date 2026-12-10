import {
  conteudoDtcSchema,
  numeroProcessoSchema,
  validarConteudoDtc,
  type ConteudoDtc,
  type DocumentoDtc,
  type ResultadoCalculoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import type { EtapaDtc } from '../../aplicacao/rotas';
import { avisoDoTipo } from '../../compartilhado/aviso-aprovacao-modelo';
import { EMISSAO_INDISPONIVEL_MODELO } from '../../compartilhado/glossario';
import type { GestoDtc, PendenciaDtc } from './tipos-assistente-dtc';

const DATA = /^\d{4}-\d{2}-\d{2}$/;

function pendenciaDoProcesso(id: string, conteudo: ConteudoDtc): PendenciaDtc[] {
  if (conteudo.processo === null || numeroProcessoSchema.safeParse(conteudo.processo).success) return [];
  return [
    {
      id: 'processo',
      etapa: 'dados',
      alvo: `${id}-processo`,
      mensagem: 'Confira o número do processo: só letras, números, espaço, ponto, barra e hífen.',
    },
  ];
}

/** Por período, na ordem: as datas e, no INSS, o cargo/função. */
function pendenciasDosPeriodos(id: string, tipo: TipoDtc, conteudo: ConteudoDtc): PendenciaDtc[] {
  return conteudo.periodos.flatMap((periodo, indice) => {
    const lista: PendenciaDtc[] = [];
    if (!DATA.test(periodo.inicio) || !DATA.test(periodo.fim)) {
      lista.push({
        id: `p${indice}-datas`,
        etapa: 'periodos',
        alvo: `${id}-p${indice}-${DATA.test(periodo.inicio) ? 'fim' : 'inicio'}`,
        mensagem: `Informe o início e o fim do ${indice + 1}º período.`,
      });
    }
    if (tipo === 'DTC_INSS' && !periodo.cargo?.trim()) {
      lista.push({
        id: `p${indice}-cargo`,
        etapa: 'periodos',
        alvo: `${id}-p${indice}-cargo`,
        mensagem: `Informe o cargo/função do ${indice + 1}º período.`,
      });
    }
    return lista;
  });
}

function pendenciasDosCargos(id: string, tipo: TipoDtc, conteudo: ConteudoDtc): PendenciaDtc[] {
  if (tipo !== 'DTC_COMISSIONADO') return [];
  return conteudo.cargos.flatMap((cargo, indice) => {
    const completo =
      [cargo.cargo, cargo.decretoNomeacao, cargo.publicacaoNomeacao].every((valor) => valor.trim()) &&
      DATA.test(cargo.dataEntradaExercicio);
    if (completo) return [];
    return [
      {
        id: `c${indice}`,
        etapa: 'cargos' as const,
        alvo: `${id}-c${indice}-cargo`,
        mensagem: `Complete o ${indice + 1}º cargo: cargo em comissão, decreto e publicação da nomeação e entrada em exercício.`,
      },
    ];
  });
}

function pendenciaDasLicencas(id: string, tipo: TipoDtc, conteudo: ConteudoDtc): PendenciaDtc[] {
  if (tipo !== 'DTC_INSS' || !conteudo.inss?.licencas.possui || conteudo.inss.licencas.descricao?.trim()) return [];
  return [
    {
      id: 'licencas',
      etapa: 'documentacao',
      alvo: `${id}-licencas`,
      mensagem: 'Descreva as licenças e os afastamentos informados.',
    },
  ];
}

/** Etapa onde "Corrigir" leva uma regra do contrato, pela raiz do caminho do campo. */
function etapaDoCaminho(raiz: string): EtapaDtc {
  if (raiz === 'periodos') return 'periodos';
  if (raiz === 'cargos') return 'cargos';
  if (raiz === 'inss') return 'documentacao';
  return 'dados';
}

/** Regras do contrato que ainda não apareceram com a mesma mensagem (acrescentadas à lista, na ordem). */
function acrescentarRegras(lista: PendenciaDtc[], tipo: TipoDtc, conteudo: ConteudoDtc): void {
  for (const problema of validarConteudoDtc(tipo, conteudo)) {
    if (lista.some((item) => item.mensagem === problema.mensagem)) continue;
    const etapa = etapaDoCaminho(problema.caminho.split('.')[0]);
    lista.push({ id: `regra-${problema.caminho}`, etapa, mensagem: problema.mensagem });
  }
}

/** Pendências de forma, na ordem das etapas, com o campo que "Corrigir" foca (o servidor valida de novo ao gravar). */
export function pendenciasDoConteudo(id: string, tipo: TipoDtc, conteudo: ConteudoDtc): PendenciaDtc[] {
  const lista: PendenciaDtc[] = [
    ...pendenciaDoProcesso(id, conteudo),
    ...pendenciasDosPeriodos(id, tipo, conteudo),
    ...pendenciasDosCargos(id, tipo, conteudo),
    ...pendenciaDasLicencas(id, tipo, conteudo),
  ];
  acrescentarRegras(lista, tipo, conteudo);
  if (!lista.length && !conteudoDtcSchema.safeParse(conteudo).success) {
    lista.push({
      id: 'forma',
      etapa: 'periodos',
      mensagem: 'Confira os campos das etapas: há valor fora do formato aceito.',
    });
  }
  return lista;
}

/** Pendências: as da tela e, com a DTC salva e sem alteração, as que a API apontou; por fim, a falha do cálculo local. */
export function pendenciasDaTela(
  pendenciasLocais: PendenciaDtc[],
  documento: DocumentoDtc | null,
  alterado: boolean,
  erroDoCalculo: string | null,
): PendenciaDtc[] {
  const doServidor: PendenciaDtc[] =
    !alterado && documento
      ? documento.pendencias.map((texto, indice) => ({ id: `servidor-${indice}`, etapa: 'revisar', mensagem: texto }))
      : [];
  const doCalculo: PendenciaDtc[] =
    erroDoCalculo !== null && !pendenciasLocais.length
      ? [{ id: 'calculo', etapa: 'periodos', mensagem: erroDoCalculo }]
      : [];
  return [...pendenciasLocais, ...doServidor, ...doCalculo];
}

/**
 * Avisos do cálculo na etapa Revisar, uma vez cada (FR-022): o perfil inferido já está no aviso do tipo do cabeçalho
 * ("Totais inferidos", "Modelo INSS provisório"), e o aviso das incorporações provisórias vem uma vez, não um por ano.
 */
export function avisosDoCalculo(resultado: ResultadoCalculoDtc | null, tipo: TipoDtc): string[] {
  return [
    ...new Set(
      (resultado?.avisos ?? [])
        .filter((aviso) => !(aviso.codigo === 'perfil_inferido' && avisoDoTipo(tipo)))
        .map((aviso) => aviso.mensagem),
    ),
  ];
}

export type SituacaoSalvamento = {
  podeEditar: boolean;
  ocupado: boolean;
  pendenciasLocais: PendenciaDtc[];
  pendencias: PendenciaDtc[];
  documento: DocumentoDtc | null;
  conferiu: boolean;
  alterado: boolean;
  motivo: string;
};

/** Por que "Salvar" não grava agora (FR-032), ao lado do botão. */
export function bloqueioDoSalvamento(situacao: SituacaoSalvamento): string | null {
  if (!situacao.podeEditar || situacao.ocupado) return null;
  if (situacao.pendenciasLocais.length || situacao.pendencias.some((item) => item.id === 'calculo'))
    return 'Resolva as pendências da etapa Revisar para salvar.';
  if (!situacao.documento)
    return situacao.conferiu
      ? null
      : 'Para criar o rascunho, marque "Conferi a prévia com os documentos" na etapa Revisar.';
  if (!situacao.alterado) return 'Nenhuma alteração para salvar.';
  if (!situacao.motivo.trim()) return 'Informe o motivo da alteração.';
  return null;
}

export type SituacaoGesto = {
  ocupado: boolean;
  salvarAntes: boolean;
  pendenciasLocais: PendenciaDtc[];
  pendencias: PendenciaDtc[];
  documento: DocumentoDtc | null;
  motivo: string;
  modeloSemAprovacao: boolean;
  temDestinatario: boolean;
  temPrevia: boolean;
  conferiu: boolean;
};

/** Por que o gesto não pode rodar agora (FR-032), ao lado do botão. */
export function motivoDoGesto(acao: GestoDtc, situacao: SituacaoGesto): string | null {
  if (situacao.ocupado) return null;
  if (situacao.salvarAntes && situacao.pendenciasLocais.length) return 'Resolva as pendências acima antes de concluir.';
  if (situacao.salvarAntes && situacao.documento && !situacao.motivo.trim())
    return 'Informe o motivo da alteração no rodapé.';
  if (acao !== 'encaminhar' && situacao.pendencias.length)
    return `Resolva as pendências acima para ${acao === 'emitir' ? 'emitir' : 'conferir'}.`;
  if (acao === 'emitir' && situacao.modeloSemAprovacao) return `${EMISSAO_INDISPONIVEL_MODELO}.`;
  if (acao === 'encaminhar' && !situacao.temDestinatario) return 'Escolha o coordenador que vai conferir.';
  if (!situacao.temPrevia) return 'Aguarde a prévia para concluir.';
  if (!situacao.conferiu) return 'Marque "Conferi a prévia com os documentos" para concluir.';
  return null;
}
