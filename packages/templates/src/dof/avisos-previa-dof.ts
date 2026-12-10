import type { DadosModeloDof } from '../modelo-dof';
import type { RegistroVariaveisPrevia } from './texto-variaveis-dof';

/**
 * Avisos da prévia, na ordem do formulário; registro nulo indica emissão, que não tem avisos. O registro só
 * fica completo depois que os blocos forem renderizados.
 */
export function avisosDaPreviaDof(dados: DadosModeloDof, registro: RegistroVariaveisPrevia | null): string[] {
  if (!registro) return [];
  const { resultado, fonte } = dados;
  return [
    ...resultado.avisos.map((aviso) => aviso.mensagem),
    ...(!fonte ? ['Os demais dados da fonte não estão disponíveis nesta prévia.'] : []),
    ...(fonte?.avisoNivel ? [fonte.avisoNivel] : []),
    ...(dados.fonteSelecionadaAlterada ? ['A pessoa ou o vínculo mudou após a conferência.'] : []),
    ...(fonte && fonte.admissao !== resultado.admissaoConsiderada
      ? ['A admissão atual difere da utilizada no cálculo; reabra e confira o rascunho.']
      : []),
    ...(registro.ausentes.size
      ? [`Variáveis não disponíveis nesta prévia: ${[...registro.ausentes].join(', ')}.`]
      : []),
    ...(registro.malformadas ? ['Há expressões de variáveis malformadas nos blocos ativos.'] : []),
  ];
}
