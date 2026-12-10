import type { ClipboardEvent, JSX, KeyboardEvent } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { LegendaSiglas } from '../../compartilhado/legenda-siglas';
import { campos, chaveCelula, type Campo } from '../contexto-editor-dof';
import type { EditorDof } from '../use-editor-dof';
import { AvisosCalculoDof, ConfirmacaoVaziosDof, RemocaoAnosDof } from './confirmacoes-tabela-dof';

type Props = { e: EditorDof; bloqueado: boolean };
type PropsCelula = Props & { ano: number; campo: Campo; nomeCampo: string };

/** Faixa do ano dentro do período efetivo: o primeiro e o último ano podem ser parciais. */
export function intervaloDoAno(ano: number, inicioEfetivo: string, fim: string): { comeco: string; termino: string } {
  const anoTexto = String(ano).padStart(4, '0');
  const primeiroDia = `${anoTexto}-01-01`;
  const ultimoDia = `${anoTexto}-12-31`;
  return {
    comeco: inicioEfetivo > primeiroDia ? inicioEfetivo : primeiroDia,
    termino: fim < ultimoDia ? fim : ultimoDia,
  };
}

/** Enter desce para o mesmo campo do ano seguinte; Shift+Enter sobe. */
function moverPorEnter(evento: KeyboardEvent<HTMLInputElement>, ano: number, campo: Campo): void {
  if (evento.key !== 'Enter') return;
  evento.preventDefault();
  const destino = evento.shiftKey ? ano - 1 : ano + 1;
  evento.currentTarget
    .closest('table')
    ?.querySelector<HTMLInputElement>(`[data-celula="${chaveCelula(destino, campo)}"]`)
    ?.focus();
}

/** Colar um bloco de valores preenche várias células; o colar padrão só é evitado quando o editor aceitou o bloco. */
function colarNaTabela(evento: ClipboardEvent<HTMLInputElement>, e: EditorDof, ano: number, campo: Campo): void {
  if (e.colar(ano, campo, evento.clipboardData.getData('text/plain'))) evento.preventDefault();
}

export function TabelaAnualDof({ e, bloqueado }: Props): JSX.Element {
  return (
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
            {e.anos.map((ano) => (
              <LinhaAnoDof key={ano} e={e} bloqueado={bloqueado} ano={ano} />
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmacaoVaziosDof e={e} bloqueado={bloqueado} />
      <RemocaoAnosDof e={e} bloqueado={bloqueado} />
      <AvisosCalculoDof e={e} />
    </section>
  );
}

function LinhaAnoDof({ e, bloqueado, ano }: Props & { ano: number }): JSX.Element {
  const { comeco, termino } = intervaloDoAno(ano, e.inicioEfetivo, e.fim);
  return (
    <tr>
      <th scope="row">{ano}</th>
      <td className="nowrap">
        {dataTabela(comeco)} a {dataTabela(termino)}
        {e.abrangencias[ano] === 'ano_civil' ? ' — lançamento anual integral' : ''}
      </td>
      {campos.map(([campo, nomeCampo]) => (
        <CelulaDiasDof key={campo} e={e} bloqueado={bloqueado} ano={ano} campo={campo} nomeCampo={nomeCampo} />
      ))}
    </tr>
  );
}

function CelulaDiasDof({ e, bloqueado, ano, campo, nomeCampo }: PropsCelula): JSX.Element {
  const chave = chaveCelula(ano, campo);
  const valor = e.valores[ano]?.[campo] ?? '';
  const destacada = e.destacarVazios && !valor.trim() && !e.vaziosConfirmados.has(chave);
  return (
    <td>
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
        onKeyDown={(evento) => moverPorEnter(evento, ano, campo)}
        onPaste={(evento) => colarNaTabela(evento, e, ano, campo)}
      />
    </td>
  );
}
