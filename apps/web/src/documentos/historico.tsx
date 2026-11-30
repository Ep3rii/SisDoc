import { ROTULOS_DTC, type GrupoHistorico, type HistoricoEmissoes, type ItemHistorico } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { FiltrosLista, useFiltroLista } from '../compartilhado/filtros-lista';
import { api, ErroApi } from '../infraestrutura/api';
import { baixarPdfEmissao, rotuloPdf } from './emissao';
import { usePendencias } from '../compartilhado/pendencias';
import { ExclusaoDocumento } from './exclusao-documento';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';

type Props = {
  csrf: string;
  escopos: ReadonlyArray<'proprio' | 'todos'>;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
  onAbrirRascunhos?: () => void;
  /** Abre direto o rascunho criado por "Copiar como rascunho" (`documentoId` da resposta). */
  onAbrirCopia?: (tipo: ItemHistorico['tipo'], documentoId: string, numero: string) => void;
};

const nomesEscopo = { proprio: 'Minhas emissões (5 últimas)', todos: 'Todas as emissões (50 últimas)' } as const;

export function Historico({ csrf, escopos, onErro, onLimpar, onPendente, confirmarSaida, onAbrirRascunhos, onAbrirCopia }: Props) {
  const [grupo, setGrupo] = useState<GrupoHistorico>('DOF');
  const [escopo, setEscopo] = useState<'proprio' | 'todos'>(escopos[0] ?? 'proprio');
  const [dados, setDados] = useState<HistoricoEmissoes | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [cancelando, setCancelando] = useState<ItemHistorico | null>(null);
  const [motivo, setMotivo] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const ativa = useRef(true);
  const pendencias = usePendencias(onPendente);
  const confirmar = useConfirmacao();
  const filtro = useFiltroLista(dados?.itens ?? [], (item) =>
    `${item.tipo} ${item.numero} ${item.nome ?? ''} ${item.matricula ?? ''} ${item.emitidoPorNome} ${item.status === 'cancelado' ? 'Cancelada' : 'Emitida'} ${dataTabela(item.emitidoEm)}`);

  useEffect(() => {
    ativa.current = true;
    return () => { ativa.current = false; };
  }, []);

  useEffect(() => {
    let corrente = true;
    setDados(null);
    setFalha(null);
    api.historico(grupo, escopo).then((resultado) => {
      if (corrente) setDados(resultado);
    }).catch((erro: unknown) => {
      if (corrente) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { corrente = false; };
  }, [grupo, escopo, versao, onErro]);

  async function baixar(item: ItemHistorico) {
    try {
      onLimpar();
      setOcupado(true);
      const nome = await baixarPdfEmissao(item.emissaoId);
      if (ativa.current) setMensagem(`Download iniciado: ${nome}.`);
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  async function copiar(item: ItemHistorico) {
    // A cópia abre outra tela: a saída é confirmada antes de criar o rascunho; recusada, nada é criado.
    if (onAbrirCopia && !confirmarSaida()) return;
    // Confirmação no diálogo único, com o resumo da emissão de origem (FR-031).
    if (!await confirmar({
      titulo: 'Copiar como rascunho', rotuloAcao: 'Criar rascunho',
      descricao: 'Cria um rascunho novo com os dados desta emissão. A emissão original não é alterada.',
      resumo: [['Documento', item.tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[item.tipo]], ['Número', <span className="nowrap">{item.numero}</span>],
        ['Servidor', item.nome ?? '—'], ['Matrícula', <span className="nowrap">{item.matricula ?? '—'}</span>]],
    })) return;
    try {
      onLimpar();
      setOcupado(true);
      const resultado = await api.copiarEmitido(csrf, item.documentoId, item.tipo);
      if (resultado.origemEmissaoId !== item.emissaoId) {
        throw new ErroApi(0, 'Não foi possível confirmar a cópia. Consulte os rascunhos antes de tentar novamente.');
      }
      if (ativa.current && onAbrirCopia) {
        onAbrirCopia(item.tipo, resultado.documentoId, item.numero);
        return;
      }
      if (ativa.current) {
        setMensagem(item.tipo === 'DOF'
          ? `Rascunho criado a partir da emissão ${item.numero}. Ele está em Meus rascunhos.`
          : `Rascunho criado a partir da emissão ${item.numero}. Ele está na tela da ${ROTULOS_DTC[item.tipo]}.`);
      }
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  async function cancelar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!cancelando || !confirmado) return;
    try {
      onLimpar();
      setOcupado(true);
      const resultado = await api.cancelarEmitido(csrf, cancelando.documentoId, { motivo, confirmar: true });
      if (resultado.emissaoId !== cancelando.emissaoId || resultado.status !== 'cancelado') {
        throw new ErroApi(0, 'Não foi possível confirmar o cancelamento. Consulte Documentos emitidos antes de tentar novamente.');
      }
      if (ativa.current) {
        setMensagem(`Emissão ${cancelando.numero} cancelada. O número não é reutilizado.`);
        setCancelando(null);
        setMotivo('');
        setConfirmado(false);
        pendencias.parte('cancelamento')(false);
        setVersao((atual) => atual + 1);
      }
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  if (cancelando) {
    return (
      <section className="painel" aria-labelledby="cancelar-titulo">
        <h2 id="cancelar-titulo">Cancelar emissão {cancelando.numero}</h2>
        <p>O cancelamento é definitivo: o documento continua registrado, o número não é reutilizado e o motivo fica guardado cifrado.</p>
        <form onSubmit={(evento) => void cancelar(evento)}>
          <label>Motivo do cancelamento
            <textarea value={motivo} maxLength={2000} required disabled={ocupado} onChange={(evento) => {
              setMotivo(evento.target.value);
              pendencias.parte('cancelamento')(evento.target.value.trim().length > 0);
            }} />
          </label>
          <label className="marcador"><input type="checkbox" checked={confirmado} disabled={ocupado}
            onChange={(evento) => setConfirmado(evento.target.checked)} />
            Confirmo o cancelamento desta emissão</label>
          <div className="acoes">
            <button type="submit" className="secundario" disabled={ocupado || !motivo.trim() || !confirmado}
              aria-describedby={!ocupado && (!motivo.trim() || !confirmado) ? 'motivo-cancelar-emissao' : undefined}>
              {ocupado ? 'Cancelando...' : 'Cancelar emissão'}
            </button>
            <MotivoBloqueio id="motivo-cancelar-emissao" motivo={ocupado ? null : !motivo.trim() ? 'Informe o motivo do cancelamento.'
              : !confirmado ? 'Marque a confirmação do cancelamento.' : null} />
            <button type="button" className="secundario" disabled={ocupado} onClick={() => {
              if (!confirmarSaida()) return;
              setCancelando(null); setMotivo(''); setConfirmado(false); pendencias.parte('cancelamento')(false);
            }}>Voltar a Documentos emitidos</button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="painel" aria-labelledby="historico-titulo">
      <h2 id="historico-titulo">Documentos emitidos</h2>
      <FiltrosLista filtro={filtro} antesAlterar={confirmarSaida} onAtualizar={() => setVersao((atual) => atual + 1)}>
        <label>Grupo
          <select value={grupo} onChange={(evento) => {
            if (confirmarSaida()) setGrupo(evento.target.value === 'DTC' ? 'DTC' : 'DOF');
          }}>
            <option value="DOF">DOF</option>
            <option value="DTC">DTCs</option>
          </select>
        </label>
        {escopos.length > 1 && (
          <label>Escopo
            <select value={escopo} onChange={(evento) => {
              if (confirmarSaida()) setEscopo(evento.target.value === 'todos' ? 'todos' : 'proprio');
            }}>
              {escopos.map((valor) => <option key={valor} value={valor}>{nomesEscopo[valor]}</option>)}
            </select>
          </label>
        )}
      </FiltrosLista>
      {mensagem && <p className="aviso sucesso" role="status">{mensagem}
        {onAbrirRascunhos && mensagem.includes('Meus rascunhos') && <>{' '}
          <button type="button" className="secundario" onClick={onAbrirRascunhos}>Abrir Meus rascunhos</button></>}
      </p>}
      {falha !== null ? (
        <EstadoConteudo tipo="erro" titulo="Não foi possível carregar Documentos emitidos." detalhe={falha}
          onTentarDeNovo={() => { onLimpar(); setVersao((atual) => atual + 1); }} />
      ) : !dados ? <EstadoConteudo tipo="carregando" texto="Carregando documentos emitidos..." /> : dados.itens.length === 0 ? (
        <EstadoConteudo tipo="vazio" texto={grupo === 'DTC' ? 'Nenhuma DTC emitida encontrada.' : 'Nenhuma DOF emitida encontrada.'}
          proximo="Troque o grupo ou o escopo acima para ver outras emissões." />
      ) : (
        <div className="tabela"><table>
          <thead><tr><th scope="col">Tipo</th><th scope="col">Número</th><th scope="col">Nome</th><th scope="col">Matrícula</th>
            <th scope="col">Emitida em</th><th scope="col">Emitida por</th><th scope="col">Situação</th>
            <th scope="col">PDF</th><th scope="col">Ações</th></tr></thead>
          <tbody>{filtro.itens.map((item) => (
            <tr key={item.emissaoId}>
              <td>{item.tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[item.tipo]}</td><td className="nowrap">{item.numero}</td><td>{item.nome ?? '—'}</td><td className="nowrap">{item.matricula ?? '—'}</td>
              <td className="nowrap">{dataTabela(item.emitidoEm)}</td>
              <td>{item.emitidoPorNome}</td>
              <td>{item.status === 'cancelado' ? 'Cancelada' : 'Emitida'}</td>
              <td>{rotuloPdf(item)}</td>
              <td><div className="acoes">
                {item.podeBaixar && <button type="button" className="secundario" disabled={ocupado || !item.pdf.disponivel}
                  aria-describedby={!ocupado && !item.pdf.disponivel ? `motivo-baixar-${item.emissaoId}` : undefined}
                  onClick={() => void baixar(item)}>Baixar PDF <span className="sr-only">da emissão {item.numero}</span></button>}
                {item.podeBaixar && <MotivoBloqueio id={`motivo-baixar-${item.emissaoId}`}
                  motivo={!ocupado && !item.pdf.disponivel ? 'PDF indisponível.' : null} />}
                {item.podeCopiar && <button type="button" className="secundario" disabled={ocupado}
                  onClick={() => void copiar(item)}>Copiar como rascunho <span className="sr-only">da emissão {item.numero}</span></button>}
              </div>
              {(item.podeExcluir || (item.podeCancelar && item.status === 'emitido')) && <div className={item.podeExcluir ? 'zona-perigo' : 'grupo-formulario'}>
                {item.podeCancelar && item.status === 'emitido' && <button type="button" className="secundario" disabled={ocupado}
                  onClick={() => { onLimpar(); setMensagem(''); setCancelando(item); }}>
                  Cancelar <span className="sr-only">emissão {item.numero}</span></button>}
                {item.podeExcluir && <ExclusaoDocumento csrf={csrf} documentoId={item.documentoId} revisao={item.revisao}
                  descricao={`${item.tipo} ${item.numero} de ${item.nome ?? 'servidor'}`} onErro={onErro} onPendente={pendencias.parte(`exclusao-${item.documentoId}`)}
                  onConcluido={(resultado) => {
                    setMensagem(resultado.estado === 'concluido'
                      ? `Documento ${item.numero} apagado fisicamente; número preservado e auditoria registrada.`
                      : `Exclusão de ${item.numero} solicitada; a remoção segura do PDF ainda está pendente.`);
                    setVersao((atual) => atual + 1);
                  }} />}
              </div>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
