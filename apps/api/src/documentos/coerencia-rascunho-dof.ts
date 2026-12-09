import { nivelDof } from '@sisdoc/calculo';
import {
  aplicarAjustesCadastro,
  dadosFontePreviaDofSchema,
  type DadosFontePreviaDof,
  type RascunhoDof,
  type ResultadoCalculoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import type { z } from 'zod';
import type { confirmacaoInicioProtegidaSchema, LinhaEncaminhamento, LinhaRascunho } from './contexto-dof';
import type { LinhaFonteDof } from './sql-consulta-dof';

type ConfirmacaoInicio = z.infer<typeof confirmacaoInicioProtegidaSchema>;

/** A entrada cifrada tem de ser da mesma pessoa e do mesmo vínculo da linha do documento. */
export function validarIdentidadeRascunhoDof(linha: LinhaRascunho, entrada: SolicitarCalculoDof): void {
  if (entrada.pessoaId !== linha.pessoa_id || entrada.vinculoId !== linha.vinculo_id) {
    throw new Error('Identidade do rascunho é inconsistente.');
  }
}

/** O resultado guardado tem de ser da regra gravada e do período pedido (início efetivo nunca antes da admissão). */
export function validarRegraEPeriodoRascunhoDof(
  linha: LinhaRascunho,
  entrada: SolicitarCalculoDof,
  resultado: ResultadoCalculoDof,
): void {
  if (resultado.regra.codigo !== linha.regra_codigo || resultado.regra.versao !== linha.regra_versao) {
    throw new Error('Versão de regra do rascunho é inconsistente.');
  }
  const inicioEfetivo = entrada.inicio < resultado.admissaoConsiderada ? resultado.admissaoConsiderada : entrada.inicio;
  if (
    resultado.periodo.inicioInformado !== entrada.inicio ||
    resultado.periodo.inicioEfetivo !== inicioEfetivo ||
    resultado.periodo.fim !== entrada.fim
  ) {
    throw new Error('Período calculado do rascunho é inconsistente.');
  }
}

/** Só o autor do rascunho ou um admin confirmam o início ajustado. */
export function validarConfirmacaoInicio(linha: LinhaRascunho, confirmacao: ConfirmacaoInicio | null): void {
  if (confirmacao && confirmacao.confirmadoPor !== linha.criado_por && confirmacao.perfilConfirmante !== 'admin') {
    throw new Error('Autor da confirmação do início é inconsistente.');
  }
}

/** A confirmação vale só para o mesmo início e a mesma admissão, que ainda é a do cadastro. */
export function inicioAjustadoConfirmado(
  linha: LinhaRascunho,
  entrada: SolicitarCalculoDof,
  resultado: ResultadoCalculoDof,
  confirmacao: ConfirmacaoInicio | null,
): boolean {
  return Boolean(
    confirmacao &&
    entrada.inicio < resultado.admissaoConsiderada &&
    confirmacao.inicio === entrada.inicio &&
    confirmacao.admissao === resultado.admissaoConsiderada &&
    linha.admissao === confirmacao.admissao,
  );
}

export function encaminhamentoApresentado(
  encaminhamento: LinhaEncaminhamento | undefined,
): RascunhoDof['encaminhamento'] {
  return encaminhamento
    ? {
        destinatarioId: encaminhamento.destinatario_id,
        destinatarioNome: encaminhamento.destinatario_nome,
        destinatarioDisponivel: encaminhamento.destinatario_disponivel,
        encaminhadoEm: encaminhamento.encaminhado_em.toISOString(),
      }
    : null;
}

/** Fonte da prévia com os ajustes de cadastro aplicados; o nível sai da referência ajustada, se houver. */
export function montarFonteDof(
  atual: LinhaRascunho,
  origem: LinhaFonteDof,
  identidade: { cpf: string; nomeMae: string | null },
  entrada: SolicitarCalculoDof,
  assinarFonte: () => string,
): ReturnType<typeof dadosFontePreviaDofSchema.safeParse> {
  const referencia =
    entrada.ajustesCadastro && 'referencia' in entrada.ajustesCadastro
      ? entrada.ajustesCadastro.referencia
      : origem.referencia;
  const nivel = nivelDof(referencia ?? '');
  const fonte: DadosFontePreviaDof = {
    documentoId: atual.id,
    revisao: atual.revisao,
    provaFonte: assinarFonte(),
    consultadoEm: origem.consultado_em.toISOString(),
    nome: atual.nome,
    matricula: atual.matricula,
    cpf: identidade.cpf,
    nascimento: origem.nascimento,
    nomeMae: identidade.nomeMae,
    regimeJuridico: origem.regime_juridico,
    cargo: origem.cargo,
    nivel: nivel.nivel || null,
    avisoNivel: nivel.avisos.join(' ') || null,
    referencia: origem.referencia,
    orgao: origem.orgao_nome,
    admissao: atual.admissao,
    numeroVinculo: origem.numero_vinculo,
    situacao: origem.situacao,
  };
  return dadosFontePreviaDofSchema.safeParse(aplicarAjustesCadastro(fonte, entrada.ajustesCadastro));
}
