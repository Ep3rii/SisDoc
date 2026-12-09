import type { RevisoesFonte } from './contexto-dof';

/**
 * SQL das consultas de `ConsultasDof`. Linha da DOF: $1 documento, $2 usuário da sessão, $3-$5 regra vigente,
 * $6 acesso de encaminhado/conferido pelo autor, $7 estado, $8 edição compartilhada, $9 leitura do admin.
 */
export function sqlLinhaDof(bloquear?: 'leitura' | 'alteracao'): string {
  return `
      SELECT d.id, d.pessoa_id, d.vinculo_id, d.criado_por, p.nome, v.matricula,
        to_char(v.data_admissao, 'YYYY-MM-DD') AS admissao, d.revisao, d.criado_em, d.atualizado_em,
        d.entrada_cifrada, d.resultado_calculo_cifrado, d.processo_cifrado, d.confirmacao_inicio_cifrada,
        r.codigo AS regra_codigo, r.versao AS regra_versao,
        (r.codigo = $3 AND r.versao = $4 AND r.configuracao = $5::jsonb) AS regra_atual
      FROM documentos.documento d
      JOIN nucleo.pessoa p ON p.id = d.pessoa_id
      JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
      JOIN documentos.regra_versao r ON r.id = d.regra_versao_id
      WHERE d.id = $1 AND (d.criado_por = $2 OR $6::boolean OR ($9::boolean AND EXISTS (
        SELECT 1 FROM seguranca.usuario u WHERE u.id = $2 AND u.ativo AND u.papel = 'admin'
      )) OR (d.status = 'rascunho' AND $8::boolean)) AND d.tipo = 'DOF' AND d.status = $7
      ${bloquear === 'alteracao' ? 'FOR UPDATE OF d' : bloquear === 'leitura' ? 'FOR SHARE OF d' : ''}
    `;
}

/** Edição compartilhada do rascunho (decisão 030): analista ou coordenador ativo; admin só na leitura. */
export const SQL_EDICAO_COMPARTILHADA_DOF = `
        SELECT 1 FROM seguranca.usuario
        WHERE id = $1 AND ativo AND (papel IN ('analista', 'coordenador') OR ($2::boolean AND papel = 'admin'))
      `;

/** Acesso de terceiros revalidado após o lock: admin (leitura), destinatário ativo ou coordenador (R14). */
export const SQL_ACESSO_TERCEIROS_DOF = `
      SELECT 1 FROM seguranca.usuario u WHERE $3::boolean AND u.id = $2 AND u.ativo AND u.papel = 'admin'
      UNION ALL
      SELECT 1 FROM documentos.encaminhamento_dof e
      JOIN seguranca.usuario u ON u.id = e.destinatario_id
      WHERE $4::boolean AND e.documento_id = $1 AND e.destinatario_id = $2 AND e.recolhido_em IS NULL
        AND u.ativo AND u.papel = 'coordenador'
      UNION ALL
      SELECT 1 FROM documentos.documento d JOIN seguranca.usuario u ON u.id = $2
      WHERE $5::boolean AND d.id = $1 AND d.status = 'conferido' AND d.conferido_por = d.criado_por
        AND u.ativo AND u.papel = 'coordenador'
        AND NOT EXISTS (SELECT 1 FROM documentos.encaminhamento_dof e WHERE e.documento_id = d.id AND e.recolhido_em IS NULL)
    `;

export type LinhaFonteDof = RevisoesFonte & {
  cpf_cifrado: Buffer;
  cpf_hash: Buffer;
  nascimento: string | null;
  nome_mae_cifrado: Buffer | null;
  regime_juridico: string | null;
  cargo: string | null;
  referencia: string | null;
  orgao_nome: string | null;
  numero_vinculo: number;
  situacao: string;
  consultado_em: Date;
  fonte_selecionada_alterada: boolean | null;
};

/** Fonte da pessoa e do vínculo e, se houver, a conferência da revisão atual ($3 documento, $4 revisão). */
export const SQL_FONTE_DOF = `
      SELECT p.cpf_cifrado, p.cpf_hash, to_char(p.data_nascimento, 'YYYY-MM-DD') AS nascimento,
        p.nome_mae_cifrado, v.regime_juridico, v.cargo_descricao AS cargo, v.referencia, v.orgao AS orgao_nome,
        p.revisao_fonte::text AS pessoa_revisao, v.revisao_fonte::text AS vinculo_revisao,
        v.numero_vinculo, v.situacao, clock_timestamp() AS consultado_em,
        (c.revisao_pessoa <> p.revisao_fonte OR c.revisao_vinculo <> v.revisao_fonte) AS fonte_selecionada_alterada
      FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id
      LEFT JOIN documentos.conferencia_dof c ON c.documento_id = $3 AND c.revisao_documento = $4
      WHERE p.id = $1 AND v.id = $2
    `;
