import { perfilPermiteAcao, type FichaServidor, type Papel, type RascunhoDof } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type JSX } from 'react';
import type { EtapaDof, Rota } from '../aplicacao/rotas';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';
import { AssistenteDof } from './assistente-dof';

type IrPara = (rota: Rota, modo: 'push' | 'replace') => void;

type Props = {
  pessoaId: string | null;
  vinculoId: string | null;
  csrf: string;
  papel: Papel;
  onRota: IrPara;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

type FichaNovaDof = { ficha: FichaServidor | null; falha: string | null; tentarDeNovo: () => void };

type EnderecoNovaDof = {
  onSalvo: (rascunho: RascunhoDof) => void;
  onEtapa: (destino: EtapaDof) => void;
};

/**
 * DOF nova (`#/dofs/nova?vinculo={id}`, fatia 6). A API só cria o rascunho com o cálculo, então não há id antes do
 * primeiro salvamento; aí o endereço vira `#/dofs/{id}` por replaceState, sem remontar o editor. A pessoa do vínculo
 * vem da memória da tela ou do history.state (só o UUID); sem ela, a tela pede para abrir a ficha de novo.
 */
export function NovaDof({
  pessoaId,
  vinculoId,
  csrf,
  papel,
  onRota,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
}: Props): JSX.Element {
  const { ficha, falha, tentarDeNovo } = useFichaNovaDof(pessoaId, onErro, onLimpar);
  const { onSalvo, onEtapa } = useEnderecoNovaDof(onRota);

  if (!pessoaId || !vinculoId) return avisoReabrirFicha(onRota);
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível abrir a ficha do servidor."
        detalhe={falha}
        onTentarDeNovo={tentarDeNovo}
      />
    );
  if (!ficha) return <EstadoConteudo tipo="carregando" texto="Carregando ficha..." />;
  const matricula = ficha.matriculas.find((item) => item.vinculos.some((vinculo) => vinculo.id === vinculoId));
  const vinculo = matricula?.vinculos.find((item) => item.id === vinculoId);
  if (!matricula || !vinculo) return avisoReabrirFicha(onRota);
  const podeSalvar = perfilPermiteAcao(papel, 'criar_rascunho');
  return (
    <AssistenteDof
      key={vinculoId}
      pessoaId={pessoaId}
      vinculoId={vinculoId}
      nome={ficha.pessoa.nome}
      matricula={matricula.matricula}
      admissao={vinculo.admissao}
      csrf={csrf}
      podeSalvar={podeSalvar}
      podeConferir={podeSalvar && perfilPermiteAcao(papel, 'conferir')}
      podeEmitir={podeSalvar && perfilPermiteAcao(papel, 'emitir')}
      onFechar={() => onRota({ tela: 'servidor', pessoaId, vinculo: vinculoId }, 'push')}
      onSalvo={onSalvo}
      onEtapa={onEtapa}
      onErro={onErro}
      onLimpar={onLimpar}
      onPendente={onPendente}
      confirmarSaida={confirmarSaida}
    />
  );
}

/** Sem a pessoa ou com vínculo que não está na ficha: a tela pede para abrir a ficha de novo. */
function avisoReabrirFicha(onRota: IrPara): JSX.Element {
  return (
    <EstadoConteudo
      tipo="vazio"
      texto="Abra a ficha do servidor para calcular a DOF."
      proximo="O endereço da DOF nova guarda só o vínculo; a pessoa vem da ficha aberta nesta aba."
      acao={
        <button type="button" className="secundario" onClick={() => onRota({ tela: 'inicio' }, 'push')}>
          Buscar servidor
        </button>
      }
    />
  );
}

function useFichaNovaDof(pessoaId: string | null, onErro: (erro: unknown) => void, onLimpar: () => void): FichaNovaDof {
  const [ficha, setFicha] = useState<FichaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    if (!pessoaId) return;
    let ativa = true;
    setFalha(null);
    api
      .fichaServidor(pessoaId)
      .then((dados) => {
        if (ativa) setFicha(dados);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [pessoaId, versao, onErro]);

  function tentarDeNovo(): void {
    onLimpar();
    setVersao((atual) => atual + 1);
  }
  return { ficha, falha, tentarDeNovo };
}

/**
 * Endereço da DOF nova: no primeiro salvamento vira o do documento (com a etapa aberta até ali); depois, cada troca de
 * etapa vai ao endereço do documento por replaceState.
 */
function useEnderecoNovaDof(onRota: IrPara): EnderecoNovaDof {
  /** Id do rascunho depois do primeiro salvamento: a etapa passa a ir para o endereço do documento. */
  const salvo = useRef<string | null>(null);
  /** Etapa aberta antes do primeiro salvamento: o endereço do documento já nasce com ela. */
  const etapa = useRef<EtapaDof | null>(null);

  function onSalvo(rascunho: RascunhoDof): void {
    if (salvo.current === rascunho.id) return;
    salvo.current = rascunho.id;
    onRota(
      {
        tela: 'documento',
        grupo: 'DOF',
        id: rascunho.id,
        ...(etapa.current && etapa.current !== 'lancamentos' ? { etapa: etapa.current } : {}),
      },
      'replace',
    );
  }
  function onEtapa(destino: EtapaDof): void {
    etapa.current = destino;
    if (salvo.current) onRota({ tela: 'documento', grupo: 'DOF', id: salvo.current, etapa: destino }, 'replace');
  }
  return { onSalvo, onEtapa };
}
