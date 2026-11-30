import {
  type PaginaBuscaServidores, type TipoDtc
} from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { DadosDe } from '../compartilhado/dados-de';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api } from '../infraestrutura/api';
import { Consulta, Props, ProtecaoEdicao } from './contexto';
import { Detalhe } from './detalhe';
import type { AbrirDocumentoServidor } from './documentos-servidor';
import { BuscaGlobal } from './busca-global';
import type { Servidor } from '../dtc/contexto';

/** Lista os vínculos encontrados (matrícula + número) e abre a pessoa com o vínculo escolhido. */
export function Servidores({ csrf, podeSalvar, consulta, onBuscar, onTrocarServidor, onNovaDtc, onAbrirDocumento, onErro, onLimpar, onPendente, confirmarSaida }: Props & ProtecaoEdicao & {
  csrf: string; podeSalvar: boolean; consulta: Consulta | null;
  onBuscar: (consulta: Consulta) => void;
  onTrocarServidor: () => void;
  onNovaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
  /** Abre um documento da ficha na lista do grupo (fatia 5). */
  onAbrirDocumento?: AbrirDocumentoServidor;
}) {
  const [pagina, setPagina] = useState<PaginaBuscaServidores | null>(null);
  const [lidoEm, setLidoEm] = useState<Date | null>(null);
  /** Pilha de cursores dos resultados (R12): "Anterior" repete a página anterior com o cursor dela. */
  const paginacao = usePaginacaoCursor();
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [vinculoInicial, setVinculoInicial] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  /** Vínculo da linha de onde a ficha foi aberta: recebe o foco ao voltar aos resultados. */
  const focoAoVoltar = useRef<string | null>(null);
  const tituloResultados = useRef<HTMLHeadingElement>(null);
  const { cursor } = paginacao;
  useEffect(() => {
    if (pessoaId || focoAoVoltar.current === null) return;
    const origem = document.querySelector<HTMLButtonElement>(`button[data-vinculo="${focoAoVoltar.current}"]`);
    focoAoVoltar.current = null;
    (origem ?? tituloResultados.current)?.focus();
  }, [pessoaId]);
  /** Protege a edição antes de substituir detalhe, paginação ou seleção atual. */
  const trocarContexto = (acao: () => void) => {
    if (confirmarSaida()) { onPendente(false); acao(); }
  };
  useEffect(() => {
    // Sem termo não há busca: o Início não pede pessoas à API (FR-005, US1 cena 2).
    if (!consulta) return;
    let ativa = true;
    const termo = consulta;
    setPagina(null);
    setFalha(null);
    async function buscar() {
      const resultado = await api.buscarServidores(termo.q, termo.tipo, cursor);
      const primeiro = resultado.itens[0];
      // Busca por CPF ou matrícula de uma única pessoa abre a ficha direto (com o primeiro vínculo encontrado).
      const unicaPessoa = !!primeiro && !resultado.proximoCursor && resultado.itens.every((item) => item.pessoaId === primeiro.pessoaId);
      if (ativa) {
        setPagina(resultado);
        setLidoEm(new Date());
        if (!cursor && termo.tipo !== 'nome' && primeiro && unicaPessoa) {
          setPessoaId(primeiro.pessoaId);
          setVinculoInicial(primeiro.vinculoId);
        }
      }
    }
    buscar().catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { ativa = false; };
  }, [consulta, cursor, versao, onErro]);

  // Os resultados ficam na memória da tela: "Voltar aos resultados" não refaz a busca.
  return (
    <section aria-labelledby="busca-titulo">
      <h2 id="busca-titulo" className={pessoaId ? 'sr-only' : undefined}>Início</h2>
      {!pessoaId && <BuscaGlobal inicio onBuscar={onBuscar} onErro={onErro} termoInicial={consulta?.termo ?? consulta?.q} />}
      {!pessoaId && !consulta && <p className="estado-vazio">Busque por nome, CPF ou matrícula no campo acima ou no topo da tela.</p>}
      {!pessoaId && consulta && <p>Os resultados são locais: uma linha por vínculo (matrícula + número do vínculo).</p>}
      {!pessoaId && <p className="aviso">Dados pessoais completos para atividades autorizadas do setor. O acesso é auditado.</p>}
      {!pessoaId && consulta && (falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível buscar os servidores." detalhe={falha}
        onTentarDeNovo={() => { onLimpar(); setVersao((atual) => atual + 1); }} />
        : !pagina ? <EstadoConteudo tipo="carregando" texto="Buscando servidores..." /> : (
        <>
          <div className="ficha-cabecalho">
            <h3 ref={tituloResultados} tabIndex={-1}>Resultados</h3>
            {lidoEm && <DadosDe momento={lidoEm} />}
          </div>
          <div className="acoes"><button type="button" className="secundario" onClick={() => setVersao((atual) => atual + 1)}>Atualizar resultados</button></div>
          {pagina.itens.length === 0 ? <EstadoConteudo tipo="vazio" texto="Nenhum vínculo encontrado para este termo."
            proximo="Confira o termo ou busque por CPF ou matrícula." /> : (
            <div className="tabela"><table>
              <thead><tr><th scope="col">Nome</th><th scope="col">CPF</th><th scope="col">Matrícula</th><th scope="col">Vínculo</th>
                <th scope="col">Situação</th><th scope="col">Cargo</th><th scope="col">Órgão</th><th scope="col">Detalhes</th></tr></thead>
              <tbody>{pagina.itens.map((item) => (
                <tr key={item.vinculoId}>
                  <td>{item.nome}</td><td className="nowrap">{item.cpfMascarado}</td><td className="nowrap">{item.matricula}</td><td>{item.numeroVinculo}</td>
                  <td>{item.situacao}</td><td>{item.cargo}</td><td>{item.orgao ?? 'Não informado'}</td>
                  <td><button type="button" className="secundario" data-vinculo={item.vinculoId} onClick={() => {
                    if (pessoaId === item.pessoaId) return;
                    trocarContexto(() => { onLimpar(); setVinculoInicial(item.vinculoId); setPessoaId(item.pessoaId); });
                  }}>Ver vínculos <span className="sr-only">de {item.nome}, matrícula {item.matricula}, vínculo {item.numeroVinculo}</span></button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {(pagina.itens.length > 0 || paginacao.indice > 0) && <Paginacao rotulo="Páginas de resultados" indice={paginacao.indice}
            tamanho={50} quantidade={pagina.itens.length} temProxima={Boolean(pagina.proximoCursor)}
            onAnterior={() => trocarContexto(() => { setPessoaId(null); paginacao.voltar(); })}
            onProxima={() => trocarContexto(() => {
              setPessoaId(null);
              if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
            })} />}
        </>
      ))}
      {pessoaId && <Detalhe key={pessoaId} pessoaId={pessoaId} vinculoInicial={vinculoInicial} csrf={csrf} podeSalvar={podeSalvar}
        onFechar={onTrocarServidor}
        {...(pagina ? { onVoltarResultados: () => {
          focoAoVoltar.current = vinculoInicial ?? '';
          setPessoaId(null); setVinculoInicial(null);
        } } : {})}
        onNovaDtc={onNovaDtc} {...(onAbrirDocumento ? { onAbrirDocumento } : {})} onErro={onErro} onLimpar={onLimpar}
        onPendente={onPendente} confirmarSaida={confirmarSaida} />}
    </section>
  );
}
