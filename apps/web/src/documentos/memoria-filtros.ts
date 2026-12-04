// Filtros pessoais de Documentos emitidos e da Auditoria (fatia 9; contracts/rotas-web.md §4): nome, CPF, matrícula
// e número sem ano ficam só na memória da aba (este módulo), nunca no endereço, no título, no history.state nem no
// armazenamento do navegador. Voltar e Avançar os mantêm; o F5, "Sair", a sessão expirada e o login os apagam.

export type MemoriaEmitidos = {
  /** Nome, CPF ou matrícula digitados. */
  q: string;
  tipoBusca: '' | 'nome' | 'cpf' | 'matricula';
  /** Número sem ano ("12", "12P"): sem barra, não vai ao endereço. */
  numeroSemAno: string;
};
export type MemoriaAuditoria = { usuario: string; matricula: string };

const vaziaEmitidos = (): MemoriaEmitidos => ({ q: '', tipoBusca: '', numeroSemAno: '' });
const vaziaAuditoria = (): MemoriaAuditoria => ({ usuario: '', matricula: '' });

let emitidos = vaziaEmitidos();
let auditoria = vaziaAuditoria();

export const memoriaFiltros = {
  emitidos: (): MemoriaEmitidos => ({ ...emitidos }),
  guardarEmitidos: (valor: MemoriaEmitidos) => { emitidos = { ...valor }; },
  auditoria: (): MemoriaAuditoria => ({ ...auditoria }),
  guardarAuditoria: (valor: MemoriaAuditoria) => { auditoria = { ...valor }; },
  /** Apaga tudo ("Sair", sessão expirada, login de outro usuário). */
  limpar: () => { emitidos = vaziaEmitidos(); auditoria = vaziaAuditoria(); },
};
