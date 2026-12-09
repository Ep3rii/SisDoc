import {
  encaminharDocumentoSchema,
  recolherDocumentoSchema,
  type EncaminharDocumento,
  type PaginaCoordenadoresDof,
  type RecolherDocumento,
} from '@sisdoc/contratos';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ErroApi } from '../infraestrutura/api';
import { MotivoBloqueio } from './motivo-bloqueio';

/** Textos de cada documento (DOF ou DTC); a regra do encaminhamento é a mesma para os dois. */
export type TextosEncaminhamento = {
  /** Prefixo dos ids da seção ("dof" mantém os ids anteriores). */
  prefixo: string;
  titulo: string;
  introducao: string;
  /** Aviso mostrado quando há alterações pendentes; `null` quando o bloqueio é só uma operação em andamento. */
  avisoBloqueio: string | null;
  encaminhadoA: (destinatario: ReactNode) => ReactNode;
  destinatarioIndisponivel: string;
  rotuloMotivo: string;
  recolher: string;
  recolhendo: string;
  escolher: string;
  enviar: string;
  enviando: string;
  erroMotivo: string;
  erroConexao: string;
  sucessoEnvio: (revisao: number) => string;
  sucessoRecolhimento: (revisao: number) => string;
};

type DocumentoEncaminhavel = {
  id: string;
  revisao: number;
  encaminhamento: { destinatarioNome: string; destinatarioDisponivel: boolean } | null;
};

type Props<T extends DocumentoEncaminhavel> = {
  documento: T;
  textos: TextosEncaminhamento;
  bloqueado: boolean;
  encaminhar: (dados: EncaminharDocumento) => Promise<T>;
  recolher: (dados: RecolherDocumento) => Promise<T>;
  onAtualizar: (documento: T) => void;
  onPendente: (valor: boolean) => void;
  onOcupado: (valor: boolean) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

/**
 * Encaminhamento ao coordenador e retirada pelo autor, iguais na DOF e na DTC (fatia 3; a DTC reaproveita
 * `documentos.encaminhamento_dof`). A escolha lista só coordenadores ativos, sem o próprio usuário.
 */
export function EncaminhamentoDocumento<T extends DocumentoEncaminhavel>({
  documento,
  textos,
  bloqueado,
  encaminhar,
  recolher,
  onAtualizar,
  onPendente,
  onOcupado,
  onErro,
  onLimpar,
}: Props<T>) {
  const [pagina, setPagina] = useState<PaginaCoordenadoresDof | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [destinatarioId, setDestinatarioId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const ativa = useRef(true);
  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);
  const idAviso =
    textos.prefixo === 'dof' ? 'aviso-bloqueio-encaminhamento' : `aviso-bloqueio-encaminhamento-${textos.prefixo}`;
  const idMotivoEnvio = `motivo-encaminhar-${textos.prefixo}`;
  const descricaoBloqueio = bloqueado && !ocupado && textos.avisoBloqueio ? idAviso : undefined;

  async function carregar(proximo?: string) {
    try {
      onLimpar();
      setOcupado(true);
      const resultado = await api.listarCoordenadoresDof(proximo);
      if (ativa.current) {
        setPagina(resultado);
        setCursor(proximo);
        setDestinatarioId('');
      }
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const recolhendo = Boolean(documento.encaminhamento);
    const envio = encaminharDocumentoSchema.safeParse({ revisao: documento.revisao, destinatarioId });
    const recolhimento = recolherDocumentoSchema.safeParse({ revisao: documento.revisao, motivo });
    if ((!recolhendo && !envio.success) || (recolhendo && !recolhimento.success)) {
      onErro(new ErroApi(400, recolhendo ? textos.erroMotivo : 'Selecione um coordenador ativo.'));
      return;
    }
    try {
      onLimpar();
      setOcupado(true);
      onOcupado(true);
      onPendente(true);
      setMensagem('');
      const atualizado =
        recolhendo && recolhimento.success
          ? await recolher(recolhimento.data)
          : envio.success
            ? await encaminhar(envio.data)
            : null;
      if (!atualizado) throw new ErroApi(400, 'Confira os dados do encaminhamento.');
      if (ativa.current) {
        setMotivo('');
        setPagina(null);
        setCursor(undefined);
        setDestinatarioId('');
        onAtualizar(atualizado);
        onPendente(false);
        setMensagem(
          recolhendo ? textos.sucessoRecolhimento(atualizado.revisao) : textos.sucessoEnvio(atualizado.revisao),
        );
      }
    } catch (erro) {
      if (ativa.current) {
        onPendente(motivo.length > 0);
        onErro(erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, textos.erroConexao) : erro);
      }
    } finally {
      if (ativa.current) {
        setOcupado(false);
        onOcupado(false);
      }
    }
  }

  return (
    <section className="separado" aria-labelledby={`encaminhamento-${textos.prefixo}-titulo`}>
      <h4 id={`encaminhamento-${textos.prefixo}-titulo`}>{textos.titulo}</h4>
      <p>{textos.introducao}</p>
      {bloqueado && textos.avisoBloqueio && (
        <p className="aviso erro" id={idAviso}>
          {textos.avisoBloqueio}
        </p>
      )}
      {documento.encaminhamento ? (
        <form onSubmit={salvar}>
          <p>{textos.encaminhadoA(<strong>{documento.encaminhamento.destinatarioNome}</strong>)}</p>
          {!documento.encaminhamento.destinatarioDisponivel && (
            <p className="aviso erro" role="alert">
              {textos.destinatarioIndisponivel}
            </p>
          )}
          <fieldset disabled={ocupado || bloqueado}>
            <label>
              {textos.rotuloMotivo}
              <textarea
                value={motivo}
                maxLength={2000}
                required
                onChange={(evento) => {
                  setMotivo(evento.target.value);
                  onPendente(evento.target.value.length > 0);
                }}
              />
            </label>
            <button type="submit" aria-describedby={descricaoBloqueio}>
              {ocupado ? textos.recolhendo : textos.recolher}
            </button>
          </fieldset>
        </form>
      ) : (
        <form onSubmit={salvar}>
          {!pagina ? (
            <button
              type="button"
              className="secundario"
              disabled={ocupado || bloqueado}
              aria-describedby={descricaoBloqueio}
              onClick={() => void carregar()}
            >
              {textos.escolher}
            </button>
          ) : (
            <fieldset disabled={ocupado || bloqueado}>
              {pagina.itens.length === 0 ? (
                <p>Nenhum coordenador ativo disponível nesta página.</p>
              ) : (
                <label>
                  Coordenador destinatário
                  <select value={destinatarioId} required onChange={(evento) => setDestinatarioId(evento.target.value)}>
                    <option value="">Selecione</option>
                    {pagina.itens.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nome} — {item.matricula}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="acoes">
                <button type="button" className="secundario" disabled={!cursor} onClick={() => void carregar()}>
                  Primeira página de coordenadores
                </button>
                <button
                  type="button"
                  className="secundario"
                  disabled={!pagina.proximoCursor}
                  onClick={() => void carregar(pagina.proximoCursor ?? undefined)}
                >
                  Próxima página de coordenadores
                </button>
                <button type="button" className="secundario" onClick={() => void carregar(cursor)}>
                  Atualizar coordenadores
                </button>
              </div>
              {/* Motivo ao lado do botão (FR-032); o bloqueio por alterações pendentes já tem aviso acima. */}
              <div className="acoes">
                <button
                  type="submit"
                  disabled={!destinatarioId}
                  aria-describedby={
                    descricaoBloqueio ??
                    (!ocupado && !destinatarioId && pagina.itens.length > 0 ? idMotivoEnvio : undefined)
                  }
                >
                  {ocupado ? textos.enviando : textos.enviar}
                </button>
                <MotivoBloqueio
                  id={idMotivoEnvio}
                  motivo={
                    !ocupado && !bloqueado && !destinatarioId && pagina.itens.length > 0
                      ? 'Selecione o coordenador destinatário.'
                      : null
                  }
                />
              </div>
            </fieldset>
          )}
        </form>
      )}
      {mensagem && (
        <p className="aviso sucesso" role="status">
          {mensagem}
        </p>
      )}
    </section>
  );
}
