/** Partes do endereço no modelo novo (logradouro, número e CEP já decifrados). */
export type PartesEndereco = {
  logradouro: string | null;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
};

/** Endereço em uma linha para ficha e documentos; vazio quando nenhuma parte foi informada. */
export function enderecoDe(partes: PartesEndereco): string | null {
  const cidade = [partes.cidade, partes.uf].filter(Boolean).join('/');
  const texto = [
    [partes.logradouro, partes.numero].filter(Boolean).join(', '),
    partes.bairro,
    cidade,
    partes.cep ? `CEP ${partes.cep}` : null,
  ]
    .filter(Boolean)
    .join(' — ');
  return texto || null;
}
