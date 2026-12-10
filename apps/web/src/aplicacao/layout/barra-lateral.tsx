import type { RespostaSessao } from '@sisdoc/contratos';
import { Fragment, type JSX } from 'react';
import { nomesPerfis } from '../../administracao/perfis';
import { NOME_DOF } from '../../compartilhado/glossario';
import { rotaDaSecao, telaDeAdministracao, telaDeDados } from '../permissoes-rota';
import type { Rota } from '../rotas';
import { grupoDaRota } from '../telas-rota';
import type { Aplicacao } from '../tipos-aplicacao';

/** Itens do menu por objetivo (FR-003): título e subtítulo; Dados e Administração só para quem a matriz autoriza. */
type ItemMenu = { id: string; titulo: string; subtitulo: string; destino: Rota; ativo: (rota: Rota) => boolean };
const ITENS_MENU: ItemMenu[] = [
  {
    id: 'inicio',
    titulo: 'Início',
    subtitulo: 'Buscar servidor e começar o trabalho',
    destino: { tela: 'inicio' },
    ativo: (rota) => rota.tela === 'inicio',
  },
  {
    id: 'servidores',
    titulo: 'Servidores',
    subtitulo: 'Resultados da busca e ficha do servidor',
    destino: { tela: 'servidores' },
    ativo: (rota) => rota.tela === 'servidores' || rota.tela === 'servidor',
  },
  {
    id: 'dofs',
    titulo: 'DOFs',
    subtitulo: NOME_DOF,
    destino: { tela: 'lista', grupo: 'DOF', aba: 'rascunhos' },
    ativo: (rota) => grupoDaRota(rota) === 'DOF',
  },
  {
    id: 'dtcs',
    titulo: 'DTCs',
    subtitulo: 'Tempo de contribuição: IPAM, Comissionado e INSS',
    destino: { tela: 'lista', grupo: 'DTC', aba: 'rascunhos' },
    ativo: (rota) => grupoDaRota(rota) === 'DTC',
  },
  {
    id: 'emitidos',
    titulo: 'Documentos emitidos',
    subtitulo: 'Consultar, baixar e copiar emissões',
    destino: { tela: 'emitidos', filtros: {} },
    ativo: (rota) => rota.tela === 'emitidos',
  },
];

function itensDoMenu({ secoesDados, secoesAdministracao }: Aplicacao): ItemMenu[] {
  return [
    ...ITENS_MENU,
    ...(secoesDados.length
      ? [
          {
            id: 'dados',
            titulo: 'Dados',
            subtitulo: 'Importar planilhas e atualização automática',
            destino: rotaDaSecao(secoesDados[0][0]),
            ativo: (atual: Rota) => telaDeDados(atual.tela),
          },
        ]
      : []),
    ...(secoesAdministracao.length
      ? [
          {
            id: 'administracao',
            titulo: 'Administração',
            subtitulo: 'Usuários e auditoria',
            destino: rotaDaSecao(secoesAdministracao[0][0]),
            ativo: (atual: Rota) => telaDeAdministracao(atual.tela),
          },
        ]
      : []),
  ];
}

/**
 * Contadores do menu (FR-003): "Devolvidas a mim" e, só para quem recebe encaminhamentos, "Aguardando minha
 * conferência". Mesmo destino do cartão; sem leitura própria (usam as pendências da aplicação).
 */
function ContadoresMenu({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element | null {
  const dados = aplicacao.pendenciasInicio?.dados;
  if (!dados) return null;
  const contadores = (
    [
      ['Devolvidas a mim', 'devolvidas', dados.devolvidasAMim],
      ['Aguardando minha conferência', 'encaminhadas', dados.aguardandoMinhaConferencia],
    ] as const
  ).flatMap(([titulo, aba, contagem]) => (contagem ? [{ titulo, aba, contagem }] : []));
  if (!contadores.length) return null;
  return (
    <div className="contadores-menu">
      {contadores.map(({ titulo, aba, contagem }) => (
        <button
          key={titulo}
          type="button"
          className="contador-menu"
          onClick={() => aplicacao.abrirContagem(aba, contagem)}
        >
          {`${titulo}: `}
          <span className="contador-aba">{contagem.DOF + contagem.DTC}</span>
        </button>
      ))}
    </div>
  );
}

function NavegacaoPrincipal({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element {
  return (
    <nav id="navegacao-principal" aria-label="Navegação">
      {itensDoMenu(aplicacao).map((item) => (
        <Fragment key={item.id}>
          <button
            type="button"
            aria-current={item.ativo(aplicacao.rota) ? 'page' : undefined}
            aria-describedby={`menu-${item.id}-subtitulo`}
            onClick={() => aplicacao.navegar(item.destino)}
          >
            <span className="titulo-menu">{item.titulo}</span>
            <span className="subtitulo-menu" id={`menu-${item.id}-subtitulo`} aria-hidden="true">
              {item.subtitulo}
            </span>
          </button>
          {item.id === 'inicio' && <ContadoresMenu aplicacao={aplicacao} />}
        </Fragment>
      ))}
    </nav>
  );
}

export function BarraLateral({ aplicacao, sessao }: { aplicacao: Aplicacao; sessao: RespostaSessao }): JSX.Element {
  const { menuAberto, setMenuAberto } = aplicacao;
  return (
    <aside className={`barra-lateral${menuAberto ? ' aberta' : ''}`} aria-label="Menu principal">
      <div className="identidade">
        <span className="marca">SisDoc</span>
        <span>SEMAD · Declarações funcionais</span>
      </div>
      {!sessao.usuario.trocaSenhaObrigatoria && (
        <>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuAberto}
            aria-controls="navegacao-principal"
            onClick={() => setMenuAberto((valor) => !valor)}
          >
            Menu
          </button>
          <NavegacaoPrincipal aplicacao={aplicacao} />
        </>
      )}
      <div className="usuario-local">
        <p>
          Conectado como <strong>{sessao.usuario.nome}</strong> — {nomesPerfis[sessao.usuario.papel]}.
        </p>
        <button type="button" className="secundario" onClick={aplicacao.sair}>
          Sair
        </button>
      </div>
    </aside>
  );
}
