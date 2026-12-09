import {
  atualizarUsuarioSchema,
  criarUsuarioSchema,
  type PaginaUsuarios,
  type RespostaSessao,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, falhaDaLista, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { useFocoAposRecarga } from '../compartilhado/foco-apos-recarga';
import { FiltrosLista, useFiltroLista } from '../compartilhado/filtros-lista';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api, ErroApi } from '../infraestrutura/api';
import { descricaoPerfil, nomesPerfis } from './perfis';

export { nomesPerfis } from './perfis';

function texto(formulario: FormData, campo: string): string {
  const valor = formulario.get(campo);
  if (typeof valor !== 'string') throw new ErroApi(400, 'Preencha todos os campos obrigatórios.');
  return valor;
}

/** Perfil com a descrição tirada da matriz de permissões (FR-028), atualizada a cada escolha. */
function Perfis({ padrao = 'analista', id }: { padrao?: UsuarioAdministrativo['papel']; id: string }) {
  const [papel, setPapel] = useState<UsuarioAdministrativo['papel']>(padrao);
  const idDescricao = `${id}-descricao`;
  return (
    <div className="campo-perfil">
      <label htmlFor={id}>Perfil</label>
      <select
        id={id}
        name="papel"
        value={papel}
        required
        aria-describedby={idDescricao}
        onChange={(evento) => setPapel(evento.target.value as UsuarioAdministrativo['papel'])}
      >
        {Object.entries(nomesPerfis).map(([valor, nome]) => (
          <option key={valor} value={valor}>
            {nome}
          </option>
        ))}
      </select>
      <p id={idDescricao} className="descricao-perfil">
        {descricaoPerfil(papel)}
      </p>
    </div>
  );
}

/** Diálogo modal no padrão do novo usuário: Esc ou "Cancelar" pedem a mesma confirmação de descarte. */
function DialogoUsuario({
  titulo,
  descricao,
  aoFechar,
  children,
}: {
  titulo: string;
  descricao: string;
  aoFechar: () => void;
  children: ReactNode;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  const idDescricao = useId();
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return undefined;
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    elemento.showModal();
    return () => {
      elemento.close();
      if (origem?.isConnected) origem.focus();
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialogo}
      className="painel dialogo-usuario"
      aria-labelledby={idTitulo}
      aria-describedby={idDescricao}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar.current();
      }}
    >
      <h2 id={idTitulo}>{titulo}</h2>
      <p id={idDescricao}>{descricao}</p>
      {children}
    </dialog>,
    document.body,
  );
}

type Props = {
  sessao: RespostaSessao;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
  onSessaoEncerrada: (mensagem: string) => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

type Dialogo =
  | { tipo: 'novo' }
  | { tipo: 'editar'; usuario: UsuarioAdministrativo }
  | { tipo: 'senha'; usuario: UsuarioAdministrativo };

/** Usuários cadastrados: criar, editar e redefinir senha em diálogos (US8 cena 1; FR-028). */
export function Usuarios({ sessao, onErro, onMensagem, onSessaoEncerrada, onPendente, confirmarSaida }: Props) {
  const [pagina, setPagina] = useState<PaginaUsuarios | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [aberto, setAberto] = useState<Dialogo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [erroDialogo, setErroDialogo] = useState('');
  const confirmar = useConfirmacao();
  const filtro = useFiltroLista(
    pagina?.itens ?? [],
    (usuario) =>
      `${usuario.nome} ${usuario.matricula} ${nomesPerfis[usuario.papel]} ${usuario.ativo ? 'Ativo' : 'Inativo'}${usuario.trocaSenhaObrigatoria ? ' Troca de senha pendente' : ''}`,
  );
  const recarregar = useCallback(() => setVersao((atual) => atual + 1), []);
  const { cursor } = paginacao;
  const titulo = useRef<HTMLHeadingElement>(null);
  /** Depois de salvar, a lista é relida e o botão que abriu o diálogo some: o foco vai ao título da lista. */
  const focarTituloAposRecarga = useFocoAposRecarga(pagina !== null, () => titulo.current);

  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api
      .listarUsuarios(cursor)
      .then((resultado) => {
        if (ativa) setPagina(resultado);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [cursor, versao, onErro]);

  function abrir(dialogo: Dialogo) {
    if (!confirmarSaida()) return;
    onPendente(false);
    setErroDialogo('');
    setAberto(dialogo);
  }
  function fechar() {
    if (ocupado || !confirmarSaida()) return;
    onPendente(false);
    setErroDialogo('');
    setAberto(null);
  }
  function falhou(erro: unknown, padrao: string) {
    setErroDialogo(erro instanceof Error ? erro.message : padrao);
    if (erro instanceof ErroApi && erro.status === 401) onErro(erro);
  }

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado) return;
    const valores = new FormData(evento.currentTarget);
    try {
      setErroDialogo('');
      const resultado = criarUsuarioSchema.safeParse({
        matricula: texto(valores, 'matricula'),
        nome: texto(valores, 'nome'),
        email: texto(valores, 'email') || null,
        papel: texto(valores, 'papel'),
        senha: texto(valores, 'senha'),
      });
      if (!resultado.success)
        throw new ErroApi(400, 'Confira os dados e informe uma senha de pelo menos 10 caracteres.');
      setOcupado(true);
      await api.criarUsuario(sessao.csrf, resultado.data);
      onPendente(false);
      setAberto(null);
      focarTituloAposRecarga();
      paginacao.reiniciar();
      recarregar();
      onMensagem('Usuário criado. A troca da senha será exigida no primeiro acesso.');
    } catch (erro) {
      falhou(erro, 'Não foi possível criar o usuário. Tente novamente.');
    } finally {
      setOcupado(false);
    }
  }

  async function atualizar(evento: FormEvent<HTMLFormElement>, usuario: UsuarioAdministrativo) {
    evento.preventDefault();
    if (ocupado) return;
    const valores = new FormData(evento.currentTarget);
    try {
      setErroDialogo('');
      const resultado = atualizarUsuarioSchema.safeParse({
        nome: texto(valores, 'nome'),
        email: texto(valores, 'email') || null,
        papel: texto(valores, 'papel'),
        ativo: valores.has('ativo'),
      });
      if (!resultado.success) throw new ErroApi(400, 'Confira os dados do usuário.');
      // Desativar encerra o acesso do usuário: confirmação no diálogo único, com o resumo (FR-031).
      if (
        usuario.ativo &&
        !resultado.data.ativo &&
        !(await confirmar({
          titulo: 'Desativar usuário',
          rotuloAcao: 'Desativar',
          perigo: true,
          descricao:
            'O usuário deixa de entrar no SisDoc e as sessões abertas dele são encerradas. Os registros e a auditoria continuam.',
          resumo: [
            ['Nome', usuario.nome],
            ['Matrícula', <span className="nowrap">{usuario.matricula}</span>],
            ['Perfil', nomesPerfis[usuario.papel]],
          ],
        }))
      )
        return;
      setOcupado(true);
      const alterado = await api.atualizarUsuario(sessao.csrf, usuario.id, resultado.data);
      onPendente(false);
      setAberto(null);
      if (alterado.id === sessao.usuario.id && (alterado.papel !== sessao.usuario.papel || !alterado.ativo)) {
        onSessaoEncerrada('Sua sessão foi encerrada após a alteração do seu acesso.');
        return;
      }
      focarTituloAposRecarga();
      recarregar();
      onMensagem('Usuário atualizado.');
    } catch (erro) {
      falhou(erro, 'Não foi possível atualizar o usuário. Tente novamente.');
    } finally {
      setOcupado(false);
    }
  }

  async function redefinir(evento: FormEvent<HTMLFormElement>, usuario: UsuarioAdministrativo) {
    evento.preventDefault();
    if (ocupado) return;
    const valores = new FormData(evento.currentTarget);
    try {
      setErroDialogo('');
      const senha = texto(valores, 'senha');
      if (senha !== texto(valores, 'confirmacao')) throw new ErroApi(400, 'As senhas informadas não coincidem.');
      setOcupado(true);
      await api.redefinirSenha(sessao.csrf, usuario.id, senha);
      onPendente(false);
      setAberto(null);
      if (usuario.id === sessao.usuario.id) {
        onSessaoEncerrada('Sua sessão foi encerrada após a redefinição da senha.');
        return;
      }
      focarTituloAposRecarga();
      recarregar();
      onMensagem('Senha redefinida; as sessões do usuário foram revogadas.');
    } catch (erro) {
      falhou(erro, 'Não foi possível redefinir a senha. Tente novamente.');
    } finally {
      setOcupado(false);
    }
  }

  const botoesDialogo = (rotulo: string, rotuloOcupado: string) => (
    <div className="acoes">
      <button type="submit" disabled={ocupado}>
        {ocupado ? rotuloOcupado : rotulo}
      </button>
      <button type="button" className="secundario" disabled={ocupado} onClick={fechar}>
        Cancelar
      </button>
    </div>
  );
  const erro = erroDialogo && (
    <p className="aviso erro" role="alert">
      {erroDialogo}
    </p>
  );

  return (
    <section aria-labelledby="usuarios-titulo">
      <div className="ficha-cabecalho">
        <h2 id="usuarios-titulo" ref={titulo} tabIndex={-1}>
          Usuários cadastrados
        </h2>
        <button type="button" aria-haspopup="dialog" onClick={() => abrir({ tipo: 'novo' })}>
          Novo usuário
        </button>
      </div>
      <p>
        O administrador consulta documentos, cuida de dados, usuários e auditoria, e cancela ou exclui emissões. Todas
        as ações são auditadas.
      </p>
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar os usuários."
          detalhe={falha}
          recorrer={RECORRER_ADMIN}
          onTentarDeNovo={recarregar}
        />
      ) : !pagina ? (
        <EstadoConteudo tipo="carregando" texto="Carregando usuários..." />
      ) : (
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
                    <tr key={usuario.id}>
                      <td className="nowrap">{usuario.matricula}</td>
                      <td>{usuario.nome}</td>
                      <td>{nomesPerfis[usuario.papel]}</td>
                      <td>
                        <span className={usuario.ativo ? undefined : 'etiqueta'}>
                          {usuario.ativo ? 'Ativo' : 'Inativo'}
                        </span>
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
      )}
      {aberto?.tipo === 'novo' && (
        <DialogoUsuario
          titulo="Novo usuário"
          descricao="Cadastre o acesso e informe uma senha inicial para o usuário."
          aoFechar={fechar}
        >
          {erro}
          <form onSubmit={(evento) => void criar(evento)} onChange={() => onPendente(true)}>
            <fieldset disabled={ocupado}>
              <div className="formulario-usuario">
                <label>
                  Matrícula
                  <input name="matricula" maxLength={100} required autoComplete="off" autoFocus />
                </label>
                <label>
                  Nome
                  <input name="nome" minLength={3} maxLength={200} required autoComplete="off" />
                </label>
                <label>
                  E-mail (opcional)
                  <input name="email" type="email" maxLength={254} autoComplete="off" />
                </label>
                <Perfis id="novo-usuario-perfil" />
                <label className="campo-completo">
                  Senha inicial
                  <input
                    name="senha"
                    type="password"
                    minLength={10}
                    maxLength={1024}
                    required
                    autoComplete="new-password"
                    aria-describedby="regras-senha-inicial"
                  />
                </label>
              </div>
              <div id="regras-senha-inicial" className="regras-senha">
                <strong>Regras da senha inicial</strong>
                <ul>
                  <li>Entre 10 e 1024 caracteres.</li>
                  <li>Não pode constar da lista local de senhas comuns.</li>
                </ul>
              </div>
              <label className="marcador">
                <input type="checkbox" checked disabled aria-describedby="troca-senha-inicial" /> Exigir troca de senha
                no primeiro acesso
              </label>
              <p id="troca-senha-inicial">
                Obrigatório para novos usuários. O sistema já exige essa troca no primeiro acesso.
              </p>
            </fieldset>
            {botoesDialogo('Criar usuário', 'Criando...')}
          </form>
        </DialogoUsuario>
      )}
      {aberto?.tipo === 'editar' && (
        <DialogoUsuario
          titulo={`Editar ${aberto.usuario.nome}`}
          aoFechar={fechar}
          descricao="Altere nome, e-mail, perfil ou situação. A matrícula identifica o acesso e não muda."
        >
          {erro}
          <form
            key={aberto.usuario.id}
            onSubmit={(evento) => void atualizar(evento, aberto.usuario)}
            onChange={() => onPendente(true)}
          >
            <fieldset disabled={ocupado}>
              <label className="matricula-destaque">
                Matrícula
                <input value={aberto.usuario.matricula} readOnly aria-readonly="true" />
              </label>
              <div className="formulario-usuario">
                <label>
                  Nome
                  <input
                    name="nome"
                    defaultValue={aberto.usuario.nome}
                    minLength={3}
                    maxLength={200}
                    required
                    autoComplete="off"
                  />
                </label>
                <label>
                  E-mail (opcional)
                  <input
                    name="email"
                    type="email"
                    defaultValue={aberto.usuario.email ?? ''}
                    maxLength={254}
                    autoComplete="off"
                  />
                </label>
                <Perfis id="editar-usuario-perfil" padrao={aberto.usuario.papel} />
              </div>
              <label className="marcador">
                <input name="ativo" type="checkbox" defaultChecked={aberto.usuario.ativo} /> Usuário ativo
              </label>
              {aberto.usuario.trocaSenhaObrigatoria && (
                <p>
                  <span className="etiqueta">Troca de senha pendente</span>
                </p>
              )}
            </fieldset>
            {botoesDialogo('Salvar alterações', 'Salvando...')}
          </form>
        </DialogoUsuario>
      )}
      {aberto?.tipo === 'senha' && (
        <DialogoUsuario
          titulo={`Redefinir senha de ${aberto.usuario.nome}`}
          aoFechar={fechar}
          descricao="A redefinição encerra as sessões do usuário e exige troca no próximo acesso."
        >
          {erro}
          <form onSubmit={(evento) => void redefinir(evento, aberto.usuario)} onChange={() => onPendente(true)}>
            <fieldset disabled={ocupado}>
              <p className="matricula-destaque">
                Matrícula <strong className="nowrap">{aberto.usuario.matricula}</strong>
              </p>
              <label>
                Nova senha
                <input
                  name="senha"
                  type="password"
                  minLength={10}
                  maxLength={1024}
                  required
                  autoComplete="new-password"
                />
              </label>
              <label>
                Confirme a nova senha
                <input
                  name="confirmacao"
                  type="password"
                  minLength={10}
                  maxLength={1024}
                  required
                  autoComplete="new-password"
                />
              </label>
            </fieldset>
            {botoesDialogo('Redefinir senha', 'Redefinindo...')}
          </form>
        </DialogoUsuario>
      )}
    </section>
  );
}
