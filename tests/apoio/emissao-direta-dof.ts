// Conferência e emissão direta da DOF (fatia 2, FR-015b): a conferência é mostrada literalmente e derivada na
// leitura (contracts/permissoes-e-emissao.md §6). Leituras do snapshot e dos tempos, e o pedido de emissão direta.
import { snapshotEmissaoDofSchema } from '@sisdoc/contratos';
import type { SuiteEmissao } from './suite-emissao';

export function ferramentasEmissaoDireta(suite: SuiteEmissao) {
  const { api, banco, requisitar, sessao } = suite;
  async function snapshotDe(emissaoId: string) {
    const linha = await banco().query<{ snapshot_cifrado: Buffer }>(
      'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
      [emissaoId],
    );
    return snapshotEmissaoDofSchema.parse(
      JSON.parse(
        api()
          .protetor.decifrar(linha.rows[0].snapshot_cifrado, {
            schema: 'documentos',
            tabela: 'emissao',
            registroId: emissaoId,
            campo: 'snapshot_cifrado',
          })
          .toString('utf8'),
      ),
    );
  }

  async function tempos(documentoId: string) {
    const linha = await banco().query<{ conferido_em: Date; emitido_em: Date; mesmo_ato: boolean; revisao: number }>(
      `
      SELECT d.conferido_em, e.emitido_em, d.conferido_em >= e.emitido_em AS mesmo_ato, d.revisao
      FROM documentos.documento d JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
    `,
      [documentoId],
    );
    return linha.rows[0];
  }

  function emitirDireto(
    documentoId: string,
    provas: { revisao: number; provaFonte: string; provaRelatorio: string },
    chave: string,
    quem: string,
    extras: Record<string, unknown> = { revisaoConfirmada: true },
  ) {
    return requisitar({
      metodo: 'POST',
      rota: `documentos/${documentoId}/emitir`,
      sessao: sessao(quem),
      chave,
      corpo: {
        revisao: provas.revisao,
        provaFonte: provas.provaFonte,
        provaRelatorio: provas.provaRelatorio,
        ...extras,
      },
    });
  }
  return { snapshotDe, tempos, emitirDireto };
}
