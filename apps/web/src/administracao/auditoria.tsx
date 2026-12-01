import type { PaginaAuditoria, PaginaSessoes, SituacaoSessao } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { Abas } from '../compartilhado/abas';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { FiltrosLista, useFiltroLista } from '../compartilhado/filtros-lista';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api } from '../infraestrutura/api';

/** "Nome (matrícula)" de quem praticou o ato; eventos sem usuário (CLI, sistema) ficam sem identificação. */
function usuarioTexto(nome: string | null, matricula: string | null): string {
  if (nome === null) return 'Não identificado';
  return matricula === null ? nome : `${nome} (${matricula})`;
}

export const SITUACAO_SESSAO: Record<SituacaoSessao, string> = {
  ativa: 'Ativa',
  logout: 'Saiu pelo botão Sair',
  inatividade: 'Expirou por inatividade (30 min)',
  limite_8h: 'Expirou no limite de 8 h',
  troca_senha: 'Encerrada pela troca de senha',
  administrador: 'Encerrada pelo administrador',
  novo_login: 'Substituída por novo login',
  nao_registrado: 'Término não registrado',
};

/** Duração legível: "menos de 1 min", "45 min", "2 h 05 min". */
export function duracaoTexto(segundos: number | null): string {
  if (segundos === null) return '—';
  const minutos = Math.floor(segundos / 60);
  if (minutos < 1) return 'menos de 1 min';
  if (minutos < 60) return `${minutos} min`;
  return `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, '0')} min`;
}

function EventosAuditoria({ onErro }: { onErro: (erro: unknown) => void }) {
  const [pagina, setPagina] = useState<PaginaAuditoria | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const filtro = useFiltroLista(pagina?.itens ?? [], (item) =>
    `${dataTabela(item.em)} ${item.acao} ${item.entidade} ${item.entidadeId ?? ''} ${usuarioTexto(item.usuarioNome, item.usuarioMatricula)}`);
  const { cursor } = paginacao;
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api.auditoria(cursor).then((resultado) => {
      if (ativa) setPagina(resultado);
    }).catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { ativa = false; };
  }, [cursor, versao, onErro]);
  const atualizar = () => setVersao((atual) => atual + 1);
  return (
    <>
      <p>Eventos apresentados com dados minimizados.</p>
      {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar a auditoria." detalhe={falha}
        recorrer={RECORRER_ADMIN} onTentarDeNovo={atualizar} />
        : !pagina ? <EstadoConteudo tipo="carregando" texto="Carregando auditoria..." /> : (
          <>
            <FiltrosLista filtro={filtro} onAtualizar={atualizar} />
            {pagina.itens.length === 0 ? <EstadoConteudo tipo="vazio" texto="Nenhum evento de auditoria nesta página."
              proximo="Os eventos aparecem aqui conforme as ações forem registradas." /> : (
              <div className="tabela" role="region" aria-label="Eventos de auditoria" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col">Data e hora</th><th scope="col">Ação</th><th scope="col">Entidade</th><th scope="col">Alvo administrativo</th><th scope="col">Usuário</th></tr></thead>
                  <tbody>
                    {filtro.itens.map((evento) => (
                      <tr key={evento.id}>
                        <td>{dataTabela(evento.em)}</td><td>{evento.acao}</td><td>{evento.entidade}</td><td>{evento.entidadeId ?? '—'}</td>
                        <td>{usuarioTexto(evento.usuarioNome, evento.usuarioMatricula)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Paginacao rotulo="Páginas da auditoria" indice={paginacao.indice} tamanho={25} quantidade={pagina.itens.length}
              temProxima={Boolean(pagina.proximoCursor)} onAnterior={paginacao.voltar}
              onProxima={() => { if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor); }} />
          </>
        )}
    </>
  );
}

function SessoesAuditoria({ onErro }: { onErro: (erro: unknown) => void }) {
  const [pagina, setPagina] = useState<PaginaSessoes | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const filtro = useFiltroLista(pagina?.itens ?? [], (item) =>
    `${usuarioTexto(item.usuarioNome, item.usuarioMatricula)} ${item.ip ?? ''} ${dataTabela(item.inicio)} ${dataTabela(item.fim)} ${SITUACAO_SESSAO[item.situacao]}`);
  const { cursor } = paginacao;
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api.sessoesAuditoria(cursor).then((resultado) => {
      if (ativa) setPagina(resultado);
    }).catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { ativa = false; };
  }, [cursor, versao, onErro]);
  const atualizar = () => setVersao((atual) => atual + 1);
  return (
    <>
      <p>Cada login com o endereço IP de origem, a hora de entrada, a hora de saída e o tempo da sessão.</p>
      {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar as sessões." detalhe={falha}
        recorrer={RECORRER_ADMIN} onTentarDeNovo={atualizar} />
        : !pagina ? <EstadoConteudo tipo="carregando" texto="Carregando sessões..." /> : (
          <>
            <FiltrosLista filtro={filtro} onAtualizar={atualizar} />
            {pagina.itens.length === 0 ? <EstadoConteudo tipo="vazio" texto="Nenhuma sessão nesta página."
              proximo="As sessões aparecem aqui a cada login." /> : (
              <div className="tabela" role="region" aria-label="Sessões de acesso" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col">Usuário</th><th scope="col">IP do login</th><th scope="col">Login</th><th scope="col">Logout</th><th scope="col">Tempo da sessão</th><th scope="col">Situação</th></tr></thead>
                  <tbody>
                    {filtro.itens.map((sessao) => (
                      <tr key={sessao.id}>
                        <td>{usuarioTexto(sessao.usuarioNome, sessao.usuarioMatricula)}</td>
                        <td>{sessao.ip ?? '—'}</td>
                        <td>{dataTabela(sessao.inicio)}</td>
                        <td>{sessao.situacao === 'ativa' ? 'Em andamento' : dataTabela(sessao.fim)}</td>
                        <td>{duracaoTexto(sessao.duracaoSegundos)}</td>
                        <td>{SITUACAO_SESSAO[sessao.situacao]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Paginacao rotulo="Páginas das sessões" indice={paginacao.indice} tamanho={25} quantidade={pagina.itens.length}
              temProxima={Boolean(pagina.proximoCursor)} onAnterior={paginacao.voltar}
              onProxima={() => { if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor); }} />
          </>
        )}
    </>
  );
}

export function Auditoria({ onErro }: { onErro: (erro: unknown) => void }) {
  const [aba, setAba] = useState('eventos');
  return (
    <section aria-labelledby="auditoria-titulo">
      <h2 id="auditoria-titulo">Auditoria</h2>
      <Abas atual={aba} onSelecionar={setAba} rotulo="Auditoria" montarAoAbrir itens={[
        { id: 'eventos', titulo: 'Eventos', conteudo: <EventosAuditoria onErro={onErro} /> },
        { id: 'sessoes', titulo: 'Sessões de acesso', conteudo: <SessoesAuditoria onErro={onErro} /> },
      ]} />
    </section>
  );
}
