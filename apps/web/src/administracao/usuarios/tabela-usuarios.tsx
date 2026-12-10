import type { PaginaUsuarios, UsuarioAdministrativo } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { EstadoConteudo, RECORRER_ADMIN } from '../../compartilhado/estado-conteudo';
import { FiltrosLista, type useFiltroLista } from '../../compartilhado/filtros-lista';
import { Paginacao, type usePaginacaoCursor } from '../../compartilhado/paginacao';
import { nomesPerfis } from '../perfis';
import type { DialogoUsuarioAberto } from './gravacao-usuario';

type PropsLista = {
  falha: string | null;
  pagina: PaginaUsuarios | null;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  filtro: ReturnType<typeof useFiltroLista<UsuarioAdministrativo>>;
  recarregar: () => void;
  abrir: (dialogo: DialogoUsuarioAberto) => void;
};

/** Erro, carregando ou a lista filtrável de usuários com a paginação. */
export function ListaUsuarios({ falha, pagina, paginacao, filtro, recarregar, abrir }: PropsLista): JSX.Element {
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar os usuários."
        detalhe={falha}
        recorrer={RECORRER_ADMIN}
        onTentarDeNovo={recarregar}
      />
    );
  if (!pagina) return <EstadoConteudo tipo="carregando" texto="Carregando usuários..." />;
  return (
    <>
      <FiltrosLista filtro={filtro} onAtualizar={recarregar} />
      {pagina.itens.length === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhum usuário cadastrado nesta página."
          proximo="Use “Novo usuário” para cadastrar um acesso."
        />
      ) : (
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th scope="col">Matrícula</th>
                <th scope="col">Nome</th>
                <th scope="col">Perfil</th>
                <th scope="col">Situação</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtro.itens.map((usuario) => (
                <LinhaUsuario key={usuario.id} usuario={usuario} abrir={abrir} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Paginacao
        rotulo="Páginas de usuários"
        indice={paginacao.indice}
        tamanho={25}
        quantidade={pagina.itens.length}
        temProxima={Boolean(pagina.proximoCursor)}
        onAnterior={paginacao.voltar}
        onProxima={() => {
          if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
        }}
      />
    </>
  );
}

function LinhaUsuario({
  usuario,
  abrir,
}: {
  usuario: UsuarioAdministrativo;
  abrir: (dialogo: DialogoUsuarioAberto) => void;
}): JSX.Element {
  return (
    <tr>
      <td className="nowrap">{usuario.matricula}</td>
      <td>{usuario.nome}</td>
      <td>{nomesPerfis[usuario.papel]}</td>
      <td>
        <span className={usuario.ativo ? undefined : 'etiqueta'}>{usuario.ativo ? 'Ativo' : 'Inativo'}</span>
        {usuario.trocaSenhaObrigatoria && (
          <>
            {' '}
            <span className="etiqueta">Troca de senha pendente</span>
          </>
        )}
      </td>
      <td>
        <div className="acoes">
          <button
            type="button"
            className="secundario"
            aria-haspopup="dialog"
            onClick={() => abrir({ tipo: 'editar', usuario })}
          >
            Editar <span className="sr-only">{usuario.nome}</span>
          </button>
          <button
            type="button"
            className="secundario"
            aria-haspopup="dialog"
            onClick={() => abrir({ tipo: 'senha', usuario })}
          >
            Redefinir senha <span className="sr-only">de {usuario.nome}</span>
          </button>
        </div>
      </td>
    </tr>
  );
}
