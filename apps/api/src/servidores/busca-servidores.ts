// Busca do cadastro por nome, CPF (HMAC), matrícula ou matrícula 2.
import {
  cpfSchema,
  mascararCpf,
  normalizarNomeBusca,
  type BuscarServidoresQuery,
  type PaginaBuscaServidores,
} from '@sisdoc/contratos';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { cpfDecifrado, type DependenciasServidores } from './dependencias-servidores';

type LinhaBusca = {
  pessoa_id: string;
  vinculo_id: string;
  nome: string;
  cpf_cifrado: Buffer;
  matricula: string;
  numero_vinculo: number;
  situacao: string;
  cargo_descricao: string;
  orgao: string | null;
};

type TermosDaBusca = { padraoNome: string | null; matricula: string | null; cpfHash: Buffer | null };

const SQL_BUSCA_SERVIDORES = `
        SELECT p.id::text AS pessoa_id, v.id::text AS vinculo_id, p.nome, p.cpf_cifrado, v.matricula, v.numero_vinculo,
          v.situacao, v.cargo_descricao, v.orgao
        FROM nucleo.vinculo v
        JOIN nucleo.matricula m ON m.matricula = v.matricula
        JOIN nucleo.pessoa p ON p.id = v.pessoa_id
        WHERE ($4::uuid IS NULL OR (v.matricula, v.numero_vinculo) >
            (SELECT c.matricula, c.numero_vinculo FROM nucleo.vinculo c WHERE c.id = $4::uuid))
          AND (($1::text IS NOT NULL AND p.nome_busca LIKE $1 ESCAPE '#')
            OR ($2::text IS NOT NULL AND (v.matricula = $2 OR m.matricula_2 = $2))
            OR ($3::bytea IS NOT NULL AND p.cpf_hash = $3))
        ORDER BY v.matricula, v.numero_vinculo LIMIT $5
      `;

/** Os três critérios da busca; cada um só vale quando o tipo pedido o admite (sem tipo, todos valem). */
function termosDaBusca(consulta: BuscarServidoresQuery, protetor: ProtetorDados): TermosDaBusca {
  const termo = consulta.q;
  const nome = normalizarNomeBusca(termo);
  const cpf = cpfSchema.safeParse(consulta.q);
  const padraoNome =
    (consulta.tipo === 'nome' || !consulta.tipo) && nome.length >= 3 ? `%${nome.replace(/[#%_]/g, '#$&')}%` : null;
  const matricula =
    (consulta.tipo === 'matricula' || !consulta.tipo) && termo.length > 0 && termo.length <= 15 ? termo.trim() : null;
  const cpfHash = (consulta.tipo === 'cpf' || !consulta.tipo) && cpf.success ? protetor.hashCpf(cpf.data) : null;
  return { padraoNome, matricula, cpfHash };
}

function itemDaBusca(linha: LinhaBusca, protetor: ProtetorDados): PaginaBuscaServidores['itens'][number] {
  return {
    pessoaId: linha.pessoa_id,
    vinculoId: linha.vinculo_id,
    nome: linha.nome,
    cpfMascarado: mascararCpf(cpfDecifrado(protetor, linha.pessoa_id, linha.cpf_cifrado)),
    matricula: linha.matricula,
    numeroVinculo: linha.numero_vinculo,
    situacao: linha.situacao,
    cargo: linha.cargo_descricao,
    orgao: linha.orgao,
  };
}

/**
 * Busca por nome, CPF (HMAC), matrícula ou matrícula 2; uma linha por vínculo, em ordem de matrícula e número.
 * Sempre com termo (FR-005: não há lista de pessoas sem termo) e com o CPF mascarado (D8).
 */
export async function buscarServidores(
  { banco, protetor }: DependenciasServidores,
  sessao: SessaoAutenticada,
  ip: string,
  consulta: BuscarServidoresQuery,
): Promise<PaginaBuscaServidores> {
  const { padraoNome, matricula, cpfHash } = termosDaBusca(consulta, protetor);
  return transacao(banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
    const resultado = await cliente.query<LinhaBusca>(SQL_BUSCA_SERVIDORES, [
      padraoNome,
      matricula,
      cpfHash,
      consulta.cursor ?? null,
      consulta.limite + 1,
    ]);
    await auditarConsultaFuncional(cliente, sessao, 'servidores_pesquisados', 'busca', null, null, ip);
    const itens = resultado.rows.slice(0, consulta.limite);
    return {
      itens: itens.map((linha) => itemDaBusca(linha, protetor)),
      proximoCursor: resultado.rows.length > consulta.limite ? itens[itens.length - 1].vinculo_id : null,
    };
  });
}
