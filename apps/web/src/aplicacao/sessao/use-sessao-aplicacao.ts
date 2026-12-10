import type { RespostaSessao } from '@sisdoc/contratos';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { SessaoAplicacao } from '../tipos-aplicacao';
import { aplicarErroGlobal } from './falhas-globais';

/** Sessão, mensagens e a faixa global; `tratarErro` e `limparMensagens` têm identidade estável. */
export function useSessaoAplicacao(
  registrarPendencia: (valor: boolean) => void,
  pendencias: RefObject<boolean>,
): SessaoAplicacao {
  const [sessao, setSessao] = useState<RespostaSessao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');
  const [faixa, setFaixa] = useState('');
  const temSessao = useRef(false);
  /** Perfil da sessão: a faixa de falta de conexão diz a quem recorrer conforme o perfil (FR-030). */
  const papelSessao = useRef<string | null>(null);
  const usuarioExpirado = useRef<string | null>(null);
  const usuarioSessao = useRef<string | null>(null);
  const tratarErro = useCallback(
    (problema: unknown) =>
      aplicarErroGlobal(problema, {
        setMensagem,
        setErro,
        setFaixa,
        setSessao,
        temSessao,
        papelSessao,
        usuarioSessao,
        usuarioExpirado,
        pendencias,
        registrarPendencia,
      }),
    [registrarPendencia, pendencias],
  );
  useEffect(() => {
    temSessao.current = sessao !== null;
    papelSessao.current = sessao?.usuario.papel ?? null;
    usuarioSessao.current = sessao?.usuario.id ?? null;
  }, [sessao]);
  const limparMensagens = useCallback(() => {
    setErro('');
    setMensagem('');
    setFaixa('');
  }, []);
  return {
    sessao,
    setSessao,
    carregando,
    setCarregando,
    mensagem,
    setMensagem,
    erro,
    setErro,
    faixa,
    setFaixa,
    usuarioExpirado,
    tratarErro,
    limparMensagens,
  };
}
