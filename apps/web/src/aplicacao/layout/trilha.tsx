import type { Papel } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { podeAbrirRota, rotaDaSecao, telaDeAdministracao, telaDeDados } from '../permissoes-rota';
import type { Rota } from '../rotas';
import { grupoDaRota, type BaseLista, type GrupoDocumento } from '../telas-rota';
import type { Aplicacao } from '../tipos-aplicacao';
import { NOMES_ABAS, nomeDaTela, nomeDoGrupo } from '../titulos-rota';

/** Um nível da trilha: os de cima levam à rota; o último é a tela atual (`aria-current="page"`). */
type NivelTrilha = { rotulo: string; destino?: Rota };
type ListaDe = (grupo: GrupoDocumento) => BaseLista | null;

function nivelLista(grupo: GrupoDocumento, base: BaseLista): NivelTrilha {
  return {
    rotulo: NOMES_ABAS[base.aba],
    destino:
      grupo === 'DTC' && base.tipo
        ? { tela: 'lista', grupo, aba: base.aba, tipo: base.tipo }
        : { tela: 'lista', grupo, aba: base.aba },
  };
}

function trilhaDoGrupo(rota: Rota, grupo: GrupoDocumento, listaDe: ListaDe): NivelTrilha[] {
  const inicioGrupo: NivelTrilha = { rotulo: nomeDoGrupo(grupo), destino: { tela: 'lista', grupo, aba: 'rascunhos' } };
  if (rota.tela === 'lista') return [inicioGrupo, { rotulo: NOMES_ABAS[rota.aba] }];
  if (rota.tela === 'lote')
    return [inicioGrupo, nivelLista(grupo, { aba: 'conferidas' }), { rotulo: nomeDaTela(rota) }];
  // Documento e revisão (fatia 11): a lista de onde veio (Encaminhadas, Conferidas...); sem ela (F5, endereço colado),
  // a trilha não inventa a aba: a revisão também abre rascunhos e encaminhadas.
  if (rota.tela === 'documento' || rota.tela === 'revisao') {
    const base = listaDe(grupo);
    return [inicioGrupo, ...(base ? [nivelLista(grupo, base)] : []), { rotulo: nomeDaTela(rota) }];
  }
  return [inicioGrupo, { rotulo: nomeDaTela(rota) }];
}

/**
 * Trilha mínima derivada da rota (fatia 7, T124a; plan.md:456): grupo › aba › documento; Servidores › Ficha;
 * Dados/Administração › seção. Telas de um nível só (Início, Resultados, Documentos emitidos) não têm trilha. O nível
 * da aba no documento só aparece quando a lista de origem é conhecida (sem ela, depois do F5, a trilha não inventa).
 */
function trilhaDa(
  rota: Rota,
  listaDe: ListaDe,
  primeiraSecao: { dados: Rota | null; administracao: Rota | null },
): NivelTrilha[] {
  const grupo = grupoDaRota(rota);
  if (grupo) return trilhaDoGrupo(rota, grupo, listaDe);
  const atual: NivelTrilha = { rotulo: nomeDaTela(rota) };
  if (rota.tela === 'servidor') return [{ rotulo: 'Servidores', destino: { tela: 'servidores' } }, atual];
  if (telaDeDados(rota.tela) && primeiraSecao.dados) return [{ rotulo: 'Dados', destino: primeiraSecao.dados }, atual];
  if (telaDeAdministracao(rota.tela) && primeiraSecao.administracao)
    return [{ rotulo: 'Administração', destino: primeiraSecao.administracao }, atual];
  return [];
}

/** Trilha da tela exibida (T124a), em `<nav aria-label="Trilha">`, com o último nível em `aria-current="page"`. */
export function Trilha({ aplicacao, papel }: { aplicacao: Aplicacao; papel: Papel }): JSX.Element | null {
  const { exibida, secoesDados, secoesAdministracao, ultimaLista, navegar } = aplicacao;
  if (!podeAbrirRota(papel, exibida)) return null;
  const niveis = trilhaDa(exibida, (grupo) => ultimaLista.current[grupo], {
    dados: secoesDados[0] ? rotaDaSecao(secoesDados[0][0]) : null,
    administracao: secoesAdministracao[0] ? rotaDaSecao(secoesAdministracao[0][0]) : null,
  });
  if (!niveis.length) return null;
  return (
    <nav className="trilha" aria-label="Trilha">
      <ol>
        {niveis.map((nivel, indice) => (
          <li key={`${indice}-${nivel.rotulo}`}>
            {indice > 0 && (
              <span className="separador-trilha" aria-hidden="true">
                ›
              </span>
            )}
            {indice < niveis.length - 1 && nivel.destino ? (
              <button type="button" className="link-trilha" onClick={() => navegar(nivel.destino!)}>
                {nivel.rotulo}
              </button>
            ) : (
              <span aria-current={indice === niveis.length - 1 ? 'page' : undefined}>{nivel.rotulo}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
