import { ROTULOS_DTC, type FichaServidor, type Papel, type TipoDtc } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import type { EtapaDtc, Rota } from '../aplicacao/rotas';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';
import { AssistenteDtc } from './assistente-dtc';
import { DtcAberta } from './dtc-aberta';
import type { Servidor } from './contexto';

/**
 * DTC nova (`#/dtcs/nova?vinculo={id}&tipo={TIPO}`; fatia 12; US4 cena 2): aberta pela ficha com o tipo escolhido em
 * "Nova DTC ▾", direto na etapa Dados, sem busca nem filtro escondido. A API só cria o rascunho no primeiro salvamento;
 * aí o endereço vira `#/dtcs/{id}` por replaceState, sem remontar o assistente. O servidor vem da memória da ficha
 * aberta ou, no F5, do history.state (só o UUID da pessoa); sem vínculo ou sem tipo, a tela pede a ficha de novo.
 * Depois do primeiro salvamento, "Recarregar a DTC" (conflito de edição) abre a revisão atual como DTC salva.
 */
export function NovaDtc({
  pessoaId,
  servidor,
  vinculoId,
  tipo,
  csrf,
  papel,
  onRota,
  onConcluida,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
}: {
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
}) {
  const memoria = servidor && servidor.vinculoId === vinculoId ? servidor : null;
  const [ficha, setFicha] = useState<FichaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  /** Id do rascunho depois do primeiro salvamento: a etapa passa a ir para o endereço do documento. */
  const salvo = useRef<string | null>(null);
  /** Etapa aberta no assistente: "Recarregar a DTC" reabre nela. */
  const etapaAtual = useRef<EtapaDtc>('dados');
  /** DTC já salva relida depois de um conflito de edição (o id é o do primeiro salvamento). */
  const [recarregada, setRecarregada] = useState<string | null>(null);
  const pessoa = memoria?.pessoaId ?? pessoaId;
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

  const reabrir = (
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
  if (!vinculoId || !tipo || !pessoa) return reabrir;
  const fechar = (aviso?: string) => {
    if (aviso) {
      onConcluida(aviso);
      return;
    }
    onRota({ tela: 'servidor', pessoaId: pessoa, vinculo: vinculoId }, 'push');
  };
  const rotaDocumento = (id: string, etapa: EtapaDtc): Rota => ({
    tela: 'documento',
    grupo: 'DTC',
    id,
    ...(etapa !== 'dados' ? { etapa } : {}),
  });
  if (recarregada)
    return (
      <DtcAberta
        id={recarregada}
        tipo={tipo}
        csrf={csrf}
        papel={papel}
        focarTitulo
        etapaInicial={etapaAtual.current}
        onEtapa={(etapa) => onRota(rotaDocumento(recarregada, etapa), 'replace')}
        onFechar={fechar}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
        confirmarSaida={confirmarSaida}
      />
    );
  let escolhido: Servidor | null = memoria;
  let numeroVinculo: number | null = null;
  if (!escolhido) {
    if (falha !== null)
      return (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível abrir a ficha do servidor."
          detalhe={falha}
          onTentarDeNovo={() => {
            onLimpar();
            setVersao((atual) => atual + 1);
          }}
        />
      );
    if (!ficha) return <EstadoConteudo tipo="carregando" texto="Carregando ficha..." />;
    const matricula = ficha.matriculas.find((item) => item.vinculos.some((vinculo) => vinculo.id === vinculoId));
    const vinculo = matricula?.vinculos.find((item) => item.id === vinculoId);
    if (!matricula || !vinculo) return reabrir;
    escolhido = { pessoaId: pessoa, vinculoId, nome: ficha.pessoa.nome, matricula: matricula.matricula };
    numeroVinculo = vinculo.numeroVinculo;
  }
  return (
    <AssistenteDtc
      key={`${vinculoId}-${tipo}`}
      tipo={tipo}
      servidor={escolhido}
      numeroVinculo={numeroVinculo}
      previaInicial={null}
      csrf={csrf}
      papel={papel}
      rotuloFechar="Fechar"
      onSalvo={(documento, etapa) => {
        etapaAtual.current = etapa;
        if (salvo.current === documento.id) return;
        salvo.current = documento.id;
        onRota(rotaDocumento(documento.id, etapa), 'replace');
      }}
      onEtapa={(etapa) => {
        etapaAtual.current = etapa;
        if (salvo.current) onRota(rotaDocumento(salvo.current, etapa), 'replace');
      }}
      onFechar={fechar}
      onRecarregar={() => {
        if (salvo.current) {
          onLimpar();
          setRecarregada(salvo.current);
        }
      }}
      onErro={onErro}
      onLimpar={onLimpar}
      onPendente={onPendente}
      confirmarSaida={confirmarSaida}
    />
  );
}
