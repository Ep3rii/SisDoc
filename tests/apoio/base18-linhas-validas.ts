// Linha válida completa de cada uma das 18 planilhas (spec 003, T056 e T057): valores canônicos e coerentes que
// não disparam nenhuma regra da etapa (a), para os testes de `avaliarLinha` alterarem só o campo do caso.
// CPF e PIS/PASEP com dígito verificador válido, gerados aqui; tudo fictício.
import type { NomePlanilha } from '@sisdoc/contratos';
import { pisSintetico } from './base18-coerentes';
import { LINHAS_VALIDAS_DEMAIS, MATRICULA_VALIDA, type LinhaTexto } from './base18-linhas-validas-demais';
import { cpfSintetico } from './dados-sinteticos';

export { MATRICULA_VALIDA, type LinhaTexto } from './base18-linhas-validas-demais';

/** CPF fictício de 11 dígitos sem zero à esquerda e com DV válido (`12345678909`). */
export const CPF_VALIDO = cpfSintetico(123456789);
export const PIS_VALIDO = pisSintetico(1);
export const COD_PESSOA_VALIDO = '500001';

function pessoa(): LinhaTexto {
  return {
    cod_pessoa: COD_PESSOA_VALIDO,
    cpf: CPF_VALIDO,
    nome: 'PESSOA FICTICIA UM',
    nome_social: '',
    data_nascimento: '1980-05-10',
    sexo: 'F',
    estado_civil: 'SOLTEIRA',
    nome_mae: 'MAE FICTICIA',
    nome_pai: '',
    nacionalidade: 'BRASILEIRA',
    naturalidade: 'CIDADE FICTICIA',
    uf_nascimento: 'SP',
    rg_numero: '1234567',
    rg_orgao_emissor: 'SSP',
    rg_uf: 'SP',
    rg_data_emissao: '2000-01-15',
    pis_pasep: PIS_VALIDO,
    titulo_eleitor: '',
    titulo_zona: '',
    titulo_secao: '',
    ctps_numero: '',
    ctps_serie: '',
    ctps_uf: '',
    escolaridade: 'SUPERIOR COMPLETO',
    endereco_logradouro: 'RUA FICTICIA',
    endereco_numero: '100',
    endereco_complemento: '',
    endereco_bairro: 'BAIRRO FICTICIO',
    endereco_cidade: 'CIDADE FICTICIA',
    endereco_uf: 'SP',
    endereco_cep: '01001000',
    email: '',
    telefone: '',
  };
}

function vinculo(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    id_funcionario: '900001',
    numfunc: '10001',
    numvinc: '1',
    cod_pessoa: COD_PESSOA_VALIDO,
    cpf: CPF_VALIDO,
    data_admissao: '2010-03-15',
    data_nomeacao: '',
    processo_admissao: '',
    cod_vinculo: '1',
    vinculo: 'VINCULO 1',
    status_admissao: '',
    demitido: 'NÃO',
    data_demissao: '',
    fim_contrato: '',
    mov_vacancia_cod: '',
    mov_vacancia: '',
    cod_cargo_atual: '101',
    cargo_atual: 'CARGO 101',
    cod_cargo_efetivo: '101',
    cargo_efetivo: 'CARGO 101',
    comissionado: 'NÃO',
    cod_cargo_comissionado: '',
    cargo_origem: '',
    cbo: '',
    carreira: 'CARREIRA FICTICIA',
    nivel: 'NIVEL I',
    referencia: 'REF 1',
    tabela: 'TAB1',
    letra_padrao: 'C',
    valor_salario: '3500.00',
    horas_semanais: '40',
    horas_mensais_efetivo: '',
    cod_unidade: '11',
    unidade: 'UNIDADE 11',
    sigla_unidade: 'UN11',
    cod_local: '',
    local: '',
    data_base_tempo: '',
    readaptado: '',
    data_aposentadoria: '',
    beneficio_aposentadoria: '',
    data_licenca_premio: '',
    situacao_atual: 'ATIVO',
    tipo_orcamento: '',
  };
}

const LINHAS_VALIDAS: Readonly<Record<NomePlanilha, () => LinhaTexto>> = {
  pessoa,
  vinculo,
  ...LINHAS_VALIDAS_DEMAIS,
};

/** Cópia nova da linha válida da planilha, com as alterações do caso por cima. */
export function linhaValida(nome: NomePlanilha, alteracoes: Readonly<LinhaTexto> = {}): LinhaTexto {
  return { ...LINHAS_VALIDAS[nome](), ...alteracoes };
}
