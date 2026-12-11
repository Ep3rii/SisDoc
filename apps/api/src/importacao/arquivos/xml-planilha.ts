export function decodificarXml(valor: string): string {
  return valor.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entidade: string) => {
    if (entidade === 'amp') return '&';
    if (entidade === 'lt') return '<';
    if (entidade === 'gt') return '>';
    if (entidade === 'quot') return '"';
    if (entidade === 'apos') return "'";
    const codigo = entidade.startsWith('#x')
      ? Number.parseInt(entidade.slice(2), 16)
      : Number.parseInt(entidade.slice(1), 10);
    return codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : '';
  });
}

export function textoRico(xml: string): string {
  const semFonetica = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let texto = '';
  for (const parte of semFonetica.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) texto += decodificarXml(parte[1]);
  return texto;
}

export function codificarXml(valor: string): string {
  return valor.replace(
    /[&<>"]/g,
    (caractere) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[caractere] ?? caractere,
  );
}
