import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useId, useState, type JSX } from 'react';
import { api } from '../infraestrutura/api';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { rotuloTipo } from './item-documento';
import { useAcompanhamentoPdf } from './acompanhamento-pdf';
import { textoConferencia } from './texto-conferencia';
import { PDF_FALHOU } from '../compartilhado/glossario';

const rotulosPdf: Record<SituacaoEmissao['pdf']['status'], string> = {
  pendente: 'Na fila de geração',
  processando: 'Sendo gerado',
  concluido: 'Disponível',
  falhou: PDF_FALHOU,
};

/** Traduz estado de geração e destaca falha persistente após o limite de tentativas. */
export function rotuloPdf(situacao: SituacaoEmissao): string {
  if (situacao.pdf.status === 'falhou' && situacao.pdf.erro && situacao.pdf.tentativas >= 5) return 'Falha persistente';
  return rotulosPdf[situacao.pdf.status];
}

/** Inicia download autenticado e libera a URL temporária após o navegador recebê-la. */
export async function baixarPdfEmissao(emissaoId: string): Promise<string> {
  const { nome, arquivo } = await api.baixarPdf(emissaoId);
  const endereco = URL.createObjectURL(arquivo);
  try {
    const ancora = document.createElement('a');
    ancora.href = endereco;
    ancora.download = nome;
    ancora.rel = 'noopener';
    document.body.append(ancora);
    ancora.click();
    ancora.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(endereco), 1000);
  }
  return nome;
}

type Props = {
  situacao: SituacaoEmissao;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

/** Por que "Baixar PDF" está bloqueado, ou `null` quando pode baixar (ou já está baixando). */
function motivoPdfIndisponivel(situacao: SituacaoEmissao, baixando: boolean, aguardando: boolean): string | null {
  if (baixando || situacao.pdf.disponivel) return null;
  if (situacao.status === 'cancelado') return 'Emissão cancelada: PDF indisponível.';
  if (aguardando) return 'O PDF ainda não está disponível.';
  return 'A geração do PDF falhou; veja o aviso acima.';
}

/** Acompanha PDF de emissão existente sem repetir a operação de emissão. */
export function PainelEmissao({ situacao: inicial, onErro, onLimpar }: Props): JSX.Element {
  const [situacao, setSituacao] = useState(inicial);
  const [baixando, setBaixando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const idMotivo = useId();

  useEffect(() => {
    setSituacao(inicial);
  }, [inicial]);

  const aguardando = useAcompanhamentoPdf(situacao, setSituacao, onErro);

  /** Baixa o PDF pronto e informa falhas sem perder o estado da emissão. */
  async function baixar(): Promise<void> {
    try {
      onLimpar();
      setBaixando(true);
      const nome = await baixarPdfEmissao(situacao.emissaoId);
      setMensagem(`Download iniciado: ${nome}.`);
    } catch (erro) {
      onErro(erro);
    } finally {
      setBaixando(false);
    }
  }

  return (
    <div className="painel-emissao" aria-live="polite">
      <p className="aviso sucesso" role="status">
        {rotuloTipo(situacao.tipo)} emitida: {situacao.numero}, em{' '}
        {new Date(situacao.emitidoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} por{' '}
        {situacao.emitidoPorNome}.
      </p>
      <p className="conferencia-emissao">{textoConferencia(situacao)}</p>
      <p>
        Situação do PDF: <strong>{rotuloPdf(situacao)}</strong>
        {situacao.pdf.tentativas > 0 && ` (tentativas: ${situacao.pdf.tentativas})`}.
      </p>
      {situacao.pdf.erro && <p className="aviso erro">{situacao.pdf.erro}</p>}
      {situacao.status === 'cancelado' && <p className="aviso erro">Esta emissão foi cancelada.</p>}
      {mensagem && <p role="status">{mensagem}</p>}
      <div className="acoes">
        <button
          type="button"
          disabled={!situacao.pdf.disponivel || baixando}
          aria-describedby={!baixando && !situacao.pdf.disponivel ? idMotivo : undefined}
          onClick={() => void baixar()}
        >
          {baixando ? 'Baixando PDF...' : 'Baixar PDF'}
        </button>
        <MotivoBloqueio id={idMotivo} motivo={motivoPdfIndisponivel(situacao, baixando, aguardando)} />
      </div>
    </div>
  );
}
