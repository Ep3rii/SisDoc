import { interpretarNumeroEmissao, type ResultadoExclusaoDocumento } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api } from '../infraestrutura/api';
import { falhaDaLista } from '../compartilhado/estado-conteudo';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';

type Props = {
  csrf: string;
  documentoId: string;
  revisao: number;
  descricao: string;
  onErro: (erro: unknown) => void;
  onPendente: (valor: boolean) => void;
  onConcluido: (resultado: ResultadoExclusaoDocumento) => void;
  inicialmenteAberto?: boolean;
  /**
   * Documento emitido (fatia 9): o operador digita o número oficial ("N° 12P/2026") e a tela monta a frase de
   * confirmação que a API exige; sem número, o operador digita a frase, como antes.
   */
  numeroConfirmacao?: string;
  /** Dentro de um diálogo: o formulário aparece direto, sem o "Excluir" recolhível. */
  emDialogo?: boolean;
};

/**
 * O número digitado vale pelas partes, como na busca: "Nº" (ordinal) ou "N°" (grau), com ou sem o prefixo, maiúsculas
 * ou minúsculas; número, sufixo P e ano têm de ser os do documento, e o ano é obrigatório.
 */
export function mesmoNumeroEmissao(digitado: string, oficial: string): boolean {
  const lido = interpretarNumeroEmissao(digitado);
  const esperado = interpretarNumeroEmissao(oficial);
  if (!lido || !esperado || lido.ano === null) return false;
  return lido.numero === esperado.numero && lido.somenteDof === esperado.somenteDof && lido.ano === esperado.ano;
}

export function ExclusaoDocumento({
  csrf,
  documentoId,
  revisao,
  descricao,
  onErro,
  onPendente,
  onConcluido,
  inicialmenteAberto = false,
  numeroConfirmacao,
  emDialogo = false,
}: Props) {
  const [motivo, setMotivo] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [ocupado, setOcupado] = useState(false);
  // No diálogo modal, a falha fica dentro dele: o aviso do topo da página fica atrás do fundo escuro.
  const [falha, setFalha] = useState('');
  const frase = `EXCLUIR DOCUMENTO ${documentoId}`;
  const confirmado = numeroConfirmacao
    ? mesmoNumeroEmissao(confirmacao, numeroConfirmacao)
    : confirmacao.trim() === frase;
  const idMotivo = useId();
  const motivoBloqueio = ocupado
    ? null
    : motivo.trim().length < 15
      ? 'Informe o motivo com ao menos 15 caracteres.'
      : !confirmado
        ? numeroConfirmacao
          ? 'Digite o número do documento, com o ano.'
          : 'Digite a frase de confirmação exatamente.'
        : null;
  const avisar = useRef(onPendente);
  useEffect(() => {
    avisar.current = onPendente;
  }, [onPendente]);
  // Ao sair da tela (lista recarregada, linha removida), a exclusão não deixa pendência órfã.
  useEffect(() => () => avisar.current(false), []);

  async function excluir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!confirmado || motivo.trim().length < 15) return;
    try {
      setOcupado(true);
      setFalha('');
      const resultado = await api.excluirDocumento(csrf, documentoId, { revisao, motivo, confirmacao: frase });
      onPendente(false);
      onConcluido(resultado);
      setMotivo('');
      setConfirmacao('');
    } catch (erro) {
      if (emDialogo) setFalha(falhaDaLista(erro, onErro));
      else onErro(erro);
    } finally {
      setOcupado(false);
    }
  }

  const formulario = (
    <form onSubmit={(evento) => void excluir(evento)}>
      <p>
        Exclusão física de {descricao}, revisão {revisao}. Esta ação é irreversível e não reutiliza números oficiais.
      </p>
      <p>Baixados, backups e outras cópias fora do SisDoc não são apagados.</p>
      <label>
        Motivo da exclusão
        <textarea
          value={motivo}
          maxLength={2000}
          required
          disabled={ocupado}
          onChange={(evento) => {
            setMotivo(evento.target.value);
            onPendente(evento.target.value.trim().length > 0 || confirmacao.length > 0);
          }}
        />
      </label>
      <label>
        {numeroConfirmacao ? (
          <>
            Digite o número <span className="nowrap">{numeroConfirmacao}</span> para confirmar
          </>
        ) : (
          <>
            Digite exatamente <code>{frase}</code>
          </>
        )}
        <input
          value={confirmacao}
          maxLength={100}
          required
          disabled={ocupado}
          autoComplete="off"
          onChange={(evento) => {
            setConfirmacao(evento.target.value);
            onPendente(evento.target.value.length > 0 || motivo.trim().length > 0);
          }}
        />
      </label>
      <div className="acoes">
        <button
          type="submit"
          className="perigo"
          disabled={ocupado || motivo.trim().length < 15 || !confirmado}
          aria-describedby={motivoBloqueio ? idMotivo : undefined}
        >
          {ocupado ? 'Solicitando...' : 'Confirmar exclusão física'}
        </button>
        <MotivoBloqueio id={idMotivo} motivo={motivoBloqueio} />
      </div>
      {falha && (
        <p className="aviso erro" role="alert">
          {falha}
        </p>
      )}
    </form>
  );
  if (emDialogo) return <div className="exclusao-documento">{formulario}</div>;
  return (
    <details className="exclusao-documento zona-perigo" open={inicialmenteAberto || undefined}>
      <summary>Excluir</summary>
      {formulario}
    </details>
  );
}
