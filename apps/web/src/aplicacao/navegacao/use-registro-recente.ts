import { useEffect, useRef } from 'react';
import { registrarRecente, type NovoRecente } from '../../inicio/recentes';
import { chaveDoRecente } from '../telas-rota';

/** Registra o servidor ou documento exibido em "Continuar de onde parei" quando o item aberto muda. */
export function useRegistroRecente(usuarioRecentes: string | null, recente: NovoRecente | null): void {
  const chaveRecente = chaveDoRecente(recente);
  const recenteAtual = useRef(recente);
  recenteAtual.current = recente;
  useEffect(() => {
    if (usuarioRecentes && recenteAtual.current) registrarRecente(usuarioRecentes, recenteAtual.current);
  }, [usuarioRecentes, chaveRecente]);
}
