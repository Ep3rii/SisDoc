import type { DicaDocumento } from '../../documentos/lista-documentos';
import { rotaDoDocumentoNaAba, type GrupoDocumento } from '../telas-rota';
import type { ContextoAcoes } from '../tipos-aplicacao';

/**
 * Abre o documento pelo endereço próprio levando a dica da aba (e do tipo), só na memória: a lista do grupo acha o
 * item e as ações dele. A ficha e as pendências precisam gravar a dica do mesmo jeito, por isso a regra fica aqui.
 */
export function abrirDocumentoComDica(
  contexto: ContextoAcoes,
  grupo: GrupoDocumento,
  documentoId: string,
  dica: DicaDocumento,
): void {
  contexto.ultimaLista.current[grupo] = dica;
  contexto.setDicaDocumento(dica);
  contexto.setDocumentoInicial(undefined);
  contexto.ir(rotaDoDocumentoNaAba(grupo, documentoId, dica.aba));
}
