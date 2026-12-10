import type { JSX } from 'react';
import type { Aplicacao } from '../tipos-aplicacao';
import { BarraLateral } from './barra-lateral';
import { Cabecalho, MensagensForaDaSessao } from './cabecalho';
import { ConteudoPrincipal } from './conteudo-principal';

/** Página: menu lateral (com sessão), cabeçalho, faixa global, mensagens fora da sessão e o conteúdo. */
export function LayoutAplicacao({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element {
  const { sessao, faixa } = aplicacao;
  return (
    <div className={`pagina${sessao ? '' : ' sem-sessao'}`}>
      {sessao && <BarraLateral aplicacao={aplicacao} sessao={sessao} />}
      <div className="area-principal">
        <Cabecalho aplicacao={aplicacao} />
        {faixa && (
          <div className="faixa-global aviso erro" role="alert">
            {faixa}
          </div>
        )}
        <MensagensForaDaSessao aplicacao={aplicacao} />
        <ConteudoPrincipal aplicacao={aplicacao} />
      </div>
    </div>
  );
}
