import type { RespostaSessao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { SincronizacaoAdmin } from '../../transferencia/sincronizacao';
import { rotaDaSecao, type SecaoArea } from '../permissoes-rota';
import type { Aplicacao } from '../tipos-aplicacao';
import { Auditoria, ImportacaoAdmin, Usuarios } from './telas-preguicosas';
import type { PropsTela } from './telas-trabalho';

/** Título da área (Dados, Administração) e as abas das seções que o perfil pode abrir. */
function SecoesArea({
  rotulo,
  titulo,
  secoes,
  atual,
  navegar,
}: {
  rotulo: string;
  titulo: string;
  secoes: readonly SecaoArea[];
  atual: (tela: string) => boolean;
  navegar: Aplicacao['navegar'];
}): JSX.Element {
  return (
    <>
      <h2 className="titulo-area">{titulo}</h2>
      <nav className="abas-documentos" aria-label={rotulo}>
        {secoes.map(([destino, nome]) => (
          <button
            type="button"
            className="secundario"
            key={destino}
            aria-current={atual(destino) ? 'page' : undefined}
            onClick={() => navegar(rotaDaSecao(destino))}
          >
            {nome}
          </button>
        ))}
      </nav>
    </>
  );
}

export function TelaDados({
  aplicacao,
  csrf,
  rota,
}: PropsTela<'importar' | 'importacoes' | 'atualizacao'>): JSX.Element {
  const { tratarErro, informar } = aplicacao;
  return (
    <>
      <SecoesArea
        rotulo="Seções de Dados"
        titulo="Dados"
        secoes={aplicacao.secoesDados}
        atual={(destino) =>
          destino === 'importar' ? rota.tela === 'importar' || rota.tela === 'importacoes' : destino === rota.tela
        }
        navegar={aplicacao.navegar}
      />
      {rota.tela === 'atualizacao' ? (
        <SincronizacaoAdmin csrf={csrf} onErro={tratarErro} onMensagem={informar} />
      ) : (
        <ImportacaoAdmin
          csrf={csrf}
          aba={rota.tela === 'importacoes' ? 'realizadas' : 'importar'}
          onAba={(aba) => aplicacao.aplicar({ tela: aba === 'realizadas' ? 'importacoes' : 'importar' }, 'replace')}
          onErro={tratarErro}
          onMensagem={informar}
        />
      )}
    </>
  );
}

export function TelaAdministracao({
  aplicacao,
  sessao,
  rota,
}: PropsTela<'usuarios' | 'auditoria'> & { sessao: RespostaSessao }): JSX.Element {
  const { tratarErro } = aplicacao;
  return (
    <>
      <SecoesArea
        rotulo="Seções da Administração"
        titulo="Administração"
        secoes={aplicacao.secoesAdministracao}
        atual={(destino) => destino === rota.tela}
        navegar={aplicacao.navegar}
      />
      {rota.tela === 'usuarios' ? (
        <Usuarios
          sessao={sessao}
          onErro={tratarErro}
          onMensagem={aplicacao.informar}
          onSessaoEncerrada={aplicacao.encerrarLocal}
          onPendente={aplicacao.registrarPendencia}
          confirmarSaida={aplicacao.confirmarSaida}
        />
      ) : (
        <Auditoria
          filtros={rota.filtros}
          onFiltros={(filtros) => aplicacao.aplicar({ tela: 'auditoria', filtros }, 'replace')}
          onErro={tratarErro}
        />
      )}
    </>
  );
}
