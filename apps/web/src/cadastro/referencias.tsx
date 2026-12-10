import { useId, useState, type JSX } from 'react';
import { usePaginacaoCursor } from '../compartilhado/paginacao';
import type { Props } from './contexto';
import { FiltroDoHistorico } from './historicos/filtro-historico';
import { RegistrosDoHistorico } from './historicos/registros-historico';
import { useReferencia } from './historicos/use-referencia';
import { rotuloTipo, TIPOS_FINANCEIRO, TIPOS_FUNCIONAL } from './rotulos-historico';

type PropsHistorico = { pessoaId: string; vinculoId: string; onErro: Props['onErro'] };

/** Aba "Histórico funcional" (FR-008; US1 cena 3): filtro por tipo e tabela do vínculo ativo. */
export function HistoricoFuncional({ pessoaId, vinculoId, onErro }: PropsHistorico): JSX.Element {
  const [tipoRegistro, setTipoRegistro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const paginacao = usePaginacaoCursor();
  const leitura = useReferencia(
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
      <FiltroDoHistorico
        filtroId={filtroId}
        valor={tipoRegistro}
        tipos={TIPOS_FUNCIONAL}
        rotuloTodos="Todos os tipos"
        onEscolher={(codigo) => {
          setTipoRegistro(codigo);
          paginacao.reiniciar();
        }}
      >
        Em ordem de data de início, do mais antigo ao mais recente. Dados da fonte, só para consulta: divergências são
        corrigidas no sistema de origem e chegam pela importação. O acesso é auditado.
      </FiltroDoHistorico>
      <RegistrosDoHistorico
        {...leitura}
        tabela="historico_funcional"
        paginacao={paginacao}
        onTentarDeNovo={() => setVersao((v) => v + 1)}
        tituloErro="Não foi possível carregar o histórico funcional."
        textoCarregando="Carregando histórico funcional..."
        textoVazio={
          nomeFiltro
            ? `Nenhum registro de ${nomeFiltro} neste vínculo.`
            : 'Nenhum registro de histórico funcional neste vínculo.'
        }
        {...(nomeFiltro ? { proximoVazio: 'Escolha outro tipo ou "Todos os tipos".' } : {})}
        rotuloTabela="Tabela do histórico funcional"
        rotuloPaginas="Páginas do histórico funcional"
      />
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
}: PropsHistorico & { codigo: string; rotulo: string }): JSX.Element {
  const [versao, setVersao] = useState(0);
  const paginacao = usePaginacaoCursor();
  const leitura = useReferencia(pessoaId, vinculoId, 'historico_financeiro', codigo, paginacao.cursor, versao, onErro);
  const tituloId = useId();
  const minusculo = rotulo.toLocaleLowerCase('pt-BR');
  return (
    <section className="grupo-financeiro" aria-labelledby={tituloId}>
      <h4 id={tituloId}>{rotulo}</h4>
      <RegistrosDoHistorico
        {...leitura}
        tabela="historico_financeiro"
        paginacao={paginacao}
        onTentarDeNovo={() => setVersao((v) => v + 1)}
        tituloErro={`Não foi possível carregar os registros de ${minusculo}.`}
        textoCarregando={`Carregando registros de ${minusculo}...`}
        textoVazio={`Nenhum registro de ${minusculo} neste vínculo.`}
        rotuloTabela={`Tabela de ${minusculo}`}
        rotuloPaginas={`Páginas de ${minusculo}`}
      />
    </section>
  );
}

/**
 * Aba "Histórico financeiro" (FR-009): agrupado em Salário, Comissão e Vantagem, valores em R$, sem somatório. O filtro
 * por tipo mostra um grupo só; cada grupo lê só os próprios registros (`tipoRegistro`).
 */
export function HistoricoFinanceiro({ pessoaId, vinculoId, onErro }: PropsHistorico): JSX.Element {
  const [grupo, setGrupo] = useState<string | null>(null);
  const filtroId = useId();
  const grupos = TIPOS_FINANCEIRO.filter(([codigo]) => !grupo || codigo === grupo);
  return (
    <section aria-label="Registros do histórico financeiro">
      <FiltroDoHistorico
        filtroId={filtroId}
        valor={grupo}
        tipos={TIPOS_FINANCEIRO}
        rotuloTodos="Salário, Comissão e Vantagem"
        onEscolher={setGrupo}
      >
        Valores em reais, como gravados na fonte, em ordem de data de início. Cada registro aparece como veio. O acesso
        é auditado.
      </FiltroDoHistorico>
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
