// Importação única pelo canal arquivo (spec 000-baseline, US4; contracts/layout-carga.md).
import { describe, expect, it } from 'vitest';
import { escreverXlsx } from '../apps/api/dist/importacao/planilhas.js';
import { gerarPacoteSintetico } from './apoio/modelo-sintetico';
import { csvDaTabela, zipDe, zipDoPacote } from './apoio/pacote-arquivos';
import { prepararAmbienteImportacao, type RespostaCarga } from './apoio/ambiente-importacao';

describe('Importação única pelo canal arquivo', () => {
  const amb = prepararAmbienteImportacao();
  const { banco, sessao, requisitar, enviar, gravar, contar } = amb;

  it('exige perfil administrador e validação do mesmo pacote antes de gravar', async () => {
    const zip = zipDoPacote(gerarPacoteSintetico({ pessoas: 2, inicio: 1 }));
    const negado = await requisitar({
      metodo: 'POST',
      rota: 'admin/cargas?modo=validar',
      corpo: zip,
      sessao: sessao('analista'),
    });
    expect(negado.status).toBe(403);
    const semValidacao = await requisitar({
      metodo: 'POST',
      rota: 'admin/cargas?modo=gravar',
      corpo: zip,
      sessao: sessao(),
    });
    expect(semValidacao.status).toBe(409);
    const outra = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas?modo=gravar&validacao=${'a'.repeat(64)}`,
      corpo: zip,
      sessao: sessao(),
    });
    expect(outra.status).toBe(409);
    expect(await contar('pessoa')).toBe(0);
  });

  it('valida sem gravar, grava o pacote inteiro e repete sem mudar nada', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 30, inicio: 100 });
    const zip = zipDoPacote(pacote);
    const validacao = await enviar(zip);
    expect(validacao.status, validacao.corpo).toBe(200);
    expect(validacao.relatorio?.cargaId).toBeNull();
    expect(validacao.relatorio?.contagens.pessoa).toMatchObject({ linhas: 30, incluir: 30, rejeitadas: 0 });
    expect(validacao.relatorio?.contagens.vinculo?.incluir).toBe(pacote.vinculo.length);
    expect(await contar('pessoa')).toBe(0);

    const gravada = await gravar(zip);
    expect(gravada.cargaId).not.toBeNull();
    expect(await contar('pessoa')).toBe(30);
    expect(await contar('matricula')).toBe(pacote.matricula.length);
    expect(await contar('vinculo')).toBe(pacote.vinculo.length);
    expect(await contar('dependente')).toBe(pacote.dependente.length);
    expect(await contar('historico_funcional')).toBe(pacote.historico_funcional.length);
    expect(await contar('historico_financeiro')).toBe(pacote.historico_financeiro.length);
    const carga = (
      await banco().query('SELECT canal, modo, situacao FROM importacao.carga WHERE id = $1', [gravada.cargaId])
    ).rows[0];
    expect(carga).toEqual({ canal: 'arquivo', modo: 'incremental', situacao: 'gravada' });
    // Spec 003, fatia 1 (T012; data-model.md, seção 6): o pacote de 6 tabelas grava o formato e os ids dos históricos.
    const formato = await banco().query('SELECT formato FROM importacao.carga WHERE id = $1', [gravada.cargaId]);
    expect(formato.rows[0].formato).toBe('pacote6');
    for (const tabela of ['historico_funcional', 'historico_financeiro'] as const) {
      const ids = pacote[tabela].map((linha) => linha.id);
      const gravados = await banco().query(
        `SELECT count(*)::int AS n FROM nucleo.${tabela} WHERE id = ANY($1::bigint[])`,
        [ids],
      );
      expect(gravados.rows[0].n, tabela).toBe(ids.length);
    }

    const repetida = await enviar(zip, { gravar: true });
    expect(repetida.status, repetida.corpo).toBe(200);
    expect(repetida.relatorio?.cargaId).toBeNull();
    expect(repetida.relatorio?.podeGravar).toBe(false);
    expect(repetida.relatorio?.contagens.pessoa).toMatchObject({ incluir: 0, alterar: 0, inalteradas: 30 });
  });

  it('grava os valores exatamente como vieram, cifra o que é pessoal e não expõe dado pessoal no relatório', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 3, inicio: 200 });
    const pessoa = pacote.pessoa[0];
    const relatorio = await gravar(zipDoPacote(pacote));
    expect(JSON.stringify(relatorio)).not.toContain(pessoa.cpf);
    const linha = (
      await banco().query(
        `SELECT id::text, cpf_cifrado, nome, to_char(data_nascimento, 'YYYY-MM-DD') AS nascimento,
      nome_mae_cifrado, end_cep_cifrado, agencia_cifrada FROM nucleo.pessoa WHERE cpf_hash = $1`,
        [amb.protetor.hashCpf(pessoa.cpf)],
      )
    ).rows[0];
    expect(linha.nome).toBe(pessoa.nome);
    expect(linha.nascimento).toBe(pessoa.data_nascimento);
    const decifrar = (valor: Buffer, campo: string) =>
      amb.protetor
        .decifrar(valor, { schema: 'nucleo', tabela: 'pessoa', registroId: linha.id, campo })
        .toString('utf8');
    expect(linha.cpf_cifrado.includes(Buffer.from(pessoa.cpf))).toBe(false);
    expect(decifrar(linha.cpf_cifrado, 'cpf_cifrado')).toBe(pessoa.cpf);
    expect(decifrar(linha.nome_mae_cifrado, 'nome_mae_cifrado')).toBe(pessoa.nome_mae);
    expect(decifrar(linha.end_cep_cifrado, 'end_cep_cifrado')).toBe(pessoa.end_cep);
    expect(decifrar(linha.agencia_cifrada, 'agencia_cifrada')).toBe(pessoa.agencia);
    const financeiro = pacote.historico_financeiro[0];
    const valor = (
      await banco().query('SELECT valor::text AS valor FROM nucleo.historico_financeiro WHERE id = $1', [financeiro.id])
    ).rows[0].valor;
    expect(valor).toBe(financeiro.valor);
    const vinculo = pacote.vinculo[0];
    const gravado = (
      await banco().query(
        `SELECT to_char(horario_inicio, 'HH24:MI') AS inicio, jornada_semanal FROM nucleo.vinculo
      WHERE matricula = $1 AND numero_vinculo = $2`,
        [vinculo.matricula, vinculo.numero_vinculo],
      )
    ).rows[0];
    expect(gravado).toEqual({ inicio: vinculo.horario_inicio, jornada_semanal: vinculo.jornada_semanal });
  });

  it('rejeita linhas inválidas ou sem referência com motivo, sem inventar nada', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 2, inicio: 300, segundaMatriculaACada: 0, segundoVinculoACada: 0 });
    pacote.pessoa[1] = { ...pacote.pessoa[1], cpf: '12345678900' };
    pacote.vinculo.push({ ...pacote.vinculo[0], matricula: '999999', numero_vinculo: 1 });
    pacote.historico_funcional.push({
      ...pacote.historico_funcional[0],
      id: 999_999,
      tipo: 'FALTA',
      situacao: 'GOZADAS',
    });
    pacote.historico_financeiro.push({ ...pacote.historico_financeiro[0], id: 999_998, numero_vinculo: 7 });
    pacote.dependente.push({
      cpf_titular: pacote.pessoa[0].cpf,
      seq: 9,
      nome: 'DEPENDENTE FICTICIO',
      cpf_dependente: pacote.pessoa[0].cpf,
      parentesco: 'FILHO',
      data_nascimento: '2015-01-01',
    });
    const resposta = await enviar(zipDoPacote(pacote));
    expect(resposta.status, resposta.corpo).toBe(200);
    const relatorio = resposta.relatorio as RespostaCarga;
    const motivos = relatorio.ocorrencias.map((o) => `${o.tabela}:${o.tipo}:${o.motivo}`).join('\n');
    expect(motivos).toContain('pessoa:rejeitada:CPF: informe um CPF com dígitos verificadores válidos.');
    expect(motivos).toContain('matricula:rejeitada:A pessoa (CPF) da matrícula não existe ou foi rejeitada.');
    expect(motivos).toContain('vinculo:rejeitada:A matrícula do vínculo não existe ou foi rejeitada.');
    expect(motivos).toContain(
      'historico_funcional:rejeitada:Tipo de registro: período aquisitivo, situação e terço só valem para FERIAS.',
    );
    expect(motivos).toContain(
      'historico_financeiro:rejeitada:O vínculo (matrícula + número) do histórico não existe ou foi rejeitado.',
    );
    expect(motivos).toContain(
      'dependente:rejeitada:CPF do dependente: o CPF do dependente não pode ser o CPF do titular.',
    );
    expect(motivos).not.toContain(pacote.pessoa[0].cpf);
    expect(relatorio.contagens.pessoa).toMatchObject({ incluir: 1, rejeitadas: 1 });
  });

  it('rejeita o pacote com coluna desconhecida ou tabela inexistente', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 1, inicio: 400 });
    const colunas = ['cpf', 'nome', 'data_nascimento', 'origem'];
    const comOrigem = zipDe({ 'pessoa.csv': csvDaTabela('pessoa', [{ ...pacote.pessoa[0], origem: 'X' }], colunas) });
    const resposta = await enviar(comOrigem);
    expect(resposta.status).toBe(422);
    expect(resposta.corpo).toContain('Coluna(s) desconhecida(s) em pessoa: origem');
    const tabelaErrada = zipDe({ 'afastamentos.csv': Buffer.from('a;b\n1;2\n') });
    expect((await enviar(tabelaErrada)).status).toBe(422);
  });

  it('aceita XLSX de uma tabela, datas em série do Excel e altera registros existentes', async () => {
    const pacote = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 500,
      historicosPorVinculo: 0,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
    });
    await gravar(zipDoPacote(pacote));
    const pessoa = pacote.pessoa[0];
    const colunas = ['cpf', 'nome', 'data_nascimento', 'sexo'];
    // 1980-01-01 = série 29221 no Excel.
    const xlsx = escreverXlsx([colunas, [pessoa.cpf, 'PESSOA FICTICIA RENOMEADA', '29221', 'F']]);
    const relatorio = await gravar(xlsx, { tabela: 'pessoa' });
    expect(relatorio.contagens.pessoa).toMatchObject({ alterar: 1 });
    const linha = (
      await banco().query(
        `SELECT nome, to_char(data_nascimento, 'YYYY-MM-DD') AS nascimento, nome_mae_cifrado
      FROM nucleo.pessoa WHERE cpf_hash = $1`,
        [amb.protetor.hashCpf(pessoa.cpf)],
      )
    ).rows[0];
    expect(linha.nome).toBe('PESSOA FICTICIA RENOMEADA');
    expect(linha.nascimento).toBe('1980-01-01');
    // Coluna ausente do arquivo é vazia: o sistema não preserva nem completa o valor anterior.
    expect(linha.nome_mae_cifrado).toBeNull();
  });

  it('desfaz uma carga e recusa desfazer quando carga posterior tocou os mesmos registros', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 2, inicio: 600, segundaMatriculaACada: 0, segundoVinculoACada: 0 });
    const primeira = await gravar(zipDoPacote(pacote));
    const alterado = { ...pacote, pessoa: pacote.pessoa.map((p) => ({ ...p, estado_civil: 'CASADO' })) };
    const segunda = await gravar(zipDoPacote(alterado, ['pessoa']));
    expect(segunda.contagens.pessoa?.alterar).toBe(2);
    const recusa = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${primeira.cargaId}/desfazer`,
      sessao: sessao(),
    });
    expect(recusa.status).toBe(409);
    expect(recusa.corpo).toContain('carga posterior');
    const desfeitaSegunda = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${segunda.cargaId}/desfazer`,
      sessao: sessao(),
    });
    expect(desfeitaSegunda.status, desfeitaSegunda.corpo).toBe(200);
    const estado = (
      await banco().query('SELECT estado_civil FROM nucleo.pessoa WHERE cpf_hash = $1', [
        amb.protetor.hashCpf(pacote.pessoa[0].cpf),
      ])
    ).rows[0];
    expect(estado.estado_civil).toBeNull();
    const desfeitaPrimeira = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${primeira.cargaId}/desfazer`,
      sessao: sessao(),
    });
    expect(desfeitaPrimeira.status, desfeitaPrimeira.corpo).toBe(200);
    expect(
      (
        await banco().query('SELECT count(*)::int AS total FROM nucleo.pessoa WHERE cpf_hash = $1', [
          amb.protetor.hashCpf(pacote.pessoa[0].cpf),
        ])
      ).rows[0].total,
    ).toBe(0);
    const lista = await requisitar({ metodo: 'GET', rota: 'admin/cargas?limite=5', sessao: sessao() });
    expect(lista.status).toBe(200);
    const situacoes = (JSON.parse(lista.corpo) as { itens: { id: string; situacao: string }[] }).itens;
    expect(situacoes.find((c) => c.id === primeira.cargaId)?.situacao).toBe('desfeita');
  });

  it('modo completa marca registros ausentes para conferência sem apagar nada', async () => {
    const antes = await contar('pessoa');
    const pacote = gerarPacoteSintetico({ pessoas: 1, inicio: 700, historicosPorVinculo: 0 });
    const relatorio = await gravar(zipDoPacote(pacote, ['pessoa']), { completa: true });
    const removidas = relatorio.ocorrencias.filter((o) => o.tipo === 'removida');
    expect(removidas.length + relatorio.ocorrenciasOmitidas).toBeGreaterThanOrEqual(antes);
    expect(await contar('pessoa')).toBe(antes + 1);
  });

  it('recusa matrícula que já pertence a outra pessoa como divergência', async () => {
    const primeira = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 800,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    await gravar(zipDoPacote(primeira));
    const outraPessoa = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 801,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    outraPessoa.matricula[0] = { ...outraPessoa.matricula[0], matricula: primeira.matricula[0].matricula };
    const resposta = await enviar(zipDoPacote(outraPessoa, ['pessoa', 'matricula']));
    expect(resposta.relatorio?.ocorrencias.some((o) => o.tipo === 'divergente' && o.tabela === 'matricula')).toBe(true);
  });
});
