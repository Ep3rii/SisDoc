import { TITULOS_BLOCOS_DOF, type DadosFontePreviaDof, type RascunhoDof } from '@sisdoc/contratos';
import { avisosDaPreviaDof } from './dof/avisos-previa-dof';
import { primeiraFolhaDof, segundaFolhaDof } from './dof/folhas-modelo-dof';
import { textoComVariaveisDof, type RegistroVariaveisPrevia } from './dof/texto-variaveis-dof';
import { data, escapar } from './html';
import { valoresVariaveisDof } from './variaveis-dof';
import { ESTILO_MODELOS_OFICIAIS } from './estilo-modelos-oficiais';

export type DadosModeloDof = Pick<
  RascunhoDof,
  'nome' | 'matricula' | 'revisao' | 'resultado' | 'blocos' | 'processo'
> & {
  classificacao: 'previa' | 'emissao';
  numeroFormatado?: string;
  dataEmissao?: string;
  fonte?: Omit<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'>;
  fonteSelecionadaAlterada?: boolean;
  rodape?: string;
};

/** Blocos ativos com variáveis; na prévia preenche o registro, na emissão recusa variável inválida. */
function blocosModeloDof(
  dados: DadosModeloDof,
  variaveis: ReadonlyMap<string, string>,
  registro: RegistroVariaveisPrevia | null,
): string {
  return dados.blocos
    .filter((bloco) => bloco.ativo)
    .map(
      (bloco) =>
        `<section><h3>${escapar(TITULOS_BLOCOS_DOF[bloco.codigo])}:</h3><p class="texto-modelo">${textoComVariaveisDof(bloco.texto, variaveis, registro)}</p></section>`,
    )
    .join('');
}

/** Reproduz o formulário DOF em duas seções paginadas sem copiar dados ou textos individuais do modelo. */
export function renderizarModeloDof(dados: DadosModeloDof): string {
  const previa = dados.classificacao === 'previa';
  const variaveis = valoresVariaveisDof(dados);
  const registro: RegistroVariaveisPrevia | null = previa ? { ausentes: new Set<string>(), malformadas: false } : null;
  // Os blocos precisam vir antes dos avisos: é a renderização deles que preenche o registro da prévia.
  const blocos = blocosModeloDof(dados, variaveis, registro);
  const avisos = avisosDaPreviaDof(dados, registro);
  const local = dados.dataEmissao ? `São Luís - MA, ${data(dados.dataEmissao)}` : 'São Luís - MA, ____/____/______';
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${previa ? 'Prévia provisória de DOF' : `DOF ${escapar(dados.numeroFormatado ?? '')}`}</title>
<style>${ESTILO_MODELOS_OFICIAIS}</style></head><body>
<div class="pagina-modelo dof-modelo">
${primeiraFolhaDof(dados, variaveis, avisos)}
</div>
<div class="pagina-modelo">
${segundaFolhaDof(dados, blocos, local)}
</div></body></html>`;
}
