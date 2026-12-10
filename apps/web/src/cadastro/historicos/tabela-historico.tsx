import type { ReferenciaServidor } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { colunasComValor, valorExibicao, type TabelaHistorico } from '../rotulos-historico';

const CAMPOS_CURTOS = new Set([
  'data_inicio',
  'data_fim',
  'aquisitivo_inicio',
  'aquisitivo_fim',
  'vigencia_tabela',
  'valor',
  'dias',
  'portaria',
  'codigo',
  'codigo_ocorrencia',
  'simbolo',
  'referencia',
]);

/**
 * Tabela de um histórico (FR-008): uma linha por registro, na ordem da API (data de início, do mais antigo ao mais
 * recente), com rótulos legíveis e valores para exibição. A tabela larga rola no próprio contêiner (focável pelo
 * teclado), com a primeira coluna (data de início) fixa. Nenhum somatório (FR-009, princípio III).
 */
export function TabelaDoHistorico({
  tabela,
  registros,
  rotulo,
}: {
  tabela: TabelaHistorico;
  registros: ReferenciaServidor['registros'];
  rotulo: string;
}): JSX.Element {
  const colunas = colunasComValor(tabela, registros);
  return (
    <div className="tabela tabela-historico" role="region" aria-label={rotulo} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {colunas.map(([campo, nome]) => (
              <th key={campo} scope="col">
                {nome}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {registros.map((registro) => (
            <tr key={registro.id}>
              {colunas.map(([campo]) => (
                <td key={campo} className={CAMPOS_CURTOS.has(campo) ? 'nowrap' : undefined}>
                  {valorExibicao(tabela, campo, registro.campos[campo] ?? null)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
