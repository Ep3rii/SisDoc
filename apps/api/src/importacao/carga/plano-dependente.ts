// Etapa dependente: identifica o dependente pelo titular e pela sequência e confere o CPF dele.
import type { ClientBase } from 'pg';
import type { PacoteInterno, Registro } from '../pacote';
import { incluirOuDecidir, rejeitarLinha, type ContextoPlanejamento } from './apuracao-carga';
import { selecionarPor } from './consultas-existentes';
import { fisicoDe, type Linha } from './linhas-nucleo';

export type PlanoDependentes = { dependentesNoPacote: Set<string> };

type EstadoDependentes = PlanoDependentes & {
  contexto: ContextoPlanejamento;
  pessoaPorCpf: Map<string, string>;
  dependentesExistentes: Map<string, Linha>;
  /** `${titular}/${cpf do dependente}` → chave do dependente que primeiro usou o CPF. */
  cpfDependentePorTitular: Map<string, string>;
};

async function carregarDependentesExistentes(
  cliente: ClientBase,
  pacote: PacoteInterno,
  pessoaPorCpf: Map<string, string>,
): Promise<Map<string, Linha>> {
  const pessoasDependentes = [
    ...new Set(pacote.dependente.map((r) => pessoaPorCpf.get(r.dado.cpf_titular)).filter((id): id is string => !!id)),
  ];
  const dependentesExistentes = new Map<string, Linha>();
  for (const linha of await selecionarPor(cliente, 'dependente', 'pessoa_id = ANY($1::uuid[])', [pessoasDependentes])) {
    dependentesExistentes.set(`${String(linha.pessoa_id)}/${String(linha.seq)}`, linha);
  }
  return dependentesExistentes;
}

/**
 * Registra o CPF do dependente no titular e devolve o motivo de recusa, se houver: CPF repetido no
 * envio ou já usado pelo primeiro outro dependente existente do titular que não veio no pacote.
 */
function conferirCpfDoDependente(
  estado: EstadoDependentes,
  pessoaId: string,
  chave: string,
  cpfDependente: string | null,
): string | null {
  if (!cpfDependente) return null;
  const marcador = `${pessoaId}/${cpfDependente}`;
  if (estado.cpfDependentePorTitular.has(marcador)) {
    return 'O mesmo CPF de dependente aparece duas vezes para o titular.';
  }
  estado.cpfDependentePorTitular.set(marcador, chave);
  const hash = estado.contexto.protetor.hashCpf(cpfDependente).toString('hex');
  const outro = [...estado.dependentesExistentes.entries()].find(
    ([k, l]) =>
      k !== chave &&
      k.startsWith(`${pessoaId}/`) &&
      l.cpf_dependente_hash &&
      (l.cpf_dependente_hash as Buffer).toString('hex') === hash,
  );
  if (outro && !estado.dependentesNoPacote.has(outro[0])) {
    return 'O CPF do dependente já está em outro dependente do titular.';
  }
  return null;
}

function planejarDependente(estado: EstadoDependentes, { posicao, dado }: Registro<'dependente'>): void {
  const { contexto } = estado;
  const { apuracao } = contexto;
  const pessoaId = estado.pessoaPorCpf.get(dado.cpf_titular);
  if (!pessoaId) {
    rejeitarLinha(apuracao, 'dependente', posicao, 'A pessoa titular (CPF) não existe ou foi rejeitada.');
    return;
  }
  const chave = `${pessoaId}/${dado.seq}`;
  if (estado.dependentesNoPacote.has(chave)) {
    rejeitarLinha(apuracao, 'dependente', posicao, 'Dependente (titular + sequência) repetido no pacote.');
    return;
  }
  estado.dependentesNoPacote.add(chave);
  const motivo = conferirCpfDoDependente(estado, pessoaId, chave, dado.cpf_dependente);
  if (motivo) {
    rejeitarLinha(apuracao, 'dependente', posicao, motivo);
    return;
  }
  const existente = estado.dependentesExistentes.get(chave);
  const nova: Linha = {
    pessoa_id: pessoaId,
    seq: dado.seq,
    ...fisicoDe(contexto.protetor, 'dependente', dado, chave),
    carga_id: contexto.cargaId,
  };
  incluirOuDecidir(contexto, 'dependente', { posicao, dado, registroId: chave }, existente, nova);
}

export async function planejarDependentes(
  contexto: ContextoPlanejamento,
  pessoaPorCpf: Map<string, string>,
): Promise<PlanoDependentes> {
  const estado: EstadoDependentes = {
    contexto,
    pessoaPorCpf,
    dependentesExistentes: await carregarDependentesExistentes(contexto.cliente, contexto.pacote, pessoaPorCpf),
    cpfDependentePorTitular: new Map<string, string>(),
    dependentesNoPacote: new Set<string>(),
  };
  for (const registro of contexto.pacote.dependente) planejarDependente(estado, registro);
  return { dependentesNoPacote: estado.dependentesNoPacote };
}
