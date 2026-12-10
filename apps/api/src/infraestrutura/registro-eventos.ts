// Registro de eventos do serviço (Q13): uma linha JSON por evento, com código estável e campos nomeados.
// Os tipos aceitam só valores primitivos e listas de texto, para que um Error, uma linha do banco ou um
// objeto vindo do usuário não entrem no log por acidente; a conferência em tempo de execução repete a
// mesma regra para quem contornar o tipo.

export type NivelEvento = 'erro' | 'aviso' | 'informacao';
export type ValorCampoEvento = string | number | boolean | null | readonly string[];
export type CamposEvento = Readonly<Record<string, ValorCampoEvento>>;

/** Chaves do envelope da linha; um campo com o mesmo nome seria ambíguo e é descartado. */
const CHAVES_ENVELOPE = new Set(['em', 'nivel', 'contexto', 'evento']);
const VALOR_OMITIDO = '[omitido]';

function valorSeguro(valor: unknown): ValorCampoEvento {
  if (valor === null || typeof valor === 'string' || typeof valor === 'boolean') return valor;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (Array.isArray(valor) && valor.every((item) => typeof item === 'string')) return valor as string[];
  return VALOR_OMITIDO;
}

function camposSeguros(campos: CamposEvento): Record<string, ValorCampoEvento> {
  const seguros: Record<string, ValorCampoEvento> = {};
  for (const [chave, valor] of Object.entries(campos)) {
    if (!CHAVES_ENVELOPE.has(chave)) seguros[chave] = valorSeguro(valor);
  }
  return seguros;
}

/**
 * Provider único da API. Cada área obtém o seu registro com `paraContexto`, que só fixa o nome da área
 * (`HTTP`, `Pull`, `PDF`...). Erros e avisos vão para o stderr; informações, para o stdout.
 */
export class RegistroEventos {
  constructor(private readonly contexto = 'API') {}

  paraContexto(contexto: string): RegistroEventos {
    return new RegistroEventos(contexto);
  }

  erro(evento: string, campos: CamposEvento = {}): void {
    this.escrever('erro', evento, campos);
  }

  aviso(evento: string, campos: CamposEvento = {}): void {
    this.escrever('aviso', evento, campos);
  }

  informacao(evento: string, campos: CamposEvento = {}): void {
    this.escrever('informacao', evento, campos);
  }

  private escrever(nivel: NivelEvento, evento: string, campos: CamposEvento): void {
    const linha = {
      em: new Date().toISOString(),
      nivel,
      contexto: this.contexto,
      evento,
      ...camposSeguros(campos),
    };
    const saida = nivel === 'informacao' ? process.stdout : process.stderr;
    saida.write(`${JSON.stringify(linha)}\n`);
  }
}
