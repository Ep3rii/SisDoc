// N33: valor fora da lista do dicionário nas tabelas com domínio fechado (spec 003; dominios-fechados.ts).
import { DOMINIOS_FECHADOS, type NomePlanilha } from '@sisdoc/contratos';
import { porCampo, type RegraLinha } from './apoio-regras';

export function regraDominioFechado(planilha: NomePlanilha): RegraLinha[] {
  const dominios = DOMINIOS_FECHADOS[planilha] ?? {};
  return Object.entries(dominios).map(([campo, lista]) =>
    porCampo('N33', 'rejeitada', [campo], (valor) => lista.includes(valor)),
  );
}
