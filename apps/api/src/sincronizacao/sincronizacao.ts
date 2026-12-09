// Pull da API externa (spec 000-baseline, US6; contracts/api-pull.md).
// O pull lê todas as páginas, monta um pacote interno e grava pela importação única
// (`processarCarga`, canal `api`): mesmo bloqueio, mesmo relatório e mesmo desfazer das cargas de arquivo.
import {
  ConflictException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  TABELAS_CARGA,
  type Configuracao,
  type ConfiguracaoSincronizacao,
  type ModoPull,
  type OcorrenciaCarga,
  type RelatorioCarga,
  type SituacaoSincronizacao,
} from '@sisdoc/contratos';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import { processarCarga } from '../importacao/carga-nucleo';
import { pacoteVazio } from '../importacao/pacote';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { atualizarEstatisticasNucleo } from '../importacao/estatisticas';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { ClienteApiSincronizacao, ErroApiExterna, type OpcoesClienteApi } from './cliente-api';
import { adicionarItemAoPacote } from './mapeamento-sincronizacao';

export const MENSAGEM_NAO_CONFIGURADA =
  'O pull da API externa não está configurado; ' +
  'preencha o bloco "sincronizacao" da configuração externa e reinicie o serviço.';
export const LIMITE_FALHAS_DISJUNTOR = 5;
const MAXIMO_PAGINAS = 100000;
const MAXIMO_ITENS = 200000;
const VERIFICACAO_AGENDA_MS = 60000;

type LinhaEstado = {
  cursor: string | null;
  ultimo_sucesso_em: Date | null;
  proximo_previsto_em: Date | null;
  falhas_consecutivas: number;
  suspenso_ate: Date | null;
  ultima_tentativa_em: Date | null;
  ultimo_resultado: string | null;
  ultima_carga_id: string | null;
};

const COLUNAS_ESTADO = `cursor, ultimo_sucesso_em, proximo_previsto_em, falhas_consecutivas, suspenso_ate,
  ultima_tentativa_em, ultimo_resultado, ultima_carga_id`;

/** Próximo pull: o próximo horário fixo (hora local) depois de `agora`, ou `agora` + intervalo. */
export function proximoPull(config: ConfiguracaoSincronizacao, agora: Date): Date {
  if (!config.horarios) return new Date(agora.getTime() + config.intervaloMinutos * 60000);
  const candidatos: Date[] = [];
  for (const dias of [0, 1]) {
    for (const horario of config.horarios) {
      const [hora, minuto] = horario.split(':').map(Number);
      const data = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + dias, hora, minuto, 0, 0);
      if (data.getTime() > agora.getTime()) candidatos.push(data);
    }
  }
  return candidatos.reduce((menor, data) => (data < menor ? data : menor));
}

/** Período nominal entre pulls (maior intervalo entre horários fixos, ou o intervalo configurado). */
export function periodoMinutos(config: ConfiguracaoSincronizacao): number {
  if (!config.horarios) return config.intervaloMinutos;
  const minutos = config.horarios.map((h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3))).sort((a, b) => a - b);
  return Math.max(...minutos.map((m, i) => (i === 0 ? m + 1440 - minutos[minutos.length - 1] : m - minutos[i - 1])));
}

/** Resumo sem dado pessoal para a tela e a auditoria. */
function resumir(modo: ModoPull, itens: number, relatorio: RelatorioCarga, gravou: boolean): string {
  const somar = (campo: 'incluir' | 'alterar') =>
    Object.values(relatorio.contagens).reduce((t, c) => t + (c?.[campo] ?? 0), 0);
  const ocorrencias = relatorio.ocorrencias.length + relatorio.ocorrenciasOmitidas;
  const lidos = `Pull ${modo}: ${itens} ${itens === 1 ? 'item lido' : 'itens lidos'}`;
  if (!gravou) return `${lidos}; sem mudanças.`;
  return `${lidos}, ${somar('incluir')} inclusões, ${somar('alterar')} alterações, ${ocorrencias} ocorrências para conferência.`;
}

@Injectable()
export class SincronizacaoService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Pull');
  private readonly protetor: ProtetorDados;
  private readonly config: ConfiguracaoSincronizacao | undefined;
  private execucao: Promise<void> | null = null;
  private encerrando = false;
  private temporizador: NodeJS.Timeout | null = null;
  /** Ajustes para testes: espera entre repetições e leitura da credencial. */
  opcoesCliente: OpcoesClienteApi = {};
  /** Relógio injetável (testes de agenda). */
  relogio: () => Date = () => new Date();

  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
  ) {
    this.protetor = new ProtetorDados(configuracao.chaves);
    this.config = configuracao.sincronizacao;
  }

  /** Sem configuração não há agenda. Ao subir, faz no máximo um pull de recuperação. */
  onApplicationBootstrap(): void {
    if (!this.config || process.env.SISDOC_SINCRONIZACAO_AGENDADA === 'desligado') return;
    void this.recuperarAoSubir().catch(() => this.logger.error('Falha ao verificar a agenda do pull ao subir.'));
    this.temporizador = setInterval(() => {
      void this.verificarAgenda().catch(() => this.logger.error('Falha ao verificar a agenda do pull.'));
    }, VERIFICACAO_AGENDA_MS);
    this.temporizador.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
    this.encerrando = true;
    await this.aguardarExecucao();
  }

  async aguardarExecucao(): Promise<void> {
    while (this.execucao) await this.execucao;
  }

  private async lerEstado(cliente: PoolClient, bloquear = false): Promise<LinhaEstado> {
    await cliente.query('INSERT INTO importacao.pull_estado (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
    const resultado = await cliente.query<LinhaEstado>(
      `SELECT ${COLUNAS_ESTADO} FROM importacao.pull_estado WHERE id = 1${bloquear ? ' FOR UPDATE' : ''}`,
    );
    return resultado.rows[0];
  }

  private montarSituacao(estado: LinhaEstado | null): SituacaoSincronizacao {
    const config = this.config;
    const agora = this.relogio().getTime();
    const iso = (data: Date | null | undefined) => (data ? data.toISOString() : null);
    const suspenso = estado?.suspenso_ate && estado.suspenso_ate.getTime() > agora ? estado.suspenso_ate : null;
    return {
      configurada: !!config,
      intervaloMinutos: config && !config.horarios ? config.intervaloMinutos : null,
      horarios: config?.horarios ?? null,
      emAndamento: this.execucao !== null,
      ultimoSucessoEm: iso(estado?.ultimo_sucesso_em),
      ultimaTentativaEm: iso(estado?.ultima_tentativa_em),
      proximoPrevistoEm: config ? iso(estado?.proximo_previsto_em) : null,
      ultimoResultado: estado?.ultimo_resultado ?? null,
      ultimaCargaId: estado?.ultima_carga_id ?? null,
      falhasConsecutivas: estado?.falhas_consecutivas ?? 0,
      suspensoAte: iso(suspenso),
      avisoAtraso:
        !!config &&
        (!estado?.ultimo_sucesso_em || agora - estado.ultimo_sucesso_em.getTime() > 2 * periodoMinutos(config) * 60000),
    };
  }

  /** Situação para todos os perfis (aviso de atraso); não consulta a API externa. */
  async situacao(sessao: SessaoAutenticada): Promise<SituacaoSincronizacao> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_situacao_sincronizacao'));
      return this.montarSituacao(this.config ? await this.lerEstado(cliente) : null);
    });
  }

  /** Pull manual pedido pelo administrador; roda em segundo plano e devolve a situação. */
  async iniciar(sessao: SessaoAutenticada, ip: string, modo: ModoPull): Promise<SituacaoSincronizacao> {
    const situacao = await transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('administrar_sincronizacao'));
      if (!this.config) throw new ConflictException(MENSAGEM_NAO_CONFIGURADA);
      if (this.execucao || this.encerrando)
        throw new ConflictException('Já existe um pull em andamento; aguarde a conclusão.');
      const estado = await this.lerEstado(cliente);
      if (estado.suspenso_ate && estado.suspenso_ate.getTime() > this.relogio().getTime()) {
        throw new ConflictException(
          `O pull está suspenso após ${LIMITE_FALHAS_DISJUNTOR} falhas seguidas até ` +
            `${estado.suspenso_ate.toISOString()}. Verifique a API externa e a credencial.`,
        );
      }
      await cliente.query(
        `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip, detalhes)
        VALUES ($1, 'pull_solicitado', 'pull', $2, $3::jsonb)`,
        [sessao.usuario.id, ip, JSON.stringify({ modo })],
      );
      return this.montarSituacao(estado);
    });
    if (this.execucao) throw new ConflictException('Já existe um pull em andamento; aguarde a conclusão.');
    this.disparar(modo, sessao.usuario.id);
    return { ...situacao, emAndamento: true };
  }

  /** Ao subir: se a hora prevista passou com o serviço parado, um único pull de recuperação. */
  async recuperarAoSubir(): Promise<void> {
    const config = this.config;
    if (!config) return;
    const agora = this.relogio();
    const estado = await transacao(this.banco, (cliente) => this.lerEstado(cliente));
    if (!estado.proximo_previsto_em) {
      await this.banco.query('UPDATE importacao.pull_estado SET proximo_previsto_em = $1 WHERE id = 1', [
        proximoPull(config, agora),
      ]);
      return;
    }
    if (estado.proximo_previsto_em.getTime() <= agora.getTime()) await this.verificarAgenda();
  }

  /** Executa o pull agendado quando a hora prevista chegou e o disjuntor não está aberto. */
  async verificarAgenda(): Promise<void> {
    if (!this.config || this.execucao || this.encerrando) return;
    const agora = this.relogio();
    const estado = await transacao(this.banco, (cliente) => this.lerEstado(cliente));
    if (estado.suspenso_ate && estado.suspenso_ate.getTime() > agora.getTime()) return;
    if (!estado.proximo_previsto_em || estado.proximo_previsto_em.getTime() > agora.getTime()) return;
    if (this.execucao) return;
    this.disparar('incremental', null);
    await this.aguardarExecucao();
  }

  private disparar(modo: ModoPull, usuarioId: string | null): void {
    const execucao: Promise<void> = this.executar(modo, usuarioId)
      .catch(() => {
        this.logger.error('Falha inesperada ao registrar o resultado do pull.');
      })
      .finally(() => {
        if (this.execucao === execucao) this.execucao = null;
      });
    this.execucao = execucao;
  }

  private async executar(modo: ModoPull, usuarioId: string | null): Promise<void> {
    const config = this.config;
    if (!config) return;
    const inicio = this.relogio();
    const estado = await transacao(this.banco, async (cliente) => {
      const atual = await this.lerEstado(cliente, true);
      await cliente.query('UPDATE importacao.pull_estado SET ultima_tentativa_em = $1 WHERE id = 1', [inicio]);
      return atual;
    });
    // Sem cursor guardado, o primeiro pull é completo.
    const modoEfetivo: ModoPull = modo === 'incremental' && !estado.cursor ? 'completa' : modo;
    try {
      const cliente = new ClienteApiSincronizacao(config, this.opcoesCliente);
      const itens: unknown[] = [];
      let alteradoDesde = modoEfetivo === 'incremental' ? estado.cursor : null;
      let cursorFinal: string | null = null;
      for (let pagina = 0; ; pagina += 1) {
        if (pagina >= MAXIMO_PAGINAS)
          throw new ErroApiExterna('A API externa devolveu páginas demais; o pull foi interrompido.', false);
        const resposta = await cliente.buscarPagina({ alteradoDesde });
        itens.push(...resposta.itens);
        if (itens.length > MAXIMO_ITENS)
          throw new ErroApiExterna('A API externa devolveu itens demais em um pull.', false);
        cursorFinal = resposta.cursor_final;
        if (resposta.proximo_cursor === null) break;
        if (resposta.proximo_cursor === alteradoDesde)
          throw new ErroApiExterna('A API externa repetiu o cursor da página.', false);
        alteradoDesde = resposta.proximo_cursor;
      }
      const pacote = pacoteVazio();
      const ocorrencias: OcorrenciaCarga[] = [];
      itens.forEach((item, indice) => adicionarItemAoPacote(item, indice + 1, pacote, ocorrencias));
      const hashPacote = createHash('sha256').update(JSON.stringify(itens)).digest('hex');
      const gravada = await transacao(this.banco, async (conexao) => {
        const { relatorio, cargaId } = await processarCarga(conexao, this.protetor, pacote, {
          canal: 'api',
          modo: modoEfetivo,
          usuarioId,
          gravar: true,
          hashPacote,
          tabelas: TABELAS_CARGA,
          ocorrenciasLeitura: ocorrencias,
          protegerArquivoDesde: estado.ultimo_sucesso_em,
          gravarComOcorrencias: true,
        });
        const resumo = resumir(modoEfetivo, itens.length, relatorio, cargaId !== null);
        const agora = this.relogio();
        await conexao.query(
          `UPDATE importacao.pull_estado SET cursor = $1, ultimo_sucesso_em = $2, proximo_previsto_em = $3,
            falhas_consecutivas = 0, suspenso_ate = NULL, ultimo_resultado = $4, ultima_carga_id = COALESCE($5, ultima_carga_id)
          WHERE id = 1`,
          [cursorFinal, agora, proximoPull(config, agora), resumo, cargaId],
        );
        await conexao.query(
          `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, detalhes)
          VALUES ($1, 'pull_concluido', 'carga', $2, $3::jsonb)`,
          [
            usuarioId,
            cargaId,
            JSON.stringify({ modo: modoEfetivo, itens: itens.length, agendado: usuarioId === null }),
          ],
        );
        return cargaId !== null;
      });
      if (gravada) await atualizarEstatisticasNucleo(this.banco);
    } catch (falha) {
      const motivo =
        falha instanceof ErroApiExterna
          ? falha.message
          : 'Falha ao gravar o pull; nada foi gravado. Consulte o registro do serviço.';
      if (!(falha instanceof ErroApiExterna))
        this.logger.error(`Falha ao gravar o pull: ${falha instanceof Error ? falha.name : 'erro'}.`);
      const agora = this.relogio();
      await this.banco.query(
        `UPDATE importacao.pull_estado SET falhas_consecutivas = falhas_consecutivas + 1,
          suspenso_ate = CASE WHEN falhas_consecutivas + 1 >= $1 THEN $2::timestamptz + make_interval(mins => $3) ELSE suspenso_ate END,
          ultimo_resultado = $4, proximo_previsto_em = $5
        WHERE id = 1`,
        [
          LIMITE_FALHAS_DISJUNTOR,
          agora,
          config.pausaDisjuntorMinutos,
          motivo.slice(0, 300),
          proximoPull(config, agora),
        ],
      );
      await this.banco.query(
        `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, detalhes)
        VALUES ($1, 'pull_falhou', 'pull', $2::jsonb)`,
        [usuarioId, JSON.stringify({ modo: modoEfetivo, agendado: usuarioId === null })],
      );
      this.logger.warn(`Pull ${modoEfetivo} falhou: ${motivo}`);
    }
  }
}
