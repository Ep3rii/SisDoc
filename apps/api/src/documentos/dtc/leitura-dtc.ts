import type { DocumentoDtc, PreviaDtc } from '@sisdoc/contratos';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import { tentarBloqueioFonte } from '../contexto-dof';
import type { Tentativa } from '../resultado-transacao';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { falhaDtc, recusarDtcNaoEncontrada } from './recusas-dtc';

/** Recupera revisão salva autorizada e mantém auditoria inclusive quando não encontrada. */
export async function obterDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
): Promise<Tentativa<DocumentoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const linha = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['rascunho', 'conferido'],
    compartilharRascunho: true,
  });
  if (!linha) return recusarDtcNaoEncontrada(contexto, id);
  await auditarConsultaFuncional(cliente, sessao, 'dtc_consultada', 'documento', id, linha.pessoa_id, ip);
  return { valor: dependencias.consulta.apresentar(linha) };
}

/** Lê revisão e fonte sob locks compartilhados e entrega prova usada na conferência/emissão. */
export async function abrirPreviaDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
): Promise<Tentativa<PreviaDtc>> {
  const { cliente, sessao, ip } = contexto;
  const linha = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['rascunho', 'conferido'],
    bloquear: 'leitura',
    compartilharRascunho: true,
  });
  if (!linha) return recusarDtcNaoEncontrada(contexto, id);
  if (!(await tentarBloqueioFonte(cliente))) {
    return falhaDtc('conflito', 'A fonte está sendo atualizada. Aguarde e abra a prévia novamente.');
  }
  const leitura = await dependencias.consulta.lerFonte(cliente, linha);
  if ('erro' in leitura) {
    await auditarConsultaFuncional(cliente, sessao, 'previa_dtc_fonte_invalida', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc(
      'conflito',
      leitura.erro === 'identidade'
        ? 'A identidade protegida não pôde ser validada. Solicite a correção da fonte.'
        : 'Os dados da fonte são inválidos. Solicite sua verificação antes de abrir a prévia.',
    );
  }
  await auditarConsultaFuncional(cliente, sessao, 'previa_dtc_aberta', 'documento', id, linha.pessoa_id, ip);
  return {
    valor: {
      documento: dependencias.consulta.apresentar(linha),
      fonte: leitura.fonte,
      fonteSelecionadaAlterada: leitura.fonteSelecionadaAlterada,
    },
  };
}
