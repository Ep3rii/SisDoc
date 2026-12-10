import { ROTULOS_DTC, type DocumentoDtc, type FichaServidor, type Papel, type TipoDtc } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type JSX, type RefObject } from 'react';
import type { EtapaDtc, Rota } from '../aplicacao/rotas';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';
import { AssistenteDtc } from './assistente-dtc';
import type { Servidor } from './contexto';
import { DtcAberta } from './dtc-aberta';

type PropsNovaDtc = {
  pessoaId: string | null;
  /** Servidor escolhido na ficha (memória da tela), quando é do mesmo vínculo: a ficha não é lida de novo. */
  servidor: Servidor | null;
  vinculoId: string | null;
  tipo: TipoDtc | null;
  csrf: string;
  papel: Papel;
  onRota: (rota: Rota, modo: 'push' | 'replace') => void;
  /** Gesto concluído fora do assistente (DTC conferida): a tela seguinte mostra o aviso. */
  onConcluida: (aviso: string) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

type FichaNovaDtc = { ficha: FichaServidor | null; falha: string | null; tentarDeNovo: () => void };

/** A ficha do servidor, lida só quando ele não está na memória da tela (F5 ou endereço aberto direto). */
function useFichaNovaDtc(
  memoria: Servidor | null,
  { pessoaId, vinculoId, tipo, onErro, onLimpar }: PropsNovaDtc,
): FichaNovaDtc {
  const [ficha, setFicha] = useState<FichaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    if (memoria || !pessoaId || !vinculoId || !tipo) return undefined;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a ficha só é lida sem o servidor na memória
  }, [pessoaId, vinculoId, tipo, versao, onErro]);
  const tentarDeNovo = (): void => {
    onLimpar();
    setVersao((atual) => atual + 1);
  };
  return { ficha, falha, tentarDeNovo };
}

/** O servidor e o número do vínculo pela ficha lida; `null` se o vínculo do endereço não está nela. */
function servidorDaFicha(
  ficha: FichaServidor,
  pessoa: string,
  vinculoId: string,
): { servidor: Servidor; numeroVinculo: number } | null {
  const matricula = ficha.matriculas.find((item) => item.vinculos.some((vinculo) => vinculo.id === vinculoId));
  const vinculo = matricula?.vinculos.find((item) => item.id === vinculoId);
  if (!matricula || !vinculo) return null;
  return {
    servidor: { pessoaId: pessoa, vinculoId, nome: ficha.pessoa.nome, matricula: matricula.matricula },
    numeroVinculo: vinculo.numeroVinculo,
  };
}

function rotaDocumento(id: string, etapa: EtapaDtc): Rota {
  return { tela: 'documento', grupo: 'DTC', id, ...(etapa !== 'dados' ? { etapa } : {}) };
}

/** Sem vínculo, sem tipo ou com vínculo fora da ficha: a tela pede a ficha de novo. */
function ReabrirFichaDtc({ tipo, onRota }: Pick<PropsNovaDtc, 'tipo' | 'onRota'>): JSX.Element {
  return (
    <EstadoConteudo
      tipo="vazio"
      texto={`Abra a ficha do servidor para preparar a ${tipo ? ROTULOS_DTC[tipo] : 'DTC'}.`}
      proximo={
        'Na ficha, "Nova DTC ▾" define o tipo e o vínculo; o endereço da DTC nova guarda só esses identificadores.'
      }
      acao={
        <button type="button" className="secundario" onClick={() => onRota({ tela: 'inicio' }, 'push')}>
          Buscar servidor
        </button>
      }
    />
  );
}

function FalhaFichaDtc({ falha, tentarDeNovo }: { falha: string; tentarDeNovo: () => void }): JSX.Element {
  return (
    <EstadoConteudo
      tipo="erro"
      titulo="Não foi possível abrir a ficha do servidor."
      detalhe={falha}
      onTentarDeNovo={tentarDeNovo}
    />
  );
}

type RascunhoDaNovaDtc = {
  /** DTC já salva relida depois de um conflito de edição (o id é o do primeiro salvamento). */
  recarregada: string | null;
  /** Etapa aberta no assistente: "Recarregar a DTC" reabre nela. */
  etapaAtual: RefObject<EtapaDtc>;
  onSalvo: (documento: DocumentoDtc, etapa: EtapaDtc) => void;
  onEtapa: (etapa: EtapaDtc) => void;
  onRecarregar: () => void;
};

/**
 * O rascunho criado pela DTC nova: depois do primeiro salvamento, a etapa vai ao endereço do documento (replaceState,
 * sem remontar o assistente) e "Recarregar a DTC" abre a revisão atual como DTC salva.
 */
function useRascunhoDaNovaDtc(onRota: PropsNovaDtc['onRota'], onLimpar: () => void): RascunhoDaNovaDtc {
  /** Id do rascunho depois do primeiro salvamento: a etapa passa a ir para o endereço do documento. */
  const salvo = useRef<string | null>(null);
  const etapaAtual = useRef<EtapaDtc>('dados');
  const [recarregada, setRecarregada] = useState<string | null>(null);
  return {
    recarregada,
    etapaAtual,
    onSalvo: (documento, etapa) => {
      etapaAtual.current = etapa;
      if (salvo.current === documento.id) return;
      salvo.current = documento.id;
      onRota(rotaDocumento(documento.id, etapa), 'replace');
    },
    onEtapa: (etapa) => {
      etapaAtual.current = etapa;
      if (salvo.current) onRota(rotaDocumento(salvo.current, etapa), 'replace');
    },
    onRecarregar: () => {
      if (!salvo.current) return;
      onLimpar();
      setRecarregada(salvo.current);
    },
  };
}

/**
 * DTC nova (`#/dtcs/nova?vinculo={id}&tipo={TIPO}`; fatia 12; US4 cena 2): aberta pela ficha com o tipo escolhido em
 * "Nova DTC ▾", direto na etapa Dados, sem busca nem filtro escondido. A API só cria o rascunho no primeiro salvamento;
 * aí o endereço vira `#/dtcs/{id}` por replaceState, sem remontar o assistente. O servidor vem da memória da ficha
 * aberta ou, no F5, do history.state (só o UUID da pessoa); sem vínculo ou sem tipo, a tela pede a ficha de novo.
 * Depois do primeiro salvamento, "Recarregar a DTC" (conflito de edição) abre a revisão atual como DTC salva.
 */
export function NovaDtc(props: PropsNovaDtc): JSX.Element {
  const { vinculoId, tipo, onRota, onErro, onLimpar, onPendente, confirmarSaida } = props;
  const memoria = props.servidor && props.servidor.vinculoId === vinculoId ? props.servidor : null;
  const { ficha, falha, tentarDeNovo } = useFichaNovaDtc(memoria, props);
  const rascunho = useRascunhoDaNovaDtc(onRota, onLimpar);
  const pessoa = memoria?.pessoaId ?? props.pessoaId;
  if (!vinculoId || !tipo || !pessoa) return <ReabrirFichaDtc tipo={tipo} onRota={onRota} />;
  const fechar = (aviso?: string): void => {
    if (aviso) {
      props.onConcluida(aviso);
      return;
    }
    onRota({ tela: 'servidor', pessoaId: pessoa, vinculo: vinculoId }, 'push');
  };
  const comuns = {
    tipo,
    csrf: props.csrf,
    papel: props.papel,
    onFechar: fechar,
    onErro,
    onLimpar,
    onPendente,
    confirmarSaida,
  };
  const { recarregada } = rascunho;
  if (recarregada)
    return (
      <DtcAberta
        id={recarregada}
        {...comuns}
        focarTitulo
        etapaInicial={rascunho.etapaAtual.current}
        onEtapa={(etapa) => onRota(rotaDocumento(recarregada, etapa), 'replace')}
      />
    );
  if (!memoria && falha !== null) return <FalhaFichaDtc falha={falha} tentarDeNovo={tentarDeNovo} />;
  if (!memoria && !ficha) return <EstadoConteudo tipo="carregando" texto="Carregando ficha..." />;
  const escolhido = memoria
    ? { servidor: memoria, numeroVinculo: null }
    : ficha && servidorDaFicha(ficha, pessoa, vinculoId);
  if (!escolhido) return <ReabrirFichaDtc tipo={tipo} onRota={onRota} />;
  return (
    <AssistenteDtc
      key={`${vinculoId}-${tipo}`}
      {...comuns}
      servidor={escolhido.servidor}
      numeroVinculo={escolhido.numeroVinculo}
      previaInicial={null}
      rotuloFechar="Fechar"
      onSalvo={rascunho.onSalvo}
      onEtapa={rascunho.onEtapa}
      onRecarregar={rascunho.onRecarregar}
    />
  );
}
