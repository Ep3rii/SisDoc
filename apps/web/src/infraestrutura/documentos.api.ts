import {
  historicoEmissoesSchema,
  painelAdminSchema,
  pendenciasSchema,
  recentesSchema,
  type PainelAdmin,
  type Pendencias,
  type Recentes,
  listaDocumentosSchema,
  type ConsultaListaDocumentos,
  resultadoCopiaEmitidoSchema,
  resultadoExclusaoDocumentoSchema,
  situacaoEmissaoSchema,
  type CancelarEmitido,
  type ExcluirDocumento,
  type GrupoHistorico,
  type HistoricoEmissoes,
  type ResultadoCopiaEmitido,
  type ResultadoExclusaoDocumento,
  type SituacaoEmissao,
  type TipoDtc
} from '@sisdoc/contratos';
import { ErroApi, requisitar, validar } from './http';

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
  async listarDocumentos(consulta: ConsultaListaDocumentos) {
    const parametros = new URLSearchParams({
      grupo: consulta.grupo, aba: consulta.aba, ordem: consulta.ordem, direcao: consulta.direcao,
      pagina: String(consulta.pagina), limite: String(consulta.limite),
      ...(consulta.tipo ? { tipo: consulta.tipo } : {}),
    });
    return validar(listaDocumentosSchema, await requisitar(`documentos/lista?${parametros}`));
  },
  /** Consulta estado do PDF e identificação de uma emissão existente. */
  async situacaoEmissao(id: string): Promise<SituacaoEmissao> {
    return validar(situacaoEmissaoSchema, await requisitar(`emissoes/${id}`));
  },
  /** Consulta emissões no grupo e escopo autorizados, sem simular paginação global. */
  async historico(tipo: GrupoHistorico, escopo: 'proprio' | 'todos'): Promise<HistoricoEmissoes> {
    return validar(historicoEmissoesSchema, await requisitar(`historico?${new URLSearchParams({ tipo, escopo }).toString()}`));
  },
  /** Cria rascunho a partir de emissão, preservando o original. */
  async copiarEmitido(csrf: string, documentoId: string, tipo: 'DOF' | TipoDtc = 'DOF'): Promise<ResultadoCopiaEmitido> {
    return validar(resultadoCopiaEmitidoSchema, await requisitar(
      `${tipo === 'DOF' ? 'documentos' : 'dtc'}/${documentoId}/copia`, 'POST', { confirmar: true }, csrf,
    ));
  },
  /** Solicita exclusão física com motivo e confirmação textual obrigatórios. */
  async excluirDocumento(
    csrf: string, documentoId: string, dados: ExcluirDocumento,
  ): Promise<ResultadoExclusaoDocumento> {
    return validar(resultadoExclusaoDocumentoSchema, await requisitar(
      `admin/documentos/${documentoId}/excluir`, 'POST', dados, csrf,
    ));
  },
  /** Cancela emissão com motivo, preservando número e registro original. */
  async cancelarEmitido(csrf: string, documentoId: string, dados: CancelarEmitido): Promise<SituacaoEmissao> {
    return validar(situacaoEmissaoSchema, await requisitar(`documentos/${documentoId}/cancelar`, 'POST', dados, csrf));
  },
  /** Baixa PDF autenticado, validando tipo de conteúdo e nome seguro retornado. */
  async baixarPdf(emissaoId: string): Promise<{ nome: string; arquivo: Blob }> {
    let resposta: Response;
    try {
      resposta = await fetch(`/api/v1/emissoes/${emissaoId}/pdf`, {
        credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/pdf' },
      });
    } catch {
      throw new ErroApi(0, 'Não foi possível conectar ao SisDoc. Verifique a conexão e tente novamente.');
    }
    if (!resposta.ok) {
      let detalhe = 'Não foi possível baixar o PDF. Tente novamente mais tarde.';
      try {
        const dados: unknown = await resposta.json();
        if (typeof dados === 'object' && dados !== null && 'detail' in dados && typeof dados.detail === 'string') {
          detalhe = dados.detail;
        }
      } catch {
        // Mantém a mensagem genérica quando o corpo não é JSON.
      }
      throw new ErroApi(resposta.status, detalhe);
    }
    const nome = /filename="([A-Za-z0-9_.-]+\.pdf)"/.exec(resposta.headers.get('Content-Disposition') ?? '')?.[1];
    if (!nome || resposta.headers.get('Content-Type') !== 'application/pdf') {
      throw new ErroApi(0, 'O servidor retornou um arquivo inválido. Contate o administrador.');
    }
    return { nome, arquivo: await resposta.blob() };
  },
};
