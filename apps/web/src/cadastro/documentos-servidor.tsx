import { ROTULOS_DTC } from '@sisdoc/contratos';
import { useRef, type JSX } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo } from '../compartilhado/estado-conteudo';
import { NOME_DOF, PDF_FALHOU, SITUACOES } from '../compartilhado/glossario';
import { Paginacao } from '../compartilhado/paginacao';
import type { Props } from './contexto';
import { PainelEmissaoServidor } from './documentos-da-pessoa/painel-emissao-servidor';
import { useDocumentosServidor, type ItemDocumentoServidor } from './documentos-da-pessoa/use-documentos-servidor';
import { useEmissaoServidor, type EmissaoServidor } from './documentos-da-pessoa/use-emissao-servidor';

/** Situação no feminino (glossário). */
const situacoes: Record<ItemDocumentoServidor['situacao'], string> = {
  rascunho: SITUACOES.rascunho,
  encaminhado: SITUACOES.encaminhada,
  conferido: SITUACOES.conferida,
  emitido: SITUACOES.emitida,
  cancelado: SITUACOES.cancelada,
};

/** Nome do documento: a DOF por extenso igual ao modelo aprovado (D7); as DTCs pelo rótulo do contrato. */
const nomeDocumento = (tipo: ItemDocumentoServidor['tipo']): string =>
  tipo === 'DOF' ? `DOF — ${NOME_DOF}` : ROTULOS_DTC[tipo];

/** Falha do PDF na coluna Situação, com o texto do componente único (PainelEmissao, rotuloPdf). */
const falhasPdf: Record<NonNullable<ItemDocumentoServidor['falhaPdf']>, string> = {
  nova_tentativa: PDF_FALHOU,
  persistente: 'Falha persistente',
};

/** Abre um documento não emitido na lista do grupo, na aba da situação (fatia 5). */
export type AbrirDocumentoServidor = (
  tipo: ItemDocumentoServidor['tipo'],
  id: string,
  situacao: 'rascunho' | 'encaminhado' | 'conferido',
) => void;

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
  onErro: Props['onErro'];
  onAbrirDocumento?: AbrirDocumentoServidor;
  onLimpar?: () => void;
}): JSX.Element {
  const secao = useRef<HTMLElement>(null);
  const controle = useEmissaoServidor({ secao, onErro, onAbrirDocumento, onLimpar });
  const { pagina, paginacao, falha, recarregar } = useDocumentosServidor(pessoaId, onErro);
  const { emissao } = controle;
  return (
    <section ref={secao} className="separado" aria-labelledby="documentos-servidor">
      <h3 id="documentos-servidor">Documentos deste servidor</h3>
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar os documentos deste servidor."
          detalhe={falha}
          onTentarDeNovo={recarregar}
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
            <TabelaDocumentosServidor itens={pagina.itens} controle={controle} />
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
            <PainelEmissaoServidor emissao={emissao} controle={controle} onErro={onErro} onLimpar={onLimpar} />
          )}
        </>
      )}
    </section>
  );
}

type PropsTabela = { itens: ItemDocumentoServidor[]; controle: EmissaoServidor };

function TabelaDocumentosServidor({ itens, controle }: PropsTabela): JSX.Element {
  return (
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
          {itens.map((item) => (
            <LinhaDocumentoServidor key={item.id} item={item} controle={controle} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LinhaDocumentoServidor({
  item,
  controle,
}: {
  item: ItemDocumentoServidor;
  controle: EmissaoServidor;
}): JSX.Element {
  const { abrivel, abrir } = controle;
  return (
    <tr className={abrivel(item) ? 'linha-documento' : undefined} onClick={() => abrir(item)}>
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
  );
}
