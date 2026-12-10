// Emissão da DOF: exclusão física pelo admin sem reutilizar o número, e ajustes de identidade e admissão preservados
// no snapshot e na cópia. A suíte já começa com a aprovação da DOF.
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  rascunhoDofSchema,
  resultadoCopiaEmitidoSchema,
  resultadoExclusaoDocumentoSchema,
  situacaoEmissaoSchema,
  snapshotEmissaoDofSchema,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { usarSuiteEmissao } from './apoio/suite-emissao';

describe('emissão da DOF em recursos descartáveis', () => {
  const suite = usarSuiteEmissao({ aprovacaoDof: true });
  const { api, banco, requisitar, sessao, worker, prepararConferida, emitir } = suite;

  it('apaga documento e PDF após confirmação ativa, mantém auditoria e nunca reutiliza o número', async () => {
    const alvo = await prepararConferida('Pessoa Exclusão Física Fictícia', 'coordenador2', 'coordenador2');
    const emitidaResposta = await emitir(alvo, randomUUID(), 'coordenador2');
    expect(emitidaResposta.status, emitidaResposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(emitidaResposta.corpo));
    await worker().ciclo();
    const artefato = await banco().query<{ id: string; caminho_relativo: string; numero: string }>(
      `
      SELECT a.id, a.caminho_relativo, e.numero::text AS numero FROM documentos.artefato_pdf a
      JOIN documentos.emissao e ON e.id = a.emissao_id WHERE e.documento_id = $1
    `,
      [alvo.documentoId],
    );
    expect(artefato.rows).toHaveLength(1);
    const arquivosAntes = await readdir(path.join(api().raiz, 'pdf'));
    expect(arquivosAntes).toContain(artefato.rows[0].caminho_relativo);
    const motivo = 'Exclusão administrativa sintética solicitada para teste';
    const rota = `admin/documentos/${alvo.documentoId}/excluir`;
    const corpo = { revisao: alvo.revisao, motivo, confirmacao: `EXCLUIR DOCUMENTO ${alvo.documentoId}` };
    expect((await requisitar({ metodo: 'POST', rota, sessao: sessao('analista'), corpo })).status).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota,
          sessao: sessao('admin'),
          corpo: { ...corpo, revisao: alvo.revisao - 1 },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota,
          sessao: sessao('admin'),
          corpo: { ...corpo, confirmacao: 'EXCLUIR' },
        })
      ).status,
    ).toBe(400);
    const excluida = await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo });
    expect(excluida.status, excluida.corpo).toBe(200);
    expect(resultadoExclusaoDocumentoSchema.parse(JSON.parse(excluida.corpo))).toMatchObject({
      estado: 'concluido',
      numero: emitida.numero,
    });
    expect(
      (await banco().query('SELECT 1 FROM documentos.documento WHERE id = $1', [alvo.documentoId])).rows,
    ).toHaveLength(0);
    expect(
      (await banco().query('SELECT 1 FROM documentos.emissao WHERE documento_id = $1', [alvo.documentoId])).rows,
    ).toHaveLength(0);
    expect(await readdir(path.join(api().raiz, 'pdf'))).not.toContain(artefato.rows[0].caminho_relativo);
    const auditoria = await banco().query<{ detalhes: { motivo: string; numero: string; revisao: number } }>(
      `
      SELECT detalhes FROM seguranca.auditoria
      WHERE acao = 'documento_excluido_fisicamente' AND entidade_id = $1
    `,
      [alvo.documentoId],
    );
    expect(auditoria.rows).toHaveLength(1);
    expect(auditoria.rows[0].detalhes).toMatchObject({ motivo, numero: emitida.numero, revisao: alvo.revisao });
    const emissaoSeguinte = await prepararConferida('Pessoa Número Seguinte Fictícia', 'analista', 'coordenador');
    const seguinte = await emitir(emissaoSeguinte, randomUUID());
    expect(seguinte.status, seguinte.corpo).toBe(200);
    const numero = (
      await banco().query<{ numero: string }>('SELECT numero::text FROM documentos.emissao WHERE documento_id = $1', [
        emissaoSeguinte.documentoId,
      ])
    ).rows[0].numero;
    const anterior = (
      await banco().query<{ numero_formatado: string }>(
        'SELECT numero_formatado FROM documentos.exclusao_documento WHERE documento_id = $1',
        [alvo.documentoId],
      )
    ).rows[0]?.numero_formatado;
    expect(anterior).toBe(emitida.numero);
    expect(Number(numero)).toBeGreaterThan(Number(artefato.rows[0].numero));
  });

  it('conserva ajustes de identidade e admissão no snapshot e na cópia sem alterar o cadastro', async () => {
    const ajustesCadastro = {
      nome: 'Nome ajustado para DOF fictícia',
      cpf: cpfSintetico(920000099),
      admissao: '1980-02-01',
    };
    const alvo = await prepararConferida('Nome canônico DOF fictício', 'analista', 'coordenador', ajustesCadastro);
    const resposta = await emitir(alvo, randomUUID(), 'coordenador');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    const linha = await banco().query<{ snapshot_cifrado: Buffer }>(
      'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
      [emitida.emissaoId],
    );
    const snapshot = snapshotEmissaoDofSchema.parse(
      JSON.parse(
        api()
          .protetor.decifrar(linha.rows[0].snapshot_cifrado, {
            schema: 'documentos',
            tabela: 'emissao',
            registroId: emitida.emissaoId,
            campo: 'snapshot_cifrado',
          })
          .toString('utf8'),
      ),
    );
    expect(snapshot.nome).toBe(ajustesCadastro.nome);
    expect(snapshot.fonte).toMatchObject(ajustesCadastro);
    expect(snapshot.resultado.admissaoConsiderada).toBe(ajustesCadastro.admissao);
    const cadastro = await requisitar({
      metodo: 'GET',
      rota: `servidores/${snapshot.entrada.pessoaId}/referencias?vinculoId=${snapshot.entrada.vinculoId}`,
      sessao: sessao('analista'),
    });
    expect(cadastro.status, cadastro.corpo).toBe(200);
    expect(JSON.parse(cadastro.corpo).cadastro).toMatchObject({
      nome: 'Nome canônico DOF fictício',
      admissao: '1980-01-01',
    });
    const copia = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/copia`,
      sessao: sessao('analista'),
      corpo: { confirmar: true },
    });
    expect(copia.status, copia.corpo).toBe(201);
    const id = resultadoCopiaEmitidoSchema.parse(JSON.parse(copia.corpo)).documentoId;
    const reaberto = await requisitar({ metodo: 'GET', rota: `documentos/${id}`, sessao: sessao('analista') });
    const rascunho = rascunhoDofSchema.parse(JSON.parse(reaberto.corpo));
    expect(rascunho.entrada.ajustesCadastro).toEqual(ajustesCadastro);
    expect(rascunho.resultado.admissaoConsiderada).toBe(ajustesCadastro.admissao);
  });
});
