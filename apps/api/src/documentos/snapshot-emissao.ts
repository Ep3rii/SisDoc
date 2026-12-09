import type { ProtetorDados } from '../seguranca/protecao-dados';

/** Decifra o snapshot gravado na emissão (contexto documentos.emissao.snapshot_cifrado) e devolve o JSON lido. */
export function decifrarSnapshotEmissao(protetor: ProtetorDados, emissaoId: string, cifrado: Buffer): unknown {
  const protegido = protetor.decifrar(cifrado, {
    schema: 'documentos',
    tabela: 'emissao',
    registroId: emissaoId,
    campo: 'snapshot_cifrado',
  });
  return JSON.parse(protegido.toString('utf8'));
}
