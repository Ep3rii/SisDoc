// Fatia 10 (T151), segunda parte: gravação única sem sobrescrita silenciosa, escopo, validações e as rotas antigas
// (contracts/rascunho-dof-gravacao.md §2 e §3). A primeira parte está em tests/gravacao-dof.test.ts.
import { randomUUID } from 'node:crypto';
import { dadosFontePreviaDofSchema, preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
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

  it('nunca sobrescreve em silêncio: revisão divergente e documento encaminhado recebem 409', async () => {
    const rascunho = await criar('Pessoa Revisão Divergente Fictícia', 'analista', { processo: '1234/5678' });
    const primeira = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Primeira aba',
      processo: '4321/8765',
    });
    expect(primeira.status, primeira.corpo).toBe(200);
    // A segunda aba ainda tem a revisão antiga.
    const segunda = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Segunda aba',
      processo: '1111/2222',
    });
    expect(segunda.status, segunda.corpo).toBe(409);
    expect(JSON.parse(segunda.corpo).detail).toBe(
      'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
    );
    expect((await ler(rascunho.id)).processo).toBe('4321/8765');
    const encaminhado = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao + 1, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
    const bloqueado = await salvar(rascunho.id, { revisao, motivo: 'Depois de encaminhar', processo: '3333/4444' });
    expect(bloqueado.status, bloqueado.corpo).toBe(409);
    expect(JSON.parse(bloqueado.corpo).detail).toBe('Recolha o encaminhamento antes de editar o rascunho.');
    expect(await revisaoNoBanco(rascunho.id)).toBe(revisao);
  });

  it('fora do escopo → 404; admin → 403; o rascunho compartilhado é salvo por outro analista', async () => {
    const naoExiste = await salvar(randomUUID(), { revisao: 1, motivo: 'Inexistente', processo: '1234/5678' });
    expect(naoExiste.status, naoExiste.corpo).toBe(404);
    expect(JSON.parse(naoExiste.corpo).detail).toBe('Rascunho não encontrado.');
    // DOF conferida não é mais rascunho: fora do escopo da edição.
    const conferida = await criar('Pessoa Conferida Fictícia', 'analista', { processo: '1234/5678' });
    const previa = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${conferida.id}/dados-previa`,
      sessao: sessao('analista'),
    });
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${conferida.id}/preconferencia`,
      sessao: sessao('analista'),
      provaFonte: fonte.provaFonte,
    });
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    const conferir = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${conferida.id}/conferir`,
      sessao: sessao('analista'),
      corpo: {
        revisao: conferida.revisao,
        provaFonte: fonte.provaFonte,
        provaRelatorio: pre.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferir.status, conferir.corpo).toBe(201);
    const depois = await salvar(conferida.id, {
      revisao: conferida.revisao + 1,
      motivo: 'Conferida',
      processo: '4321/8765',
    });
    expect(depois.status, depois.corpo).toBe(404);

    const rascunho = await criar('Pessoa Escopo Gravação Fictícia', 'analista', { processo: '1234/5678' });
    const admin = await salvar(
      rascunho.id,
      { revisao: rascunho.revisao, motivo: 'Admin', processo: '4321/8765' },
      'admin',
    );
    expect(admin.status, admin.corpo).toBe(403);
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao);
    const compartilhado = await salvar(
      rascunho.id,
      { revisao: rascunho.revisao, motivo: 'Outro analista', processo: '4321/8765' },
      'analista2',
    );
    expect(compartilhado.status, compartilhado.corpo).toBe(200);
    expect((await ajustes(rascunho.id)).at(-1)).toEqual({
      campo: 'processo',
      usuarioId: idUsuario('analista2'),
      motivo: 'Outro analista',
    });
  });

  it('400 sem motivo, sem seção, com cálculo sem admissão e com remoção do processo sem confirmação', async () => {
    const rascunho = await criar('Pessoa Validação Gravação Fictícia', 'analista', { processo: '1234/5678' });
    for (const [corpo, mensagem] of [
      [{ revisao: rascunho.revisao, processo: '4321/8765' }, 'Informe o motivo dos lançamentos.'],
      [{ revisao: rascunho.revisao, motivo: 'Sem seção' }, 'Informe ao menos uma seção para salvar.'],
      [
        { revisao: rascunho.revisao, motivo: 'Sem admissão', calculo: calculoAlterado(rascunho) },
        'O cálculo e a admissão esperada vão juntos.',
      ],
      [
        { revisao: rascunho.revisao, motivo: 'Remoção', processo: null },
        'A remoção do processo exige confirmação explícita.',
      ],
    ] as const) {
      const resposta = await salvar(rascunho.id, corpo);
      expect(resposta.status, resposta.corpo).toBe(400);
      expect(JSON.parse(resposta.corpo).detail).toBe(mensagem);
    }
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao);
    const remocao = await salvar(rascunho.id, {
      revisao: rascunho.revisao,
      motivo: 'Processo removido',
      processo: null,
      confirmarRemocaoProcesso: true,
    });
    expect(remocao.status, remocao.corpo).toBe(200);
    expect((await ler(rascunho.id)).processo).toBeNull();
  });

  it('as rotas antigas continuam gravando (R13)', async () => {
    const rascunho = await criar('Pessoa Rotas Antigas Fictícia', 'analista');
    const bloco = { id: randomUUID(), codigo: 'complementares', ativo: true, texto: 'Bloco pela rota antiga' };
    const blocos = await api().requisitar({
      metodo: 'PATCH',
      rota: `documentos/${rascunho.id}/blocos`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, motivo: 'Rota antiga', blocos: [bloco] },
    });
    expect(blocos.status, blocos.corpo).toBe(200);
    const processo = await api().requisitar({
      metodo: 'PATCH',
      rota: `documentos/${rascunho.id}/processo`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao + 1, motivo: 'Rota antiga', processo: '1234/5678' },
    });
    expect(processo.status, processo.corpo).toBe(200);
    const calculoAntigo = await api().requisitar({
      metodo: 'PATCH',
      rota: `documentos/${rascunho.id}`,
      sessao: sessao('analista'),
      corpo: {
        revisao: rascunho.revisao + 2,
        motivo: 'Rota antiga',
        calculo: calculoAlterado(rascunho),
        admissaoEsperada: '1980-01-01',
      },
    });
    expect(calculoAntigo.status, calculoAntigo.corpo).toBe(200);
    expect(await revisaoNoBanco(rascunho.id)).toBe(rascunho.revisao + 3);
    expect(await auditoria(rascunho.id, 'rascunho_blocos_editados')).toHaveLength(1);
    expect(await auditoria(rascunho.id, 'rascunho_processo_editado')).toHaveLength(1);
    expect(await auditoria(rascunho.id, 'rascunho_editado')).toHaveLength(1);
  });
});
