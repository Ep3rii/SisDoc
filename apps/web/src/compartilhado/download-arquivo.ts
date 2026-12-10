/** Inicia o download de um arquivo já recebido da API e libera a URL temporária depois que o navegador a recebe. */
export function iniciarDownload(nome: string, arquivo: Blob): void {
  const endereco = URL.createObjectURL(arquivo);
  try {
    const ancora = document.createElement('a');
    ancora.href = endereco;
    ancora.download = nome;
    ancora.rel = 'noopener';
    document.body.append(ancora);
    ancora.click();
    ancora.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(endereco), 1000);
  }
}
