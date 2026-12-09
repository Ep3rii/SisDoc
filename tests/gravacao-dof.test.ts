// Fatia 10 (T151): gravação única do rascunho de DOF, `PATCH /documentos/:id/completo`
// (contracts/rascunho-dof-gravacao.md §2; research.md R13). Uma transação, um `revisao + 1`, um motivo para todas as
// seções alteradas, só as seções que mudaram e nenhuma sobrescrita silenciosa. As rotas antigas continuam (§3).
import { randomUUID } from 'node:crypto';
import {
  dadosFontePreviaDofSchema,
  preconferenciaDofSchema,
  rascunhoDofSchema,
  resultadoSalvarRascunhoDofSchema,
  type RascunhoDof,
} from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './apoio/servico-descartavel';

describe('gravação única do rascunho de DOF (fatia 10)', () => {
  let servico: ServicoDescartavel | undefined;
  const usuarios = new Map<string, { id: string; sessao: SessaoTeste }>();
  let contador = 0;

  const api = () => {
    if (!servico) throw new Error('Serviço descartável indisponível.');
    return servico;
  };
  const sessao = (chave: string) => {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  };
  const idUsuario = (chave: string) => {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.id;
  };

  /** Cálculo de 45 anos, com o início antes da admissão quando pedido (início ajustado). */
  async function calculo(nome: string, inicio = '1980-01-01') {
    contador += 1;
    const { pessoaId, vinculoId } = await inserirFonteSintetica(api().banco, api().protetor, {
      nome,
      cpf: cpfSintetico(940000000 + contador),
      matricula: `GRV${contador}`,
    });
    return {
      pessoaId,
      vinculoId,
      inicio,
      fim: '2024-12-31',
      confirmacaoDados: true,
      anos: Array.from({ length: 45 }, (_, indice) => ({
        ano: 1980 + indice,
        abrangencia: 'intervalo_declarado',
        faltas: 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      })),
    };
  }

  async function criar(nome: string, autor = 'analista', extras: Record<string, unknown> = {}, inicio?: string) {
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: 'documentos',
      sessao: sessao(autor),
      corpo: { calculo: await calculo(nome, inicio), admissaoEsperada: '1980-01-01', ...extras },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  }

  const salvar = (id: string, corpo: unknown, quem = 'analista') =>
    api().requisitar({ metodo: 'PATCH', rota: `documentos/${id}/completo`, sessao: sessao(quem), corpo });

  async function ler(id: string, quem = 'analista') {
    const resposta = await api().requisitar({ metodo: 'GET', rota: `documentos/${id}`, sessao: sessao(quem) });
    expect(resposta.status, resposta.corpo).toBe(200);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  }

  async function revisaoNoBanco(id: string) {
    return (
      await api().banco.query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [id])
    ).rows[0].revisao;
  }

  async function ajustes(id: string) {
    const linhas = await api().banco.query<{ id: string; campo: string; motivo_cifrado: Buffer; usuario_id: string }>(
      'SELECT id, campo, motivo_cifrado, usuario_id FROM documentos.ajuste_campo WHERE documento_id = $1 ORDER BY em, campo',
      [id],
    );
    return linhas.rows.map((linha) => ({
      campo: linha.campo,
      usuarioId: linha.usuario_id,
      motivo: JSON.parse(
        api()
          .protetor.decifrar(linha.motivo_cifrado, {
            schema: 'documentos',
            tabela: 'ajuste_campo',
            registroId: linha.id,
            campo: 'motivo_cifrado',
          })
          .toString('utf8'),
      ) as string,
    }));
  }

  async function auditoria(id: string, acao: string) {
    return (
      await api().banco.query<{ detalhes: Record<string, unknown> }>(
        'SELECT detalhes FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2 ORDER BY id',
        [acao, id],
      )
    ).rows;
  }

  /** Corpo do cálculo para a gravação: o mesmo pedido do rascunho com um ano alterado. */
  function calculoAlterado(rascunho: RascunhoDof, faltas = 3) {
    return {
      ...rascunho.entrada,
      anos: rascunho.entrada.anos.map((ano) => (ano.ano === 2000 ? { ...ano, faltas } : ano)),
    };
  }

  beforeAll(async () => {
    servico = await iniciarServicoDescartavel('gravdof');
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['analista2', 'analista'],
      ['coordenador', 'coordenador'],
      ['admin', 'admin'],
    ] as const) {
      usuarios.set(chave, await servico.criarUsuario(chave, papel));
    }
  }, 300000);

  afterAll(async () => {
    if (servico) await servico.encerrar();
  });

  it('grava cálculo, blocos e processo numa revisão, com um motivo por campo e só as seções alteradas', async () => {
    const rascunho = await criar('Pessoa Gravação Única Fictícia');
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
    const rascunho = await criar('Pessoa Transação Única Fictícia');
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
    const rascunho = await criar('Pessoa Rotas Antigas Fictícia');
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
