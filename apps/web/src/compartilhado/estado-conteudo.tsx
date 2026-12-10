import type { JSX, ReactNode } from 'react';
import { ErroApi } from '../infraestrutura/api';

/** A quem recorrer, por perfil (FR-030): o operador procura o administrador; o administrador, o registro e a TI. */
export const RECORRER_OPERADOR = 'Se o problema continuar, contate o administrador.';
export const RECORRER_ADMIN = 'Se o problema continuar, consulte o registro do serviço ou o suporte de TI.';

type Props =
  | { tipo: 'carregando'; texto: string }
  | {
      tipo: 'erro';
      /** O que falhou ("Não foi possível carregar os documentos."). */
      titulo: string;
      /** Mensagem do serviço, quando houver. */
      detalhe?: string;
      /** Se algo se perdeu; o padrão diz que nada foi alterado (a falha é de leitura). */
      perda?: string;
      /** A quem recorrer; o padrão é o do operador. Telas só do administrador usam `RECORRER_ADMIN`. */
      recorrer?: string;
      onTentarDeNovo: () => void;
    }
  | {
      tipo: 'vazio';
      texto: string;
      /** Próxima ação, em frase ("Confira o termo ou busque por CPF ou matrícula."). */
      proximo?: string;
      /** Botões da próxima ação. */
      acao?: ReactNode;
    };

/**
 * Componente único de estado (spec 002 FR-030, R12), sempre no lugar do conteúdo: carregando com esqueleto e
 * `role="status"`; erro com o que falhou, se algo se perdeu, "Tentar de novo" e a quem recorrer, em
 * `role="alert"`; vazio com frase própria e a próxima ação. Durante erro ou carregamento, a tela esconde
 * filtros, contadores e paginação.
 */
export function EstadoConteudo(props: Props): JSX.Element {
  if (props.tipo === 'carregando') {
    return (
      <div className="estado-conteudo carregando" role="status">
        <span className="esqueleto" aria-hidden="true" />
        {props.texto}
      </div>
    );
  }
  if (props.tipo === 'erro') {
    return (
      <div className="estado-conteudo erro">
        {/* O alerta diz o que falhou; o botão ao lado diz o que fazer, sem repetir a instrução. */}
        <div role="alert">
          <p>
            <strong>{props.titulo}</strong>
            {props.detalhe ? ` ${props.detalhe}` : ''}
          </p>
          <p>
            {props.perda ?? 'Nenhum dado foi alterado.'} {props.recorrer ?? RECORRER_OPERADOR}
          </p>
        </div>
        <div className="acoes">
          <button type="button" className="secundario" onClick={props.onTentarDeNovo}>
            Tentar de novo
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="estado-conteudo vazio">
      <p>{props.texto}</p>
      {props.proximo && <p>{props.proximo}</p>}
      {props.acao && <div className="acoes">{props.acao}</div>}
    </div>
  );
}

/** Texto da falha para o estado de erro; nunca mostra objeto ou pilha. */
export function detalheFalha(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'Erro inesperado.';
}

/**
 * Falha ao carregar uma lista: fica no estado da própria tela (FR-030). Só a sessão expirada segue para o
 * tratamento global (volta ao login, faixa global); as demais falhas não usam a faixa.
 */
export function falhaDaLista(erro: unknown, onErro: (erro: unknown) => void): string {
  if (erro instanceof ErroApi && erro.status === 401) onErro(erro);
  return detalheFalha(erro);
}
