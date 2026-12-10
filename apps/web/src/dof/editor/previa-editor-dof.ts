import {
  aplicarAjustesCadastro,
  type AjustesCadastro,
  type BlocoRascunhoDof,
  type DadosFontePreviaDof,
  type RascunhoDof,
  type ReferenciaServidor,
} from '@sisdoc/contratos';
import { nivelDof } from '@sisdoc/calculo';
import { renderizarPreviaDof } from '@sisdoc/templates';
import { retrato } from './comparacao-dof';
import type { PreviaLocal } from './tipos-editor-dof';

/** Dados do servidor que a prévia mostra (a prova da fonte só existe depois de gravado). */
export type FonteCadastroDof = Omit<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'>;
type FonteMinimaDof = { nome: string; matricula: string; admissao: string | null };

export type FontesPreviaDof = {
  fonteReferencia: FonteCadastroDof | FonteMinimaDof;
  fonteEdicao: FonteCadastroDof | FonteMinimaDof;
  fonteCompleta: FonteCadastroDof | null;
};

export type PreviaNaTelaDof = {
  processoEfetivo: string | null;
  mascaras: RascunhoDof['mascarasProcesso'] | null;
  html: string | null;
  conteudoPrevia: string | null;
  revisouPrevia: boolean;
};

export type EntradaFontesDof = {
  referencia: ReferenciaServidor | null;
  rascunho: RascunhoDof | null;
  referenciaLidaEm: string | null;
  nome: string;
  matricula: string;
  admissao: string | null;
  ajustesCadastro: AjustesCadastro;
};

export type EntradaPreviaDof = Pick<FontesPreviaDof, 'fonteEdicao' | 'fonteCompleta'> & {
  previaLocal: PreviaLocal;
  rascunho: RascunhoDof | null;
  blocos: BlocoRascunhoDof[];
  processo: string;
  removerProcesso: boolean;
  previaRevisada: string | null;
};

/** Fonte cadastral lida, com e sem os ajustes do cadastro; sem a leitura, só nome, matrícula e admissão. */
export function fontesDaPrevia(entrada: EntradaFontesDof): FontesPreviaDof {
  const { referencia } = entrada;
  const fonteCadastro: FonteCadastroDof | null = referencia
    ? {
        ...referencia.cadastro,
        consultadoEm: entrada.rascunho?.atualizadoEm ?? entrada.referenciaLidaEm ?? new Date().toISOString(),
        nivel: nivelDof(referencia.cadastro.referencia ?? '').nivel || null,
        avisoNivel: null,
      }
    : null;
  const fonteReferencia = fonteCadastro ?? {
    nome: entrada.nome,
    matricula: entrada.matricula,
    admissao: entrada.admissao,
  };
  const fonteEdicao = aplicarAjustesCadastro(fonteReferencia, entrada.ajustesCadastro);
  const fonteCompleta = fonteCadastro ? aplicarAjustesCadastro(fonteCadastro, entrada.ajustesCadastro) : null;
  if (fonteCompleta) {
    const nivel = nivelDof(fonteCompleta.referencia ?? '');
    fonteCompleta.nivel = nivel.nivel || null;
    fonteCompleta.avisoNivel = nivel.avisos.join(' ') || null;
  }
  return { fonteReferencia, fonteEdicao, fonteCompleta };
}

/** Prévia montada no navegador com o que está na tela, inclusive o que ainda não foi salvo. */
export function previaNaTela(entrada: EntradaPreviaDof): PreviaNaTelaDof {
  const { fonteEdicao, fonteCompleta, blocos, rascunho } = entrada;
  const processoEfetivo = entrada.removerProcesso ? null : entrada.processo.trim().toUpperCase() || null;
  const mascaras = rascunho?.mascarasProcesso ?? null;
  const resultadoPrevia = entrada.previaLocal.resultado;
  const html = resultadoPrevia
    ? renderizarPreviaDof({
        nome: fonteEdicao.nome,
        matricula: fonteEdicao.matricula,
        revisao: rascunho?.revisao ?? 1,
        resultado: resultadoPrevia,
        blocos,
        processo: processoEfetivo,
        ...(fonteCompleta ? { fonte: fonteCompleta } : {}),
      })
    : null;
  /**
   * Conteúdo que a prévia mostra (totais, textos, processo e dados do servidor com os ajustes), sem o número da revisão
   * e o horário da consulta: salvar exatamente o que foi revisado não desfaz a marcação; qualquer mudança de conteúdo,
   * sim.
   */
  const conteudoPrevia =
    html !== null
      ? retrato({
          resultado: resultadoPrevia,
          blocos,
          processo: processoEfetivo,
          nome: fonteEdicao.nome,
          matricula: fonteEdicao.matricula,
          fonte: fonteCompleta ? { ...fonteCompleta, consultadoEm: null } : null,
        })
      : null;
  const revisouPrevia = conteudoPrevia !== null && entrada.previaRevisada === conteudoPrevia;
  return { processoEfetivo, mascaras, html, conteudoPrevia, revisouPrevia };
}
