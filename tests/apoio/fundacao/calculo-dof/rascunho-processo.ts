import { rascunhoDofSchema, respostaSessaoSchema } from '@sisdoc/contratos';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import { conferirSqlSintetico, rejeitarSql } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import { iniciarServico, portaLivre } from '../processos';
import type { conferirPreviaDoRascunho } from './rascunho-previa';

export async function conferirProcessoDoRascunho(contexto: SaidaDe<typeof conferirPreviaDoRascunho>) {
  const { analista, cliente, config, coordenador, estadoAntes, protetor, rascunhoBlocos, rotaPrevia, senha } = contexto;
  const { portaHttps, temporario } = contexto.ambiente;

  const rotaProcesso = `/api/v1/documentos/${rascunhoBlocos.id}/processo`;
  const pedidoProcesso = { revisao: 5, processo: '1234/5678', motivo: 'Processo fictício informado' };
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaProcesso,
        corpo: pedidoProcesso,
        cookie: analista.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaProcesso,
        corpo: { ...pedidoProcesso, processo: '12345678' },
        ...coordenador,
      })
    ).status,
  ).toBe(400);
  for (const invalido of [
    { ...pedidoProcesso, processo: '12345678' },
    { ...pedidoProcesso, processo: '<script>' },
    { ...pedidoProcesso, motivo: ' ' },
    { ...pedidoProcesso, processo: '1234/5678', status: 'conferido' },
  ]) {
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: rotaProcesso,
          corpo: invalido,
          ...analista,
        })
      ).status,
    ).toBe(400);
  }
  const salvoProcesso = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: rotaProcesso,
    corpo: pedidoProcesso,
    ...coordenador,
  });
  expect(salvoProcesso.status, salvoProcesso.corpo).toBe(200);
  const documentoComProcesso = rascunhoDofSchema.parse(JSON.parse(salvoProcesso.corpo));
  expect(documentoComProcesso).toMatchObject({
    revisao: 6,
    processo: '1234/5678',
    mascarasProcesso: ['####/####'],
  });
  const protegidoProcesso = await cliente.query<{
    processo_cifrado: Buffer;
    processo_numero: string | null;
  }>('SELECT processo_cifrado, processo_numero FROM documentos.documento WHERE id = $1', [rascunhoBlocos.id]);
  expect(protegidoProcesso.rows[0].processo_numero).toBeNull();
  expect(protegidoProcesso.rows[0].processo_cifrado.includes(Buffer.from(pedidoProcesso.processo))).toBe(false);
  expect(
    JSON.parse(
      protetor
        .decifrar(protegidoProcesso.rows[0].processo_cifrado, {
          schema: 'documentos',
          tabela: 'documento',
          registroId: rascunhoBlocos.id,
          campo: 'processo_cifrado',
        })
        .toString('utf8'),
    ),
  ).toBe(pedidoProcesso.processo);
  const ajusteProcesso = await cliente.query<{ id: string; valor_novo_cifrado: Buffer; motivo_cifrado: Buffer }>(
    `
          SELECT id, valor_novo_cifrado, motivo_cifrado FROM documentos.ajuste_campo
          WHERE documento_id = $1 AND campo = 'processo'
        `,
    [rascunhoBlocos.id],
  );
  expect(ajusteProcesso.rows).toHaveLength(1);
  expect(ajusteProcesso.rows[0].valor_novo_cifrado.includes(Buffer.from(pedidoProcesso.processo))).toBe(false);
  expect(ajusteProcesso.rows[0].motivo_cifrado.includes(Buffer.from(pedidoProcesso.motivo))).toBe(false);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaProcesso,
        corpo: pedidoProcesso,
        ...analista,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaProcesso,
        corpo: { ...pedidoProcesso, revisao: 6 },
        ...analista,
      })
    ).status,
  ).toBe(409);
  const previaComProcesso = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaPrevia,
    cookie: analista.cookie,
  });
  expect(previaComProcesso.status, previaComProcesso.corpo).toBe(200);
  expect(previaComProcesso.corpo).toContain(
    `<span class="rotulo">Processo nº</span><span class="valor">${pedidoProcesso.processo}</span>`,
  );
  const alteracoesProcesso = await Promise.all(
    ['1111/1111', '2222/2222'].map((processo) =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaProcesso,
        corpo: { revisao: 6, processo, motivo: pedidoProcesso.motivo },
        ...analista,
      }),
    ),
  );
  expect(alteracoesProcesso.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
  const eventosProcesso = await cliente.query<{ acao: string; detalhes: unknown }>(
    `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1 AND acao = 'rascunho_processo_editado'
        `,
    [rascunhoBlocos.id],
  );
  expect(eventosProcesso.rows).toHaveLength(2);
  expect(JSON.stringify(eventosProcesso.rows)).not.toContain(pedidoProcesso.processo);
  const portaSemMascara = await portaLivre();
  const arquivoSemMascara = path.join(temporario, 'config-sem-mascara-ficticia.json');
  await writeFile(arquivoSemMascara, JSON.stringify({ ...config, porta: portaSemMascara, processos: undefined }));
  const encerrarSemMascara = await iniciarServico(portaSemMascara, caPem, arquivoSemMascara);
  try {
    const loginSemMascara = await requisitarApi(portaSemMascara, caPem, {
      metodo: 'POST',
      rota: '/api/v1/auth/login',
      corpo: { matricula: 'CALCULO-ANALISTA-FICTICIO', senha },
    });
    expect(loginSemMascara.status, loginSemMascara.corpo).toBe(200);
    const sessaoSemMascara = respostaSessaoSchema.parse(JSON.parse(loginSemMascara.corpo));
    const cookieSemMascara = loginSemMascara.headers['set-cookie']?.[0].split(';')[0];
    if (!cookieSemMascara) throw new Error('Cookie da sessão sintética sem máscara ausente.');
    const semMascara = await requisitarApi(portaSemMascara, caPem, {
      metodo: 'PATCH',
      rota: rotaProcesso,
      corpo: { revisao: 7, processo: '3333/3333', motivo: pedidoProcesso.motivo },
      cookie: cookieSemMascara,
      csrf: sessaoSemMascara.csrf,
    });
    expect(semMascara.status, semMascara.corpo).toBe(503);
    expect(semMascara.corpo).toContain('Nenhuma máscara de processo foi configurada');
    const remocaoSemConfirmacao = await requisitarApi(portaSemMascara, caPem, {
      metodo: 'PATCH',
      rota: rotaProcesso,
      corpo: { revisao: 7, processo: null, motivo: 'Remoção fictícia' },
      cookie: cookieSemMascara,
      csrf: sessaoSemMascara.csrf,
    });
    expect(remocaoSemConfirmacao.status).toBe(400);
    const remocao = await requisitarApi(portaSemMascara, caPem, {
      metodo: 'PATCH',
      rota: rotaProcesso,
      corpo: { revisao: 7, processo: null, motivo: 'Remoção fictícia', confirmarRemocao: true },
      cookie: cookieSemMascara,
      csrf: sessaoSemMascara.csrf,
    });
    expect(remocao.status, remocao.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(remocao.corpo))).toMatchObject({
      revisao: 8,
      processo: null,
      mascarasProcesso: [],
    });
    const ultimoAjuste = await cliente.query<{
      id: string;
      valor_original_cifrado: Buffer;
      valor_novo_cifrado: Buffer;
    }>(
      `
            SELECT id, valor_original_cifrado, valor_novo_cifrado FROM documentos.ajuste_campo
            WHERE documento_id = $1 AND campo = 'processo' ORDER BY em DESC, id DESC LIMIT 1
          `,
      [rascunhoBlocos.id],
    );
    const ajusteRemocao = ultimoAjuste.rows[0];
    expect(
      JSON.parse(
        protetor
          .decifrar(ajusteRemocao.valor_novo_cifrado, {
            schema: 'documentos',
            tabela: 'ajuste_campo',
            registroId: ajusteRemocao.id,
            campo: 'valor_novo_cifrado',
          })
          .toString('utf8'),
      ),
    ).toBeNull();
    expect(
      JSON.parse(
        protetor
          .decifrar(ajusteRemocao.valor_original_cifrado, {
            schema: 'documentos',
            tabela: 'ajuste_campo',
            registroId: ajusteRemocao.id,
            campo: 'valor_original_cifrado',
          })
          .toString('utf8'),
      ),
    ).toMatch(/^(1111\/1111|2222\/2222)$/);
  } finally {
    await encerrarSemMascara();
  }
  await cliente.query('BEGIN');
  try {
    const autor = await cliente.query<{ criado_por: string }>(
      'SELECT criado_por FROM documentos.documento WHERE id = $1',
      [rascunhoBlocos.id],
    );
    await conferirSqlSintetico(cliente, rascunhoBlocos.id, autor.rows[0].criado_por);
    await rejeitarSql(
      cliente,
      'UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2',
      [Buffer.from('alteração fictícia'), rascunhoBlocos.id],
      '55000',
    );
  } finally {
    await cliente.query('ROLLBACK');
  }
  expect((await cliente.query('SELECT count(*) FROM documentos.emissao')).rows[0].count).toBe(
    estadoAntes.rows[0].emissoes,
  );
}
