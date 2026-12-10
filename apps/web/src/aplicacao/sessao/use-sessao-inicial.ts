import type { RespostaSessao } from '@sisdoc/contratos';
import { useEffect } from 'react';
import { api, ErroApi } from '../../infraestrutura/api';
import { lerEndereco, uuidDoHistorico } from '../historico';
import type { AplicarRota, Definir, TratarErro } from '../tipos-aplicacao';

type SessaoInicial = {
  tratarErro: TratarErro;
  aplicar: AplicarRota;
  setSessao: Definir<RespostaSessao | null>;
  setPessoaNovaDof: Definir<string | undefined>;
  setCarregando: Definir<boolean>;
};

/** Ao abrir a aplicação, pergunta pela sessão; com ela, abre o endereço em que o operador estava. */
export function useSessaoInicial({
  tratarErro,
  aplicar,
  setSessao,
  setPessoaNovaDof,
  setCarregando,
}: SessaoInicial): void {
  useEffect(() => {
    let ativa = true;
    api
      .sessao()
      .then((resultado) => {
        if (!ativa) return;
        setSessao(resultado);
        setPessoaNovaDof(uuidDoHistorico('pessoaNova'));
        aplicar(lerEndereco(), 'externa');
      })
      .catch((problema: unknown) => {
        if (ativa && (!(problema instanceof ErroApi) || problema.status !== 401)) tratarErro(problema);
      })
      .finally(() => {
        if (ativa) setCarregando(false);
      });
    return () => {
      ativa = false;
    };
  }, [tratarErro, aplicar, setSessao, setPessoaNovaDof, setCarregando]);
}
