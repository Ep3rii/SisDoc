import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import type { CamposFilaDocumento, MotivoInelegibilidade } from '@sisdoc/contratos';
import { TEMPLATES_OFICIAIS } from '@sisdoc/templates';

/**
 * Fatos de cada item das filas (fatia 5; contracts/listas-documentos.md §1-§2), lidos sem decifrar nada:
 * só identificadores, nomes de usuários, datas e revisões. O motivo da devolução nunca entra aqui (FR-021).
 */

/**
 * Última devolução do documento `d` (quem e quando), pela mesma regra de `consultaRetornosDocumentos`: o
 * encaminhamento encerrado por quem não encaminhou e as devoluções de DOF e DTC conferidas. No empate (a
 * devolução da conferida encerra também o encaminhamento), vale a da conferida, como na leitura do motivo.
 */
export const lateralUltimaDevolucao = `LEFT JOIN LATERAL (
  SELECT u.nome AS devolvido_por_nome, r.em AS devolvido_em FROM (
    SELECT e.id, e.recolhido_por AS por, e.recolhido_em AS em, 0 AS prioridade FROM documentos.encaminhamento_dof e
      WHERE e.documento_id = d.id AND e.recolhido_em IS NOT NULL AND e.recolhido_por <> e.encaminhado_por
    UNION ALL SELECT v.id, v.devolvido_por, v.devolvido_em, 1 FROM documentos.devolucao_conferido_dof v WHERE v.documento_id = d.id
    UNION ALL SELECT v.id, v.devolvido_por, v.devolvido_em, 1 FROM documentos.devolucao_conferido_dtc v WHERE v.documento_id = d.id
  ) r JOIN seguranca.usuario u ON u.id = r.por
  ORDER BY r.em DESC, r.prioridade DESC, r.id DESC LIMIT 1
) devolucao ON true`;

/**
 * Aprovação formal vigente do modelo do tipo para a regra do documento `d` (mesma condição da emissão:
 * consultarAprovacaoDof em emissao-dof-gravacao.ts e consultarAprovacaoDtc em dtc/emissao-conferida-dtc.ts) e regra
 * vigente; `$templates` é o JSON de TEMPLATES_OFICIAIS e `$regra`, o da regra.
 */
export function colunasModelo(templates: string, codigo: string, versao: string, configuracao: string): string {
  return `EXISTS (SELECT 1 FROM documentos.template_versao t
      JOIN documentos.aprovacao_modelo a ON a.template_versao_id = t.id AND a.tipo = d.tipo AND a.regra_versao_id = d.regra_versao_id
      WHERE t.tipo = d.tipo AND t.versao = (${templates}::jsonb ->> d.tipo)) AS modelo_aprovado,
    EXISTS (SELECT 1 FROM documentos.regra_versao rv WHERE rv.id = d.regra_versao_id
      AND rv.codigo = ${codigo} AND rv.versao = ${versao} AND rv.configuracao = ${configuracao}::jsonb) AS regra_atual,
    (d.processo_cifrado IS NULL) AS processo_ausente`;
}

/** Valores dos parâmetros de `colunasModelo`, na ordem: templates, código, versão e configuração da regra. */
export const parametrosModelo = (): [string, string, string, string] => [
  JSON.stringify(TEMPLATES_OFICIAIS),
  REGRAS_PLANILHA.codigo,
  REGRAS_PLANILHA.versao,
  JSON.stringify(REGRAS_PLANILHA),
];

const iso = (valor: Date | string | null): string | null => (valor === null ? null : new Date(valor).toISOString());

/** Linha lida pelas consultas das filas; datas chegam como Date (GET /dtc) ou texto ISO (JSON da lista). */
export type FatosFila = {
  situacao: 'rascunhos' | 'encaminhadas' | 'devolvidas' | 'conferidas';
  criado_por: string;
  destinatario_id: string | null;
  destinatario_nome: string | null;
  encaminhado_em: Date | string | null;
  devolvido_por_nome: string | null;
  devolvido_em: Date | string | null;
  conferido_por: string | null;
  conferido_por_nome: string | null;
  conferido_em: Date | string | null;
  fonte_alterada: boolean | null;
  modelo_aprovado: boolean;
  regra_atual: boolean;
  processo_ausente: boolean;
};

/**
 * Elegibilidade da emissão, calculada na leitura (FR-017, FR-018): presente nos conferidos e nos itens que a
 * sessão emitiria (ou só não emite por causa do encaminhamento aberto). Ordem dos motivos: a fonte mudou depois
 * da conferência ("Dados mudaram: devolver"), o encaminhamento aberto, o modelo sem aprovação formal e, por
 * fim, pendências conhecidas sem decifrar o conteúdo (regra não vigente ou processo ausente). No rascunho,
 * `elegivel` quer dizer "sem impedimento conhecido": as pendências do conteúdo aparecem na revisão.
 */
export function emissaoDoItem(
  fatos: FatosFila,
  sessao: { usuarioId: string; podeEmitirPerfil: boolean },
  podeEmitir: boolean,
): CamposFilaDocumento['emissao'] {
  const conferida = fatos.situacao === 'conferidas';
  const autor = fatos.criado_por === sessao.usuarioId;
  const encaminhadaAOutro = fatos.destinatario_id !== null && fatos.destinatario_id !== sessao.usuarioId;
  const presoAoEncaminhamento = !podeEmitir && sessao.podeEmitirPerfil && encaminhadaAOutro && (autor || conferida);
  if (!conferida && !podeEmitir && !presoAoEncaminhamento) return null;
  let motivo: MotivoInelegibilidade | null = null;
  if (conferida && fatos.fonte_alterada) motivo = 'dados_mudaram';
  else if (presoAoEncaminhamento) motivo = 'encaminhamento_aberto';
  else if (!fatos.modelo_aprovado) motivo = 'modelo_sem_aprovacao';
  else if (!fatos.regra_atual || fatos.processo_ausente) motivo = 'pendencias';
  return { elegivel: motivo === null, motivo };
}

/** Campos da fatia 5 de um item; `devolucao` só na aba Devolvidas, sem o motivo. */
export function camposDaFila(
  fatos: FatosFila,
  sessao: { usuarioId: string; podeEmitirPerfil: boolean },
  podeEmitir: boolean,
): CamposFilaDocumento {
  const encaminhadoEm = iso(fatos.encaminhado_em);
  const devolvidoEm = iso(fatos.devolvido_em);
  const conferidoEm = iso(fatos.conferido_em);
  return {
    encaminhamento:
      fatos.destinatario_id && fatos.destinatario_nome && encaminhadoEm
        ? { destinatarioNome: fatos.destinatario_nome, encaminhadoEm }
        : null,
    devolucao:
      fatos.situacao === 'devolvidas' && fatos.devolvido_por_nome && devolvidoEm
        ? { devolvidoPorNome: fatos.devolvido_por_nome, devolvidoEm }
        : null,
    conferencia:
      fatos.situacao === 'conferidas' && fatos.conferido_por && fatos.conferido_por_nome && conferidoEm
        ? {
            conferidoPorNome: fatos.conferido_por_nome,
            conferidoEm,
            peloAutor: fatos.conferido_por === fatos.criado_por,
          }
        : null,
    emissao: emissaoDoItem(fatos, sessao, podeEmitir),
  };
}
