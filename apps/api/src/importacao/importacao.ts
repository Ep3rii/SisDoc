// Serviço da importação única pelo canal arquivo (spec 000-baseline, FR-018, FR-019, FR-023).
import { BadRequestException, ConflictException, UnprocessableEntityException } from '@nestjs/common';
import type { CargaResumo, Configuracao, RelatorioCarga, TabelaCarga } from '@sisdoc/contratos';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { processarCarga } from './carga-nucleo';
import { ErroImportacao, hashPacote } from './estado-importacao';
import { ErroPacote, lerPacote } from './pacote';
import { ErroPlanilha, listarAbasXlsx } from './planilhas';
import { atualizarEstatisticasNucleo } from './estatisticas';
import { desfazerCarga, type ResultadoRollback } from './rollback-importacao';

export type EnvioCarga = {
  modo: 'validar' | 'gravar';
  modoCarga: 'incremental' | 'completa';
  tabela?: TabelaCarga;
  aba?: string;
  /** Hash devolvido pela validação; obrigatório para gravar. */
  validacao?: string;
};

type LinhaCarga = {
  id: string;
  canal: 'arquivo' | 'api';
  modo: 'incremental' | 'completa';
  situacao: CargaResumo['situacao'];
  usuario: string | null;
  contagens: CargaResumo['contagens'];
  iniciada_em: Date;
  concluida_em: Date | null;
  desfeita_em: Date | null;
  pode_desfazer: boolean;
};

export class ImportacaoService {
  private readonly protetor: ProtetorDados;

  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
  ) {
    this.protetor = new ProtetorDados(configuracao.chaves);
  }

  private confirmar(cliente: PoolClient, sessao: SessaoAutenticada) {
    return confirmarSessao(cliente, sessao, papeisPermitidos('administrar_importacao'));
  }

  async abas(sessao: SessaoAutenticada, conteudo: Buffer): Promise<string[]> {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, sessao);
      try {
        return listarAbasXlsx(conteudo);
      } catch (erro) {
        if (erro instanceof ErroPlanilha) throw new UnprocessableEntityException(erro.message);
        throw erro;
      }
    });
  }

  /** Valida o pacote (nada é gravado) ou grava, se a validação apresentada corresponder ao mesmo pacote. */
  async enviar(
    sessao: SessaoAutenticada,
    ip: string,
    envio: EnvioCarga,
    conteudo: Buffer,
  ): Promise<RelatorioCarga & { cargaId: string | null }> {
    if (conteudo.length === 0) throw new BadRequestException('Envie um arquivo CSV, XLSX ou ZIP com conteúdo.');
    const hash = hashPacote(conteudo, envio.modoCarga, envio.tabela, envio.aba);
    if (envio.modo === 'gravar' && envio.validacao !== hash) {
      throw new ConflictException('Valide este mesmo arquivo, com as mesmas opções, antes de gravar.');
    }
    let lido: ReturnType<typeof lerPacote>;
    try {
      lido = lerPacote(conteudo, envio.tabela, envio.aba);
    } catch (erro) {
      if (erro instanceof ErroPacote) throw new UnprocessableEntityException(erro.message);
      throw erro;
    }
    const resposta = await transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, sessao);
      try {
        const { relatorio, cargaId } = await processarCarga(cliente, this.protetor, lido.pacote, {
          canal: 'arquivo',
          modo: envio.modoCarga,
          usuarioId: sessao.usuario.id,
          gravar: envio.modo === 'gravar',
          hashPacote: hash,
          tabelas: lido.tabelas,
          ocorrenciasLeitura: lido.ocorrencias,
        });
        await cliente.query(
          `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, ip, detalhes)
          VALUES ($1, $2, 'carga', $3, $4, $5::jsonb)`,
          [
            sessao.usuario.id,
            envio.modo === 'gravar' ? 'carga_gravada' : 'carga_validada',
            cargaId,
            ip,
            JSON.stringify({ tabelas: lido.tabelas, modo: envio.modoCarga }),
          ],
        );
        return { ...relatorio, cargaId };
      } catch (erro) {
        if (erro instanceof ErroImportacao) throw new UnprocessableEntityException(erro.message);
        throw erro;
      }
    });
    if (resposta.cargaId) await atualizarEstatisticasNucleo(this.banco);
    return resposta;
  }

  async listar(
    sessao: SessaoAutenticada,
    ip: string,
    limite: number,
    cursor?: string,
  ): Promise<{ itens: CargaResumo[]; proximoCursor: string | null }> {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, sessao);
      const resultado = await cliente.query<LinhaCarga & { cursor: string }>(
        `
        SELECT c.id::text, c.canal, c.modo, c.situacao, u.nome AS usuario, c.contagens, c.iniciada_em, c.concluida_em, c.desfeita_em,
          to_char(c.iniciada_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor,
          (c.situacao = 'gravada' AND NOT EXISTS (
            SELECT 1 FROM importacao.carga_alteracao propria
            JOIN importacao.carga_alteracao posterior ON posterior.tabela = propria.tabela AND posterior.chave = propria.chave
            JOIN importacao.carga outra ON outra.id = posterior.carga_id
            WHERE propria.carga_id = c.id AND outra.id <> c.id AND outra.situacao = 'gravada' AND outra.iniciada_em > c.iniciada_em
          )) AS pode_desfazer
        FROM importacao.carga c LEFT JOIN seguranca.usuario u ON u.id = c.usuario_id
        WHERE ($1::timestamptz IS NULL OR c.iniciada_em < $1::timestamptz)
        ORDER BY c.iniciada_em DESC, c.id DESC LIMIT $2`,
        [cursor ?? null, limite + 1],
      );
      await cliente.query(
        `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip) VALUES ($1, 'cargas_consultadas', 'carga', $2)`,
        [sessao.usuario.id, ip],
      );
      const itens = resultado.rows.slice(0, limite);
      return {
        itens: itens.map((linha) => ({
          id: linha.id,
          canal: linha.canal,
          modo: linha.modo,
          situacao: linha.situacao,
          usuario: linha.usuario ?? (linha.canal === 'api' ? 'Pull automático' : 'Usuário removido'),
          iniciadaEm: linha.iniciada_em.toISOString(),
          concluidaEm: linha.concluida_em?.toISOString() ?? null,
          desfeitaEm: linha.desfeita_em?.toISOString() ?? null,
          contagens: linha.contagens ?? {},
          podeDesfazer: linha.pode_desfazer,
        })),
        proximoCursor: resultado.rows.length > limite ? itens[itens.length - 1].cursor : null,
      };
    });
  }

  async ocorrencias(sessao: SessaoAutenticada, cargaId: string) {
    return transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, sessao);
      const resultado = await cliente.query<{
        tabela: TabelaCarga;
        posicao: number | null;
        tipo: 'rejeitada' | 'divergente' | 'removida';
        motivo: string;
      }>(
        'SELECT tabela, posicao, tipo, motivo FROM importacao.carga_ocorrencia WHERE carga_id = $1 ORDER BY id LIMIT 5000',
        [cargaId],
      );
      return resultado.rows;
    });
  }

  async desfazer(sessao: SessaoAutenticada, ip: string, cargaId: string): Promise<ResultadoRollback> {
    const resultado = await transacao(this.banco, async (cliente) => {
      await this.confirmar(cliente, sessao);
      try {
        const resultado = await desfazerCarga(cliente, this.protetor, cargaId);
        await cliente.query(
          `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, ip, detalhes)
          VALUES ($1, 'carga_desfeita', 'carga', $2, $3, $4::jsonb)`,
          [
            sessao.usuario.id,
            cargaId,
            ip,
            JSON.stringify({ removidos: resultado.removidos, restaurados: resultado.restaurados }),
          ],
        );
        return resultado;
      } catch (erro) {
        if (erro instanceof ErroImportacao) throw new ConflictException(erro.message);
        throw erro;
      }
    });
    await atualizarEstatisticasNucleo(this.banco);
    return resultado;
  }
}
