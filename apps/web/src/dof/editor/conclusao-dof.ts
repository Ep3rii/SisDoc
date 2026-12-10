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
async function fonteConferidaDof(contexto: ContextoGestosDof, salvo: RascunhoDof): Promise<DadosFontePreviaDof> {
  const fonte = await api.obterPreviaDof(salvo.id);
  if (fonte.documentoId !== salvo.id || fonte.revisao !== salvo.revisao) throw new ErroApi(409, MUDOU_NA_VERIFICACAO);
  if (!contexto.fonteCompleta) return fonte;
  const mostrada = contexto.fonteCompleta as unknown as Record<string, unknown>;
  const atual = aplicarAjustesCadastro(fonte, contexto.ajustesCadastro) as unknown as Record<string, unknown>;
  if (CAMPOS_CONFERIDOS.some((campo) => (mostrada[campo] ?? null) !== (atual[campo] ?? null))) {
    throw new ErroApi(409, 'Os dados do servidor mudaram desde a prévia. Confira a prévia de novo antes de continuar.');
  }
  return fonte;
}

/** Verificação do servidor (pendências) com a prova da fonte conferida; bloqueios impedem conferir e emitir. */
async function verificarDof(
  contexto: ContextoGestosDof,
  salvo: RascunhoDof,
): Promise<{ provaFonte: string; provaRelatorio: string }> {
  const fonte = await fonteConferidaDof(contexto, salvo);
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
  contexto: ContextoGestosDof,
  passos: PassosGravacaoDof,
  destinatarioId: string,
  destinatarioNome: string,
): Promise<boolean> {
  const salvouAgora = !contexto.rascunho || contexto.naoSalvo;
  const salvo = await passos.gravar('encaminhar');
  if (!salvo) return false;
  try {
    contexto.onLimpar();
    contexto.setOcupado('encaminhar');
    const atualizado = await api.encaminharRascunhoDof(contexto.csrf, salvo.id, {
      revisao: salvo.revisao,
      destinatarioId,
    });
    if (!contexto.ativa.current) return false;
    memoriaFiltros.guardarCoordenador(destinatarioId);
    passos.aplicarSalvo(atualizado);
    contexto.setPreviaRevisada(null);
    contexto.setMensagem(
      `DOF encaminhada a ${destinatarioNome} para conferência. Você pode retirar o encaminhamento enquanto o coordenador não agir.`,
    );
    return true;
  } catch (erro) {
    if (contexto.ativa.current)
      contexto.onErro(salvouAgora ? comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.encaminhar) : erro);
    return false;
  } finally {
    if (contexto.ativa.current) contexto.setOcupado(null);
  }
}

/** Erro mostrado quando a emissão falha; "há pendências" sem nada salvo agora ganha o próprio prefixo. */
function falhaDaEmissao(erro: unknown, salvouAgora: boolean): unknown {
  const falha = erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, EMISSAO_SEM_RESPOSTA) : erro;
  if (salvouAgora) return comPrefixo(falha, PREFIXOS_RASCUNHO_SALVO.emitir);
  return comPendencias(falha) ? comPrefixo(falha, 'A emissão não foi feita: ') : falha;
}

function informarFalhaDaEmissao(contexto: ContextoGestosDof, erro: unknown, salvouAgora: boolean): void {
  if (!recusaPorModeloSemAprovacao(erro)) {
    contexto.onErro(falhaDaEmissao(erro, salvouAgora));
    return;
  }
  contexto.setModeloSemAprovacao(true);
  if (salvouAgora) contexto.onErro(comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.emitir));
}

/** "Emitir agora" já confirmado no diálogo: grava, se preciso, verifica e emite direto (emissão direta, R2). */
export async function emitirDof(
  contexto: ContextoGestosDof,
  passos: PassosGravacaoDof,
): Promise<SituacaoEmissao | null> {
  const salvouAgora = !contexto.rascunho || contexto.naoSalvo;
  const salvo = await passos.gravar('emitir');
  if (!salvo) return null;
  try {
    contexto.onLimpar();
    contexto.setOcupado('emitir');
    const provas = await verificarDof(contexto, salvo);
    // A chave de idempotência só muda com a revisão: repetir a emissão da mesma revisão não gera outro número.
    if (contexto.chaveEmissao.current?.revisao !== salvo.revisao) {
      contexto.chaveEmissao.current = { revisao: salvo.revisao, valor: crypto.randomUUID() };
    }
    const situacao = await api.emitirDof(contexto.csrf, salvo.id, contexto.chaveEmissao.current.valor, {
      revisao: salvo.revisao,
      provaFonte: provas.provaFonte,
      provaRelatorio: provas.provaRelatorio,
      revisaoConfirmada: true,
    });
    if (situacao.documentoId !== salvo.id) throw new ErroApi(0, EMISSAO_NAO_CONFIRMADA);
    return contexto.ativa.current ? situacao : null;
  } catch (erro) {
    if (contexto.ativa.current) informarFalhaDaEmissao(contexto, erro, salvouAgora);
    return null;
  } finally {
    if (contexto.ativa.current) contexto.setOcupado(null);
  }
}

function falhaDaConferencia(erro: unknown, salvouAgora: boolean): unknown {
  if (salvouAgora) return comPrefixo(erro, PREFIXOS_RASCUNHO_SALVO.conferir);
  return comPendencias(erro) ? comPrefixo(erro, 'A conferência não foi feita: ') : erro;
}

/** "Salvar e conferir" (o autor confere a própria DOF, sem emitir; R14). */
export async function conferirDof(contexto: ContextoGestosDof, passos: PassosGravacaoDof): Promise<boolean> {
  const salvouAgora = !contexto.rascunho || contexto.naoSalvo;
  const salvo = await passos.gravar('conferir');
  if (!salvo) return false;
  try {
    contexto.onLimpar();
    contexto.setOcupado('conferir');
    const provas = await verificarDof(contexto, salvo);
    const resposta = await api.conferirDof(contexto.csrf, salvo.id, {
      revisao: salvo.revisao,
      ...provas,
      confirmar: true,
    });
    if (resposta.documentoId !== salvo.id || resposta.revisao !== salvo.revisao + 1) {
      throw new ErroApi(
        0,
        'Não foi possível confirmar a conferência. Consulte as DOFs conferidas antes de tentar novamente.',
      );
    }
    return contexto.ativa.current;
  } catch (erro) {
    if (contexto.ativa.current) contexto.onErro(falhaDaConferencia(erro, salvouAgora));
    return false;
  } finally {
    if (contexto.ativa.current) contexto.setOcupado(null);
  }
}

function falhaDoRecolhimento(erro: unknown): unknown {
  return erro instanceof ErroApi && erro.status === 0
    ? new ErroApi(0, 'Não foi possível confirmar a operação. Reabra o rascunho e confira antes de tentar novamente.')
    : erro;
}

/** Retirada do encaminhamento pelo autor, com motivo, enquanto o coordenador não agir. */
export async function recolherDof(
  contexto: ContextoGestosDof,
  passos: PassosGravacaoDof,
  motivoRetirada: string,
): Promise<boolean> {
  const { rascunho } = contexto;
  if (!rascunho) return false;
  try {
    contexto.onLimpar();
    contexto.setOcupado('recolher');
    const atualizado = await api.recolherRascunhoDof(contexto.csrf, rascunho.id, {
      revisao: rascunho.revisao,
      motivo: motivoRetirada,
    });
    if (!contexto.ativa.current) return false;
    passos.aplicarSalvo(atualizado);
    contexto.setMensagem(
      `Encaminhamento retirado na revisão ${atualizado.revisao}. O rascunho pode voltar a ser editado.`,
    );
    return true;
  } catch (erro) {
    if (contexto.ativa.current) contexto.onErro(falhaDoRecolhimento(erro));
    return false;
  } finally {
    if (contexto.ativa.current) contexto.setOcupado(null);
  }
}
