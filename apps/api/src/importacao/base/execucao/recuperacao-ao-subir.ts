// Recuperação ao subir a API (spec 003, R1, R2; FR-044): conferência sem pulso vira `descartada` (parada do
// serviço); gravação ou desfazer sem pulso há mais de 2 minutos vira `interrompida`. Depois, o preparo é
// esvaziado se não sobrou carga ativa, e o diretório de pacotes perde o que não é de conferência em andamento.
import type { RegistroEventos } from '../../../infraestrutura/registro-eventos';
import { diagnosticoErro } from '../../../problemas';
import { limparPacotesOrfaos } from '../recebimento/limpeza-pacotes';
import type { ClienteSql } from '../preparo/escritor-preparo';
import { esvaziarPreparo } from '../preparo/limpeza-preparo';
import { cargaAtiva } from './exclusividade-carga';
import { LIMITE_SEM_PULSO_SEGUNDOS } from './pulso-carga';

export type ResultadoRecuperacao = { descartadas: number; interrompidas: number; pacotesApagados: number };

const SEM_PULSO = `(pulso_em IS NULL OR pulso_em < now() - make_interval(secs => $1))`;

async function descartarSemPulso(cliente: ClienteSql): Promise<number> {
  const resultado = (await cliente.query(
    `UPDATE importacao.carga
        SET situacao = 'descartada', fase = NULL, motivo_descarte = 'parada_do_servico', concluida_em = now()
      WHERE situacao = 'conferindo' AND ${SEM_PULSO}`,
    [LIMITE_SEM_PULSO_SEGUNDOS],
  )) as { rowCount?: number | null };
  return resultado.rowCount ?? 0;
}

async function interromperSemPulso(cliente: ClienteSql): Promise<number> {
  const resultado = (await cliente.query(
    `UPDATE importacao.carga
        SET situacao = 'interrompida', fase = NULL, motivo_interrupcao = 'parada_do_servico',
            interrompida_em = now()
      WHERE situacao IN ('gravando', 'desfazendo') AND ${SEM_PULSO}`,
    [LIMITE_SEM_PULSO_SEGUNDOS],
  )) as { rowCount?: number | null };
  return resultado.rowCount ?? 0;
}

export async function recuperarCargasAoSubir(
  cliente: ClienteSql,
  diretorioPacotes: string | null,
): Promise<ResultadoRecuperacao> {
  const descartadas = await descartarSemPulso(cliente);
  const interrompidas = await interromperSemPulso(cliente);
  const ativa = await cargaAtiva(cliente);
  if (descartadas + interrompidas > 0 && ativa === null) await esvaziarPreparo(cliente);
  const conferindo = new Set(ativa?.situacao === 'conferindo' ? [ativa.id] : []);
  const pacotesApagados = diretorioPacotes ? await limparPacotesOrfaos(diretorioPacotes, conferindo) : 0;
  return { descartadas, interrompidas, pacotesApagados };
}

/** Roda a recuperação quando a API sobe; uma falha aqui não impede a API de subir (fica no log). */
export class RecuperacaoImportacaoAoSubir {
  constructor(
    private readonly banco: ClienteSql,
    private readonly diretorioPacotes: string | null,
    private readonly registro: RegistroEventos,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      const resultado = await recuperarCargasAoSubir(this.banco, this.diretorioPacotes);
      if (resultado.descartadas + resultado.interrompidas + resultado.pacotesApagados > 0)
        this.registro.aviso('importacao_recuperada_ao_subir', resultado);
    } catch (erro) {
      this.registro.erro('importacao_recuperacao_falhou', { diagnostico: diagnosticoErro(erro) });
    }
  }
}
