import type { DocumentoDtc } from '@sisdoc/contratos';
import { useRef } from 'react';
import { chaveDaRevisao, type ChaveEmissaoRevisao } from '../../compartilhado/chave-emissao';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import {
  comPrefixo,
  CONFERENCIA_NAO_CONFIRMADA,
  EMISSAO_NAO_CONFIRMADA,
  EMISSAO_SEM_RESPOSTA,
  erroSemResposta,
  PREFIXOS_RASCUNHO_SALVO,
} from '../../compartilhado/erro-gesto-composto';
import type { Coordenador } from '../../compartilhado/escolha-coordenador';
import { DESCRICAO_EMITIR_AGORA, recusaPorModeloSemAprovacao } from '../../compartilhado/glossario';
import { resumoEmitirAgora } from '../../compartilhado/resumo-emitir-agora';
import { memoriaFiltros } from '../../aplicacao/sessao/memoria-filtros';
import { api, ErroApi } from '../../infraestrutura/api';
import { conflitoDeRevisao, ENCAMINHAMENTO_NAO_CONFIRMADO } from './erros-gravacao-dtc';
import { motivoDoGesto } from './pendencias-dtc';
import type { PermissoesDtc } from './permissoes-dtc';
import { retiradaDaDtc } from './retirada-dtc';
import type { GestoDtc, PropsAssistenteDtc } from './tipos-assistente-dtc';
import type { CalculoDtc } from './use-calculo-dtc';
import type { EstadoDtc } from './use-estado-dtc';
import type { FocoAssistenteDtc } from './use-foco-assistente-dtc';
import type { GravacaoDtc } from './use-gravacao-dtc';

export type GestosDtc = {
  concluir: (acao: GestoDtc) => Promise<void>;
  retirar: () => Promise<void>;
  motivoAcao: (acao: GestoDtc) => string | null;
};

export type EntradaGestos = EstadoDtc &
  PermissoesDtc &
  CalculoDtc &
  FocoAssistenteDtc &
  GravacaoDtc & { props: PropsAssistenteDtc; rotulo: string };

/** Emitir agora: o diálogo único com o resumo; nada é gravado se o operador cancelar (FR-031). */
function confirmarEmissaoDtc(entrada: EntradaGestos, confirmar: Confirmar): Promise<boolean> {
  const documento = entrada.documento;
  const servidor = entrada.props.servidor;
  return confirmar({
    titulo: 'Emitir agora',
    rotuloAcao: 'Emitir agora',
    descricao: DESCRICAO_EMITIR_AGORA,
    resumo: resumoEmitirAgora({
      documento: entrada.rotulo,
      servidor: documento?.nome ?? entrada.fonteEdicao?.nome ?? servidor.nome,
      matricula: documento?.matricula ?? servidor.matricula,
      numeroVinculo: entrada.numeroVinculo,
      rascunho: situacaoDoRascunhoNaEmissao(documento, entrada.alterado),
    }),
  });
}

function situacaoDoRascunhoNaEmissao(documento: DocumentoDtc | null, alterado: boolean): string {
  if (!documento) return 'DTC nova: será salva antes de emitir.';
  if (alterado) return 'Com alterações não salvas: serão salvas antes de emitir.';
  return `Revisão ${documento.revisao}, salva.`;
}

/** Prova da fonte da revisão gravada (prévia da API), exigida para conferir e emitir. */
async function provaDaRevisao(entrada: EntradaGestos, salvo: DocumentoDtc): Promise<string> {
  const atual = await api.previaDtc(salvo.id);
  if (atual.documento.id !== salvo.id || atual.documento.revisao !== salvo.revisao) {
    throw new ErroApi(409, 'A DTC mudou durante a verificação. Reabra-a e confira a prévia de novo.');
  }
  if (atual.documento.pendencias.length)
    throw new ErroApi(409, `há pendências: ${atual.documento.pendencias.join(' ')}`);
  entrada.setPrevia(atual);
  return atual.fonte.provaFonte;
}

async function encaminharSalvo(entrada: EntradaGestos, salvo: DocumentoDtc, destinatario: Coordenador): Promise<void> {
  const atualizado = await api.encaminharDtc(entrada.props.csrf, salvo.id, {
    revisao: salvo.revisao,
    destinatarioId: destinatario.id,
  });
  if (!entrada.ativa.current) return;
  if (atualizado.id !== salvo.id) throw new ErroApi(0, ENCAMINHAMENTO_NAO_CONFIRMADO);
  memoriaFiltros.guardarCoordenador(destinatario.id);
  entrada.setDocumento(atualizado);
  entrada.setAcoes(undefined);
  entrada.setConferidoEm(null);
  entrada.focarAposAcao();
  window.dispatchEvent(new Event('sisdoc:alteracao'));
  entrada.setMensagem(
    `DTC encaminhada a ${destinatario.nome} para conferência. Você pode retirar o encaminhamento enquanto o coordenador não agir.`,
  );
}

async function conferirSalvo(entrada: EntradaGestos, salvo: DocumentoDtc, provaFonte: string): Promise<void> {
  const resposta = await api.conferirDtc(entrada.props.csrf, salvo.id, {
    revisao: salvo.revisao,
    provaFonte,
    confirmar: true,
  });
  if (resposta.documentoId !== salvo.id) throw new ErroApi(0, CONFERENCIA_NAO_CONFIRMADA);
  window.dispatchEvent(new Event('sisdoc:alteracao'));
  entrada.props.onPendente(false);
  // Como a DOF: a conferida sai do assistente e segue em Conferidas, onde abre na revisão (emitir ou devolver).
  entrada.props.onFechar(`${entrada.rotulo} conferida. Ela segue para emissão em Conferidas.`);
}

/** Emissão direta da DTC já gravada, com a chave de idempotência da revisão. */
async function emitirSalvo(
  entrada: EntradaGestos,
  chave: { current: ChaveEmissaoRevisao | null },
  salvo: DocumentoDtc,
  provaFonte: string,
): Promise<void> {
  const situacao = await api.emitirDtc(entrada.props.csrf, salvo.id, chaveDaRevisao(chave, salvo.revisao), {
    revisao: salvo.revisao,
    provaFonte,
    revisaoConfirmada: true,
  });
  if (situacao.documentoId !== salvo.id) throw new ErroApi(0, EMISSAO_NAO_CONFIRMADA);
  if (!entrada.ativa.current) return;
  entrada.props.onPendente(false);
  window.dispatchEvent(new Event('sisdoc:alteracao'));
  entrada.setEmissao(situacao);
}

function tratarFalhaDoGesto(entrada: EntradaGestos, erro: unknown, acao: GestoDtc, salvouAgora: boolean): void {
  // Outra aba ou outra pessoa gravou antes e esta tela não gravou nada agora: o aviso de edição concorrente.
  if (!salvouAgora && conflitoDeRevisao(erro)) {
    entrada.setConflito(erro.message);
    return;
  }
  if (acao === 'emitir' && recusaPorModeloSemAprovacao(erro)) {
    entrada.setModeloSemAprovacao(true);
    if (salvouAgora) entrada.props.onErro(comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.emitir));
    return;
  }
  const falha = acao === 'emitir' ? erroSemResposta(erro, EMISSAO_SEM_RESPOSTA) : erro;
  entrada.props.onErro(salvouAgora ? comPrefixo(falha, PREFIXOS_RASCUNHO_SALVO[acao]) : falha);
}

/**
 * Os gestos da etapa Revisar (gravam, se houver alteração, e concluem pela ação escolhida) e a retirada do
 * encaminhamento. A chave da emissão vive no assistente: reenviar a mesma revisão reaproveita a mesma chave.
 */
export function useGestosDtc(entrada: EntradaGestos, confirmar: Confirmar): GestosDtc {
  const chave = useRef<ChaveEmissaoRevisao | null>(null);
  const retirar = retiradaDaDtc(entrada, confirmar);

  function motivoAcao(acao: GestoDtc): string | null {
    return motivoDoGesto(acao, {
      ocupado: entrada.ocupado !== null,
      salvarAntes: entrada.salvarAntes,
      pendenciasLocais: entrada.pendenciasLocais,
      pendencias: entrada.pendencias,
      documento: entrada.documento,
      motivo: entrada.motivo,
      modeloSemAprovacao: entrada.modeloSemAprovacao,
      temDestinatario: Boolean(entrada.destinatario),
      temPrevia: Boolean(entrada.html),
      conferiu: entrada.conferiu,
    });
  }

  async function concluirSalvo(acao: GestoDtc, salvo: DocumentoDtc): Promise<void> {
    if (acao === 'encaminhar' && entrada.destinatario) return encaminharSalvo(entrada, salvo, entrada.destinatario);
    const provaFonte = await provaDaRevisao(entrada, salvo);
    if (acao === 'conferir') return conferirSalvo(entrada, salvo, provaFonte);
    return emitirSalvo(entrada, chave, salvo, provaFonte);
  }

  async function concluir(acao: GestoDtc): Promise<void> {
    if (motivoAcao(acao)) return;
    if (acao === 'emitir' && !(await confirmarEmissaoDtc(entrada, confirmar))) return;
    const salvouAgora = entrada.salvarAntes;
    const salvo = await entrada.gravar(acao);
    if (!salvo) return;
    try {
      entrada.props.onLimpar();
      entrada.setConflito(null);
      entrada.setOcupado(acao);
      await concluirSalvo(acao, salvo);
    } catch (erro) {
      if (!entrada.ativa.current) return;
      tratarFalhaDoGesto(entrada, erro, acao, salvouAgora);
    } finally {
      if (entrada.ativa.current) entrada.setOcupado(null);
    }
  }

  return { concluir, retirar, motivoAcao };
}
