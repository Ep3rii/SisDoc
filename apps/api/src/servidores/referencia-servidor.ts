// Dados da fonte de um vínculo (cadastro e pessoa) com uma página de históricos ou dependentes.
import { NotFoundException } from '@nestjs/common';
import type { ReferenciaServidor, ReferenciaServidorQuery } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { decifrarTexto, type ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { cpfDecifrado, type DependenciasServidores } from './dependencias-servidores';
import { enderecoDe } from './endereco';
import { dependentesDaPessoa, historicoDoVinculo, type PaginaRegistros } from './registros-referencia';

type LinhaFonteReferencia = {
  id: string;
  revisao_pessoa: string;
  revisao_vinculo: string;
  nome: string;
  data_nascimento: string;
  rg_orgao_emissor: string | null;
  rg_data_expedicao: string | null;
  matricula: string;
  numero_vinculo: number;
  situacao: string;
  regime_juridico: string;
  cargo_descricao: string;
  classe: string | null;
  nivel: string | null;
  referencia: string | null;
  setor: string | null;
  codigo_orgao: string | null;
  orgao: string | null;
  data_admissao: string;
  data_desligamento: string | null;
  end_bairro: string | null;
  end_cidade: string | null;
  end_uf: string | null;
  cpf_cifrado: Buffer;
  nome_mae_cifrado: Buffer | null;
  nome_pai_cifrado: Buffer | null;
  pis_pasep_cifrado: Buffer | null;
  rg_numero_cifrado: Buffer | null;
  titulo_eleitor_cifrado: Buffer | null;
  end_logradouro_cifrado: Buffer | null;
  end_numero_cifrado: Buffer | null;
  end_cep_cifrado: Buffer | null;
};

type CampoCifradoFonte = keyof LinhaFonteReferencia & `${string}_cifrado`;

const SQL_FONTE_REFERENCIA = `SELECT p.id::text, p.revisao_fonte::text AS revisao_pessoa, v.revisao_fonte::text AS revisao_vinculo, p.nome,
          to_char(p.data_nascimento, 'YYYY-MM-DD') AS data_nascimento, p.rg_orgao_emissor,
          to_char(p.rg_data_expedicao, 'YYYY-MM-DD') AS rg_data_expedicao, p.end_bairro, p.end_cidade, p.end_uf,
          p.cpf_cifrado, p.nome_mae_cifrado, p.nome_pai_cifrado, p.pis_pasep_cifrado, p.rg_numero_cifrado,
          p.titulo_eleitor_cifrado, p.end_logradouro_cifrado, p.end_numero_cifrado, p.end_cep_cifrado,
          v.matricula, v.numero_vinculo, v.situacao, v.regime_juridico, v.cargo_descricao, v.classe, v.nivel, v.referencia,
          v.setor, v.codigo_orgao, v.orgao, to_char(v.data_admissao, 'YYYY-MM-DD') AS data_admissao,
          to_char(v.data_desligamento, 'YYYY-MM-DD') AS data_desligamento
        FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id WHERE p.id = $1 AND v.id = $2`;

async function lerFonteReferencia(
  cliente: PoolClient,
  pessoaId: string,
  vinculoId: string,
): Promise<LinhaFonteReferencia> {
  const resultado = await cliente.query<LinhaFonteReferencia>(SQL_FONTE_REFERENCIA, [pessoaId, vinculoId]);
  const fonte = resultado.rows[0];
  if (!fonte) throw new NotFoundException('Vínculo não encontrado para esta pessoa.');
  return fonte;
}

function textoDecifrado(protetor: ProtetorDados, p: LinhaFonteReferencia, campo: CampoCifradoFonte): string | null {
  return decifrarTexto(protetor, p.id, 'pessoa', campo, p[campo] as Buffer | null);
}

function cadastroDaFonte(protetor: ProtetorDados, p: LinhaFonteReferencia): ReferenciaServidor['cadastro'] {
  const texto = (campo: CampoCifradoFonte): string | null => textoDecifrado(protetor, p, campo);
  const endereco = enderecoDe({
    logradouro: texto('end_logradouro_cifrado'),
    numero: texto('end_numero_cifrado'),
    bairro: p.end_bairro,
    cidade: p.end_cidade,
    uf: p.end_uf,
    cep: texto('end_cep_cifrado'),
  });
  return {
    nome: p.nome,
    cpf: cpfDecifrado(protetor, p.id, p.cpf_cifrado),
    nascimento: p.data_nascimento,
    nomeMae: texto('nome_mae_cifrado'),
    nomePai: texto('nome_pai_cifrado'),
    pisPasep: texto('pis_pasep_cifrado'),
    rgNumero: texto('rg_numero_cifrado'),
    rgOrgao: p.rg_orgao_emissor,
    rgExpedicao: p.rg_data_expedicao,
    tituloEleitor: texto('titulo_eleitor_cifrado'),
    endereco,
    matricula: p.matricula,
    numeroVinculo: p.numero_vinculo,
    situacao: p.situacao,
    regimeJuridico: p.regime_juridico,
    cargo: p.cargo_descricao,
    classe: p.classe,
    nivel: p.nivel,
    referencia: p.referencia,
    setor: p.setor,
    orgaoCodigo: p.codigo_orgao,
    orgao: p.orgao,
    admissao: p.data_admissao,
    desligamento: p.data_desligamento,
  };
}

/** A mesma fonte com os rótulos de exibição; a ordem das chaves é a ordem mostrada na tela. */
function pessoaDaFonte(
  p: LinhaFonteReferencia,
  cadastro: ReferenciaServidor['cadastro'],
): ReferenciaServidor['pessoa'] {
  return {
    Nome: p.nome,
    CPF: cadastro.cpf,
    Nascimento: p.data_nascimento,
    Mãe: cadastro.nomeMae,
    Pai: cadastro.nomePai,
    'PIS/PASEP': cadastro.pisPasep,
    RG: cadastro.rgNumero,
    'Órgão expedidor': p.rg_orgao_emissor,
    'Expedição RG': p.rg_data_expedicao,
    'Título de eleitor': cadastro.tituloEleitor,
    Endereço: cadastro.endereco,
  };
}

function registrosDaReferencia(
  cliente: PoolClient,
  protetor: ProtetorDados,
  pessoaId: string,
  fonte: LinhaFonteReferencia,
  consulta: ReferenciaServidorQuery,
): Promise<PaginaRegistros> {
  if (consulta.tipo === 'dependentes') return dependentesDaPessoa(cliente, protetor, pessoaId, consulta);
  return historicoDoVinculo(cliente, protetor, consulta.tipo, fonte.matricula, fonte.numero_vinculo, consulta);
}

/** Dados da fonte de um vínculo e uma página de históricos ou dependentes. */
export async function referenciaServidor(
  { banco, protetor }: DependenciasServidores,
  sessao: SessaoAutenticada,
  ip: string,
  pessoaId: string,
  consulta: ReferenciaServidorQuery,
): Promise<ReferenciaServidor> {
  return transacao(banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
    const fonte = await lerFonteReferencia(cliente, pessoaId, consulta.vinculoId);
    const cadastro = cadastroDaFonte(protetor, fonte);
    const pessoa = pessoaDaFonte(fonte, cadastro);
    const { registros, proximoCursor } = await registrosDaReferencia(cliente, protetor, pessoaId, fonte, consulta);
    await auditarConsultaFuncional(
      cliente,
      sessao,
      'referencias_consultadas',
      consulta.tipo,
      consulta.vinculoId,
      pessoaId,
      ip,
    );
    return {
      pessoaId: fonte.id,
      vinculoId: consulta.vinculoId,
      revisaoPessoa: fonte.revisao_pessoa,
      revisaoVinculo: fonte.revisao_vinculo,
      cadastro,
      pessoa,
      registros,
      proximoCursor,
    };
  });
}
