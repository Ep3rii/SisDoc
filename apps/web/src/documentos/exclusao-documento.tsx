import { interpretarNumeroEmissao, type ResultadoExclusaoDocumento } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react';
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
function mesmoNumeroEmissao(digitado: string, oficial: string): boolean {
  const lido = interpretarNumeroEmissao(digitado);
  const esperado = interpretarNumeroEmissao(oficial);
  if (!lido || !esperado || lido.ano === null) return false;
  return lido.numero === esperado.numero && lido.somenteDof === esperado.somenteDof && lido.ano === esperado.ano;
}

type FormularioExclusao = {
  motivo: string;
  setMotivo: (valor: string) => void;
  confirmacao: string;
  setConfirmacao: (valor: string) => void;
  ocupado: boolean;
  falha: string;
  frase: string;
  confirmado: boolean;
  idMotivo: string;
  motivoBloqueio: string | null;
  excluir: (evento: FormEvent<HTMLFormElement>) => Promise<void>;
};

/** Por que a exclusão não pode ser confirmada ainda, na ordem em que o operador resolve. */
function motivoBloqueioExclusao(
  ocupado: boolean,
  motivo: string,
  confirmado: boolean,
  numeroConfirmacao: string | undefined,
): string | null {
  if (ocupado) return null;
  if (motivo.trim().length < 15) return 'Informe o motivo com ao menos 15 caracteres.';
  if (confirmado) return null;
  return numeroConfirmacao ? 'Digite o número do documento, com o ano.' : 'Digite a frase de confirmação exatamente.';
}

function useFormularioExclusao({
  csrf,
  documentoId,
  revisao,
  onErro,
  onPendente,
  onConcluido,
  numeroConfirmacao,
  emDialogo = false,
}: Props): FormularioExclusao {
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
  const motivoBloqueio = motivoBloqueioExclusao(ocupado, motivo, confirmado, numeroConfirmacao);
  const avisar = useRef(onPendente);
  useEffect(() => {
    avisar.current = onPendente;
  }, [onPendente]);
  // Ao sair da tela (lista recarregada, linha removida), a exclusão não deixa pendência órfã.
  useEffect(() => () => avisar.current(false), []);

  async function excluir(evento: FormEvent<HTMLFormElement>): Promise<void> {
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

  return {
    motivo,
    setMotivo,
    confirmacao,
    setConfirmacao,
    ocupado,
    falha,
    frase,
    confirmado,
    idMotivo,
    motivoBloqueio,
    excluir,
  };
}

function CampoConfirmacaoExclusao({
  formulario,
  numeroConfirmacao,
  onPendente,
}: {
  formulario: FormularioExclusao;
  numeroConfirmacao: string | undefined;
  onPendente: (valor: boolean) => void;
}): JSX.Element {
  const { confirmacao, setConfirmacao, motivo, ocupado, frase } = formulario;
  return (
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
  );
}

function FormularioExclusaoDocumento({
  formulario,
  descricao,
  revisao,
  numeroConfirmacao,
  onPendente,
}: {
  formulario: FormularioExclusao;
  descricao: string;
  revisao: number;
  numeroConfirmacao: string | undefined;
  onPendente: (valor: boolean) => void;
}): JSX.Element {
  const { motivo, setMotivo, confirmacao, ocupado, falha, confirmado, idMotivo, motivoBloqueio } = formulario;
  return (
    <form onSubmit={(evento) => void formulario.excluir(evento)}>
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
      <CampoConfirmacaoExclusao formulario={formulario} numeroConfirmacao={numeroConfirmacao} onPendente={onPendente} />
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
}

export function ExclusaoDocumento(props: Props): JSX.Element {
  const formulario = useFormularioExclusao(props);
  const conteudo = (
    <FormularioExclusaoDocumento
      formulario={formulario}
      descricao={props.descricao}
      revisao={props.revisao}
      numeroConfirmacao={props.numeroConfirmacao}
      onPendente={props.onPendente}
    />
  );
  if (props.emDialogo) return <div className="exclusao-documento">{conteudo}</div>;
  return (
    <details className="exclusao-documento zona-perigo" open={props.inicialmenteAberto || undefined}>
      <summary>Excluir</summary>
      {conteudo}
    </details>
  );
}
