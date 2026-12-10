// Mensagens fixas e sanitizadas: nunca repetem corpo, cabeçalhos ou dados pessoais vindos da API.
export class ErroApiExterna extends Error {
  constructor(
    message: string,
    readonly repetivel: boolean,
    readonly esperaSugeridaMs?: number,
  ) {
    super(message);
    this.name = 'ErroApiExterna';
  }
}
