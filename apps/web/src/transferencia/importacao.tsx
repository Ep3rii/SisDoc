// Tela da importação única (spec 000-baseline, US4): envia o pacote no layout do SisDoc,
// mostra a validação, grava a carga e permite desfazer. Sem campo de origem; nada é corrigido.
import {
  cargaResumoSchema, ocorrenciaCargaSchema, relatorioCargaSchema, TABELAS_CARGA,
  type CargaResumo, type OcorrenciaCarga, type RelatorioCarga, type TabelaCarga,
} from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Abas } from '../compartilhado/abas';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { dataTabela } from '../compartilhado/datas-tabela';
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

const nomesOcorrencia: Record<OcorrenciaCarga['tipo'], string> = {
  rejeitada: 'Rejeitada',
  divergente: 'Divergente',
  removida: 'Ausente do pacote completo',
};

const nomesSituacao: Record<CargaResumo['situacao'], string> = {
  validada: 'Validada',
  gravada: 'Gravada',
  falhou: 'Falhou',
  desfeita: 'Desfeita',
};

const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
type RespostaCarga = z.infer<typeof respostaCargaSchema>;
const paginaCargasSchema = z.strictObject({ itens: z.array(cargaResumoSchema), proximoCursor: z.string().nullable() });
const abasSchema = z.array(z.string().min(1).max(200)).min(1);

function Relatorio({ relatorio, gravado }: { relatorio: RelatorioCarga; gravado: boolean }) {
  const tabelas = TABELAS_CARGA.filter((tabela) => relatorio.contagens[tabela]);
  const total = relatorio.ocorrencias.length + relatorio.ocorrenciasOmitidas;
  return (
    <div className="painel relatorio-importacao" role="status">
      <h3>{gravado ? 'Carga gravada' : 'Validação concluída — nada foi gravado'}</h3>
      <div className="tabela">
        <table>
          <thead><tr><th scope="col">Tabela</th><th scope="col">Linhas</th><th scope="col">Incluir</th><th scope="col">Alterar</th>
            <th scope="col">Inalteradas</th><th scope="col">Rejeitadas</th><th scope="col">Divergentes</th></tr></thead>
          <tbody>
            {tabelas.map((tabela) => {
              const c = relatorio.contagens[tabela]!;
              return <tr key={tabela}><th scope="row">{nomesTabela[tabela]}</th><td>{c.linhas}</td><td>{c.incluir}</td><td>{c.alterar}</td>
                <td>{c.inalteradas}</td><td>{c.rejeitadas}</td><td>{c.divergentes}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
      {!relatorio.podeGravar && <p className="aviso">Nada a incluir ou alterar: o banco já está igual a este pacote.</p>}
      {total > 0 && (
        <details open={total <= 20}>
          <summary>{total} ocorrência(s) para conferência na origem</summary>
          <Ocorrencias itens={relatorio.ocorrencias} />
          {relatorio.ocorrenciasOmitidas > 0 && <p>Mais {relatorio.ocorrenciasOmitidas} ocorrência(s) fora desta prévia; após gravar, todas ficam na carga.</p>}
        </details>
      )}
    </div>
  );
}

function Ocorrencias({ itens }: { itens: readonly OcorrenciaCarga[] }) {
  return <div className="tabela">
    <table>
      <thead><tr><th scope="col">Tabela</th><th scope="col">Linha</th><th scope="col">Tipo</th><th scope="col">Motivo</th></tr></thead>
      <tbody>
        {itens.map((item, indice) => (
          <tr key={indice}><td>{nomesTabela[item.tabela]}</td><td>{item.posicao ?? '—'}</td><td>{nomesOcorrencia[item.tipo]}</td><td>{item.motivo}</td></tr>
        ))}
      </tbody>
    </table>
  </div>;
}

function Cargas({ csrf, versao, onErro, onMensagem, onAlterada }: {
  csrf: string; versao: number; onErro: (erro: unknown) => void; onMensagem: (mensagem: string) => void; onAlterada: () => void;
}) {
  const [pagina, setPagina] = useState<z.infer<typeof paginaCargasSchema> | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [falha, setFalha] = useState<string | null>(null);
  const [detalhe, setDetalhe] = useState<{ id: string; itens: OcorrenciaCarga[] } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let ativa = true;
    setFalha(null);
    const consulta = new URLSearchParams({ limite: '20', ...(cursor ? { cursor } : {}) });
    requisitar(`admin/cargas?${consulta}`).then((dados) => { if (ativa) setPagina(validar(paginaCargasSchema, dados)); })
      .catch((erro: unknown) => {
        if (!ativa) return;
        // Sessão expirada segue o tratamento global (volta ao login); as demais falhas ficam só no painel,
        // para não deixar um alerta global antigo depois de uma nova tentativa bem-sucedida.
        if (erro instanceof ErroApi && erro.status === 401) { onErro(erro); return; }
        setFalha(erro instanceof Error ? erro.message : 'Erro inesperado.');
      });
    return () => { ativa = false; };
  }, [cursor, versao, onErro]);

  async function verOcorrencias(id: string) {
    try {
      setDetalhe({ id, itens: validar(z.array(ocorrenciaCargaSchema), await requisitar(`admin/cargas/${id}/ocorrencias`)) });
    } catch (erro) { onErro(erro); }
  }

  async function desfazer(carga: CargaResumo) {
    if (!window.confirm('Desfazer esta carga? Os registros incluídos por ela serão removidos e os alterados voltarão ao valor anterior.')) return;
    setOcupado(true);
    try {
      await requisitar(`admin/cargas/${carga.id}/desfazer`, 'POST', undefined, csrf);
      onMensagem('Carga desfeita.');
      onAlterada();
    } catch (erro) { onErro(erro); }
    finally { setOcupado(false); }
  }

  // A falha não pode esconder a nova tentativa: o alerta vem sempre com "Tentar de novo" (FR-030).
  if (falha !== null) return <>
    <p className="aviso erro" role="alert">Não foi possível carregar as cargas: {falha}</p>
    <div className="acoes">
      <button type="button" className="secundario" onClick={onAlterada}>Tentar de novo</button>
    </div>
  </>;
  if (!pagina) return <p role="status">Carregando cargas...</p>;
  return <>
    <div className="tabela" role="region" aria-label="Cargas" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Início</th><th scope="col">Canal</th><th scope="col">Modo</th><th scope="col">Situação</th>
          <th scope="col">Responsável</th><th scope="col">Ações</th></tr></thead>
        <tbody>
          {pagina.itens.length === 0 && <tr><td colSpan={6}>Nenhuma carga registrada.</td></tr>}
          {pagina.itens.map((carga) => (
            <tr key={carga.id}>
              <td>{dataTabela(carga.iniciadaEm)}</td>
              <td>{carga.canal === 'api' ? 'API (pull)' : 'Arquivo'}</td>
              <td>{carga.modo === 'completa' ? 'Completa' : 'Incremental'}</td>
              <td>{nomesSituacao[carga.situacao]}{carga.desfeitaEm && ` em ${dataTabela(carga.desfeitaEm)}`}</td>
              <td>{carga.usuario}</td>
              <td className="acoes">
                <button type="button" className="secundario" onClick={() => void verOcorrencias(carga.id)}>Ocorrências</button>
                {carga.podeDesfazer && <button type="button" className="secundario" disabled={ocupado} onClick={() => void desfazer(carga)}>Desfazer</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="acoes">
      <button type="button" className="secundario" disabled={!cursor} onClick={() => setCursor(undefined)}>Primeira página</button>
      <button type="button" className="secundario" disabled={!pagina.proximoCursor} onClick={() => setCursor(pagina.proximoCursor ?? undefined)}>Próxima página</button>
      <button type="button" className="secundario" onClick={onAlterada}>Atualizar</button>
    </div>
    {detalhe && <div className="painel">
      <h3>Ocorrências da carga {detalhe.id.slice(0, 8)}</h3>
      {detalhe.itens.length === 0 ? <p>Nenhuma ocorrência.</p> : <Ocorrencias itens={detalhe.itens} />}
    </div>}
  </>;
}

export function ImportacaoAdmin({ csrf, onErro, onMensagem }: {
  csrf: string;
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
  const [aba, setAba] = useState('importar');

  const xlsx = arquivo?.name.toLowerCase().endsWith('.xlsx') ?? false;
  const zip = arquivo?.name.toLowerCase().endsWith('.zip') ?? false;
  const precisaTabela = !!arquivo && !zip && !(xlsx && !tabela);
  /** Motivos dos botões desabilitados, ao lado deles (FR-032); nada durante o processamento. */
  const motivoValidar = enviando ? null : !arquivo ? 'Escolha o arquivo do pacote.'
    : precisaTabela && !tabela && !xlsx ? 'Escolha a tabela do arquivo.' : null;
  const motivoGravar = enviando || motivoValidar ? null : !relatorio ? 'Valide o pacote antes de gravar.'
    : gravado ? 'Esta carga já foi gravada.' : !relatorio.podeGravar ? 'A validação impede a gravação; confira o relatório.' : null;
  const limpar = () => { setRelatorio(null); setGravado(false); };

  async function consultarAbas() {
    if (!arquivo) return;
    setEnviando(true);
    try {
      const resposta = await enviarBruto('admin/cargas/abas', csrf, arquivo, 'application/octet-stream', 'Não foi possível consultar as abas.');
      const nomes = validar(abasSchema, await jsonDaResposta(resposta));
      setAbas(nomes); setAbaArquivo(nomes[0]); limpar();
    } catch (erro) { onErro(erro); }
    finally { setEnviando(false); }
  }

  async function processar(modo: 'validar' | 'gravar') {
    if (!arquivo) return;
    if (arquivo.size > LIMITE_BYTES) { onErro(new ErroApi(413, 'O arquivo excede o limite de 64 MB.')); return; }
    if (!zip && !xlsx && !tabela) { onErro(new ErroApi(400, 'Escolha a tabela deste arquivo CSV.')); return; }
    if (modo === 'gravar' && !window.confirm('Gravar esta carga? Os dados validados serão aplicados ao banco; a carga pode ser desfeita depois.')) return;
    const consulta = new URLSearchParams({ modo, modoCarga: completa ? 'completa' : 'incremental' });
    if (tabela) consulta.set('tabela', tabela);
    if (tabela && abaArquivo) consulta.set('aba', abaArquivo);
    if (modo === 'gravar' && relatorio) consulta.set('validacao', relatorio.hashPacote);
    setEnviando(true);
    try {
      const resposta = await enviarBruto(`admin/cargas?${consulta}`, csrf, arquivo, 'application/octet-stream', 'Não foi possível processar o pacote.');
      const resultado = validar(respostaCargaSchema, await jsonDaResposta(resposta));
      setRelatorio(resultado);
      setGravado(modo === 'gravar' && resultado.cargaId !== null);
      if (modo === 'gravar') {
        onMensagem(resultado.cargaId ? 'Carga gravada com sucesso.' : 'Nada a gravar: o banco já está igual ao pacote.');
        setVersao((atual) => atual + 1);
      }
    } catch (erro) { onErro(erro); }
    finally { setEnviando(false); }
  }

  return (
    <section aria-labelledby="importacao-titulo">
      <h2 id="importacao-titulo">Importação de dados</h2>
      <p>Envie o pacote no layout do SisDoc: um XLSX com uma aba por tabela, um ZIP com um arquivo por tabela
        (<code>pessoa.csv</code>, <code>vinculo.csv</code>…) ou um único CSV/XLSX de uma tabela.</p>
      <p className="aviso">O sistema não corrige dados: linhas inválidas são rejeitadas com o motivo e a correção acontece na origem.</p>
      <Abas atual={aba} onSelecionar={setAba} rotulo="Importação" itens={[
        { id: 'importar', titulo: 'Importar', conteudo: <div className="painel fluxo-importacao">
          <form className="formulario-importacao" onSubmit={(evento) => { evento.preventDefault(); void processar('validar'); }}>
            <fieldset className="etapa-formulario">
              <legend>1. Pacote</legend>
              <div className="grade-formulario campos-importacao">
                <label>Arquivo CSV, XLSX ou ZIP
                  <input type="file" required accept=".csv,.xlsx,.zip,text/csv,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(evento) => { setArquivo(evento.target.files?.[0] ?? null); setAbas(null); setAbaArquivo(''); limpar(); }} />
                </label>
                {!zip && <label>Tabela do arquivo{xlsx ? ' (vazio = uma aba por tabela)' : ''}
                  <select value={tabela} onChange={(e) => { setTabela(e.target.value as TabelaCarga | ''); limpar(); }}>
                    <option value="">{xlsx ? 'Pacote com uma aba por tabela' : 'Escolha a tabela'}</option>
                    {TABELAS_CARGA.map((item) => <option key={item} value={item}>{nomesTabela[item]}</option>)}
                  </select>
                </label>}
                <label className="marcador"><input type="checkbox" checked={completa} onChange={(e) => { setCompleta(e.target.checked); limpar(); }} />
                  Carga completa (registros do banco ausentes do pacote viram ocorrência para conferência; nada é apagado)</label>
              </div>
            </fieldset>
            {xlsx && tabela && <fieldset className="etapa-formulario">
              <legend>2. Aba do XLSX</legend>
              <div className="grade-formulario campos-importacao">
                <button type="button" className="secundario" disabled={enviando} onClick={() => void consultarAbas()}>Consultar abas do arquivo</button>
                <label>Aba a importar<select disabled={enviando || !abas} value={abaArquivo} onChange={(e) => { setAbaArquivo(e.target.value); limpar(); }}>
                  <option value="">Primeira aba</option>{abas?.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
                </select></label>
              </div>
            </fieldset>}
            <details className="grupo-formulario orientacao-formato">
              <summary>Requisitos de formato</summary>
              <p>Cabeçalho com os nomes das colunas do dicionário de dados; datas AAAA-MM-DD; valores com ponto decimal; CPF com 11 dígitos.
                Modelos em <code>referencias/modelos-importacao</code>. Limite de 64 MB.</p>
            </details>
            <div className="acoes importacao-acoes">
              <button type="submit" disabled={enviando || !arquivo || (precisaTabela && !tabela && !xlsx)}
                aria-describedby={motivoValidar ? 'motivo-validar-pacote' : undefined}>{enviando ? 'Processando...' : 'Validar pacote'}</button>
              <MotivoBloqueio id="motivo-validar-pacote" motivo={motivoValidar} />
              <button type="button" className="secundario" disabled={enviando || !relatorio || gravado || !relatorio.podeGravar}
                aria-describedby={motivoGravar ? 'motivo-gravar-carga' : undefined}
                onClick={() => void processar('gravar')}>Gravar carga</button>
              <MotivoBloqueio id="motivo-gravar-carga" motivo={motivoGravar} />
            </div>
          </form>
          {relatorio && <Relatorio relatorio={relatorio} gravado={gravado} />}
        </div> },
        { id: 'cargas', titulo: 'Cargas', conteudo: <Cargas csrf={csrf} versao={versao} onErro={onErro} onMensagem={onMensagem}
          onAlterada={() => setVersao((atual) => atual + 1)} /> },
      ]} />
    </section>
  );
}
