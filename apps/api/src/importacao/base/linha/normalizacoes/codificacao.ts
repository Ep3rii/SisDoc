// G11a e G11b: codificação quebrada (spec 003, FR-024, FR-025; fonte detalhada, "Codificação quebrada"). O texto
// com caractere de controle U+0080 a U+009F ou com padrão de mojibake é relido como latin1 → UTF-8, de forma
// estrita; só o resultado sem nenhum resíduo é aceito (G11a). O resto é rejeitado (G11b), nunca deduzido.
import { normalizacao, rejeicao, semMudanca, type PassoCampo } from '../ocorrencia-linha';

const CONTROLE = /[\u0080-\u009f]/u;
/** `\u00e2\u20ac` (mojibake de travessão, aspas e euro) ou `\u00c3`/`\u00c2` antes de U+00A0 a U+00BF. */
const MOJIBAKE = new RegExp(String.raw`\u00e2\u20ac|[\u00c3\u00c2][\u00a0-\u00bf]`, 'u');
const decodificador = new TextDecoder('utf-8', { fatal: true });

function suspeito(texto: string): boolean {
  return CONTROLE.test(texto) || MOJIBAKE.test(texto);
}

/** Releitura estrita: nulo quando o texto não cabe em latin1 ou os bytes não formam UTF-8 válido. */
function relerComoUtf8(texto: string): string | null {
  if ([...texto].some((caractere) => (caractere.codePointAt(0) ?? 0) > 0xff)) return null;
  try {
    return decodificador.decode(Buffer.from(texto, 'latin1'));
  } catch {
    return null;
  }
}

export function corrigirCodificacao(campo: string, texto: string): PassoCampo {
  if (!suspeito(texto)) return semMudanca(texto);
  const relido = relerComoUtf8(texto);
  if (relido === null || suspeito(relido)) return { recusa: rejeicao('G11b', campo, texto) };
  return { texto: relido, ocorrencia: normalizacao('G11a', campo, texto, relido) };
}
