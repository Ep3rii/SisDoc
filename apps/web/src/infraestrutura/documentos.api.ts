import {
  paginaEmissoesSchema,
  type ConsultaEmissoes,
  type PaginaEmissoes,
  painelAdminSchema,
  pendenciasSchema,
  recentesSchema,
  type PainelAdmin,
  type Pendencias,
  type Recentes,
  listaDocumentosSchema,
  type ConsultaListaDocumentos,
  type ListaDocumentos,
  resultadoCopiaEmitidoSchema,
  resultadoExclusaoDocumentoSchema,
  situacaoEmissaoSchema,
  type CancelarEmitido,
  type ExcluirDocumento,
  type ResultadoCopiaEmitido,
  type ResultadoExclusaoDocumento,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { buscarArquivo, ErroApi, requisitar, validar } from './http';

/** Filtros da busca de emissões que a tela manda (sem cursor nem limite; o limite padrão é 25). */
export type FiltrosBuscaEmissoes = Pick<ConsultaEmissoes, 'escopo'> &
  Partial<Pick<ConsultaEmissoes, 'grupo' | 'tipo' | 'situacao' | 'numero' | 'q' | 'tipoBusca' | 'de' | 'ate'>>;

export const documentosApi = {
  /** Pendências do Início (fatia 8): só números e identificadores, sem auditoria. */
  async pendencias(): Promise<Pendencias> {
    return validar(pendenciasSchema, await requisitar('pendencias'));
  },
  /** Rótulos de "Continuar de onde parei" a partir só dos identificadores guardados (até 5). */
  async recentes(itens: readonly string[]): Promise<Recentes> {
    const parametros = new URLSearchParams();
    for (const item of itens) parametros.append('item', item);
    return validar(recentesSchema, await requisitar(`recentes?${parametros.toString()}`));
  },
  /** Painel do admin (fatia 8): última carga, atualização automática, bloqueios e exclusões. */
  async painelAdmin(): Promise<PainelAdmin> {
    return validar(painelAdminSchema, await requisitar('admin/painel'));
  },
  async listarDocumentos(consulta: ConsultaListaDocumentos): Promise<ListaDocumentos> {
    const parametros = new URLSearchParams({
      grupo: consulta.grupo,
      aba: consulta.aba,
      ordem: consulta.ordem,
      direcao: consulta.direcao,
      pagina: String(consulta.pagina),
      limite: String(consulta.limite),
      ...(consulta.tipo ? { tipo: consulta.tipo } : {}),
    });
    return validar(listaDocumentosSchema, await requisitar(`documentos/lista?${parametros}`));
  },
  /** Consulta estado do PDF e identificação de uma emissão existente. */
  async situacaoEmissao(id: string): Promise<SituacaoEmissao> {
    return validar(situacaoEmissaoSchema, await requisitar(`emissoes/${id}`));
  },
  /**
   * Busca de emissões no servidor (fatia 9; contracts/emitidos-busca.md): só os filtros preenchidos vão na consulta,
   * em ordem fixa. O número segue o formato real "N° nP/aaaa" (P2).
   */
  async buscarEmissoes(consulta: FiltrosBuscaEmissoes, cursor?: string): Promise<PaginaEmissoes> {
    const parametros = new URLSearchParams({ escopo: consulta.escopo });
    for (const chave of ['grupo', 'tipo', 'situacao', 'numero', 'q', 'tipoBusca', 'de', 'ate'] as const) {
      const valor = consulta[chave];
      if (valor) parametros.set(chave, valor);
    }
    if (cursor) parametros.set('cursor', cursor);
    return validar(paginaEmissoesSchema, await requisitar(`emissoes?${parametros.toString()}`));
  },
  /** Cria rascunho a partir de emissão, preservando o original. */
  async copiarEmitido(
    csrf: string,
    documentoId: string,
    tipo: 'DOF' | TipoDtc = 'DOF',
  ): Promise<ResultadoCopiaEmitido> {
    return validar(
      resultadoCopiaEmitidoSchema,
      await requisitar(
        `${tipo === 'DOF' ? 'documentos' : 'dtc'}/${documentoId}/copia`,
        'POST',
        { confirmar: true },
        csrf,
      ),
    );
  },
  /** Solicita exclusão física com motivo e confirmação textual obrigatórios. */
  async excluirDocumento(
    csrf: string,
    documentoId: string,
    dados: ExcluirDocumento,
  ): Promise<ResultadoExclusaoDocumento> {
    return validar(
      resultadoExclusaoDocumentoSchema,
      await requisitar(`admin/documentos/${documentoId}/excluir`, 'POST', dados, csrf),
    );
  },
  /** Cancela emissão com motivo, preservando número e registro original. */
  async cancelarEmitido(csrf: string, documentoId: string, dados: CancelarEmitido): Promise<SituacaoEmissao> {
    return validar(situacaoEmissaoSchema, await requisitar(`documentos/${documentoId}/cancelar`, 'POST', dados, csrf));
  },
  /** Baixa PDF autenticado, validando tipo de conteúdo e nome seguro retornado. */
  async baixarPdf(emissaoId: string): Promise<{ nome: string; arquivo: Blob }> {
    const resposta = await buscarArquivo(
      `emissoes/${emissaoId}/pdf`,
      'application/pdf',
      'Não foi possível baixar o PDF. Tente novamente mais tarde.',
    );
    const nome = /filename="([A-Za-z0-9_.-]+\.pdf)"/.exec(resposta.headers.get('Content-Disposition') ?? '')?.[1];
    if (!nome || resposta.headers.get('Content-Type') !== 'application/pdf') {
      throw new ErroApi(0, 'O servidor retornou um arquivo inválido. Contate o administrador.');
    }
    return { nome, arquivo: await resposta.blob() };
  },
};
