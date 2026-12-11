import type { FichaServidor } from '@sisdoc/contratos';
import type { JSX, ReactNode } from 'react';
import type { AbaFicha } from '../../aplicacao/rotas';
import { Abas } from '../../compartilhado/abas';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import { DocumentosDaPessoa } from '../documentos-servidor';
import { HistoricoFinanceiro, HistoricoFuncional } from '../historicos/historicos-servidor';
import { DependentesFicha } from './dependentes-ficha';
import { ResumoFicha, type PropsCadastroRecolhido } from './resumo-ficha';
import { ABAS, type PropsDetalhe, type VinculoComMatricula } from './tipos-ficha';

type ItemAba = { id: AbaFicha; titulo: string; conteudo: ReactNode };

export type EntradaPaineis = PropsCadastroRecolhido &
  Pick<PropsDetalhe, 'onLimpar' | 'onAbrirDocumento'> & {
    detalhe: FichaServidor;
    vinculos: VinculoComMatricula[];
    vinculo: string;
    /** Vínculo com que cada histórico foi exibido, já atualizado no render para a aba atual. */
    vinculoDaAba: Partial<Record<AbaFicha, string>>;
  };

/** Histórico só com vínculo: sem vínculo na pessoa, ou sem a escolha na faixa, a aba explica o que falta. */
function precisaVinculo(
  id: AbaFicha,
  entrada: EntradaPaineis,
  conteudo: (vinculoId: string) => ReactNode,
  nome: string,
): ReactNode {
  if (entrada.vinculos.length === 0)
    return <EstadoConteudo tipo="vazio" texto={`Sem vínculo, não há ${nome} para consultar.`} />;
  const vinculoId = entrada.vinculoDaAba[id];
  return vinculoId ? (
    conteudo(vinculoId)
  ) : (
    <EstadoConteudo tipo="vazio" texto={`Escolha o vínculo na faixa acima para ver o ${nome}.`} />
  );
}

function conteudoDaAba(id: AbaFicha, entrada: EntradaPaineis): ReactNode {
  const { pessoaId, onErro, onLimpar, onAbrirDocumento } = entrada;
  if (id === 'resumo') return <ResumoFicha {...entrada} />;
  if (id === 'funcional')
    return precisaVinculo(
      id,
      entrada,
      (vinculoId) => <HistoricoFuncional key={vinculoId} pessoaId={pessoaId} vinculoId={vinculoId} onErro={onErro} />,
      'histórico funcional',
    );
  if (id === 'financeiro')
    return precisaVinculo(
      id,
      entrada,
      (vinculoId) => <HistoricoFinanceiro key={vinculoId} pessoaId={pessoaId} vinculoId={vinculoId} onErro={onErro} />,
      'histórico financeiro',
    );
  if (id === 'dependentes') return <DependentesFicha detalhe={entrada.detalhe} />;
  return (
    <DocumentosDaPessoa
      pessoaId={pessoaId}
      onErro={onErro}
      onLimpar={onLimpar}
      {...(onAbrirDocumento ? { onAbrirDocumento } : {})}
    />
  );
}

/** Conteúdo de todas as abas, calculado a cada render; a `Abas` só monta os painéis já abertos. */
function itensDasAbas(entrada: EntradaPaineis): ReadonlyArray<ItemAba> {
  return ABAS.map(([id, titulo]) => ({ id, titulo, conteudo: conteudoDaAba(id, entrada) }));
}

type PropsConteudo = {
  falha: string | null;
  abaAtual: AbaFicha;
  onTentarDeNovo: () => void;
  onAba: PropsDetalhe['onAba'];
  /** Sem `detalhe` enquanto a ficha carrega. */
  entrada: Omit<EntradaPaineis, 'detalhe'> & { detalhe: FichaServidor | null };
};

/** Erro, carregando ou as abas da ficha; os itens usam o vínculo de cada aba já fixado no render de `Detalhe`. */
export function ConteudoFicha({ falha, abaAtual, onTentarDeNovo, onAba, entrada }: PropsConteudo): JSX.Element {
  const { detalhe } = entrada;
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar a ficha do servidor."
        detalhe={falha}
        onTentarDeNovo={onTentarDeNovo}
      />
    );
  if (!detalhe) return <EstadoConteudo tipo="carregando" texto="Carregando ficha..." />;
  return (
    <Abas
      rotulo="Abas da ficha"
      classe="abas-dof abas-ficha"
      montarAoAbrir
      atual={abaAtual}
      onSelecionar={(id) => {
        const destino = ABAS.find(([chave]) => chave === id);
        if (destino) onAba(destino[0]);
      }}
      itens={itensDasAbas({ ...entrada, detalhe })}
    />
  );
}
