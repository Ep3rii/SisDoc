// Modo completa: existentes ausentes do pacote viram conferência, nunca exclusão.
// "Ausente" é o que não veio no envio: linha recusada ou divergente (no motor ou na leitura) veio.
import type { TabelaCarga } from '@sisdoc/contratos';
import type { ContextoPlanejamento } from './apuracao-carga';
import type { Linha } from './linhas-nucleo';
import type { PlanoDependentes } from './plano-dependente';
import type { PlanoMatriculas } from './plano-matricula';
import type { PlanoPessoas } from './plano-pessoa';
import type { PlanoVinculos } from './plano-vinculo';

export type EnviadosNaCarga = PlanoPessoas & PlanoMatriculas & PlanoVinculos & PlanoDependentes;

type ConsultaAusentes = { tabela: TabelaCarga; sql: string; parametros: unknown[]; motivo: (l: Linha) => string };

/** Usa pessoaPorCpf depois de todo o planejamento, com as pessoas novas do pacote. */
function dependentesEnviados(contexto: ContextoPlanejamento, enviados: EnviadosNaCarga): string[] {
  return [
    ...enviados.dependentesNoPacote,
    ...contexto.recusadas.dependente
      .map(([cpf, seq]) => {
        const pessoaId = enviados.pessoaPorCpf.get(cpf);
        return pessoaId ? `${pessoaId}/${seq}` : null;
      })
      .filter((chave): chave is string => chave !== null),
  ];
}

function historicosAusentes(
  contexto: ContextoPlanejamento,
  tabela: 'historico_funcional' | 'historico_financeiro',
): ConsultaAusentes {
  return {
    tabela,
    sql: `SELECT id::text FROM nucleo.${tabela} WHERE NOT (id = ANY($1::int8[]))`,
    parametros: [[...contexto.pacote[tabela].map((r) => r.dado.id), ...contexto.recusadas[tabela]]],
    motivo: (l) => `Histórico ${String(l.id)} existente ausente do pacote completo.`,
  };
}

/** Na ordem das tabelas do núcleo, só as presentes no pacote. */
function consultasDeAusentes(contexto: ContextoPlanejamento, enviados: EnviadosNaCarga): ConsultaAusentes[] {
  const { recusadas } = contexto;
  const cpfsEnviados = [...enviados.cpfsNoPacote, ...recusadas.pessoa];
  const consultas: ConsultaAusentes[] = [
    {
      tabela: 'pessoa',
      sql: 'SELECT id::text FROM nucleo.pessoa WHERE NOT (cpf_hash = ANY($1::bytea[]))',
      parametros: [cpfsEnviados.map((cpf) => enviados.hashPorCpf.get(cpf))],
      motivo: (l) => `Pessoa existente ausente do pacote completo (identificador ${String(l.id)}).`,
    },
    {
      tabela: 'matricula',
      sql: 'SELECT matricula FROM nucleo.matricula WHERE NOT (matricula = ANY($1::text[]))',
      parametros: [[...enviados.matriculasNoPacote, ...recusadas.matricula]],
      motivo: (l) => `Matrícula ${String(l.matricula)} existente ausente do pacote completo.`,
    },
    {
      tabela: 'vinculo',
      sql: "SELECT matricula, numero_vinculo FROM nucleo.vinculo WHERE NOT (matricula || '/' || numero_vinculo = ANY($1::text[]))",
      parametros: [[...enviados.vinculosNoPacote, ...recusadas.vinculo]],
      motivo: (l) => `Vínculo ${String(l.matricula)}/${String(l.numero_vinculo)} existente ausente do pacote completo.`,
    },
    {
      tabela: 'dependente',
      sql: "SELECT pessoa_id::text, seq FROM nucleo.dependente WHERE NOT (pessoa_id::text || '/' || seq = ANY($1::text[]))",
      parametros: [dependentesEnviados(contexto, enviados)],
      motivo: (l) => `Dependente ${String(l.seq)} da pessoa ${String(l.pessoa_id)} ausente do pacote completo.`,
    },
    historicosAusentes(contexto, 'historico_funcional'),
    historicosAusentes(contexto, 'historico_financeiro'),
  ];
  return consultas.filter((consulta) => contexto.opcoes.tabelas.includes(consulta.tabela));
}

export async function apontarAusentesDoModoCompleta(
  contexto: ContextoPlanejamento,
  enviados: EnviadosNaCarga,
): Promise<void> {
  const { cliente, apuracao } = contexto;
  for (const consulta of consultasDeAusentes(contexto, enviados)) {
    for (const linha of (await cliente.query<Linha>(consulta.sql, consulta.parametros)).rows) {
      apuracao.ocorrencias.push({
        tabela: consulta.tabela,
        posicao: null,
        tipo: 'removida',
        motivo: consulta.motivo(linha),
      });
    }
  }
}
