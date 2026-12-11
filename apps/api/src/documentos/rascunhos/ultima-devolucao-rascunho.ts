import { ultimaDevolucaoDofSchema, type UltimaDevolucaoDof } from '@sisdoc/contratos';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import type { ConsultasDof } from '../consulta-dof';
import { dadoProtegidoInvalido } from '../../seguranca/protecao-dados';
import { MENSAGEM_SO_PARTICIPANTES, participaDoDocumento } from '../participantes';
import { concluir, type Falha, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import { auditarDocumento, falhaRascunhoNaoEncontrado } from './guardas-rascunho';

type LinhaDevolucao = {
  id: string;
  tipo: 'conferido' | 'encaminhamento';
  coordenador_nome: string;
  recolhido_em: Date;
  motivo_cifrado: Buffer;
};

const SQL_ULTIMA_DEVOLUCAO = `
        SELECT id, tipo, coordenador_nome, recolhido_em, motivo_cifrado FROM (
          SELECT v.id, 'conferido' AS tipo, u.nome AS coordenador_nome,
            v.devolvido_em AS recolhido_em, v.motivo_cifrado, 1 AS prioridade
          FROM documentos.devolucao_conferido_dof v
          JOIN seguranca.usuario u ON u.id = v.devolvido_por WHERE v.documento_id = $1
          UNION ALL
          SELECT e.id, 'encaminhamento' AS tipo, u.nome AS coordenador_nome,
            e.recolhido_em, e.motivo_cifrado, 0 AS prioridade
          FROM documentos.encaminhamento_dof e
          JOIN seguranca.usuario u ON u.id = e.recolhido_por
          -- Devolução = encerramento por quem não encaminhou (destinatário ou administrador),
          -- a mesma regra de consultaRetornosDocumentos em interacoes.ts.
          WHERE e.documento_id = $1 AND e.recolhido_por <> e.encaminhado_por AND e.recolhido_em IS NOT NULL
        ) devolucoes ORDER BY recolhido_em DESC, prioridade DESC, id DESC LIMIT 1
      `;

/** Só corrupção conhecida do dado protegido vira `'invalido'`; qualquer outro erro sobe e desfaz a transação. */
function decifrarMotivoDevolucao(consulta: ConsultasDof, devolucao: LinhaDevolucao): { motivo: unknown } | 'invalido' {
  const tabela = devolucao.tipo === 'conferido' ? 'devolucao_conferido_dof' : 'encaminhamento_dof';
  try {
    return { motivo: consulta.ler(tabela, devolucao.id, 'motivo_cifrado', devolucao.motivo_cifrado) };
  } catch (erro) {
    if (erro instanceof SyntaxError || dadoProtegidoInvalido(erro)) return 'invalido';
    throw erro;
  }
}

async function falhaMotivoInvalido(operacao: OperacaoRascunho, pessoaId: string): Promise<{ falha: Falha }> {
  await auditarDocumento(operacao, 'devolucao_motivo_invalido', pessoaId);
  return {
    falha: {
      tipo: 'conflito',
      mensagem: 'O motivo da devolução não pôde ser validado. Solicite a verificação de integridade e das chaves.',
    },
  };
}

/** Recupera motivo cifrado da última devolução e audita corrupção conhecida como conflito. */
export async function consultarUltimaDevolucao(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
): Promise<UltimaDevolucaoDof> {
  const tentativa = await transacao<Tentativa<UltimaDevolucaoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
    const operacao = { cliente, sessao, ip, id };
    const linha = await dependencias.consulta.linha(cliente, id, sessao.usuario.id, 'leitura', false, 'rascunho', true);
    if (!linha) return falhaRascunhoNaoEncontrado(operacao);
    // Fatia 5 (contracts/dtc-encaminhamento-e-devolucao.md §2): ver o rascunho compartilhado não basta;
    // o motivo só vai a quem participa do documento, e a recusa fica auditada sem nenhum texto do motivo.
    if (!(await participaDoDocumento(cliente, sessao, id))) {
      await auditarDocumento(operacao, 'devolucao_dof_negada', linha.pessoa_id);
      return { falha: { tipo: 'proibido', mensagem: MENSAGEM_SO_PARTICIPANTES } };
    }
    const consulta = await cliente.query<LinhaDevolucao>(SQL_ULTIMA_DEVOLUCAO, [id]);
    const devolucao = consulta.rows[0];
    const leitura = devolucao ? decifrarMotivoDevolucao(dependencias.consulta, devolucao) : { motivo: null };
    if (leitura === 'invalido') return falhaMotivoInvalido(operacao, linha.pessoa_id);
    const resultado = ultimaDevolucaoDofSchema.safeParse({
      documentoId: id,
      revisao: linha.revisao,
      devolucao: devolucao
        ? {
            coordenadorNome: devolucao.coordenador_nome,
            devolvidoEm: devolucao.recolhido_em.toISOString(),
            motivo: leitura.motivo,
          }
        : null,
    });
    if (!resultado.success) return falhaMotivoInvalido(operacao, linha.pessoa_id);
    await auditarDocumento(operacao, 'devolucao_dof_consultada', linha.pessoa_id);
    return { valor: resultado.data };
  });
  return concluir(tentativa);
}
