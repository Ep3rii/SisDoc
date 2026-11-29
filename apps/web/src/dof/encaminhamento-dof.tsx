import type { RascunhoDof } from '@sisdoc/contratos';
import { EncaminhamentoDocumento, type TextosEncaminhamento } from '../compartilhado/encaminhamento-documento';
import { api } from '../infraestrutura/api';

type Props = {
  rascunho: RascunhoDof;
  csrf: string;
  bloqueado: boolean;
  onAtualizar: (rascunho: RascunhoDof) => void;
  onPendente: (valor: boolean) => void;
  onOcupado: (valor: boolean) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

const TEXTOS_DOF: TextosEncaminhamento = {
  prefixo: 'dof',
  titulo: 'Encaminhamento para análise',
  introducao: 'O coordenador escolhido poderá consultar a prévia, conferir ou devolver o rascunho para ajustes. O administrador acompanha os encaminhamentos, mas não é destinatário. A emissão depende da conferência e da aprovação formal do modelo.',
  avisoBloqueio: 'Salve ou descarte as alterações de cálculo, processo e blocos antes de encaminhar.',
  encaminhadoA: (destinatario) => <>Encaminhado a {destinatario}. As edições estão bloqueadas até o recolhimento ou a devolução.</>,
  destinatarioIndisponivel: 'O destinatário deixou de ser coordenador ativo. Recolha e escolha outro; o administrador mantém acesso de revisão.',
  rotuloMotivo: 'Motivo do recolhimento',
  recolher: 'Recolher encaminhamento',
  recolhendo: 'Recolhendo...',
  escolher: 'Escolher coordenador',
  enviar: 'Encaminhar rascunho',
  enviando: 'Encaminhando...',
  erroMotivo: 'Informe o motivo do recolhimento.',
  erroConexao: 'Não foi possível confirmar a operação. Reabra o rascunho e confira antes de tentar novamente.',
  sucessoEnvio: (revisao) => `Rascunho encaminhado na revisão ${revisao}. Ele não foi conferido nem emitido.`,
  sucessoRecolhimento: (revisao) => `Encaminhamento recolhido na revisão ${revisao}. O rascunho pode voltar a ser editado.`,
};

/** Encaminhamento da DOF: o componente único de encaminhamento com os textos da DOF. */
export function EncaminhamentoDof({ rascunho, csrf, bloqueado, onAtualizar, onPendente, onOcupado, onErro, onLimpar }: Props) {
  return <EncaminhamentoDocumento documento={rascunho} textos={TEXTOS_DOF} bloqueado={bloqueado}
    encaminhar={(dados) => api.encaminharRascunhoDof(csrf, rascunho.id, dados)}
    recolher={(dados) => api.recolherRascunhoDof(csrf, rascunho.id, dados)}
    onAtualizar={onAtualizar} onPendente={onPendente} onOcupado={onOcupado} onErro={onErro} onLimpar={onLimpar} />;
}
