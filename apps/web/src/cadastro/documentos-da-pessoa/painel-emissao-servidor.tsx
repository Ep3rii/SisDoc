import type { JSX } from 'react';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import { PainelEmissao } from '../../documentos/emissao';
import type { Props } from '../contexto';
import type { EmissaoServidor, EmissaoAberta } from './use-emissao-servidor';

/** Painel da emissão aberta a partir da linha, com o título focável e o botão que devolve o foco à linha. */
export function PainelEmissaoServidor({
  emissao,
  controle,
  onErro,
  onLimpar,
}: {
  emissao: EmissaoAberta;
  controle: EmissaoServidor;
  onErro: Props['onErro'];
  onLimpar?: (() => void) | undefined;
}): JSX.Element {
  return (
    <section className="grupo-formulario" aria-label={`Emissão ${emissao.numero}`}>
      <h4 ref={controle.tituloEmissao} tabIndex={-1}>
        Emissão {emissao.numero}
      </h4>
      {emissao.falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível abrir a emissão."
          detalhe={emissao.falha}
          onTentarDeNovo={() => controle.abrir(emissao.item)}
        />
      ) : !emissao.situacao ? (
        <EstadoConteudo tipo="carregando" texto="Carregando emissão..." />
      ) : (
        <PainelEmissao situacao={emissao.situacao} onErro={onErro} onLimpar={onLimpar ?? (() => undefined)} />
      )}
      <div className="acoes">
        <button type="button" className="secundario" onClick={controle.fecharEmissao}>
          Fechar emissão
        </button>
      </div>
    </section>
  );
}
