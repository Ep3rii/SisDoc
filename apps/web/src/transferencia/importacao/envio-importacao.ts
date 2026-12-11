import type { TabelaCarga } from '@sisdoc/contratos';
import type { ItemResumo } from '../../compartilhado/dialogo-confirmacao';
import type { RespostaCarga } from '../../infraestrutura/importacao.api';
import { totais } from './nomes-importacao';

export type ModoEnvio = 'validar' | 'gravar';

/** Motivo do "Conferir arquivo" desabilitado, ao lado do botão (FR-032); nada durante o processamento. */
export function motivoDeConferir(
  enviando: boolean,
  arquivo: File | null,
  precisaTabela: boolean,
  tabela: TabelaCarga | '',
  xlsx: boolean,
): string | null {
  if (enviando) return null;
  if (!arquivo) return 'Escolha o arquivo.';
  if (precisaTabela && !tabela && !xlsx) return 'Escolha a planilha do arquivo.';
  return null;
}

/** Motivo do "Gravar importação" desabilitado; nenhum enquanto o motivo de conferir já explica o bloqueio. */
export function motivoDeGravar(
  enviando: boolean,
  motivoConferir: string | null,
  relatorio: RespostaCarga | null,
  gravado: boolean,
): string | null {
  if (enviando || motivoConferir) return null;
  if (!relatorio) return 'Confira o arquivo antes de gravar.';
  if (gravado) return 'Esta importação já foi gravada.';
  if (!relatorio.podeGravar) return 'A conferência impede a gravação; veja o relatório.';
  return null;
}

/** Parâmetros do envio, nesta ordem: modo, modoCarga, tabela, aba (só com tabela) e validacao (só ao gravar). */
export function consultaDoEnvio(
  modo: ModoEnvio,
  completa: boolean,
  tabela: TabelaCarga | '',
  abaArquivo: string,
  relatorio: RespostaCarga | null,
): URLSearchParams {
  const consulta = new URLSearchParams({ modo, modoCarga: completa ? 'completa' : 'incremental' });
  if (tabela) consulta.set('tabela', tabela);
  if (tabela && abaArquivo) consulta.set('aba', abaArquivo);
  if (modo === 'gravar' && relatorio) consulta.set('validacao', relatorio.hashPacote);
  return consulta;
}

export function resumoDaGravacao(arquivo: File, completa: boolean, relatorio: RespostaCarga): ItemResumo[] {
  const soma = totais(relatorio.contagens);
  return [
    ['Arquivo', arquivo.name],
    ['Modo', completa ? 'Conferir ausências' : 'Só o arquivo'],
    ['Incluir', soma.incluir],
    ['Alterar', soma.alterar],
    ['Não gravadas', soma.rejeitadas],
    ['Para conferir', soma.divergentes],
  ];
}
