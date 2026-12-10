import type { UsuarioAdministrativo } from '@sisdoc/contratos';
import type { FormEvent, JSX } from 'react';
import { Perfis } from './campo-perfil';
import { BotoesDialogo } from './dialogo-usuario';

type PropsFormulario = {
  ocupado: boolean;
  onPendente: (valor: boolean) => void;
  onCancelar: () => void;
};

type PropsComUsuario = PropsFormulario & {
  usuario: UsuarioAdministrativo;
  onEnviar: (evento: FormEvent<HTMLFormElement>, usuario: UsuarioAdministrativo) => Promise<void>;
};

export function FormularioNovoUsuario({
  ocupado,
  onPendente,
  onCancelar,
  onEnviar,
}: PropsFormulario & { onEnviar: (evento: FormEvent<HTMLFormElement>) => Promise<void> }): JSX.Element {
  return (
    <form onSubmit={(evento) => void onEnviar(evento)} onChange={() => onPendente(true)}>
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
          <input type="checkbox" checked disabled aria-describedby="troca-senha-inicial" /> Exigir troca de senha no
          primeiro acesso
        </label>
        <p id="troca-senha-inicial">
          Obrigatório para novos usuários. O sistema já exige essa troca no primeiro acesso.
        </p>
      </fieldset>
      <BotoesDialogo rotulo="Criar usuário" rotuloOcupado="Criando..." ocupado={ocupado} onCancelar={onCancelar} />
    </form>
  );
}

export function FormularioEdicaoUsuario({
  usuario,
  ocupado,
  onPendente,
  onCancelar,
  onEnviar,
}: PropsComUsuario): JSX.Element {
  return (
    <form onSubmit={(evento) => void onEnviar(evento, usuario)} onChange={() => onPendente(true)}>
      <fieldset disabled={ocupado}>
        <label className="matricula-destaque">
          Matrícula
          <input value={usuario.matricula} readOnly aria-readonly="true" />
        </label>
        <div className="formulario-usuario">
          <label>
            Nome
            <input name="nome" defaultValue={usuario.nome} minLength={3} maxLength={200} required autoComplete="off" />
          </label>
          <label>
            E-mail (opcional)
            <input name="email" type="email" defaultValue={usuario.email ?? ''} maxLength={254} autoComplete="off" />
          </label>
          <Perfis id="editar-usuario-perfil" padrao={usuario.papel} />
        </div>
        <label className="marcador">
          <input name="ativo" type="checkbox" defaultChecked={usuario.ativo} /> Usuário ativo
        </label>
        {usuario.trocaSenhaObrigatoria && (
          <p>
            <span className="etiqueta">Troca de senha pendente</span>
          </p>
        )}
      </fieldset>
      <BotoesDialogo rotulo="Salvar alterações" rotuloOcupado="Salvando..." ocupado={ocupado} onCancelar={onCancelar} />
    </form>
  );
}

export function FormularioSenhaUsuario({
  usuario,
  ocupado,
  onPendente,
  onCancelar,
  onEnviar,
}: PropsComUsuario): JSX.Element {
  return (
    <form onSubmit={(evento) => void onEnviar(evento, usuario)} onChange={() => onPendente(true)}>
      <fieldset disabled={ocupado}>
        <p className="matricula-destaque">
          Matrícula <strong className="nowrap">{usuario.matricula}</strong>
        </p>
        <label>
          Nova senha
          <input name="senha" type="password" minLength={10} maxLength={1024} required autoComplete="new-password" />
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
      <BotoesDialogo
        rotulo="Redefinir senha"
        rotuloOcupado="Redefinindo..."
        ocupado={ocupado}
        onCancelar={onCancelar}
      />
    </form>
  );
}
