// Etapa (a) da importação da base, histórico funcional e dossiê (spec 003, T056; FR-023, FR-025): a função pura
// `avaliarLinha` em historico_vinculo, historico_cargo, ferias, afastamento_licenca, ato_funcional e
// documento_digitalizado, com G3, G11b, N11, N16, N17 e N33 (um caso que dispara e um que não, com o efeito do
// catálogo, o campo e o `rejeitada`). Sem banco; dados fictícios.
import { describe, expect, it } from 'vitest';
import { avaliar, avaliarLinha, contextoDe, dispara, naoDispara, planilhaDoContrato } from './apoio/regras-linha';

const GRUPO = [
  'historico_vinculo',
  'historico_cargo',
  'ferias',
  'afastamento_licenca',
  'ato_funcional',
  'documento_digitalizado',
] as const;

describe('Etapa (a) da importação da base: histórico funcional e dossiê', () => {
  it('a linha válida de cada planilha do grupo passa sem ocorrência', () => {
    for (const nome of GRUPO) naoDispara(nome, {}, 'nenhuma');
  });

  it('G3 dispara: linha desalinhada em cada planilha do grupo', () => {
    for (const nome of GRUPO) {
      const avaliada = avaliarLinha(planilhaDoContrato(nome), null, contextoDe(nome));
      expect(avaliada.rejeitada, nome).toBe(true);
      expect(avaliada.ocorrencias, nome).toEqual([
        expect.objectContaining({ regra: 'G3', campo: 'linha', tipo: 'rejeitada' }),
      ]);
    }
  });

  it('G3 não dispara: linha com todos os campos', () => {
    naoDispara('ferias', {}, 'G3');
  });

  it('G11b dispara: resíduo de codificação que a releitura não limpa, em campo obrigatório e opcional', () => {
    dispara('ato_funcional', { assunto: 'NOMEACAO â€” CARGO' }, 'G11b', 'assunto', 'rejeitada');
    dispara('ferias', { observacao: 'GOZO â€œPARCIALâ€' }, 'G11b', 'observacao', 'rejeitada');
  });

  it('G11b não dispara: texto UTF-8 correto com acentos', () => {
    naoDispara('ato_funcional', { assunto: 'NOMEAÇÃO E POSSE' }, 'G11b');
  });

  it('formato vale para campo opcional preenchido: data opcional inválida rejeita com G7', () => {
    dispara('ato_funcional', { data_publicacao_dom: '31/04/2010' }, 'G7', 'data_publicacao_dom', 'rejeitada');
    dispara('afastamento_licenca', { ato_data: '2019-00-10' }, 'G7', 'ato_data', 'rejeitada');
    dispara('historico_vinculo', { valor_salario: '12,3,4' }, 'G9', 'valor_salario', 'rejeitada');
  });

  it('obrigatório vazio rejeita com G5 nas planilhas do grupo', () => {
    dispara('historico_vinculo', { tipo_mudanca: '' }, 'G5', 'tipo_mudanca', 'rejeitada');
    dispara('documento_digitalizado', { pagina: '' }, 'G5', 'pagina', 'rejeitada');
  });

  it('N11 dispara: letra_padrao do histórico de cargo fora de A a J', () => {
    dispara('historico_cargo', { letra_padrao: 'Z' }, 'N11', 'letra_padrao', 'rejeitada');
  });

  it('N11 não dispara: letra_padrao A no histórico de cargo', () => {
    naoDispara('historico_cargo', { letra_padrao: 'A' }, 'N11');
  });

  it('N16 dispara: fim antes do início em férias, afastamento e histórico de cargo', () => {
    dispara('ferias', { data_fim: '2016-06-30' }, 'N16', 'data_fim', 'rejeitada');
    dispara('afastamento_licenca', { data_fim: '2019-02-28' }, 'N16', 'data_fim', 'rejeitada');
    dispara('historico_cargo', { data_fim: '2009-12-31' }, 'N16', 'data_fim', 'rejeitada');
  });

  it('N16 não dispara: fim no dia do início, e fim vazio no histórico de cargo (condicional)', () => {
    naoDispara('ferias', { data_fim: '2016-07-01' }, 'N16');
    naoDispara('afastamento_licenca', { data_fim: '2019-03-01' }, 'N16');
    expect(naoDispara('historico_cargo', { data_fim: '' }, 'N16').valores.data_fim).toBeNull();
  });

  it('N17 dispara: fim do aquisitivo antes do início', () => {
    dispara('ferias', { aquisitivo_fim: '2014-12-31' }, 'N17', 'aquisitivo_fim', 'rejeitada');
  });

  it('N17 não dispara: fim do aquisitivo no dia do início', () => {
    naoDispara('ferias', { aquisitivo_fim: '2015-01-01' }, 'N17');
  });

  it('N33 dispara: valor fora da lista do dicionário em férias, ato, documento e histórico de cargo', () => {
    dispara('ferias', { status: 'PENDENTE' }, 'N33', 'status', 'rejeitada');
    dispara('ato_funcional', { origem: 'PLANILHA' }, 'N33', 'origem', 'rejeitada');
    dispara('documento_digitalizado', { status_ocr: 'ERRO' }, 'N33', 'status_ocr', 'rejeitada');
    expect(dispara('historico_cargo', { classe: 'IV' }, 'N33', 'classe', 'rejeitada').valorOriginal).toBe('IV');
  });

  it('N33 não dispara: outros valores da lista do dicionário', () => {
    naoDispara('ferias', { status: 'RETIFICADA' }, 'N33');
    naoDispara('ato_funcional', { origem: 'DOSSIÊ FÍSICO' }, 'N33');
    naoDispara('documento_digitalizado', { status_ocr: 'CONFERIDO' }, 'N33');
    naoDispara('historico_cargo', { classe: 'III' }, 'N33');
  });

  it('condicionais vazios do grupo passam: id_documento do ato e conferência do documento', () => {
    naoDispara('ato_funcional', { id_documento: '' }, 'N33');
    naoDispara('documento_digitalizado', { conferido_por: '', data_conferencia: '' }, 'N33');
    expect(avaliar('documento_digitalizado', { conferido_por: '1000002' }).rejeitada).toBe(false);
  });
});
