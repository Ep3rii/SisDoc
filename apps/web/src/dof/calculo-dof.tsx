import { BlocosDof } from './blocos-dof';
import { ConfirmacaoInicioDof } from './confirmacao-inicio-dof';
import { abas, campos, tamanhoPagina, type Props } from './contexto-editor-dof';
import { DevolverRascunhoDof, UltimaDevolucaoDof } from './devolucao-dof';
import { EncaminhamentoDof } from './encaminhamento-dof';
import { VerificacaoConferenciaDof } from './preconferencia-dof';
import { ProcessoDof } from './processo-dof';
import { useEditorDof } from './use-editor-dof';
import { AjustesDeclaracao } from '../compartilhado/ajustes-declaracao';
import { useEffect, useRef, useState } from 'react';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { renderizarPreviaDof } from '@sisdoc/templates';
import { dataTabela } from '../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { PainelEmissao } from '../documentos/emissao';
import type { SituacaoEmissao } from '@sisdoc/contratos';
import { NOME_DOF } from '../compartilhado/glossario';
import { LegendaSiglas } from '../compartilhado/legenda-siglas';

/** Apresenta editor e prévia DOF sem desmontar painéis ocultos ou perder edições pendentes. */
export function CalculoDof(props: Props) {
  const [processoEdicao, setProcessoEdicao] = useState<string | null | undefined>(undefined);
  const [emitida, setEmitida] = useState<SituacaoEmissao | null>(null);
  const { ajustesCadastro, alterarCadastro, fonteEdicao, fonteReferencia, fonteCompleta, referencia, previaLocal, id, rascunho, nome, matricula, admissaoAtual, somenteLeitura, podeSalvar, onErro, onLimpar, resultado, aba, setAba, csrf, calculoPendente, blocosPendentes, encaminhamentoPendente, operacaoEncaminhamento, operacaoConferencia, ocupado, edicaoIndisponivel, setRascunho, onPendente, marcarProcesso, bloqueioCalculo, inicio, setInicio, setTabela, invalidar, fim, setFim, preparar, calcular, tabela, inicioEfetivo, anteriorTs, setAnteriorTs, anteriorPf, setAnteriorPf, origemAnterior, setOrigemAnterior, pagina, anosPagina, abrangencias, valores, atualizar, setPagina, confirmado, setConfirmado, marcarCalculo, resultadoSalvo, mensagem, pedidoCalculado, salvar, bloqueioSalvar, anosExcluidos, confirmouRemocao, setConfirmouRemocao, motivo, setMotivo, destinoPrevia, setFontePrevia, processoPendente, marcarBlocos, setProvaPrevia, setOcupado, provaPrevia, marcarConferencia, onFechar, marcarEncaminhamento, setOperacaoEncaminhamento, setDestinoPrevia, confirmarSaida, rascunhoInicial } = useEditorDof(props);
  const calculoAlterado = Boolean(pedidoCalculado && resultado
    && (!rascunho || JSON.stringify(pedidoCalculado) !== JSON.stringify(rascunho.entrada)));
  // A criação dispensa o motivo (D4, FR-011); só a alteração de um rascunho salvo o exige.
  const exigeMotivo = Boolean(rascunho) && calculoAlterado;
  const salvarDesabilitado = bloqueioSalvar || !resultado || !pedidoCalculado || !calculoAlterado || (exigeMotivo && !motivo.trim());
  /** Ações vindas da lista (flags da API) ou, na DOF nova do próprio autor, da matriz. */
  /** Ações vindas de quem abre o editor; sem a flag, a ação fica negada (FR-035). */
  const podeConferir = props.podeConferir ?? false;
  const podeEmitir = props.podeEmitir ?? false;
  const podeDevolver = props.podeDevolver ?? false;
  const nomeAba = (codigo: typeof abas[number][0]) => abas.find(([atual]) => atual === codigo)?.[1] ?? codigo;
  /**
   * Motivo do bloqueio de "Salvar" em texto, ao lado do botão (FR-032), na mesma ordem de
   * `bloqueioSalvar`: primeiro o que impede editar, depois o que falta no próprio cálculo.
   * Nada enquanto a gravação corre ("Salvando...").
   */
  const semAdmissao = 'Admissão não informada na fonte: corrija o cadastro para calcular.';
  /** O que impede editar o cálculo agora (comum a Preparar, Calcular e Salvar); operação em andamento vem antes. */
  const motivoEdicao = ocupado ? null
    : operacaoEncaminhamento || operacaoConferencia ? 'Aguarde a operação em andamento.'
      : edicaoIndisponivel ? (somenteLeitura ? (rascunho?.encaminhamento ? 'Rascunho encaminhado: somente leitura.' : 'Somente leitura.')
        : `Rascunho encaminhado: recolha o encaminhamento na aba ${nomeAba('conferencia')} para editar.`)
        : blocosPendentes ? `Salve ou descarte as alterações da aba ${nomeAba('blocos')}.`
          : processoPendente ? `Salve ou descarte as alterações do processo na aba ${nomeAba('dados')}.`
            : encaminhamentoPendente ? `Conclua ou descarte o encaminhamento na aba ${nomeAba('conferencia')}.`
              : null;
  /** Motivo de "Preparar tabela anual" e "Calcular DOF" bloqueados pelo fieldset (FR-032). */
  const motivoCalculo = !bloqueioCalculo || ocupado ? null : motivoEdicao ?? (!admissaoAtual ? semAdmissao : null);
  const motivoSalvar = !salvarDesabilitado || ocupado ? null
    : motivoEdicao
      ?? (!resultado || !pedidoCalculado ? (!admissaoAtual ? semAdmissao : 'Calcule a DOF para salvar.')
        : !calculoAlterado ? 'Nenhuma alteração para salvar.'
          : exigeMotivo && !motivo.trim() ? `Informe o motivo na aba ${nomeAba('tabela')}.`
            : null);
  // Aberto direto por "Copiar como rascunho": o foco vai para o título do editor (L8).
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (props.focarTitulo) titulo.current?.focus(); }, [props.focarTitulo]);
  // Emitida por "Emitir agora": o botão que abriu o diálogo saiu da tela; o foco vai para o novo título.
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (emitida) tituloEmitida.current?.focus(); }, [emitida]);
  if (emitida) {
    return (
      <section className="painel" aria-labelledby="dof-emitida-titulo">
        <h2 id="dof-emitida-titulo" ref={tituloEmitida} tabIndex={-1}>DOF emitida</h2>
        <p>{rascunho?.nome ?? nome} — matrícula {rascunho?.matricula ?? matricula}.</p>
        <PainelEmissao situacao={emitida} onErro={onErro} onLimpar={onLimpar} />
        <button type="button" className="secundario" onClick={() => { onPendente(false); onFechar(); }}>Voltar às DOFs</button>
      </section>
    );
  }
  return (
    <section className="estudio-dof" aria-labelledby="calculo-dof-titulo">
      <div className="area-dof">
      <div className="editor-dof">
      <p className="identificador-documento">DOF · {NOME_DOF}</p>
      <h2 id="calculo-dof-titulo" ref={titulo} tabIndex={-1}>DOF — {rascunho?.nome ?? nome}</h2>
      <p>{rascunho?.nome ?? nome} — matrícula {rascunho?.matricula ?? matricula}. Admissão na fonte: {admissaoAtual ? dataTabela(admissaoAtual) : 'não informada'}.</p>
      {rascunho && <p>{somenteLeitura && rascunho.encaminhamento ? 'Rascunho encaminhado' : 'Rascunho'} — revisão {rascunho.revisao}. Ainda não conferido nem emitido.</p>}
      {rascunho && podeSalvar && !somenteLeitura
        && <UltimaDevolucaoDof rascunho={rascunho} onErro={onErro} onLimpar={onLimpar} />}
      {rascunho && admissaoAtual !== rascunho.resultado.admissaoConsiderada && (
        <p className="aviso erro" role="alert">
          A admissão considerada no resultado salvo foi {dataTabela(rascunho.resultado.admissaoConsiderada)}, diferente da fonte atual.
          {somenteLeitura
            ? ' Solicite ao autor o recolhimento e a conferência dos dados.'
            : admissaoAtual ? ' Prepare a tabela e confira novamente antes de salvar.' : ' A edição está indisponível até a correção na fonte.'}
        </p>
      )}
      <details className="orientacoes-dof">
        <summary>Cálculo e prévia — salvar, conferir e emitir em etapas</summary>
        <p>Regra provisória (planilha). O cálculo não grava dados; salvar cria apenas um rascunho, sem conferir ou emitir.</p>
        <p>As ocorrências da fonte não são carregadas automaticamente. Confira os registros e informe os dias de cada intervalo; campos vazios serão tratados como zero somente após sua confirmação.</p>
      </details>
      <nav className="abas-dof" role="tablist" aria-label="Seções da DOF">
        {abas.map(([codigo, titulo], indice) => (
          <button key={codigo} type="button" role="tab" id={`${id}-aba-${codigo}`} aria-controls={`${id}-painel-${codigo}`}
            aria-selected={aba === codigo} tabIndex={aba === codigo ? 0 : -1} onClick={() => setAba(codigo)}
            onKeyDown={(evento) => {
              let destino: number;
              if (evento.key === 'ArrowRight') destino = (indice + 1) % abas.length;
              else if (evento.key === 'ArrowLeft') destino = (indice + abas.length - 1) % abas.length;
              else if (evento.key === 'Home') destino = 0;
              else if (evento.key === 'End') destino = abas.length - 1;
              else return;
              evento.preventDefault();
              setAba(abas[destino][0]);
              evento.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[destino]?.focus();
            }}>{titulo}</button>
        ))}
      </nav>
      <div role="tabpanel" id={`${id}-painel-dados`} aria-labelledby={`${id}-aba-dados`} hidden={aba !== 'dados'}>
        <AjustesDeclaracao fonte={fonteReferencia} ajustes={ajustesCadastro} onAlterar={alterarCadastro}
          bloqueado={bloqueioSalvar} />
        {!referencia && <p role="status">Carregando referência cadastral completa...</p>}
        {rascunho && (podeSalvar || somenteLeitura) && (
          <ProcessoDof rascunho={rascunho} csrf={csrf}
            bloqueado={calculoPendente || blocosPendentes || encaminhamentoPendente
              || operacaoEncaminhamento || operacaoConferencia || ocupado}
            somenteLeitura={edicaoIndisponivel}
            onAtualizar={setRascunho} onPendente={marcarProcesso} onEdicao={setProcessoEdicao} onErro={onErro} onLimpar={onLimpar} />
        )}
      </div>
      <div role="tabpanel" id={`${id}-painel-periodo`} aria-labelledby={`${id}-aba-periodo`} hidden={aba !== 'periodo'}>
        <fieldset disabled={bloqueioCalculo}>
          <div className="grade">
            <label>Início do período<input type="date" value={inicio} required onChange={(evento) => { setInicio(evento.target.value); setTabela(null); invalidar(); }} /></label>
            <label>Fim do período<input type="date" value={fim} required onChange={(evento) => { setFim(evento.target.value); setTabela(null); invalidar(); }} /></label>
          </div>
          <button type="button" className="secundario" onClick={preparar}
            aria-describedby={motivoCalculo ? `${id}-motivo-preparar` : undefined}>Preparar tabela anual</button>
          <MotivoBloqueio id={`${id}-motivo-preparar`} motivo={motivoCalculo} />
        </fieldset>
      </div>
      <div role="tabpanel" id={`${id}-painel-tabela`} aria-labelledby={`${id}-aba-tabela`} hidden={aba !== 'tabela'}>
      <form onSubmit={calcular} noValidate>
        <fieldset disabled={bloqueioCalculo}>
          {!tabela && <p>Informe o período e prepare a tabela anual na aba Período.</p>}
          {tabela && (
            <>
              {admissaoAtual && inicio < admissaoAtual && <p className="aviso">O início será ajustado à admissão; confira o aviso no resultado.</p>}
              {admissaoAtual && inicioEfetivo > admissaoAtual && (
                <div className="grade separado">
                  <label>T/S acumulado antes do período<input type="number" min="0" step="1" required value={anteriorTs} onChange={(evento) => { setAnteriorTs(evento.target.value); invalidar(); }} /></label>
                  <label>P/F acumulado antes do período<input type="number" min="0" step="1" required value={anteriorPf} onChange={(evento) => { setAnteriorPf(evento.target.value); invalidar(); }} /></label>
                  <label>Origem do acumulado anterior<input required value={origemAnterior} onChange={(evento) => { setOrigemAnterior(evento.target.value); invalidar(); }} /></label>
                </div>
              )}
            </>
          )}
        </fieldset>
        {/* A tabela fica fora do fieldset desabilitado: em leitura a região continua rolável pelo teclado e a
            paginação dos anos continua disponível; cada campo é desabilitado individualmente. */}
        {tabela && (
          <>
              <LegendaSiglas />
              <p>{tabela.anos.length} ano(s) no intervalo efetivo. Exibindo {pagina * tamanhoPagina + 1} a {Math.min((pagina + 1) * tamanhoPagina, tabela.anos.length)}. Valores são dias, não datas.</p>
              <div className="tabela" role="region" aria-label="Tabela anual da DOF" tabIndex={0}><table>
                <thead><tr><th scope="col">Ano</th><th scope="col">Intervalo</th>{campos.map(([campo, titulo]) => <th key={campo} scope="col">{titulo}</th>)}</tr></thead>
                <tbody>{anosPagina.map((ano) => {
                  const anoTexto = String(ano).padStart(4, '0');
                  const primeiroDia = `${anoTexto}-01-01`;
                  const ultimoDia = `${anoTexto}-12-31`;
                  const comeco = inicioEfetivo > primeiroDia ? inicioEfetivo : primeiroDia;
                  const termino = fim < ultimoDia ? fim : ultimoDia;
                  return (
                    <tr key={ano}>
                      <th scope="row">{ano}</th><td>{dataTabela(comeco)} a {dataTabela(termino)}{abrangencias[ano] === 'ano_civil' ? ' — lançamento anual integral' : ''}</td>
                      {campos.map(([campo, titulo]) => (
                        <td key={campo}><input className="dias-anuais" type="number" min="0" step="1" inputMode="numeric"
                          disabled={bloqueioCalculo}
                          aria-label={`${titulo} em ${ano}`} value={valores[ano]?.[campo] ?? ''}
                          onChange={(evento) => atualizar(ano, campo, evento.target.value)} /></td>
                      ))}
                    </tr>
                  );
                })}</tbody>
              </table></div>
              <div className="acoes">
                <button type="button" className="secundario" disabled={pagina === 0} onClick={() => setPagina((atual) => atual - 1)}>Anos anteriores</button>
                <button type="button" className="secundario" disabled={(pagina + 1) * tamanhoPagina >= tabela.anos.length} onClick={() => setPagina((atual) => atual + 1)}>Próximos anos</button>
              </div>
          </>
        )}
        <fieldset disabled={bloqueioCalculo}>
          {tabela && (
            <>
              <label className="marcador"><input type="checkbox" checked={confirmado} required onChange={(evento) => {
                if (evento.target.checked) { setConfirmado(true); marcarCalculo(true); }
                else invalidar();
              }} />
                Confirmei todos os anos e intervalos parciais; campos vazios representam zero.</label>
              <button type="submit" aria-describedby={motivoCalculo ? `${id}-motivo-calcular` : undefined}>{ocupado ? 'Calculando...' : 'Calcular DOF'}</button>
              <MotivoBloqueio id={`${id}-motivo-calcular`} motivo={motivoCalculo} />
            </>
          )}
        </fieldset>
      </form>
      {resultado && (
        <section className="separado" aria-labelledby="resultado-dof-titulo">
          <h4 id="resultado-dof-titulo">{resultadoSalvo ? 'Resultado salvo' : 'Resultado provisório'}</h4>
          <p>Admissão considerada: {dataTabela(resultado.admissaoConsiderada)}. Período efetivo: {dataTabela(resultado.periodo.inicioEfetivo)} a {dataTabela(resultado.periodo.fim)}. Regra {resultado.regra.codigo}, versão {resultado.regra.versao}.</p>
          <ul>{resultado.avisos.map((aviso, indice) => <li key={`${aviso.codigo}-${indice}`}>{aviso.mensagem}</li>)}</ul>
          <p>Dias do período: <strong>{resultado.totais.diasBrutos.toLocaleString('pt-BR')}</strong>. Tempo líquido de contribuição: <strong>{resultado.totais.totalContribuicao.toLocaleString('pt-BR')}</strong> dias. Efetivo exercício: <strong>{resultado.totais.efetivoExercicio.toLocaleString('pt-BR')}</strong> dias.</p>
          <LegendaSiglas />
          <div className="tabela" role="region" aria-label="Resultado anual da DOF" tabIndex={0}><table>
            <thead><tr><th scope="col">Ano</th><th scope="col">Dias do período</th><th scope="col">Faltas</th><th scope="col">T/S</th><th scope="col">P/F</th><th scope="col">I/P</th><th scope="col">Outros</th><th scope="col">Contribuição</th><th scope="col">Efetivo exercício</th><th scope="col">PB</th><th scope="col">PV</th><th scope="col">Licença-prêmio</th></tr></thead>
            <tbody>{resultado.periodo.linhas.map((linha) => (
              <tr key={linha.ano}><th scope="row">{linha.ano}</th><td>{linha.diasBrutos}</td><td>{linha.faltas}</td><td>{linha.ts}</td><td>{linha.pf}</td><td>{linha.ip}</td><td>{linha.outros}</td><td>{linha.contribuicao}</td><td>{linha.efetivoExercicio}</td><td>{linha.pb}</td><td>{linha.pv}</td><td>{linha.licencaPremio}</td></tr>
            ))}</tbody>
          </table></div>
          <h5>Linhas condicionais de referência</h5>
          {resultado.declaracao.length ? <ul>{resultado.declaracao.map((linha) => <li key={linha}>{linha}</li>)}</ul> : <p>Não há linhas para os totais informados.</p>}
        </section>
      )}
      {podeSalvar && resultado && pedidoCalculado && (
        <form id={`${id}-salvar`} className="separado" onSubmit={salvar} noValidate>
          <fieldset disabled={bloqueioSalvar}>
            {anosExcluidos.length > 0 && (
              <>
                <p className="aviso erro">
                  Salvar removerá {anosExcluidos.length} ano(s) do rascunho anterior:
                  {' '}{anosExcluidos.join(', ')}. Os valores anteriores permanecerão no registro de ajustes.
                </p>
                <label className="marcador">
                  <input type="checkbox" checked={confirmouRemocao} required
                    onChange={(evento) => { setConfirmouRemocao(evento.target.checked); marcarCalculo(true); }} />
                  Confirmo a remoção desses anos do rascunho.
                </label>
              </>
            )}
            {exigeMotivo && <label>Motivo dos lançamentos ou da alteração
              <textarea value={motivo} onChange={(evento) => { setMotivo(evento.target.value); marcarCalculo(true); }} maxLength={2000} required />
            </label>}
          </fieldset>
        </form>
      )}
      </div>
      <div role="tabpanel" id={`${id}-painel-blocos`} aria-labelledby={`${id}-aba-blocos`} hidden={aba !== 'blocos'}>
        {!rascunho && <p>Salve o rascunho para adicionar os blocos de texto.</p>}
      {rascunho && (podeSalvar || somenteLeitura) && (
        <BlocosDof rascunho={rascunho} csrf={csrf} destinoPrevia={destinoPrevia} onFonte={setFontePrevia}
          previaLocal={previaLocal} ajustesCadastro={ajustesCadastro} fonteEdicao={fonteCompleta ?? undefined} processoEdicao={processoEdicao}
          bloqueado={calculoPendente || processoPendente || encaminhamentoPendente
            || operacaoEncaminhamento || operacaoConferencia || ocupado}
          previaBloqueada={operacaoConferencia}
          somenteLeitura={edicaoIndisponivel}
          onAtualizar={setRascunho} onPendente={marcarBlocos} onPrevia={setProvaPrevia} onErro={onErro} onLimpar={onLimpar} />
      )}
      </div>
      <div role="tabpanel" id={`${id}-painel-conferencia`} aria-labelledby={`${id}-aba-conferencia`} hidden={aba !== 'conferencia'}>
      {!rascunho && <p>Salve o rascunho antes de encaminhar ou conferir a DOF.</p>}
      {rascunho && somenteLeitura && !podeConferir && !(rascunho.encaminhamento && podeDevolver) && (
        <p className="aviso">Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.</p>
      )}
      {rascunho && (podeSalvar || somenteLeitura) && (
        <ConfirmacaoInicioDof rascunho={rascunho} csrf={csrf}
          bloqueado={calculoPendente || blocosPendentes || processoPendente || encaminhamentoPendente
            || operacaoEncaminhamento || operacaoConferencia || ocupado}
          somenteLeitura={edicaoIndisponivel}
          onAtualizar={setRascunho} onOcupado={setOcupado} onErro={onErro} onLimpar={onLimpar} />
      )}
      {rascunho && podeConferir && (
        <VerificacaoConferenciaDof rascunho={rascunho} csrf={csrf} podeConferir={podeConferir} podeEmitir={podeEmitir}
          resumo={{ servidor: rascunho.nome, matricula: rascunho.matricula,
            vinculo: fonteCompleta?.numeroVinculo ?? null,
            situacao: rascunho.encaminhamento ? `Rascunho encaminhado a ${rascunho.encaminhamento.destinatarioNome}` : 'Rascunho, ainda não conferido' }}
          onEmitido={(situacao) => { marcarConferencia(false); onPendente(false); setEmitida(situacao); }}
          provaFonte={provaPrevia?.documentoId === rascunho.id && provaPrevia.revisao === rascunho.revisao
            ? provaPrevia.provaFonte : undefined}
          bloqueado={calculoPendente || blocosPendentes || processoPendente || encaminhamentoPendente
            || operacaoEncaminhamento || ocupado}
          onOcupado={marcarConferencia}
          onConferido={() => {
            marcarConferencia(false);
            onFechar('DOF conferida. Consulte-a em DOFs conferidas para revisão e emissão pelo coordenador, conforme as aprovações do modelo e da regra.');
          }} onErro={onErro} onLimpar={onLimpar} />
      )}
      {rascunho && podeSalvar && !somenteLeitura && (
        <EncaminhamentoDof rascunho={rascunho} csrf={csrf}
          bloqueado={calculoPendente || blocosPendentes || processoPendente || operacaoConferencia || ocupado}
          onAtualizar={setRascunho} onPendente={marcarEncaminhamento} onOcupado={setOperacaoEncaminhamento}
          onErro={onErro} onLimpar={onLimpar} />
      )}
      {rascunho && somenteLeitura && rascunho.encaminhamento && podeDevolver && (
        <DevolverRascunhoDof rascunho={rascunho} csrf={csrf}
          bloqueado={ocupado || operacaoConferencia} onPendente={marcarEncaminhamento} onOcupado={setOperacaoEncaminhamento}
          onDevolvido={() => onFechar('Rascunho devolvido para ajustes. Ele continua não conferido.')}
          onErro={onErro} onLimpar={onLimpar} />
      )}
      </div>
      </div>
      <aside className="painel-previa" aria-label="Prévia do documento">
        <p className="identificador-documento">Prévia do documento · sem validade oficial</p>
        {!rascunho && <p>Prévia de edição não salva. Salvar é uma ação separada.</p>}
        {!rascunho && ('erro' in previaLocal ? <p className="aviso" role="status">{previaLocal.erro}</p> :
          <PreviaDocumento titulo="Prévia provisória da DOF" html={renderizarPreviaDof({
            nome: fonteEdicao.nome, matricula: fonteEdicao.matricula, revisao: 1,
            resultado: previaLocal.resultado, blocos: [], processo: null,
            ...(fonteCompleta ? { fonte: fonteCompleta } : {}),
          })} />)}
        <div ref={setDestinoPrevia} />
      </aside>
      </div>
      <footer className="barra-totais" aria-label="Totais calculados da DOF">
        <dl>
          <div><dt>Dias no período</dt><dd>{resultado?.totais.diasBrutos.toLocaleString('pt-BR') ?? '—'}</dd></div>
          <div><dt>Deduções de contribuição</dt><dd>{resultado?.periodo.linhas.reduce((total, linha) => total + linha.deducaoContribuicao, 0).toLocaleString('pt-BR') ?? '—'}</dd></div>
          <div><dt>Efetivo exercício</dt><dd>{resultado?.totais.efetivoExercicio.toLocaleString('pt-BR') ?? '—'}</dd></div>
          <div><dt>Contribuição</dt><dd>{resultado?.totais.totalContribuicao.toLocaleString('pt-BR') ?? '—'}</dd></div>
        </dl>
        <div className="acoes">
          {podeSalvar && !somenteLeitura && <button type="submit" form={`${id}-salvar`} className="secundario"
            aria-describedby={motivoSalvar ? `${id}-motivo-salvar` : undefined}
            disabled={salvarDesabilitado}>{ocupado ? 'Salvando...' : rascunho ? 'Salvar alterações' : 'Salvar rascunho'}</button>}
          {podeSalvar && !somenteLeitura && motivoSalvar && <span id={`${id}-motivo-salvar`} className="motivo-bloqueio">{motivoSalvar}</span>}
        </div>
      </footer>
      {mensagem && <p className="aviso sucesso" role="status">{mensagem}</p>}
      <div className="acoes"><button type="button" className="secundario" disabled={ocupado || operacaoEncaminhamento || operacaoConferencia} onClick={() => {
        if (confirmarSaida()) { onPendente(false); onFechar(); }
      }}>
        {somenteLeitura && rascunho?.encaminhamento ? 'Voltar aos encaminhados' : rascunhoInicial ? 'Voltar aos rascunhos' : 'Fechar cálculo'}
      </button></div>
    </section>
  );
}
