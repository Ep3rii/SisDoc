// Detalhe da pessoa (matrículas e vínculos) e ficha do servidor (detalhe, dependentes e contagens).
import { NotFoundException } from '@nestjs/common';
import {
  detalheServidorSchema,
  fichaServidorSchema,
  type DetalheServidor,
  type FichaServidor,
} from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import {
  cpfDecifrado,
  dependenteDecifrado,
  type DependenciasServidores,
  type LinhaDependente,
} from './dependencias-servidores';

type LinhaVinculo = {
  id: string;
  matricula: string;
  matricula_2: string | null;
  numero_vinculo: number;
  situacao: string;
  categoria: string | null;
  regime_juridico: string;
  tipo_vinculo: string | null;
  cargo_descricao: string;
  classe: string | null;
  nivel: string | null;
  referencia: string | null;
  setor: string | null;
  orgao: string | null;
  unidade_exercicio: string | null;
  turno: string | null;
  jornada_semanal: number | null;
  data_admissao: string;
  data_desligamento: string | null;
};

type VinculoDetalhado = DetalheServidor['matriculas'][number]['vinculos'][number];

const COLUNAS_VINCULO = `v.id::text, v.matricula, m.matricula_2, v.numero_vinculo, v.situacao, v.categoria, v.regime_juridico,
  v.tipo_vinculo, v.cargo_descricao, v.classe, v.nivel, v.referencia, v.setor, v.orgao, v.unidade_exercicio, v.turno,
  v.jornada_semanal, to_char(v.data_admissao, 'YYYY-MM-DD') AS data_admissao,
  to_char(v.data_desligamento, 'YYYY-MM-DD') AS data_desligamento`;

/**
 * Matrícula 2 mostrada na ficha: a matrícula do SIARH dos vínculos da matrícula, quando houver (spec 003, FR-010;
 * com dois vínculos, as duas, na ordem do número); senão, a matrícula 2 da própria matrícula, como antes.
 */
const SQL_MATRICULAS = `
  SELECT m.matricula, COALESCE((
      SELECT string_agg(v.matricula_siarh, ' / ' ORDER BY v.numero_vinculo) FROM nucleo.vinculo v
       WHERE v.matricula = m.matricula AND v.matricula_siarh IS NOT NULL
    ), m.matricula_2) AS matricula_2
  FROM nucleo.matricula m WHERE m.pessoa_id = $1 ORDER BY m.matricula`;

function vinculoDetalhado(v: LinhaVinculo): VinculoDetalhado {
  return {
    id: v.id,
    numeroVinculo: v.numero_vinculo,
    situacao: v.situacao,
    categoria: v.categoria,
    regimeJuridico: v.regime_juridico,
    tipoVinculo: v.tipo_vinculo,
    cargo: v.cargo_descricao,
    classe: v.classe,
    nivel: v.nivel,
    referencia: v.referencia,
    setor: v.setor,
    orgao: v.orgao,
    unidadeExercicio: v.unidade_exercicio,
    turno: v.turno,
    jornadaSemanal: v.jornada_semanal,
    admissao: v.data_admissao,
    desligamento: v.data_desligamento,
  };
}

function vinculosDaMatricula(vinculos: LinhaVinculo[], matricula: string): VinculoDetalhado[] {
  return vinculos.filter((v) => v.matricula === matricula).map(vinculoDetalhado);
}

async function lerDetalhe(cliente: PoolClient, protetor: ProtetorDados, pessoaId: string): Promise<DetalheServidor> {
  const pessoas = await cliente.query<{ id: string; nome: string; cpf_cifrado: Buffer }>(
    'SELECT id::text, nome, cpf_cifrado FROM nucleo.pessoa WHERE id = $1',
    [pessoaId],
  );
  const pessoa = pessoas.rows[0];
  if (!pessoa) throw new NotFoundException('Pessoa não encontrada.');
  const matriculas = await cliente.query<{ matricula: string; matricula_2: string | null }>(SQL_MATRICULAS, [pessoaId]);
  const vinculos = await cliente.query<LinhaVinculo>(
    `
      SELECT ${COLUNAS_VINCULO} FROM nucleo.vinculo v JOIN nucleo.matricula m ON m.matricula = v.matricula
      WHERE v.pessoa_id = $1 ORDER BY v.matricula, v.numero_vinculo`,
    [pessoaId],
  );
  return detalheServidorSchema.parse({
    pessoa: { id: pessoa.id, nome: pessoa.nome, cpf: cpfDecifrado(protetor, pessoa.id, pessoa.cpf_cifrado) },
    matriculas: matriculas.rows.map((m) => ({
      matricula: m.matricula,
      matricula2: m.matricula_2,
      vinculos: vinculosDaMatricula(vinculos.rows, m.matricula),
    })),
  });
}

/** Pessoa com suas matrículas e, em cada matrícula, seus vínculos. */
export async function detalharServidor(
  { banco, protetor }: DependenciasServidores,
  sessao: SessaoAutenticada,
  ip: string,
  pessoaId: string,
): Promise<DetalheServidor> {
  return transacao(banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
    const detalhe = await lerDetalhe(cliente, protetor, pessoaId);
    await auditarConsultaFuncional(cliente, sessao, 'servidor_consultado', 'pessoa', pessoaId, pessoaId, ip);
    return detalhe;
  });
}

function dependenteDaFicha(
  protetor: ProtetorDados,
  pessoaId: string,
  d: LinhaDependente,
): FichaServidor['dependentes'][number] {
  const { nome, cpf } = dependenteDecifrado(protetor, pessoaId, d);
  return { seq: d.seq, parentesco: d.parentesco, dataNascimento: d.data_nascimento, nome: nome ?? '', cpf };
}

/** Detalhe, dependentes e contagens para a ficha do servidor. */
export async function fichaServidor(
  { banco, protetor }: DependenciasServidores,
  sessao: SessaoAutenticada,
  ip: string,
  pessoaId: string,
): Promise<FichaServidor> {
  return transacao(banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
    const detalhe = await lerDetalhe(cliente, protetor, pessoaId);
    const dependentes = await cliente.query<LinhaDependente>(
      `
        SELECT seq, nome_cifrado, cpf_dependente_cifrado, parentesco, to_char(data_nascimento, 'YYYY-MM-DD') AS data_nascimento
        FROM nucleo.dependente WHERE pessoa_id = $1 ORDER BY seq`,
      [pessoaId],
    );
    const contagens = await cliente.query<{ vinculos: number; historico: number }>(
      `
        SELECT (SELECT count(*)::int FROM nucleo.vinculo WHERE pessoa_id = $1) AS vinculos,
          (SELECT count(*)::int FROM nucleo.historico_funcional h JOIN nucleo.vinculo v
            ON v.matricula = h.matricula AND v.numero_vinculo = h.numero_vinculo WHERE v.pessoa_id = $1) AS historico`,
      [pessoaId],
    );
    await auditarConsultaFuncional(cliente, sessao, 'ficha_servidor_consultada', 'pessoa', pessoaId, pessoaId, ip);
    return fichaServidorSchema.parse({
      ...detalhe,
      dependentes: dependentes.rows.map((d) => dependenteDaFicha(protetor, pessoaId, d)),
      totalVinculos: contagens.rows[0].vinculos,
      totalHistoricoFuncional: contagens.rows[0].historico,
    });
  });
}
