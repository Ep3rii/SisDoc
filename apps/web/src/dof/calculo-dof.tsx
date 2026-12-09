import type { Ref } from 'react';
import { AjustesDeclaracao } from '../compartilhado/ajustes-declaracao';
import { dataTabela } from '../compartilhado/datas-tabela';
import { LegendaSiglas } from '../compartilhado/legenda-siglas';
import { campos, chaveCelula } from './contexto-editor-dof';
import { HistoricoPeriodo } from './historico-periodo';
import type { EditorDof } from './use-editor-dof';

/**
 * Etapa "Lançamentos" do assistente (fatia 10; US2 cenas 1 e 2): datas, acumulado anterior, tabela anual na largura
 * toda (gerada pelas datas, sem "Preparar" nem "Calcular"), legenda, totais ao vivo no rodapé e o painel do histórico,
 * só leitura. Enter desce para o ano seguinte; colar um bloco de valores preenche várias células. Nenhuma célula vira
 * zero sem a confirmação explícita (FR-012).
 */
export function EtapaLancamentos({
  e,
  pessoaId,
  vinculoId,
  titulo,
}: {
  e: EditorDof;
  pessoaId: string;
  vinculoId: string;
  titulo: Ref<HTMLHeadingElement>;
}) {
  const bloqueado = e.edicaoIndisponivel || !e.admissaoAtual;
  const totalVazios = e.vazios.length;
  const vaziosTodosConfirmados = totalVazios > 0 && e.vaziosPendentes.length === 0;
  return (
    <>
      <h3 id={`${e.id}-titulo-lancamentos`} ref={titulo} tabIndex={-1}>
        1. Lançamentos
      </h3>
      <details className="orientacoes-dof">
        <summary>Dados do servidor · Ajustar nesta declaração</summary>
        <AjustesDeclaracao
          fonte={e.fonteReferencia}
          ajustes={e.ajustesCadastro}
          onAlterar={e.alterarCadastro}
          bloqueado={bloqueado}
        />
        {!e.referencia && <p role="status">Carregando referência cadastral completa...</p>}
      </details>
      <fieldset disabled={bloqueado}>
        <div className="grade">
          <label>
            Início do período
            <input type="date" value={e.inicio} required onChange={(evento) => e.setInicio(evento.target.value)} />
          </label>
          <label>
            Fim do período
            <input
              id={`${e.id}-fim`}
              type="date"
              value={e.fim}
              required
              onChange={(evento) => e.setFim(evento.target.value)}
            />
          </label>
        </div>
        {e.admissaoAtual && e.inicio && e.inicio < e.admissaoAtual && (
          <p className="aviso">
            O início será ajustado à admissão ({dataTabela(e.admissaoAtual)}); confirme o ajuste na etapa Concluir.
          </p>
        )}
        {e.acumuladoNecessario && (
          <div className="grade separado">
            <label>
              T/S acumulado antes do período
              <input
                type="number"
                min="0"
                step="1"
                required
                value={e.anteriorTs}
                onChange={(evento) => e.setAnteriorTs(evento.target.value)}
              />
            </label>
            <label>
              P/F acumulado antes do período
              <input
                type="number"
                min="0"
                step="1"
                required
                value={e.anteriorPf}
                onChange={(evento) => e.setAnteriorPf(evento.target.value)}
              />
            </label>
            <label>
              Origem do acumulado anterior
              <input
                required
                value={e.origemAnterior}
                onChange={(evento) => e.setOrigemAnterior(evento.target.value)}
              />
            </label>
          </div>
        )}
      </fieldset>
      {!e.periodoValido && (
        <p id={`${e.id}-tabela`}>
          {e.admissaoAtual
            ? 'Informe o fim do período: a tabela anual aparece com um ano por linha.'
            : 'Admissão não informada na fonte: corrija o cadastro para calcular.'}
        </p>
      )}
      {e.periodoValido && (
        <section className="tabela-anual" aria-labelledby={`${e.id}-tabela-titulo`}>
          <h4 id={`${e.id}-tabela-titulo`}>Tabela anual</h4>
          <LegendaSiglas />
          <p>
            {e.anos.length} ano(s) no intervalo efetivo. Valores são dias, não datas. Enter desce para o ano seguinte; é
            possível colar valores de uma planilha.
          </p>
          <div
            className="tabela tabela-dof"
            id={`${e.id}-tabela`}
            role="region"
            aria-label="Tabela anual da DOF"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Ano</th>
                  <th scope="col">Intervalo</th>
                  {campos.map(([campo, nomeCampo]) => (
                    <th key={campo} scope="col">
                      {nomeCampo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {e.anos.map((ano) => {
                  const anoTexto = String(ano).padStart(4, '0');
                  const primeiroDia = `${anoTexto}-01-01`;
                  const ultimoDia = `${anoTexto}-12-31`;
                  const comeco = e.inicioEfetivo > primeiroDia ? e.inicioEfetivo : primeiroDia;
                  const termino = e.fim < ultimoDia ? e.fim : ultimoDia;
                  return (
                    <tr key={ano}>
                      <th scope="row">{ano}</th>
                      <td className="nowrap">
                        {dataTabela(comeco)} a {dataTabela(termino)}
                        {e.abrangencias[ano] === 'ano_civil' ? ' — lançamento anual integral' : ''}
                      </td>
                      {campos.map(([campo, nomeCampo]) => {
                        const chave = chaveCelula(ano, campo);
                        const valor = e.valores[ano]?.[campo] ?? '';
                        const destacada = e.destacarVazios && !valor.trim() && !e.vaziosConfirmados.has(chave);
                        return (
                          <td key={campo}>
                            <input
                              className={`dias-anuais${destacada ? ' vazio' : ''}`}
                              type="number"
                              min="0"
                              step="1"
                              inputMode="numeric"
                              disabled={bloqueado}
                              data-celula={chave}
                              aria-invalid={destacada || undefined}
                              aria-label={`${nomeCampo} em ${ano}`}
                              value={valor}
                              onChange={(evento) => e.atualizarCelula(ano, campo, evento.target.value)}
                              onKeyDown={(evento) => {
                                if (evento.key !== 'Enter') return;
                                evento.preventDefault();
                                const destino = evento.shiftKey ? ano - 1 : ano + 1;
                                evento.currentTarget
                                  .closest('table')
                                  ?.querySelector<HTMLInputElement>(`[data-celula="${chaveCelula(destino, campo)}"]`)
                                  ?.focus();
                              }}
                              onPaste={(evento) => {
                                if (e.colar(ano, campo, evento.clipboardData.getData('text/plain')))
                                  evento.preventDefault();
                              }}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalVazios > 0 && (
            <div className={`separado${e.destacarVazios && e.vaziosPendentes.length ? ' aviso erro' : ''}`}>
              <p id={`${e.id}-vazios-texto`} role={e.destacarVazios && e.vaziosPendentes.length ? 'alert' : undefined}>
                {totalVazios} campo(s) vazio(s) na tabela
                {e.destacarVazios && e.vaziosPendentes.length ? ', destacados' : ''}. Nada é preenchido sozinho:
                preencha os valores ou marque a confirmação abaixo.
              </p>
              <label className="marcador">
                <input
                  id={`${e.id}-vazios`}
                  type="checkbox"
                  checked={vaziosTodosConfirmados}
                  disabled={bloqueado}
                  aria-describedby={`${e.id}-vazios-texto`}
                  onChange={(evento) => e.confirmarVazios(evento.target.checked)}
                />
                Tratar estes {totalVazios} campos vazios como zero
              </label>
            </div>
          )}
          {e.anosExcluidos.length > 0 && e.calculoAlterado && (
            <div className="separado">
              <p className="aviso erro">
                Salvar removerá {e.anosExcluidos.length} ano(s) do rascunho anterior: {e.anosExcluidos.join(', ')}. Os
                valores anteriores permanecerão no registro de ajustes.
              </p>
              <label className="marcador">
                <input
                  id={`${e.id}-remocao`}
                  type="checkbox"
                  checked={e.confirmouRemocao}
                  disabled={bloqueado}
                  onChange={(evento) => e.setConfirmouRemocao(evento.target.checked)}
                />
                Confirmo a remoção desses anos do rascunho.
              </label>
            </div>
          )}
          {e.previaLocal.resultado && e.previaLocal.resultado.avisos.length > 0 && (
            <ul className="avisos-calculo">
              {e.previaLocal.resultado.avisos.map((aviso, indice) => (
                <li key={`${aviso.codigo}-${indice}`}>{aviso.mensagem}</li>
              ))}
            </ul>
          )}
          {e.previaLocal.erro && e.vaziosPendentes.length === 0 && (
            <p className="aviso erro" role="status">
              {e.previaLocal.erro}
            </p>
          )}
        </section>
      )}
      <HistoricoPeriodo
        pessoaId={pessoaId}
        vinculoId={vinculoId}
        inicio={e.inicioEfetivo || e.inicio}
        fim={e.fim}
        onErro={e.onErro}
      />
    </>
  );
}
