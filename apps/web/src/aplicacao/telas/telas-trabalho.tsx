import type { Papel } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { Inicio } from '../../inicio/inicio';
import { filaDoHistorico, uuidDoHistorico } from '../historico';
import type { Rota } from '../rotas';
import type { Aplicacao } from '../tipos-aplicacao';
import { Emitidos, ListaDocumentosTela, NovaDof, NovaDtc, Servidores } from './telas-preguicosas';

/** O que toda tela da rota recebe: a aplicação, o perfil, o token e a rota exibida já estreitada. */
export type PropsTela<T extends Rota['tela']> = {
  aplicacao: Aplicacao;
  usuarioId: string;
  papel: Papel;
  csrf: string;
  rota: Extract<Rota, { tela: T }>;
};

/** Início, resultados da busca e ficha do servidor: uma tela só (chave `cadastro`). */
export function TelaCadastro({
  aplicacao,
  usuarioId,
  papel,
  csrf,
  rota,
}: PropsTela<'inicio' | 'servidores' | 'servidor'>): JSX.Element {
  const { podeSalvar, tratarErro } = aplicacao;
  return (
    <Servidores
      csrf={csrf}
      podeSalvar={podeSalvar}
      rota={rota}
      versaoBusca={aplicacao.versaoBusca}
      inicio={
        <Inicio
          papel={papel}
          usuarioId={usuarioId}
          pendencias={aplicacao.pendenciasInicio}
          onAbrirContagem={aplicacao.abrirContagem}
          onAbrirRecente={aplicacao.abrirRecente}
          onIr={aplicacao.navegar}
          onTentarDeNovo={aplicacao.tentarDeNovoPendencias}
          onErro={tratarErro}
        />
      }
      onRota={aplicacao.aoRota}
      onBuscar={aplicacao.buscarServidor}
      onNovaDtc={aplicacao.novaDtc}
      onCalcularDof={aplicacao.calcularDof}
      onAbrirDocumento={aplicacao.abrirDocumentoDaFicha}
      {...(podeSalvar ? { onAbrirCopia: aplicacao.abrirCopiaDaFicha } : {})}
      onErro={tratarErro}
      onLimpar={aplicacao.limparMensagens}
      onPendente={aplicacao.registrarPendencia}
      confirmarSaida={aplicacao.confirmarSaida}
    />
  );
}

export function TelaNova({ aplicacao, papel, csrf, rota }: PropsTela<'nova'>): JSX.Element {
  const { servidorDtc } = aplicacao;
  if (rota.grupo === 'DOF')
    return (
      <NovaDof
        pessoaId={aplicacao.pessoaNovaDof ?? uuidDoHistorico('pessoaNova') ?? null}
        vinculoId={rota.vinculo ?? null}
        csrf={csrf}
        papel={papel}
        onRota={aplicacao.aoRota}
        onErro={aplicacao.tratarErro}
        onLimpar={aplicacao.limparMensagens}
        onPendente={aplicacao.registrarPendencia}
        confirmarSaida={aplicacao.confirmarSaida}
      />
    );
  // Fatia 12 (US4 cena 2): a DTC nova abre pela ficha, com o tipo e o vínculo, direto no assistente por etapas.
  return (
    <NovaDtc
      pessoaId={servidorDtc?.pessoaId ?? uuidDoHistorico('pessoaNova') ?? null}
      servidor={servidorDtc ?? null}
      vinculoId={rota.vinculo ?? null}
      tipo={rota.tipo ?? null}
      csrf={csrf}
      papel={papel}
      onRota={aplicacao.aoRota}
      onConcluida={aplicacao.concluirDtc}
      onErro={aplicacao.tratarErro}
      onLimpar={aplicacao.limparMensagens}
      onPendente={aplicacao.registrarPendencia}
      confirmarSaida={aplicacao.confirmarSaida}
    />
  );
}

/** Lista do grupo, com o documento, a revisão ou a fila de emissão abertos dela na mesma tela. */
export function TelaListaDocumentos({
  aplicacao,
  papel,
  csrf,
  rota,
}: PropsTela<'lista' | 'documento' | 'revisao' | 'lote'>): JSX.Element {
  const { baseLista, dicaDocumento, documentoInicial } = aplicacao;
  const grupo = rota.grupo;
  const documento =
    rota.tela === 'documento'
      ? { id: rota.id, ...(rota.etapa ? { etapa: rota.etapa } : {}) }
      : rota.tela === 'revisao'
        ? { id: rota.id, revisao: true }
        : undefined;
  return (
    <ListaDocumentosTela
      grupo={grupo}
      aba={baseLista.aba}
      {...(grupo === 'DTC' && baseLista.tipo ? { tipo: baseLista.tipo } : {})}
      csrf={csrf}
      papel={papel}
      {...(documento ? { documento } : {})}
      {...(rota.tela === 'lote' ? { fila: filaDoHistorico() } : {})}
      {...(dicaDocumento ? { dica: dicaDocumento } : {})}
      {...(documentoInicial ? { documentoInicial } : {})}
      onRota={aplicacao.aoRota}
      onBuscarServidor={() => aplicacao.navegar({ tela: 'inicio' })}
      onErro={aplicacao.tratarErro}
      onLimpar={aplicacao.limparMensagens}
      onPendente={aplicacao.registrarPendencia}
      confirmarSaida={aplicacao.confirmarSaida}
    />
  );
}

export function TelaEmitidos({ aplicacao, papel, csrf, rota }: PropsTela<'emitidos'>): JSX.Element {
  return (
    <Emitidos
      csrf={csrf}
      papel={papel}
      filtros={rota.filtros}
      onFiltros={(filtros) => aplicacao.aplicar({ tela: 'emitidos', filtros }, 'replace')}
      onErro={aplicacao.tratarErro}
      onLimpar={aplicacao.limparMensagens}
      onPendente={aplicacao.registrarPendencia}
      confirmarSaida={aplicacao.confirmarSaida}
      {...(aplicacao.podeSalvar ? { onAbrirCopia: aplicacao.abrirCopia } : {})}
    />
  );
}
