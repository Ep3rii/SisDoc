// Tela da importação única (spec 000-baseline, US4): envia o arquivo no layout do SisDoc, mostra a
// conferência, grava a importação e permite desfazer. Sem campo de origem; nada é corrigido.
// Glossário (spec 002 FR-033): carga → importação; pacote → arquivo; tabela → planilha; validar → conferir;
// rejeitada → não gravada; divergente → para conferir; carga completa → conferir ausências.
import {
  cargaResumoSchema,
  ocorrenciaCargaSchema,
  relatorioCargaSchema,
  TABELAS_CARGA,
  type CargaResumo,
  type OcorrenciaCarga,
  type RelatorioCarga,
  type TabelaCarga,
} from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Abas } from '../compartilhado/abas';
import { useConfirmacao, type ItemResumo } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, falhaDaLista, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { useFocoAposRecarga } from '../compartilhado/foco-apos-recarga';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { dataTabela } from '../compartilhado/datas-tabela';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { enviarBruto, ErroApi, jsonDaResposta, requisitar, validar } from '../infraestrutura/api';

const LIMITE_BYTES = 64 * 1024 * 1024;

const nomesTabela: Record<TabelaCarga, string> = {
  pessoa: 'Pessoas',
  matricula: 'Matrículas',
  vinculo: 'Vínculos',
  dependente: 'Dependentes',
  historico_funcional: 'Histórico funcional',
  historico_financeiro: 'Histórico financeiro',
};

/** Nome da ocorrência; a ausência depende do canal: a atualização automática não tem arquivo. */
function nomeOcorrencia(tipo: OcorrenciaCarga['tipo'], canal: CargaResumo['canal']): string {
  if (tipo === 'rejeitada') return 'Não gravada';
  if (tipo === 'divergente') return 'Para conferir';
  return canal === 'api' ? 'Ausente na origem (conferir ausências)' : 'Ausente do arquivo (conferir ausências)';
}

const nomesSituacao: Record<CargaResumo['situacao'], string> = {
  validada: 'Conferida',
  gravada: 'Gravada',
  falhou: 'Falhou',
  desfeita: 'Desfeita',
};

const nomesCanal: Record<CargaResumo['canal'], string> = { arquivo: 'Arquivo', api: 'Atualização automática' };
/** Modo pelo canal: a importação de arquivo aplica "só o arquivo"; a atualização automática traz "só as alterações". */
function nomeModo(modo: CargaResumo['modo'], canal: CargaResumo['canal']): string {
  if (modo === 'completa') return 'Conferir ausências';
  return canal === 'api' ? 'Só as alterações' : 'Só o arquivo';
}

const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
type RespostaCarga = z.infer<typeof respostaCargaSchema>;
const paginaCargasSchema = z.strictObject({ itens: z.array(cargaResumoSchema), proximoCursor: z.string().nullable() });
const abasSchema = z.array(z.string().min(1).max(200)).min(1);

/** Totais por planilha somados, para o resumo das confirmações (FR-031). */
function totais(contagens: RelatorioCarga['contagens']) {
  return Object.values(contagens).reduce(
    (soma, c) => ({
      incluir: soma.incluir + (c?.incluir ?? 0),
      alterar: soma.alterar + (c?.alterar ?? 0),
      rejeitadas: soma.rejeitadas + (c?.rejeitadas ?? 0),
      divergentes: soma.divergentes + (c?.divergentes ?? 0),
    }),
    { incluir: 0, alterar: 0, rejeitadas: 0, divergentes: 0 },
  );
}

function Relatorio({ relatorio, gravado }: { relatorio: RelatorioCarga; gravado: boolean }) {
  const tabelas = TABELAS_CARGA.filter((tabela) => relatorio.contagens[tabela]);
  const total = relatorio.ocorrencias.length + relatorio.ocorrenciasOmitidas;
  return (
    <div className="painel relatorio-importacao" role="status">
      <h3>{gravado ? 'Importação gravada' : 'Conferência concluída — nada foi gravado'}</h3>
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th scope="col">Planilha</th>
              <th scope="col">Linhas</th>
              <th scope="col">Incluir</th>
              <th scope="col">Alterar</th>
              <th scope="col">Inalteradas</th>
              <th scope="col">Não gravadas</th>
              <th scope="col">Para conferir</th>
            </tr>
          </thead>
          <tbody>
            {tabelas.map((tabela) => {
              const c = relatorio.contagens[tabela]!;
              return (
                <tr key={tabela}>
                  <th scope="row">{nomesTabela[tabela]}</th>
                  <td>{c.linhas}</td>
                  <td>{c.incluir}</td>
                  <td>{c.alterar}</td>
                  <td>{c.inalteradas}</td>
                  <td>{c.rejeitadas}</td>
                  <td>{c.divergentes}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!relatorio.podeGravar && (
        <p className="aviso">Nada a incluir ou alterar: o cadastro já está igual a este arquivo.</p>
      )}
      {total > 0 && (
        <details open={total <= 20}>
          <summary>{total} ocorrência(s) para conferir no sistema de origem</summary>
          <Ocorrencias itens={relatorio.ocorrencias} canal={relatorio.canal} />
          {relatorio.ocorrenciasOmitidas > 0 && (
            <p>
              Mais {relatorio.ocorrenciasOmitidas} ocorrência(s) fora desta prévia; após gravar, todas ficam na
              importação.
            </p>
          )}
        </details>
      )}
    </div>
  );
}

function Ocorrencias({ itens, canal }: { itens: readonly OcorrenciaCarga[]; canal: CargaResumo['canal'] }) {
  return (
    <div className="tabela">
      <table>
        <thead>
          <tr>
            <th scope="col">Planilha</th>
            <th scope="col">Linha</th>
            <th scope="col">Tipo</th>
            <th scope="col">Motivo</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((item, indice) => (
            <tr key={indice}>
              <td>{nomesTabela[item.tabela]}</td>
              <td>{item.posicao ?? '—'}</td>
              <td>{nomeOcorrencia(item.tipo, canal)}</td>
              <td>{item.motivo}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Realizadas({
  csrf,
  versao,
  onErro,
  onMensagem,
  onAlterada,
}: {
  csrf: string;
  versao: number;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
  onAlterada: () => void;
}) {
  const [pagina, setPagina] = useState<z.infer<typeof paginaCargasSchema> | null>(null);
  const paginacao = usePaginacaoCursor();
  const [falha, setFalha] = useState<string | null>(null);
  const [detalhe, setDetalhe] = useState<{ id: string; canal: CargaResumo['canal']; itens: OcorrenciaCarga[] } | null>(
    null,
  );
  const [ocupado, setOcupado] = useState(false);
  const confirmar = useConfirmacao();
  const { cursor } = paginacao;
  const tabela = useRef<HTMLDivElement>(null);
  const atualizarLista = useRef<HTMLButtonElement>(null);
  /** Desfeita a importação, a lista é relida e o botão "Desfazer" some: o foco vai à lista (ou a "Atualizar lista"). */
  const focarListaAposRecarga = useFocoAposRecarga(pagina !== null, () => tabela.current ?? atualizarLista.current);
  useEffect(() => {
    let ativa = true;
    setFalha(null);
    setPagina(null);
    const consulta = new URLSearchParams({ limite: '20', ...(cursor ? { cursor } : {}) });
    // Sessão expirada segue o tratamento global (volta ao login); as demais falhas ficam só no painel.
    requisitar(`admin/cargas?${consulta}`)
      .then((dados) => {
        if (ativa) setPagina(validar(paginaCargasSchema, dados));
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [cursor, versao, onErro]);

  async function verOcorrencias(id: string, canal: CargaResumo['canal']) {
    try {
      setDetalhe({
        id,
        canal,
        itens: validar(z.array(ocorrenciaCargaSchema), await requisitar(`admin/cargas/${id}/ocorrencias`)),
      });
    } catch (erro) {
      onErro(erro);
    }
  }

  async function desfazer(carga: CargaResumo) {
    const soma = totais(carga.contagens);
    if (
      !(await confirmar({
        titulo: 'Desfazer importação',
        rotuloAcao: 'Desfazer importação',
        perigo: true,
        descricao: 'Os registros incluídos por esta importação são removidos e os alterados voltam ao valor anterior.',
        resumo: [
          ['Início', dataTabela(carga.iniciadaEm)],
          ['Canal', nomesCanal[carga.canal]],
          ['Modo', nomeModo(carga.modo, carga.canal)],
          ['Responsável', carga.usuario ?? 'Não identificado'],
          ['Incluídos', soma.incluir],
          ['Alterados', soma.alterar],
        ],
      }))
    )
      return;
    setOcupado(true);
    try {
      await requisitar(`admin/cargas/${carga.id}/desfazer`, 'POST', undefined, csrf);
      onMensagem('Importação desfeita.');
      focarListaAposRecarga();
      onAlterada();
    } catch (erro) {
      onErro(erro);
    } finally {
      setOcupado(false);
    }
  }

  // A falha não pode esconder a nova tentativa: o alerta vem sempre com "Tentar de novo" (FR-030).
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar as importações."
        detalhe={falha}
        recorrer={RECORRER_ADMIN}
        onTentarDeNovo={onAlterada}
      />
    );
  if (!pagina) return <EstadoConteudo tipo="carregando" texto="Carregando importações..." />;
  return (
    <>
      <div className="acoes">
        <button type="button" ref={atualizarLista} className="secundario" onClick={onAlterada}>
          Atualizar lista
        </button>
      </div>
      {pagina.itens.length === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhuma importação registrada."
          proximo="As importações gravadas por arquivo ou pela atualização automática aparecem aqui."
        />
      ) : (
        <div className="tabela" ref={tabela} role="region" aria-label="Importações realizadas" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Início</th>
                <th scope="col">Canal</th>
                <th scope="col">Modo</th>
                <th scope="col">Situação</th>
                <th scope="col">Responsável</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {pagina.itens.map((carga) => (
                <tr key={carga.id}>
                  <td>{dataTabela(carga.iniciadaEm)}</td>
                  <td>{nomesCanal[carga.canal]}</td>
                  <td>{nomeModo(carga.modo, carga.canal)}</td>
                  <td>
                    {nomesSituacao[carga.situacao]}
                    {carga.desfeitaEm && ` em ${dataTabela(carga.desfeitaEm)}`}
                  </td>
                  <td>{carga.usuario}</td>
                  <td className="acoes">
                    <button
                      type="button"
                      className="secundario"
                      onClick={() => void verOcorrencias(carga.id, carga.canal)}
                    >
                      Ocorrências
                    </button>
                    {carga.podeDesfazer && (
                      <button
                        type="button"
                        className="secundario"
                        disabled={ocupado}
                        onClick={() => void desfazer(carga)}
                      >
                        Desfazer
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(pagina.itens.length > 0 || paginacao.indice > 0) && (
        <Paginacao
          rotulo="Páginas de importações"
          indice={paginacao.indice}
          tamanho={20}
          quantidade={pagina.itens.length}
          temProxima={Boolean(pagina.proximoCursor)}
          onAnterior={paginacao.voltar}
          onProxima={() => {
            if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
          }}
        />
      )}
      {detalhe && (
        <div className="painel">
          <h3>Ocorrências da importação {detalhe.id.slice(0, 8)}</h3>
          {detalhe.itens.length === 0 ? (
            <p>Nenhuma ocorrência.</p>
          ) : (
            <Ocorrencias itens={detalhe.itens} canal={detalhe.canal} />
          )}
        </div>
      )}
    </>
  );
}

export function ImportacaoAdmin({
  csrf,
  aba: abaRota = 'importar',
  onAba,
  onErro,
  onMensagem,
}: {
  csrf: string;
  /** Aba do endereço (fatia 6): `#/dados/importar` ou `#/dados/importacoes`. */
  aba?: 'importar' | 'realizadas';
  /** Troca de aba pelo operador: o endereço muda por replaceState, sem remontar a tela. */
  onAba?: (aba: 'importar' | 'realizadas') => void;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [tabela, setTabela] = useState<TabelaCarga | ''>('');
  const [completa, setCompleta] = useState(false);
  const [abas, setAbas] = useState<string[] | null>(null);
  const [abaArquivo, setAbaArquivo] = useState('');
  const [relatorio, setRelatorio] = useState<RespostaCarga | null>(null);
  const [gravado, setGravado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [aba, setAbaLocal] = useState<string>(abaRota);
  // Voltar e Avançar entre as duas abas trocam a aba sem remontar a tela.
  useEffect(() => {
    setAbaLocal(abaRota);
  }, [abaRota]);
  const setAba = (destino: string) => {
    setAbaLocal(destino);
    if (destino === 'importar' || destino === 'realizadas') onAba?.(destino);
  };
  const confirmar = useConfirmacao();

  const xlsx = arquivo?.name.toLowerCase().endsWith('.xlsx') ?? false;
  const zip = arquivo?.name.toLowerCase().endsWith('.zip') ?? false;
  const precisaTabela = !!arquivo && !zip && !(xlsx && !tabela);
  /** Motivos dos botões desabilitados, ao lado deles (FR-032); nada durante o processamento. */
  const motivoConferir = enviando
    ? null
    : !arquivo
      ? 'Escolha o arquivo.'
      : precisaTabela && !tabela && !xlsx
        ? 'Escolha a planilha do arquivo.'
        : null;
  const motivoGravar =
    enviando || motivoConferir
      ? null
      : !relatorio
        ? 'Confira o arquivo antes de gravar.'
        : gravado
          ? 'Esta importação já foi gravada.'
          : !relatorio.podeGravar
            ? 'A conferência impede a gravação; veja o relatório.'
            : null;
  const limpar = () => {
    setRelatorio(null);
    setGravado(false);
  };

  async function consultarAbas() {
    if (!arquivo) return;
    setEnviando(true);
    try {
      const resposta = await enviarBruto(
        'admin/cargas/abas',
        csrf,
        arquivo,
        'application/octet-stream',
        'Não foi possível consultar as abas.',
      );
      const nomes = validar(abasSchema, await jsonDaResposta(resposta));
      setAbas(nomes);
      setAbaArquivo(nomes[0]);
      limpar();
    } catch (erro) {
      onErro(erro);
    } finally {
      setEnviando(false);
    }
  }

  async function processar(modo: 'validar' | 'gravar') {
    if (!arquivo) return;
    if (arquivo.size > LIMITE_BYTES) {
      onErro(new ErroApi(413, 'O arquivo excede o limite de 64 MB.'));
      return;
    }
    if (!zip && !xlsx && !tabela) {
      onErro(new ErroApi(400, 'Escolha a planilha deste arquivo CSV.'));
      return;
    }
    if (modo === 'gravar' && relatorio) {
      const soma = totais(relatorio.contagens);
      const resumo: ItemResumo[] = [
        ['Arquivo', arquivo.name],
        ['Modo', completa ? 'Conferir ausências' : 'Só o arquivo'],
        ['Incluir', soma.incluir],
        ['Alterar', soma.alterar],
        ['Não gravadas', soma.rejeitadas],
        ['Para conferir', soma.divergentes],
      ];
      if (
        !(await confirmar({
          titulo: 'Gravar importação',
          rotuloAcao: 'Gravar importação',
          resumo,
          descricao:
            'Os dados conferidos são aplicados ao cadastro. A importação pode ser desfeita depois em Importações realizadas.',
        }))
      )
        return;
    }
    const consulta = new URLSearchParams({ modo, modoCarga: completa ? 'completa' : 'incremental' });
    if (tabela) consulta.set('tabela', tabela);
    if (tabela && abaArquivo) consulta.set('aba', abaArquivo);
    if (modo === 'gravar' && relatorio) consulta.set('validacao', relatorio.hashPacote);
    setEnviando(true);
    try {
      const resposta = await enviarBruto(
        `admin/cargas?${consulta}`,
        csrf,
        arquivo,
        'application/octet-stream',
        'Não foi possível processar o arquivo.',
      );
      const resultado = validar(respostaCargaSchema, await jsonDaResposta(resposta));
      setRelatorio(resultado);
      setGravado(modo === 'gravar' && resultado.cargaId !== null);
      if (modo === 'gravar') {
        onMensagem(resultado.cargaId ? 'Importação gravada.' : 'Nada a gravar: o cadastro já está igual ao arquivo.');
        setVersao((atual) => atual + 1);
      }
    } catch (erro) {
      onErro(erro);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section aria-labelledby="importacao-titulo">
      <h2 id="importacao-titulo">Importar planilhas</h2>
      <p>
        Envie o arquivo no layout do SisDoc: uma planilha XLSX com uma aba por tipo de dado, um ZIP com um arquivo por
        planilha (<code>pessoa.csv</code>, <code>vinculo.csv</code>…) ou um único CSV/XLSX de uma planilha.
      </p>
      <p className="aviso">
        O sistema não corrige dados: linhas inválidas não são gravadas, com o motivo, e a correção acontece no sistema
        de origem.
      </p>
      <Abas
        atual={aba}
        onSelecionar={setAba}
        rotulo="Importação"
        itens={[
          {
            id: 'importar',
            titulo: 'Importar',
            conteudo: (
              <div className="painel fluxo-importacao">
                <form
                  className="formulario-importacao"
                  onSubmit={(evento) => {
                    evento.preventDefault();
                    void processar('validar');
                  }}
                >
                  <fieldset className="etapa-formulario">
                    <legend>1. Arquivo</legend>
                    <div className="grade-formulario campos-importacao">
                      <label>
                        Arquivo CSV, XLSX ou ZIP
                        <input
                          type="file"
                          required
                          accept=".csv,.xlsx,.zip,text/csv,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          onChange={(evento) => {
                            setArquivo(evento.target.files?.[0] ?? null);
                            setAbas(null);
                            setAbaArquivo('');
                            limpar();
                          }}
                        />
                      </label>
                      {!zip && (
                        <label>
                          Planilha do arquivo{xlsx ? ' (vazio = uma aba por planilha)' : ''}
                          <select
                            value={tabela}
                            onChange={(e) => {
                              setTabela(e.target.value as TabelaCarga | '');
                              limpar();
                            }}
                          >
                            <option value="">{xlsx ? 'Arquivo com uma aba por planilha' : 'Escolha a planilha'}</option>
                            {TABELAS_CARGA.map((item) => (
                              <option key={item} value={item}>
                                {nomesTabela[item]}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="marcador">
                        <input
                          type="checkbox"
                          checked={completa}
                          onChange={(e) => {
                            setCompleta(e.target.checked);
                            limpar();
                          }}
                        />
                        Conferir ausências (registros do cadastro ausentes do arquivo viram ocorrência para conferir;
                        nada é apagado)
                      </label>
                    </div>
                  </fieldset>
                  {xlsx && tabela && (
                    <fieldset className="etapa-formulario">
                      <legend>2. Aba do XLSX</legend>
                      <div className="grade-formulario campos-importacao">
                        <button
                          type="button"
                          className="secundario"
                          disabled={enviando}
                          onClick={() => void consultarAbas()}
                        >
                          Consultar abas do arquivo
                        </button>
                        <label>
                          Aba a importar
                          <select
                            disabled={enviando || !abas}
                            value={abaArquivo}
                            onChange={(e) => {
                              setAbaArquivo(e.target.value);
                              limpar();
                            }}
                          >
                            <option value="">Primeira aba</option>
                            {abas?.map((nome) => (
                              <option key={nome} value={nome}>
                                {nome}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </fieldset>
                  )}
                  <details className="grupo-formulario orientacao-formato">
                    <summary>Requisitos de formato</summary>
                    <p>
                      Cabeçalho com os nomes das colunas do dicionário de dados; datas AAAA-MM-DD; valores com ponto
                      decimal; CPF com 11 dígitos. Modelos em <code>referencias/modelos-importacao</code>. Limite de 64
                      MB.
                    </p>
                  </details>
                  <div className="acoes importacao-acoes">
                    <button
                      type="submit"
                      disabled={enviando || !arquivo || (precisaTabela && !tabela && !xlsx)}
                      aria-describedby={motivoConferir ? 'motivo-conferir-arquivo' : undefined}
                    >
                      {enviando ? 'Processando...' : 'Conferir arquivo'}
                    </button>
                    <MotivoBloqueio id="motivo-conferir-arquivo" motivo={motivoConferir} />
                    <button
                      type="button"
                      className="secundario"
                      disabled={enviando || !relatorio || gravado || !relatorio.podeGravar}
                      aria-describedby={motivoGravar ? 'motivo-gravar-importacao' : undefined}
                      onClick={() => void processar('gravar')}
                    >
                      Gravar importação
                    </button>
                    <MotivoBloqueio id="motivo-gravar-importacao" motivo={motivoGravar} />
                  </div>
                </form>
                {relatorio && <Relatorio relatorio={relatorio} gravado={gravado} />}
              </div>
            ),
          },
          {
            id: 'realizadas',
            titulo: 'Importações realizadas',
            conteudo: (
              <Realizadas
                csrf={csrf}
                versao={versao}
                onErro={onErro}
                onMensagem={onMensagem}
                onAlterada={() => setVersao((atual) => atual + 1)}
              />
            ),
          },
        ]}
      />
    </section>
  );
}
