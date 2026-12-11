import type { RascunhoDof, SituacaoEmissao } from '@sisdoc/contratos';
import { useId, useState, type JSX, type Ref } from 'react';
import { useConfirmacao, type Confirmar } from '../compartilhado/dialogo-confirmacao';
import { DESCRICAO_EMITIR_AGORA, NOME_DOF } from '../compartilhado/glossario';
import { resumoEmitirAgoraDof, situacaoConcluirDof, type EscolhaConclusao } from './concluir/regras-concluir-dof';
import { ComoConcluirDof, EncaminhadaDof, PendenciasConcluirDof } from './concluir/secoes-concluir-dof';
import { useVerificacaoConcluirDof } from './concluir/verificacao-concluir-dof';
import { ConfirmacaoInicioDof } from './confirmacao-inicio-dof';
import type { Coordenador } from '../compartilhado/escolha-coordenador';
import type { EditorDof } from './use-editor-dof';

type Props = {
  e: EditorDof;
  titulo: Ref<HTMLHeadingElement>;
  ativa: boolean;
  podeConferir: boolean;
  podeEmitir: boolean;
  numeroVinculo: number | null;
  onEmitido: (situacao: SituacaoEmissao) => void;
  onFechar: (mensagem?: string) => void;
};

type ContextoGestos = Pick<Props, 'e' | 'numeroVinculo' | 'onEmitido' | 'onFechar'> & {
  confirmar: Confirmar;
  rascunho: RascunhoDof | null;
  escolha: EscolhaConclusao;
  destinatario: Coordenador | null;
  motivoAcao: string | null;
  salvarAntes: boolean;
};

type GestosConcluirDof = { concluir: () => Promise<void>; retirar: () => Promise<void> };

/**
 * Os dois gestos da etapa. "Emitir agora" passa pelo diálogo único com o resumo do documento, nunca por um confirm do
 * navegador; nada é gravado se o operador cancelar (FR-031).
 */
function gestosConcluirDof(contexto: ContextoGestos): GestosConcluirDof {
  const { e, rascunho, escolha, destinatario } = contexto;
  async function concluir(): Promise<void> {
    if (contexto.motivoAcao) return;
    if (escolha === 'enviar' && destinatario) {
      await e.encaminhar(destinatario.id, destinatario.nome);
      return;
    }
    if (escolha === 'conferir') {
      if (await e.conferir()) {
        contexto.onFechar(
          'DOF conferida. Ela aparece em Conferidas para emissão, conforme as aprovações do modelo e da regra.',
        );
      }
      return;
    }
    const confirmado = await contexto.confirmar({
      titulo: 'Emitir agora',
      rotuloAcao: 'Emitir agora',
      descricao: DESCRICAO_EMITIR_AGORA,
      resumo: resumoEmitirAgoraDof(e, contexto.numeroVinculo, contexto.salvarAntes, rascunho),
    });
    if (!confirmado) return;
    const situacao = await e.emitir();
    if (situacao) contexto.onEmitido(situacao);
  }

  async function retirar(): Promise<void> {
    if (!rascunho?.encaminhamento) return;
    const motivo = await contexto.confirmar({
      titulo: 'Retirar encaminhamento',
      rotuloAcao: 'Retirar encaminhamento',
      descricao: 'O rascunho volta para você e pode ser editado de novo. O coordenador deixa de vê-lo na fila dele.',
      resumo: [
        ['Documento', `DOF — ${NOME_DOF}`],
        ['Servidor', rascunho.nome],
        ['Encaminhada a', rascunho.encaminhamento.destinatarioNome],
      ],
      motivo: { rotulo: 'Motivo da retirada' },
    });
    if (motivo) await e.recolher(motivo);
  }
  return { concluir, retirar };
}

/** Confirmação do início ajustado à admissão, para quem edita e para quem só consulta o rascunho. */
function AjusteInicioDof({ e, ocupado }: { e: EditorDof; ocupado: boolean }): JSX.Element | null {
  const rascunho = e.rascunho;
  if (!rascunho || !(e.podeSalvar || e.somenteLeitura)) return null;
  return (
    <ConfirmacaoInicioDof
      rascunho={rascunho}
      csrf={e.csrf}
      bloqueado={e.naoSalvo || ocupado}
      somenteLeitura={e.edicaoIndisponivel}
      onAtualizar={e.setRascunho}
      onOcupado={(valor) => e.setOcupado(valor ? 'confirmar-inicio' : null)}
      onErro={e.onErro}
      onLimpar={e.onLimpar}
    />
  );
}

/**
 * Etapa "Concluir" (fatia 10; FR-013; US2 cena 4): pendências com "Corrigir" para a etapa certa e a escolha entre
 * "Enviar para conferência" (coordenador sugerido e busca de outro), "Emitir agora" (matriz e flags, confirmado no
 * diálogo único com o resumo, nunca `window.confirm`; FR-031) e conferir sem emitir. Cada gesto grava antes, se houver
 * alteração, com o motivo único (contracts/rascunho-dof-gravacao.md §4).
 */
export function EtapaConcluir({ e, titulo, ativa, podeConferir, podeEmitir, ...gesto }: Props): JSX.Element {
  const confirmar = useConfirmacao();
  const idBase = useId();
  const rascunho = e.rascunho;
  const editavel = e.podeSalvar && !e.somenteLeitura;
  const [escolha, setEscolha] = useState<EscolhaConclusao>('enviar');
  const [destinatario, setDestinatario] = useState<Coordenador | null>(null);
  const { relatorio, verificando, visitada } = useVerificacaoConcluirDof(e, ativa, podeConferir, podeEmitir);
  const temDestinatario = destinatario !== null;
  const situacao = situacaoConcluirDof({ e, relatorio, escolha, temDestinatario, podeEmitir, podeConferir });
  const { ocupado, motivoAcao, salvarAntes } = situacao;
  const contexto = { e, confirmar, rascunho, escolha: situacao.escolha, destinatario, motivoAcao, salvarAntes };
  const gestos = gestosConcluirDof({ ...contexto, ...gesto });
  return (
    <>
      <h3 id={`${e.id}-titulo-concluir`} ref={titulo} tabIndex={-1}>
        3. Concluir
      </h3>
      <PendenciasConcluirDof
        e={e}
        idBase={idBase}
        pendencias={situacao.pendencias}
        relatorio={relatorio}
        verificando={verificando}
        editavel={editavel}
      />
      <AjusteInicioDof e={e} ocupado={ocupado} />
      {editavel && rascunho?.encaminhamento ? (
        <EncaminhadaDof
          idBase={idBase}
          encaminhamento={rascunho.encaminhamento}
          ocupado={ocupado}
          retirando={e.ocupado === 'recolher'}
          onRetirar={() => void gestos.retirar()}
        />
      ) : editavel ? (
        <ComoConcluirDof
          e={e}
          idBase={idBase}
          situacao={situacao}
          onEscolha={setEscolha}
          visitada={visitada}
          destinatario={destinatario}
          onDestinatario={setDestinatario}
          onConcluir={() => {
            void gestos.concluir().catch(e.onErro);
          }}
        />
      ) : null}
      {/* Fatia 11: o destinatário confere, emite ou devolve na tela de revisão; aqui, quem só lê vê o aviso. */}
      {rascunho && e.somenteLeitura && (
        <p className="aviso">Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.</p>
      )}
    </>
  );
}
