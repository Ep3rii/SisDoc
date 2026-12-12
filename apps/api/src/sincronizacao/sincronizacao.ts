// Pull da API externa (spec 000-baseline, US6; contracts/api-pull.md).
// O pull lê todas as páginas, monta um pacote interno e grava pela importação única
// (`processarCarga`, canal `api`): mesmo bloqueio, mesmo relatório e mesmo desfazer das cargas de arquivo.
import { ConflictException, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Configuracao, ConfiguracaoSincronizacao, ModoPull, SituacaoSincronizacao } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { atualizarEstatisticasNucleo } from '../importacao/estatisticas';
import { RegistroEventos } from '../infraestrutura/registro-eventos';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { estaSuspenso, proximoPull } from './agenda-pull';
import { ClienteApiSincronizacao, type OpcoesClienteApi } from './cliente-api';
import { ErroApiExterna } from './erro-api-externa';
import {
  auditarPullFalhou,
  auditarPullSolicitado,
  definirProximoPrevisto,
  lerEstadoPull,
  registrarFalhaPull,
  registrarTentativa,
  type LinhaEstado,
} from './estado-pull';
import { buscarItensDaApi, gravarResultadoPull, montarPacoteDoPull } from './execucao-pull';
import {
  LIMITE_FALHAS_DISJUNTOR,
  MENSAGEM_NAO_CONFIGURADA,
  MENSAGEM_PULL_EM_ANDAMENTO,
  montarSituacao,
} from './situacao-pull';

export { periodoMinutos, proximoPull } from './agenda-pull';
export { LIMITE_FALHAS_DISJUNTOR, MENSAGEM_NAO_CONFIGURADA } from './situacao-pull';

const VERIFICACAO_AGENDA_MS = 60000;

@Injectable()
export class SincronizacaoService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly registro: RegistroEventos;
  private readonly protetor: ProtetorDados;
  private readonly config: ConfiguracaoSincronizacao | undefined;
  private execucao: Promise<void> | null = null;
  private encerrando = false;
  private temporizador: NodeJS.Timeout | null = null;
  /** Ajustes para testes: espera entre repetições e leitura da credencial. */
  opcoesCliente: OpcoesClienteApi = {};

  /**
   * O relógio chega pelo construtor para que a agenda, o disjuntor e o próximo pull decidam com a
   * mesma hora; a espera pedida pelo servidor (Retry-After) é lida à parte, no cliente HTTP.
   */
  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
    registro: RegistroEventos = new RegistroEventos(),
    private readonly relogio: () => Date = () => new Date(),
  ) {
    this.registro = registro.paraContexto('Pull');
    this.protetor = new ProtetorDados(configuracao.chaves);
    this.config = configuracao.sincronizacao;
  }

  /** Sem configuração não há agenda. Ao subir, faz no máximo um pull de recuperação. */
  onApplicationBootstrap(): void {
    if (!this.config || process.env.SISDOC_SINCRONIZACAO_AGENDADA === 'desligado') return;
    void this.recuperarAoSubir().catch(() => this.registro.erro('pull_agenda_inicial_falhou'));
    this.temporizador = setInterval(() => {
      void this.verificarAgenda().catch(() => this.registro.erro('pull_agenda_falhou'));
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

  private situacaoAtual(estado: LinhaEstado | null): SituacaoSincronizacao {
    return montarSituacao(this.config, estado, this.relogio().getTime(), this.execucao !== null);
  }

  /** Situação para todos os perfis (aviso de atraso); não consulta a API externa. */
  async situacao(sessao: SessaoAutenticada): Promise<SituacaoSincronizacao> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_situacao_sincronizacao'));
      return this.situacaoAtual(this.config ? await lerEstadoPull(cliente) : null);
    });
  }

  /** Pull manual pedido pelo administrador; roda em segundo plano e devolve a situação. */
  async iniciar(sessao: SessaoAutenticada, ip: string, modo: ModoPull): Promise<SituacaoSincronizacao> {
    const situacao = await transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('administrar_sincronizacao'));
      if (!this.config) throw new ConflictException(MENSAGEM_NAO_CONFIGURADA);
      if (this.execucao || this.encerrando) throw new ConflictException(MENSAGEM_PULL_EM_ANDAMENTO);
      const estado = await lerEstadoPull(cliente);
      // O relógio só é consultado quando há suspensão registrada.
      if (estado.suspenso_ate && estaSuspenso(estado.suspenso_ate, this.relogio().getTime())) {
        throw new ConflictException(
          `O pull está suspenso após ${LIMITE_FALHAS_DISJUNTOR} falhas seguidas até ` +
            `${estado.suspenso_ate.toISOString()}. Verifique a API externa e a credencial.`,
        );
      }
      await auditarPullSolicitado(cliente, sessao.usuario.id, ip, modo);
      return this.situacaoAtual(estado);
    });
    if (this.execucao) throw new ConflictException(MENSAGEM_PULL_EM_ANDAMENTO);
    this.disparar(modo, sessao.usuario.id);
    return { ...situacao, emAndamento: true };
  }

  /** Ao subir: se a hora prevista passou com o serviço parado, um único pull de recuperação. */
  async recuperarAoSubir(): Promise<void> {
    const config = this.config;
    if (!config) return;
    const agora = this.relogio();
    const estado = await transacao(this.banco, (cliente) => lerEstadoPull(cliente));
    if (!estado.proximo_previsto_em) {
      await definirProximoPrevisto(this.banco, proximoPull(config, agora));
      return;
    }
    if (estado.proximo_previsto_em.getTime() <= agora.getTime()) await this.verificarAgenda();
  }

  /** Executa o pull agendado quando a hora prevista chegou e o disjuntor não está aberto. */
  async verificarAgenda(): Promise<void> {
    if (!this.config || this.execucao || this.encerrando) return;
    const agora = this.relogio();
    const estado = await transacao(this.banco, (cliente) => lerEstadoPull(cliente));
    if (estaSuspenso(estado.suspenso_ate, agora.getTime())) return;
    if (!estado.proximo_previsto_em || estado.proximo_previsto_em.getTime() > agora.getTime()) return;
    if (this.execucao) return;
    this.disparar('incremental', null);
    await this.aguardarExecucao();
  }

  private disparar(modo: ModoPull, usuarioId: string | null): void {
    const execucao: Promise<void> = this.executar(modo, usuarioId)
      .catch(() => {
        this.registro.erro('pull_resultado_nao_registrado', { modo });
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
      const atual = await lerEstadoPull(cliente, true);
      await registrarTentativa(cliente, inicio);
      return atual;
    });
    // Sem cursor guardado, o primeiro pull é completo.
    const modoEfetivo: ModoPull = modo === 'incremental' && !estado.cursor ? 'completa' : modo;
    try {
      const cliente = new ClienteApiSincronizacao(config, this.opcoesCliente);
      const { itens, cursorFinal } = await buscarItensDaApi(cliente, modoEfetivo, estado.cursor);
      const montado = montarPacoteDoPull(itens);
      const dados = {
        ...montado,
        modoEfetivo,
        usuarioId,
        quantidadeItens: itens.length,
        cursorFinal,
        protegerArquivoDesde: estado.ultimo_sucesso_em,
      };
      const gravada = await gravarResultadoPull(this.banco, this.protetor, config, dados, () => this.relogio());
      if (gravada) await atualizarEstatisticasNucleo(this.banco);
    } catch (falha) {
      await this.registrarFalha(config, modoEfetivo, usuarioId, falha);
    }
  }

  /** Fora de transação: conta a falha, audita e registra no log do serviço. */
  private async registrarFalha(
    config: ConfiguracaoSincronizacao,
    modoEfetivo: ModoPull,
    usuarioId: string | null,
    falha: unknown,
  ): Promise<void> {
    const motivo =
      falha instanceof ErroApiExterna
        ? falha.message
        : 'Falha ao gravar o pull; nada foi gravado. Consulte o registro do serviço.';
    if (!(falha instanceof ErroApiExterna)) {
      this.registro.erro('pull_gravacao_falhou', {
        modo: modoEfetivo,
        erro: falha instanceof Error ? falha.constructor.name : 'desconhecido',
      });
    }
    const agora = this.relogio();
    await registrarFalhaPull(this.banco, {
      agora,
      pausaDisjuntorMinutos: config.pausaDisjuntorMinutos,
      motivo,
      proximoPrevisto: proximoPull(config, agora),
    });
    await auditarPullFalhou(this.banco, usuarioId, modoEfetivo);
    // O motivo é sempre um texto fixo do código: ErroApiExterna só é criado com mensagens fixas
    // (no máximo com o status HTTP numérico), nunca com corpo ou cabeçalhos da API externa.
    this.registro.aviso('pull_falhou', { modo: modoEfetivo, motivo });
  }
}
