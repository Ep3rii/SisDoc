import type { RespostaSessao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { podeAbrirRota } from '../permissoes-rota';
import type { Aplicacao } from '../tipos-aplicacao';
import { TelaAdministracao, TelaDados } from './telas-areas';
import { TelaCadastro, TelaEmitidos, TelaListaDocumentos, TelaNova } from './telas-trabalho';

function SemAcesso({ onVoltar }: { onVoltar: () => void }): JSX.Element {
  return (
    <section className="painel sem-acesso" aria-labelledby="sem-acesso-titulo">
      <h2 id="sem-acesso-titulo" tabIndex={-1}>
        Sem acesso
      </h2>
      <p>
        Seu perfil não permite abrir esta tela. Se o acesso for necessário para o seu trabalho, peça ao administrador.
      </p>
      <button type="button" onClick={onVoltar}>
        Voltar ao Início
      </button>
    </section>
  );
}

/** A tela da rota exibida, ou "Sem acesso" quando o perfil não pode abri-la. */
export function TelaDaRota({ aplicacao, sessao }: { aplicacao: Aplicacao; sessao: RespostaSessao }): JSX.Element {
  const { exibida } = aplicacao;
  const { papel, id: usuarioId } = sessao.usuario;
  if (!podeAbrirRota(papel, exibida)) return <SemAcesso onVoltar={() => aplicacao.navegar({ tela: 'inicio' })} />;
  const comum = { aplicacao, usuarioId, papel, csrf: sessao.csrf };
  switch (exibida.tela) {
    case 'inicio':
    case 'servidores':
    case 'servidor':
      return <TelaCadastro {...comum} rota={exibida} />;
    case 'nova':
      return <TelaNova {...comum} rota={exibida} />;
    case 'lista':
    case 'documento':
    case 'revisao':
    case 'lote':
      return <TelaListaDocumentos {...comum} rota={exibida} />;
    case 'emitidos':
      return <TelaEmitidos {...comum} rota={exibida} />;
    case 'importar':
    case 'importacoes':
    case 'atualizacao':
      return <TelaDados {...comum} rota={exibida} />;
    case 'usuarios':
    case 'auditoria':
      return <TelaAdministracao {...comum} sessao={sessao} rota={exibida} />;
  }
}
