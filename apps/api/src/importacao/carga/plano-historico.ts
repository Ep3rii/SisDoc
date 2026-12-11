// Etapa histórico (funcional ou financeiro): só entra o histórico de vínculo válido.
import type { ClientBase } from 'pg';
import type { Registro } from '../pacote';
import {
  chaveVinculo,
  divergirLinha,
  incluirOuDecidir,
  rejeitarLinha,
  type ContextoPlanejamento,
} from './apuracao-carga';
import { selecionarPorLotes } from './consultas-existentes';
import { fisicoDe, type Linha } from './linhas-nucleo';

type TabelaHistorico = 'historico_funcional' | 'historico_financeiro';

type EstadoHistorico = {
  contexto: ContextoPlanejamento;
  tabela: TabelaHistorico;
  matriculasDivergentes: Set<string>;
  vinculosValidos: Set<string>;
  existentes: Map<number, Linha>;
  noPacote: Set<number>;
};

async function carregarHistoricosExistentes(
  cliente: ClientBase,
  tabela: TabelaHistorico,
  ids: number[],
): Promise<Map<number, Linha>> {
  const existentes = new Map<number, Linha>();
  const linhas = await selecionarPorLotes(cliente, tabela, 'id = ANY($1::int8[])', ids, (lote) => [lote]);
  for (const linha of linhas) existentes.set(Number(linha.id), linha);
  return existentes;
}

/** Motivo de recusa, na ordem em que as regras são conferidas, ou null quando o histórico pode seguir. */
function motivoHistoricoRecusado(estado: EstadoHistorico, dado: Registro<TabelaHistorico>['dado']): string | null {
  if (estado.noPacote.has(dado.id)) return 'Id de histórico repetido no pacote.';
  estado.noPacote.add(dado.id);
  if (estado.matriculasDivergentes.has(dado.matricula)) {
    return 'A matrícula do histórico ficou para conferência (divergente); o histórico não foi gravado.';
  }
  if (!estado.vinculosValidos.has(chaveVinculo(dado.matricula, dado.numero_vinculo))) {
    return 'O vínculo (matrícula + número) do histórico não existe ou foi rejeitado.';
  }
  return null;
}

function pertenceAOutroVinculo(existente: Linha | undefined, dado: Registro<TabelaHistorico>['dado']): boolean {
  if (!existente) return false;
  return String(existente.matricula) !== dado.matricula || Number(existente.numero_vinculo) !== dado.numero_vinculo;
}

function planejarRegistroHistorico(estado: EstadoHistorico, { posicao, dado }: Registro<TabelaHistorico>): void {
  const { contexto, tabela } = estado;
  const motivo = motivoHistoricoRecusado(estado, dado);
  if (motivo) {
    rejeitarLinha(contexto.apuracao, tabela, posicao, motivo);
    return;
  }
  const existente = estado.existentes.get(dado.id);
  if (pertenceAOutroVinculo(existente, dado)) {
    divergirLinha(
      contexto.apuracao,
      tabela,
      posicao,
      'O id do histórico já pertence a outro vínculo; confira na origem.',
    );
    return;
  }
  const registroId = String(dado.id);
  const nova: Linha = {
    id: dado.id,
    ...fisicoDe(contexto.protetor, tabela, dado, registroId),
    carga_id: contexto.cargaId,
  };
  incluirOuDecidir(contexto, tabela, { posicao, dado, registroId }, existente, nova);
}

export async function planejarHistorico(
  contexto: ContextoPlanejamento,
  tabela: TabelaHistorico,
  matriculasDivergentes: Set<string>,
  vinculosValidos: Set<string>,
): Promise<void> {
  const registros: Registro<TabelaHistorico>[] = contexto.pacote[tabela];
  const ids = registros.map((r) => r.dado.id);
  const estado: EstadoHistorico = {
    contexto,
    tabela,
    matriculasDivergentes,
    vinculosValidos,
    existentes: await carregarHistoricosExistentes(contexto.cliente, tabela, ids),
    noPacote: new Set<number>(),
  };
  for (const registro of registros) planejarRegistroHistorico(estado, registro);
}
