import type { Recentes } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { parametrosVisibilidade, regraVisibilidade, sqlClassificados } from './lista-documentos';

const NOMES_TIPO: Record<string, string> = {
  DOF: 'DOF',
  DTC_IPAM: 'DTC IPAM',
  DTC_COMISSIONADO: 'DTC Comissionado',
  DTC_INSS: 'DTC INSS',
};

/** Item pedido: `s:pessoa[:vínculo]` (servidor), `d:documento` (DOF) ou `t:documento` (DTC). */
export type PedidoRecente = { item: string; tipo: string; id: string; vinculo: string };
type PessoaRecente = { id: string; nome: string };
type VinculoRecente = { id: string; pessoa_id: string; matricula: string; numero_vinculo: number };
type DocumentoRecente = {
  id: string;
  tipo: string;
  pessoa_id: string;
  nome: string;
  matricula: string;
  numero_vinculo: number;
  situacao: string;
};
export type AlvosRecentes = { pessoas: PessoaRecente[]; vinculos: VinculoRecente[]; documentos: DocumentoRecente[] };
type ItemResolvido = { rotulo: string; situacao: string | null; pessoaId: string };
export type RecentesResolvidos = {
  resolvidos: Recentes['itens'];
  descartados: string[];
  pessoasResolvidas: Set<string>;
};

export function interpretarPedidosRecentes(itens: string[]): PedidoRecente[] {
  return itens.map((item) => {
    const [tipo, id, vinculo] = item.split(':');
    return { item, tipo, id, vinculo };
  });
}

/** Três consultas (pessoas, vínculos, documentos visíveis à sessão); cada uma é pulada se nada foi pedido. */
export async function consultarAlvosRecentes(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  pedidos: PedidoRecente[],
): Promise<AlvosRecentes> {
  const pessoasPedidas = pedidos.filter((pedido) => pedido.tipo === 's').map((pedido) => pedido.id);
  const vinculosPedidos = pedidos
    .filter((pedido) => pedido.tipo === 's' && pedido.vinculo)
    .map((pedido) => pedido.vinculo);
  const documentosPedidos = pedidos.filter((pedido) => pedido.tipo !== 's').map((pedido) => pedido.id);
  const pessoas = pessoasPedidas.length
    ? (
        await cliente.query<PessoaRecente>('SELECT id, nome FROM nucleo.pessoa WHERE id = ANY($1::uuid[])', [
          pessoasPedidas,
        ])
      ).rows
    : [];
  const vinculos = vinculosPedidos.length
    ? (
        await cliente.query<VinculoRecente>(
          'SELECT id, pessoa_id, matricula, numero_vinculo FROM nucleo.vinculo WHERE id = ANY($1::uuid[])',
          [vinculosPedidos],
        )
      ).rows
    : [];
  const documentos = documentosPedidos.length
    ? (
        await cliente.query<DocumentoRecente>(
          `
        WITH classificados AS (${sqlClassificados('AND d.id = ANY($4::uuid[])')})
        SELECT id, tipo, pessoa_id, nome, matricula, numero_vinculo, situacao FROM classificados
        WHERE ${regraVisibilidade('$1', '$2', '$3')}`,
          [...parametrosVisibilidade(sessao), documentosPedidos],
        )
      ).rows
    : [];
  return { pessoas, vinculos, documentos };
}

/** Servidor: a pessoa e, se pedido, o vínculo dela; um vínculo pedido que não é da pessoa descarta o item. */
function rotuloServidor(pedido: PedidoRecente, alvos: AlvosRecentes): ItemResolvido | null {
  const pessoa = alvos.pessoas.find((linha) => linha.id === pedido.id);
  const vinculo = pedido.vinculo
    ? alvos.vinculos.find((linha) => linha.id === pedido.vinculo && linha.pessoa_id === pedido.id)
    : undefined;
  if (!pessoa || (pedido.vinculo && !vinculo)) return null;
  return {
    situacao: null,
    rotulo: vinculo
      ? `${pessoa.nome} · matrícula ${vinculo.matricula} · vínculo ${vinculo.numero_vinculo}`
      : pessoa.nome,
    pessoaId: pessoa.id,
  };
}

/** Documento: só o visível à sessão e do grupo pedido (`d:` DOF, `t:` DTC). */
function rotuloDocumento(pedido: PedidoRecente, alvos: AlvosRecentes): ItemResolvido | null {
  const documento = alvos.documentos.find(
    (linha) => linha.id === pedido.id && (pedido.tipo === 'd') === (linha.tipo === 'DOF'),
  );
  if (!documento) return null;
  return {
    situacao: documento.situacao,
    rotulo: `${NOMES_TIPO[documento.tipo] ?? documento.tipo} · ${documento.nome} · matrícula ${documento.matricula} · vínculo ${documento.numero_vinculo}`,
    pessoaId: documento.pessoa_id,
  };
}

/** Resolve na ordem pedida; as pessoas ficam na ordem em que foram resolvidas (é a ordem da auditoria). */
export function resolverRecentes(pedidos: PedidoRecente[], alvos: AlvosRecentes): RecentesResolvidos {
  const resolvidos: Recentes['itens'] = [];
  const descartados: string[] = [];
  const pessoasResolvidas = new Set<string>();
  for (const pedido of pedidos) {
    const resolvido = pedido.tipo === 's' ? rotuloServidor(pedido, alvos) : rotuloDocumento(pedido, alvos);
    if (!resolvido) {
      descartados.push(pedido.item);
      continue;
    }
    pessoasResolvidas.add(resolvido.pessoaId);
    resolvidos.push({ item: pedido.item, situacao: resolvido.situacao, rotulo: resolvido.rotulo });
  }
  return { resolvidos, descartados, pessoasResolvidas };
}
