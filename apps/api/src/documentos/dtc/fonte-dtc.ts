import { aplicarAjustesCadastro, fonteDtcSchema, type ConteudoDtc, type FonteDtc } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import { enderecoDe } from '../../servidores/endereco';
import { dadoProtegidoInvalido } from '../dado-protegido';
import type { LinhaDtc, RevisoesFonte } from './linha-dtc';
import type { PeriodoFonteDtc } from './revisao-fonte-dtc';

export type OrigemFonteDtc = Omit<RevisoesFonte, 'periodos'> & {
  cpf_cifrado: Buffer;
  cpf_hash: Buffer;
  nascimento: string | null;
  nome_mae_cifrado: Buffer | null;
  nome_pai_cifrado: Buffer | null;
  pis_pasep_cifrado: Buffer | null;
  rg_numero_cifrado: Buffer | null;
  rg_orgao: string | null;
  rg_expedicao: string | null;
  titulo_eleitor_cifrado: Buffer | null;
  end_logradouro_cifrado: Buffer | null;
  end_numero_cifrado: Buffer | null;
  end_cep_cifrado: Buffer | null;
  end_bairro: string | null;
  end_cidade: string | null;
  end_uf: string | null;
  regime_juridico: string | null;
  cargo: string | null;
  referencia: string | null;
  orgao_nome: string | null;
  numero_vinculo: number;
  situacao: string;
  consultado_em: Date;
  fonte_selecionada_alterada: boolean | null;
};

const SQL_FONTE_DTC = `
      SELECT p.cpf_cifrado, p.cpf_hash, to_char(p.data_nascimento, 'YYYY-MM-DD') AS nascimento,
        p.nome_mae_cifrado, p.nome_pai_cifrado, p.pis_pasep_cifrado, p.rg_numero_cifrado, p.rg_orgao_emissor AS rg_orgao,
        to_char(p.rg_data_expedicao, 'YYYY-MM-DD') AS rg_expedicao, p.titulo_eleitor_cifrado,
        p.end_logradouro_cifrado, p.end_numero_cifrado, p.end_cep_cifrado, p.end_bairro, p.end_cidade, p.end_uf,
        v.regime_juridico, v.cargo_descricao AS cargo, v.referencia, v.orgao AS orgao_nome,
        p.revisao_fonte::text AS pessoa_revisao, v.revisao_fonte::text AS vinculo_revisao,
        v.numero_vinculo, v.situacao, clock_timestamp() AS consultado_em,
        (c.revisao_pessoa <> p.revisao_fonte OR c.revisao_vinculo <> v.revisao_fonte) AS fonte_selecionada_alterada
      FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id
      LEFT JOIN documentos.conferencia_dtc c ON c.documento_id = $3 AND c.revisao_documento = $4
      WHERE p.id = $1 AND v.id = $2
    `;

/** Textos protegidos da pessoa que entram na fonte da DTC, já decifrados e validados. */
export type TextosPessoaDtc = {
  nomePai: string | null;
  pisPasep: string | null;
  rg: string | null;
  tituloEleitor: string | null;
  logradouro: string | null;
  numero: string | null;
  cep: string | null;
};

/** Lê pessoa, vínculo e conferência atual; DTC conferida sem conferência registrada é inconsistência (500). */
export async function consultarOrigemFonteDtc(cliente: PoolClient, linha: LinhaDtc): Promise<OrigemFonteDtc> {
  const consulta = await cliente.query<OrigemFonteDtc>(SQL_FONTE_DTC, [
    linha.pessoa_id,
    linha.vinculo_id,
    linha.id,
    linha.revisao,
  ]);
  const origem = consulta.rows[0];
  if (!origem) throw new Error('Pessoa ou vínculo da DTC deixou de existir.');
  if (linha.status === 'conferido' && origem.fonte_selecionada_alterada === null) {
    throw new Error('DTC conferida sem registro correspondente.');
  }
  return origem;
}

/** Valida UTF-8 e caracteres do texto protegido; corrupção conhecida é sinalizada, outros erros propagam. */
export function lerTextoPessoa(
  protetor: ProtetorDados,
  pessoaId: string,
  campo: string,
  cifrado: Buffer | null,
): { valor: string | null } | { erro: true } {
  if (cifrado === null) return { valor: null };
  let protegido: Buffer;
  try {
    protegido = protetor.decifrar(cifrado, { schema: 'nucleo', tabela: 'pessoa', registroId: pessoaId, campo });
  } catch (erro) {
    if (!dadoProtegidoInvalido(erro)) throw erro;
    return { erro: true };
  }
  const texto = protegido.toString('utf8');
  // eslint-disable-next-line no-control-regex -- caracteres de controle no texto decifrado indicam corrupção
  if (!Buffer.from(texto, 'utf8').equals(protegido) || texto.length > 2000 || /[\u0000-\u001f\u007f]/.test(texto)) {
    return { erro: true };
  }
  return { valor: texto.trim() ? texto : null };
}

/**
 * Decifra os sete textos antes de olhar qualquer resultado: um erro desconhecido num campo posterior continua
 * propagando mesmo que um anterior esteja corrompido. Devolve undefined se algum estiver corrompido.
 */
export function lerTextosPessoa(
  protetor: ProtetorDados,
  pessoaId: string,
  origem: OrigemFonteDtc,
): TextosPessoaDtc | undefined {
  const textos = {
    nomePai: lerTextoPessoa(protetor, pessoaId, 'nome_pai_cifrado', origem.nome_pai_cifrado),
    pisPasep: lerTextoPessoa(protetor, pessoaId, 'pis_pasep_cifrado', origem.pis_pasep_cifrado),
    rg: lerTextoPessoa(protetor, pessoaId, 'rg_numero_cifrado', origem.rg_numero_cifrado),
    tituloEleitor: lerTextoPessoa(protetor, pessoaId, 'titulo_eleitor_cifrado', origem.titulo_eleitor_cifrado),
    logradouro: lerTextoPessoa(protetor, pessoaId, 'end_logradouro_cifrado', origem.end_logradouro_cifrado),
    numero: lerTextoPessoa(protetor, pessoaId, 'end_numero_cifrado', origem.end_numero_cifrado),
    cep: lerTextoPessoa(protetor, pessoaId, 'end_cep_cifrado', origem.end_cep_cifrado),
  };
  const valores: TextosPessoaDtc = {
    nomePai: null,
    pisPasep: null,
    rg: null,
    tituloEleitor: null,
    logradouro: null,
    numero: null,
    cep: null,
  };
  for (const chave of Object.keys(textos) as Array<keyof typeof textos>) {
    const leitura = textos[chave];
    if ('erro' in leitura) return undefined;
    valores[chave] = leitura.valor;
  }
  return valores;
}

/** Partes já lidas e validadas com que a fonte da DTC é montada. */
export type PartesFonteDtc = {
  linha: LinhaDtc;
  origem: OrigemFonteDtc;
  periodos: PeriodoFonteDtc[];
  provaFonte: string;
  cpf: string;
  nomeMae: string | null;
  textos: TextosPessoaDtc;
  ajustesCadastro: ConteudoDtc['ajustesCadastro'];
};

/** Aplica os ajustes de cadastro do rascunho e valida a fonte; undefined quando ela não passa no contrato. */
export function montarFonteDtc(partes: PartesFonteDtc): FonteDtc | undefined {
  const { linha, origem, textos } = partes;
  // Sem períodos IPAM na base (R6): a DTC IPAM usa os períodos informados no rascunho.
  const ipam = partes.periodos.map(({ inicio, fim }) => ({ inicio, fim }));
  const fonte = fonteDtcSchema.safeParse(
    aplicarAjustesCadastro(
      {
        documentoId: linha.id,
        revisao: linha.revisao,
        provaFonte: partes.provaFonte,
        consultadoEm: origem.consultado_em.toISOString(),
        nome: linha.nome,
        matricula: linha.matricula,
        cpf: partes.cpf,
        nascimento: origem.nascimento,
        nomeMae: partes.nomeMae,
        nomePai: textos.nomePai,
        pisPasep: textos.pisPasep,
        rg: textos.rg,
        tituloEleitor: textos.tituloEleitor,
        endereco: enderecoDe({
          logradouro: textos.logradouro,
          numero: textos.numero,
          bairro: origem.end_bairro,
          cidade: origem.end_cidade,
          uf: origem.end_uf,
          cep: textos.cep,
        }),
        rgOrgao: origem.rg_orgao,
        rgExpedicao: origem.rg_expedicao,
        regimeJuridico: origem.regime_juridico,
        cargo: origem.cargo,
        referencia: origem.referencia,
        orgao: origem.orgao_nome,
        admissao: linha.admissao,
        periodosIpam: ipam,
        numeroVinculo: origem.numero_vinculo,
        situacao: origem.situacao,
      },
      partes.ajustesCadastro,
    ),
  );
  return fonte.success ? fonte.data : undefined;
}
