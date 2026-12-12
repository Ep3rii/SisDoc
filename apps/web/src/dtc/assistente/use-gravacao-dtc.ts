import type { ConteudoDtc, DocumentoDtc, TipoDtc } from '@sisdoc/contratos';
import { useRef } from 'react';
import { useAtalhoSalvar } from '../../compartilhado/atalho-salvar';
import { erroSemResposta } from '../../compartilhado/erro-gesto-composto';
import { api, ErroApi } from '../../infraestrutura/api';
import type { Servidor } from '../contexto';
import { conflitoDeRevisao, GRAVACAO_NAO_CONFIRMADA } from './erros-gravacao-dtc';
import type { PermissoesDtc } from './permissoes-dtc';
import type { AcaoDtc, PropsAssistenteDtc } from './tipos-assistente-dtc';
import type { CalculoDtc } from './use-calculo-dtc';
import type { EstadoDtc } from './use-estado-dtc';

export type GravacaoDtc = {
  gravar: (acao?: AcaoDtc) => Promise<DocumentoDtc | null>;
};

type EntradaGravacao = EstadoDtc & PermissoesDtc & CalculoDtc & { props: PropsAssistenteDtc };

/** `PATCH /dtc/:id` com o conteúdo inteiro e o motivo ou, no primeiro salvamento, `POST /dtc` com a confirmação dos dados. */
function enviarConteudoDtc(
  csrf: string,
  documento: DocumentoDtc | null,
  enviado: ConteudoDtc,
  motivo: string,
  tipo: TipoDtc,
  servidor: Servidor,
): Promise<DocumentoDtc> {
  if (documento) return api.atualizarDtc(csrf, documento.id, { ...enviado, revisao: documento.revisao, motivo });
  return api.criarDtc(csrf, {
    ...enviado,
    tipo,
    pessoaId: servidor.pessoaId,
    vinculoId: servidor.vinculoId,
    confirmacaoDados: true,
  });
}

/**
 * A gravação única: `POST /dtc` no primeiro salvamento (sem motivo; com a conferência da prévia marcada) ou
 * `PATCH /dtc/:id` com o conteúdo inteiro e um motivo. 409 (outra aba, outra pessoa): aviso, nada sobrescrito.
 * Ctrl+S (ou Cmd+S) grava de qualquer etapa enquanto a sessão edita.
 */
export function useGravacaoDtc(entrada: EntradaGravacao): GravacaoDtc {
  const { documento, alterado, bloqueioSalvar, ativa, props } = entrada;
  const { tipo, servidor, onErro, onLimpar } = props;
  const salvando = useRef(false);

  function aplicarGravacao(salvo: DocumentoDtc, enviado: ConteudoDtc): void {
    entrada.setDocumento(salvo);
    entrada.setBase(JSON.stringify(enviado));
    entrada.setMotivo('');
    entrada.setAindaDevolvida(false);
    if (!documento) props.onSalvo?.(salvo, entrada.etapa);
    entrada.setMensagem(`Rascunho salvo na revisão ${salvo.revisao}. Ele não foi conferido nem emitido.`);
    window.dispatchEvent(new Event('sisdoc:alteracao'));
  }

  function falhaDaGravacao(erro: unknown): void {
    if (conflitoDeRevisao(erro)) entrada.setConflito(erro.message);
    else onErro(erroSemResposta(erro, GRAVACAO_NAO_CONFIRMADA));
  }

  async function gravar(acao: AcaoDtc = 'salvar'): Promise<DocumentoDtc | null> {
    if (documento && !alterado) return documento;
    if (salvando.current) return null;
    if (bloqueioSalvar) {
      onErro(new ErroApi(400, bloqueioSalvar));
      return null;
    }
    const enviado = entrada.conteudo;
    salvando.current = true;
    try {
      onLimpar();
      entrada.setMensagem('');
      entrada.setConflito(null);
      entrada.setOcupado(acao);
      const salvo = await enviarConteudoDtc(props.csrf, documento, enviado, entrada.motivo, tipo, servidor);
      if (!ativa.current) return null;
      if (salvo.tipo !== tipo || salvo.vinculoId !== servidor.vinculoId)
        throw new ErroApi(0, 'A resposta não confirmou esta DTC. Reabra-a antes de continuar.');
      aplicarGravacao(salvo, enviado);
      return salvo;
    } catch (erro) {
      if (!ativa.current) return null;
      falhaDaGravacao(erro);
      return null;
    } finally {
      salvando.current = false;
      if (ativa.current) entrada.setOcupado(null);
    }
  }

  useAtalhoSalvar(entrada.podeEditar, gravar);
  return { gravar };
}
