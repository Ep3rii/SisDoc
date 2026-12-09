import { referenciaServidorSchema, type ReferenciaServidor, type TipoReferencia } from '@sisdoc/contratos';
import { useEffect, useId, useState } from 'react';
import { requisitar, validar } from '../infraestrutura/api';
import type { Props } from './contexto';
import { dataCivilTexto } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import {
  colunasComValor,
  rotuloTipo,
  TIPOS_FINANCEIRO,
  TIPOS_FUNCIONAL,
  valorExibicao,
  type TabelaHistorico,
} from './rotulos-historico';

const TAMANHO = 50;

/**
 * Leitura auditada de `GET /servidores/:id/referencias` (somente leitura; sem mudança de API). `tipoRegistro` é o
 * filtro por tipo que a API já aceita: o código gravado vai como está (FR-008: o dado não muda).
 */
function useReferencia(
  pessoaId: string,
  vinculoId: string,
  tipo: TipoReferencia,
  tipoRegistro: string | null,
  cursor: string | undefined,
  versao: number,
  onErro: Props['onErro'],
  limite = TAMANHO,
) {
  const [dados, setDados] = useState<ReferenciaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  useEffect(() => {
    let ativa = true;
    setDados(null);
    setFalha(null);
    const query = new URLSearchParams({ vinculoId, tipo, limite: String(limite) });
    if (tipoRegistro) query.set('tipoRegistro', tipoRegistro);
    if (cursor) query.set('cursor', cursor);
    requisitar(`servidores/${pessoaId}/referencias?${query}`)
      .then((resultado) => {
        if (ativa) setDados(validar(referenciaServidorSchema, resultado));
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [pessoaId, vinculoId, tipo, tipoRegistro, cursor, versao, onErro, limite]);
  return { dados, falha };
}

const CAMPOS_CURTOS = new Set([
  'data_inicio',
  'data_fim',
  'aquisitivo_inicio',
  'aquisitivo_fim',
  'vigencia_tabela',
  'valor',
  'dias',
  'portaria',
  'codigo',
  'codigo_ocorrencia',
  'simbolo',
  'referencia',
]);

/**
 * Tabela de um histórico (FR-008): uma linha por registro, na ordem da API (data de início, do mais antigo ao mais
 * recente), com rótulos legíveis e valores para exibição. A tabela larga rola no próprio contêiner (focável pelo
 * teclado), com a primeira coluna (data de início) fixa. Nenhum somatório (FR-009, princípio III).
 */
function TabelaDoHistorico({
  tabela,
  registros,
  rotulo,
}: {
  tabela: TabelaHistorico;
  registros: ReferenciaServidor['registros'];
  rotulo: string;
}) {
  const colunas = colunasComValor(tabela, registros);
  return (
    <div className="tabela tabela-historico" role="region" aria-label={rotulo} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {colunas.map(([campo, nome]) => (
              <th key={campo} scope="col">
                {nome}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {registros.map((registro) => (
            <tr key={registro.id}>
              {colunas.map(([campo]) => (
                <td key={campo} className={CAMPOS_CURTOS.has(campo) ? 'nowrap' : undefined}>
                  {valorExibicao(tabela, campo, registro.campos[campo] ?? null)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Aba "Histórico funcional" (FR-008; US1 cena 3): filtro por tipo e tabela do vínculo ativo. */
export function HistoricoFuncional({
  pessoaId,
  vinculoId,
  onErro,
}: {
  pessoaId: string;
  vinculoId: string;
  onErro: Props['onErro'];
}) {
  const [tipoRegistro, setTipoRegistro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const paginacao = usePaginacaoCursor();
  const { dados, falha } = useReferencia(
    pessoaId,
    vinculoId,
    'historico_funcional',
    tipoRegistro,
    paginacao.cursor,
    versao,
    onErro,
  );
  const filtroId = useId();
  const nomeFiltro = tipoRegistro ? rotuloTipo('historico_funcional', tipoRegistro).toLocaleLowerCase('pt-BR') : null;
  return (
    <section aria-label="Registros do histórico funcional">
      <div className="filtros-lista filtros-historico">
        <label htmlFor={filtroId}>Tipo de registro</label>
        <select
          id={filtroId}
          value={tipoRegistro ?? ''}
          onChange={(evento) => {
            const valor = evento.target.value;
            setTipoRegistro(TIPOS_FUNCIONAL.some(([codigo]) => codigo === valor) ? valor : null);
            paginacao.reiniciar();
          }}
        >
          <option value="">Todos os tipos</option>
          {TIPOS_FUNCIONAL.map(([codigo, rotulo]) => (
            <option key={codigo} value={codigo}>
              {rotulo}
            </option>
          ))}
        </select>
        <p>
          Em ordem de data de início, do mais antigo ao mais recente. Dados da fonte, só para consulta: divergências são
          corrigidas no sistema de origem e chegam pela importação. O acesso é auditado.
        </p>
      </div>
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar o histórico funcional."
          detalhe={falha}
          onTentarDeNovo={() => setVersao((v) => v + 1)}
        />
      ) : !dados ? (
        <EstadoConteudo tipo="carregando" texto="Carregando histórico funcional..." />
      ) : dados.registros.length === 0 && paginacao.indice === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto={
            nomeFiltro
              ? `Nenhum registro de ${nomeFiltro} neste vínculo.`
              : 'Nenhum registro de histórico funcional neste vínculo.'
          }
          {...(nomeFiltro ? { proximo: 'Escolha outro tipo ou "Todos os tipos".' } : {})}
        />
      ) : (
        <>
          <TabelaDoHistorico
            tabela="historico_funcional"
            registros={dados.registros}
            rotulo="Tabela do histórico funcional"
          />
          {(paginacao.indice > 0 || dados.proximoCursor) && (
            <Paginacao
              rotulo="Páginas do histórico funcional"
              indice={paginacao.indice}
              tamanho={TAMANHO}
              quantidade={dados.registros.length}
              temProxima={Boolean(dados.proximoCursor)}
              onAnterior={paginacao.voltar}
              onProxima={() => {
                if (dados.proximoCursor) paginacao.avancar(dados.proximoCursor);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

/** Um grupo do financeiro (Salário, Comissão ou Vantagem), com a própria leitura e paginação. */
function GrupoFinanceiro({
  pessoaId,
  vinculoId,
  codigo,
  rotulo,
  onErro,
}: {
  pessoaId: string;
  vinculoId: string;
  codigo: string;
  rotulo: string;
  onErro: Props['onErro'];
}) {
  const [versao, setVersao] = useState(0);
  const paginacao = usePaginacaoCursor();
  const { dados, falha } = useReferencia(
    pessoaId,
    vinculoId,
    'historico_financeiro',
    codigo,
    paginacao.cursor,
    versao,
    onErro,
  );
  const tituloId = useId();
  const minusculo = rotulo.toLocaleLowerCase('pt-BR');
  return (
    <section className="grupo-financeiro" aria-labelledby={tituloId}>
      <h4 id={tituloId}>{rotulo}</h4>
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo={`Não foi possível carregar os registros de ${minusculo}.`}
          detalhe={falha}
          onTentarDeNovo={() => setVersao((v) => v + 1)}
        />
      ) : !dados ? (
        <EstadoConteudo tipo="carregando" texto={`Carregando registros de ${minusculo}...`} />
      ) : dados.registros.length === 0 && paginacao.indice === 0 ? (
        <EstadoConteudo tipo="vazio" texto={`Nenhum registro de ${minusculo} neste vínculo.`} />
      ) : (
        <>
          <TabelaDoHistorico
            tabela="historico_financeiro"
            registros={dados.registros}
            rotulo={`Tabela de ${minusculo}`}
          />
          {(paginacao.indice > 0 || dados.proximoCursor) && (
            <Paginacao
              rotulo={`Páginas de ${minusculo}`}
              indice={paginacao.indice}
              tamanho={TAMANHO}
              quantidade={dados.registros.length}
              temProxima={Boolean(dados.proximoCursor)}
              onAnterior={paginacao.voltar}
              onProxima={() => {
                if (dados.proximoCursor) paginacao.avancar(dados.proximoCursor);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

/**
 * Aba "Histórico financeiro" (FR-009): agrupado em Salário, Comissão e Vantagem, valores em R$, sem somatório. O filtro
 * por tipo mostra um grupo só; cada grupo lê só os próprios registros (`tipoRegistro`).
 */
export function HistoricoFinanceiro({
  pessoaId,
  vinculoId,
  onErro,
}: {
  pessoaId: string;
  vinculoId: string;
  onErro: Props['onErro'];
}) {
  const [grupo, setGrupo] = useState<string | null>(null);
  const filtroId = useId();
  const grupos = TIPOS_FINANCEIRO.filter(([codigo]) => !grupo || codigo === grupo);
  return (
    <section aria-label="Registros do histórico financeiro">
      <div className="filtros-lista filtros-historico">
        <label htmlFor={filtroId}>Tipo de registro</label>
        <select
          id={filtroId}
          value={grupo ?? ''}
          onChange={(evento) => {
            const valor = evento.target.value;
            setGrupo(TIPOS_FINANCEIRO.some(([codigo]) => codigo === valor) ? valor : null);
          }}
        >
          <option value="">Salário, Comissão e Vantagem</option>
          {TIPOS_FINANCEIRO.map(([codigo, rotulo]) => (
            <option key={codigo} value={codigo}>
              {rotulo}
            </option>
          ))}
        </select>
        <p>
          Valores em reais, como gravados na fonte, em ordem de data de início. Cada registro aparece como veio. O
          acesso é auditado.
        </p>
      </div>
      {grupos.map(([codigo, rotulo]) => (
        <GrupoFinanceiro
          key={codigo}
          pessoaId={pessoaId}
          vinculoId={vinculoId}
          codigo={codigo}
          rotulo={rotulo}
          onErro={onErro}
        />
      ))}
    </section>
  );
}

/** CPF completo com pontuação, só no cadastro completo da ficha (D8). */
function cpfComPontuacao(cpf: string): string {
  return /^\d{11}$/.test(cpf) ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : cpf;
}

/**
 * "Cadastro completo" do Resumo, recolhido: só é lido (consulta auditada) quando o operador o abre, no vínculo escolhido na
 * faixa, porque traz o CPF completo e os demais dados pessoais (princípio VII; spec, "Dados pessoais exibidos"). Recolher
 * desmonta o bloco; a troca de vínculo com ele aberto não relê (o cadastro é da pessoa).
 *
 * Limitação conhecida (sem mudança de API nesta fatia): a API não tem consulta só do cadastro. A leitura usa
 * `tipo=dependentes&limite=1`, então a auditoria registra uma consulta de dependentes do vínculo, e o primeiro dependente
 * chega na resposta, decifrado, sem ser exibido. Pendência: tipo `cadastro` (ou `limite=0`) no endpoint.
 */
export function CadastroCompleto({
  pessoaId,
  vinculoId,
  onErro,
}: {
  pessoaId: string;
  vinculoId: string;
  onErro: Props['onErro'];
}) {
  const [versao, setVersao] = useState(0);
  // Uma linha de dependentes basta: a mesma consulta traz o cadastro da pessoa.
  const { dados, falha } = useReferencia(pessoaId, vinculoId, 'dependentes', null, undefined, versao, onErro, 1);
  // Só o cadastro da pessoa fica na tela; os registros de dependentes da resposta não são exibidos.
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar o cadastro completo."
        detalhe={falha}
        onTentarDeNovo={() => setVersao((v) => v + 1)}
      />
    );
  if (!dados) return <EstadoConteudo tipo="carregando" texto="Carregando cadastro completo..." />;
  return (
    <>
      <p className="aviso">
        Dados pessoais completos. Consulte apenas para atividades autorizadas do setor; o acesso é auditado.
      </p>
      <dl className="dados-servidor">
        {Object.entries(dados.pessoa).map(([nome, valor]) => (
          <div key={nome}>
            <dt>{nome.replace(/_/g, ' ')}</dt>
            <dd>{nome === 'CPF' && valor ? cpfComPontuacao(valor) : dataCivilTexto(valor)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
