import {
  paginaAuditoriaSchema,
  type ConsultaAuditoria,
  type FiltrosConsultaAuditoria,
  type PaginaAuditoria,
} from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { escreverCsv } from '../arquivos/csv';
import { transacao } from '../banco';
import { consultarEventos, nomesFiltros, traduzirTempoEsgotado } from './auditoria-consulta';
import { LIMITE_EXPORTACAO, linhasCsv, nomeArquivoExportacao } from './auditoria-exportacao';
import type { SessaoAutenticada } from './autenticacao';
import { registrarEvento } from './evento-administrativo';
import { papeisPermitidos } from './permissoes';
import { confirmarSessao } from './sessao-transacao';

/** Consulta e exportação da auditoria, autorizadas pela ação `consultar_auditoria`. */
export class AuditoriaAdministrativaService {
  constructor(private readonly banco: Pool) {}

  /**
   * `GET /admin/auditoria` (fatia 9; contracts/auditoria.md §1): filtros no servidor, frase, nome, matrícula e alvo;
   * sem filtros, o comportamento anterior (cursor e limite). A consulta é auditada com os nomes dos filtros.
   */
  async listarAuditoria(sessao: SessaoAutenticada, ip: string, consulta: ConsultaAuditoria): Promise<PaginaAuditoria> {
    const { cursor, limite, ...filtros } = consulta;
    try {
      return await transacao(this.banco, async (cliente) => {
        await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_auditoria'));
        const itens = await consultarEventos(cliente, filtros, limite, cursor);
        await registrarEvento(cliente, sessao, 'auditoria_consultada', 'auditoria', null, ip, [], {
          filtros: nomesFiltros(filtros),
        });
        return paginaAuditoriaSchema.parse({
          itens: itens.slice(0, limite),
          proximoCursor: itens.length > limite ? itens[limite - 1].id : null,
        });
      });
    } catch (erro) {
      return traduzirTempoEsgotado(erro);
    }
  }

  /** `GET /admin/auditoria/exportacao` (§2): CSV com até 10.000 linhas, auditado com os filtros e o total. */
  async exportarAuditoria(
    sessao: SessaoAutenticada,
    ip: string,
    filtros: FiltrosConsultaAuditoria,
  ): Promise<{ nome: string; conteudo: Buffer }> {
    try {
      return await transacao(this.banco, async (cliente) => {
        await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_auditoria'));
        const linhas = linhasCsv(await consultarEventos(cliente, filtros, LIMITE_EXPORTACAO));
        await registrarEvento(cliente, sessao, 'auditoria_exportada', 'auditoria', null, ip, [], {
          filtros: nomesFiltros(filtros),
          linhas: linhas.length - 1,
        });
        return { nome: nomeArquivoExportacao(new Date()), conteudo: escreverCsv(linhas) };
      });
    } catch (erro) {
      return traduzirTempoEsgotado(erro);
    }
  }
}
