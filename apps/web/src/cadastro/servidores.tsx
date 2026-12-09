import { type PaginaBuscaServidores, type TipoDtc } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Rota } from '../aplicacao/rotas';
import { DadosDe } from '../compartilhado/dados-de';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api } from '../infraestrutura/api';
import { gravarCursoresNoHistorico, memoriaBusca, type Consulta, type Props, type ProtecaoEdicao } from './contexto';
import { Detalhe, type AbrirCopia } from './detalhe';
import type { AbrirDocumentoServidor } from './documentos-servidor';
import { BuscaGlobal } from './busca-global';
import type { Servidor } from '../dtc/contexto';

export type RotaCadastro = Extract<Rota, { tela: 'inicio' | 'servidores' | 'servidor' }>;

/**
 * Início, resultados da busca (`#/servidores`) e ficha (`#/servidor/{pessoaId}`), derivados da rota (fatia 6). O termo
 * e a página lida ficam só na memória da aba (`memoriaBusca`): Voltar e Avançar mostram os mesmos resultados sem
 * nova busca; depois do F5 não há termo, e a tela pede a busca de novo (P1, exceção de FR-001).
 */
export function Servidores({
  csrf,
  podeSalvar,
  rota,
  versaoBusca,
  inicio,
  onRota,
  onBuscar,
  onNovaDtc,
  onCalcularDof,
  onAbrirDocumento,
  onAbrirCopia,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
}: Props &
  ProtecaoEdicao & {
    csrf: string;
    podeSalvar: boolean;
    rota: RotaCadastro;
    /** Muda a cada busca nova pedida pelo operador (o termo vem da memória da aba). */
    versaoBusca: number;
    /** Área de trabalho do Início (fatia 8): pendências ou painel do admin e "Continuar de onde parei". */
    inicio?: ReactNode;
    onRota: (rota: Rota, modo: 'push' | 'replace') => void;
    onBuscar: (consulta: Consulta) => void;
    onNovaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
    onCalcularDof: (pessoaId: string, vinculoId: string) => void;
    /** Abre um documento da ficha pelo endereço do documento (fatias 5 e 6). */
    onAbrirDocumento?: AbrirDocumentoServidor;
    /** "Nova DOF a partir da última emitida" (fatia 7): abre o rascunho criado pela cópia da emissão. */
    onAbrirCopia?: AbrirCopia;
  }) {
  const inicial = memoriaBusca.ler();
  const [consulta, setConsulta] = useState<Consulta | null>(inicial?.consulta ?? null);
  const [pagina, setPagina] = useState<PaginaBuscaServidores | null>(inicial?.pagina ?? null);
  const [lidoEm, setLidoEm] = useState<Date | null>(inicial?.lidoEm ?? null);
  /** Pilha de cursores dos resultados (R12): "Anterior" repete a página anterior com o cursor dela. */
  const paginacao = usePaginacaoCursor(inicial?.pilha ?? [undefined]);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  /** Página guardada na memória: Voltar e Avançar não refazem a busca. */
  const lida = useRef<{ consulta: Consulta; cursor: string | undefined; versao: number } | null>(
    inicial?.pagina ? { consulta: inicial.consulta, cursor: inicial.pilha[inicial.pilha.length - 1], versao: 0 } : null,
  );
  const tituloResultados = useRef<HTMLHeadingElement>(null);
  const versaoVista = useRef(versaoBusca);
  const { cursor } = paginacao;
  const pessoaId = rota.tela === 'servidor' ? rota.pessoaId : null;
  const mostrarResultados = rota.tela === 'servidores';

  // Busca nova pedida pelo operador: o termo já está na memória da aba.
  useEffect(() => {
    if (versaoVista.current === versaoBusca) return;
    versaoVista.current = versaoBusca;
    lida.current = null;
    setConsulta(memoriaBusca.ler()?.consulta ?? null);
    setPagina(null);
    setFalha(null);
    paginacao.reiniciar();
  }, [versaoBusca, paginacao]);

  // A pilha de cursores vai para o history.state da entrada dos resultados (só identificadores).
  useEffect(() => {
    if (!mostrarResultados || !consulta) return;
    memoriaBusca.atualizar({ pilha: paginacao.pilha });
    gravarCursoresNoHistorico(paginacao.pilha);
  }, [mostrarResultados, consulta, paginacao.pilha]);

  useEffect(() => {
    // Sem termo não há busca: o Início não pede pessoas à API (FR-005, US1 cena 2).
    if (!consulta || !mostrarResultados) return;
    const guardada = lida.current;
    if (guardada && guardada.consulta === consulta && guardada.cursor === cursor && guardada.versao === versao) return;
    let ativa = true;
    const termo = consulta;
    setPagina(null);
    setFalha(null);
    async function buscar() {
      const resultado = await api.buscarServidores(termo.q, termo.tipo, cursor);
      const primeiro = resultado.itens[0];
      // Busca por CPF ou matrícula de uma única pessoa abre a ficha direto (FR-006); o vínculo só vai junto quando é o
      // único: com mais de um, a ficha pede a escolha, sem destacar nenhum (auditoria, objetivo (a)).
      const unicaPessoa =
        !!primeiro && !resultado.proximoCursor && resultado.itens.every((item) => item.pessoaId === primeiro.pessoaId);
      if (!ativa) return;
      const agora = new Date();
      lida.current = { consulta: termo, cursor, versao };
      setPagina(resultado);
      setLidoEm(agora);
      memoriaBusca.atualizar({ pagina: resultado, lidoEm: agora });
      if (!cursor && termo.tipo !== 'nome' && primeiro && unicaPessoa) {
        memoriaBusca.atualizar({ focoVinculo: primeiro.vinculoId });
        onRota(
          resultado.itens.length === 1
            ? { tela: 'servidor', pessoaId: primeiro.pessoaId, vinculo: primeiro.vinculoId }
            : { tela: 'servidor', pessoaId: primeiro.pessoaId },
          'replace',
        );
      }
    }
    buscar().catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => {
      ativa = false;
    };
  }, [consulta, cursor, versao, mostrarResultados, onErro, onRota]);

  // De volta aos resultados: mesma posição da lista e o foco na linha de onde a ficha foi aberta.
  useEffect(() => {
    if (!mostrarResultados || !pagina) return;
    const memoria = memoriaBusca.ler();
    if (!memoria || memoria.focoVinculo === null) return;
    const vinculo = memoria.focoVinculo;
    memoriaBusca.atualizar({ focoVinculo: null });
    window.scrollTo(0, memoria.rolagem);
    const origem = document.querySelector<HTMLButtonElement>(`button[data-vinculo="${vinculo}"]`);
    (origem ?? tituloResultados.current)?.focus({ preventScroll: true });
  }, [mostrarResultados, pagina]);

  /** Protege a edição antes de trocar a página dos resultados. */
  const trocarContexto = (acao: () => void) => {
    if (confirmarSaida()) {
      onPendente(false);
      acao();
    }
  };

  if (pessoaId) {
    const memoria = memoriaBusca.ler();
    return (
      <Detalhe
        key={pessoaId}
        pessoaId={pessoaId}
        vinculoInicial={rota.tela === 'servidor' ? (rota.vinculo ?? null) : null}
        {...(rota.tela === 'servidor' && rota.aba ? { aba: rota.aba } : {})}
        csrf={csrf}
        podeSalvar={podeSalvar}
        onAba={(aba) => {
          if (rota.tela !== 'servidor') return;
          // Resumo é a aba padrão: o endereço fica sem o parâmetro.
          const { aba: _anterior, ...semAba } = rota;
          onRota(aba === 'resumo' ? semAba : { ...semAba, aba }, 'replace');
        }}
        {...(onAbrirCopia ? { onAbrirCopia } : {})}
        onFechar={() => onRota({ tela: 'inicio' }, 'push')}
        onVinculo={(vinculo) => {
          if (rota.tela !== 'servidor') return;
          const { vinculo: _anterior, ...semVinculo } = rota;
          onRota(vinculo ? { ...semVinculo, vinculo } : semVinculo, 'replace');
        }}
        onCalcularDof={(vinculoId) => onCalcularDof(pessoaId, vinculoId)}
        {...(memoria?.pagina ? { onVoltarResultados: () => onRota({ tela: 'servidores' }, 'push') } : {})}
        onNovaDtc={onNovaDtc}
        {...(onAbrirDocumento ? { onAbrirDocumento } : {})}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
        confirmarSaida={confirmarSaida}
      />
    );
  }

  const temBusca = mostrarResultados && consulta !== null;
  /** O termo vem da memória da aba, que já tem a busca nova quando `versaoBusca` muda. */
  const termoAtual = mostrarResultados ? memoriaBusca.ler()?.consulta : undefined;
  return (
    <section aria-labelledby="busca-titulo">
      <h2 id="busca-titulo">{mostrarResultados ? 'Resultados da busca' : 'Início'}</h2>
      <BuscaGlobal
        key={`busca-${versaoBusca}-${rota.tela}`}
        inicio
        focar={!mostrarResultados}
        onBuscar={onBuscar}
        onErro={onErro}
        termoInicial={termoAtual ? (termoAtual.termo ?? termoAtual.q) : undefined}
      />
      {!mostrarResultados && (
        <p className="estado-vazio">Busque por nome, CPF ou matrícula no campo acima ou no topo da tela.</p>
      )}
      {!mostrarResultados && inicio}
      {mostrarResultados && !consulta && (
        <EstadoConteudo
          tipo="vazio"
          texto="Faça a busca de novo."
          proximo="Por segurança, o termo da busca fica só nesta aba e não volta depois de recarregar a página."
        />
      )}
      {temBusca && (
        <p>
          Os resultados são locais: uma linha por pessoa, com os vínculos (matrícula e número do vínculo) como
          etiquetas.
        </p>
      )}
      <p className="aviso">Dados pessoais completos para atividades autorizadas do setor. O acesso é auditado.</p>
      {temBusca &&
        (falha !== null ? (
          <EstadoConteudo
            tipo="erro"
            titulo="Não foi possível buscar os servidores."
            detalhe={falha}
            onTentarDeNovo={() => {
              onLimpar();
              setVersao((atual) => atual + 1);
            }}
          />
        ) : !pagina ? (
          <EstadoConteudo tipo="carregando" texto="Buscando servidores..." />
        ) : (
          <>
            <div className="ficha-cabecalho">
              <h3 ref={tituloResultados} tabIndex={-1}>
                Resultados
              </h3>
              {lidoEm && <DadosDe momento={lidoEm} />}
            </div>
            <div className="acoes">
              <button type="button" className="secundario" onClick={() => setVersao((atual) => atual + 1)}>
                Atualizar resultados
              </button>
            </div>
            {pagina.itens.length === 0 ? (
              <EstadoConteudo
                tipo="vazio"
                texto="Nenhum vínculo encontrado para este termo."
                proximo="Confira o termo ou busque por CPF ou matrícula."
              />
            ) : (
              (() => {
                const grupos = agruparPorPessoa(pagina.itens);
                return (
                  <>
                    <p className="nota-tabela">
                      {grupos.length === 1 ? '1 pessoa' : `${grupos.length} pessoas`} nesta página (
                      {pagina.itens.length === 1 ? '1 vínculo' : `${pagina.itens.length} vínculos`}). Escolha o vínculo
                      para abrir a ficha.
                    </p>
                    <div className="tabela">
                      <table className="tabela-resultados">
                        <thead>
                          <tr>
                            <th scope="col">Nome</th>
                            <th scope="col">CPF</th>
                            <th scope="col">Vínculos</th>
                          </tr>
                        </thead>
                        <tbody>
                          {grupos.map((grupo) => (
                            <tr key={grupo.pessoaId}>
                              <td>{grupo.nome}</td>
                              <td className="nowrap">{grupo.cpfMascarado}</td>
                              <td>
                                <ul className="etiquetas-vinculo">
                                  {grupo.vinculos.map((item) => (
                                    <li key={item.vinculoId}>
                                      <button
                                        type="button"
                                        className="secundario etiqueta-vinculo"
                                        data-vinculo={item.vinculoId}
                                        onClick={() =>
                                          trocarContexto(() => {
                                            onLimpar();
                                            memoriaBusca.atualizar({
                                              focoVinculo: item.vinculoId,
                                              rolagem: window.scrollY,
                                            });
                                            onRota(
                                              { tela: 'servidor', pessoaId: item.pessoaId, vinculo: item.vinculoId },
                                              'push',
                                            );
                                          })
                                        }
                                      >
                                        <span className="sr-only">{`Abrir ficha de ${item.nome}, matrícula ${item.matricula}, vínculo ${item.numeroVinculo}: `}</span>
                                        <span className="nowrap">{`${item.matricula} · vínculo ${item.numeroVinculo}`}</span>
                                        {` · ${item.cargo} · ${item.situacao}`}
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()
            )}
            {(pagina.itens.length > 0 || paginacao.indice > 0) && (
              <Paginacao
                rotulo="Páginas de resultados"
                indice={paginacao.indice}
                tamanho={50}
                quantidade={pagina.itens.length}
                temProxima={Boolean(pagina.proximoCursor)}
                onAnterior={() => trocarContexto(() => paginacao.voltar())}
                onProxima={() =>
                  trocarContexto(() => {
                    if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
                  })
                }
              />
            )}
          </>
        ))}
    </section>
  );
}

type ItemBusca = PaginaBuscaServidores['itens'][number];

/** Agrupa as linhas da busca (uma por vínculo) por pessoa, na ordem em que a API as devolveu (FR-006). */
function agruparPorPessoa(itens: ReadonlyArray<ItemBusca>) {
  const grupos: Array<{ pessoaId: string; nome: string; cpfMascarado: string; vinculos: ItemBusca[] }> = [];
  for (const item of itens) {
    const grupo = grupos.find((atual) => atual.pessoaId === item.pessoaId);
    if (grupo) grupo.vinculos.push(item);
    else grupos.push({ pessoaId: item.pessoaId, nome: item.nome, cpfMascarado: item.cpfMascarado, vinculos: [item] });
  }
  return grupos;
}
