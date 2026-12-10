import type { RespostaSessao } from '@sisdoc/contratos';
import { useState, type JSX } from 'react';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { ErroApi } from '../infraestrutura/api';
import { DialogosUsuario } from './usuarios/dialogos-usuario';
import {
  atualizacaoDeUsuario,
  criacaoDeUsuario,
  redefinicaoDeSenha,
  type DialogoUsuarioAberto,
} from './usuarios/gravacao-usuario';
import { ListaUsuarios } from './usuarios/tabela-usuarios';
import { useListaUsuarios } from './usuarios/use-lista-usuarios';

type Props = {
  sessao: RespostaSessao;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
  onSessaoEncerrada: (mensagem: string) => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

/** Usuários cadastrados: criar, editar e redefinir senha em diálogos (US8 cena 1; FR-028). */
export function Usuarios(props: Props): JSX.Element {
  const { onErro, onPendente, confirmarSaida } = props;
  const [aberto, setAberto] = useState<DialogoUsuarioAberto | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroDialogo, setErroDialogo] = useState('');
  const confirmar = useConfirmacao();
  const lista = useListaUsuarios(onErro);

  function abrir(dialogo: DialogoUsuarioAberto): void {
    if (!confirmarSaida()) return;
    onPendente(false);
    setErroDialogo('');
    setAberto(dialogo);
  }
  function fechar(): void {
    if (ocupado || !confirmarSaida()) return;
    onPendente(false);
    setErroDialogo('');
    setAberto(null);
  }
  function falhou(erro: unknown, padrao: string): void {
    setErroDialogo(erro instanceof Error ? erro.message : padrao);
    if (erro instanceof ErroApi && erro.status === 401) onErro(erro);
  }
  const gravacao = { ...props, ...lista, ocupado, setOcupado, setErroDialogo, setAberto, falhou };

  return (
    <section aria-labelledby="usuarios-titulo">
      <div className="ficha-cabecalho">
        <h2 id="usuarios-titulo" ref={lista.titulo} tabIndex={-1}>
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
      <ListaUsuarios {...lista} abrir={abrir} />
      <DialogosUsuario
        aberto={aberto}
        erroDialogo={erroDialogo}
        ocupado={ocupado}
        onPendente={onPendente}
        fechar={fechar}
        criar={criacaoDeUsuario(gravacao)}
        atualizar={atualizacaoDeUsuario(gravacao, confirmar)}
        redefinir={redefinicaoDeSenha(gravacao)}
      />
    </section>
  );
}
