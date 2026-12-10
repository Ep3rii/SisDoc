import type { RespostaSessao } from '@sisdoc/contratos';
import { api } from '../../infraestrutura/api';
import { lerEndereco, uuidDoHistorico } from '../historico';
import { limparMemoriasDaAba } from '../sessao/falhas-globais';
import type { AcoesSessao, ContextoAcoes } from '../tipos-aplicacao';

/** Ações de sessão, recriadas a cada render (como antes): nenhuma entra em dependência de efeito. */
export function criarAcoesSessao(contexto: ContextoAcoes): AcoesSessao {
  const { setSessao, setErro, setMensagem, setFaixa, registrarPendencia } = contexto;
  /** Encerra sessão no servidor somente após confirmar descarte de alterações pendentes. */
  async function sair(): Promise<void> {
    const { sessao } = contexto;
    if (!sessao || !contexto.confirmarSaida()) return;
    try {
      await api.sair(sessao.csrf);
      setSessao(null);
      limparMemoriasDaAba();
      registrarPendencia(false);
      setErro('');
      setMensagem('Sessão encerrada.');
      // Saída explícita: quem entrar depois começa pelo Início, não no endereço da sessão anterior.
      window.history.replaceState(null, '', '#/inicio');
      contexto.hashAplicado.current = '#/inicio';
    } catch (problema) {
      contexto.tratarErro(problema);
    }
  }
  /** Depois do login (inclusive por sessão expirada), volta ao endereço em que o operador estava (§1). */
  const entrar = (resultado: RespostaSessao): void => {
    limparMemoriasDaAba();
    setSessao(resultado);
    setErro('');
    setFaixa('');
    setMensagem('');
    contexto.limparDadosDaProximaTela();
    // Outro usuário depois da sessão expirada começa pelo Início, como depois de "Sair": a ficha, o documento ou a
    // DTC nova (pessoa no history.state) da sessão anterior não abrem para quem não os pediu (LGPD).
    const { usuarioExpirado } = contexto;
    if (usuarioExpirado.current !== null && usuarioExpirado.current !== resultado.usuario.id) {
      window.history.replaceState(null, '', '#/inicio');
    }
    usuarioExpirado.current = null;
    contexto.setPessoaNovaDof(uuidDoHistorico('pessoaNova'));
    contexto.esquecerTela();
    contexto.aplicar(lerEndereco(), 'externa');
  };
  const encerrarLocal = (texto: string): void => {
    setSessao(null);
    limparMemoriasDaAba();
    setErro('');
    setMensagem(texto);
  };
  const informar = (texto: string): void => {
    setErro('');
    setFaixa('');
    setMensagem(texto);
  };
  return { sair, entrar, encerrarLocal, informar };
}
