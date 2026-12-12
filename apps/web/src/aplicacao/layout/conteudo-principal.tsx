import type { JSX } from 'react';
import { Suspense } from 'react';
import { Login, TrocaSenha } from '../../autenticacao/acesso';
import { AvisoSincronizacao } from '../../transferencia/atualizacao/estado-sincronizacao';
import { TelaDaRota } from '../telas/tela-da-rota';
import type { Aplicacao } from '../tipos-aplicacao';
import { ProtecaoTela } from './protecao-tela';
import { Trilha } from './trilha';

/** Verificando a sessão, login, troca obrigatória de senha ou a tela da rota, nesta ordem. */
function CorpoConteudo({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element | null {
  const { sessao, chave, geracao } = aplicacao;
  if (aplicacao.carregando) return <p role="status">Verificando sessão...</p>;
  if (!sessao) return <Login onEntrar={aplicacao.entrar} onErro={aplicacao.tratarErro} />;
  if (sessao.usuario.trocaSenhaObrigatoria)
    return (
      <TrocaSenha
        sessao={sessao}
        onConcluir={() => aplicacao.encerrarLocal('Senha alterada. Entre novamente.')}
        onErro={aplicacao.tratarErro}
      />
    );
  if (!chave) return null;
  return (
    <ProtecaoTela key={`${chave}-${geracao}`} confirmarSaida={aplicacao.confirmarSaida}>
      <Suspense fallback={<p role="status">Carregando tela...</p>}>
        {aplicacao.alteracoesPendentes && (
          <p className="etiqueta" role="status">
            Há alterações não salvas.
          </p>
        )}
        <AvisoSincronizacao key={`situacao-${chave}-${geracao}`} />
        <Trilha aplicacao={aplicacao} papel={sessao.usuario.papel} />
        <TelaDaRota aplicacao={aplicacao} sessao={sessao} />
      </Suspense>
    </ProtecaoTela>
  );
}

export function ConteudoPrincipal({ aplicacao }: { aplicacao: Aplicacao }): JSX.Element {
  const { sessao, erro, mensagem } = aplicacao;
  return (
    <main>
      <div className="conteudo">
        <h1 className="sr-only">DOF e DTC</h1>
        {sessao && erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
        {sessao && mensagem && (
          <p className="aviso sucesso" role="status">
            {mensagem}
          </p>
        )}
        <CorpoConteudo aplicacao={aplicacao} />
      </div>
    </main>
  );
}
