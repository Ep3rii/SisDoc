import {
  aplicarAjustesCadastro,
  criarRascunhoDofSchema,
  dataFuncionalSchema,
  processoCorrespondeMascara,
  referenciaServidorSchema,
  salvarRascunhoDofSchema,
  solicitarCalculoDofSchema,
  type AjustesCadastro,
  type AnoCalculo,
  type BlocoRascunhoDof,
  type DadosFontePreviaDof,
  type RascunhoDof,
  type ReferenciaServidor,
  type ResultadoCalculoDof,
  type SalvarRascunhoDof,
  type SituacaoEmissao,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { calcularPreviaDof, nivelDof } from '@sisdoc/calculo';
import { renderizarPreviaDof } from '@sisdoc/templates';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { EtapaDof } from '../aplicacao/rotas';
import { recusaPorModeloSemAprovacao } from '../compartilhado/glossario';
import { memoriaFiltros } from '../documentos/memoria-filtros';
import { api, ErroApi, requisitar, validar } from '../infraestrutura/api';
import { campos, chaveCelula, type Campo, type Props, type ValoresAno } from './contexto-editor-dof';

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const SEM_CONEXAO = 'Não foi possível confirmar a gravação. Reabra seus rascunhos e confira antes de tentar novamente.';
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

/** Estado de edição comparável: o que o operador digitou, para saber se há alteração não salva. */
function retrato(dados: unknown): string {
  return JSON.stringify(dados);
}

/** Texto canônico (chaves em ordem) para comparar pedidos sem depender da ordem das propriedades. */
function canonico(dados: unknown): string {
  return JSON.stringify(dados, (_chave, valor: unknown) =>
    valor && typeof valor === 'object' && !Array.isArray(valor)
      ? Object.fromEntries(Object.entries(valor as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : valor,
  );
}

/**
 * O pedido normalizado é igual ao gravado nos campos que a API compara (`mudancas`): período, acumulado anterior,
 * ajustes do cadastro e anos. Diferenças só no texto da tela (um "0" apagado e confirmado como zero, um ano que saiu do
 * período) não são alteração: a API responderia "Nenhuma alteração foi identificada no rascunho." (achado 0 da revisão).
 */
function mesmoPedido(atual: SolicitarCalculoDof, salvo: SolicitarCalculoDof): boolean {
  const essencial = (entrada: SolicitarCalculoDof) =>
    canonico({
      inicio: entrada.inicio,
      fim: entrada.fim,
      acumuladoAnterior: entrada.acumuladoAnterior ?? null,
      ajustesCadastro: entrada.ajustesCadastro ?? null,
      anos: [...entrada.anos].sort((a, b) => a.ano - b.ano),
    });
  return essencial(atual) === essencial(salvo);
}

/** Valores da tabela a partir do pedido salvo (rascunho antigo ou recém-salvo): nada se perde (FR-014). */
function valoresDe(entrada: SolicitarCalculoDof | undefined): Record<number, ValoresAno> {
  const registros: Record<number, ValoresAno> = {};
  for (const ano of entrada?.anos ?? []) {
    const preenchidos: ValoresAno = {};
    for (const [campo] of campos) preenchidos[campo] = String(ano[campo]);
    registros[ano.ano] = preenchidos;
  }
  return registros;
}

/** Mensagem de erro que preserva o status (409 avisado na tela, nunca sobrescrito em silêncio). */
function comPrefixo(erro: unknown, prefixo: string): ErroApi {
  if (erro instanceof ErroApi) return new ErroApi(erro.status, `${prefixo}${erro.message}`);
  return new ErroApi(0, `${prefixo}${erro instanceof Error ? erro.message : 'falha inesperada.'}`);
}

type PreviaLocal = { resultado: ResultadoCalculoDof; erro?: undefined } | { erro: string; resultado?: undefined };
export type Gesto = 'salvar' | 'encaminhar' | 'emitir' | 'conferir' | 'recolher' | 'confirmar-inicio';
export type Pendencia = { id: string; etapa: EtapaDof; mensagem: string; alvo?: string };

/**
 * Estado único do assistente da DOF (fatia 10; contracts/rascunho-dof-gravacao.md §4): 3 etapas, alterações não salvas
 * de cálculo, texto e processo juntas, uma gravação (botão ou Ctrl+S) com no máximo um motivo e os gestos compostos
 * "Salvar e encaminhar", "Emitir agora" e "Salvar e conferir". Nada é gravado sem o operador pedir.
 */
export function useEditorDof(props: Props) {
  const {
    pessoaId,
    vinculoId,
    nome,
    matricula,
    admissao,
    csrf,
    podeSalvar,
    somenteLeitura = false,
    rascunhoInicial,
    etapaInicial,
    onEtapa,
    onSalvo,
    onErro,
    onLimpar,
    onPendente,
  } = props;
  const id = useId();
  const [etapa, setEtapaInterna] = useState<EtapaDof>(etapaInicial ?? 'lancamentos');
  const etapaAvisada = useRef(etapa);
  const avisarEtapa = useRef(onEtapa);
  avisarEtapa.current = onEtapa;
  useEffect(() => {
    if (etapaAvisada.current === etapa) return;
    etapaAvisada.current = etapa;
    avisarEtapa.current?.(etapa);
  }, [etapa]);
  /** Etapa trocada pelo operador: o foco vai ao título da etapa (acessibilidade). */
  const [focoEtapa, setFocoEtapa] = useState(0);
  const irPara = useCallback((destino: EtapaDof, alvo?: string) => {
    setEtapaInterna(destino);
    alvoFoco.current = alvo ?? null;
    setFocoEtapa((valor) => valor + 1);
  }, []);
  const alvoFoco = useRef<string | null>(null);
  const avisarSalvo = useRef(onSalvo);
  avisarSalvo.current = onSalvo;

  const [referencia, setReferencia] = useState<ReferenciaServidor | null>(null);
  /** Instante em que a referência cadastral foi lida: a prévia da DOF nova mostra esse horário fixo (achado 5). */
  const [referenciaLidaEm, setReferenciaLidaEm] = useState<string | null>(null);
  useEffect(() => {
    let corrente = true;
    requisitar(
      `servidores/${pessoaId}/referencias?${new URLSearchParams({ vinculoId, tipo: 'historico_funcional', limite: '1' })}`,
    )
      .then((dados) => {
        if (!corrente) return;
        setReferencia(validar(referenciaServidorSchema, dados));
        setReferenciaLidaEm(new Date().toISOString());
      })
      .catch((erro: unknown) => {
        if (corrente) onErro(erro);
      });
    return () => {
      corrente = false;
    };
  }, [pessoaId, vinculoId, onErro]);

  const [rascunho, setRascunho] = useState<RascunhoDof | null>(rascunhoInicial ?? null);
  const [ajustesCadastro, setAjustesCadastro] = useState<AjustesCadastro>(
    rascunhoInicial?.entrada.ajustesCadastro ?? {},
  );
  const admissaoFonte = admissao;
  const admissaoAtual = ajustesCadastro.admissao ?? admissaoFonte;
  const [inicio, setInicio] = useState(rascunhoInicial?.entrada.inicio ?? admissao ?? '');
  const [fim, setFim] = useState(rascunhoInicial?.entrada.fim ?? '');
  const [valores, setValores] = useState<Record<number, ValoresAno>>(() => valoresDe(rascunhoInicial?.entrada));
  const [abrangencias, setAbrangencias] = useState<Record<number, AnoCalculo['abrangencia']>>(() =>
    Object.fromEntries((rascunhoInicial?.entrada.anos ?? []).map((ano) => [ano.ano, ano.abrangencia])),
  );
  const [anteriorTs, setAnteriorTs] = useState(rascunhoInicial?.entrada.acumuladoAnterior?.ts.toString() ?? '');
  const [anteriorPf, setAnteriorPf] = useState(rascunhoInicial?.entrada.acumuladoAnterior?.pf.toString() ?? '');
  const [origemAnterior, setOrigemAnterior] = useState(rascunhoInicial?.entrada.acumuladoAnterior?.origem ?? '');
  /** Células vazias que o operador mandou tratar como zero (FR-012): vale só para essas células. */
  const [vaziosConfirmados, setVaziosConfirmados] = useState<ReadonlySet<string>>(new Set());
  /** O operador tentou avançar ou salvar com vazios: as células ficam destacadas. */
  const [destacarVazios, setDestacarVazios] = useState(false);
  const [blocos, setBlocos] = useState<BlocoRascunhoDof[]>(rascunhoInicial?.blocos ?? []);
  const [processo, setProcesso] = useState(rascunhoInicial?.processo ?? '');
  const [removerProcesso, setRemoverProcesso] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [confirmouRemocao, setConfirmouRemocao] = useState(false);
  /**
   * Conteúdo da prévia que o operador marcou como revisado: "Revisei a prévia" só vale enquanto a prévia mostrar o mesmo
   * conteúdo (achados 3 e 8). Qualquer mudança de lançamentos, textos, processo ou ajustes desfaz a marcação.
   */
  const [previaRevisada, setPreviaRevisada] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState('');
  const [ocupado, setOcupado] = useState<Gesto | null>(null);
  /** "Emitir agora" recusado porque o modelo da DOF não tem aprovação formal (mesmo estado da DTC; FR-032). */
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(false);
  const ativa = useRef(true);
  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);

  const estadoCalculo = { inicio, fim, valores, anteriorTs, anteriorPf, origemAnterior, ajustesCadastro };
  /** Retratos do que está gravado (ou do estado inicial da DOF nova): a diferença é o "não salvo". */
  const [base, setBase] = useState(() => ({
    calculo: retrato(estadoCalculo),
    blocos: retrato(rascunhoInicial?.blocos ?? []),
  }));

  const inicioEfetivo = admissaoAtual && inicio && inicio < admissaoAtual ? admissaoAtual : inicio;
  const periodoValido = Boolean(
    admissaoAtual &&
    DATA.test(inicio) &&
    DATA.test(fim) &&
    dataFuncionalSchema.safeParse(inicio).success &&
    dataFuncionalSchema.safeParse(fim).success &&
    fim >= inicio &&
    fim >= inicioEfetivo,
  );
  /** A tabela anual nasce das datas (sem "Preparar tabela"): um ano por linha do início efetivo ao fim. */
  const anos = useMemo(() => {
    if (!periodoValido) return [];
    const primeiro = Number(inicioEfetivo.slice(0, 4));
    const ultimo = Number(fim.slice(0, 4));
    return Array.from({ length: ultimo - primeiro + 1 }, (_, indice) => primeiro + indice);
  }, [periodoValido, inicioEfetivo, fim]);
  const vazios = useMemo(
    () =>
      anos.flatMap((ano) =>
        campos.filter(([campo]) => !(valores[ano]?.[campo] ?? '').trim()).map(([campo]) => chaveCelula(ano, campo)),
      ),
    [anos, valores],
  );
  const vaziosPendentes = vazios.filter((chave) => !vaziosConfirmados.has(chave));
  const acumuladoNecessario = Boolean(admissaoAtual && inicioEfetivo > admissaoAtual);
  const comAjustes = Object.keys(ajustesCadastro).length > 0 || rascunho?.entrada.ajustesCadastro !== undefined;

  /** Pedido de cálculo válido (o mesmo que a API recalcula ao salvar); `null` enquanto faltar algo. */
  const pedido = useMemo((): SolicitarCalculoDof | null => {
    if (!periodoValido || !admissaoAtual || vazios.some((chave) => !vaziosConfirmados.has(chave))) return null;
    const numeroObrigatorio = (valor: string): number => (valor.trim() !== '' ? Number(valor) : Number.NaN);
    const validacao = solicitarCalculoDofSchema.safeParse({
      pessoaId,
      vinculoId,
      inicio,
      fim,
      anos: anos.map((ano) => ({
        ano,
        abrangencia: abrangencias[ano] ?? 'intervalo_declarado',
        ...Object.fromEntries(campos.map(([campo]) => [campo, Number(valores[ano]?.[campo] || 0)])),
      })),
      ...(acumuladoNecessario
        ? {
            acumuladoAnterior: {
              ts: numeroObrigatorio(anteriorTs),
              pf: numeroObrigatorio(anteriorPf),
              origem: origemAnterior,
            },
          }
        : {}),
      confirmacaoDados: true,
      ...(comAjustes ? { ajustesCadastro } : {}),
    });
    return validacao.success ? validacao.data : null;
  }, [
    periodoValido,
    admissaoAtual,
    vazios,
    vaziosConfirmados,
    pessoaId,
    vinculoId,
    inicio,
    fim,
    anos,
    abrangencias,
    valores,
    acumuladoNecessario,
    anteriorTs,
    anteriorPf,
    origemAnterior,
    comAjustes,
    ajustesCadastro,
  ]);

  /** Totais ao vivo no navegador, com o mesmo motor da API (@sisdoc/calculo): nada é gravado. */
  const previaLocal = useMemo((): PreviaLocal => {
    if (!admissaoAtual) return { erro: 'Admissão não informada na fonte: corrija o cadastro para calcular.' };
    if (!periodoValido)
      return { erro: 'Informe o início e o fim do período; o fim não pode ser anterior ao início nem à admissão.' };
    if (vaziosPendentes.length) {
      return {
        erro: `Há ${vaziosPendentes.length} campo(s) vazio(s). Preencha os valores ou confirme o tratamento dos vazios como zero.`,
      };
    }
    if (!pedido) return { erro: 'Confira os dias anuais e o acumulado anterior (T/S, P/F e a origem).' };
    const calculado = calcularPreviaDof(
      pedido,
      admissaoAtual,
      new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }),
    );
    return calculado.resultado
      ? { resultado: calculado.resultado }
      : { erro: calculado.erro ?? 'Cálculo indisponível.' };
  }, [admissaoAtual, periodoValido, vaziosPendentes.length, pedido]);

  const anosExcluidos = rascunho
    ? rascunho.entrada.anos.map((ano) => ano.ano).filter((ano) => !anos.includes(ano))
    : [];
  // Com rascunho e pedido válido, o "alterado" do cálculo é o do pedido normalizado (o que a API compara), não o do
  // texto da tela; enquanto o pedido estiver incompleto, vale o retrato do que foi digitado.
  const calculoAlterado =
    retrato(estadoCalculo) !== base.calculo &&
    !(
      rascunho &&
      pedido &&
      admissaoAtual === rascunho.resultado.admissaoConsiderada &&
      mesmoPedido(pedido, rascunho.entrada)
    );
  const blocosAlterados = retrato(blocos) !== base.blocos;
  const processoAlterado = removerProcesso || processo.trim().toUpperCase() !== (rascunho?.processo ?? '');
  const naoSalvo = calculoAlterado || blocosAlterados || processoAlterado;
  const edicaoIndisponivel = somenteLeitura || Boolean(rascunho?.encaminhamento);
  const exigeMotivo = Boolean(rascunho) && naoSalvo;

  useEffect(() => {
    onPendente(naoSalvo || ocupado !== null);
  }, [naoSalvo, ocupado, onPendente]);

  const fonteCadastro: Omit<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'> | null = referencia
    ? {
        ...referencia.cadastro,
        consultadoEm: rascunho?.atualizadoEm ?? referenciaLidaEm ?? new Date().toISOString(),
        nivel: nivelDof(referencia.cadastro.referencia ?? '').nivel || null,
        avisoNivel: null,
      }
    : null;
  const fonteReferencia = fonteCadastro ?? { nome, matricula, admissao: admissaoFonte };
  const fonteEdicao = aplicarAjustesCadastro(fonteReferencia, ajustesCadastro);
  const fonteCompleta = fonteCadastro ? aplicarAjustesCadastro(fonteCadastro, ajustesCadastro) : null;
  if (fonteCompleta) {
    const nivel = nivelDof(fonteCompleta.referencia ?? '');
    fonteCompleta.nivel = nivel.nivel || null;
    fonteCompleta.avisoNivel = nivel.avisos.join(' ') || null;
  }
  const processoEfetivo = removerProcesso ? null : processo.trim().toUpperCase() || null;
  const mascaras = rascunho?.mascarasProcesso ?? null;
  /** Prévia montada no navegador com o que está na tela, inclusive o que ainda não foi salvo. */
  const resultadoPrevia = previaLocal.resultado;
  const html = resultadoPrevia
    ? renderizarPreviaDof({
        nome: fonteEdicao.nome,
        matricula: fonteEdicao.matricula,
        revisao: rascunho?.revisao ?? 1,
        resultado: resultadoPrevia,
        blocos,
        processo: processoEfetivo,
        ...(fonteCompleta ? { fonte: fonteCompleta } : {}),
      })
    : null;
  /**
   * Conteúdo que a prévia mostra (totais, textos, processo e dados do servidor com os ajustes), sem o número da revisão
   * e o horário da consulta: salvar exatamente o que foi revisado não desfaz a marcação; qualquer mudança de conteúdo,
   * sim.
   */
  const conteudoPrevia =
    html !== null
      ? retrato({
          resultado: resultadoPrevia,
          blocos,
          processo: processoEfetivo,
          nome: fonteEdicao.nome,
          matricula: fonteEdicao.matricula,
          fonte: fonteCompleta ? { ...fonteCompleta, consultadoEm: null } : null,
        })
      : null;
  const revisouPrevia = conteudoPrevia !== null && previaRevisada === conteudoPrevia;
  const setRevisouPrevia = (marcado: boolean) => setPreviaRevisada(marcado ? conteudoPrevia : null);

  /** Por que "Salvar" não pode gravar agora (FR-032), na ordem em que o operador resolve. */
  function motivoBloqueioSalvar(): { mensagem: string; etapa: EtapaDof; alvo?: string } | null {
    if (!podeSalvar) return { mensagem: 'Seu perfil não grava rascunhos de DOF.', etapa };
    if (edicaoIndisponivel) {
      return {
        mensagem: rascunho?.encaminhamento
          ? 'Rascunho encaminhado: retire o encaminhamento na etapa Concluir para editar.'
          : 'Somente leitura.',
        etapa,
      };
    }
    if (rascunho && !naoSalvo) return { mensagem: 'Nenhuma alteração para salvar.', etapa };
    if (!rascunho || calculoAlterado) {
      if (!admissaoAtual)
        return { mensagem: 'Admissão não informada na fonte: corrija o cadastro para calcular.', etapa: 'lancamentos' };
      if (!periodoValido) {
        return {
          mensagem: 'Informe o início e o fim do período; o fim não pode ser anterior ao início nem à admissão.',
          etapa: 'lancamentos',
          alvo: `${id}-fim`,
        };
      }
      if (vaziosPendentes.length) {
        return {
          mensagem: `Há ${vaziosPendentes.length} campo(s) vazio(s) destacado(s) na tabela anual: preencha-os ou marque a confirmação para tratá-los como zero.`,
          etapa: 'lancamentos',
          alvo: `${id}-vazios`,
        };
      }
      if (!pedido || previaLocal.erro) {
        return {
          mensagem: previaLocal.erro ?? 'Confira os dias anuais e o acumulado anterior.',
          etapa: 'lancamentos',
          alvo: `${id}-tabela`,
        };
      }
      if (anosExcluidos.length > 0 && !confirmouRemocao) {
        return {
          mensagem: 'Confirme a remoção dos anos fora do novo período antes de salvar.',
          etapa: 'lancamentos',
          alvo: `${id}-remocao`,
        };
      }
    }
    // Campo do número apagado com processo salvo: a remoção só vale com a confirmação explícita (achado 2).
    if (rascunho?.processo && !removerProcesso && !processo.trim()) {
      return {
        mensagem: 'Informe o número do processo ou confirme a remoção.',
        etapa: 'texto',
        alvo: `${id}-processo`,
      };
    }
    if (
      processoAlterado &&
      processoEfetivo !== null &&
      mascaras &&
      !mascaras.some((mascara) => processoCorrespondeMascara(processoEfetivo, mascara))
    ) {
      return {
        mensagem: 'O número do processo não corresponde às máscaras configuradas.',
        etapa: 'texto',
        alvo: `${id}-processo`,
      };
    }
    if (blocos.reduce((total, bloco) => total + bloco.texto.length, 0) > 20000) {
      return { mensagem: 'O texto total dos blocos excede o limite técnico de 20.000 caracteres.', etapa: 'texto' };
    }
    if (exigeMotivo && !motivo.trim())
      return { mensagem: 'Informe o motivo da alteração.', etapa, alvo: `${id}-motivo` };
    return null;
  }
  const bloqueioSalvar = motivoBloqueioSalvar();

  /** Valores na tela agora (não os da renderização em que o gesto começou): a resposta não sobrescreve o que veio depois. */
  const blocosNaTela = useRef(blocos);
  blocosNaTela.current = blocos;
  const processoNaTela = useRef({ processo, removerProcesso });
  processoNaTela.current = { processo, removerProcesso };

  /**
   * Novo ponto de partida depois de gravar. A base passa a ser o retrato do que foi enviado (os valores da renderização
   * em que o gesto começou); o que o operador digitou enquanto a gravação corria continua na tela como "não salvo"
   * (achado 1 da revisão: a resposta atrasada não sobrescreve um estado mais novo).
   */
  function aplicarSalvo(salvo: RascunhoDof) {
    const blocosMudaramDepois = blocosNaTela.current !== blocos;
    const processoMudouDepois =
      processoNaTela.current.processo !== processo || processoNaTela.current.removerProcesso !== removerProcesso;
    setRascunho(salvo);
    if (!blocosMudaramDepois) setBlocos(salvo.blocos);
    if (!processoMudouDepois) {
      setProcesso(salvo.processo ?? '');
      setRemoverProcesso(false);
    }
    setMotivo('');
    setConfirmouRemocao(false);
    setAbrangencias(Object.fromEntries(salvo.entrada.anos.map((ano) => [ano.ano, ano.abrangencia])));
    setBase({ calculo: retrato(estadoCalculo), blocos: retrato(blocosMudaramDepois ? blocos : salvo.blocos) });
    avisarSalvo.current?.(salvo);
  }

  const salvando = useRef(false);
  /**
   * A gravação única: `POST /documentos` no primeiro salvamento (sem motivo, D4) ou `PATCH /documentos/:id/completo`
   * com só as seções alteradas e um motivo. Devolve o rascunho gravado ou `null` (nada gravado; o motivo fica na tela).
   */
  async function gravar(gesto: Gesto = 'salvar'): Promise<RascunhoDof | null> {
    if (rascunho && !naoSalvo) return rascunho;
    if (salvando.current) return null;
    const bloqueio = bloqueioSalvar;
    if (bloqueio) {
      if (bloqueio.alvo === `${id}-vazios`) setDestacarVazios(true);
      onErro(new ErroApi(400, bloqueio.mensagem));
      if (bloqueio.alvo) irPara(bloqueio.etapa, bloqueio.alvo);
      return null;
    }
    salvando.current = true;
    try {
      onLimpar();
      setMensagem('');
      setOcupado(gesto);
      let salvo: RascunhoDof;
      if (!rascunho) {
        const criacao = criarRascunhoDofSchema.safeParse({
          calculo: pedido,
          admissaoEsperada: admissaoAtual,
          ...(blocos.length ? { blocos } : {}),
          ...(processoEfetivo ? { processo: processoEfetivo } : {}),
        });
        if (!criacao.success)
          throw new ErroApi(400, 'Confira o período, os dias anuais, os textos e o número do processo.');
        salvo = await api.criarRascunhoDof(csrf, criacao.data);
      } else {
        const corpo: Record<string, unknown> = { revisao: rascunho.revisao, motivo };
        if (calculoAlterado) {
          corpo.calculo = pedido;
          corpo.admissaoEsperada = admissaoAtual;
          if (anosExcluidos.length) corpo.anosRemovidosConfirmados = anosExcluidos;
        }
        if (blocosAlterados) corpo.blocos = blocos;
        if (processoAlterado) {
          corpo.processo = processoEfetivo;
          if (removerProcesso) corpo.confirmarRemocaoProcesso = true;
        }
        const dados = salvarRascunhoDofSchema.safeParse(corpo);
        if (!dados.success)
          throw new ErroApi(400, dados.error.issues[0]?.message ?? 'Confira as alterações e o motivo.');
        const resposta = await api.salvarRascunhoDof(csrf, rascunho.id, dados.data as SalvarRascunhoDof);
        salvo = await api.obterRascunhoDof(resposta.documentoId);
        if (salvo.revisao !== resposta.revisao) {
          throw new ErroApi(409, 'O rascunho mudou logo depois de salvo. Reabra-o antes de continuar.');
        }
      }
      if (!ativa.current) return null;
      aplicarSalvo(salvo);
      setMensagem(
        salvo.admissao !== salvo.resultado.admissaoConsiderada
          ? `Rascunho salvo na revisão ${salvo.revisao}, mas a admissão mudou na fonte. Confira os lançamentos.`
          : `Rascunho salvo na revisão ${salvo.revisao}. Ele não foi conferido nem emitido.`,
      );
      return salvo;
    } catch (erro) {
      if (ativa.current) onErro(erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, SEM_CONEXAO) : erro);
      return null;
    } finally {
      salvando.current = false;
      if (ativa.current) setOcupado(null);
    }
  }

  // Ctrl+S (ou Cmd+S) salva de qualquer etapa; nunca a página do navegador.
  const gravarAtual = useRef(gravar);
  gravarAtual.current = gravar;
  const podeGravarAtalho = podeSalvar && !edicaoIndisponivel;
  useEffect(() => {
    if (!podeGravarAtalho) return undefined;
    const atalho = (evento: KeyboardEvent) => {
      if ((evento.ctrlKey || evento.metaKey) && !evento.altKey && evento.key.toLowerCase() === 's') {
        evento.preventDefault();
        if (document.querySelector('dialog[open]')) return;
        void gravarAtual.current('salvar');
      }
    };
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, [podeGravarAtalho]);

  /** Fonte atual pela API (dados-previa), conferida contra a que a prévia mostrou ao operador. */
  async function fonteConferida(salvo: RascunhoDof): Promise<DadosFontePreviaDof> {
    const fonte = await api.obterPreviaDof(salvo.id);
    if (fonte.documentoId !== salvo.id || fonte.revisao !== salvo.revisao) {
      throw new ErroApi(409, 'O rascunho mudou durante a verificação. Reabra-o e confira a prévia de novo.');
    }
    if (fonteCompleta) {
      const mostrada = fonteCompleta as unknown as Record<string, unknown>;
      const atual = aplicarAjustesCadastro(fonte, ajustesCadastro) as unknown as Record<string, unknown>;
      if (CAMPOS_CONFERIDOS.some((campo) => (mostrada[campo] ?? null) !== (atual[campo] ?? null))) {
        throw new ErroApi(
          409,
          'Os dados do servidor mudaram desde a prévia. Confira a prévia de novo antes de continuar.',
        );
      }
    }
    return fonte;
  }

  /** "Salvar e encaminhar": grava, se houver alteração, e encaminha com a revisão devolvida (§4). */
  async function encaminhar(destinatarioId: string, destinatarioNome: string): Promise<boolean> {
    const salvouAgora = !rascunho || naoSalvo;
    const salvo = await gravar('encaminhar');
    if (!salvo) return false;
    try {
      onLimpar();
      setOcupado('encaminhar');
      const atualizado = await api.encaminharRascunhoDof(csrf, salvo.id, { revisao: salvo.revisao, destinatarioId });
      if (!ativa.current) return false;
      memoriaFiltros.guardarCoordenador(destinatarioId);
      aplicarSalvo(atualizado);
      setPreviaRevisada(null);
      setMensagem(
        `DOF encaminhada a ${destinatarioNome} para conferência. Você pode retirar o encaminhamento enquanto o coordenador não agir.`,
      );
      return true;
    } catch (erro) {
      if (ativa.current)
        onErro(salvouAgora ? comPrefixo(erro, 'Rascunho salvo; o encaminhamento não foi feito: ') : erro);
      return false;
    } finally {
      if (ativa.current) setOcupado(null);
    }
  }

  /** Verificação do servidor (pendências) com a prova da fonte conferida; bloqueios impedem conferir e emitir. */
  async function verificar(salvo: RascunhoDof) {
    const fonte = await fonteConferida(salvo);
    const relatorio = await api.verificarPreconferenciaDof(salvo.id, fonte.provaFonte);
    if (relatorio.documentoId !== salvo.id || relatorio.revisao !== salvo.revisao || !relatorio.provaRelatorio) {
      throw new ErroApi(409, 'O rascunho mudou durante a verificação. Reabra-o e confira a prévia de novo.');
    }
    if (relatorio.bloqueios.length) {
      throw new ErroApi(409, `há pendências: ${relatorio.bloqueios.map((item) => item.mensagem).join(' ')}`);
    }
    return { provaFonte: fonte.provaFonte, provaRelatorio: relatorio.provaRelatorio };
  }

  const chaveEmissao = useRef<{ revisao: number; valor: string } | null>(null);
  /** "Emitir agora" já confirmado no diálogo: grava, se preciso, verifica e emite direto (emissão direta, R2). */
  async function emitir(): Promise<SituacaoEmissao | null> {
    const salvouAgora = !rascunho || naoSalvo;
    const salvo = await gravar('emitir');
    if (!salvo) return null;
    try {
      onLimpar();
      setOcupado('emitir');
      const provas = await verificar(salvo);
      if (chaveEmissao.current?.revisao !== salvo.revisao) {
        chaveEmissao.current = { revisao: salvo.revisao, valor: crypto.randomUUID() };
      }
      const situacao = await api.emitirDof(csrf, salvo.id, chaveEmissao.current.valor, {
        revisao: salvo.revisao,
        provaFonte: provas.provaFonte,
        provaRelatorio: provas.provaRelatorio,
        revisaoConfirmada: true,
      });
      if (situacao.documentoId !== salvo.id) {
        throw new ErroApi(
          0,
          'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.',
        );
      }
      return ativa.current ? situacao : null;
    } catch (erro) {
      if (ativa.current && recusaPorModeloSemAprovacao(erro)) {
        setModeloSemAprovacao(true);
        if (salvouAgora) onErro(comPrefixo(erro, 'Rascunho salvo; a emissão não foi feita: '));
      } else if (ativa.current) {
        const falha =
          erro instanceof ErroApi && erro.status === 0
            ? new ErroApi(
                0,
                'Não foi possível confirmar a emissão. Tente novamente: a mesma solicitação não gera número duplicado.',
              )
            : erro;
        onErro(
          salvouAgora
            ? comPrefixo(falha, 'Rascunho salvo; a emissão não foi feita: ')
            : falha instanceof ErroApi && falha.message.startsWith('há pendências')
              ? comPrefixo(falha, 'A emissão não foi feita: ')
              : falha,
        );
      }
      return null;
    } finally {
      if (ativa.current) setOcupado(null);
    }
  }

  /** "Salvar e conferir" (o autor confere a própria DOF, sem emitir; R14). */
  async function conferir(): Promise<boolean> {
    const salvouAgora = !rascunho || naoSalvo;
    const salvo = await gravar('conferir');
    if (!salvo) return false;
    try {
      onLimpar();
      setOcupado('conferir');
      const provas = await verificar(salvo);
      const resposta = await api.conferirDof(csrf, salvo.id, { revisao: salvo.revisao, ...provas, confirmar: true });
      if (resposta.documentoId !== salvo.id || resposta.revisao !== salvo.revisao + 1) {
        throw new ErroApi(
          0,
          'Não foi possível confirmar a conferência. Consulte as DOFs conferidas antes de tentar novamente.',
        );
      }
      return ativa.current;
    } catch (erro) {
      if (ativa.current) {
        onErro(
          salvouAgora
            ? comPrefixo(erro, 'Rascunho salvo; a conferência não foi feita: ')
            : erro instanceof ErroApi && erro.message.startsWith('há pendências')
              ? comPrefixo(erro, 'A conferência não foi feita: ')
              : erro,
        );
      }
      return false;
    } finally {
      if (ativa.current) setOcupado(null);
    }
  }

  /** Retirada do encaminhamento pelo autor, com motivo, enquanto o coordenador não agir. */
  async function recolher(motivoRetirada: string): Promise<boolean> {
    if (!rascunho) return false;
    try {
      onLimpar();
      setOcupado('recolher');
      const atualizado = await api.recolherRascunhoDof(csrf, rascunho.id, {
        revisao: rascunho.revisao,
        motivo: motivoRetirada,
      });
      if (!ativa.current) return false;
      aplicarSalvo(atualizado);
      setMensagem(`Encaminhamento retirado na revisão ${atualizado.revisao}. O rascunho pode voltar a ser editado.`);
      return true;
    } catch (erro) {
      if (ativa.current) {
        onErro(
          erro instanceof ErroApi && erro.status === 0
            ? new ErroApi(
                0,
                'Não foi possível confirmar a operação. Reabra o rascunho e confira antes de tentar novamente.',
              )
            : erro,
        );
      }
      return false;
    } finally {
      if (ativa.current) setOcupado(null);
    }
  }

  /** Pendências de cada etapa, com o destino do "Corrigir" (FR-013); nada é corrigido sozinho. */
  const pendencias: Pendencia[] = [];
  if (!admissaoAtual)
    pendencias.push({
      id: 'admissao',
      etapa: 'lancamentos',
      mensagem: 'Admissão não informada na fonte: corrija o cadastro na origem.',
    });
  else if (!periodoValido)
    pendencias.push({
      id: 'periodo',
      etapa: 'lancamentos',
      mensagem: 'Informe o fim do período (e o início, se for diferente da admissão).',
      alvo: `${id}-fim`,
    });
  else if (vaziosPendentes.length) {
    pendencias.push({
      id: 'vazios',
      etapa: 'lancamentos',
      alvo: `${id}-vazios`,
      mensagem: `${vaziosPendentes.length} campo(s) vazio(s) na tabela anual, sem a confirmação para tratá-los como zero.`,
    });
  } else if (previaLocal.erro)
    pendencias.push({ id: 'calculo', etapa: 'lancamentos', mensagem: previaLocal.erro, alvo: `${id}-tabela` });
  if (anosExcluidos.length > 0 && calculoAlterado && !confirmouRemocao) {
    pendencias.push({
      id: 'remocao',
      etapa: 'lancamentos',
      alvo: `${id}-remocao`,
      mensagem: `Confirme a remoção de ${anosExcluidos.length} ano(s) fora do novo período.`,
    });
  }
  if (!processoEfetivo)
    pendencias.push({
      id: 'processo',
      etapa: 'texto',
      mensagem: 'Informe o número do processo.',
      alvo: `${id}-processo`,
    });
  else if (mascaras && !mascaras.some((mascara) => processoCorrespondeMascara(processoEfetivo, mascara))) {
    pendencias.push({
      id: 'mascara',
      etapa: 'texto',
      mensagem: 'O número do processo não corresponde às máscaras configuradas.',
      alvo: `${id}-processo`,
    });
  }

  function atualizarCelula(ano: number, campo: Campo, valor: string) {
    setValores((anteriores) => ({ ...anteriores, [ano]: { ...anteriores[ano], [campo]: valor } }));
    setMensagem('');
  }
  /** Cola um bloco de valores (linhas e colunas de planilha) a partir da célula; só números inteiros não negativos. */
  function colar(ano: number, campo: Campo, texto: string): boolean {
    const linhas = texto
      .replace(/\r/g, '')
      .split('\n')
      .filter((linha, indice, todas) => linha !== '' || indice < todas.length - 1);
    const matriz = linhas.map((linha) => linha.split('\t').map((celula) => celula.trim()));
    if (matriz.length === 0 || matriz.flat().some((celula) => celula !== '' && !/^\d{1,5}$/.test(celula))) {
      onErro(new ErroApi(400, 'Só é possível colar números inteiros de dias (sem letras, datas ou sinais).'));
      return false;
    }
    if (matriz.length === 1 && matriz[0].length === 1) return false;
    const coluna = campos.findIndex(([atual]) => atual === campo);
    const linhaInicial = anos.indexOf(ano);
    setValores((anteriores) => {
      const novos = { ...anteriores };
      matriz.forEach((celulas, deslocamento) => {
        const anoDestino = anos[linhaInicial + deslocamento];
        if (anoDestino === undefined) return;
        const linha = { ...novos[anoDestino] };
        celulas.forEach((celula, passo) => {
          const destino = campos[coluna + passo]?.[0];
          if (destino) linha[destino] = celula;
        });
        novos[anoDestino] = linha;
      });
      return novos;
    });
    return true;
  }
  function confirmarVazios(marcado: boolean) {
    setVaziosConfirmados(marcado ? new Set(vazios) : new Set());
  }
  function alterarCadastro(ajustes: AjustesCadastro) {
    setAjustesCadastro(ajustes);
  }
  function alterarProcesso(numero: string, remover: boolean) {
    setProcesso(numero);
    setRemoverProcesso(remover);
    setMensagem('');
  }
  function alterarBlocos(novos: BlocoRascunhoDof[]) {
    setBlocos(novos);
    setMensagem('');
  }

  return {
    id,
    etapa,
    irPara,
    focoEtapa,
    alvoFoco,
    referencia,
    rascunho,
    setRascunho: aplicarSalvo,
    nome,
    matricula,
    admissaoAtual,
    somenteLeitura,
    podeSalvar,
    edicaoIndisponivel,
    csrf,
    onErro,
    onLimpar,
    inicio,
    setInicio,
    fim,
    setFim,
    inicioEfetivo,
    periodoValido,
    anos,
    valores,
    abrangencias,
    atualizarCelula,
    colar,
    anteriorTs,
    setAnteriorTs,
    anteriorPf,
    setAnteriorPf,
    origemAnterior,
    setOrigemAnterior,
    acumuladoNecessario,
    vazios,
    vaziosPendentes,
    vaziosConfirmados,
    confirmarVazios,
    destacarVazios,
    setDestacarVazios,
    ajustesCadastro,
    alterarCadastro,
    fonteReferencia,
    fonteEdicao,
    fonteCompleta,
    blocos,
    alterarBlocos,
    processo,
    removerProcesso,
    alterarProcesso,
    processoEfetivo,
    previaLocal,
    pedido,
    anosExcluidos,
    confirmouRemocao,
    setConfirmouRemocao,
    motivo,
    setMotivo,
    exigeMotivo,
    naoSalvo,
    calculoAlterado,
    blocosAlterados,
    processoAlterado,
    bloqueioSalvar,
    gravar,
    encaminhar,
    emitir,
    conferir,
    recolher,
    ocupado,
    setOcupado,
    mensagem,
    setMensagem,
    html,
    revisouPrevia,
    setRevisouPrevia,
    pendencias,
    modeloSemAprovacao,
  };
}

export type EditorDof = ReturnType<typeof useEditorDof>;
