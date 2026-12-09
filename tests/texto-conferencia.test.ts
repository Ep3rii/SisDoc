import type { SituacaoEmissao } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { textoConferencia } from '../apps/web/src/documentos/texto-conferencia.js';

/** Só os campos da conferência importam para o texto; o resto é um valor sintético. */
function situacao(campos: Pick<SituacaoEmissao, 'conferencia' | 'conferidoPorNome' | 'conferidoEm'>): SituacaoEmissao {
  return { ...campos } as SituacaoEmissao;
}

describe('conferência literal na tela da emissão (FR-015b; contracts/permissoes-e-emissao.md §6)', () => {
  it('mostra o texto de cada indicação, com a data civil quando há data', () => {
    expect(
      textoConferencia(
        situacao({
          conferencia: 'coordenador',
          conferidoPorNome: 'Operador fictício',
          conferidoEm: '2026-11-20T15:00:00.000Z',
        }),
      ),
    ).toBe('Conferida por Operador fictício em 20/11/2026');
    expect(
      textoConferencia(
        situacao({
          conferencia: 'autor',
          conferidoPorNome: 'Operador fictício',
          conferidoEm: '2026-11-20T15:00:00.000Z',
        }),
      ),
    ).toBe('Conferida pelo autor em 20/11/2026');
    expect(
      textoConferencia(situacao({ conferencia: 'sem_conferencia', conferidoPorNome: null, conferidoEm: null })),
    ).toBe('Emitida sem conferência');
  });

  it('decide pela indicação, e não pela data: sem a data, não afirma "sem conferência"', () => {
    expect(
      textoConferencia(
        situacao({ conferencia: 'coordenador', conferidoPorNome: 'Operador fictício', conferidoEm: null }),
      ),
    ).toBe('Conferida por Operador fictício');
    expect(textoConferencia(situacao({ conferencia: 'autor', conferidoPorNome: null, conferidoEm: null }))).toBe(
      'Conferida pelo autor',
    );
  });
});
