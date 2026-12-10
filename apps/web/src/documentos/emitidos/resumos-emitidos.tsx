import type { ItemEmissao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import type { ItemResumo } from '../../compartilhado/dialogo-confirmacao';
import { rotuloTipo } from '../../revisao/comum';

export const situacaoDe = (item: ItemEmissao): string =>
  item.exclusaoEmAndamento ? 'Exclusão em andamento' : item.status === 'cancelado' ? 'Cancelada' : 'Emitida';

/** Servidor da emissão nos resumos: o nome ("—" sem nome) e, quando houver, a matrícula. */
export function ServidorEmissao({ item }: { item: ItemEmissao }): JSX.Element {
  return (
    <>
      {item.nome ?? '—'}
      {item.matricula ? (
        <>
          {' '}
          · <span className="nowrap">matrícula {item.matricula}</span>
        </>
      ) : null}
    </>
  );
}

export function resumoCopia(item: ItemEmissao): ItemResumo[] {
  return [
    ['Documento', rotuloTipo(item.tipo)],
    ['Número', <span className="nowrap">{item.numero}</span>],
    ['Servidor', item.nome ?? '—'],
    ['Matrícula', <span className="nowrap">{item.matricula ?? '—'}</span>],
  ];
}

export function resumoCancelamento(item: ItemEmissao): ItemResumo[] {
  return [
    ['Documento', rotuloTipo(item.tipo)],
    ['Número', <span className="nowrap">{item.numero}</span>],
    ['Servidor', <ServidorEmissao item={item} />],
    ['Emitida em', <span className="nowrap">{dataTabela(item.emitidoEm)}</span>],
  ];
}

/** Resumo do documento no diálogo da exclusão física. */
export function ResumoExclusaoEmitido({ item }: { item: ItemEmissao }): JSX.Element {
  return (
    <dl className="dados-servidor resumo-confirmacao">
      <div>
        <dt>Documento</dt>
        <dd>{rotuloTipo(item.tipo)}</dd>
      </div>
      <div>
        <dt>Número</dt>
        <dd className="nowrap">{item.numero}</dd>
      </div>
      <div>
        <dt>Servidor</dt>
        <dd>
          <ServidorEmissao item={item} />
        </dd>
      </div>
      <div>
        <dt>Emitida em</dt>
        <dd className="nowrap">{dataTabela(item.emitidoEm)}</dd>
      </div>
    </dl>
  );
}
