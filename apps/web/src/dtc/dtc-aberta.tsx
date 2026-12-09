import {
  ROTULOS_DTC,
  type AcoesDocumento,
  type CamposFilaDocumento,
  type PreviaDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import type { EtapaDtc } from '../aplicacao/rotas';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';
import { AssistenteDtc } from './assistente-dtc';
import type { Papel } from './contexto';

/**
 * DTC salva (`#/dtcs/{id}?etapa=`; fatia 12): lê a prévia da API (documento e fonte com a prova) e abre o assistente
 * por etapas na etapa do endereço. "Recarregar a DTC" (depois de um conflito de edição) relê a revisão atual e remonta o
 * assistente, descartando só o que não foi salvo nesta aba, com o foco no título (o botão sai da tela). Desde a fatia 11, a DTC conferida e a encaminhada a quem não
 * é o autor abrem na tela de revisão (`revisao/revisao.tsx`).
 */
export function DtcAberta({
  id,
  tipo,
  csrf,
  papel,
  acoes,
  devolvida = false,
  emissaoItem = null,
  focarTitulo = false,
  etapaInicial,
  onEtapa,
  onFechar,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
}: {
  id: string;
  tipo: TipoDtc;
  csrf: string;
  papel: Papel;
  /** Flags do item da lista (matriz + regra de linha da API). Sem elas, o rascunho é do próprio usuário (cópia). */
  acoes?: AcoesDocumento;
  devolvida?: boolean;
  emissaoItem?: CamposFilaDocumento['emissao'];
  focarTitulo?: boolean;
  etapaInicial?: EtapaDtc;
  onEtapa?: (etapa: EtapaDtc) => void;
  onFechar: (aviso?: string) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
}) {
  const [previa, setPrevia] = useState<PreviaDtc | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let corrente = true;
    setFalha(null);
    api
      .previaDtc(id)
      .then((resultado) => {
        if (corrente) setPrevia(resultado);
      })
      .catch((erro: unknown) => {
        if (corrente) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      corrente = false;
    };
  }, [id, versao, onErro]);

  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível abrir a DTC."
        detalhe={falha}
        onTentarDeNovo={() => {
          onLimpar();
          setVersao((atual) => atual + 1);
        }}
      />
    );
  if (!previa || previa.documento.id !== id) return <EstadoConteudo tipo="carregando" texto="Carregando a DTC..." />;
  const documento = previa.documento;
  if (documento.tipo !== tipo) return <p className="aviso erro">Este documento não é uma {ROTULOS_DTC[tipo]}.</p>;
  return (
    <AssistenteDtc
      key={`${id}-${versao}`}
      tipo={tipo}
      previaInicial={previa}
      numeroVinculo={documento.numeroVinculo}
      servidor={{
        pessoaId: documento.pessoaId,
        vinculoId: documento.vinculoId,
        nome: documento.nome,
        matricula: documento.matricula,
      }}
      csrf={csrf}
      papel={papel}
      {...(acoes ? { acoes } : {})}
      devolvida={devolvida}
      emissaoItem={emissaoItem}
      {...(etapaInicial ? { etapaInicial } : {})}
      focarTitulo={focarTitulo || versao > 0}
      rotuloFechar="Voltar à lista"
      {...(onEtapa ? { onEtapa } : {})}
      onFechar={onFechar}
      onRecarregar={() => {
        onLimpar();
        setPrevia(null);
        setVersao((atual) => atual + 1);
      }}
      onErro={onErro}
      onLimpar={onLimpar}
      onPendente={onPendente}
      confirmarSaida={confirmarSaida}
    />
  );
}
