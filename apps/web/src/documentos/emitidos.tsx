// Documentos emitidos (fatia 9; US6; FR-025, FR-026; SC-004; contracts/emitidos-busca.md; contracts/rotas-web.md §4).
// Busca no servidor por número, nome, CPF, matrícula, período, tipo e situação, no escopo de cada perfil, com paginação
// por cursor. Cada linha tem uma altura, "Baixar PDF" e "Mais ações" pelas flags da API (copiar, cancelar, excluir).
// Filtros por nome, CPF ou matrícula (e o número sem ano) ficam só na memória; os demais vão ao endereço por
// replaceState; a pilha de cursores vai ao history.state (só UUIDs).
import { perfilPermiteAcao, type Papel } from '@sisdoc/contratos';
import { useId, useRef, type JSX } from 'react';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { usePendencias } from '../compartilhado/pendencias';
import { useTelaAtiva } from '../compartilhado/tela-ativa';
import { DialogoExclusaoEmitido } from './emitidos/dialogo-exclusao-emitido';
import { FormularioBuscaEmitidos } from './emitidos/formulario-emitidos';
import { ResultadoEmitidos } from './emitidos/tabela-emitidos';
import { useAcoesEmitidos, type PropsAcoesEmitidos } from './emitidos/use-acoes-emitidos';
import { useBuscaEmitidos, type PropsBuscaEmitidos } from './emitidos/use-busca-emitidos';

type Props = PropsBuscaEmitidos &
  PropsAcoesEmitidos & {
    papel: Papel;
    onPendente: (valor: boolean) => void;
  };

export function Emitidos(props: Props): JSX.Element {
  const { csrf, papel, onErro, onLimpar, onPendente, confirmarSaida } = props;
  const podeTodos = perfilPermiteAcao(papel, 'historico_terceiros') || perfilPermiteAcao(papel, 'cancelar_emitido');
  const refMensagem = useRef<HTMLParagraphElement>(null);
  const refTitulo = useRef<HTMLHeadingElement>(null);
  const pendencias = usePendencias(onPendente);
  const confirmar = useConfirmacao();
  const idErroNumero = useId();
  const idCampo = useId();
  const ativa = useTelaAtiva();
  const busca = useBuscaEmitidos(props, podeTodos);
  const acoes = useAcoesEmitidos(busca, confirmar, props, ativa, pendencias);
  const { mensagem } = busca;
  return (
    <section className="painel" aria-labelledby="emitidos-titulo">
      <h2 id="emitidos-titulo" ref={refTitulo} tabIndex={-1}>
        Documentos emitidos
      </h2>
      <FormularioBuscaEmitidos busca={busca} podeTodos={podeTodos} idCampo={idCampo} idErroNumero={idErroNumero} />
      {mensagem && (
        <p ref={refMensagem} className="aviso sucesso" role="status" tabIndex={-1}>
          {mensagem}
        </p>
      )}
      <ResultadoEmitidos busca={busca} acoes={acoes} podeTodos={podeTodos} onLimpar={onLimpar} />
      {acoes.exclusao && (
        <DialogoExclusaoEmitido
          item={acoes.exclusao}
          csrf={csrf}
          onErro={onErro}
          confirmarSaida={confirmarSaida}
          focoSemOrigem={() => (refMensagem.current ?? refTitulo.current)?.focus()}
          onPendente={pendencias.parte('exclusao')}
          onFechar={acoes.fecharExclusao}
          onConcluido={acoes.concluirExclusao}
        />
      )}
    </section>
  );
}
