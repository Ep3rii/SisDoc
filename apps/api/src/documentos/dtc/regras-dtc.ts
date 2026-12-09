import { conteudoDtcSchema, type AcoesDocumento, type ConteudoDtc } from '@sisdoc/contratos';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { perfilPermiteAcao } from '../../seguranca/permissoes';
import type { Mudanca } from '../contexto-dof';
import type { LinhaDtc } from './linha-dtc';

/** Ordena períodos por início e anos por ano, para que a ordem gravada coincida com a do cálculo. */
export function normalizarConteudoDtc(conteudo: ConteudoDtc): ConteudoDtc {
  return conteudoDtcSchema.parse({
    periodos: [...conteudo.periodos]
      .sort((a, b) => a.inicio.localeCompare(b.inicio))
      .map((periodo) => ({ ...periodo, anos: [...periodo.anos].sort((a, b) => a.ano - b.ano) })),
    cargos: conteudo.cargos,
    inss: conteudo.inss,
    processo: conteudo.processo,
    confirmarInicioAjustado: conteudo.confirmarInicioAjustado,
    ...(conteudo.ajustesCadastro ? { ajustesCadastro: conteudo.ajustesCadastro } : {}),
  });
}

const CAMPOS_AUDITADOS_DTC: Array<keyof ConteudoDtc> = [
  'periodos',
  'cargos',
  'inss',
  'processo',
  'confirmarInicioAjustado',
  'ajustesCadastro',
];

/** Identifica grupos efetivamente alterados para auditar valores anteriores e novos cifrados. */
export function mudancasConteudoDtc(anterior: ConteudoDtc | null, novo: ConteudoDtc): Mudanca[] {
  const resultado: Mudanca[] = [];
  for (const campo of CAMPOS_AUDITADOS_DTC) {
    const valorAnterior = anterior?.[campo] ?? null;
    const valorNovo = novo[campo] ?? null;
    if (JSON.stringify(valorAnterior) !== JSON.stringify(valorNovo)) {
      resultado.push({ campo: `dtc.${campo}`, anterior: valorAnterior, novo: valorNovo });
    }
  }
  return resultado;
}

/**
 * Ações por item (matriz e regra de linha, contracts/listas-documentos.md §2). Sem encaminhamento: rascunho do
 * autor (o coordenador também confere), conferida de qualquer coordenador. Com encaminhamento aberto (fatia 3):
 * só o destinatário confere ou devolve; no rascunho, o autor só retira o encaminhamento; conferida, o autor também
 * emite, como na DOF (decisão de 29/11/2026).
 */
export function acoesDtc(
  sessao: SessaoAutenticada,
  linha: { status: 'rascunho' | 'conferido'; criado_por: string; destinatario_id: string | null },
): AcoesDocumento {
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]): boolean =>
    perfilPermiteAcao(sessao.usuario.papel, acao);
  const autor = linha.criado_por === sessao.usuario.id;
  const encaminhada = linha.destinatario_id !== null;
  const destinatario = linha.destinatario_id === sessao.usuario.id;
  if (linha.status === 'conferido') {
    const livre = !encaminhada || destinatario;
    return {
      editar: false,
      conferir: false,
      retirarEncaminhamento: false,
      devolver: pode('receber_encaminhamento') && livre,
      emitir: pode('emitir') && (livre || autor),
    };
  }
  if (encaminhada) {
    return {
      editar: false,
      conferir: pode('conferir') && destinatario,
      devolver: pode('receber_encaminhamento') && destinatario && !autor,
      emitir: pode('emitir') && destinatario && !autor,
      retirarEncaminhamento: pode('editar_rascunho') && autor,
    };
  }
  return {
    editar: pode('editar_rascunho'),
    conferir: pode('conferir') && (autor || sessao.usuario.papel === 'coordenador'),
    devolver: false,
    emitir: pode('emitir') && autor,
    retirarEncaminhamento: false,
  };
}

/**
 * Regra do encaminhamento aberto para conferir, devolver e emitir a DTC (fatia 3): o destinatário segue; o autor
 * recebe 409 (retira antes) ao conferir e na emissão direta do rascunho, mas emite a DTC já conferida pelo
 * destinatário (decisão de 29/11/2026); qualquer outro usuário não encontra o documento (404), como na DOF.
 */
export function regraEncaminhamento(sessao: SessaoAutenticada, linha: LinhaDtc): 'livre' | 'autor' | 'outro' {
  if (!linha.encaminhamento_id || linha.destinatario_id === sessao.usuario.id) return 'livre';
  return linha.criado_por === sessao.usuario.id ? 'autor' : 'outro';
}
