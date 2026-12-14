// O que o envio confere antes de responder 202 (spec 003, contracts/importacoes-api.md, seção 1): o diretório
// central (ZIP, limites declarados, P1 a P3), o manifesto e a data de corte, o formato antigo e os anos do
// financeiro que já existem no banco. A leitura das linhas fica para o processo da importação.
import { abrirFonteZip } from '../leitura/fonte-pacote';
import { lerManifesto } from '../leitura/manifesto';
import { RecusaPacote } from '../leitura/recusa-pacote';
import {
  anosFinanceiroNoBanco,
  conferirAnosDoBanco,
  conferirDataCorte,
  conferirFormatoAntigo,
  type ArquivoDoPacote,
} from '../leitura/regras-pacote';
import type { ClienteSql } from '../preparo/escritor-preparo';

export type PacoteConferido = { arquivos: readonly ArquivoDoPacote[]; manifesto: boolean; dataCorte: string };

/** Recusa com a data de corte já conhecida (a carga recusada é registrada com ela). */
export class RecusaComData extends Error {
  constructor(
    readonly recusa: RecusaPacote,
    readonly dataCorte: string,
    readonly manifesto: boolean,
  ) {
    super(recusa.message);
  }
}

async function lerNomesEData(caminho: string, dataCorteInformada: string | undefined, hoje: string) {
  const fonte = await abrirFonteZip(caminho);
  try {
    const leitor = fonte.abrirManifesto();
    if (!leitor)
      return { arquivos: fonte.arquivos, manifesto: false, dataCorte: conferirDataCorte(dataCorteInformada, hoje) };
    const lido = await lerManifesto(leitor, fonte.arquivos);
    return { arquivos: fonte.arquivos, manifesto: true, dataCorte: conferirDataCorte(lido.dataCorte, hoje) };
  } finally {
    await fonte.fechar();
  }
}

/**
 * Confere o pacote recebido. Lança `RecusaPacote` quando a data de corte ainda não é conhecida (nada é
 * registrado) e `RecusaComData` quando a recusa pode ficar registrada na carga.
 */
export async function preconferirPacote(
  cliente: ClienteSql,
  caminho: string,
  dataCorteInformada: string | undefined,
  hoje: string,
): Promise<PacoteConferido> {
  let pacote: PacoteConferido;
  try {
    pacote = await lerNomesEData(caminho, dataCorteInformada, hoje);
  } catch (erro) {
    if (!(erro instanceof RecusaPacote) || dataCorteInformada === undefined || erro.regra === 'DATA_CORTE') throw erro;
    throw new RecusaComData(erro, conferirDataCorte(dataCorteInformada, hoje), false);
  }
  try {
    await conferirFormatoAntigo(cliente);
    conferirAnosDoBanco(pacote.arquivos, await anosFinanceiroNoBanco(cliente));
  } catch (erro) {
    if (erro instanceof RecusaPacote) throw new RecusaComData(erro, pacote.dataCorte, pacote.manifesto);
    throw erro;
  }
  return pacote;
}
