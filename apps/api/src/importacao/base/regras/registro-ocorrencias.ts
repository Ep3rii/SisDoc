// Gravação das ocorrências em lote (spec 003, FR-038, FR-065; research.md R8): um INSERT por lote com `unnest`.
// Em campo sensível, o valor original e o novo vão só para as colunas cifradas; as em claro ficam vazias.
import { CAMPOS_SENSIVEIS, type NomePlanilha } from '@sisdoc/contratos';
import type { ProtetorDados } from '../../../seguranca/protecao-dados';
import type { ClienteSql } from '../preparo/escritor-preparo';

export type TipoOcorrencia = 'rejeitada' | 'normalizada' | 'aviso' | 'divergente';

export type OcorrenciaGravavel = {
  tabela: NomePlanilha;
  /** Linha física no arquivo (cabeçalho = 1). */
  posicao: number;
  arquivo: string;
  regra: string;
  campo: string;
  tipo: TipoOcorrencia;
  valorOriginal: string | null;
  valorNovo: string | null;
};

/** Limite das colunas em claro da ocorrência (o valor completo fica no arquivo de origem). */
const TAMANHO_VALOR = 200;

const SENSIVEIS = new Set(CAMPOS_SENSIVEIS);

export function campoSensivel(tabela: string, campo: string): boolean {
  return SENSIVEIS.has(`${tabela}.${campo}`);
}

const INSERCAO = `INSERT INTO importacao.carga_ocorrencia
    (carga_id, tabela, posicao, tipo, arquivo, regra, campo, valor_original, valor_novo,
     valor_original_cifrado, valor_novo_cifrado)
  SELECT $1, * FROM unnest($2::text[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                           $9::text[], $10::bytea[], $11::bytea[])`;

type Vetores = [string[], number[], string[], string[], string[], string[], (string | null)[], (string | null)[]];

function claro(valor: string | null): string | null {
  return valor === null ? null : [...valor].slice(0, TAMANHO_VALOR).join('');
}

export async function gravarOcorrencias(
  cliente: ClienteSql,
  protetor: ProtetorDados,
  cargaId: string,
  ocorrencias: readonly OcorrenciaGravavel[],
): Promise<void> {
  if (ocorrencias.length === 0) return;
  const vetores: Vetores = [[], [], [], [], [], [], [], []];
  const cifrados: [(Buffer | null)[], (Buffer | null)[]] = [[], []];
  const cifrar = (valor: string | null, campo: string): Buffer | null =>
    valor === null
      ? null
      : protetor.cifrar(Buffer.from(valor, 'utf8'), {
          schema: 'importacao',
          tabela: 'carga_ocorrencia',
          registroId: cargaId,
          campo,
        });
  for (const item of ocorrencias) {
    const sensivel = campoSensivel(item.tabela, item.campo);
    const fixos = [item.tabela, item.posicao, item.tipo, item.arquivo, item.regra, item.campo] as const;
    fixos.forEach((valor, indice) => (vetores[indice] as unknown[]).push(valor));
    vetores[6].push(sensivel ? null : claro(item.valorOriginal));
    vetores[7].push(sensivel ? null : claro(item.valorNovo));
    cifrados[0].push(sensivel ? cifrar(item.valorOriginal, 'valor_original') : null);
    cifrados[1].push(sensivel ? cifrar(item.valorNovo, 'valor_novo') : null);
  }
  await cliente.query(INSERCAO, [cargaId, ...vetores, ...cifrados]);
}
