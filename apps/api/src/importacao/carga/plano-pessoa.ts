// Etapa pessoa: identifica cada CPF pelo hash e decide entre incluir, alterar ou manter.
import { randomUUID } from 'node:crypto';
import { normalizarNomeBusca } from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import type { PacoteInterno, Registro } from '../pacote';
import { incluirOuDecidir, rejeitarLinha, type ContextoPlanejamento } from './apuracao-carga';
import type { ChavesRecusadas } from './chaves-recusadas';
import { selecionarPorLotes } from './consultas-existentes';
import { contextoCifra, fisicoDe, type Linha } from './linhas-nucleo';

export type PlanoPessoas = {
  hashPorCpf: Map<string, Buffer>;
  /** Compartilhado com as etapas seguintes: recebe também as pessoas novas do pacote. */
  pessoaPorCpf: Map<string, string>;
  cpfsNoPacote: Set<string>;
};

function cpfsReferenciados(pacote: PacoteInterno, recusadas: ChavesRecusadas): Set<string> {
  return new Set<string>([
    ...pacote.pessoa.map((r) => r.dado.cpf),
    ...pacote.matricula.map((r) => r.dado.cpf),
    ...pacote.dependente.map((r) => r.dado.cpf_titular),
    ...recusadas.pessoa,
    ...recusadas.dependente.map(([cpf]) => cpf),
  ]);
}

/** Pessoas do banco indexadas pelo hash do CPF em hexadecimal. */
async function carregarPessoasExistentes(cliente: ClientBase, hashes: Buffer[]): Promise<Map<string, Linha>> {
  const pessoasExistentes = new Map<string, Linha>();
  const linhas = await selecionarPorLotes(cliente, 'pessoa', 'cpf_hash = ANY($1::bytea[])', hashes, (lote) => [lote]);
  for (const linha of linhas) pessoasExistentes.set((linha.cpf_hash as Buffer).toString('hex'), linha);
  return pessoasExistentes;
}

function novaPessoa(contexto: ContextoPlanejamento, dado: Registro<'pessoa'>['dado'], id: string, hash: Buffer): Linha {
  const { protetor } = contexto;
  return {
    id,
    cpf_cifrado: protetor.cifrar(Buffer.from(dado.cpf, 'ascii'), contextoCifra('pessoa', id, 'cpf_cifrado')),
    cpf_hash: hash,
    nome_busca: normalizarNomeBusca(dado.nome),
    ...fisicoDe(protetor, 'pessoa', dado, id),
    carga_id: contexto.cargaId,
    atualizado_em: contexto.agora,
  };
}

export async function planejarPessoas(contexto: ContextoPlanejamento): Promise<PlanoPessoas> {
  const { protetor, pacote } = contexto;
  const hashPorCpf = new Map(
    [...cpfsReferenciados(pacote, contexto.recusadas)].map((cpf) => [cpf, protetor.hashCpf(cpf)] as const),
  );
  const pessoasExistentes = await carregarPessoasExistentes(contexto.cliente, [...hashPorCpf.values()]);
  const pessoaPorCpf = new Map<string, string>();
  for (const [cpf, hash] of hashPorCpf) {
    const existente = pessoasExistentes.get(hash.toString('hex'));
    if (existente) pessoaPorCpf.set(cpf, String(existente.id));
  }
  const cpfsNoPacote = new Set<string>();
  for (const { posicao, dado } of pacote.pessoa) {
    if (cpfsNoPacote.has(dado.cpf)) {
      rejeitarLinha(contexto.apuracao, 'pessoa', posicao, 'CPF repetido no pacote.');
      continue;
    }
    cpfsNoPacote.add(dado.cpf);
    const hash = hashPorCpf.get(dado.cpf) as Buffer;
    const existente = pessoasExistentes.get(hash.toString('hex'));
    const id = existente ? String(existente.id) : randomUUID();
    const nova = novaPessoa(contexto, dado, id, hash);
    if (!existente) pessoaPorCpf.set(dado.cpf, id);
    incluirOuDecidir(contexto, 'pessoa', { posicao, dado, registroId: id }, existente, nova);
  }
  return { hashPorCpf, pessoaPorCpf, cpfsNoPacote };
}
