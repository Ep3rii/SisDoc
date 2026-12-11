// Etapa matrícula: liga cada matrícula à pessoa e confere a unicidade da matrícula 2.
import type { ClientBase } from 'pg';
import type { PacoteInterno, Registro } from '../pacote';
import { divergirLinha, incluirOuDecidir, rejeitarLinha, type ContextoPlanejamento } from './apuracao-carga';
import { selecionarPor } from './consultas-existentes';
import { fisicoDe, type Linha } from './linhas-nucleo';

type DadoMatricula = Registro<'matricula'>['dado'];

export type PlanoMatriculas = {
  /** Compartilhado com as etapas seguintes: o vínculo só é gravado se a matrícula tiver pessoa. */
  pessoaPorMatricula: Map<string, string>;
  /** Matrículas do envio que ficaram para conferência: nem elas nem seus vínculos e históricos são gravados. */
  matriculasDivergentes: Set<string>;
  matriculasNoPacote: Set<string>;
};

/** Quem detém cada matrícula 2: no cadastro (donos) e entre as matrículas do envio. */
type Matriculas2 = { donos: Map<string, string>; doEnvio: Map<string, Set<string>> };

async function carregarMatriculasExistentes(cliente: ClientBase, pacote: PacoteInterno): Promise<Map<string, Linha>> {
  const matriculasReferenciadas = [
    ...new Set([...pacote.matricula.map((r) => r.dado.matricula), ...pacote.vinculo.map((r) => r.dado.matricula)]),
  ];
  const matriculasExistentes = new Map<string, Linha>();
  for (const linha of await selecionarPor(cliente, 'matricula', 'matricula = ANY($1::text[])', [
    matriculasReferenciadas,
  ])) {
    matriculasExistentes.set(String(linha.matricula), linha);
  }
  return matriculasExistentes;
}

/** Só a primeira ocorrência de cada matrícula conta; a repetida é rejeitada adiante. */
function indexarMatriculas2DoEnvio(pacote: PacoteInterno): Map<string, Set<string>> {
  const matriculasPorMatricula2 = new Map<string, Set<string>>();
  const vistas = new Set<string>();
  for (const { dado } of pacote.matricula) {
    if (vistas.has(dado.matricula)) continue;
    vistas.add(dado.matricula);
    if (dado.matricula_2 === null) continue;
    const matriculas = matriculasPorMatricula2.get(dado.matricula_2) ?? new Set<string>();
    matriculas.add(dado.matricula);
    matriculasPorMatricula2.set(dado.matricula_2, matriculas);
  }
  return matriculasPorMatricula2;
}

async function carregarDonosMatricula2(cliente: ClientBase, matriculas2: string[]): Promise<Map<string, string>> {
  const donoMatricula2 = new Map<string, string>();
  const donos = await cliente.query<{ matricula: string; matricula_2: string }>(
    'SELECT matricula, matricula_2 FROM nucleo.matricula WHERE matricula_2 = ANY($1::text[])',
    [matriculas2],
  );
  for (const linha of donos.rows) donoMatricula2.set(linha.matricula_2, linha.matricula);
  return donoMatricula2;
}

/** Quem já tem a matrícula 2 no cadastro e a mantém não diverge; outra matrícula que a reivindique, sim. */
function motivoMatricula2(dado: DadoMatricula, matriculas2: Matriculas2): string | null {
  if (dado.matricula_2 === null) return null;
  const dono = matriculas2.donos.get(dado.matricula_2);
  if (dono !== undefined) {
    if (dono === dado.matricula) return null;
    return 'A matrícula 2 já pertence a outra matrícula no cadastro; a matrícula, seus vínculos e históricos não foram gravados. Confira na origem.';
  }
  if ((matriculas2.doEnvio.get(dado.matricula_2)?.size ?? 0) <= 1) return null;
  return 'A mesma matrícula 2 aparece em mais de uma matrícula do envio; a matrícula, seus vínculos e históricos não foram gravados. Confira na origem.';
}

type EstadoMatriculas = PlanoMatriculas & {
  contexto: ContextoPlanejamento;
  pessoaPorCpf: Map<string, string>;
  matriculasExistentes: Map<string, Linha>;
  matriculas2: Matriculas2;
};

function planejarMatricula(estado: EstadoMatriculas, { posicao, dado }: Registro<'matricula'>): void {
  const { contexto, pessoaPorMatricula } = estado;
  const { apuracao } = contexto;
  if (estado.matriculasNoPacote.has(dado.matricula)) {
    rejeitarLinha(apuracao, 'matricula', posicao, 'Matrícula repetida no pacote.');
    return;
  }
  estado.matriculasNoPacote.add(dado.matricula);
  const pessoaId = estado.pessoaPorCpf.get(dado.cpf);
  if (!pessoaId) {
    rejeitarLinha(apuracao, 'matricula', posicao, 'A pessoa (CPF) da matrícula não existe ou foi rejeitada.');
    pessoaPorMatricula.delete(dado.matricula);
    return;
  }
  const existente = estado.matriculasExistentes.get(dado.matricula);
  if (existente && String(existente.pessoa_id) !== pessoaId) {
    divergirLinha(apuracao, 'matricula', posicao, 'A matrícula já pertence a outra pessoa; confira na origem.');
    return;
  }
  const motivo = motivoMatricula2(dado, estado.matriculas2);
  if (motivo) {
    divergirLinha(apuracao, 'matricula', posicao, motivo);
    estado.matriculasDivergentes.add(dado.matricula);
    pessoaPorMatricula.delete(dado.matricula);
    return;
  }
  const nova: Linha = {
    matricula: dado.matricula,
    pessoa_id: pessoaId,
    ...fisicoDe(contexto.protetor, 'matricula', dado, dado.matricula),
    carga_id: contexto.cargaId,
  };
  pessoaPorMatricula.set(dado.matricula, pessoaId);
  incluirOuDecidir(contexto, 'matricula', { posicao, dado, registroId: dado.matricula }, existente, nova);
}

export async function planejarMatriculas(
  contexto: ContextoPlanejamento,
  pessoaPorCpf: Map<string, string>,
): Promise<PlanoMatriculas> {
  const { cliente, pacote } = contexto;
  const matriculasExistentes = await carregarMatriculasExistentes(cliente, pacote);
  // A matrícula 2 é única no cadastro: conferida antes de gravar, para que a repetição vire divergência
  // da matrícula e não uma falha que derruba a carga inteira.
  const doEnvio = indexarMatriculas2DoEnvio(pacote);
  const donos = await carregarDonosMatricula2(cliente, [...doEnvio.keys()]);
  const estado: EstadoMatriculas = {
    contexto,
    pessoaPorCpf,
    matriculasExistentes,
    matriculas2: { donos, doEnvio },
    pessoaPorMatricula: new Map([...matriculasExistentes].map(([m, l]) => [m, String(l.pessoa_id)])),
    matriculasDivergentes: new Set<string>(),
    matriculasNoPacote: new Set<string>(),
  };
  for (const registro of pacote.matricula) planejarMatricula(estado, registro);
  const { pessoaPorMatricula, matriculasDivergentes, matriculasNoPacote } = estado;
  return { pessoaPorMatricula, matriculasDivergentes, matriculasNoPacote };
}
