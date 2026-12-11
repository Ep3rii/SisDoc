// Etapa vínculo: liga cada vínculo à pessoa da matrícula; os válidos habilitam os históricos.
import { randomUUID } from 'node:crypto';
import type { ClientBase } from 'pg';
import type { PacoteInterno, Registro } from '../pacote';
import { chaveVinculo, incluirOuDecidir, rejeitarLinha, type ContextoPlanejamento } from './apuracao-carga';
import { selecionarPorLotes } from './consultas-existentes';
import { fisicoDe, type Linha } from './linhas-nucleo';
import type { PlanoMatriculas } from './plano-matricula';

export type PlanoVinculos = {
  /** Existentes e do pacote que podem receber históricos. */
  vinculosValidos: Set<string>;
  vinculosNoPacote: Set<string>;
};

type EstadoVinculos = PlanoVinculos & {
  contexto: ContextoPlanejamento;
  matriculas: PlanoMatriculas;
  vinculosExistentes: Map<string, Linha>;
};

/** Vínculos citados pelo pacote, inclusive pelos históricos, indexados por matrícula/número. */
async function carregarVinculosExistentes(cliente: ClientBase, pacote: PacoteInterno): Promise<Map<string, Linha>> {
  const paresVinculo = new Map<string, [string, number]>();
  for (const r of [...pacote.vinculo, ...pacote.historico_funcional, ...pacote.historico_financeiro]) {
    paresVinculo.set(chaveVinculo(r.dado.matricula, r.dado.numero_vinculo), [r.dado.matricula, r.dado.numero_vinculo]);
  }
  const linhas = await selecionarPorLotes(
    cliente,
    'vinculo',
    '(matricula, numero_vinculo) IN (SELECT * FROM unnest($1::text[], $2::int[]))',
    [...paresVinculo.values()],
    (lote) => [lote.map((p) => p[0]), lote.map((p) => p[1])],
  );
  const vinculosExistentes = new Map<string, Linha>();
  for (const linha of linhas) {
    vinculosExistentes.set(chaveVinculo(String(linha.matricula), Number(linha.numero_vinculo)), linha);
  }
  return vinculosExistentes;
}

function planejarVinculo(estado: EstadoVinculos, { posicao, dado }: Registro<'vinculo'>): void {
  const { contexto, vinculosValidos } = estado;
  const { apuracao } = contexto;
  const chave = chaveVinculo(dado.matricula, dado.numero_vinculo);
  if (estado.vinculosNoPacote.has(chave)) {
    rejeitarLinha(apuracao, 'vinculo', posicao, 'Vínculo (matrícula + número) repetido no pacote.');
    return;
  }
  estado.vinculosNoPacote.add(chave);
  if (estado.matriculas.matriculasDivergentes.has(dado.matricula)) {
    rejeitarLinha(
      apuracao,
      'vinculo',
      posicao,
      'A matrícula do vínculo ficou para conferência (divergente); o vínculo não foi gravado.',
    );
    vinculosValidos.delete(chave);
    return;
  }
  const pessoaId = estado.matriculas.pessoaPorMatricula.get(dado.matricula);
  if (!pessoaId) {
    rejeitarLinha(apuracao, 'vinculo', posicao, 'A matrícula do vínculo não existe ou foi rejeitada.');
    vinculosValidos.delete(chave);
    return;
  }
  const existente = estado.vinculosExistentes.get(chave);
  const id = existente ? String(existente.id) : randomUUID();
  const nova: Linha = {
    matricula: dado.matricula,
    numero_vinculo: dado.numero_vinculo,
    id,
    pessoa_id: pessoaId,
    ...fisicoDe(contexto.protetor, 'vinculo', dado, id),
    carga_id: contexto.cargaId,
  };
  vinculosValidos.add(chave);
  incluirOuDecidir(contexto, 'vinculo', { posicao, dado, registroId: id }, existente, nova);
}

export async function planejarVinculos(
  contexto: ContextoPlanejamento,
  matriculas: PlanoMatriculas,
): Promise<PlanoVinculos> {
  const vinculosExistentes = await carregarVinculosExistentes(contexto.cliente, contexto.pacote);
  const estado: EstadoVinculos = {
    contexto,
    matriculas,
    vinculosExistentes,
    vinculosValidos: new Set<string>(vinculosExistentes.keys()),
    vinculosNoPacote: new Set<string>(),
  };
  for (const registro of contexto.pacote.vinculo) planejarVinculo(estado, registro);
  return { vinculosValidos: estado.vinculosValidos, vinculosNoPacote: estado.vinculosNoPacote };
}
