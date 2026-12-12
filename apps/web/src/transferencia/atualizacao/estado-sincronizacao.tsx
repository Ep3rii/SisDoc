import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { useSituacaoSincronizacao } from './consulta-sincronizacao';

// Estado discreto no cabeçalho, sem ocupar espaço na área de trabalho.
export function EstadoSincronizacao(): JSX.Element {
  const situacao = useSituacaoSincronizacao();
  let texto = 'Consulta local; situação da atualização automática desconhecida.';
  let emAtencao = true;
  if (situacao && !situacao.configurada) {
    texto = 'Consulta local; atualização automática não configurada (os dados chegam por importação de arquivo).';
    emAtencao = false;
  } else if (situacao?.ultimoSucessoEm) {
    texto = `Consulta local; última atualização automática em ${dataTabela(situacao.ultimoSucessoEm)}.`;
    emAtencao = situacao.avisoAtraso || situacao.suspensoAte !== null;
  } else if (situacao) {
    texto = 'Consulta local; nenhuma atualização automática concluída.';
  }
  return (
    <span className="estado-fonte" role="status" tabIndex={0} title={texto} aria-label={texto}>
      <span className={`ponto-status${emAtencao ? ' atencao' : ''}`} aria-hidden="true" />
    </span>
  );
}

// Aviso informativo: só com atraso (> 2× o intervalo) ou atualização suspensa; nunca bloqueia o trabalho.
export function AvisoSincronizacao(): JSX.Element | null {
  const situacao = useSituacaoSincronizacao();
  if (!situacao || !situacao.configurada || (!situacao.avisoAtraso && !situacao.suspensoAte)) return null;
  return (
    <p className="aviso atraso situacao-sincronizacao" role="status">
      {situacao.ultimoSucessoEm
        ? `Última atualização automática concluída em ${dataTabela(situacao.ultimoSucessoEm)}. `
        : 'Nenhuma atualização automática foi concluída ainda. '}
      {situacao.avisoAtraso && 'Os dados podem estar desatualizados. '}
      {situacao.suspensoAte && 'A atualização automática está suspensa após falhas seguidas. '}O trabalho pode
      continuar; confira os dados funcionais antes de emitir.
    </p>
  );
}
