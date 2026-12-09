import type { OcorrenciaCarga } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { pacoteVazio } from '../apps/api/dist/importacao/pacote.js';
import { adicionarItemAoPacote } from '../apps/api/dist/sincronizacao/mapeamento-sincronizacao.js';
import { cpfFicticioSimulado, pessoaFicticia } from './apoio/api-simulada.js';

function mapear(item: unknown) {
  const pacote = pacoteVazio();
  const ocorrencias: OcorrenciaCarga[] = [];
  const resultado = adicionarItemAoPacote(item, 7, pacote, ocorrencias);
  return { pacote, ocorrencias, resultado };
}

describe('item da API do pull → pacote interno', () => {
  it('distribui pessoa, matrícula, vínculo e históricos com as chaves herdadas', () => {
    const { pacote, ocorrencias, resultado } = mapear(pessoaFicticia(1));
    expect(ocorrencias).toEqual([]);
    expect(resultado).toEqual({ cpf: cpfFicticioSimulado(700000001), removido: false });
    expect(pacote.pessoa).toHaveLength(1);
    expect(pacote.pessoa[0]).toMatchObject({
      posicao: 7,
      dado: { nome: 'Servidor Ficticio API 0001', sexo: null, end_uf: null },
    });
    expect(pacote.matricula[0].dado).toEqual({
      matricula: 'A0001',
      cpf: cpfFicticioSimulado(700000001),
      matricula_2: null,
    });
    expect(pacote.vinculo[0].dado).toMatchObject({
      matricula: 'A0001',
      numero_vinculo: 1,
      cargo_descricao: 'Cargo ficticio',
    });
    expect(pacote.historico_funcional[0].dado).toMatchObject({
      id: 800001,
      matricula: 'A0001',
      numero_vinculo: 1,
      tipo: 'FERIAS',
    });
    expect(pacote.historico_financeiro[0].dado).toMatchObject({
      id: 900001,
      matricula: 'A0001',
      numero_vinculo: 1,
      valor: '1234.50',
    });
  });

  it('rejeita campo desconhecido com motivo, sem renomear nem promover o campo', () => {
    const item = pessoaFicticia(2) as {
      pessoa: Record<string, unknown>;
      matriculas: { vinculos: Record<string, unknown>[] }[];
    };
    item.pessoa.apelido = 'não existe no dicionário';
    item.matriculas[0].vinculos[0].lotacao = 'idem';
    const { pacote, ocorrencias } = mapear(item);
    expect(pacote.pessoa).toHaveLength(0);
    expect(ocorrencias[0]).toMatchObject({ tabela: 'pessoa', posicao: 7, tipo: 'rejeitada' });
    expect(ocorrencias[0].motivo).toMatch(/^Item 7 do pull: /);
    expect(ocorrencias[0].motivo).toContain('apelido');
    expect(JSON.stringify(ocorrencias)).not.toContain(cpfFicticioSimulado(700000002));
    // Sem a pessoa, as linhas dependentes também não entram; o vínculo ainda acusa o campo desconhecido.
    const extra = mapear({ ...pessoaFicticia(3), extra: true });
    expect(extra.ocorrencias[0].motivo).toContain('campo desconhecido no item (extra)');
  });

  it('recusa chave herdada diferente da do nível acima', () => {
    const item = pessoaFicticia(4) as {
      matriculas: { vinculos: { historico_funcional: Record<string, unknown>[] }[] }[];
    };
    item.matriculas[0].vinculos[0].historico_funcional[0].matricula = 'OUTRA';
    const { pacote, ocorrencias } = mapear(item);
    expect(pacote.historico_funcional).toHaveLength(0);
    expect(ocorrencias).toEqual([
      expect.objectContaining({
        tabela: 'historico_funcional',
        tipo: 'rejeitada',
        motivo: 'Item 7 do pull: matricula diferente do nível acima no item.',
      }),
    ]);
  });

  it('item removido vira ocorrência para conferência e não gera linhas', () => {
    const { pacote, ocorrencias, resultado } = mapear({
      pessoa: { cpf: cpfFicticioSimulado(700000005) },
      removido: true,
    });
    expect(resultado.removido).toBe(true);
    expect(Object.values(pacote).every((linhas) => linhas.length === 0)).toBe(true);
    expect(ocorrencias).toEqual([expect.objectContaining({ tabela: 'pessoa', posicao: 7, tipo: 'removida' })]);
    expect(ocorrencias[0].motivo).not.toContain(cpfFicticioSimulado(700000005));
  });

  it('valores fora do dicionário são rejeitados linha a linha', () => {
    const item = pessoaFicticia(6) as {
      matriculas: { vinculos: { historico_financeiro: Record<string, unknown>[] }[] }[];
    };
    item.matriculas[0].vinculos[0].historico_financeiro[0].valor = '1.234,50';
    const { pacote, ocorrencias } = mapear(item);
    expect(pacote.vinculo).toHaveLength(1);
    expect(pacote.historico_financeiro).toHaveLength(0);
    expect(ocorrencias[0]).toMatchObject({ tabela: 'historico_financeiro', tipo: 'rejeitada' });
    // Motivo em português com o rótulo legível da coluna (antes: nome técnico "valor: ...").
    expect(ocorrencias[0].motivo).toBe('Item 7 do pull: Valor: use ponto decimal e duas casas (ex.: 1234.50).');
    expect(ocorrencias[0].motivo).not.toContain('1.234,50');
  });
});
