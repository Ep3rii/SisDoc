import type { JSX } from 'react';
import { BuscaGlobal } from '../../cadastro/busca-global';
import { EstadoSincronizacao } from '../../transferencia/atualizacao/estado-sincronizacao';
import type { Aplicacao } from '../tipos-aplicacao';

/** Busca global e estado da sincronização; sem sessão (ou na troca de senha), só o texto e o ponto de atenção. */
export function Cabecalho({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element {
  const { sessao, chave, geracao } = aplicacao;
  const liberado = sessao && !sessao.usuario.trocaSenhaObrigatoria;
  return (
    <header className="cabecalho">
      {liberado ? (
        <BuscaGlobal onBuscar={aplicacao.buscarServidor} onErro={aplicacao.tratarErro} />
      ) : (
        <span>Declarações funcionais e de tempo de contribuição</span>
      )}
      {liberado ? (
        <EstadoSincronizacao key={`estado-${chave}-${geracao}`} />
      ) : (
        <span
          className="estado-fonte"
          role="status"
          tabIndex={0}
          title="Acesse o SisDoc para verificar a situação da sincronização."
          aria-label="Acesse o SisDoc para verificar a situação da sincronização."
        >
          <span className="ponto-status atencao" aria-hidden="true" />
        </span>
      )}
    </header>
  );
}

/** Erro e mensagem fora da sessão (login, sessão encerrada), acima do conteúdo. */
export function MensagensForaDaSessao({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element | null {
  const { sessao, erro, mensagem } = aplicacao;
  if (sessao || !(erro || mensagem)) return null;
  return (
    <div className="mensagens-sessao">
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {mensagem && (
        <p className="aviso sucesso" role="status">
          {mensagem}
        </p>
      )}
    </div>
  );
}
