import {
  MAXIMO_CARGOS_COMISSIONADOS,
  MAXIMO_PERIODOS_DTC,
  ROTULOS_CATEGORIA_INSS,
  type AnoCalculo,
  type CargoComissionado,
  type CategoriaFuncionalInss,
  type ConteudoDtc,
  type DadosInss,
  type FonteEmissaoDtc,
  type PeriodoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import type { Ref } from 'react';
import { AjustesDeclaracao } from '../compartilhado/ajustes-declaracao';
import { dataTabela } from '../compartilhado/datas-tabela';
import { LegendaSiglas } from '../compartilhado/legenda-siglas';
import { anosDoPeriodo } from './anos-dtc';
import { cargoVazio, inssPadrao, periodoVazio, textoOuNulo } from './contexto';

/** Campos anuais da grade, na grafia única de siglas (glossário): deduções e incorporações. */
type CampoAnual = 'faltas' | 'ts' | 'pf' | 'ip' | 'outros' | 'pb' | 'pv' | 'licencaPremio';
const DEDUCOES: ReadonlyArray<readonly [CampoAnual, string]> = [
  ['faltas', 'Faltas'],
  ['ts', 'T/S'],
  ['pf', 'P/F'],
  ['ip', 'I/P'],
  ['outros', 'Outros'],
];
const INCORPORACOES: ReadonlyArray<readonly [CampoAnual, string]> = [
  ['pb', 'PB'],
  ['pv', 'PV'],
  ['licencaPremio', 'Licença-prêmio'],
];
const LIMITE_DEDUCAO = 366;

/** Ordinal do período ou do cargo nos rótulos ("1º período"). */
const ordinal = (indice: number) => `${indice + 1}º`;

type Base = {
  /** Prefixo dos ids da tela (abas, campos e alvos de "Corrigir"). */
  id: string;
  numero: number;
  titulo: Ref<HTMLHeadingElement>;
  tipo: TipoDtc;
  conteudo: ConteudoDtc;
  /** Somente leitura (admin, encaminhada ou gravação em andamento): os campos ficam bloqueados. */
  bloqueado: boolean;
  alterar: (novo: ConteudoDtc) => void;
};

/**
 * Etapa 1 · Dados (fatia 12; US4 cena 2): o servidor, o vínculo e o tipo já definidos pela ficha, os ajustes só desta
 * declaração e o número do processo. Quem só consulta vê os dados da prévia, sem campos (nenhuma leitura a mais).
 */
export function EtapaDados({
  id,
  numero,
  titulo,
  conteudo,
  bloqueado,
  alterar,
  somenteLeitura,
  fonteOriginal,
  fonteLeitura,
  numeroVinculo,
  mascaras,
}: Base & {
  /** Sem edição (admin, encaminhada, conferida): a lista de leitura no lugar dos campos. A gravação em andamento não conta. */
  somenteLeitura: boolean;
  /** Cadastro de referência, sem os ajustes (só para quem edita). */
  fonteOriginal: FonteEmissaoDtc | null;
  /** Dados com os ajustes gravados (os da tela, quando o cadastro já foi lido; senão, os da prévia), para a leitura. */
  fonteLeitura: FonteEmissaoDtc | null;
  numeroVinculo: number | null;
  mascaras: readonly string[];
}) {
  // Durante a gravação os campos ficam (bloqueados): trocá-los pela lista tiraria o foco e faria a tela piscar.
  const leitura = fonteLeitura && (somenteLeitura || !fonteOriginal) ? fonteLeitura : null;
  return (
    <>
      <h3 id={`${id}-titulo-dados`} ref={titulo} tabIndex={-1}>
        {numero}. Dados
      </h3>
      <p>
        O tipo e o vínculo vêm da ficha{numeroVinculo !== null ? ` (vínculo ${numeroVinculo})` : ''}. Os ajustes abaixo
        valem só para esta declaração: o cadastro e a fonte externa não mudam.
      </p>
      {leitura ? (
        <dl className="dados-servidor">
          <div>
            <dt>Nome</dt>
            <dd>{leitura.nome}</dd>
          </div>
          <div>
            <dt>Matrícula</dt>
            <dd className="nowrap">{leitura.matricula}</dd>
          </div>
          <div>
            <dt>Admissão</dt>
            <dd className="nowrap">{leitura.admissao ? dataTabela(leitura.admissao) : 'Não informada'}</dd>
          </div>
          <div>
            <dt>Cargo</dt>
            <dd>{leitura.cargo ?? '—'}</dd>
          </div>
          <div>
            <dt>Órgão</dt>
            <dd>{leitura.orgao ?? '—'}</dd>
          </div>
        </dl>
      ) : fonteOriginal ? (
        <AjustesDeclaracao
          fonte={fonteOriginal}
          ajustes={conteudo.ajustesCadastro ?? {}}
          bloqueado={bloqueado}
          onAlterar={(ajustesCadastro) => alterar({ ...conteudo, ajustesCadastro })}
        />
      ) : (
        <p role="status">Carregando dados do servidor...</p>
      )}
      <label>
        Número do processo{mascaras.length ? ` (${mascaras.join(' ou ')})` : ''}
        <input
          id={`${id}-processo`}
          maxLength={60}
          value={conteudo.processo ?? ''}
          disabled={bloqueado}
          onChange={(evento) => alterar({ ...conteudo, processo: textoOuNulo(evento.target.value) })}
        />
      </label>
    </>
  );
}

/**
 * Etapa 2 · Períodos (fatia 12; US4): Início e Fim de cada período e a grade anual com cabeçalho agrupado (Deduções,
 * Incorporações), legenda das siglas e a coluna Ano fixa na rolagem horizontal. Mudar as datas refaz os anos sem perder
 * os dias dos anos mantidos.
 */
export function EtapaPeriodos({ id, numero, titulo, tipo, conteudo, bloqueado, alterar }: Base) {
  function alterarPeriodo(indice: number, mudanca: Partial<PeriodoDtc>) {
    const periodos = conteudo.periodos.map((periodo, posicao) => {
      if (posicao !== indice) return periodo;
      const atualizado = { ...periodo, ...mudanca };
      return { ...atualizado, anos: anosDoPeriodo(atualizado.inicio, atualizado.fim, atualizado.anos) };
    });
    alterar({ ...conteudo, periodos });
  }
  /** Deduções limitadas a 366 dias por ano; as incorporações provisórias têm limite próprio. */
  function alterarAno(indice: number, ano: number, campo: CampoAnual, valor: string) {
    const limite = INCORPORACOES.some(([codigo]) => codigo === campo) ? Number.MAX_SAFE_INTEGER : LIMITE_DEDUCAO;
    const quantidade = Math.max(0, Math.min(limite, Number.parseInt(valor, 10) || 0));
    alterarPeriodo(indice, {
      anos: conteudo.periodos[indice].anos.map((linha) =>
        linha.ano === ano ? { ...linha, [campo]: quantidade } : linha,
      ),
    });
  }
  return (
    <>
      <h3 id={`${id}-titulo-periodos`} ref={titulo} tabIndex={-1}>
        {numero}. Períodos
      </h3>
      <p>
        Até {MAXIMO_PERIODOS_DTC} períodos ({conteudo.periodos.length} informado
        {conteudo.periodos.length === 1 ? '' : 's'}). A grade nasce das datas; os dias mudam os totais do rodapé e a
        prévia na hora, sem gravar.
      </p>
      <LegendaSiglas />
      <p className="nota-grade">
        Incorporações (PB, PV e Licença-prêmio) provisórias: informe os dias anuais conforme a documentação conferida.
      </p>
      {conteudo.periodos.map((periodo, indice) => {
        const sufixo = ` do ${ordinal(indice)} período`;
        return (
          <fieldset className="grupo-formulario periodo-dtc" key={indice} disabled={bloqueado}>
            <legend>
              <strong>{ordinal(indice)} período</strong>
            </legend>
            <div className="grade-busca">
              <label>
                Início<span className="sr-only">{sufixo}</span>
                <input
                  id={`${id}-p${indice}-inicio`}
                  type="date"
                  required
                  value={periodo.inicio}
                  onChange={(evento) => alterarPeriodo(indice, { inicio: evento.target.value })}
                />
              </label>
              <label>
                Fim<span className="sr-only">{sufixo}</span>
                <input
                  id={`${id}-p${indice}-fim`}
                  type="date"
                  required
                  value={periodo.fim}
                  onChange={(evento) => alterarPeriodo(indice, { fim: evento.target.value })}
                />
              </label>
              {tipo === 'DTC_INSS' && (
                <>
                  <label>
                    Cargo/função<span className="sr-only">{sufixo}</span>
                    <input
                      id={`${id}-p${indice}-cargo`}
                      value={periodo.cargo ?? ''}
                      maxLength={200}
                      required
                      onChange={(evento) => alterarPeriodo(indice, { cargo: evento.target.value })}
                    />
                  </label>
                  <label>
                    Categoria funcional<span className="sr-only">{sufixo}</span>
                    <select
                      value={periodo.categoria ?? 'efetivo'}
                      onChange={(evento) =>
                        alterarPeriodo(indice, { categoria: evento.target.value as CategoriaFuncionalInss })
                      }
                    >
                      {Object.entries(ROTULOS_CATEGORIA_INSS).map(([valor, rotulo]) => (
                        <option key={valor} value={valor}>
                          {rotulo}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>
            {periodo.anos.length > 0 ? (
              <GradePeriodo
                id={id}
                indice={indice}
                anos={periodo.anos}
                onAlterar={(ano, campo, valor) => alterarAno(indice, ano, campo, valor)}
              />
            ) : (
              <p className="aviso">Informe o início e o fim para montar a grade anual deste período.</p>
            )}
            {conteudo.periodos.length > 1 && !bloqueado && (
              <button
                type="button"
                className="perigo"
                onClick={() =>
                  alterar({ ...conteudo, periodos: conteudo.periodos.filter((_, posicao) => posicao !== indice) })
                }
              >
                Remover {ordinal(indice)} período
              </button>
            )}
          </fieldset>
        );
      })}
      {conteudo.periodos.length < MAXIMO_PERIODOS_DTC && !bloqueado && (
        <div className="acoes">
          <button
            type="button"
            className="secundario"
            onClick={() => alterar({ ...conteudo, periodos: [...conteudo.periodos, periodoVazio(tipo)] })}
          >
            Adicionar período
          </button>
        </div>
      )}
      <label className="marcador">
        <input
          type="checkbox"
          checked={conteudo.confirmarInicioAjustado}
          disabled={bloqueado}
          onChange={(evento) => alterar({ ...conteudo, confirmarInicioAjustado: evento.target.checked })}
        />
        Confirmo o ajuste do início à data de posse, se o cálculo o indicar
      </label>
    </>
  );
}

/** Grade anual de um período: cabeçalho em dois níveis (Deduções, Incorporações) e a coluna Ano fixa (a nota das incorporações fica uma vez, na etapa). */
function GradePeriodo({
  id,
  indice,
  anos,
  onAlterar,
}: {
  id: string;
  indice: number;
  anos: readonly AnoCalculo[];
  onAlterar: (ano: number, campo: CampoAnual, valor: string) => void;
}) {
  const sufixo = indice > 0 ? ` do ${ordinal(indice)} período` : '';
  return (
    <div className="tabela tabela-dtc" role="region" aria-label={`Grade do ${ordinal(indice)} período`} tabIndex={0}>
      <table>
        <caption className="sr-only">
          Dias anuais do {ordinal(indice)} período: deduções e incorporações por ano
        </caption>
        <thead>
          <tr>
            <th scope="col" rowSpan={2} className="coluna-ano">
              Ano
            </th>
            <th scope="colgroup" colSpan={DEDUCOES.length}>
              Deduções
            </th>
            <th scope="colgroup" colSpan={INCORPORACOES.length} className="grupo-incorporacoes">
              Incorporações
            </th>
          </tr>
          <tr>
            {[...DEDUCOES, ...INCORPORACOES].map(([campo, rotulo]) => (
              <th key={campo} scope="col">
                {rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {anos.map((linha) => (
            <tr key={linha.ano}>
              <th scope="row" className="coluna-ano">
                {linha.ano}
                {linha.abrangencia === 'intervalo_declarado' ? ' (parcial)' : ''}
              </th>
              {[...DEDUCOES, ...INCORPORACOES].map(([campo, rotulo]) => {
                const campoId = `${id}-p${indice}-${linha.ano}-${campo}`;
                return (
                  <td key={campo}>
                    <label className="sr-only" htmlFor={campoId}>
                      {rotulo} em {linha.ano}
                      {sufixo}
                    </label>
                    <input
                      id={campoId}
                      className="dias-anuais"
                      type="number"
                      min={0}
                      inputMode="numeric"
                      max={
                        INCORPORACOES.some(([codigo]) => codigo === campo) ? Number.MAX_SAFE_INTEGER : LIMITE_DEDUCAO
                      }
                      value={linha[campo]}
                      onChange={(evento) => onAlterar(linha.ano, campo, evento.target.value)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Etapa 3 do Comissionado · Cargos: até 3 cargos em comissão, com nomeação e, quando houver, exoneração. */
export function EtapaCargos({ id, numero, titulo, conteudo, bloqueado, alterar }: Base) {
  const alterarCargo = (indice: number, mudanca: Partial<CargoComissionado>) =>
    alterar({
      ...conteudo,
      cargos: conteudo.cargos.map((cargo, posicao) => (posicao === indice ? { ...cargo, ...mudanca } : cargo)),
    });
  return (
    <>
      <h3 id={`${id}-titulo-cargos`} ref={titulo} tabIndex={-1}>
        {numero}. Cargos
      </h3>
      <p>
        Até {MAXIMO_CARGOS_COMISSIONADOS} cargos em comissão. Exoneração, publicação e encerramento vão juntos, ou
        nenhum deles.
      </p>
      {conteudo.cargos.map((cargo, indice) => (
        <fieldset className="grupo-formulario" key={indice} disabled={bloqueado}>
          <legend>
            <strong>{ordinal(indice)} cargo em comissão</strong>
          </legend>
          <label>
            Cargo em comissão
            <input
              id={`${id}-c${indice}-cargo`}
              required
              maxLength={200}
              value={cargo.cargo}
              onChange={(evento) => alterarCargo(indice, { cargo: evento.target.value })}
            />
          </label>
          <div className="grade-busca">
            <label>
              Decreto de nomeação
              <input
                required
                maxLength={200}
                value={cargo.decretoNomeacao}
                onChange={(evento) => alterarCargo(indice, { decretoNomeacao: evento.target.value })}
              />
            </label>
            <label>
              Publicação da nomeação
              <input
                required
                maxLength={200}
                value={cargo.publicacaoNomeacao}
                onChange={(evento) => alterarCargo(indice, { publicacaoNomeacao: evento.target.value })}
              />
            </label>
            <label>
              Entrada em exercício
              <input
                type="date"
                required
                value={cargo.dataEntradaExercicio}
                onChange={(evento) => alterarCargo(indice, { dataEntradaExercicio: evento.target.value })}
              />
            </label>
            <label>
              Decreto de exoneração
              <input
                id={`${id}-c${indice}-exoneracao`}
                maxLength={200}
                value={cargo.decretoExoneracao ?? ''}
                onChange={(evento) => alterarCargo(indice, { decretoExoneracao: textoOuNulo(evento.target.value) })}
              />
            </label>
            <label>
              Publicação da exoneração
              <input
                maxLength={200}
                value={cargo.publicacaoExoneracao ?? ''}
                onChange={(evento) => alterarCargo(indice, { publicacaoExoneracao: textoOuNulo(evento.target.value) })}
              />
            </label>
            <label>
              Encerramento/afastamento
              <input
                type="date"
                value={cargo.dataEncerramento ?? ''}
                onChange={(evento) => alterarCargo(indice, { dataEncerramento: textoOuNulo(evento.target.value) })}
              />
            </label>
          </div>
          {conteudo.cargos.length > 1 && !bloqueado && (
            <button
              type="button"
              className="perigo"
              onClick={() =>
                alterar({ ...conteudo, cargos: conteudo.cargos.filter((_, posicao) => posicao !== indice) })
              }
            >
              Remover {ordinal(indice)} cargo
            </button>
          )}
        </fieldset>
      ))}
      {conteudo.cargos.length < MAXIMO_CARGOS_COMISSIONADOS && !bloqueado && (
        <div className="acoes">
          <button
            type="button"
            className="secundario"
            onClick={() => alterar({ ...conteudo, cargos: [...conteudo.cargos, cargoVazio()] })}
          >
            Adicionar cargo
          </button>
        </div>
      )}
    </>
  );
}

/** Etapa 3 do INSS · Documentação: licenças, documentação-base e observações (textos do INSS ainda provisórios). */
export function EtapaDocumentacao({ id, numero, titulo, conteudo, bloqueado, alterar }: Base) {
  const inss = conteudo.inss ?? inssPadrao();
  const alterarInss = (mudanca: Partial<DadosInss>) => alterar({ ...conteudo, inss: { ...inss, ...mudanca } });
  return (
    <>
      <h3 id={`${id}-titulo-documentacao`} ref={titulo} tabIndex={-1}>
        {numero}. Documentação
      </h3>
      <fieldset className="grupo-formulario" disabled={bloqueado}>
        <legend>
          <strong>Licenças e afastamentos</strong>
        </legend>
        <label className="marcador">
          <input
            type="checkbox"
            checked={inss.licencas.possui}
            onChange={(evento) =>
              alterarInss({
                licencas: {
                  possui: evento.target.checked,
                  descricao: evento.target.checked ? inss.licencas.descricao : null,
                },
              })
            }
          />
          Houve licença não remunerada ou afastamento com suspensão do contrato
        </label>
        {inss.licencas.possui && (
          <label>
            Datas, tipo e período/vínculo de cada ocorrência
            <textarea
              id={`${id}-licencas`}
              maxLength={2000}
              required
              value={inss.licencas.descricao ?? ''}
              onChange={(evento) =>
                alterarInss({ licencas: { possui: true, descricao: textoOuNulo(evento.target.value) } })
              }
            />
          </label>
        )}
      </fieldset>
      <fieldset className="grupo-formulario" disabled={bloqueado}>
        <legend>
          <strong>Documentação-base e observações</strong>
        </legend>
        {(
          [
            ['nomeacao', 'Atos de nomeação e exoneração'],
            ['ctps', 'Contrato de trabalho, CTPS ou ficha funcional'],
            ['folha', 'Folhas de pagamento ou ficha financeira'],
            ['frequencia', 'Registros de frequência'],
          ] as const
        ).map(([campo, rotulo]) => (
          <label className="marcador" key={campo}>
            <input
              type="checkbox"
              checked={inss.documentacao[campo]}
              onChange={(evento) =>
                alterarInss({ documentacao: { ...inss.documentacao, [campo]: evento.target.checked } })
              }
            />
            {rotulo}
          </label>
        ))}
        <label>
          Outros documentos
          <input
            maxLength={200}
            value={inss.documentacao.outros ?? ''}
            onChange={(evento) =>
              alterarInss({ documentacao: { ...inss.documentacao, outros: textoOuNulo(evento.target.value) } })
            }
          />
        </label>
        <label>
          Observações
          <textarea
            maxLength={2000}
            value={inss.observacao ?? ''}
            onChange={(evento) => alterarInss({ observacao: textoOuNulo(evento.target.value) })}
          />
        </label>
      </fieldset>
    </>
  );
}
