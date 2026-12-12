// Spec 003, fatia 1 (T006; FR-008, FR-056, FR-065; contracts/pacote-zip.md, seção 1; contracts/depara-e-catalogo.md,
// seção 3): planilhas e de-para versão 1 contra o dicionário da base e o esquema de um banco descartável.
import {
  CAMPOS_SENSIVEIS,
  contarDestinos,
  DEPARA_BASE,
  PLANILHAS_BASE,
  problemasDoDepara,
  type DeparaPlanilha,
  type DestinoCampo,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { camposDoDicionarioBase } from './apoio/dicionario-base';
import { prepararEsquemaDescartavel } from './apoio/esquema-descartavel';
import { problemasDosDestinos } from './apoio/destinos-depara';

const ARQUIVOS = [
  'pessoa.csv',
  'vinculo.csv',
  'historico_vinculo.csv',
  'historico_cargo.csv',
  'ferias.csv',
  'afastamento_licenca.csv',
  'ato_funcional.csv',
  'documento_digitalizado.csv',
  'evento.csv',
  'lancamento_financeiro_<aaaa>.csv',
  'estagio_probatorio.csv',
  'avaliacao.csv',
  'avaliacao_fator.csv',
  'fator_avaliacao.csv',
  'progressao.csv',
  'promocao.csv',
  'capacitacao_titulacao.csv',
  'comissao_desenvolvimento.csv',
];

/** FR-065: CPF, RG, título, PIS/PASEP, CTPS, endereço, nome, filiação, nascimento e valores financeiros. */
const SENSIVEIS_FR065 = [
  ...['cpf', 'nome', 'nome_social', 'data_nascimento', 'nome_mae', 'nome_pai'].map((campo) => `pessoa.${campo}`),
  ...['rg_numero', 'rg_orgao_emissor', 'rg_uf', 'rg_data_emissao', 'pis_pasep'].map((campo) => `pessoa.${campo}`),
  ...['titulo_eleitor', 'titulo_zona', 'titulo_secao', 'ctps_numero', 'ctps_serie', 'ctps_uf'].map(
    (c) => `pessoa.${c}`,
  ),
  ...['logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'cep'].map((c) => `pessoa.endereco_${c}`),
  'pessoa.email',
  'pessoa.telefone',
  'vinculo.cpf',
  'vinculo.valor_salario',
  'historico_vinculo.ato_descricao',
  'historico_vinculo.valor_salario',
  'historico_cargo.valor_salario',
  'ferias.observacao',
  'lancamento_financeiro.valor',
];

/** "Só cruzamento" do data-model.md, seção 8, e do dicionário (docs/DADOS_SISDOC.md, seção 1.1). */
const SO_CRUZAMENTO = [
  'vinculo.cod_pessoa',
  'vinculo.demitido',
  'vinculo.cod_cargo_atual',
  'vinculo.cargo_atual',
  'vinculo.comissionado',
  'vinculo.cod_cargo_comissionado',
  'historico_vinculo.cod_vinculo',
  'documento_digitalizado.texto_ocr',
  'evento.base_ipam',
  'evento.base_inss',
  'evento.usar_em_dof',
  'evento.usar_em_dtc',
];

function comDestinos(planilha: string, campos: [string, DestinoCampo][]): DeparaPlanilha[] {
  return DEPARA_BASE.map((item) =>
    item.planilha === planilha ? { ...item, campos: campos.map(([campo, destino]) => ({ campo, destino })) } : item,
  );
}

describe('planilhas e de-para versão 1 da base de 18 tabelas (spec 003, fatia 1)', () => {
  const banco = prepararEsquemaDescartavel('depara');

  it('(a) as 18 planilhas têm os arquivos do contrato, os 4 grupos da tela e os campos na ordem do dicionário', () => {
    expect(PLANILHAS_BASE.map((item) => item.arquivo)).toEqual(ARQUIVOS);
    const grupos = new Map<string, number>();
    for (const item of PLANILHAS_BASE) grupos.set(item.grupo, (grupos.get(item.grupo) ?? 0) + 1);
    expect(Object.fromEntries(grupos)).toEqual({
      cadastro_vinculo: 2,
      historico_dossie: 6,
      ficha_financeira: 2,
      avaliacao_carreira: 8,
    });
    const dicionario = camposDoDicionarioBase();
    expect([...dicionario.keys()]).toEqual(PLANILHAS_BASE.map((item) => item.nome));
    for (const planilha of PLANILHAS_BASE) {
      const doContrato = planilha.campos.map(({ nome, tipo, obrigatorio }) => ({ nome, tipo, obrigatorio }));
      expect(doContrato, planilha.nome).toEqual(dicionario.get(planilha.nome));
    }
    expect(PLANILHAS_BASE.flatMap((item) => item.campos)).toHaveLength(214);
    expect([...CAMPOS_SENSIVEIS].sort()).toEqual([...SENSIVEIS_FR065].sort());
  });

  it('(b) cada um dos 214 campos tem exatamente um destino', () => {
    expect(problemasDoDepara(PLANILHAS_BASE, DEPARA_BASE)).toEqual([]);
    const pessoa = DEPARA_BASE[0].campos.map((item): [string, DestinoCampo] => [item.campo, item.destino]);
    const semDestino = comDestinos('pessoa', pessoa.slice(1));
    expect(problemasDoDepara(PLANILHAS_BASE, semDestino)).toEqual(['pessoa.cod_pessoa: 0 destinos']);
    const comDois = comDestinos('pessoa', [...pessoa, pessoa[2]]);
    expect(problemasDoDepara(PLANILHAS_BASE, comDois)).toEqual(['pessoa.nome: 2 destinos']);
    const intruso = comDestinos('pessoa', [...pessoa, ['campo_ficticio', pessoa[0][1]]]);
    expect(problemasDoDepara(PLANILHAS_BASE, intruso)).toEqual(['pessoa.campo_ficticio: campo fora do dicionário']);
  });

  it('(c) cada coluna de destino existe no esquema e cabe o tamanho do campo (G13)', async () => {
    expect(await problemasDosDestinos(banco.cliente(), PLANILHAS_BASE, DEPARA_BASE)).toEqual([]);
  });

  it('(d) texto_ocr, as 4 marcações do evento e os campos repetidos são só cruzamento', () => {
    const marcados = DEPARA_BASE.flatMap((item) =>
      item.campos.filter((campo) => campo.destino.tipo === 'so_cruzamento').map((c) => `${item.planilha}.${c.campo}`),
    );
    expect(marcados.sort()).toEqual([...SO_CRUZAMENTO].sort());
  });

  it('(e) as contagens da versão 1 do de-para são as registradas em docs/DADOS_SISDOC.md, seção 1.1', () => {
    expect(contarDestinos(DEPARA_BASE)).toEqual({
      nucleoAtual: 62,
      nucleoAmpliado: 136,
      porCorrespondencia: 4,
      soCruzamento: 12,
    });
  });
});
