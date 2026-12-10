import type { DocumentoDtc } from '@sisdoc/contratos';
import { useRef } from 'react';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import {
  comPrefixo,
  EMISSAO_NAO_CONFIRMADA,
  EMISSAO_SEM_RESPOSTA,
  PREFIXOS_RASCUNHO_SALVO,
} from '../../compartilhado/erro-gesto-composto';
import { DESCRICAO_EMITIR_AGORA, recusaPorModeloSemAprovacao } from '../../compartilhado/glossario';
import { memoriaFiltros } from '../../documentos/memoria-filtros';
import { api, ErroApi } from '../../infraestrutura/api';
import {
  CONFERENCIA_NAO_CONFIRMADA,
  conflitoDeRevisao,
  ENCAMINHAMENTO_NAO_CONFIRMADO,
  erroSemResposta,
} from './erros-gravacao-dtc';
import { motivoDoGesto } from './pendencias-dtc';
import type { PermissoesDtc } from './permissoes-dtc';
import { retiradaDaDtc } from './retirada-dtc';
import type { GestoDtc, PropsAssistenteDtc } from './tipos-assistente-dtc';
import type { CalculoDtc } from './use-calculo-dtc';
import type { Destinatario, EstadoDtc } from './use-estado-dtc';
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
function confirmarEmissaoDtc(e: EntradaGestos, confirmar: Confirmar): Promise<boolean> {
  const documento = e.documento;
  const servidor = e.props.servidor;
  return confirmar({
    titulo: 'Emitir agora',
    rotuloAcao: 'Emitir agora',
    descricao: DESCRICAO_EMITIR_AGORA,
    resumo: [
      ['Documento', e.rotulo],
      ['Servidor', documento?.nome ?? e.fonteEdicao?.nome ?? servidor.nome],
      [
        'Matrícula e vínculo',
        <>
          <span className="nowrap">{documento?.matricula ?? servidor.matricula}</span>
          {e.numeroVinculo !== null ? ` · vínculo ${e.numeroVinculo}` : ''}
        </>,
      ],
      ['Conferência', 'Sem conferência anterior: a sua conferência fica registrada no mesmo ato da emissão.'],
      ['Rascunho', situacaoDoRascunhoNaEmissao(documento, e.alterado)],
    ],
  });
}

function situacaoDoRascunhoNaEmissao(documento: DocumentoDtc | null, alterado: boolean): string {
  if (!documento) return 'DTC nova: será salva antes de emitir.';
  if (alterado) return 'Com alterações não salvas: serão salvas antes de emitir.';
  return `Revisão ${documento.revisao}, salva.`;
}

/** Prova da fonte da revisão gravada (prévia da API), exigida para conferir e emitir. */
async function provaDaRevisao(e: EntradaGestos, salvo: DocumentoDtc): Promise<string> {
  const atual = await api.previaDtc(salvo.id);
  if (atual.documento.id !== salvo.id || atual.documento.revisao !== salvo.revisao) {
    throw new ErroApi(409, 'A DTC mudou durante a verificação. Reabra-a e confira a prévia de novo.');
  }
  if (atual.documento.pendencias.length)
    throw new ErroApi(409, `há pendências: ${atual.documento.pendencias.join(' ')}`);
  e.setPrevia(atual);
  return atual.fonte.provaFonte;
}

async function encaminharSalvo(e: EntradaGestos, salvo: DocumentoDtc, destinatario: Destinatario): Promise<void> {
  const atualizado = await api.encaminharDtc(e.props.csrf, salvo.id, {
    revisao: salvo.revisao,
    destinatarioId: destinatario.id,
  });
  if (!e.ativa.current) return;
  if (atualizado.id !== salvo.id) throw new ErroApi(0, ENCAMINHAMENTO_NAO_CONFIRMADO);
  memoriaFiltros.guardarCoordenador(destinatario.id);
  e.setDocumento(atualizado);
  e.setAcoes(undefined);
  e.setConferidoEm(null);
  e.focarAposAcao();
  window.dispatchEvent(new Event('sisdoc:alteracao'));
  e.setMensagem(
    `DTC encaminhada a ${destinatario.nome} para conferência. Você pode retirar o encaminhamento enquanto o coordenador não agir.`,
  );
}

async function conferirSalvo(e: EntradaGestos, salvo: DocumentoDtc, provaFonte: string): Promise<void> {
  const resposta = await api.conferirDtc(e.props.csrf, salvo.id, {
    revisao: salvo.revisao,
    provaFonte,
    confirmar: true,
  });
  if (resposta.documentoId !== salvo.id) throw new ErroApi(0, CONFERENCIA_NAO_CONFIRMADA);
  window.dispatchEvent(new Event('sisdoc:alteracao'));
  e.props.onPendente(false);
  // Como a DOF: a conferida sai do assistente e segue em Conferidas, onde abre na revisão (emitir ou devolver).
  e.props.onFechar(`${e.rotulo} conferida. Ela segue para emissão em Conferidas.`);
}

type ChaveEmissao = { revisao: number; valor: string };

/** A chave de idempotência só muda com a revisão: repetir a emissão da mesma revisão não gera número duplicado. */
async function emitirSalvo(
  e: EntradaGestos,
  chave: { current: ChaveEmissao | null },
  salvo: DocumentoDtc,
  provaFonte: string,
): Promise<void> {
  if (chave.current?.revisao !== salvo.revisao) chave.current = { revisao: salvo.revisao, valor: crypto.randomUUID() };
  const situacao = await api.emitirDtc(e.props.csrf, salvo.id, chave.current.valor, {
    revisao: salvo.revisao,
    provaFonte,
    revisaoConfirmada: true,
  });
  if (situacao.documentoId !== salvo.id) throw new ErroApi(0, EMISSAO_NAO_CONFIRMADA);
  if (!e.ativa.current) return;
  e.props.onPendente(false);
  window.dispatchEvent(new Event('sisdoc:alteracao'));
  e.setEmissao(situacao);
}

function tratarFalhaDoGesto(e: EntradaGestos, erro: unknown, acao: GestoDtc, salvouAgora: boolean): void {
  // Outra aba ou outra pessoa gravou antes e esta tela não gravou nada agora: o aviso de edição concorrente.
  if (!salvouAgora && conflitoDeRevisao(erro)) {
    e.setConflito(erro.message);
    return;
  }
  if (acao === 'emitir' && recusaPorModeloSemAprovacao(erro)) {
    e.setModeloSemAprovacao(true);
    if (salvouAgora) e.props.onErro(comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.emitir));
    return;
  }
  const falha = acao === 'emitir' ? erroSemResposta(erro, EMISSAO_SEM_RESPOSTA) : erro;
  e.props.onErro(salvouAgora ? comPrefixo(falha, PREFIXOS_RASCUNHO_SALVO[acao]) : falha);
}

/**
 * Os gestos da etapa Revisar (gravam, se houver alteração, e concluem pela ação escolhida) e a retirada do
 * encaminhamento. A chave da emissão vive no assistente: reenviar a mesma revisão reaproveita a mesma chave.
 */
export function useGestosDtc(e: EntradaGestos, confirmar: Confirmar): GestosDtc {
  const chave = useRef<ChaveEmissao | null>(null);
  const retirar = retiradaDaDtc(e, confirmar);

  function motivoAcao(acao: GestoDtc): string | null {
    return motivoDoGesto(acao, {
      ocupado: e.ocupado !== null,
      salvarAntes: e.salvarAntes,
      pendenciasLocais: e.pendenciasLocais,
      pendencias: e.pendencias,
      documento: e.documento,
      motivo: e.motivo,
      modeloSemAprovacao: e.modeloSemAprovacao,
      temDestinatario: Boolean(e.destinatario),
      temPrevia: Boolean(e.html),
      conferiu: e.conferiu,
    });
  }

  async function concluirSalvo(acao: GestoDtc, salvo: DocumentoDtc): Promise<void> {
    if (acao === 'encaminhar' && e.destinatario) return encaminharSalvo(e, salvo, e.destinatario);
    const provaFonte = await provaDaRevisao(e, salvo);
    if (acao === 'conferir') return conferirSalvo(e, salvo, provaFonte);
    return emitirSalvo(e, chave, salvo, provaFonte);
  }

  async function concluir(acao: GestoDtc): Promise<void> {
    if (motivoAcao(acao)) return;
    if (acao === 'emitir' && !(await confirmarEmissaoDtc(e, confirmar))) return;
    const salvouAgora = e.salvarAntes;
    const salvo = await e.gravar(acao);
    if (!salvo) return;
    try {
      e.props.onLimpar();
      e.setConflito(null);
      e.setOcupado(acao);
      await concluirSalvo(acao, salvo);
    } catch (erro) {
      if (!e.ativa.current) return;
      tratarFalhaDoGesto(e, erro, acao, salvouAgora);
    } finally {
      if (e.ativa.current) e.setOcupado(null);
    }
  }

  return { concluir, retirar, motivoAcao };
}
