import { ROTULOS_DTC, type DocumentosServidor, type SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { NOME_DOF, PDF_FALHOU, SITUACOES } from '../compartilhado/glossario';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api } from '../infraestrutura/api';
import { PainelEmissao } from '../documentos/emissao';

type Item = DocumentosServidor['itens'][number];

/** Situação no feminino (glossário). */
const situacoes: Record<Item['situacao'], string> = {
  rascunho: SITUACOES.rascunho,
  encaminhado: SITUACOES.encaminhada,
  conferido: SITUACOES.conferida,
  emitido: SITUACOES.emitida,
  cancelado: SITUACOES.cancelada,
};

/** Nome do documento: a DOF por extenso igual ao modelo aprovado (D7); as DTCs pelo rótulo do contrato. */
const nomeDocumento = (tipo: Item['tipo']) => (tipo === 'DOF' ? `DOF — ${NOME_DOF}` : ROTULOS_DTC[tipo]);

/** Falha do PDF na coluna Situação, com o texto do componente único (PainelEmissao, rotuloPdf). */
const falhasPdf: Record<NonNullable<Item['falhaPdf']>, string> = {
  nova_tentativa: PDF_FALHOU,
  persistente: 'Falha persistente',
};

/** Abre um documento não emitido na lista do grupo, na aba da situação (fatia 5). */
export type AbrirDocumentoServidor = (
  tipo: Item['tipo'],
  id: string,
  situacao: 'rascunho' | 'encaminhado' | 'conferido',
) => void;

type EmissaoAberta = { item: Item; numero: string; situacao: SituacaoEmissao | null; falha: string | null };

/**
 * Documentos da pessoa. Fatia 5 (T105; caso-limite "PDF que falhou"): a linha abre o documento quando a API diz que
 * a sessão o abre (`abrivel`, a mesma visibilidade das listas). A emissão abre aqui mesmo, com a situação do PDF pelo
 * componente único (PainelEmissao), e a coluna Situação já mostra "PDF falhou; nova tentativa automática"; o painel
 * recebe o foco e, ao fechar, o foco volta ao botão da linha. O documento não emitido abre na lista do grupo, que dá
 * as ações permitidas ao item.
 */
export function DocumentosDaPessoa({
  pessoaId,
  onErro,
  onAbrirDocumento,
  onLimpar,
}: {
  pessoaId: string;
  onErro: (erro: unknown) => void;
  onAbrirDocumento?: AbrirDocumentoServidor;
  onLimpar?: () => void;
}) {
  const [emissao, setEmissao] = useState<EmissaoAberta | null>(null);
  const [pagina, setPagina] = useState<DocumentosServidor | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const secao = useRef<HTMLElement>(null);
  const tituloEmissao = useRef<HTMLHeadingElement>(null);
  const numeroAberto = emissao?.numero;
  const { cursor } = paginacao;
  // Foco no painel da emissão que abriu (glossário da auditoria, §6 "Foco").
  useEffect(() => {
    if (numeroAberto) tituloEmissao.current?.focus();
  }, [numeroAberto]);
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api
      .documentosServidor(pessoaId, cursor)
      .then((dados) => {
        if (ativa) setPagina(dados);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [pessoaId, cursor, versao, onErro]);
  const abrivel = (item: Item) =>
    item.abrivel &&
    (Boolean(item.emissaoId) ||
      (Boolean(onAbrirDocumento) && item.situacao !== 'emitido' && item.situacao !== 'cancelado'));
  /** Fecha o painel e devolve o foco ao botão da linha que o abriu. */
  function fecharEmissao() {
    const origem = emissao?.item.id;
    setEmissao(null);
    if (origem)
      window.setTimeout(() => {
        secao.current?.querySelector<HTMLButtonElement>(`button[data-documento="${origem}"]`)?.focus();
      }, 0);
  }
  function abrir(item: Item) {
    if (!abrivel(item)) return;
    if (item.emissaoId && item.numero) {
      const { emissaoId, numero } = item;
      onLimpar?.();
      setEmissao({ item, numero, situacao: null, falha: null });
      api
        .situacaoEmissao(emissaoId)
        .then((situacao) => {
          setEmissao((atual) => (atual?.numero === numero ? { ...atual, situacao } : atual));
        })
        .catch((erro: unknown) => {
          const falha = falhaDaLista(erro, onErro);
          setEmissao((atual) => (atual?.numero === numero ? { ...atual, falha } : atual));
        });
      return;
    }
    if (
      onAbrirDocumento &&
      (item.situacao === 'rascunho' || item.situacao === 'encaminhado' || item.situacao === 'conferido')
    ) {
      onAbrirDocumento(item.tipo, item.id, item.situacao);
    }
  }
  return (
    <section ref={secao} className="separado" aria-labelledby="documentos-servidor">
      <h3 id="documentos-servidor">Documentos deste servidor</h3>
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar os documentos deste servidor."
          detalhe={falha}
          onTentarDeNovo={() => setVersao((v) => v + 1)}
        />
      ) : !pagina ? (
        <EstadoConteudo tipo="carregando" texto="Carregando documentos..." />
      ) : (
        <>
          {!pagina.itens.length ? (
            <EstadoConteudo
              tipo="vazio"
              texto="Nenhum documento visível para este servidor."
              proximo="Use as ações acima para criar um documento."
            />
          ) : (
            <div className="tabela">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Documento</th>
                    <th scope="col">Matrícula</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Número</th>
                    <th scope="col">Atualizado em</th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.itens.map((item) => (
                    <tr
                      key={item.id}
                      className={abrivel(item) ? 'linha-documento' : undefined}
                      onClick={() => abrir(item)}
                    >
                      <td>
                        {abrivel(item) ? (
                          <button
                            type="button"
                            className="secundario abrir-documento"
                            data-documento={item.id}
                            onClick={(evento) => {
                              evento.stopPropagation();
                              abrir(item);
                            }}
                            aria-label={`Abrir ${nomeDocumento(item.tipo)}${item.numero ? ` ${item.numero}` : ''}`}
                          >
                            {nomeDocumento(item.tipo)}
                          </button>
                        ) : (
                          nomeDocumento(item.tipo)
                        )}
                      </td>
                      <td className="nowrap">{item.matricula}</td>
                      <td>
                        {situacoes[item.situacao]}
                        {item.falhaPdf && (
                          <>
                            {' '}
                            <span className="selo-situacao">{falhasPdf[item.falhaPdf]}</span>
                          </>
                        )}
                      </td>
                      <td className="nowrap">{item.numero ?? '—'}</td>
                      <td className="nowrap">{dataTabela(item.atualizadoEm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(pagina.itens.length > 0 || paginacao.indice > 0) && (
            <Paginacao
              rotulo="Páginas de documentos deste servidor"
              indice={paginacao.indice}
              tamanho={25}
              quantidade={pagina.itens.length}
              temProxima={Boolean(pagina.proximoCursor)}
              onAnterior={paginacao.voltar}
              onProxima={() => {
                if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
              }}
            />
          )}
          {emissao && (
            <section className="grupo-formulario" aria-label={`Emissão ${emissao.numero}`}>
              <h4 ref={tituloEmissao} tabIndex={-1}>
                Emissão {emissao.numero}
              </h4>
              {emissao.falha !== null ? (
                <EstadoConteudo
                  tipo="erro"
                  titulo="Não foi possível abrir a emissão."
                  detalhe={emissao.falha}
                  onTentarDeNovo={() => abrir(emissao.item)}
                />
              ) : !emissao.situacao ? (
                <EstadoConteudo tipo="carregando" texto="Carregando emissão..." />
              ) : (
                <PainelEmissao situacao={emissao.situacao} onErro={onErro} onLimpar={onLimpar ?? (() => undefined)} />
              )}
              <div className="acoes">
                <button type="button" className="secundario" onClick={fecharEmissao}>
                  Fechar emissão
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}
