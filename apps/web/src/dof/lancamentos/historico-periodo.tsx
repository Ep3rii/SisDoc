import type { ReferenciaServidor } from '@sisdoc/contratos';
import { useRef, useState, type JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { useTelaAtiva } from '../../compartilhado/tela-ativa';
import { consultarHistoricoFuncional } from '../historico-funcional';

type Registro = ReferenciaServidor['registros'][number];
type Props = { pessoaId: string; vinculoId: string; inicio: string; fim: string; onErro: (erro: unknown) => void };

type HistoricoPeriodoCarregado = {
  /** `null` enquanto o painel não foi aberto: nada é consultado antes. */
  registros: Registro[] | null;
  proximo: string | null;
  carregando: boolean;
  falha: boolean;
  carregar: (cursor?: string) => Promise<void>;
};

const DATA = /^\d{4}-\d{2}-\d{2}/;
/** Data do registro no formato do cadastro (AAAA-MM-DD); outro formato é tratado como "sem data". */
const data = (valor: string | null | undefined) => (valor && DATA.test(valor) ? valor.slice(0, 10) : null);

/** O registro toca o período da DOF (início e fim inclusivos); sem fim, vale até hoje. */
export function noPeriodo(registro: Registro, inicio: string, fim: string): boolean {
  const comeco = data(registro.campos.data_inicio);
  if (!comeco) return false;
  const termino = data(registro.campos.data_fim) ?? '9999-12-31';
  return comeco <= fim && termino >= inicio;
}

/**
 * Painel "Histórico funcional no período" (fatia 10; D6; princípio II): só leitura, filtrado pelas datas da DOF.
 * Não preenche nada nem sugere valores; o operador lê e lança os dias. A consulta só acontece quando o painel é aberto
 * (cada página é registrada na auditoria pela API), nunca sozinha.
 */
export function HistoricoPeriodo({ pessoaId, vinculoId, inicio, fim, onErro }: Props): JSX.Element {
  const [aberto, setAberto] = useState(false);
  const { registros, proximo, carregando, falha, carregar } = useHistoricoPeriodo(pessoaId, vinculoId, onErro);

  const periodoValido = DATA.test(inicio) && DATA.test(fim) && fim >= inicio;
  const visiveis = registros && periodoValido ? registros.filter((registro) => noPeriodo(registro, inicio, fim)) : [];
  const semData = registros ? registros.filter((registro) => !data(registro.campos.data_inicio)).length : 0;
  return (
    <details
      className="historico-periodo"
      open={aberto}
      onToggle={(evento) => {
        const abrindo = evento.currentTarget.open;
        setAberto(abrindo);
        if (abrindo && registros === null && !carregando) void carregar();
      }}
    >
      <summary>Histórico funcional no período</summary>
      <p>Só leitura: nada daqui é copiado para a DOF. Confira os registros e lance os dias na tabela.</p>
      {!periodoValido && <p>Informe o início e o fim do período para filtrar o histórico.</p>}
      {carregando && <p role="status">Carregando o histórico funcional...</p>}
      {falha && (
        <p className="aviso erro" role="alert">
          Não foi possível carregar o histórico funcional.{' '}
          <button type="button" className="secundario" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </p>
      )}
      {registros !== null && periodoValido && (
        <>
          <p role="status">
            {visiveis.length} registro(s) no período de {dataTabela(inicio)} a {dataTabela(fim)}
            {semData > 0 ? `; ${semData} registro(s) sem data de início não aparecem aqui` : ''}.
          </p>
          {visiveis.length > 0 && <TabelaHistoricoPeriodo visiveis={visiveis} />}
          {proximo && (
            <button type="button" className="secundario" disabled={carregando} onClick={() => void carregar(proximo)}>
              Carregar mais registros
            </button>
          )}
        </>
      )}
    </details>
  );
}

/** Páginas do histórico funcional do vínculo: com cursor os registros são anexados; sem cursor, substituídos. */
function useHistoricoPeriodo(
  pessoaId: string,
  vinculoId: string,
  onErro: (erro: unknown) => void,
): HistoricoPeriodoCarregado {
  const [registros, setRegistros] = useState<Registro[] | null>(null);
  const [proximo, setProximo] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [falha, setFalha] = useState(false);
  const requisicao = useRef(0);
  const ativa = useTelaAtiva();

  async function carregar(cursor?: string): Promise<void> {
    const atual = ++requisicao.current;
    setCarregando(true);
    setFalha(false);
    try {
      const dados = await consultarHistoricoFuncional(
        pessoaId,
        vinculoId,
        cursor,
        'O histórico consultado não corresponde ao vínculo desta DOF.',
      );
      if (!ativa.current || atual !== requisicao.current) return;
      setRegistros((anteriores) => (cursor ? [...(anteriores ?? []), ...dados.registros] : dados.registros));
      setProximo(dados.proximoCursor);
    } catch (erro) {
      if (ativa.current && atual === requisicao.current) {
        setFalha(true);
        onErro(erro);
      }
    } finally {
      if (ativa.current && atual === requisicao.current) setCarregando(false);
    }
  }
  return { registros, proximo, carregando, falha, carregar };
}

function TabelaHistoricoPeriodo({ visiveis }: { visiveis: Registro[] }): JSX.Element {
  return (
    <div className="tabela" role="region" aria-label="Histórico funcional no período" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Tipo</th>
            <th scope="col">Início</th>
            <th scope="col">Fim</th>
            <th scope="col">Dias</th>
            <th scope="col">Ato</th>
            <th scope="col">Descrição</th>
          </tr>
        </thead>
        <tbody>
          {visiveis.map((registro) => (
            <tr key={registro.id}>
              <th scope="row">{registro.campos.tipo ?? '—'}</th>
              <td>{dataTabela(data(registro.campos.data_inicio))}</td>
              <td>{data(registro.campos.data_fim) ? dataTabela(data(registro.campos.data_fim)) : '—'}</td>
              <td>{registro.campos.dias ?? '—'}</td>
              <td>{registro.campos.portaria ?? '—'}</td>
              <td>{registro.campos.descricao ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
