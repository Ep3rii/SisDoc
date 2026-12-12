import type { ReferenciaServidor } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { api } from '../../infraestrutura/api';

export type ReferenciaDof = {
  referencia: ReferenciaServidor | null;
  /** Instante em que a referência cadastral foi lida: a prévia da DOF nova mostra esse horário fixo (achado 5). */
  referenciaLidaEm: string | null;
};

/** Cadastro do servidor no vínculo (o último registro do histórico funcional), lido ao abrir o assistente. */
export function useReferenciaDof(pessoaId: string, vinculoId: string, onErro: (erro: unknown) => void): ReferenciaDof {
  const [referencia, setReferencia] = useState<ReferenciaServidor | null>(null);
  const [referenciaLidaEm, setReferenciaLidaEm] = useState<string | null>(null);
  useEffect(() => {
    let corrente = true;
    api
      .referenciasServidor(pessoaId, { vinculoId, tipo: 'historico_funcional', limite: '1' })
      .then((dados) => {
        if (!corrente) return;
        setReferencia(dados);
        setReferenciaLidaEm(new Date().toISOString());
      })
      .catch((erro: unknown) => {
        if (corrente) onErro(erro);
      });
    return () => {
      corrente = false;
    };
  }, [pessoaId, vinculoId, onErro]);
  return { referencia, referenciaLidaEm };
}
