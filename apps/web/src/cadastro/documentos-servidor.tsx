import { ROTULOS_DTC, type DocumentosServidor } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { NOME_DOF, SITUACOES } from '../compartilhado/glossario';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api } from '../infraestrutura/api';

type Item = DocumentosServidor['itens'][number];

/** Situação no feminino (glossário). */
const situacoes: Record<Item['situacao'], string> = {
  rascunho: SITUACOES.rascunho, encaminhado: SITUACOES.encaminhada, conferido: SITUACOES.conferida,
  emitido: SITUACOES.emitida, cancelado: SITUACOES.cancelada,
};

/** Nome do documento: a DOF por extenso igual ao modelo aprovado (D7); as DTCs pelo rótulo do contrato. */
const nomeDocumento = (tipo: Item['tipo']) => tipo === 'DOF' ? `DOF — ${NOME_DOF}` : ROTULOS_DTC[tipo];

export function DocumentosDaPessoa({ pessoaId, onErro }: { pessoaId: string; onErro: (erro: unknown) => void }) {
  const [pagina, setPagina] = useState<DocumentosServidor | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const { cursor } = paginacao;
  useEffect(() => {
    let ativa = true;
    setPagina(null); setFalha(null);
    api.documentosServidor(pessoaId, cursor).then((dados) => { if (ativa) setPagina(dados); })
      .catch((erro: unknown) => { if (ativa) setFalha(falhaDaLista(erro, onErro)); });
    return () => { ativa = false; };
  }, [pessoaId, cursor, versao, onErro]);
  return <section className="separado" aria-labelledby="documentos-servidor"><h3 id="documentos-servidor">Documentos deste servidor</h3>
    {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar os documentos deste servidor." detalhe={falha}
      onTentarDeNovo={() => setVersao((v) => v + 1)} />
      : !pagina ? <EstadoConteudo tipo="carregando" texto="Carregando documentos..." />
        : <>
          {!pagina.itens.length ? <EstadoConteudo tipo="vazio" texto="Nenhum documento visível para este servidor."
            proximo="Use as ações acima para criar um documento." />
            : <div className="tabela"><table><thead><tr><th scope="col">Documento</th><th scope="col">Matrícula</th><th scope="col">Situação</th>
              <th scope="col">Número</th><th scope="col">Atualizado em</th></tr></thead>
              <tbody>{pagina.itens.map((item) => <tr key={item.id}><td>{nomeDocumento(item.tipo)}</td><td className="nowrap">{item.matricula}</td>
                <td>{situacoes[item.situacao]}</td><td className="nowrap">{item.numero ?? '—'}</td><td className="nowrap">{dataTabela(item.atualizadoEm)}</td></tr>)}</tbody>
            </table></div>}
          {(pagina.itens.length > 0 || paginacao.indice > 0) && <Paginacao rotulo="Páginas de documentos deste servidor"
            indice={paginacao.indice} tamanho={25} quantidade={pagina.itens.length} temProxima={Boolean(pagina.proximoCursor)}
            onAnterior={paginacao.voltar} onProxima={() => { if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor); }} />}
        </>}
  </section>;
}
