// DTCs: criação e validação sem emissão. O primeiro teste confere que nenhuma DTC foi criada, por isso roda primeiro
// num banco novo, sem aprovações de modelo.
import { documentoDtcSchema, notificacoesDeclaracoesSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { CARGOS_MAXIMOS, conteudoEditavelDtc, corpoDtc, INSS_FICTICIO, periodo } from './apoio/corpo-dtc';
import { usarSuiteDtc } from './apoio/suite-dtc';

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const { api, banco, requisitar, sessao, idUsuario, criarFonte, criarDtc, previa, conferir } = usarSuiteDtc({
    aprovacoes: false,
  });

  it('valida limites e regras por tipo e restringe a criação a analista e coordenador', async () => {
    const fonte = await criarFonte('Pessoa Validação Fictícia');
    const cincoPeriodos = corpoDtc('DTC_IPAM', fonte);
    cincoPeriodos.periodos.push(periodo('2004-01-01', '2006-12-31', 'DTC_IPAM', 4));
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: cincoPeriodos })).status,
    ).toBe(400);
    const quatroCargos = corpoDtc('DTC_COMISSIONADO', fonte);
    quatroCargos.cargos = [...CARGOS_MAXIMOS, CARGOS_MAXIMOS[0]];
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: quatroCargos })).status,
    ).toBe(400);
    const semCargo = { ...corpoDtc('DTC_COMISSIONADO', fonte), cargos: [] };
    const respostaSemCargo = await requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao('analista'),
      corpo: semCargo,
    });
    expect(respostaSemCargo.status).toBe(400);
    expect(JSON.parse(respostaSemCargo.corpo).detail).toContain('cargo em comissão');
    const inssSemCategoria = corpoDtc('DTC_INSS', fonte);
    inssSemCategoria.periodos[0] = { ...inssSemCategoria.periodos[0], categoria: null };
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: inssSemCategoria })).status,
    ).toBe(400);
    const ipamComInss = { ...corpoDtc('DTC_IPAM', fonte), inss: INSS_FICTICIO };
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: ipamComInss })).status,
    ).toBe(400);
    const sobrepostos = corpoDtc('DTC_IPAM', fonte, 2);
    sobrepostos.periodos[1] = periodo('1984-01-01', '1990-12-31', 'DTC_IPAM', 1);
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: sobrepostos })).status,
    ).toBe(400);
    const processoInvalido = { ...corpoDtc('DTC_IPAM', fonte), processo: '12/34' };
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: processoInvalido })).status,
    ).toBe(400);
    for (const quem of ['admin']) {
      expect(
        (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao(quem), corpo: corpoDtc('DTC_IPAM', fonte) }))
          .status,
      ).toBe(403);
    }
    expect((await requisitar({ metodo: 'POST', rota: 'dtc', corpo: corpoDtc('DTC_IPAM', fonte) })).status).toBe(401);
    const total = await banco().query(
      "SELECT count(*)::int AS total FROM documentos.documento WHERE tipo LIKE 'DTC_%'",
    );
    expect(total.rows[0].total).toBe(0);
  });
  it('cria a DTC sem motivo com o texto fixo, exige motivo na alteração e zera as filas do admin', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa DTC Motivo Fixo Fictícia', 1, 'analista');
    const ajustes = await banco().query<{ id: string; motivo_cifrado: Buffer; usuario_id: string; em: Date }>(
      'SELECT id, motivo_cifrado, usuario_id, em FROM documentos.ajuste_campo WHERE documento_id = $1',
      [criado.id],
    );
    expect(ajustes.rows.length).toBeGreaterThan(0);
    for (const ajuste of ajustes.rows) {
      expect(
        JSON.parse(
          api()
            .protetor.decifrar(ajuste.motivo_cifrado, {
              schema: 'documentos',
              tabela: 'ajuste_campo',
              registroId: ajuste.id,
              campo: 'motivo_cifrado',
            })
            .toString('utf8'),
        ),
      ).toBe('Criação do rascunho de DTC.');
      expect(ajuste.usuario_id).toBe(idUsuario('analista'));
      expect(ajuste.em).toBeInstanceOf(Date);
    }
    const conteudo = conteudoEditavelDtc(
      'DTC_IPAM',
      {
        pessoaId: criado.pessoaId,
        vinculoId: criado.vinculoId,
      },
      1,
    );
    const semMotivo = await requisitar({
      metodo: 'PATCH',
      rota: `dtc/${criado.id}`,
      sessao: sessao('analista'),
      corpo: { ...conteudo, processo: '4321/8765', revisao: 1 },
    });
    expect(semMotivo.status, semMotivo.corpo).toBe(400);
    // Uma devolução deixa retorno para o autor; o admin não tem filas (contracts/pendencias.md §4).
    const conferido = await conferir(criado.id, 'analista');
    const devolvido = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conferido.revisao, motivo: 'Devolução fictícia para contagem' },
    });
    expect(devolvido.status, devolvido.corpo).toBe(200);
    const doAutor = notificacoesDeclaracoesSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'notificacoes/declaracoes',
            sessao: sessao('analista'),
          })
        ).corpo,
      ),
    );
    expect(doAutor.retornos).toBeGreaterThan(0);
    const doAdmin = await requisitar({ metodo: 'GET', rota: 'notificacoes/declaracoes', sessao: sessao('admin') });
    expect(doAdmin.status, doAdmin.corpo).toBe(200);
    expect(notificacoesDeclaracoesSchema.parse(JSON.parse(doAdmin.corpo))).toEqual({ encaminhados: 0, retornos: 0 });
  });
  it('mantém ajustes exclusivos, prévia, conferência e retorno DTC coerentes', async () => {
    const fonte = await criarFonte('Pessoa do ajuste sintético');
    const pedido = {
      ...corpoDtc('DTC_IPAM', fonte, 1),
      ajustesCadastro: {
        nome: 'Nome ajustado somente na declaração',
        cargo: 'Cargo ajustado fictício',
        admissao: '1980-02-01',
      },
      confirmarInicioAjustado: true,
    };
    const resposta = await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: pedido });
    expect(resposta.status, resposta.corpo).toBe(201);
    const criado = documentoDtcSchema.parse(JSON.parse(resposta.corpo));
    expect(criado.nome).toBe(pedido.ajustesCadastro.nome);
    expect(criado.resultado.admissaoConsiderada).toBe('1980-02-01');
    const dados = await previa(criado.id);
    expect(dados.fonte).toMatchObject({
      nome: pedido.ajustesCadastro.nome,
      cargo: pedido.ajustesCadastro.cargo,
      admissao: '1980-02-01',
    });
    const cadastro = await requisitar({
      metodo: 'GET',
      rota: `servidores/${fonte.pessoaId}/referencias?vinculoId=${fonte.vinculoId}`,
      sessao: sessao('analista'),
    });
    expect(JSON.parse(cadastro.corpo).cadastro.nome).toBe('Pessoa do ajuste sintético');
    const conferido = await conferir(criado.id, 'analista');
    const devolvido = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conferido.revisao, motivo: 'Revisão fictícia para retorno ao autor' },
    });
    expect(devolvido.status, devolvido.corpo).toBe(200);
    const contagem = await requisitar({ metodo: 'GET', rota: 'notificacoes/declaracoes', sessao: sessao('analista') });
    expect(contagem.status, contagem.corpo).toBe(200);
    expect(notificacoesDeclaracoesSchema.parse(JSON.parse(contagem.corpo)).retornos).toBeGreaterThan(0);
    const retornos = await requisitar({ metodo: 'GET', rota: 'notificacoes/retornos', sessao: sessao('analista') });
    expect(JSON.parse(retornos.corpo).itens.some((item: { id: string }) => item.id === criado.id)).toBe(true);
    const atual = await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao('analista') });
    const reaberto = documentoDtcSchema.parse(JSON.parse(atual.corpo));
    const removido = await requisitar({
      metodo: 'PATCH',
      rota: `dtc/${criado.id}`,
      sessao: sessao('analista'),
      corpo: {
        ...reaberto.conteudo,
        ajustesCadastro: {},
        revisao: reaberto.revisao,
        motivo: 'Remoção fictícia dos ajustes locais',
      },
    });
    expect(removido.status, removido.corpo).toBe(200);
    expect(documentoDtcSchema.parse(JSON.parse(removido.corpo)).nome).toBe('Pessoa do ajuste sintético');
    const depois = await requisitar({ metodo: 'GET', rota: 'notificacoes/retornos', sessao: sessao('analista') });
    expect(JSON.parse(depois.corpo).itens.some((item: { id: string }) => item.id === criado.id)).toBe(false);
  });
});
