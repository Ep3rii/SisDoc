import {
  aplicarAjustesCadastro,
  type DadosFontePreviaDof,
  type RascunhoDof,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import {
  comPrefixo,
  EMISSAO_NAO_CONFIRMADA,
  EMISSAO_SEM_RESPOSTA,
  PREFIXOS_RASCUNHO_SALVO,
} from '../../compartilhado/erro-gesto-composto';
import { recusaPorModeloSemAprovacao } from '../../compartilhado/glossario';
import { memoriaFiltros } from '../../documentos/memoria-filtros';
import { api, ErroApi } from '../../infraestrutura/api';
import type { ContextoGestosDof, PassosGravacaoDof } from './gravacao-dof';

/** Campos da fonte que a prévia mostrou e que a conferência e a emissão conferem de novo (dados-previa). */
const CAMPOS_CONFERIDOS = [
  'nome',
  'matricula',
  'cpf',
  'nascimento',
  'nomeMae',
  'regimeJuridico',
  'cargo',
  'referencia',
  'orgao',
  'admissao',
  'numeroVinculo',
  'situacao',
] as const;

const MUDOU_NA_VERIFICACAO = 'O rascunho mudou durante a verificação. Reabra-o e confira a prévia de novo.';

function comPendencias(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.message.startsWith('há pendências');
}

/** Fonte atual pela API (dados-previa), conferida contra a que a prévia mostrou ao operador. */
async function fonteConferidaDof(ctx: ContextoGestosDof, salvo: RascunhoDof): Promise<DadosFontePreviaDof> {
  const fonte = await api.obterPreviaDof(salvo.id);
  if (fonte.documentoId !== salvo.id || fonte.revisao !== salvo.revisao) throw new ErroApi(409, MUDOU_NA_VERIFICACAO);
  if (!ctx.fonteCompleta) return fonte;
  const mostrada = ctx.fonteCompleta as unknown as Record<string, unknown>;
  const atual = aplicarAjustesCadastro(fonte, ctx.ajustesCadastro) as unknown as Record<string, unknown>;
  if (CAMPOS_CONFERIDOS.some((campo) => (mostrada[campo] ?? null) !== (atual[campo] ?? null))) {
    throw new ErroApi(409, 'Os dados do servidor mudaram desde a prévia. Confira a prévia de novo antes de continuar.');
  }
  return fonte;
}

/** Verificação do servidor (pendências) com a prova da fonte conferida; bloqueios impedem conferir e emitir. */
async function verificarDof(
  ctx: ContextoGestosDof,
  salvo: RascunhoDof,
): Promise<{ provaFonte: string; provaRelatorio: string }> {
  const fonte = await fonteConferidaDof(ctx, salvo);
  const relatorio = await api.verificarPreconferenciaDof(salvo.id, fonte.provaFonte);
  if (relatorio.documentoId !== salvo.id || relatorio.revisao !== salvo.revisao || !relatorio.provaRelatorio) {
    throw new ErroApi(409, MUDOU_NA_VERIFICACAO);
  }
  if (relatorio.bloqueios.length) {
    throw new ErroApi(409, `há pendências: ${relatorio.bloqueios.map((item) => item.mensagem).join(' ')}`);
  }
  return { provaFonte: fonte.provaFonte, provaRelatorio: relatorio.provaRelatorio };
}

/** "Salvar e encaminhar": grava, se houver alteração, e encaminha com a revisão devolvida (§4). */
export async function encaminharDof(
  ctx: ContextoGestosDof,
  passos: PassosGravacaoDof,
  destinatarioId: string,
  destinatarioNome: string,
): Promise<boolean> {
  const salvouAgora = !ctx.rascunho || ctx.naoSalvo;
  const salvo = await passos.gravar('encaminhar');
  if (!salvo) return false;
  try {
    ctx.onLimpar();
    ctx.setOcupado('encaminhar');
    const atualizado = await api.encaminharRascunhoDof(ctx.csrf, salvo.id, { revisao: salvo.revisao, destinatarioId });
    if (!ctx.ativa.current) return false;
    memoriaFiltros.guardarCoordenador(destinatarioId);
    passos.aplicarSalvo(atualizado);
    ctx.setPreviaRevisada(null);
    ctx.setMensagem(
      `DOF encaminhada a ${destinatarioNome} para conferência. Você pode retirar o encaminhamento enquanto o coordenador não agir.`,
    );
    return true;
  } catch (erro) {
    if (ctx.ativa.current) ctx.onErro(salvouAgora ? comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.encaminhar) : erro);
    return false;
  } finally {
    if (ctx.ativa.current) ctx.setOcupado(null);
  }
}

/** Erro mostrado quando a emissão falha; "há pendências" sem nada salvo agora ganha o próprio prefixo. */
function falhaDaEmissao(erro: unknown, salvouAgora: boolean): unknown {
  const falha = erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, EMISSAO_SEM_RESPOSTA) : erro;
  if (salvouAgora) return comPrefixo(falha, PREFIXOS_RASCUNHO_SALVO.emitir);
  return comPendencias(falha) ? comPrefixo(falha, 'A emissão não foi feita: ') : falha;
}

function informarFalhaDaEmissao(ctx: ContextoGestosDof, erro: unknown, salvouAgora: boolean): void {
  if (!recusaPorModeloSemAprovacao(erro)) {
    ctx.onErro(falhaDaEmissao(erro, salvouAgora));
    return;
  }
  ctx.setModeloSemAprovacao(true);
  if (salvouAgora) ctx.onErro(comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.emitir));
}

/** "Emitir agora" já confirmado no diálogo: grava, se preciso, verifica e emite direto (emissão direta, R2). */
export async function emitirDof(ctx: ContextoGestosDof, passos: PassosGravacaoDof): Promise<SituacaoEmissao | null> {
  const salvouAgora = !ctx.rascunho || ctx.naoSalvo;
  const salvo = await passos.gravar('emitir');
  if (!salvo) return null;
  try {
    ctx.onLimpar();
    ctx.setOcupado('emitir');
    const provas = await verificarDof(ctx, salvo);
    // A chave de idempotência só muda com a revisão: repetir a emissão da mesma revisão não gera outro número.
    if (ctx.chaveEmissao.current?.revisao !== salvo.revisao) {
      ctx.chaveEmissao.current = { revisao: salvo.revisao, valor: crypto.randomUUID() };
    }
    const situacao = await api.emitirDof(ctx.csrf, salvo.id, ctx.chaveEmissao.current.valor, {
      revisao: salvo.revisao,
      provaFonte: provas.provaFonte,
      provaRelatorio: provas.provaRelatorio,
      revisaoConfirmada: true,
    });
    if (situacao.documentoId !== salvo.id) throw new ErroApi(0, EMISSAO_NAO_CONFIRMADA);
    return ctx.ativa.current ? situacao : null;
  } catch (erro) {
    if (ctx.ativa.current) informarFalhaDaEmissao(ctx, erro, salvouAgora);
    return null;
  } finally {
    if (ctx.ativa.current) ctx.setOcupado(null);
  }
}

function falhaDaConferencia(erro: unknown, salvouAgora: boolean): unknown {
  if (salvouAgora) return comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.conferir);
  return comPendencias(erro) ? comPrefixo(erro, 'A conferência não foi feita: ') : erro;
}

/** "Salvar e conferir" (o autor confere a própria DOF, sem emitir; R14). */
export async function conferirDof(ctx: ContextoGestosDof, passos: PassosGravacaoDof): Promise<boolean> {
  const salvouAgora = !ctx.rascunho || ctx.naoSalvo;
  const salvo = await passos.gravar('conferir');
  if (!salvo) return false;
  try {
    ctx.onLimpar();
    ctx.setOcupado('conferir');
    const provas = await verificarDof(ctx, salvo);
    const resposta = await api.conferirDof(ctx.csrf, salvo.id, { revisao: salvo.revisao, ...provas, confirmar: true });
    if (resposta.documentoId !== salvo.id || resposta.revisao !== salvo.revisao + 1) {
      throw new ErroApi(
        0,
        'Não foi possível confirmar a conferência. Consulte as DOFs conferidas antes de tentar novamente.',
      );
    }
    return ctx.ativa.current;
  } catch (erro) {
    if (ctx.ativa.current) ctx.onErro(falhaDaConferencia(erro, salvouAgora));
    return false;
  } finally {
    if (ctx.ativa.current) ctx.setOcupado(null);
  }
}

function falhaDoRecolhimento(erro: unknown): unknown {
  return erro instanceof ErroApi && erro.status === 0
    ? new ErroApi(0, 'Não foi possível confirmar a operação. Reabra o rascunho e confira antes de tentar novamente.')
    : erro;
}

/** Retirada do encaminhamento pelo autor, com motivo, enquanto o coordenador não agir. */
export async function recolherDof(
  ctx: ContextoGestosDof,
  passos: PassosGravacaoDof,
  motivoRetirada: string,
): Promise<boolean> {
  const { rascunho } = ctx;
  if (!rascunho) return false;
  try {
    ctx.onLimpar();
    ctx.setOcupado('recolher');
    const atualizado = await api.recolherRascunhoDof(ctx.csrf, rascunho.id, {
      revisao: rascunho.revisao,
      motivo: motivoRetirada,
    });
    if (!ctx.ativa.current) return false;
    passos.aplicarSalvo(atualizado);
    ctx.setMensagem(`Encaminhamento retirado na revisão ${atualizado.revisao}. O rascunho pode voltar a ser editado.`);
    return true;
  } catch (erro) {
    if (ctx.ativa.current) ctx.onErro(falhaDoRecolhimento(erro));
    return false;
  } finally {
    if (ctx.ativa.current) ctx.setOcupado(null);
  }
}
