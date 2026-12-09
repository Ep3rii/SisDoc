import {
  codigoBlocoDofSchema,
  referenciaServidorSchema,
  TITULOS_BLOCOS_DOF,
  type BlocoRascunhoDof,
  type CodigoBlocoDof,
  type ReferenciaServidor,
} from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState } from 'react';
import { ErroApi, requisitar, validar } from '../infraestrutura/api';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';

type Props = {
  pessoaId: string;
  vinculoId: string;
  blocos: BlocoRascunhoDof[];
  /** Ids dos blocos já gravados: esses não são apagados, só desativados. */
  salvos: ReadonlySet<string>;
  somenteLeitura: boolean;
  onAlterar: (blocos: BlocoRascunhoDof[]) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

/**
 * Blocos de texto da DOF na etapa "Texto e processo" (fatia 10): edição local, sem botão nem motivo próprios. As
 * alterações entram na gravação única do assistente. As sugestões do histórico continuam manuais: o operador escolhe o
 * evento e o tipo, e o texto entra num bloco inativo para revisão (princípio II).
 */
export function BlocosDof({ pessoaId, vinculoId, blocos, salvos, somenteLeitura, onAlterar, onErro, onLimpar }: Props) {
  const [tipo, setTipo] = useState<CodigoBlocoDof>('contratacao');
  const [mensagem, setMensagem] = useState('');
  const [eventos, setEventos] = useState<ReferenciaServidor['registros'] | null>(null);
  const [cursorEventos, setCursorEventos] = useState<string | undefined>();
  const [proximoCursorEventos, setProximoCursorEventos] = useState<string | null>(null);
  const [cursorFalhaEventos, setCursorFalhaEventos] = useState<string | undefined>();
  const [codigoSugestao, setCodigoSugestao] = useState<CodigoBlocoDof | ''>('');
  const [carregandoEventos, setCarregandoEventos] = useState(false);
  const [falhaEventos, setFalhaEventos] = useState(false);
  const requisicaoEventos = useRef(0);
  const ativa = useRef(true);
  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);

  function alterar(novos: BlocoRascunhoDof[]) {
    setMensagem('');
    onAlterar(novos);
  }

  function novoId(): string | null {
    if (blocos.length >= 200) {
      onErro(new ErroApi(400, 'O limite técnico é de 200 blocos por rascunho.'));
      return null;
    }
    if (!globalThis.crypto?.randomUUID) {
      onErro(new ErroApi(0, 'Não foi possível gerar um identificador seguro para o bloco.'));
      return null;
    }
    return globalThis.crypto.randomUUID();
  }

  function adicionar() {
    const id = novoId();
    if (id) alterar([...blocos, { id, codigo: tipo, ativo: true, texto: '' }]);
  }

  async function carregarEventos(cursor?: string) {
    const requisicao = ++requisicaoEventos.current;
    setCarregandoEventos(true);
    setFalhaEventos(false);
    try {
      const consulta = new URLSearchParams({
        vinculoId,
        tipo: 'historico_funcional',
        limite: '50',
        ...(cursor ? { cursor } : {}),
      });
      const dados = validar(
        referenciaServidorSchema,
        await requisitar(`servidores/${pessoaId}/referencias?${consulta.toString()}`),
      );
      if (dados.pessoaId !== pessoaId || dados.vinculoId !== vinculoId) {
        throw new ErroApi(409, 'Os eventos consultados não correspondem ao vínculo deste rascunho.');
      }
      if (!ativa.current || requisicao !== requisicaoEventos.current) return;
      setEventos(dados.registros);
      setCursorEventos(cursor);
      setProximoCursorEventos(dados.proximoCursor);
      setCursorFalhaEventos(undefined);
    } catch (erro: unknown) {
      if (ativa.current && requisicao === requisicaoEventos.current) {
        setFalhaEventos(true);
        setCursorFalhaEventos(cursor);
        onErro(erro);
      }
    } finally {
      if (ativa.current && requisicao === requisicaoEventos.current) setCarregandoEventos(false);
    }
  }

  function adicionarSugestao(evento: ReferenciaServidor['registros'][number]) {
    if (!codigoSugestao) return;
    const campo = (nome: string) => evento.campos[nome]?.replace(/\s+/g, ' ').trim() || null;
    const linhas = [
      campo('tipo') ? `Tipo registrado: ${campo('tipo')}` : null,
      campo('data_inicio') ? `Início: ${campo('data_inicio')}` : null,
      campo('data_fim') ? `Fim: ${campo('data_fim')}` : null,
      campo('portaria') ? `Ato: ${campo('portaria')}` : null,
      campo('codigo_ocorrencia') ? `Código da ocorrência: ${campo('codigo_ocorrencia')}` : null,
      campo('descricao') ? `Descrição: ${campo('descricao')}` : null,
      campo('observacao') ? `Observação: ${campo('observacao')}` : null,
    ].filter((linha): linha is string => linha !== null);
    const texto = linhas.join('\n');
    if (texto.length === 0 || texto.length > 8000) {
      onErro(new ErroApi(400, 'O evento não tem campos utilizáveis ou excede o limite de texto do bloco.'));
      return;
    }
    const id = novoId();
    if (!id) return;
    alterar([...blocos, { id, codigo: codigoSugestao, ativo: false, texto }]);
    setMensagem('Sugestão copiada para um bloco inativo. Revise e edite o texto antes de ativá-lo.');
  }

  function mover(indice: number, destino: number) {
    if (destino < 0 || destino >= blocos.length) return;
    const novos = [...blocos];
    [novos[indice], novos[destino]] = [novos[destino], novos[indice]];
    alterar(novos);
  }

  const idMotivoSugestao = useId();
  /** Um só motivo para os botões "Adicionar ao rascunho" de cada evento, junto do seletor do destino (FR-032). */
  const motivoSugestao =
    eventos?.length && !codigoSugestao && !somenteLeitura
      ? 'Escolha o destino da sugestão para adicionar um evento.'
      : null;
  return (
    <section aria-labelledby="blocos-dof-titulo" className="separado">
      <h4 id="blocos-dof-titulo">Texto da declaração</h4>
      <details>
        <summary>Orientações e variáveis dos blocos</summary>
        <p>
          Os blocos começam vazios; nenhum texto oficial foi aprovado. As alterações ficam no rascunho ao salvar, com o
          motivo único da gravação. Limites técnicos: 200 blocos, 8.000 caracteres por bloco e 20.000 no total.
        </p>
        <p>
          Variáveis disponíveis: {'{{nome}}'}, {'{{matricula}}'}, {'{{cpf}}'}, {'{{nascimento}}'}, {'{{nome_mae}}'},{' '}
          {'{{regime_juridico}}'}, {'{{cargo}}'}, {'{{nivel}}'}, {'{{referencia}}'}, {'{{orgao}}'}, {'{{processo}}'},{' '}
          {'{{admissao}}'}, {'{{inicio}}'}, {'{{fim}}'}, {'{{dias_periodo}}'}, {'{{tempo_contribuicao}}'} e{' '}
          {'{{efetivo_exercicio}}'}. Variáveis indisponíveis e expressões malformadas são destacadas.
        </p>
      </details>
      {somenteLeitura && <p className="aviso">Edição indisponível nesta consulta.</p>}
      <fieldset disabled={somenteLeitura}>
        <div className="acoes">
          <label>
            Tipo de bloco
            <select
              value={tipo}
              onChange={(evento) => {
                const codigo = codigoBlocoDofSchema.safeParse(evento.target.value);
                if (codigo.success) setTipo(codigo.data);
                else onErro(new ErroApi(400, 'Tipo de bloco inválido.'));
              }}
            >
              {Object.entries(TITULOS_BLOCOS_DOF).map(([codigo, titulo]) => (
                <option key={codigo} value={codigo}>
                  {titulo}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="secundario" onClick={adicionar}>
            Adicionar bloco
          </button>
        </div>
        {blocos.length === 0 && <p>Nenhum bloco adicionado.</p>}
        {blocos.map((bloco, indice) => (
          <section
            key={bloco.id}
            className="bloco"
            aria-label={`Bloco ${indice + 1}: ${TITULOS_BLOCOS_DOF[bloco.codigo]}`}
          >
            <h5>
              {indice + 1}. {TITULOS_BLOCOS_DOF[bloco.codigo]}
            </h5>
            <label className="marcador">
              <input
                type="checkbox"
                checked={bloco.ativo}
                onChange={(evento) =>
                  alterar(
                    blocos.map((atual) => (atual.id === bloco.id ? { ...atual, ativo: evento.target.checked } : atual)),
                  )
                }
              />
              Ativar bloco {indice + 1}
            </label>
            <label>
              Texto do bloco {indice + 1}
              <textarea
                maxLength={8000}
                value={bloco.texto}
                onChange={(evento) =>
                  alterar(
                    blocos.map((atual) => (atual.id === bloco.id ? { ...atual, texto: evento.target.value } : atual)),
                  )
                }
              />
            </label>
            <div className="acoes">
              <button
                type="button"
                className="secundario"
                disabled={indice === 0}
                onClick={() => mover(indice, indice - 1)}
              >
                Subir bloco {indice + 1}
              </button>
              <button
                type="button"
                className="secundario"
                disabled={indice === blocos.length - 1}
                onClick={() => mover(indice, indice + 1)}
              >
                Descer bloco {indice + 1}
              </button>
              {!salvos.has(bloco.id) && (
                <button
                  type="button"
                  className="perigo"
                  onClick={() => alterar(blocos.filter((atual) => atual.id !== bloco.id))}
                >
                  Remover bloco novo {indice + 1}
                </button>
              )}
            </div>
          </section>
        ))}
      </fieldset>
      {mensagem && (
        <p className="aviso sucesso" role="status">
          {mensagem}
        </p>
      )}
      <details className="separado">
        <summary>Sugestões revisáveis do histórico funcional</summary>
        <p>
          Copie dados de um evento para um bloco inativo. Escolha o tipo manualmente; a sugestão não calcula períodos ou
          direitos. Revise e edite antes de ativar.
        </p>
        <fieldset disabled={somenteLeitura || carregandoEventos}>
          <label>
            Destino da sugestão
            <select
              value={codigoSugestao}
              onChange={(evento) => {
                const codigo = codigoBlocoDofSchema.safeParse(evento.target.value);
                setCodigoSugestao(codigo.success ? codigo.data : '');
              }}
            >
              <option value="">Escolha o tipo de bloco</option>
              {Object.entries(TITULOS_BLOCOS_DOF).map(([codigo, titulo]) => (
                <option key={codigo} value={codigo}>
                  {titulo}
                </option>
              ))}
            </select>
          </label>
          <MotivoBloqueio id={idMotivoSugestao} motivo={motivoSugestao} />
          {eventos === null && !falhaEventos && (
            <button
              type="button"
              className="secundario"
              onClick={() => {
                onLimpar();
                void carregarEventos();
              }}
            >
              {carregandoEventos ? 'Carregando eventos...' : 'Carregar eventos funcionais'}
            </button>
          )}
          {eventos !== null && (
            <>
              <p role="status">{eventos.length} evento(s) nesta página do histórico funcional.</p>
              {eventos.map((evento) => (
                <section className="grupo-formulario" key={evento.id}>
                  <h5>{evento.campos.tipo || 'Evento sem tipo informado'}</h5>
                  <p>
                    {[
                      [evento.campos.data_inicio, evento.campos.data_fim].filter(Boolean).join(' a '),
                      evento.campos.portaria,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Sem data ou ato informado'}
                  </p>
                  <button
                    type="button"
                    className="secundario"
                    disabled={!codigoSugestao}
                    aria-describedby={motivoSugestao ? idMotivoSugestao : undefined}
                    onClick={() => adicionarSugestao(evento)}
                  >
                    Adicionar ao rascunho como bloco inativo
                  </button>
                </section>
              ))}
              <div className="acoes">
                <button
                  type="button"
                  className="secundario"
                  disabled={!cursorEventos}
                  onClick={() => {
                    onLimpar();
                    void carregarEventos();
                  }}
                >
                  Primeira página de eventos
                </button>
                <button
                  type="button"
                  className="secundario"
                  disabled={!proximoCursorEventos}
                  onClick={() => {
                    onLimpar();
                    void carregarEventos(proximoCursorEventos ?? undefined);
                  }}
                >
                  Próxima página de eventos
                </button>
              </div>
            </>
          )}
          {falhaEventos && (
            <>
              <p className="aviso erro" role="alert">
                Não foi possível carregar esta página do histórico funcional.
              </p>
              <button
                type="button"
                className="secundario"
                onClick={() => {
                  onLimpar();
                  void carregarEventos(cursorFalhaEventos);
                }}
              >
                Tentar carregar eventos novamente
              </button>
            </>
          )}
        </fieldset>
      </details>
    </section>
  );
}
