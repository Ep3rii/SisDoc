import { ROTULOS_DTC, type FichaServidor, type TipoDtc, type VinculoServidor } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { CalculoDof } from '../dof/calculo-dof';
import type { Servidor } from '../dtc/contexto';
import { api } from '../infraestrutura/api';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { DadosDe } from '../compartilhado/dados-de';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import type { Props, ProtecaoEdicao } from './contexto';
import { DocumentosDaPessoa, type AbrirDocumentoServidor } from './documentos-servidor';
import { Referencias } from './referencias';

type VinculoComMatricula = VinculoServidor & { matricula: string };

/** Mensagem própria para servidor sem vínculo, em vez de listas e seletores vazios. */
const SEM_VINCULO = 'Este servidor não tem vínculo cadastrado; não é possível calcular DOF nem preparar DTC.';

/** Ficha da pessoa: matrículas e seus vínculos, dependentes, documentos e consulta dos históricos. */
export function Detalhe({ pessoaId, vinculoInicial, csrf, podeSalvar, onFechar, onVoltarResultados, onNovaDtc, onAbrirDocumento, onErro, onLimpar, onPendente, confirmarSaida }: Props & ProtecaoEdicao & {
  pessoaId: string; vinculoInicial: string | null; csrf: string; podeSalvar: boolean;
  onFechar: () => void; onNovaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
  /** Volta à lista de resultados guardada em memória, sem refazer a busca. */
  onVoltarResultados?: () => void;
  /** Abre um documento de "Documentos deste servidor" na lista do grupo (fatia 5). */
  onAbrirDocumento?: AbrirDocumentoServidor;
}) {
  const [detalhe, setDetalhe] = useState<FichaServidor | null>(null);
  const [referenciaId, setReferenciaId] = useState<string | null>(null);
  const [vinculoDtc, setVinculoDtc] = useState('');
  const [vinculoCalculo, setVinculoCalculo] = useState<{ id: string; matricula: string; admissao: string } | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [lidoEm, setLidoEm] = useState<Date | null>(null);
  const [versao, setVersao] = useState(0);
  const trocarContexto = (acao: () => void) => {
    if (confirmarSaida()) { onPendente(false); acao(); }
  };
  useEffect(() => {
    let ativa = true;
    setDetalhe(null); setFalha(null);
    api.fichaServidor(pessoaId).then((ficha) => {
      if (!ativa) return;
      const vinculos = ficha.matriculas.flatMap((m) => m.vinculos);
      const selecionado = vinculos.find((item) => item.id === vinculoInicial) ?? (vinculos.length === 1 ? vinculos[0] : undefined);
      setVinculoDtc(selecionado?.id ?? '');
      setReferenciaId(selecionado?.id ?? null);
      setDetalhe(ficha);
      setLidoEm(new Date());
    }).catch((erro: unknown) => { if (ativa) setFalha(falhaDaLista(erro, onErro)); });
    return () => { ativa = false; };
  }, [pessoaId, vinculoInicial, versao, onErro]);

  const vinculos: VinculoComMatricula[] = detalhe?.matriculas.flatMap((m) => m.vinculos.map((v) => ({ ...v, matricula: m.matricula }))) ?? [];
  if (vinculoCalculo && detalhe) return <CalculoDof key={vinculoCalculo.id} pessoaId={pessoaId} vinculoId={vinculoCalculo.id}
    nome={detalhe.pessoa.nome} matricula={vinculoCalculo.matricula} admissao={vinculoCalculo.admissao}
    csrf={csrf} podeSalvar={podeSalvar} podeConferir={podeSalvar} onFechar={() => setVinculoCalculo(null)} onErro={onErro} onLimpar={onLimpar}
    onPendente={onPendente} confirmarSaida={confirmarSaida} />;
  const selecionadoDtc = vinculos.find((item) => item.id === vinculoDtc);
  /** Motivo dos botões de nova DTC desabilitados, ao lado deles (FR-032). */
  const motivoNovaDtc = vinculos.length > 1 && !selecionadoDtc ? 'Escolha o vínculo para DTC.' : null;
  const rotulo = (v: VinculoComMatricula) => `Matrícula ${v.matricula} — vínculo ${v.numeroVinculo}`;
  const opcoes = vinculos.map((item) => <option key={item.id} value={item.id}>{rotulo(item)}</option>);
  return <section className="painel ficha-servidor" aria-labelledby="detalhe-titulo">
    <div className="ficha-cabecalho">
      <div><h2 id="detalhe-titulo">Ficha do servidor</h2>
        {detalhe && <><h3>{detalhe.pessoa.nome}</h3>
          <p>CPF <span className="nowrap">{detalhe.pessoa.cpf}</span> · {detalhe.matriculas.length} matrícula(s) · {detalhe.totalVinculos} vínculo(s)</p>
          {lidoEm && <DadosDe momento={lidoEm} />}</>}
      </div>
      <div className="acoes">
        {onVoltarResultados && <button type="button" className="secundario" onClick={() => trocarContexto(onVoltarResultados)}>Voltar aos resultados</button>}
        <button type="button" className="secundario" onClick={() => trocarContexto(onFechar)}>Trocar servidor</button>
      </div>
    </div>
    {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar a ficha do servidor." detalhe={falha}
      onTentarDeNovo={() => { onLimpar(); setVersao((v) => v + 1); }} />
      : !detalhe ? <EstadoConteudo tipo="carregando" texto="Carregando ficha..." /> : <>
        {detalhe.matriculas.length === 0 && <p>Nenhuma matrícula cadastrada.</p>}
        {vinculos.length === 0 && <p className="aviso">{SEM_VINCULO}</p>}
        {detalhe.matriculas.map((matricula) => (
          <section key={matricula.matricula} aria-label={`Matrícula ${matricula.matricula}`}>
            <h3>Matrícula {matricula.matricula}{matricula.matricula2 ? ` (matrícula 2: ${matricula.matricula2})` : ''}</h3>
            {matricula.vinculos.length === 0 && <p>Nenhum vínculo nesta matrícula.</p>}
            {matricula.vinculos.map((vinculo) => {
              const selecionado = vinculo.id === vinculoInicial;
              return <article className={`ficha-vinculo${selecionado ? ' selecionado' : ''}`} key={vinculo.id}
                aria-label={`Vínculo ${vinculo.numeroVinculo} da matrícula ${matricula.matricula}`}>
                <div><h4>Vínculo {vinculo.numeroVinculo} — {[vinculo.cargo, vinculo.referencia].filter(Boolean).join(' / ')}</h4>
                  <p>{vinculo.situacao} · {vinculo.regimeJuridico}{vinculo.categoria ? ` · ${vinculo.categoria}` : ''}</p>
                  <p>{[vinculo.orgao, vinculo.setor].filter(Boolean).join(' / ') || 'Órgão / setor não informado'}</p>
                  <p>Admissão: {dataTabela(vinculo.admissao)} · Desligamento: {vinculo.desligamento ? dataTabela(vinculo.desligamento) : 'Não informado'}</p>
                  {(vinculo.classe || vinculo.nivel) && <p>Classe / nível: {[vinculo.classe, vinculo.nivel].filter(Boolean).join(' / ')}</p>}
                  {(vinculo.turno || vinculo.jornadaSemanal) && <p>Turno / jornada: {[vinculo.turno, vinculo.jornadaSemanal ? `${vinculo.jornadaSemanal} h semanais` : null].filter(Boolean).join(' / ')}</p>}
                </div>
                <button type="button" className={selecionado ? undefined : 'secundario'}
                  onClick={() => trocarContexto(() => { onLimpar(); setVinculoCalculo({ id: vinculo.id, matricula: matricula.matricula, admissao: vinculo.admissao }); })}>
                  Calcular DOF <span className="sr-only">da matrícula {matricula.matricula}, vínculo {vinculo.numeroVinculo}</span>
                </button>
              </article>;
            })}
          </section>
        ))}
        <section className="separado" aria-labelledby="dependentes-titulo"><h3 id="dependentes-titulo">Dependentes</h3>
          {detalhe.dependentes.length === 0 ? <p>Nenhum dependente cadastrado.</p> : <div className="tabela"><table>
            <thead><tr><th scope="col">Nome</th><th scope="col">CPF do dependente</th><th scope="col">Parentesco</th><th scope="col">Nascimento</th></tr></thead>
            <tbody>{detalhe.dependentes.map((d) => <tr key={d.seq}><td>{d.nome}</td><td>{d.cpf ?? 'Não consta'}</td><td>{d.parentesco}</td><td>{dataTabela(d.dataNascimento)}</td></tr>)}</tbody>
          </table></div>}
        </section>
        <section className="separado" aria-labelledby="outro-documento"><h3 id="outro-documento">Emitir outro documento</h3>
          {/* Sem vínculo, o aviso do topo da ficha já explica: a seção não repete a mensagem. */}
          {vinculos.length === 0 ? <p>Indisponível sem vínculo cadastrado.</p> : podeSalvar ? <>
            {vinculos.length > 1 && <label>Vínculo para DTC<select value={vinculoDtc} onChange={(e) => trocarContexto(() => setVinculoDtc(e.target.value))}>
              <option value="">Escolha o vínculo</option>{opcoes}
            </select></label>}
            <div className="acoes">{(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const).map((tipo) =>
              <button type="button" className="secundario" key={tipo} disabled={!selecionadoDtc}
                aria-describedby={motivoNovaDtc ? 'motivo-nova-dtc' : undefined} onClick={() => {
                if (selecionadoDtc) trocarContexto(() => onNovaDtc(tipo, {
                  pessoaId, vinculoId: selecionadoDtc.id, nome: detalhe.pessoa.nome, matricula: selecionadoDtc.matricula,
                }));
              }}>{`Nova ${ROTULOS_DTC[tipo]}`}</button>)}
              <MotivoBloqueio id="motivo-nova-dtc" motivo={motivoNovaDtc} /></div>
          </> : <p>Seu perfil permite consultar documentos existentes, mas não criar novos.</p>}
        </section>
        <DocumentosDaPessoa pessoaId={pessoaId} onErro={onErro} onLimpar={onLimpar}
          {...(onAbrirDocumento ? { onAbrirDocumento } : {})} />
        <section className="separado" aria-label="Históricos e dados completos">
          <h3>Históricos e dados completos ({detalhe.totalHistoricoFuncional} registros funcionais)</h3>
          {vinculos.length === 0 ? <p>Sem vínculo, não há históricos para consultar.</p> : <label>Dados de referência do vínculo<select value={referenciaId ?? ''} onChange={(e) => trocarContexto(() => setReferenciaId(e.target.value || null))}>
            <option value="">Selecionar para consultar dados completos</option>{opcoes}
          </select></label>}
          {referenciaId && <Referencias key={referenciaId} pessoaId={pessoaId} vinculoId={referenciaId} onErro={onErro} />}
        </section>
      </>}
  </section>;
}
