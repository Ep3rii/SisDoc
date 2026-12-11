import { dadosFontePreviaDofSchema, preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from 'vitest';
import { limiteTempo } from '../../tempo.js';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirBlocosDoRascunho } from './rascunho-blocos';

type Contexto = SaidaDe<typeof conferirBlocosDoRascunho>;

export async function conferirPreviaDoRascunho(contexto: Contexto) {
  await conferirHtmlDaPrevia(contexto);
  await conferirDadosEPendenciasDaPrevia(contexto);
  await conferirPreviaComIdentidadeInvalida(contexto);
  await conferirPreviaComFonteOcupada(contexto);
  await conferirBlocosConcorrentes(contexto);
  await conferirLeituraDuranteGravacao(contexto);
  await conferirEventosSemDadosProtegidos(contexto);

  return contexto;
}

/** A prévia abre rápido, em HTML isolado e sem cache, com os dados escapados e as 45 linhas de frequência. */
async function conferirHtmlDaPrevia(contexto: Contexto) {
  const { analista, cpf, primeiroBloco, rotaPrevia } = contexto;
  const { portaHttps } = contexto.ambiente;
  const inicioPrevia = performance.now();
  const previa = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaPrevia,
    cookie: analista.cookie,
  });
  const duracaoPrevia = performance.now() - inicioPrevia;
  expect(duracaoPrevia).toBeLessThan(limiteTempo(1000));
  process.stdout.write(`Prévia sintética HTTPS de 45 anos: abertura em ${duracaoPrevia.toFixed(1)} ms.\n`);
  expect(previa.status, previa.corpo).toBe(200);
  expect(previa.headers['content-type']).toContain('text/html');
  expect(previa.headers['content-security-policy']).toContain("default-src 'none'");
  expect(previa.headers['content-security-policy']).toContain("frame-ancestors 'self'");
  expect(previa.headers['content-security-policy']).toContain('sandbox');
  expect(previa.headers['cache-control']).toBe('no-store');
  expect(previa.headers['x-sisdoc-revisao']).toBe('3');
  expect(previa.corpo).toContain('PRÉVIA PROVISÓRIA — SEM VALIDADE OFICIAL');
  expect(previa.corpo).toContain('&lt;script&gt;window.top.intrusao=1&lt;/script&gt;');
  expect(previa.corpo).toContain('Pessoa DOF fictícia');
  expect(previa.corpo).toContain('Mãe fictícia &lt;script&gt;não executar&lt;/script&gt;');
  expect(previa.corpo).toContain('Cargo &lt;b&gt;fictício&lt;/b&gt;');
  expect(previa.corpo).toContain('Órgão &amp; fictício');
  expect(previa.corpo).toContain('04/05/1960');
  expect(previa.corpo).toContain(cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'));
  expect(previa.corpo).toContain('Referência sem hífen; confira o nível.');
  expect(previa.corpo).not.toContain('Variável não disponível: cargo');
  expect(previa.corpo).not.toContain('<script>');
  expect(previa.corpo).not.toContain(primeiroBloco.texto);
  const frequencia = previa.corpo.match(/<table class="frequencia">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)?.[1];
  expect(frequencia).toBeDefined();
  expect(frequencia?.match(/<tr>/g)).toHaveLength(46);
}

/** Os dados da prévia vêm sem cache e a pré-conferência só avisa do nível, sem expor mãe nem CPF. */
async function conferirDadosEPendenciasDaPrevia(contexto: Contexto) {
  const { analista, cpf, nomeMaePrevia, rascunhoBlocos, rotaDadosPrevia } = contexto;
  const { portaHttps } = contexto.ambiente;
  const dadosPrevia = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaDadosPrevia,
    cookie: analista.cookie,
  });
  expect(dadosPrevia.status, dadosPrevia.corpo).toBe(200);
  expect(dadosPrevia.headers['cache-control']).toBe('no-store');
  expect(dadosPrevia.headers['content-type']).toContain('application/json');
  expect(dadosFontePreviaDofSchema.parse(JSON.parse(dadosPrevia.corpo))).toMatchObject({
    documentoId: rascunhoBlocos.id,
    revisao: 3,
    cpf,
    nascimento: '1960-05-04',
    nomeMae: nomeMaePrevia,
    cargo: 'Cargo <b>fictício</b>',
    nivel: null,
    avisoNivel: 'Referência sem hífen; confira o nível.',
    admissao: '1980-01-01',
  });
  const pendenciasPrevia = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${rascunhoBlocos.id}/preconferencia`,
    cookie: analista.cookie,
  });
  expect(pendenciasPrevia.status, pendenciasPrevia.corpo).toBe(200);
  const relatorioPrevia = preconferenciaDofSchema.parse(JSON.parse(pendenciasPrevia.corpo));
  expect(relatorioPrevia.bloqueios.map((item) => item.codigo)).not.toContain('variaveis_ausentes');
  expect(relatorioPrevia.avisos.map((item) => item.codigo)).toContain('nivel_referencia');
  expect(pendenciasPrevia.corpo).not.toContain(nomeMaePrevia);
  expect(pendenciasPrevia.corpo).not.toContain(cpf);
}

/** Com a mãe cifrada corrompida, a prévia e os dados dão 409 sem vazar identidade. */
async function conferirPreviaComIdentidadeInvalida(contexto: Contexto) {
  const { analista, cifraMaePrevia, cliente, cpf, nomeMaePrevia, pessoaId, rotaDadosPrevia, rotaPrevia } = contexto;
  const { portaHttps } = contexto.ambiente;
  try {
    await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [
      Buffer.from('corrompido'),
      pessoaId,
    ]);
    for (const rota of [rotaPrevia, rotaDadosPrevia]) {
      const identidadeInvalida = await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota,
        cookie: analista.cookie,
      });
      expect(identidadeInvalida.status, identidadeInvalida.corpo).toBe(409);
      expect(identidadeInvalida.corpo).toContain('identidade protegida');
      expect(identidadeInvalida.corpo).not.toContain(cpf);
      expect(identidadeInvalida.corpo).not.toContain(nomeMaePrevia);
    }
  } finally {
    await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [cifraMaePrevia, pessoaId]);
  }
}

/** Com a fonte em atualização, a prévia e os dados dão 409. */
async function conferirPreviaComFonteOcupada(contexto: Contexto) {
  const { ambiente, analista, rotaDadosPrevia, rotaPrevia, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;
  const escritorPrevia = await conectarBanco(ambiente, 'migrador');
  try {
    await escritorPrevia.query('BEGIN');
    await escritorPrevia.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
      vinculoId,
    ]);
    for (const rota of [rotaPrevia, rotaDadosPrevia]) {
      const ocupada = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: analista.cookie });
      expect(ocupada.status, ocupada.corpo).toBe(409);
      expect(ocupada.corpo).toContain('fonte está sendo atualizada');
    }
  } finally {
    await escritorPrevia.query('ROLLBACK');
    await escritorPrevia.end();
  }
}

/** Duas edições simultâneas dos blocos: uma passa (revisão 4) e a outra dá conflito. */
async function conferirBlocosConcorrentes(contexto: Contexto) {
  const { analista, motivoBlocos, rascunhoBlocos, reordenados, rotaBlocos, segundoBloco } = contexto;
  const { portaHttps } = contexto.ambiente;
  const concorrentes = await Promise.all(
    ['A', 'B'].map((valor) =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaBlocos,
        corpo: {
          revisao: 3,
          motivo: motivoBlocos,
          blocos: [{ ...segundoBloco, texto: `Alteração concorrente ${valor}` }, reordenados[1]],
        },
        ...analista,
      }),
    ),
  );
  expect(concorrentes.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
  const abertoBlocos = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${rascunhoBlocos.id}`,
    cookie: analista.cookie,
  });
  const aposConcorrencia = rascunhoDofSchema.parse(JSON.parse(abertoBlocos.corpo));
  expect(aposConcorrencia.revisao).toBe(4);
  expect(aposConcorrencia.blocos[0].texto).toMatch(/^Alteração concorrente [AB]$/);
}

/** A prévia espera a gravação em andamento e mostra a revisão e a fonte já confirmadas. */
async function conferirLeituraDuranteGravacao(contexto: Contexto) {
  const { ambiente, analista, protetor, rascunhoBlocos, rotaPrevia, segundoBloco, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;
  const bloqueador = await conectarBanco(ambiente, 'migrador');
  let confirmado = false;
  try {
    await bloqueador.query('BEGIN');
    await bloqueador.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunhoBlocos.id]);
    let leituraFinalizada = false;
    const leituraBloqueada = requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: rotaPrevia,
      cookie: analista.cookie,
    });
    void leituraBloqueada.then(
      () => {
        leituraFinalizada = true;
      },
      () => {
        leituraFinalizada = true;
      },
    );
    await delay(200);
    expect(leituraFinalizada).toBe(false);
    const textoConcorrente = 'Conteúdo sintético da revisão cinco';
    const textoProtegido = protetor.cifrar(Buffer.from(JSON.stringify(textoConcorrente)), {
      schema: 'documentos',
      tabela: 'documento_bloco',
      registroId: segundoBloco.id,
      campo: 'texto_final_cifrado',
    });
    await bloqueador.query('UPDATE documentos.documento_bloco SET texto_final_cifrado = $1 WHERE id = $2', [
      textoProtegido,
      segundoBloco.id,
    ]);
    await bloqueador.query('UPDATE documentos.documento SET revisao = 5 WHERE id = $1', [rascunhoBlocos.id]);
    await bloqueador.query("UPDATE nucleo.vinculo SET cargo_descricao = 'Cargo atualizado após espera' WHERE id = $1", [
      vinculoId,
    ]);
    await bloqueador.query('COMMIT');
    confirmado = true;
    const leituraCoerente = await leituraBloqueada;
    expect(leituraCoerente.status, leituraCoerente.corpo).toBe(200);
    expect(leituraCoerente.headers['x-sisdoc-revisao']).toBe('5');
    expect(leituraCoerente.corpo).toContain(textoConcorrente);
    expect(leituraCoerente.corpo).toContain('Cargo atualizado após espera');
  } finally {
    if (!confirmado) await bloqueador.query('ROLLBACK');
    await bloqueador.end();
  }
}

/** A auditoria registra os eventos da prévia e dos blocos sem motivo, texto, mãe nem CPF. */
async function conferirEventosSemDadosProtegidos(contexto: Contexto) {
  const { cliente, cpf, motivoBlocos, nomeMaePrevia, rascunhoBlocos, segundoBloco } = contexto;
  const eventosBlocos = await cliente.query<{ acao: string; detalhes: unknown }>(
    `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
    [rascunhoBlocos.id],
  );
  expect(eventosBlocos.rows.map((evento) => evento.acao)).toEqual(
    expect.arrayContaining([
      'rascunho_blocos_editados',
      'previa_dof_aberta',
      'rascunho_conflito',
      'previa_identidade_invalida',
      'previa_fonte_ocupada',
    ]),
  );
  expect(JSON.stringify(eventosBlocos.rows)).not.toContain(motivoBlocos);
  expect(JSON.stringify(eventosBlocos.rows)).not.toContain(segundoBloco.texto);
  expect(JSON.stringify(eventosBlocos.rows)).not.toContain(nomeMaePrevia);
  expect(JSON.stringify(eventosBlocos.rows)).not.toContain(cpf);
}
