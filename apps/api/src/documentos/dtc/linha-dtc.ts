import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import type { FonteDtc, TipoDtc } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import type { PeriodoFonteDtc } from './revisao-fonte-dtc';

export const TIPOS_DTC: readonly TipoDtc[] = ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'];

export type LinhaDtc = {
  id: string;
  tipo: TipoDtc;
  pessoa_id: string;
  vinculo_id: string;
  criado_por: string;
  autor_nome: string;
  nome: string;
  matricula: string;
  numero_vinculo: number;
  admissao: string | null;
  status: 'rascunho' | 'conferido';
  revisao: number;
  criado_em: Date;
  atualizado_em: Date;
  entrada_cifrada: Buffer;
  resultado_calculo_cifrado: Buffer | null;
  processo_cifrado: Buffer | null;
  conferido_por_nome: string | null;
  conferido_em: Date | null;
  regra_codigo: string;
  regra_versao: string;
  regra_atual: boolean;
  /** Encaminhamento ativo (documentos.encaminhamento_dof, fatia 3), ou null em todos os campos. */
  encaminhamento_id: string | null;
  encaminhado_por: string | null;
  encaminhado_em: Date | null;
  destinatario_id: string | null;
  destinatario_nome: string | null;
  destinatario_disponivel: boolean | null;
};

export type RevisoesFonte = { pessoa_revisao: string; vinculo_revisao: string; periodos: PeriodoFonteDtc[] };

export type LeituraFonte =
  { fonte: FonteDtc; fonteSelecionadaAlterada: boolean | null } | { erro: 'identidade' | 'fonte' };

export type OpcoesLinhaDtc = {
  estados: Array<'rascunho' | 'conferido'>;
  bloquear?: 'leitura' | 'alteracao';
  somenteAutor?: boolean;
  compartilharRascunho?: boolean;
};

/** Decifra JSON com contexto de tabela, registro e campo, impedindo troca de ciphertext. */
export function lerJsonDocumento(
  protetor: ProtetorDados,
  tabela: string,
  id: string,
  campo: string,
  valor: Buffer,
): unknown {
  return JSON.parse(
    protetor
      .decifrar(valor, {
        schema: 'documentos',
        tabela,
        registroId: id,
        campo,
      })
      .toString('utf8'),
  );
}

/**
 * Leitura e alteração separadas (fatia 2, R1): na alteração o admin não tem acesso de terceiros, nem pela edição
 * compartilhada do rascunho; na leitura, consulta todos.
 */
export function acessoDaSessao(
  sessao: SessaoAutenticada,
  opcoes: OpcoesLinhaDtc,
): { acessoTerceiros: boolean; compartilhar: boolean } {
  const alteracaoAdmin = sessao.usuario.papel === 'admin' && opcoes.bloquear === 'alteracao';
  const acessoTerceiros =
    (sessao.usuario.papel === 'admin' && !alteracaoAdmin) ||
    (sessao.usuario.papel === 'coordenador' && !opcoes.somenteAutor);
  return { acessoTerceiros, compartilhar: (opcoes.compartilharRascunho ?? false) && !alteracaoAdmin };
}

/** Sufixo de lock da linha do documento conforme a intenção (alteração, leitura protegida ou nenhum). */
function sufixoBloqueio(bloquear: OpcoesLinhaDtc['bloquear']): string {
  if (bloquear === 'alteracao') return 'FOR UPDATE OF d';
  return bloquear === 'leitura' ? 'FOR SHARE OF d' : '';
}

/** Consulta documento visível ao perfil e aplica o lock solicitado na transação existente. */
export async function consultarLinhaDtc(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  id: string,
  opcoes: OpcoesLinhaDtc,
): Promise<LinhaDtc | undefined> {
  const { acessoTerceiros, compartilhar } = acessoDaSessao(sessao, opcoes);
  const consulta = await cliente.query<LinhaDtc>(
    `
      SELECT d.id, d.tipo, d.pessoa_id, d.vinculo_id, d.criado_por, autor.nome AS autor_nome, p.nome, v.matricula, v.numero_vinculo,
        to_char(v.data_admissao, 'YYYY-MM-DD') AS admissao, d.status, d.revisao, d.criado_em, d.atualizado_em,
        d.entrada_cifrada, d.resultado_calculo_cifrado, d.processo_cifrado,
        conferente.nome AS conferido_por_nome, d.conferido_em,
        r.codigo AS regra_codigo, r.versao AS regra_versao,
        (r.codigo = $3 AND r.versao = $4 AND r.configuracao = $5::jsonb) AS regra_atual,
        e.id AS encaminhamento_id, e.encaminhado_por, e.encaminhado_em, e.destinatario_id,
        destinatario.nome AS destinatario_nome,
        (destinatario.ativo AND destinatario.papel = 'coordenador') AS destinatario_disponivel
      FROM documentos.documento d
      JOIN nucleo.pessoa p ON p.id = d.pessoa_id
      JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
      JOIN seguranca.usuario autor ON autor.id = d.criado_por
      LEFT JOIN seguranca.usuario conferente ON conferente.id = d.conferido_por
      JOIN documentos.regra_versao r ON r.id = d.regra_versao_id
      LEFT JOIN documentos.encaminhamento_dof e ON e.documento_id = d.id AND e.recolhido_em IS NULL
      LEFT JOIN seguranca.usuario destinatario ON destinatario.id = e.destinatario_id
      WHERE d.id = $1 AND d.tipo = ANY($6::text[]) AND d.status = ANY($7::text[])
        AND (d.criado_por = $2 OR $8::boolean OR (d.status = 'rascunho' AND $9::boolean))
      ${sufixoBloqueio(opcoes.bloquear)}
    `,
    [
      id,
      sessao.usuario.id,
      REGRAS_PLANILHA.codigo,
      REGRAS_PLANILHA.versao,
      JSON.stringify(REGRAS_PLANILHA),
      TIPOS_DTC,
      opcoes.estados,
      acessoTerceiros,
      compartilhar,
    ],
  );
  return consulta.rows[0];
}
