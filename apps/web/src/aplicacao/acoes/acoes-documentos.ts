import type { AbaDocumentos, TipoDtc } from '@sisdoc/contratos';
import type { DicaDocumento } from '../../documentos/lista-documentos';
import type { Servidor } from '../../dtc/contexto';
import { grupoDoTipo, rotaDoDocumento, rotaDoDocumentoNaAba } from '../telas-rota';
import type { AcoesDocumentos, ContextoAcoes, SituacaoNaFicha } from '../tipos-aplicacao';

const ABA_DA_SITUACAO: Record<SituacaoNaFicha, AbaDocumentos> = {
  conferido: 'conferidas',
  encaminhado: 'encaminhadas',
  rascunho: 'rascunhos',
};

/** Ações que abrem ou criam documentos, recriadas a cada render (como antes). */
export function criarAcoesDocumentos(contexto: ContextoAcoes, informar: (texto: string) => void): AcoesDocumentos {
  const { confirmarSaida, registrarPendencia, ultimaLista } = contexto;
  /** "Copiar como rascunho": abre direto o rascunho criado, com o aviso da origem; a saída já foi confirmada. */
  const abrirCopia = (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string): void => {
    const grupo = grupoDoTipo(tipo);
    ultimaLista.current[grupo] = { aba: 'rascunhos', ...(tipo !== 'DOF' ? { tipo } : {}) };
    contexto.setDocumentoInicial({ tipo, id: documentoId });
    registrarPendencia(false);
    contexto.aplicar(rotaDoDocumento(grupo, documentoId), 'push');
    // Depois de aplicar, que limpa as mensagens da tela anterior. Faixa "Cópia de" seguida do número oficial (US6 cena 2).
    contexto.setMensagem(
      `Cópia de ${numero}: rascunho novo criado a partir da emissão. A emissão original não foi alterada.`,
    );
  };
  const abrirCopiaDaFicha = (tipo: 'DOF' | TipoDtc, documentoId: string, numero: string): void => {
    contexto.setServidorDtc(undefined);
    contexto.setDicaDocumento(undefined);
    abrirCopia(tipo, documentoId, numero);
  };
  /**
   * Linha de "Documentos deste servidor" (fatia 5): abre o documento pelo endereço próprio (fatia 6). A aba da
   * situação e o tipo vão como dica, só na memória: a lista do grupo acha o item e as ações dele.
   */
  const abrirDocumentoDaFicha = (tipo: 'DOF' | TipoDtc, documentoId: string, situacao: SituacaoNaFicha): void => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    const aba = ABA_DA_SITUACAO[situacao];
    const grupo = grupoDoTipo(tipo);
    const dica: DicaDocumento = { aba, ...(tipo !== 'DOF' ? { tipo } : {}) };
    ultimaLista.current[grupo] = dica;
    contexto.setDicaDocumento(dica);
    contexto.setDocumentoInicial(undefined);
    contexto.ir(rotaDoDocumentoNaAba(grupo, documentoId, aba));
  };
  const novaDtc = (tipo: TipoDtc, servidor: Servidor): void => {
    if (!contexto.podeSalvar || !confirmarSaida()) return;
    registrarPendencia(false);
    contexto.setServidorDtc(servidor);
    contexto.ir({ tela: 'nova', grupo: 'DTC', vinculo: servidor.vinculoId, tipo }, { pessoaNova: servidor.pessoaId });
  };
  const calcularDof = (pessoaId: string, vinculoId: string): void => {
    if (!confirmarSaida()) return;
    registrarPendencia(false);
    contexto.setPessoaNovaDof(pessoaId);
    contexto.ir({ tela: 'nova', grupo: 'DOF', vinculo: vinculoId }, { pessoaNova: pessoaId });
  };
  const concluirDtc = (aviso: string): void => {
    registrarPendencia(false);
    if (contexto.ir({ tela: 'lista', grupo: 'DTC', aba: 'conferidas' })) informar(aviso);
  };
  return { abrirCopia, abrirCopiaDaFicha, abrirDocumentoDaFicha, novaDtc, calcularDof, concluirDtc };
}
