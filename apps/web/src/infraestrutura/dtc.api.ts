import {
  documentoDtcSchema,
  previaDtcSchema,
  resultadoTransicaoDtcSchema,
  situacaoEmissaoSchema,
  ultimaDevolucaoDtcSchema,
  type AtualizarDtc,
  type ConferirDtc,
  type CriarDtc,
  type DevolverDtc,
  type DocumentoDtc,
  type EmitirDtc,
  type EncaminharDocumento,
  type RecolherDocumento,
  type PreviaDtc,
  type ResultadoTransicaoDtc,
  type SituacaoEmissao,
  type UltimaDevolucaoDtc,
} from '@sisdoc/contratos';
import { requisitar, validar } from './http';

export const dtcApi = {
  /** Cria rascunho DTC a partir dos dados e confirmações do operador. */
  async criarDtc(csrf: string, dados: CriarDtc): Promise<DocumentoDtc> {
    return validar(documentoDtcSchema, await requisitar('dtc', 'POST', dados, csrf));
  },
  /** Salva edição DTC com motivo e revisão para detectar concorrência. */
  async atualizarDtc(csrf: string, id: string, dados: AtualizarDtc): Promise<DocumentoDtc> {
    return validar(documentoDtcSchema, await requisitar(`dtc/${id}`, 'PATCH', dados, csrf));
  },
  /** Consulta prévia auditada da revisão salva e prova da fonte. */
  async previaDtc(id: string): Promise<PreviaDtc> {
    return validar(previaDtcSchema, await requisitar(`dtc/${id}/previa`));
  },
  /** Motivo da última devolução: só para participantes, com auditoria de cada leitura (fatia 5). */
  async ultimaDevolucaoDtc(id: string): Promise<UltimaDevolucaoDtc> {
    return validar(ultimaDevolucaoDtcSchema, await requisitar(`dtc/${id}/ultima-devolucao`));
  },
  /** Confere DTC usando a prova vinculada à fonte consultada. */
  async conferirDtc(csrf: string, id: string, dados: ConferirDtc): Promise<ResultadoTransicaoDtc> {
    return validar(resultadoTransicaoDtcSchema, await requisitar(`dtc/${id}/conferir`, 'POST', dados, csrf));
  },
  /** Devolve DTC conferida para edição com motivo obrigatório. */
  async devolverDtc(csrf: string, id: string, dados: DevolverDtc): Promise<ResultadoTransicaoDtc> {
    return validar(resultadoTransicaoDtcSchema, await requisitar(`dtc/${id}/devolver`, 'POST', dados, csrf));
  },
  /** Encaminha a DTC em rascunho ao coordenador escolhido (fatia 3). */
  async encaminharDtc(csrf: string, id: string, dados: EncaminharDocumento): Promise<DocumentoDtc> {
    return validar(documentoDtcSchema, await requisitar(`dtc/${id}/encaminhar`, 'POST', dados, csrf));
  },
  /** Retira o encaminhamento da DTC, com motivo. */
  async recolherDtc(csrf: string, id: string, dados: RecolherDocumento): Promise<DocumentoDtc> {
    return validar(documentoDtcSchema, await requisitar(`dtc/${id}/recolher`, 'POST', dados, csrf));
  },
  /** O destinatário devolve ao autor a DTC encaminhada, com motivo. */
  async devolverEncaminhamentoDtc(csrf: string, id: string, dados: RecolherDocumento): Promise<DocumentoDtc> {
    return validar(documentoDtcSchema, await requisitar(`dtc/${id}/devolver-encaminhamento`, 'POST', dados, csrf));
  },
  /** Emite DTC de forma idempotente sem dispensar aprovação do modelo. */
  async emitirDtc(csrf: string, id: string, chave: string, dados: EmitirDtc): Promise<SituacaoEmissao> {
    return validar(
      situacaoEmissaoSchema,
      await requisitar(`dtc/${id}/emitir`, 'POST', dados, csrf, undefined, { 'Idempotency-Key': chave }),
    );
  },
};
