// Valores da linha para o preparo (spec 003, research.md R8): os campos cifrados entram cifrados com o contexto da
// carga, e o CPF também como HMAC (chave das junções das regras K). Os demais ficam como no núcleo.
import type { PlanilhaBase } from '@sisdoc/contratos';
import type { ProtetorDados } from '../../../seguranca/protecao-dados';
import type { ValorCanonico } from './ocorrencia-linha';
import type { ColunaPreparo } from './tipos-campo';

export type ValorSql = string | boolean | Buffer | null;

export type ContextoCifragem = { protetor: ProtetorDados; cargaId: string; planilha: PlanilhaBase };

/** Valor da coluna; `undefined` quando o CPF não tem HMAC possível (a linha já foi rejeitada pela K3). */
export function valorDaColuna(
  contexto: ContextoCifragem,
  coluna: ColunaPreparo,
  valor: ValorCanonico,
): ValorSql | undefined {
  if (valor === null || coluna.origem === 'valor') return valor;
  const texto = String(valor);
  if (coluna.origem === 'cifra')
    return contexto.protetor.cifrar(Buffer.from(texto, 'utf8'), {
      schema: 'importacao',
      tabela: `preparo_${contexto.planilha.nome}`,
      registroId: contexto.cargaId,
      campo: coluna.coluna,
    });
  try {
    return contexto.protetor.hashCpf(texto);
  } catch {
    return undefined;
  }
}
