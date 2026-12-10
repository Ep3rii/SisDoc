import type { UsuarioAdministrativo } from '@sisdoc/contratos';
import type { FormEvent, JSX } from 'react';
import { DialogoUsuario, ErroDialogo } from './dialogo-usuario';
import { FormularioEdicaoUsuario, FormularioNovoUsuario, FormularioSenhaUsuario } from './formularios-usuario';
import type { DialogoUsuarioAberto } from './gravacao-usuario';

type GravacaoComUsuario = (evento: FormEvent<HTMLFormElement>, usuario: UsuarioAdministrativo) => Promise<void>;

type PropsDialogos = {
  aberto: DialogoUsuarioAberto | null;
  erroDialogo: string;
  ocupado: boolean;
  onPendente: (valor: boolean) => void;
  fechar: () => void;
  criar: (evento: FormEvent<HTMLFormElement>) => Promise<void>;
  atualizar: GravacaoComUsuario;
  redefinir: GravacaoComUsuario;
};

/**
 * Os três diálogos ficam em posições separadas: "editar" e "senha" nunca reaproveitam a mesma instância do <dialog>
 * (showModal na montagem, close e devolução do foco na desmontagem).
 */
export function DialogosUsuario({ aberto, erroDialogo, fechar, ...props }: PropsDialogos): JSX.Element {
  const formulario = { ocupado: props.ocupado, onPendente: props.onPendente, onCancelar: fechar };
  return (
    <>
      {aberto?.tipo === 'novo' && (
        <DialogoUsuario
          titulo="Novo usuário"
          descricao="Cadastre o acesso e informe uma senha inicial para o usuário."
          aoFechar={fechar}
        >
          <ErroDialogo mensagem={erroDialogo} />
          <FormularioNovoUsuario {...formulario} onEnviar={props.criar} />
        </DialogoUsuario>
      )}
      {aberto?.tipo === 'editar' && (
        <DialogoUsuario
          titulo={`Editar ${aberto.usuario.nome}`}
          aoFechar={fechar}
          descricao="Altere nome, e-mail, perfil ou situação. A matrícula identifica o acesso e não muda."
        >
          <ErroDialogo mensagem={erroDialogo} />
          <FormularioEdicaoUsuario
            key={aberto.usuario.id}
            {...formulario}
            usuario={aberto.usuario}
            onEnviar={props.atualizar}
          />
        </DialogoUsuario>
      )}
      {aberto?.tipo === 'senha' && (
        <DialogoUsuario
          titulo={`Redefinir senha de ${aberto.usuario.nome}`}
          aoFechar={fechar}
          descricao="A redefinição encerra as sessões do usuário e exige troca no próximo acesso."
        >
          <ErroDialogo mensagem={erroDialogo} />
          <FormularioSenhaUsuario {...formulario} usuario={aberto.usuario} onEnviar={props.redefinir} />
        </DialogoUsuario>
      )}
    </>
  );
}
