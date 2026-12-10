// Asserções da cadeia de emissão das DTCs (tests/dtc-emissao.test.ts), chamadas nos mesmos pontos em que ficavam
// no corpo de cada teste: criação nos máximos, edição com motivo, prévia, snapshot, PDFs, histórico e cópia.
import {
  documentoDtcSchema,
  historicoEmissoesSchema,
  OBSERVACAO_PADRAO_INSS,
  snapshotEmissaoDtcSchema,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { CNPJ_SEMAD, TEXTO_SEM_EMENDAS } from '@sisdoc/templates';
import { expect } from 'vitest';
import { CARGOS_MAXIMOS, conteudoEditavelDtc, INSS_FICTICIO, PERIODOS_MAXIMOS } from './corpo-dtc';
import { conferirSemCorte, contem, lerPaginas } from './leitura-pdf';
import type { SuiteDtc } from './suite-dtc';

type DtcCriada = Awaited<ReturnType<SuiteDtc['criarDtc']>>;
type PreviaDtc = Awaited<ReturnType<SuiteDtc['previa']>>;

/** DTC criada nos máximos: quatro períodos, linhas de totais, avisos e filhos gravados, com auditoria. */
export async function conferirDtcCriadaNosMaximos(suite: SuiteDtc, criado: DtcCriada, tipo: TipoDtc) {
  const { banco, auditorias } = suite;
  expect(criado).toMatchObject({ tipo, status: 'rascunho', revisao: 1, pendencias: [] });
  expect(criado.conteudo.periodos).toHaveLength(4);
  expect(criado.resultado.periodos).toHaveLength(4);
  expect(criado.resultado.linhasTotais.map((linha) => linha.codigo)).toEqual([
    'total_contribuicao',
    'efetivo_exercicio',
    'incorporacao_pb',
    'incorporacao_pv',
    'incorporacao_pb_pv',
    'licenca_premio',
  ]);
  expect(criado.resultado.linhasTotais[0].dias).toBe(criado.resultado.totais.totalContribuicao);
  expect(criado.resultado.totais).toMatchObject({ pb: 8, pv: 12, licencaPremio: 16 });
  expect(criado.resultado.totais.totalContribuicao).toBe(criado.resultado.totais.contribuicaoMunicipio + 36);
  expect(criado.resultado.avisos.some((aviso) => aviso.codigo === 'incorporacao_dtc_provisoria')).toBe(true);
  expect(criado.conteudo.cargos).toHaveLength(tipo === 'DTC_COMISSIONADO' ? 3 : 0);
  if (tipo !== 'DTC_IPAM') {
    expect(criado.resultado.avisos.some((aviso) => aviso.codigo === 'perfil_inferido')).toBe(true);
    expect(criado.resultado.linhasTotais.every((linha) => linha.provisoria)).toBe(true);
  }
  const filhos = await banco().query<{ periodos: number; cargos: number; categorias: number }>(
    `
        SELECT (SELECT count(*)::int FROM documentos.documento_periodo WHERE documento_id = $1) AS periodos,
          (SELECT count(*)::int FROM documentos.documento_cargo_comissionado WHERE documento_id = $1) AS cargos,
          (SELECT count(*)::int FROM documentos.documento_periodo WHERE documento_id = $1 AND categoria IS NOT NULL) AS categorias
      `,
    [criado.id],
  );
  expect(filhos.rows[0]).toEqual({
    periodos: 4,
    cargos: tipo === 'DTC_COMISSIONADO' ? 3 : 0,
    categorias: tipo === 'DTC_INSS' ? 4 : 0,
  });
  expect(await auditorias('dtc_criada', criado.id)).toBe(1);
}

/** Qualquer perfil com edição altera o rascunho; a edição exige motivo, registra o ajuste e recusa revisão antiga. */
export async function conferirEdicaoComMotivo(suite: SuiteDtc, criado: DtcCriada, tipo: TipoDtc) {
  const { requisitar, sessao } = suite;
  // Qualquer perfil com edição pode alterar o rascunho; a edição exige motivo e registra o ajuste.
  const conteudo = conteudoEditavelDtc(tipo, {
    pessoaId: criado.pessoaId,
    vinculoId: criado.vinculoId,
  });
  const editado = { ...conteudo, processo: '4321/8765' };
  expect(
    (
      await requisitar({
        metodo: 'PATCH',
        rota: `dtc/${criado.id}`,
        sessao: sessao('analista2'),
        corpo: { ...editado, revisao: 1, motivo: '' },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await requisitar({
        metodo: 'PATCH',
        rota: `dtc/${criado.id}`,
        sessao: sessao('analista'),
        corpo: { ...editado, revisao: 1 },
      })
    ).status,
  ).toBe(400);
  const atualizado = await requisitar({
    metodo: 'PATCH',
    rota: `dtc/${criado.id}`,
    sessao: sessao('analista2'),
    corpo: { ...editado, revisao: 1, motivo: 'Correção do processo fictício' },
  });
  expect(atualizado.status, atualizado.corpo).toBe(200);
  expect(documentoDtcSchema.parse(JSON.parse(atualizado.corpo))).toMatchObject({
    revisao: 2,
    conteudo: { processo: '4321/8765' },
  });
  expect(
    (
      await requisitar({
        metodo: 'PATCH',
        rota: `dtc/${criado.id}`,
        sessao: sessao('analista'),
        corpo: { ...editado, revisao: 1, motivo: 'Revisão antiga' },
      })
    ).status,
  ).toBe(409);
}

/** Prévia com fonte; somente quem vê o documento a abre, e a conferência exige confirmação. */
export async function conferirPreviaDtc(suite: SuiteDtc, criado: DtcCriada, nome: string) {
  const { requisitar, sessao, previa } = suite;
  // Prévia com fonte; somente quem vê o documento a abre.
  const dados = await previa(criado.id, 'analista');
  expect(dados.fonte).toMatchObject({
    nome,
    nomePai: 'Filiação paterna fictícia',
    admissao: '1980-01-01',
  });
  expect(
    (await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}/previa`, sessao: sessao('analista2') })).status,
  ).toBe(200);
  expect(
    (
      await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/conferir`,
        sessao: sessao('coordenador'),
        corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte },
      })
    ).status,
  ).toBe(400);
}

/** O snapshot cifrado da emissão guarda o conteúdo e o resultado da prévia. */
export async function conferirSnapshotDtc(suite: SuiteDtc, emitida: SituacaoEmissao, dados: PreviaDtc) {
  const { api, banco } = suite;
  const gravado = await banco().query<{ snapshot_cifrado: Buffer }>(
    'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
    [emitida.emissaoId],
  );
  const snapshot = snapshotEmissaoDtcSchema.parse(
    JSON.parse(
      api()
        .protetor.decifrar(gravado.rows[0].snapshot_cifrado, {
          schema: 'documentos',
          tabela: 'emissao',
          registroId: emitida.emissaoId,
          campo: 'snapshot_cifrado',
        })
        .toString('utf8'),
    ),
  );
  expect(snapshot.conteudo).toEqual(dados.documento.conteudo);
  expect(snapshot.resultado).toEqual(dados.documento.resultado);
  expect(snapshot.resultado.totais).toMatchObject({ pb: 8, pv: 12, licencaPremio: 16 });
}

/** PDFs nos máximos (DOF e três DTCs): sem corte, com todos os anos, períodos, cargos e textos de cada modelo. */
export async function conferirPdfsNosMaximos(suite: SuiteDtc, emitidas: Map<TipoDtc | 'DOF', SituacaoEmissao>) {
  const { baixarPdf } = suite;
  const textoDof = conferirSemCorte(await lerPaginas(await baixarPdf(emitidas.get('DOF')?.emissaoId ?? '')));
  for (let ano = 1980; ano <= 2024; ano += 1) contem(textoDof, String(ano));

  const comuns = (texto: string, tipo: TipoDtc) => {
    contem(texto, 'SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO - SEMAD');
    contem(texto, emitidas.get(tipo)?.numero ?? '');
    for (const [indice, [inicio, fim]] of PERIODOS_MAXIMOS.entries()) {
      const formatar = (valor: string) => valor.split('-').reverse().join('/');
      contem(texto, `${indice + 1}º período`);
      contem(texto, formatar(inicio));
      contem(texto, formatar(fim));
      for (let ano = Number(inicio.slice(0, 4)); ano <= Number(fim.slice(0, 4)); ano += 1) contem(texto, String(ano));
    }
    for (const rotulo of [
      'Tempo Total de Contribuição',
      'Tempo de Efetivo Exercício na PMSL',
      'Tempo de Incorporação de PB',
      'Tempo de Incorporação de PV',
      'Tempo de Incorporação de PB/PV',
      'Tempo de Incorporação de Licença-prêmio',
    ])
      contem(texto, rotulo);
  };

  const textoIpam = conferirSemCorte(await lerPaginas(await baixarPdf(emitidas.get('DTC_IPAM')?.emissaoId ?? '')));
  comuns(textoIpam, 'DTC_IPAM');
  contem(textoIpam, TEXTO_SEM_EMENDAS);
  contem(textoIpam, 'Pessoa Ipam Fictícia');
  expect(textoIpam).not.toContain('PRÉVIA'.replace(/\s+/g, ''));

  const textoComissionado = conferirSemCorte(
    await lerPaginas(await baixarPdf(emitidas.get('DTC_COMISSIONADO')?.emissaoId ?? '')),
  );
  comuns(textoComissionado, 'DTC_COMISSIONADO');
  contem(textoComissionado, CNPJ_SEMAD);
  for (const cargo of CARGOS_MAXIMOS) {
    contem(textoComissionado, 'Cargo em Comissão Exercido');
    contem(textoComissionado, cargo.cargo);
    contem(textoComissionado, cargo.decretoNomeacao);
    if (cargo.decretoExoneracao) contem(textoComissionado, cargo.decretoExoneracao);
  }

  const textoInss = conferirSemCorte(await lerPaginas(await baixarPdf(emitidas.get('DTC_INSS')?.emissaoId ?? '')));
  comuns(textoInss, 'DTC_INSS');
  contem(textoInss, 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO AO RGPS');
  expect(textoInss).not.toContain('TEXTOSOFICIAISDOINSSPENDENTESDEAPROVAÇÃO');
  contem(textoInss, OBSERVACAO_PADRAO_INSS);
  contem(textoInss, INSS_FICTICIO.licencas.descricao);
  contem(textoInss, 'Filiação paterna fictícia');
  for (const rotulo of ['Efetivo/Estável', 'Comissionado/Mandato Eletivo', 'Contratado', 'Serviço Prestado'])
    contem(textoInss, rotulo);
  for (let indice = 1; indice <= 4; indice += 1) {
    contem(textoInss, `Cargo fictício de período ${indice} com denominação extensa para quebra de linha`);
  }
}

/** Histórico de DTCs: as cinco próprias, mais recentes primeiro, separado da DOF e geral para o coordenador. */
export async function conferirHistoricoDtc(suite: SuiteDtc) {
  const { requisitar, sessao } = suite;
  const historico = async (quem: string, escopo: string, tipo = 'DTC') =>
    requisitar({
      metodo: 'GET',
      rota: `historico?tipo=${tipo}&escopo=${escopo}`,
      sessao: sessao(quem),
    });
  const proprio = historicoEmissoesSchema.parse(JSON.parse((await historico('analista', 'proprio')).corpo));
  expect(proprio.itens).toHaveLength(5);
  expect(proprio.itens.every((item) => item.tipo.startsWith('DTC_') && item.podeCopiar && !item.podeCancelar)).toBe(
    true,
  );
  const ordenados = [...proprio.itens].sort((a, b) => b.emitidoEm.localeCompare(a.emitidoEm));
  expect(proprio.itens.map((item) => item.emissaoId)).toEqual(ordenados.map((item) => item.emissaoId));
  const dofs = historicoEmissoesSchema.parse(JSON.parse((await historico('analista', 'proprio', 'DOF')).corpo));
  expect(dofs.itens.map((item) => item.tipo)).toEqual(['DOF']);
  expect(historicoEmissoesSchema.parse(JSON.parse((await historico('analista2', 'proprio')).corpo)).itens).toHaveLength(
    0,
  );
  expect((await historico('analista', 'todos')).status).toBe(400);
  expect(
    historicoEmissoesSchema.parse(JSON.parse((await historico('coordenador2', 'todos')).corpo)).itens,
  ).toHaveLength(6);
}

/** A cópia é recusada ao admin (403), a quem não vê (404) e sem confirmação (400). */
export async function conferirRecusasDaCopiaDtc(suite: SuiteDtc, origem: SituacaoEmissao) {
  const { requisitar, sessao } = suite;
  for (const quem of ['admin']) {
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: `dtc/${origem.documentoId}/copia`,
          sessao: sessao(quem),
          corpo: { confirmar: true },
        })
      ).status,
    ).toBe(403);
  }
  expect(
    (
      await requisitar({
        metodo: 'POST',
        rota: `dtc/${origem.documentoId}/copia`,
        sessao: sessao('analista2'),
        corpo: { confirmar: true },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await requisitar({
        metodo: 'POST',
        rota: `dtc/${origem.documentoId}/copia`,
        sessao: sessao('analista'),
        corpo: {},
      })
    ).status,
  ).toBe(400);
}
