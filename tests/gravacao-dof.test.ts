// Fatia 10 (T151): gravação única do rascunho de DOF, `PATCH /documentos/:id/completo`
// (contracts/rascunho-dof-gravacao.md §2; research.md R13). Uma transação, um `revisao + 1`, um motivo para todas as
// seções alteradas, só as seções que mudaram e nenhuma sobrescrita silenciosa. As rotas antigas continuam (§3).
import { randomUUID } from 'node:crypto';
import { rascunhoDofSchema, resultadoSalvarRascunhoDofSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { fabricaRascunhosDof, gravacaoRascunhoDof, usarServicoDescartavel } from './apoio/rascunho-dof-descartavel';

const USUARIOS = [
  ['analista', 'analista'],
  ['analista2', 'analista'],
  ['coordenador', 'coordenador'],
  ['admin', 'admin'],
] as const;

describe('gravação única do rascunho de DOF (fatia 10)', () => {
  const contexto = usarServicoDescartavel('gravdof', USUARIOS);
  const { api, sessao, idUsuario } = contexto;
  const { criar } = fabricaRascunhosDof(contexto, { baseCpf: 940000000, prefixoMatricula: 'GRV' });
  const { salvar, ler, revisaoNoBanco, ajustes, auditoria, calculoAlterado } = gravacaoRascunhoDof(
    contexto,
    'analista',
  );

  it('grava cálculo, blocos e processo numa revisão, com um motivo por campo e só as seções alteradas', async () => {
    const rascunho = await criar('Pessoa Gravação Única Fictícia', 'analista');
    const criacao = (await ajustes(rascunho.id)).length;
    const bloco = {
      id: randomUUID(),
      codigo: 'complementares',
      ativo: true,
      texto: 'Bloco fictício da gravação única',
    };
    const motivo = 'Motivo único da gravação fictícia';
    const resposta = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo,
      calculo: calculoAlterado(rascunho),
      admissaoEsperada: '1980-01-01',
      blocos: [bloco],
      processo: '1234/5678',
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    const resultado = resultadoSalvarRascunhoDofSchema.parse(JSON.parse(resposta.corpo));
    expect(resultado).toMatchObject({ documentoId: rascunho.id, revisao: rascunho.revisao + 1 });
    expect([...resultado.secoesAlteradas].sort()).toEqual(['blocos', 'calculo', 'processo']);
    expect(Number.isNaN(Date.parse(resultado.salvoEm))).toBe(false);
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao + 1);
    const novos = (await ajustes(rascunho.id)).slice(criacao);
    // Um registro por campo alterado (o ano 2000, o bloco novo e o processo), todos com o mesmo motivo e autor.
    expect(novos.map((registro) => registro.campo).sort()).toEqual(
      ['anos.2000', `blocos.${bloco.id}`, 'processo'].sort(),
    );
    for (const registro of novos)
      expect(registro).toEqual({ campo: registro.campo, usuarioId: idUsuario('analista'), motivo });
    const salvo = await ler(rascunho.id);
    expect(salvo).toMatchObject({ revisao: rascunho.revisao + 1, processo: '1234/5678', blocos: [bloco] });
    expect(salvo.entrada.anos.find((ano) => ano.ano === 2000)?.faltas).toBe(3);
    const eventos = await auditoria(rascunho.id, 'rascunho_salvo');
    expect(eventos).toHaveLength(1);
    expect((eventos[0].detalhes.secoes as string[]).sort()).toEqual(['blocos', 'calculo', 'processo']);
    // Nenhum evento das rotas antigas: foi uma gravação só.
    for (const acao of ['rascunho_editado', 'rascunho_blocos_editados', 'rascunho_processo_editado']) {
      expect(await auditoria(rascunho.id, acao)).toHaveLength(0);
    }
  });

  it('pula as seções sem alteração e recusa com 409 quando nada mudou', async () => {
    const bloco = { id: randomUUID(), codigo: 'contratacao', ativo: true, texto: 'Texto fictício inicial' };
    const rascunho = await criar('Pessoa Seções Puladas Fictícia', 'analista', {
      blocos: [bloco],
      processo: '1234/5678',
    });
    const criacao = (await ajustes(rascunho.id)).length;
    const semMudanca = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Motivo sem mudança',
      calculo: rascunho.entrada,
      admissaoEsperada: '1980-01-01',
      blocos: rascunho.blocos,
      processo: '1234/5678',
    });
    expect(semMudanca.status, semMudanca.corpo).toBe(409);
    expect(JSON.parse(semMudanca.corpo).detail).toBe('Nenhuma alteração foi identificada no rascunho.');
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao);
    expect(await ajustes(rascunho.id)).toHaveLength(criacao);
    // Só o texto do bloco mudou: cálculo e processo iguais são pulados.
    const alterado = { ...bloco, texto: 'Texto fictício revisado' };
    const resposta = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Revisão do texto',
      calculo: rascunho.entrada,
      admissaoEsperada: '1980-01-01',
      blocos: [alterado],
      processo: '1234/5678',
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(resultadoSalvarRascunhoDofSchema.parse(JSON.parse(resposta.corpo)).secoesAlteradas).toEqual(['blocos']);
    const novos = (await ajustes(rascunho.id)).slice(criacao);
    expect(novos).toEqual([
      { campo: `blocos.${bloco.id}`, usuarioId: idUsuario('analista'), motivo: 'Revisão do texto' },
    ]);
    expect((await auditoria(rascunho.id, 'rascunho_salvo'))[0].detalhes).toEqual({ secoes: ['blocos'] });
  });

  it('a confirmação do início continua quando só o texto muda e é zerada quando o cálculo muda', async () => {
    const rascunho = await criar('Pessoa Início Ajustado Fictícia', 'analista', {}, '1979-06-01');
    const confirmacao = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/confirmar-inicio`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, confirmar: true },
    });
    expect(confirmacao.status, confirmacao.corpo).toBe(201);
    const confirmado = rascunhoDofSchema.parse(JSON.parse(confirmacao.corpo));
    expect(confirmado.inicioAjustadoConfirmado).toBe(true);
    const bloco = { id: randomUUID(), codigo: 'progressao', ativo: true, texto: 'Bloco fictício' };
    const soTexto = await salvar(confirmado.id, { revisao: confirmado.revisao, motivo: 'Texto novo', blocos: [bloco] });
    expect(soTexto.status, soTexto.corpo).toBe(200);
    expect((await ler(confirmado.id)).inicioAjustadoConfirmado).toBe(true);
    const comCalculo = await salvar(confirmado.id, {
      revisao: confirmado.revisao + 1,
      motivo: 'Faltas corrigidas',
      calculo: calculoAlterado(confirmado),
      admissaoEsperada: '1980-01-01',
    });
    expect(comCalculo.status, comCalculo.corpo).toBe(200);
    expect((await ler(confirmado.id)).inicioAjustadoConfirmado).toBe(false);
  });

  it('uma transação: uma seção inválida desfaz tudo; anos removidos exigem confirmação', async () => {
    const rascunho = await criar('Pessoa Transação Única Fictícia', 'analista');
    const criacao = (await ajustes(rascunho.id)).length;
    const invalido = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Gravação inválida',
      calculo: calculoAlterado(rascunho),
      admissaoEsperada: '1980-01-01',
      blocos: [{ id: randomUUID(), codigo: 'complementares', ativo: true, texto: 'Bloco que não pode ficar' }],
      processo: 'ABC-FORA-DA-MASCARA',
    });
    expect(invalido.status, invalido.corpo).toBe(400);
    expect(JSON.parse(invalido.corpo).detail).toBe('O número do processo não corresponde às máscaras configuradas.');
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao);
    expect(await ajustes(rascunho.id)).toHaveLength(criacao);
    const intacto = await ler(rascunho.id);
    expect(intacto.blocos).toEqual([]);
    expect(intacto.entrada).toEqual(rascunho.entrada);
    // Anos removidos sem confirmação: 400 e nada gravado.
    const semAno = {
      ...rascunho.entrada,
      fim: '2023-12-31',
      anos: rascunho.entrada.anos.filter((ano) => ano.ano !== 2024),
    };
    const semConfirmar = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Período menor',
      calculo: semAno,
      admissaoEsperada: '1980-01-01',
    });
    expect(semConfirmar.status, semConfirmar.corpo).toBe(400);
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao);
    const confirmado = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Período menor',
      calculo: semAno,
      admissaoEsperada: '1980-01-01',
      anosRemovidosConfirmados: [2024],
    });
    expect(confirmado.status, confirmado.corpo).toBe(200);
  });
});
