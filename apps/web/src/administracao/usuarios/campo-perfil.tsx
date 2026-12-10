import type { UsuarioAdministrativo } from '@sisdoc/contratos';
import { useState, type JSX } from 'react';
import { descricaoPerfil, nomesPerfis } from '../perfis';

/** Perfil com a descrição tirada da matriz de permissões (FR-028), atualizada a cada escolha. */
export function Perfis({
  padrao = 'analista',
  id,
}: {
  padrao?: UsuarioAdministrativo['papel'];
  id: string;
}): JSX.Element {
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
