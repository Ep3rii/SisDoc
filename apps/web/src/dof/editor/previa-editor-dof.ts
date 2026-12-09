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
export function fontesDaPrevia(f: EntradaFontesDof): FontesPreviaDof {
  const { referencia } = f;
  const fonteCadastro: FonteCadastroDof | null = referencia
    ? {
        ...referencia.cadastro,
        consultadoEm: f.rascunho?.atualizadoEm ?? f.referenciaLidaEm ?? new Date().toISOString(),
        nivel: nivelDof(referencia.cadastro.referencia ?? '').nivel || null,
        avisoNivel: null,
      }
    : null;
  const fonteReferencia = fonteCadastro ?? { nome: f.nome, matricula: f.matricula, admissao: f.admissao };
  const fonteEdicao = aplicarAjustesCadastro(fonteReferencia, f.ajustesCadastro);
  const fonteCompleta = fonteCadastro ? aplicarAjustesCadastro(fonteCadastro, f.ajustesCadastro) : null;
  if (fonteCompleta) {
    const nivel = nivelDof(fonteCompleta.referencia ?? '');
    fonteCompleta.nivel = nivel.nivel || null;
    fonteCompleta.avisoNivel = nivel.avisos.join(' ') || null;
  }
  return { fonteReferencia, fonteEdicao, fonteCompleta };
}

/** Prévia montada no navegador com o que está na tela, inclusive o que ainda não foi salvo. */
export function previaNaTela(p: EntradaPreviaDof): PreviaNaTelaDof {
  const { fonteEdicao, fonteCompleta, blocos, rascunho } = p;
  const processoEfetivo = p.removerProcesso ? null : p.processo.trim().toUpperCase() || null;
  const mascaras = rascunho?.mascarasProcesso ?? null;
  const resultadoPrevia = p.previaLocal.resultado;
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
  const revisouPrevia = conteudoPrevia !== null && p.previaRevisada === conteudoPrevia;
  return { processoEfetivo, mascaras, html, conteudoPrevia, revisouPrevia };
}
