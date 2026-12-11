import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Configuracao } from '@sisdoc/contratos';
import { DatabaseError, type Pool } from 'pg';
import { z } from 'zod';
import { transacao } from '../banco';
import { RegistroEventos } from '../infraestrutura/registro-eventos';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { ArmazenamentoPdf } from './armazenamento-pdf';
import { processarSolicitacaoExclusao } from './exclusao-documento';

const entradaExclusaoSchema = z.strictObject({
  revisao: z.number().int().min(1).max(2147483647),
  motivo: z.string().trim().min(15).max(2000),
  confirmacao: z.string().min(1).max(100),
});

export type EntradaExclusaoDocumento = z.infer<typeof entradaExclusaoSchema>;
export type ResultadoExclusaoDocumento = {
  solicitacaoId: string;
  estado: 'pendente' | 'concluido';
  numero: string | null;
};

function erroBanco(erro: unknown): never {
  if (!(erro instanceof DatabaseError)) throw erro;
  if (erro.code === 'P0002') throw new NotFoundException('Documento não encontrado.');
  if (erro.code === '23503') {
    throw new ConflictException('O documento possui cópias dependentes. Remova essas cópias antes de excluí-lo.');
  }
  if (erro.code === '23505') throw new ConflictException('A exclusão deste documento já foi solicitada.');
  if (erro.code === '40001')
    throw new ConflictException('A revisão do documento mudou. Atualize a lista antes de excluir.');
  if (erro.code === '42501') throw new ConflictException('A exclusão exige uma conta administradora ativa.');
  if (erro.code === '22023') throw new BadRequestException('Confira a confirmação, a revisão e o motivo da exclusão.');
  throw erro;
}

/**
 * Exclusão de documento pedida pelo admin: solicita e tenta concluir na hora. As pendentes ficam com o
 * `WorkerExclusaoDocumentos`.
 */
export class AdminDocumentosService {
  private readonly armazenamento: ArmazenamentoPdf | null;
  private readonly registro: RegistroEventos;

  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
    registro: RegistroEventos = new RegistroEventos(),
  ) {
    this.registro = registro.paraContexto('Exclusao');
    this.armazenamento = configuracao.pdf ? new ArmazenamentoPdf(configuracao.pdf.diretorio) : null;
  }

  async excluir(
    sessao: SessaoAutenticada,
    documentoId: string,
    dados: EntradaExclusaoDocumento,
  ): Promise<ResultadoExclusaoDocumento> {
    if (dados.confirmacao !== `EXCLUIR DOCUMENTO ${documentoId}`) {
      throw new BadRequestException('Digite a confirmação exata apresentada para excluir este documento.');
    }
    let solicitacaoId: string;
    try {
      solicitacaoId = await transacao(this.banco, async (cliente) => {
        await confirmarSessao(cliente, sessao, papeisPermitidos('administrar_documentos'));
        const resultado = await cliente.query<{ id: string }>(
          `SELECT documentos.solicitar_exclusao_documento_admin($1, $2, $3, $4, $5) AS id`,
          [documentoId, sessao.usuario.id, dados.revisao, dados.motivo, dados.confirmacao],
        );
        return resultado.rows[0].id;
      });
    } catch (erro) {
      erroBanco(erro);
    }

    const concluida = await processarSolicitacaoExclusao(this.banco, this.armazenamento, this.registro, solicitacaoId);
    const estado = concluida ? 'concluido' : 'pendente';
    const resultado = await transacao(this.banco, async (cliente) => {
      const consulta = await cliente.query<{ status: string; numero_formatado: string | null }>(
        'SELECT * FROM documentos.consultar_exclusao_admin($1)',
        [solicitacaoId],
      );
      return consulta.rows[0];
    });
    return {
      solicitacaoId,
      estado: resultado?.status === 'concluido' ? 'concluido' : estado,
      numero: resultado?.numero_formatado ?? null,
    };
  }
}

export { entradaExclusaoSchema };
