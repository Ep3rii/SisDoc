// Auditoria (fatia 9; US8 cena 2; FR-029; contracts/auditoria.md; contracts/rotas-web.md §2 e §4). Filtros aplicados
// no servidor, com o período sempre enviado (padrão: os últimos 7 dias); a ação em frase, o usuário com nome e
// matrícula, o alvo legível e a exportação em CSV. Período, ação e documento vão ao endereço por replaceState; usuário
// e matrícula do servidor ficam só na memória.
import {
  FRASES_AUDITORIA,
  fraseAuditoria,
  interpretarNumeroEmissao,
  type FiltrosConsultaAuditoria,
  type PaginaAuditoria,
} from '@sisdoc/contratos';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { FiltrosAuditoria } from '../aplicacao/rotas';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { memoriaFiltros } from '../documentos/memoria-filtros';
import { api } from '../infraestrutura/api';

type Formulario = { de: string; ate: string; usuario: string; acao: string; documento: string; matricula: string };
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const LIMITE_DOCUMENTO =
  'O filtro por documento não acha eventos gravados sem servidor associado: pedidos de documento inexistente e ' +
  'emissões repetidas ou com chave já usada. Para esses, filtre por usuário e período.';

/** Data (aaaa-mm-dd) em São Paulo, `dias` antes de hoje. */
function diaSaoPaulo(dias = 0): string {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const data = new Date(`${hoje}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() - dias);
  return data.toISOString().slice(0, 10);
}

/** Documento que vai ao endereço: UUID ou número com ano, na forma "N° 12P/2026". */
function documentoDoEndereco(texto: string): string | undefined {
  const valor = texto.trim();
  if (UUID.test(valor)) return valor.toLowerCase();
  const numero = interpretarNumeroEmissao(valor);
  return numero?.ano ? `N° ${numero.numero}${numero.somenteDof ? 'P' : ''}/${numero.ano}` : undefined;
}

function formularioInicial(filtros: FiltrosAuditoria): Formulario {
  const memoria = memoriaFiltros.auditoria();
  return {
    de: filtros.de ?? diaSaoPaulo(6),
    ate: filtros.ate ?? diaSaoPaulo(0),
    acao: filtros.acao ?? '',
    documento: filtros.documento && documentoDoEndereco(filtros.documento) ? filtros.documento : '',
    usuario: memoria.usuario,
    matricula: memoria.matricula,
  };
}

function consultaDe(formulario: Formulario): FiltrosConsultaAuditoria {
  const documento = formulario.documento.trim();
  return {
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
    ...(formulario.usuario.trim() ? { usuario: formulario.usuario.trim() } : {}),
    ...(formulario.acao ? { acao: formulario.acao } : {}),
    ...(documento ? { documento: documentoDoEndereco(documento) ?? documento } : {}),
    ...(formulario.matricula.trim() ? { matricula: formulario.matricula.trim() } : {}),
  };
}

const chaveFiltros = (filtros: FiltrosAuditoria) =>
  JSON.stringify([filtros.de, filtros.ate, filtros.acao, filtros.documento]);

export function Auditoria({
  filtros,
  onFiltros,
  onErro,
}: {
  filtros: FiltrosAuditoria;
  onFiltros: (filtros: FiltrosAuditoria) => void;
  onErro: (erro: unknown) => void;
}) {
  const [formulario, setFormulario] = useState<Formulario>(() => formularioInicial(filtros));
  const [aplicada, setAplicada] = useState<FiltrosConsultaAuditoria>(() => consultaDe(formularioInicial(filtros)));
  const [pagina, setPagina] = useState<PaginaAuditoria | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const [avisoExportacao, setAvisoExportacao] = useState<{ erro: boolean; texto: string } | null>(null);
  const escrito = useRef(chaveFiltros(filtros));
  const idLimite = useId();
  const idAcao = useId();
  const { cursor, reiniciar } = paginacao;
  // Ações em ordem alfabética da frase, com o código como valor (o endereço leva o código).
  const acoes = useMemo(
    () =>
      Object.keys(FRASES_AUDITORIA)
        .map((codigo) => [codigo, fraseAuditoria(codigo, null)] as const)
        .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')),
    [],
  );

  // Endereço trocado de fora (hash digitado, Voltar/Avançar): o formulário e a consulta seguem o endereço.
  useEffect(() => {
    const chave = chaveFiltros(filtros);
    if (chave === escrito.current) return;
    escrito.current = chave;
    const novo = formularioInicial(filtros);
    setFormulario(novo);
    setAplicada(consultaDe(novo));
    reiniciar();
  }, [filtros, reiniciar]);

  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api
      .auditoria(aplicada, cursor)
      .then((resultado) => {
        if (ativa) setPagina(resultado);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [aplicada, cursor, versao, onErro]);

  const alterar = (campo: keyof Formulario, valor: string) => setFormulario((atual) => ({ ...atual, [campo]: valor }));

  function filtrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    memoriaFiltros.guardarAuditoria({ usuario: formulario.usuario.trim(), matricula: formulario.matricula.trim() });
    const documento = documentoDoEndereco(formulario.documento);
    const enderecado: FiltrosAuditoria = {
      ...(formulario.de ? { de: formulario.de } : {}),
      ...(formulario.ate ? { ate: formulario.ate } : {}),
      ...(formulario.acao ? { acao: formulario.acao } : {}),
      ...(documento ? { documento } : {}),
    };
    escrito.current = chaveFiltros(enderecado);
    onFiltros(enderecado);
    setAvisoExportacao(null);
    reiniciar();
    setAplicada(consultaDe(formulario));
    setVersao((atual) => atual + 1);
  }

  function limpar() {
    memoriaFiltros.guardarAuditoria({ usuario: '', matricula: '' });
    const novo: Formulario = {
      de: diaSaoPaulo(6),
      ate: diaSaoPaulo(0),
      usuario: '',
      acao: '',
      documento: '',
      matricula: '',
    };
    setFormulario(novo);
    escrito.current = chaveFiltros({});
    onFiltros({});
    reiniciar();
    setAplicada(consultaDe(novo));
  }

  /** CSV com os filtros aplicados (os da tabela), baixado pelo navegador com o nome dado pelo servidor. */
  async function exportar() {
    setExportando(true);
    setAvisoExportacao(null);
    try {
      const { nome, arquivo } = await api.exportarAuditoria(aplicada);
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
      setAvisoExportacao({ erro: false, texto: `Download iniciado: ${nome}.` });
    } catch (erro) {
      setAvisoExportacao({ erro: true, texto: falhaDaLista(erro, onErro) });
    } finally {
      setExportando(false);
    }
  }

  return (
    <section aria-labelledby="auditoria-titulo">
      <h2 id="auditoria-titulo">Auditoria</h2>
      <p>Quem fez o quê, e quando. Os eventos aparecem em frase, sem detalhes técnicos nem endereços de rede.</p>
      <form
        className="filtros-lista filtros-auditoria"
        role="search"
        aria-label="Filtros da auditoria"
        onSubmit={filtrar}
      >
        <label>
          De
          <input type="date" value={formulario.de} onChange={(evento) => alterar('de', evento.target.value)} />
        </label>
        <label>
          Até
          <input type="date" value={formulario.ate} onChange={(evento) => alterar('ate', evento.target.value)} />
        </label>
        <label>
          Usuário (matrícula)
          <input
            value={formulario.usuario}
            maxLength={40}
            autoComplete="off"
            onChange={(evento) => alterar('usuario', evento.target.value)}
          />
        </label>
        <div className="campo-filtro">
          <label htmlFor={idAcao}>Ação</label>
          <select id={idAcao} value={formulario.acao} onChange={(evento) => alterar('acao', evento.target.value)}>
            <option value="">Todas</option>
            {acoes.map(([codigo, frase]) => (
              <option key={codigo} value={codigo}>
                {frase}
              </option>
            ))}
          </select>
        </div>
        <label>
          Documento (número)
          <input
            value={formulario.documento}
            maxLength={40}
            placeholder="N° 12P/2026"
            autoComplete="off"
            aria-describedby={idLimite}
            onChange={(evento) => alterar('documento', evento.target.value)}
          />
        </label>
        <label>
          Matrícula do servidor
          <input
            value={formulario.matricula}
            maxLength={15}
            autoComplete="off"
            onChange={(evento) => alterar('matricula', evento.target.value)}
          />
        </label>
        <div className="acoes">
          <button type="submit">Filtrar</button>
          <button type="button" className="secundario" onClick={limpar}>
            Limpar
          </button>
          <button type="button" className="secundario" disabled={exportando} onClick={() => void exportar()}>
            {exportando ? 'Exportando...' : 'Exportar CSV'}
          </button>
        </div>
        <p id={idLimite} className="dica-filtros">
          {LIMITE_DOCUMENTO} Sem usuário, documento ou matrícula, o período vai até 92 dias; a exportação vai até 10.000
          linhas.
        </p>
      </form>
      {avisoExportacao && (
        <p
          className={`aviso ${avisoExportacao.erro ? 'erro' : 'sucesso'}`}
          role={avisoExportacao.erro ? 'alert' : 'status'}
        >
          {avisoExportacao.texto}
        </p>
      )}
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar a auditoria."
          detalhe={falha}
          recorrer={RECORRER_ADMIN}
          onTentarDeNovo={() => setVersao((atual) => atual + 1)}
        />
      ) : !pagina ? (
        <EstadoConteudo tipo="carregando" texto="Carregando auditoria..." />
      ) : (
        <>
          {pagina.itens.length === 0 ? (
            <EstadoConteudo
              tipo="vazio"
              texto="Nenhum evento com estes filtros."
              proximo="Amplie o período ou tire um filtro e filtre de novo."
            />
          ) : (
            <div className="tabela tabela-auditoria" role="region" aria-label="Eventos de auditoria" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Data e hora</th>
                    <th scope="col">Usuário</th>
                    <th scope="col">Ação</th>
                    <th scope="col">Alvo</th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.itens.map((evento) => (
                    <tr key={evento.id}>
                      <td className="nowrap">{dataTabela(evento.em)}</td>
                      <td>
                        {evento.usuarioNome ?? 'Não identificado'}
                        {evento.usuarioMatricula && (
                          <>
                            {' '}
                            · <span className="nowrap">{evento.usuarioMatricula}</span>
                          </>
                        )}
                      </td>
                      <td>{evento.frase}</td>
                      <td>{evento.alvo?.rotulo ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Paginacao
            rotulo="Páginas da auditoria"
            indice={paginacao.indice}
            tamanho={25}
            quantidade={pagina.itens.length}
            temProxima={Boolean(pagina.proximoCursor)}
            onAnterior={paginacao.voltar}
            onProxima={() => {
              if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
            }}
          />
        </>
      )}
    </section>
  );
}
