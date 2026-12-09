import { mascararCpf, ROTULOS_DTC, type FichaServidor, type TipoDtc, type VinculoServidor } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AbaFicha } from '../aplicacao/rotas';
import { Abas } from '../compartilhado/abas';
import { dataTabela } from '../compartilhado/datas-tabela';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import type { Servidor } from '../dtc/contexto';
import { api, ErroApi } from '../infraestrutura/api';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { DadosDe } from '../compartilhado/dados-de';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import type { Props, ProtecaoEdicao } from './contexto';
import { DocumentosDaPessoa, type AbrirDocumentoServidor } from './documentos-servidor';
import { CadastroCompleto, HistoricoFinanceiro, HistoricoFuncional } from './referencias';

type VinculoComMatricula = VinculoServidor & { matricula: string };

/** Mensagem própria para servidor sem vínculo, em vez de listas e seletores vazios. */
const SEM_VINCULO =
  'Este servidor não tem vínculo cadastrado; não é possível calcular DOF nem preparar DTC. Avise o responsável pela importação.';
const ESCOLHA_VINCULO = 'Escolha o vínculo.';
const TIPOS_DTC = ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const;
/** Abas da ficha (FR-007), na ordem da spec; o id é o valor de `aba` no endereço (contracts/rotas-web.md §2). */
const ABAS: ReadonlyArray<readonly [AbaFicha, string]> = [
  ['resumo', 'Resumo'],
  ['funcional', 'Histórico funcional'],
  ['financeiro', 'Histórico financeiro'],
  ['dependentes', 'Dependentes'],
  ['documentos', 'Documentos'],
];
/** Páginas de "Documentos deste servidor" lidas, no máximo, para achar a última DOF emitida do vínculo. */
const PAGINAS_DOCUMENTOS = 10;

/** CPF do dependente parcialmente mascarado (D8), como o do titular na faixa; o completo fica no cadastro de origem. */
function cpfParcial(cpf: string): string {
  try {
    return mascararCpf(cpf);
  } catch {
    return 'CPF em formato inesperado';
  }
}

/** Cópia aberta pela aplicação: o rascunho criado abre direto, com o aviso da emissão de origem. */
export type AbrirCopia = (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string) => void;

/**
 * Ficha da pessoa (fatia 7; FR-007): faixa fixa com nome, CPF mascarado (D8), seletor de vínculo, "Nova DOF",
 * "Nova DTC ▾" e "Nova DOF a partir da última emitida"; abas Resumo, Histórico funcional, Histórico financeiro,
 * Dependentes e Documentos. A aba e o vínculo vão ao endereço por replaceState (`onAba`, `onVinculo`), sem recarregar a
 * ficha. Cada aba só lê a API quando é exibida: a primeira abertura monta o painel, e um histórico oculto guarda o vínculo com
 * que foi mostrado, relendo o novo só quando volta a ser exibido. O cadastro completo só é lido com o bloco aberto, no
 * vínculo escolhido (princípio VII).
 */
export function Detalhe({
  pessoaId,
  vinculoInicial,
  aba,
  csrf,
  podeSalvar,
  onFechar,
  onVoltarResultados,
  onNovaDtc,
  onCalcularDof,
  onVinculo,
  onAba,
  onAbrirDocumento,
  onAbrirCopia,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
}: Props &
  ProtecaoEdicao & {
    pessoaId: string;
    /** Vínculo do endereço (fatia 6): escolhido ao abrir a ficha; depois, as trocas voltam ao endereço por `onVinculo`. */
    vinculoInicial: string | null;
    /** Aba do endereço (fatia 7); sem ela, Resumo. */
    aba?: AbaFicha;
    csrf: string;
    podeSalvar: boolean;
    onFechar: () => void;
    onNovaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
    /** "Nova DOF" abre a DOF nova pelo endereço próprio (`#/dofs/nova?vinculo=`, fatia 6). */
    onCalcularDof: (vinculoId: string) => void;
    /** Troca do vínculo escolhido: o endereço guarda o vínculo por replaceState, sem recarregar a ficha. */
    onVinculo: (vinculoId: string | null) => void;
    /** Troca de aba: o endereço guarda a aba por replaceState, sem remontar a tela. */
    onAba: (aba: AbaFicha) => void;
    /** Volta à lista de resultados guardada em memória, sem refazer a busca. */
    onVoltarResultados?: () => void;
    /** Abre um documento de "Documentos deste servidor" na lista do grupo (fatia 5). */
    onAbrirDocumento?: AbrirDocumentoServidor;
    /** Abre o rascunho criado por "a partir da última emitida" (fatia 7). */
    onAbrirCopia?: AbrirCopia;
  }) {
  const [detalhe, setDetalhe] = useState<FichaServidor | null>(null);
  const [vinculo, setVinculo] = useState('');
  /** Só o vínculo de quando a ficha abriu: as trocas seguintes não recarregam a ficha. */
  const vinculoAoAbrir = useRef(vinculoInicial);
  const [falha, setFalha] = useState<string | null>(null);
  const [lidoEm, setLidoEm] = useState<Date | null>(null);
  const [versao, setVersao] = useState(0);
  const [escolhendoTipo, setEscolhendoTipo] = useState(false);
  const botaoNovaDtc = useRef<HTMLButtonElement>(null);
  const [copiando, setCopiando] = useState(false);
  const [avisoCopia, setAvisoCopia] = useState('');
  const [cadastroAberto, setCadastroAberto] = useState(false);
  /** Vínculo com que cada histórico foi exibido: a aba oculta não acompanha a troca na faixa (nenhuma leitura auditada que o operador não vê). */
  const vinculoDaAba = useRef<Partial<Record<AbaFicha, string>>>({});
  /**
   * Vínculo da leitura do cadastro completo aberto. O cadastro é da pessoa: a troca de vínculo com o bloco aberto não relê;
   * recolhido, o bloco desmonta e a próxima abertura lê de novo (consulta auditada pedida pelo operador).
   */
  const vinculoCadastro = useRef<string | null>(null);
  const ativa = useRef(true);
  const confirmar = useConfirmacao();
  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);
  // Esc fecha o seletor do tipo da nova DTC e devolve o foco ao botão que o abriu (o padrão que a lista usava até a fatia 12).
  useEffect(() => {
    if (!escolhendoTipo) return undefined;
    function tecla(evento: KeyboardEvent) {
      if (evento.key !== 'Escape') return;
      // Só com o foco no grupo ou no próprio botão: Esc em outro campo (o seletor de vínculo) mantém o comportamento nativo.
      const ativo = document.activeElement;
      if (!(ativo instanceof Element) || !(ativo === botaoNovaDtc.current || ativo.closest('#tipos-nova-dtc-ficha')))
        return;
      setEscolhendoTipo(false);
      botaoNovaDtc.current?.focus();
    }
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [escolhendoTipo]);
  const trocarContexto = (acao: () => void) => {
    if (confirmarSaida()) {
      onPendente(false);
      acao();
    }
  };
  useEffect(() => {
    let corrente = true;
    setDetalhe(null);
    setFalha(null);
    api
      .fichaServidor(pessoaId)
      .then((ficha) => {
        if (!corrente) return;
        const vinculos = ficha.matriculas.flatMap((m) => m.vinculos);
        // Só o vínculo pedido (etiqueta, endereço) ou o único: com mais de um, a ficha pede a escolha (auditoria, objetivo (a)).
        const selecionado =
          vinculos.find((item) => item.id === vinculoAoAbrir.current) ??
          (vinculos.length === 1 ? vinculos[0] : undefined);
        setVinculo(selecionado?.id ?? '');
        setDetalhe(ficha);
        setLidoEm(new Date());
      })
      .catch((erro: unknown) => {
        if (corrente) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      corrente = false;
    };
  }, [pessoaId, versao, onErro]);

  const vinculos: VinculoComMatricula[] =
    detalhe?.matriculas.flatMap((m) => m.vinculos.map((v) => ({ ...v, matricula: m.matricula }))) ?? [];
  const ativo = vinculos.find((item) => item.id === vinculo);
  const motivo = vinculos.length > 0 && !ativo ? ESCOLHA_VINCULO : null;
  const rotulo = (v: VinculoComMatricula) => `Matrícula ${v.matricula} — vínculo ${v.numeroVinculo} — ${v.cargo}`;
  const abaAtual: AbaFicha = aba ?? 'resumo';
  // Só a aba exibida acompanha o vínculo da faixa; sem vínculo escolhido, ela pede a escolha (e desmonta o histórico).
  if (ativo) vinculoDaAba.current[abaAtual] = ativo.id;
  else delete vinculoDaAba.current[abaAtual];
  if (!cadastroAberto) vinculoCadastro.current = null;
  else if (vinculoCadastro.current === null && ativo && abaAtual === 'resumo') vinculoCadastro.current = ativo.id;

  function escolherVinculo(id: string) {
    trocarContexto(() => {
      setVinculo(id);
      setAvisoCopia('');
      setEscolhendoTipo(false);
      onVinculo(id || null);
    });
  }

  /**
   * "Nova DOF a partir da última emitida" (auditoria R3): procura, só quando pedido, a DOF emitida mais recente do
   * vínculo ativo entre os documentos que esta sessão vê, confirma com o resumo e cria o rascunho pela cópia da emissão
   * (`POST /documentos/:id/copia`, sem mudança de API). A emissão original não muda.
   */
  async function copiarUltima() {
    if (!ativo || !onAbrirCopia || copiando || !confirmarSaida()) return;
    onLimpar();
    setAvisoCopia('');
    setCopiando(true);
    try {
      type ItemDocumento = Awaited<ReturnType<typeof api.documentosServidor>>['itens'][number];
      const emitidas: ItemDocumento[] = [];
      let cursor: string | undefined;
      for (let pagina = 0; pagina < PAGINAS_DOCUMENTOS; pagina += 1) {
        const lida = await api.documentosServidor(pessoaId, cursor);
        emitidas.push(
          ...lida.itens.filter(
            (item) =>
              item.tipo === 'DOF' &&
              item.situacao === 'emitido' &&
              item.vinculoId === ativo.id &&
              item.numero &&
              item.emissaoId,
          ),
        );
        if (!lida.proximoCursor) break;
        cursor = lida.proximoCursor;
      }
      const ultima = emitidas.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))[0];
      if (!ativa.current) return;
      if (!ultima?.numero || !ultima.emissaoId) {
        setAvisoCopia('Nenhuma DOF emitida deste vínculo para copiar. Use "Nova DOF".');
        return;
      }
      const { numero, emissaoId } = ultima;
      if (
        !(await confirmar({
          titulo: 'Copiar como rascunho',
          rotuloAcao: 'Criar rascunho',
          descricao:
            'Cria um rascunho novo com os dados da última DOF emitida deste vínculo. A emissão original não é alterada.',
          resumo: [
            ['Documento', 'DOF'],
            ['Número', <span className="nowrap">{numero}</span>],
            ['Emitida em', dataTabela(ultima.atualizadoEm)],
            ['Matrícula', <span className="nowrap">{ativo.matricula}</span>],
            ['Vínculo', String(ativo.numeroVinculo)],
          ],
        }))
      )
        return;
      const resultado = await api.copiarEmitido(csrf, ultima.id, 'DOF');
      if (resultado.origemEmissaoId !== emissaoId) {
        throw new ErroApi(0, 'Não foi possível confirmar a cópia. Consulte os rascunhos antes de tentar novamente.');
      }
      if (ativa.current) onAbrirCopia('DOF', resultado.documentoId, numero);
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setCopiando(false);
    }
  }

  const precisaVinculo = (id: AbaFicha, conteudo: (vinculoId: string) => ReactNode, nome: string) => {
    if (vinculos.length === 0)
      return <EstadoConteudo tipo="vazio" texto={`Sem vínculo, não há ${nome} para consultar.`} />;
    const vinculoId = vinculoDaAba.current[id];
    return vinculoId ? (
      conteudo(vinculoId)
    ) : (
      <EstadoConteudo tipo="vazio" texto={`Escolha o vínculo na faixa acima para ver o ${nome}.`} />
    );
  };

  return (
    <section className="painel ficha-servidor" aria-labelledby="detalhe-titulo">
      <div className="faixa-ficha">
        <div className="ficha-cabecalho">
          <div className="faixa-identificacao">
            <h2 id="detalhe-titulo">Ficha do servidor</h2>
            {detalhe && (
              <>
                <h3>{detalhe.pessoa.nome}</h3>
                <div className="linha-faixa">
                  <p>
                    CPF <span className="nowrap">{mascararCpf(detalhe.pessoa.cpf)}</span> · {detalhe.matriculas.length}{' '}
                    matrícula(s) · {detalhe.totalVinculos} vínculo(s)
                  </p>
                  {lidoEm && <DadosDe momento={lidoEm} />}
                </div>
              </>
            )}
          </div>
          <div className="acoes">
            {onVoltarResultados && (
              <button type="button" className="secundario" onClick={() => trocarContexto(onVoltarResultados)}>
                Voltar aos resultados
              </button>
            )}
            <button type="button" className="secundario" onClick={() => trocarContexto(onFechar)}>
              Trocar servidor
            </button>
          </div>
        </div>
        {detalhe && vinculos.length > 0 && (
          <div className="faixa-acoes">
            <label className="faixa-vinculo">
              Vínculo
              <select value={vinculo} onChange={(evento) => escolherVinculo(evento.target.value)}>
                {(vinculos.length > 1 || !ativo) && <option value="">Escolha o vínculo</option>}
                {vinculos.map((item) => (
                  <option key={item.id} value={item.id}>
                    {rotulo(item)}
                  </option>
                ))}
              </select>
            </label>
            {podeSalvar ? (
              <>
                <button
                  type="button"
                  disabled={!ativo}
                  aria-describedby={motivo ? 'motivo-faixa-ficha' : undefined}
                  onClick={() => {
                    if (ativo)
                      trocarContexto(() => {
                        onLimpar();
                        onCalcularDof(ativo.id);
                      });
                  }}
                >
                  Nova DOF
                </button>
                <button
                  type="button"
                  ref={botaoNovaDtc}
                  className="secundario"
                  disabled={!ativo}
                  aria-expanded={escolhendoTipo}
                  aria-controls="tipos-nova-dtc-ficha"
                  aria-describedby={motivo ? 'motivo-faixa-ficha' : undefined}
                  onClick={() => setEscolhendoTipo((atual) => !atual)}
                >
                  Nova DTC <span aria-hidden="true">▾</span>
                </button>
                <button
                  type="button"
                  className="secundario"
                  disabled={!ativo || copiando}
                  aria-describedby={motivo ? 'motivo-faixa-ficha' : undefined}
                  onClick={() => void copiarUltima()}
                >
                  Nova DOF a partir da última emitida
                </button>
                <MotivoBloqueio id="motivo-faixa-ficha" motivo={motivo} />
              </>
            ) : (
              <p className="faixa-perfil">Seu perfil consulta a ficha e os documentos, mas não cria documentos.</p>
            )}
          </div>
        )}
        {podeSalvar && ativo && escolhendoTipo && detalhe && (
          <div id="tipos-nova-dtc-ficha" className="acoes faixa-tipos" role="group" aria-label="Tipo da nova DTC">
            {TIPOS_DTC.map((tipo) => (
              <button
                type="button"
                className="secundario"
                key={tipo}
                onClick={() =>
                  trocarContexto(() =>
                    onNovaDtc(tipo, {
                      pessoaId,
                      vinculoId: ativo.id,
                      nome: detalhe.pessoa.nome,
                      matricula: ativo.matricula,
                    }),
                  )
                }
              >{`Nova ${ROTULOS_DTC[tipo]}`}</button>
            ))}
          </div>
        )}
        {avisoCopia && (
          <p className="aviso" role="status">
            {avisoCopia}
          </p>
        )}
      </div>
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar a ficha do servidor."
          detalhe={falha}
          onTentarDeNovo={() => {
            onLimpar();
            setVersao((v) => v + 1);
          }}
        />
      ) : !detalhe ? (
        <EstadoConteudo tipo="carregando" texto="Carregando ficha..." />
      ) : (
        <Abas
          rotulo="Abas da ficha"
          classe="abas-dof abas-ficha"
          montarAoAbrir
          atual={abaAtual}
          onSelecionar={(id) => {
            const destino = ABAS.find(([chave]) => chave === id);
            if (destino) onAba(destino[0]);
          }}
          itens={ABAS.map(([id, titulo]) => ({
            id,
            titulo,
            conteudo: (() => {
              switch (id) {
                case 'resumo':
                  return (
                    <section aria-label="Resumo do servidor">
                      {detalhe.matriculas.length === 0 && <p>Nenhuma matrícula cadastrada.</p>}
                      {vinculos.length === 0 && <p className="aviso">{SEM_VINCULO}</p>}
                      {vinculos.length > 0 && (
                        <>
                          <h3 className="titulo-secao">Vínculos</h3>
                          <p className="nota-tabela">
                            {detalhe.totalHistoricoFuncional} registro(s) funcional(is) nos vínculos desta pessoa.
                            {detalhe.matriculas.some((m) => m.vinculos.length === 0)
                              ? ' Há matrícula sem vínculo no cadastro: avise o responsável pela importação.'
                              : ''}
                          </p>
                          <div
                            className="tabela tabela-historico"
                            role="region"
                            aria-label="Tabela de vínculos"
                            tabIndex={0}
                          >
                            <table>
                              <thead>
                                <tr>
                                  <th scope="col">Matrícula</th>
                                  <th scope="col">Vínculo</th>
                                  <th scope="col">Situação</th>
                                  <th scope="col">Cargo / referência</th>
                                  <th scope="col">Regime</th>
                                  <th scope="col">Órgão / setor</th>
                                  <th scope="col">Admissão</th>
                                  <th scope="col">Desligamento</th>
                                  <th scope="col">Classe / nível</th>
                                  <th scope="col">Turno / jornada</th>
                                </tr>
                              </thead>
                              <tbody>
                                {detalhe.matriculas.flatMap((matricula) =>
                                  matricula.vinculos.map((item) => (
                                    <tr key={item.id} className={item.id === vinculo ? 'vinculo-escolhido' : undefined}>
                                      <td className="nowrap">
                                        {matricula.matricula}
                                        {matricula.matricula2 ? ` (matrícula 2: ${matricula.matricula2})` : ''}
                                      </td>
                                      <td className="nowrap">
                                        {item.numeroVinculo}
                                        {item.id === vinculo && (
                                          <>
                                            {' '}
                                            <span className="selo-situacao">Escolhido</span>
                                          </>
                                        )}
                                      </td>
                                      <td>{item.situacao}</td>
                                      <td>{[item.cargo, item.referencia].filter(Boolean).join(' / ')}</td>
                                      <td>{[item.regimeJuridico, item.categoria].filter(Boolean).join(' · ')}</td>
                                      <td>{[item.orgao, item.setor].filter(Boolean).join(' / ') || 'Não informado'}</td>
                                      <td className="nowrap">{dataTabela(item.admissao)}</td>
                                      <td className="nowrap">
                                        {item.desligamento ? dataTabela(item.desligamento) : 'Não informado'}
                                      </td>
                                      <td>{[item.classe, item.nivel].filter(Boolean).join(' / ') || '—'}</td>
                                      <td>
                                        {[item.turno, item.jornadaSemanal ? `${item.jornadaSemanal} h semanais` : null]
                                          .filter(Boolean)
                                          .join(' / ') || '—'}
                                      </td>
                                    </tr>
                                  )),
                                )}
                              </tbody>
                            </table>
                          </div>
                          <details
                            className="grupo-formulario"
                            onToggle={(evento) => setCadastroAberto(evento.currentTarget.open)}
                          >
                            <summary>Cadastro completo</summary>
                            {cadastroAberto &&
                              (vinculoCadastro.current ? (
                                <CadastroCompleto
                                  pessoaId={pessoaId}
                                  vinculoId={vinculoCadastro.current}
                                  onErro={onErro}
                                />
                              ) : (
                                <EstadoConteudo
                                  tipo="vazio"
                                  texto="Escolha o vínculo na faixa acima para ver o cadastro completo."
                                />
                              ))}
                          </details>
                        </>
                      )}
                    </section>
                  );
                case 'funcional':
                  return precisaVinculo(
                    id,
                    (vinculoId) => (
                      <HistoricoFuncional key={vinculoId} pessoaId={pessoaId} vinculoId={vinculoId} onErro={onErro} />
                    ),
                    'histórico funcional',
                  );
                case 'financeiro':
                  return precisaVinculo(
                    id,
                    (vinculoId) => (
                      <HistoricoFinanceiro key={vinculoId} pessoaId={pessoaId} vinculoId={vinculoId} onErro={onErro} />
                    ),
                    'histórico financeiro',
                  );
                case 'dependentes':
                  return (
                    <section aria-label="Dependentes do servidor">
                      {detalhe.dependentes.length === 0 ? (
                        <EstadoConteudo tipo="vazio" texto="Nenhum dependente cadastrado." />
                      ) : (
                        <div
                          className="tabela tabela-historico"
                          role="region"
                          aria-label="Tabela de dependentes"
                          tabIndex={0}
                        >
                          <table>
                            <thead>
                              <tr>
                                <th scope="col">Nome</th>
                                <th scope="col">CPF do dependente</th>
                                <th scope="col">Parentesco</th>
                                <th scope="col">Nascimento</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detalhe.dependentes.map((d) => (
                                <tr key={d.seq}>
                                  <td>{d.nome}</td>
                                  <td className="nowrap">{d.cpf ? cpfParcial(d.cpf) : 'Não consta'}</td>
                                  <td>{d.parentesco}</td>
                                  <td className="nowrap">{dataTabela(d.dataNascimento)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  );
                case 'documentos':
                  return (
                    <DocumentosDaPessoa
                      pessoaId={pessoaId}
                      onErro={onErro}
                      onLimpar={onLimpar}
                      {...(onAbrirDocumento ? { onAbrirDocumento } : {})}
                    />
                  );
              }
            })(),
          }))}
        />
      )}
    </section>
  );
}
