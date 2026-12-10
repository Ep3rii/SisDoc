import type { SituacaoSincronizacao } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { api } from '../../infraestrutura/api';

export type ConsultaSincronizacao = { situacao: SituacaoSincronizacao | null; falhou: boolean };

/** Situação da atualização automática; `falhou` indica que a última consulta não respondeu (sem dado anterior válido). */
export function useConsultaSincronizacao(versao = 0): ConsultaSincronizacao {
  const [situacao, setSituacao] = useState<SituacaoSincronizacao | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let ativa = true;
    setFalhou(false);
    api
      .situacaoSincronizacao()
      .then((resultado) => {
        if (ativa) setSituacao(resultado);
      })
      .catch(() => {
        if (ativa) setFalhou(true);
      });
    return () => {
      ativa = false;
    };
  }, [versao]);
  return { situacao, falhou };
}

export function useSituacaoSincronizacao(versao = 0): SituacaoSincronizacao | null {
  return useConsultaSincronizacao(versao).situacao;
}

export function agenda(situacao: SituacaoSincronizacao): string {
  if (situacao.horarios) return `nos horários ${situacao.horarios.join(', ')}`;
  const minutos = situacao.intervaloMinutos ?? 0;
  return minutos % 60 === 0 ? `a cada ${minutos / 60} h` : `a cada ${minutos} min`;
}
