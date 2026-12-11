/** O foco está livre (na página, no menu ou no botão do menu): a tela não pôs o foco num campo. */
export function focoLivre(): boolean {
  const ativo = document.activeElement;
  return !ativo || ativo === document.body || Boolean(ativo.closest('aside, .menu-toggle'));
}
