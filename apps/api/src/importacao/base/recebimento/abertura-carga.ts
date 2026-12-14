// Abertura da carga da base, comum à rota e à CLI (spec 003, R1, R14): confere o pacote já gravado no diretório
// de pacotes, registra a recusa quando a data de corte é conhecida e cria a carga `conferindo` (uma por vez).
// O pacote é apagado se a carga não for aberta.
import type { CargaAtiva } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../../../banco';
import { cargaAtiva, violouExclusividade } from '../execucao/exclusividade-carga';
import { motivoRecusa, RecusaPacote } from '../leitura/recusa-pacote';
import { criarCargaConferindo, registrarRecusa, type NovaCarga } from '../registro-carga';
import type { PacoteRecebido } from './corpo-fluxo';
import { apagarPacote } from './limpeza-pacotes';
import { preconferirPacote, RecusaComData, type PacoteConferido } from './preconferencia-pacote';

export type EnvioPacote = {
  id: string;
  usuarioId: string;
  recebido: PacoteRecebido;
  dataCorte: string | undefined;
  /** Data do envio em São Paulo (`aaaa-mm-dd`), para a regra da data de corte. */
  hoje: string;
};

export type AberturaCarga =
  | { tipo: 'aberta'; pacote: PacoteConferido }
  | { tipo: 'recusada'; recusa: RecusaPacote; registrada: boolean }
  | { tipo: 'ocupada'; ativa: CargaAtiva };

function novaCarga(envio: EnvioPacote, pacote: { dataCorte: string; manifesto: boolean }): NovaCarga {
  return {
    id: envio.id,
    usuarioId: envio.usuarioId,
    hashPacote: envio.recebido.sha256,
    dataCorte: pacote.dataCorte,
    manifesto: pacote.manifesto,
  };
}

async function preconferir(banco: Pool, envio: EnvioPacote): Promise<AberturaCarga> {
  try {
    const pacote = await preconferirPacote(banco, envio.recebido.caminho, envio.dataCorte, envio.hoje);
    return { tipo: 'aberta', pacote };
  } catch (erro) {
    if (erro instanceof RecusaComData) {
      await transacao(banco, (cliente) => registrarRecusa(cliente, novaCarga(envio, erro), motivoRecusa(erro.recusa)));
      return { tipo: 'recusada', recusa: erro.recusa, registrada: true };
    }
    if (erro instanceof RecusaPacote) return { tipo: 'recusada', recusa: erro, registrada: false };
    throw erro;
  }
}

/** Confere e abre a carga; `aoCriar` roda na mesma transação da criação (ex.: a auditoria do envio). */
export async function abrirCarga(
  banco: Pool,
  envio: EnvioPacote,
  aoCriar: (cliente: Parameters<typeof criarCargaConferindo>[0], pacote: PacoteConferido) => Promise<void> = async () =>
    undefined,
): Promise<AberturaCarga> {
  let abertura: AberturaCarga;
  try {
    abertura = await preconferir(banco, envio);
    if (abertura.tipo === 'aberta') {
      const { pacote } = abertura;
      await transacao(banco, async (cliente) => {
        await criarCargaConferindo(cliente, novaCarga(envio, pacote), pacote.arquivos);
        await aoCriar(cliente, pacote);
      });
    }
  } catch (erro) {
    await apagarPacote(envio.recebido.caminho);
    const ativa = violouExclusividade(erro) ? await cargaAtiva(banco) : null;
    if (ativa) return { tipo: 'ocupada', ativa };
    throw erro;
  }
  if (abertura.tipo !== 'aberta') await apagarPacote(envio.recebido.caminho);
  return abertura;
}
