import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import { api } from '../../infraestrutura/api';
import { erroSemResposta } from '../../compartilhado/erro-gesto-composto';
import { OPERACAO_NAO_CONFIRMADA } from './erros-gravacao-dtc';
import type { EntradaGestos } from './use-gestos-dtc';

/** Retirada do encaminhamento pelo autor, com o motivo no diálogo único, enquanto o coordenador não agir. */
export function retiradaDaDtc(entrada: EntradaGestos, confirmar: Confirmar): () => Promise<void> {
  const { documento, ativa, props } = entrada;
  return async function retirar(): Promise<void> {
    if (!documento?.encaminhamento) return;
    const motivoRetirada = await confirmar({
      titulo: 'Retirar encaminhamento',
      rotuloAcao: 'Retirar encaminhamento',
      descricao: 'A DTC volta para você e pode ser editada de novo. O coordenador deixa de vê-la na fila dele.',
      resumo: [
        ['Documento', entrada.rotulo],
        ['Servidor', documento.nome],
        ['Encaminhada a', documento.encaminhamento.destinatarioNome],
      ],
      motivo: { rotulo: 'Motivo da retirada' },
    });
    if (!motivoRetirada) return;
    try {
      props.onLimpar();
      entrada.setOcupado('recolher');
      const atualizado = await api.recolherDtc(props.csrf, documento.id, {
        revisao: documento.revisao,
        motivo: motivoRetirada,
      });
      if (!ativa.current) return;
      entrada.setDocumento(atualizado);
      entrada.setAcoes(undefined);
      entrada.focarAposAcao();
      window.dispatchEvent(new Event('sisdoc:alteracao'));
      entrada.setMensagem(`Encaminhamento retirado na revisão ${atualizado.revisao}. A DTC pode voltar a ser editada.`);
    } catch (erro) {
      if (ativa.current) props.onErro(erroSemResposta(erro, OPERACAO_NAO_CONFIRMADA));
    } finally {
      if (ativa.current) entrada.setOcupado(null);
    }
  };
}
