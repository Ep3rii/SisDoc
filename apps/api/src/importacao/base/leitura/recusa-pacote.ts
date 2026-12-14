// Recusa do pacote inteiro na leitura (spec 003, contracts/pacote-zip.md, seção 3): a regra (ZIP, LIMITE,
// P4, G1...) e o arquivo vão para `importacao.carga.motivo_recusa`. A mensagem nunca traz valor de campo.

const TAMANHO_MAXIMO_MOTIVO = 500;

export class RecusaPacote extends Error {
  constructor(
    readonly regra: string,
    readonly arquivo: string | null,
    mensagem: string,
    opcoes?: ErrorOptions,
  ) {
    super(mensagem, opcoes);
    this.name = 'RecusaPacote';
  }
}

/** Texto guardado no motivo da recusa: "regra · arquivo · mensagem", sem o arquivo quando nulo. */
export function motivoRecusa(erro: RecusaPacote): string {
  const partes = erro.arquivo === null ? [erro.regra, erro.message] : [erro.regra, erro.arquivo, erro.message];
  return partes.join(' · ').slice(0, TAMANHO_MAXIMO_MOTIVO);
}
