import type { JSX } from 'react';
import { memoriaBusca } from './memoria-busca';
import { Detalhe } from '../detalhe';
import type { PropsServidores, RotaFicha } from './tipos-busca';

/** Endereço sem a aba (cópia sem a chave, nunca com a chave valendo undefined). */
function rotaSemAba(rota: RotaFicha): RotaFicha {
  const copia = { ...rota };
  delete copia.aba;
  return copia;
}

function rotaSemVinculo(rota: RotaFicha): RotaFicha {
  const copia = { ...rota };
  delete copia.vinculo;
  return copia;
}

/** Ficha da pessoa do endereço (`#/servidor/{pessoaId}`), com a aba e o vínculo guardados por replaceState. */
export function FichaDaRota({ rota, ...props }: PropsServidores & { rota: RotaFicha }): JSX.Element {
  const { pessoaId } = rota;
  const { onRota, onAbrirCopia, onAbrirDocumento, onCalcularDof } = props;
  const memoria = memoriaBusca.ler();
  return (
    <Detalhe
      key={pessoaId}
      pessoaId={pessoaId}
      vinculoInicial={rota.vinculo ?? null}
      {...(rota.aba ? { aba: rota.aba } : {})}
      csrf={props.csrf}
      podeSalvar={props.podeSalvar}
      onAba={(aba) => {
        // Resumo é a aba padrão: o endereço fica sem o parâmetro.
        const semAba = rotaSemAba(rota);
        onRota(aba === 'resumo' ? semAba : { ...semAba, aba }, 'replace');
      }}
      {...(onAbrirCopia ? { onAbrirCopia } : {})}
      onFechar={() => onRota({ tela: 'inicio' }, 'push')}
      onVinculo={(vinculo) => {
        const semVinculo = rotaSemVinculo(rota);
        onRota(vinculo ? { ...semVinculo, vinculo } : semVinculo, 'replace');
      }}
      onCalcularDof={(vinculoId) => onCalcularDof(pessoaId, vinculoId)}
      {...(memoria?.pagina ? { onVoltarResultados: () => onRota({ tela: 'servidores' }, 'push') } : {})}
      onNovaDtc={props.onNovaDtc}
      {...(onAbrirDocumento ? { onAbrirDocumento } : {})}
      onErro={props.onErro}
      onLimpar={props.onLimpar}
      onPendente={props.onPendente}
      confirmarSaida={props.confirmarSaida}
    />
  );
}
