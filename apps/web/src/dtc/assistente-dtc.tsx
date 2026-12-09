import { calcularDtc } from '@sisdoc/calculo';
import {
  aplicarAjustesCadastro,
  conteudoDtcSchema,
  numeroProcessoSchema,
  perfilPermiteAcao,
  referenciaServidorSchema,
  fonteEmissaoDtcSchema,
  ROTULOS_DTC,
  validarConteudoDtc,
  type AcoesDocumento,
  type CamposFilaDocumento,
  type ConteudoDtc,
  type DocumentoDtc,
  type FonteEmissaoDtc,
  type PreviaDtc,
  type ReferenciaServidor,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { renderizarDocumentoDtc, renderizarPreviaDtc } from '@sisdoc/templates';
import { useEffect, useId, useMemo, useRef, useState, type Ref, type RefObject } from 'react';
import type { EtapaDtc } from '../aplicacao/rotas';
import { AvisoDoTipo, AvisoModeloSemAprovacao, avisoDoTipo } from '../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../compartilhado/datas-tabela';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { useFocoAposRecarga } from '../compartilhado/foco-apos-recarga';
import {
  DESCRICAO_EMITIR_AGORA,
  EMISSAO_INDISPONIVEL_MODELO,
  recusaPorModeloSemAprovacao,
} from '../compartilhado/glossario';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { EscolhaCoordenadorDof } from '../dof/encaminhamento-dof';
import { PainelEmissao } from '../documentos/emissao';
import { memoriaFiltros } from '../documentos/memoria-filtros';
import { api, ErroApi, requisitar, validar } from '../infraestrutura/api';
import { conteudoInicial, type Papel, type Servidor } from './contexto';
import { FaixaDevolucaoDtc } from './devolucao-dtc';
import { EtapaCargos, EtapaDados, EtapaDocumentacao, EtapaPeriodos } from './etapas-dtc';

/** Etapas da DTC por tipo (FR-020): Dados, Períodos, a do tipo (Cargos ou Documentação) e Revisar. */
export function etapasDoTipo(tipo: TipoDtc): Array<readonly [EtapaDtc, string]> {
  return [
    ['dados', 'Dados'],
    ['periodos', 'Períodos'],
    ...(tipo === 'DTC_COMISSIONADO'
      ? [['cargos', 'Cargos'] as const]
      : tipo === 'DTC_INSS'
        ? [['documentacao', 'Documentação'] as const]
        : []),
    ['revisar', 'Revisar'],
  ];
}

type Acao = 'salvar' | 'encaminhar' | 'conferir' | 'emitir' | 'recolher';
/** Pendência local ou do servidor, com a etapa de "Corrigir" e, quando houver, o campo que recebe o foco. */
type Pendencia = { id: string; etapa: EtapaDtc; mensagem: string; alvo?: string };

export type Props = {
  tipo: TipoDtc;
  servidor: Servidor;
  /** Número do vínculo, quando a tela que abriu já o conhece (a ficha); senão, vem do cadastro de referência. */
  numeroVinculo?: number | null;
  /** DTC salva (prévia da API: documento e fonte com a prova); `null` na DTC nova. */
  previaInicial: PreviaDtc | null;
  csrf: string;
  papel: Papel;
  /** Flags do item da lista (matriz + regra de linha da API). Sem elas, a DTC é da própria sessão (nova ou cópia). */
  acoes?: AcoesDocumento;
  /** Aberta pela aba Devolvidas (fatia 5): a faixa com o motivo, lido pela rota auditada. */
  devolvida?: boolean;
  /** Elegibilidade da emissão vinda da lista: o modelo sem aprovação aparece antes de qualquer tentativa. */
  emissaoItem?: CamposFilaDocumento['emissao'];
  etapaInicial?: EtapaDtc;
  focarTitulo?: boolean;
  /** Rótulo do botão de saída ("Fechar" na DTC nova; "Voltar à lista" na aberta pela lista). */
  rotuloFechar: string;
  /** Etapa trocada pelo operador: o endereço a guarda por replaceState. */
  onEtapa?: (etapa: EtapaDtc) => void;
  /** Primeiro salvamento (DTC nova): o endereço passa a ser o do documento, na etapa aberta. */
  onSalvo?: (documento: DocumentoDtc, etapa: EtapaDtc) => void;
  /** Sai do assistente; `aviso` é o resultado da ação (ex.: DTC conferida), mostrado na tela seguinte. */
  onFechar: (aviso?: string) => void;
  /** Relê a DTC salva (depois de um conflito de edição); sem ela, o botão "Recarregar a DTC" não aparece. */
  onRecarregar?: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

const numero = (valor: number | undefined) => (valor === undefined ? '—' : valor.toLocaleString('pt-BR'));
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Prefixa a mensagem da segunda chamada de um gesto composto que gravou antes ("Rascunho salvo; ..."). */
function comPrefixo(erro: unknown, prefixo: string): ErroApi {
  if (erro instanceof ErroApi) return new ErroApi(erro.status, `${prefixo}${erro.message}`);
  return new ErroApi(0, `${prefixo}${erro instanceof Error ? erro.message : 'falha inesperada.'}`);
}

/**
 * Recusa por divergência de revisão (outra aba ou outra pessoa gravou antes), a única que vira o aviso de edição
 * concorrente com "Recarregar a DTC". Os demais 409 (fonte ocupada, regra antiga, encaminhada, pendências) seguem com a
 * mensagem da API: tentar de novo ou criar uma cópia, sem descartar o que está na tela.
 */
const REVISAO_DIVERGENTE =
  /^(O rascunho foi alterado ou atingiu o limite de revisões|A revisão d[oa] (rascunho|DTC) mudou|A DTC mudou durante a verificação)/;
function conflitoDeRevisao(erro: unknown): erro is ErroApi {
  return erro instanceof ErroApi && erro.status === 409 && REVISAO_DIVERGENTE.test(erro.message);
}

/** Cadastro de referência do vínculo (sem os ajustes desta declaração), para a etapa Dados e a prévia local. */
function fonteDaReferencia(referencia: ReferenciaServidor): FonteEmissaoDtc {
  const cadastro = referencia.cadastro;
  return validar(fonteEmissaoDtcSchema, {
    rg: cadastro.rgNumero,
    rgOrgao: cadastro.rgOrgao,
    rgExpedicao: cadastro.rgExpedicao,
    nome: cadastro.nome,
    cpf: cadastro.cpf,
    nascimento: cadastro.nascimento,
    nomeMae: cadastro.nomeMae,
    nomePai: cadastro.nomePai,
    pisPasep: cadastro.pisPasep,
    tituloEleitor: cadastro.tituloEleitor,
    endereco: cadastro.endereco,
    matricula: cadastro.matricula,
    regimeJuridico: cadastro.regimeJuridico,
    cargo: cadastro.cargo,
    referencia: cadastro.referencia,
    orgao: cadastro.orgao,
    admissao: cadastro.admissao,
    numeroVinculo: cadastro.numeroVinculo,
    situacao: cadastro.situacao,
    // Sem períodos IPAM na base (R6): a DTC IPAM usa os períodos do rascunho.
    consultadoEm: new Date().toISOString(),
    periodosIpam: [],
  });
}

/** Pendências de forma, na ordem das etapas, com o campo que "Corrigir" foca (o servidor valida de novo ao gravar). */
function pendenciasDoConteudo(id: string, tipo: TipoDtc, conteudo: ConteudoDtc): Pendencia[] {
  const lista: Pendencia[] = [];
  if (conteudo.processo !== null && !numeroProcessoSchema.safeParse(conteudo.processo).success) {
    lista.push({
      id: 'processo',
      etapa: 'dados',
      alvo: `${id}-processo`,
      mensagem: 'Confira o número do processo: só letras, números, espaço, ponto, barra e hífen.',
    });
  }
  conteudo.periodos.forEach((periodo, indice) => {
    if (!DATA.test(periodo.inicio) || !DATA.test(periodo.fim)) {
      lista.push({
        id: `p${indice}-datas`,
        etapa: 'periodos',
        alvo: `${id}-p${indice}-${DATA.test(periodo.inicio) ? 'fim' : 'inicio'}`,
        mensagem: `Informe o início e o fim do ${indice + 1}º período.`,
      });
    }
    if (tipo === 'DTC_INSS' && !periodo.cargo?.trim()) {
      lista.push({
        id: `p${indice}-cargo`,
        etapa: 'periodos',
        alvo: `${id}-p${indice}-cargo`,
        mensagem: `Informe o cargo/função do ${indice + 1}º período.`,
      });
    }
  });
  if (tipo === 'DTC_COMISSIONADO') {
    conteudo.cargos.forEach((cargo, indice) => {
      if (
        ![cargo.cargo, cargo.decretoNomeacao, cargo.publicacaoNomeacao].every((valor) => valor.trim()) ||
        !DATA.test(cargo.dataEntradaExercicio)
      ) {
        lista.push({
          id: `c${indice}`,
          etapa: 'cargos',
          alvo: `${id}-c${indice}-cargo`,
          mensagem: `Complete o ${indice + 1}º cargo: cargo em comissão, decreto e publicação da nomeação e entrada em exercício.`,
        });
      }
    });
  }
  if (tipo === 'DTC_INSS' && conteudo.inss?.licencas.possui && !conteudo.inss.licencas.descricao?.trim()) {
    lista.push({
      id: 'licencas',
      etapa: 'documentacao',
      alvo: `${id}-licencas`,
      mensagem: 'Descreva as licenças e os afastamentos informados.',
    });
  }
  for (const problema of validarConteudoDtc(tipo, conteudo)) {
    const raiz = problema.caminho.split('.')[0];
    const etapa: EtapaDtc =
      raiz === 'periodos' ? 'periodos' : raiz === 'cargos' ? 'cargos' : raiz === 'inss' ? 'documentacao' : 'dados';
    if (!lista.some((item) => item.mensagem === problema.mensagem))
      lista.push({ id: `regra-${problema.caminho}`, etapa, mensagem: problema.mensagem });
  }
  if (!lista.length && !conteudoDtcSchema.safeParse(conteudo).success) {
    lista.push({
      id: 'forma',
      etapa: 'periodos',
      mensagem: 'Confira os campos das etapas: há valor fora do formato aceito.',
    });
  }
  return lista;
}

/**
 * DTC em tela única por etapas (fatia 12; US4 cenas 2 e 3; FR-020, FR-022): Dados, Períodos, Cargos (Comissionado) ou
 * Documentação (INSS) e Revisar, com a etapa no endereço, o aviso do tipo uma vez no cabeçalho, a prévia ao vivo e o
 * rodapé com os totais, o indicador de não salvo, o motivo único (só a partir do 2º salvamento) e "Salvar" (ou Ctrl+S).
 * Na etapa Revisar, "Conferi a prévia com os documentos" e um gesto — "Enviar para conferência", "Conferir" ou
 * "Emitir agora" (este, confirmado no diálogo único) — fazem no máximo uma gravação (`POST /dtc` ou `PATCH /dtc/:id`) e a
 * ação. Um conflito de revisão (outra aba ou outra pessoa) é avisado sem sobrescrever nada.
 */
export function AssistenteDtc(props: Props) {
  const { tipo, servidor, csrf, papel, onErro, onLimpar, onPendente } = props;
  const id = useId().replace(/:/g, '');
  const confirmar = useConfirmacao();
  const rotulo = ROTULOS_DTC[tipo];
  const etapas = etapasDoTipo(tipo);
  const [previa, setPrevia] = useState<PreviaDtc | null>(props.previaInicial);
  const [documento, setDocumento] = useState<DocumentoDtc | null>(props.previaInicial?.documento ?? null);
  const inicial = props.previaInicial?.documento.conteudo ?? conteudoInicial(tipo);
  const [conteudo, setConteudo] = useState<ConteudoDtc>(inicial);
  /** Retrato do que está gravado (ou do conteúdo inicial da DTC nova): o "não salvo" é a diferença. */
  const [base, setBase] = useState(() => JSON.stringify(inicial));
  const [etapa, setEtapa] = useState<EtapaDtc>(() =>
    etapas.some(([codigo]) => codigo === props.etapaInicial) ? props.etapaInicial! : 'dados',
  );
  const [focoEtapa, setFocoEtapa] = useState(0);
  const alvoFoco = useRef<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState<Acao | null>(null);
  const [mensagem, setMensagem] = useState('');
  const [conflito, setConflito] = useState<string | null>(null);
  /** Retrato do conteúdo quando o operador marcou "Conferi a prévia com os documentos": mudou, a marcação cai. */
  const [conferidoEm, setConferidoEm] = useState<string | null>(null);
  const [destinatario, setDestinatario] = useState<{ id: string; nome: string } | null>(null);
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(props.emissaoItem?.motivo === 'modelo_sem_aprovacao');
  /** Ainda devolvida: deixa de ser ao salvar a correção (a lista já a tira de Devolvidas). */
  const [aindaDevolvida, setAindaDevolvida] = useState(Boolean(props.devolvida));
  /**
   * Flags da lista (matriz + regra de linha da API). Gravar não as muda: o rascunho da DTC é editado em conjunto, e quem não
   * é o autor continua sem os gestos do autor. Depois de encaminhar ou retirar (ações só do autor), valem a matriz e a autoria.
   */
  const [acoes, setAcoes] = useState(props.acoes);
  const [fonteOriginal, setFonteOriginal] = useState<FonteEmissaoDtc | null>(null);
  const [previaRecolhida, setPreviaRecolhida] = useState(false);
  /** A lista de coordenadores só é pedida quando o operador chega a Revisar (nada é consultado antes). */
  const [visitouRevisar, setVisitouRevisar] = useState(false);
  const ativa = useRef(true);
  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);

  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(papel, acao);
  const encaminhamento = documento?.encaminhamento ?? null;
  const conferida = documento?.status === 'conferido';
  // Autor do rascunho, pelas flags do item: retira o encaminhamento ou emite o próprio sem ser o destinatário.
  const autorDoRascunho = !acoes || acoes.retirarEncaminhamento || (acoes.emitir && !acoes.devolver);
  const podeEditar =
    !conferida &&
    !encaminhamento &&
    (documento ? (acoes ? acoes.editar : pode('editar_rascunho')) : pode('criar_rascunho'));
  const podeConferir = podeEditar && (acoes ? acoes.conferir : pode('conferir'));
  const podeEmitir = podeEditar && (acoes ? acoes.emitir : pode('emitir'));
  const podeEncaminhar = podeEditar && autorDoRascunho && pode('editar_rascunho');
  const podeRetirar = Boolean(encaminhamento) && !conferida && autorDoRascunho && pode('editar_rascunho');
  const bloqueado = !podeEditar || ocupado !== null;
  useEffect(() => {
    if (etapa === 'revisar') setVisitouRevisar(true);
  }, [etapa]);

  // O cadastro de referência (sem os ajustes) só é lido por quem edita: quem consulta vê os dados da prévia.
  useEffect(() => {
    if (!podeEditar) return undefined;
    let corrente = true;
    requisitar(
      `servidores/${servidor.pessoaId}/referencias?${new URLSearchParams({ vinculoId: servidor.vinculoId, tipo: 'historico_funcional', limite: '1' })}`,
    )
      .then((resultado) => {
        if (corrente) setFonteOriginal(fonteDaReferencia(validar(referenciaServidorSchema, resultado)));
      })
      .catch((erro: unknown) => {
        if (corrente) onErro(erro);
      });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma leitura por vínculo, enquanto a sessão edita
  }, [servidor.pessoaId, servidor.vinculoId, podeEditar]);

  const textoConteudo = JSON.stringify(conteudo);
  const alterado = textoConteudo !== base;
  const naoSalvo = podeEditar && alterado;
  useEffect(() => {
    onPendente(naoSalvo);
  }, [naoSalvo, onPendente]);
  const conferiu = conferidoEm === textoConteudo;

  const fonteLeitura = useMemo(() => {
    if (!previa) return null;
    const { documentoId: _documento, revisao: _revisao, provaFonte: _prova, ...dados } = previa.fonte;
    return dados;
  }, [previa]);
  const ajustes = conteudo.ajustesCadastro;
  const fonteEdicao = useMemo(
    () => (fonteOriginal ? aplicarAjustesCadastro(fonteOriginal, ajustes) : null),
    [fonteOriginal, ajustes],
  );
  const pendenciasLocais = useMemo(() => pendenciasDoConteudo(id, tipo, conteudo), [id, tipo, conteudo]);
  /** A prévia da API vale enquanto a revisão dela é a gravada e nada mudou na tela; senão, o cálculo é local. */
  const previaServidor =
    previa && documento && previa.documento.revisao === documento.revisao && !alterado ? previa : null;
  const calculoLocal = useMemo(() => {
    if (previaServidor) return null;
    if (!fonteEdicao) return { erro: 'Carregando dados do servidor para a prévia...' };
    if (pendenciasLocais.length)
      return { erro: 'Complete as etapas para ver a prévia: as pendências estão na etapa Revisar.' };
    if (!fonteEdicao.admissao)
      return { erro: 'Sem a admissão na fonte (ou ajustada nesta declaração), a DTC não pode ser calculada.' };
    const validado = conteudoDtcSchema.safeParse(conteudo);
    if (!validado.success) return { erro: 'Confira os campos das etapas: há valor fora do formato aceito.' };
    return calcularDtc(tipo, validado.data, fonteEdicao.admissao, hoje());
  }, [previaServidor, fonteEdicao, pendenciasLocais, conteudo, tipo]);
  const resultado = previaServidor
    ? previaServidor.documento.resultado
    : calculoLocal && 'resultado' in calculoLocal
      ? calculoLocal.resultado
      : null;
  const html = useMemo(() => {
    if (previaServidor) return renderizarPreviaDtc(previaServidor);
    if (!fonteEdicao || !calculoLocal || !('resultado' in calculoLocal)) return null;
    return renderizarDocumentoDtc({
      classificacao: 'previa',
      tipo,
      numeroFormatado: null,
      dataEmissao: null,
      processo: conteudo.processo,
      fonte: fonteEdicao,
      conteudo,
      resultado: calculoLocal.resultado,
      rodape: 'Prévia do que está na tela, inclusive o que ainda não foi salvo; sem validade oficial.',
    });
  }, [previaServidor, fonteEdicao, calculoLocal, conteudo, tipo]);

  /**
   * Avisos do cálculo na etapa Revisar, uma vez cada (FR-022): o perfil inferido já está no aviso do tipo do cabeçalho
   * ("Totais inferidos", "Modelo INSS provisório"), e o aviso das incorporações provisórias vem uma vez, não um por ano.
   */
  const avisosCalculo = [
    ...new Set(
      (resultado?.avisos ?? [])
        .filter((aviso) => !(aviso.codigo === 'perfil_inferido' && avisoDoTipo(tipo)))
        .map((aviso) => aviso.mensagem),
    ),
  ];
  /** Pendências: as da tela e, com a DTC salva e sem alteração, as que a API apontou. */
  const pendencias: Pendencia[] = [
    ...pendenciasLocais,
    ...(!alterado && documento
      ? documento.pendencias.map((texto, indice) => ({
          id: `servidor-${indice}`,
          etapa: 'revisar' as const,
          mensagem: texto,
        }))
      : []),
    ...(calculoLocal && 'erro' in calculoLocal && fonteEdicao && !pendenciasLocais.length
      ? [{ id: 'calculo', etapa: 'periodos' as const, mensagem: calculoLocal.erro }]
      : []),
  ];
  const salvarAntes = !documento || alterado;
  /** Por que "Salvar" não grava agora (FR-032), ao lado do botão. */
  const bloqueioSalvar =
    !podeEditar || ocupado !== null
      ? null
      : pendenciasLocais.length || pendencias.some((item) => item.id === 'calculo')
        ? 'Resolva as pendências da etapa Revisar para salvar.'
        : !documento
          ? conferiu
            ? null
            : 'Para criar o rascunho, marque "Conferi a prévia com os documentos" na etapa Revisar.'
          : !alterado
            ? 'Nenhuma alteração para salvar.'
            : !motivo.trim()
              ? 'Informe o motivo da alteração.'
              : null;

  function irPara(destino: EtapaDtc, alvo?: string) {
    alvoFoco.current = alvo ?? null;
    setEtapa(destino);
    setFocoEtapa((atual) => atual + 1);
    props.onEtapa?.(destino);
  }
  const titulo = useRef<HTMLHeadingElement>(null);
  const titulos: Record<EtapaDtc, RefObject<HTMLHeadingElement | null>> = {
    dados: useRef<HTMLHeadingElement>(null),
    periodos: useRef<HTMLHeadingElement>(null),
    cargos: useRef<HTMLHeadingElement>(null),
    documentacao: useRef<HTMLHeadingElement>(null),
    revisar: useRef<HTMLHeadingElement>(null),
  };
  useEffect(() => {
    if (props.focarTitulo) titulo.current?.focus();
  }, [props.focarTitulo]);
  // Etapa trocada pelo operador: o foco vai ao título da etapa, ao campo de "Corrigir" ou, pelas setas, fica na aba.
  useEffect(() => {
    if (focoEtapa === 0) return;
    const alvo = alvoFoco.current ? document.getElementById(alvoFoco.current) : null;
    const focavel =
      alvo && !alvo.matches(':disabled') && !alvo.closest('[hidden]') && alvo.getClientRects().length > 0 ? alvo : null;
    (focavel ?? titulos[etapa].current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca pedida pelo operador move o foco
  }, [focoEtapa]);
  const tituloEncaminhada = useRef<HTMLHeadingElement>(null);
  /**
   * Encaminhar e retirar tiram da tela o botão acionado (a seção muda): o foco vai ao título da seção que aparece
   * ("Encaminhada para conferência") ou ao da etapa Revisar, e não cai no <body> (WCAG 2.4.3).
   */
  const focarAposAcao = useFocoAposRecarga(
    ocupado === null,
    () => tituloEncaminhada.current ?? titulos.revisar.current,
  );
  const rodape = useRef<HTMLElement>(null);
  useEffect(() => {
    const elemento = rodape.current;
    if (!elemento || typeof ResizeObserver === 'undefined') return undefined;
    const raiz = document.documentElement;
    const medir = () =>
      raiz.style.setProperty('--altura-rodape', `${Math.ceil(elemento.getBoundingClientRect().height)}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty('--altura-rodape');
    };
  }, [emissao]);
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (emissao) tituloEmitida.current?.focus();
  }, [emissao]);

  function alterar(novo: ConteudoDtc) {
    setConteudo(novo);
    setMensagem('');
  }

  const salvando = useRef(false);
  /**
   * A gravação única: `POST /dtc` no primeiro salvamento (sem motivo; com a conferência da prévia marcada) ou
   * `PATCH /dtc/:id` com o conteúdo inteiro e um motivo. 409 (outra aba, outra pessoa): aviso, nada sobrescrito.
   */
  async function gravar(acao: Acao = 'salvar'): Promise<DocumentoDtc | null> {
    if (documento && !alterado) return documento;
    if (salvando.current) return null;
    if (bloqueioSalvar) {
      onErro(new ErroApi(400, bloqueioSalvar));
      return null;
    }
    const enviado = conteudo;
    salvando.current = true;
    try {
      onLimpar();
      setMensagem('');
      setConflito(null);
      setOcupado(acao);
      const salvo = documento
        ? await api.atualizarDtc(csrf, documento.id, { ...enviado, revisao: documento.revisao, motivo })
        : await api.criarDtc(csrf, {
            ...enviado,
            tipo,
            pessoaId: servidor.pessoaId,
            vinculoId: servidor.vinculoId,
            confirmacaoDados: true,
          });
      if (!ativa.current) return null;
      if (salvo.tipo !== tipo || salvo.vinculoId !== servidor.vinculoId)
        throw new ErroApi(0, 'A resposta não confirmou esta DTC. Reabra-a antes de continuar.');
      setDocumento(salvo);
      setBase(JSON.stringify(enviado));
      setMotivo('');
      setAindaDevolvida(false);
      if (!documento) props.onSalvo?.(salvo, etapa);
      setMensagem(`Rascunho salvo na revisão ${salvo.revisao}. Ele não foi conferido nem emitido.`);
      window.dispatchEvent(new Event('sisdoc:alteracao'));
      return salvo;
    } catch (erro) {
      if (!ativa.current) return null;
      if (conflitoDeRevisao(erro)) setConflito(erro.message);
      else
        onErro(
          erro instanceof ErroApi && erro.status === 0
            ? new ErroApi(0, 'Não foi possível confirmar a gravação. Reabra a DTC e confira antes de tentar novamente.')
            : erro,
        );
      return null;
    } finally {
      salvando.current = false;
      if (ativa.current) setOcupado(null);
    }
  }

  // Ctrl+S (ou Cmd+S) salva de qualquer etapa; nunca a página do navegador.
  const gravarAtual = useRef(gravar);
  gravarAtual.current = gravar;
  useEffect(() => {
    if (!podeEditar) return undefined;
    const atalho = (evento: KeyboardEvent) => {
      if ((evento.ctrlKey || evento.metaKey) && !evento.altKey && evento.key.toLowerCase() === 's') {
        evento.preventDefault();
        if (document.querySelector('dialog[open]')) return;
        void gravarAtual.current('salvar');
      }
    };
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, [podeEditar]);

  /** Prova da fonte da revisão gravada (prévia da API), exigida para conferir e emitir. */
  async function provaDaRevisao(salvo: DocumentoDtc): Promise<string> {
    const atual = await api.previaDtc(salvo.id);
    if (atual.documento.id !== salvo.id || atual.documento.revisao !== salvo.revisao) {
      throw new ErroApi(409, 'A DTC mudou durante a verificação. Reabra-a e confira a prévia de novo.');
    }
    if (atual.documento.pendencias.length)
      throw new ErroApi(409, `há pendências: ${atual.documento.pendencias.join(' ')}`);
    setPrevia(atual);
    return atual.fonte.provaFonte;
  }

  const chave = useRef<{ revisao: number; valor: string } | null>(null);
  const PREFIXOS: Record<'encaminhar' | 'conferir' | 'emitir', string> = {
    encaminhar: 'Rascunho salvo; o encaminhamento não foi feito: ',
    conferir: 'Rascunho salvo; a conferência não foi feita: ',
    emitir: 'Rascunho salvo; a emissão não foi feita: ',
  };
  /** O gesto da etapa Revisar: grava, se houver alteração (uma gravação), e conclui pela ação escolhida. */
  async function concluir(acao: 'encaminhar' | 'conferir' | 'emitir') {
    if (motivoAcao(acao)) return;
    // Emitir agora: o diálogo único com o resumo; nada é gravado se o operador cancelar (FR-031).
    if (
      acao === 'emitir' &&
      !(await confirmar({
        titulo: 'Emitir agora',
        rotuloAcao: 'Emitir agora',
        descricao: DESCRICAO_EMITIR_AGORA,
        resumo: [
          ['Documento', rotulo],
          ['Servidor', documento?.nome ?? fonteEdicao?.nome ?? servidor.nome],
          [
            'Matrícula e vínculo',
            <>
              <span className="nowrap">{documento?.matricula ?? servidor.matricula}</span>
              {numeroVinculo !== null ? ` · vínculo ${numeroVinculo}` : ''}
            </>,
          ],
          ['Conferência', 'Sem conferência anterior: a sua conferência fica registrada no mesmo ato da emissão.'],
          [
            'Rascunho',
            !documento
              ? 'DTC nova: será salva antes de emitir.'
              : alterado
                ? 'Com alterações não salvas: serão salvas antes de emitir.'
                : `Revisão ${documento.revisao}, salva.`,
          ],
        ],
      }))
    )
      return;
    const salvouAgora = salvarAntes;
    const salvo = await gravar(acao);
    if (!salvo) return;
    try {
      onLimpar();
      setConflito(null);
      setOcupado(acao);
      if (acao === 'encaminhar' && destinatario) {
        const atualizado = await api.encaminharDtc(csrf, salvo.id, {
          revisao: salvo.revisao,
          destinatarioId: destinatario.id,
        });
        if (!ativa.current) return;
        if (atualizado.id !== salvo.id)
          throw new ErroApi(
            0,
            'Não foi possível confirmar o encaminhamento. Reabra a DTC e confira antes de tentar novamente.',
          );
        memoriaFiltros.guardarCoordenador(destinatario.id);
        setDocumento(atualizado);
        setAcoes(undefined);
        setConferidoEm(null);
        focarAposAcao();
        window.dispatchEvent(new Event('sisdoc:alteracao'));
        setMensagem(
          `DTC encaminhada a ${destinatario.nome} para conferência. Você pode retirar o encaminhamento enquanto o coordenador não agir.`,
        );
        return;
      }
      const provaFonte = await provaDaRevisao(salvo);
      if (acao === 'conferir') {
        const resposta = await api.conferirDtc(csrf, salvo.id, { revisao: salvo.revisao, provaFonte, confirmar: true });
        if (resposta.documentoId !== salvo.id)
          throw new ErroApi(
            0,
            'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.',
          );
        window.dispatchEvent(new Event('sisdoc:alteracao'));
        onPendente(false);
        // Como a DOF: a conferida sai do assistente e segue em Conferidas, onde abre na revisão (emitir ou devolver).
        props.onFechar(`${rotulo} conferida. Ela segue para emissão em Conferidas.`);
        return;
      }
      if (chave.current?.revisao !== salvo.revisao)
        chave.current = { revisao: salvo.revisao, valor: crypto.randomUUID() };
      const situacao = await api.emitirDtc(csrf, salvo.id, chave.current.valor, {
        revisao: salvo.revisao,
        provaFonte,
        revisaoConfirmada: true,
      });
      if (situacao.documentoId !== salvo.id)
        throw new ErroApi(
          0,
          'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.',
        );
      if (!ativa.current) return;
      onPendente(false);
      window.dispatchEvent(new Event('sisdoc:alteracao'));
      setEmissao(situacao);
    } catch (erro) {
      if (!ativa.current) return;
      // Outra aba ou outra pessoa gravou antes e esta tela não gravou nada agora: o aviso de edição concorrente.
      if (!salvouAgora && conflitoDeRevisao(erro)) {
        setConflito(erro.message);
        return;
      }
      if (acao === 'emitir' && recusaPorModeloSemAprovacao(erro)) {
        setModeloSemAprovacao(true);
        if (salvouAgora) onErro(comPrefixo(erro, PREFIXOS.emitir));
        return;
      }
      const falha =
        acao === 'emitir' && erro instanceof ErroApi && erro.status === 0
          ? new ErroApi(
              0,
              'Não foi possível confirmar a emissão. Tente novamente: a mesma solicitação não gera número duplicado.',
            )
          : erro;
      onErro(salvouAgora ? comPrefixo(falha, PREFIXOS[acao]) : falha);
    } finally {
      if (ativa.current) setOcupado(null);
    }
  }

  /** Retirada do encaminhamento pelo autor, com o motivo no diálogo único, enquanto o coordenador não agir. */
  async function retirar() {
    if (!documento?.encaminhamento) return;
    const motivoRetirada = await confirmar({
      titulo: 'Retirar encaminhamento',
      rotuloAcao: 'Retirar encaminhamento',
      descricao: 'A DTC volta para você e pode ser editada de novo. O coordenador deixa de vê-la na fila dele.',
      resumo: [
        ['Documento', rotulo],
        ['Servidor', documento.nome],
        ['Encaminhada a', documento.encaminhamento.destinatarioNome],
      ],
      motivo: { rotulo: 'Motivo da retirada' },
    });
    if (!motivoRetirada) return;
    try {
      onLimpar();
      setOcupado('recolher');
      const atualizado = await api.recolherDtc(csrf, documento.id, {
        revisao: documento.revisao,
        motivo: motivoRetirada,
      });
      if (!ativa.current) return;
      setDocumento(atualizado);
      setAcoes(undefined);
      focarAposAcao();
      window.dispatchEvent(new Event('sisdoc:alteracao'));
      setMensagem(`Encaminhamento retirado na revisão ${atualizado.revisao}. A DTC pode voltar a ser editada.`);
    } catch (erro) {
      if (ativa.current)
        onErro(
          erro instanceof ErroApi && erro.status === 0
            ? new ErroApi(0, 'Não foi possível confirmar a operação. Reabra a DTC e confira antes de tentar novamente.')
            : erro,
        );
    } finally {
      if (ativa.current) setOcupado(null);
    }
  }

  /** Por que o gesto não pode rodar agora (FR-032), ao lado do botão. */
  function motivoAcao(acao: 'encaminhar' | 'conferir' | 'emitir'): string | null {
    if (ocupado !== null) return null;
    if (salvarAntes && pendenciasLocais.length) return 'Resolva as pendências acima antes de concluir.';
    if (salvarAntes && documento && !motivo.trim()) return 'Informe o motivo da alteração no rodapé.';
    if (acao !== 'encaminhar' && pendencias.length)
      return `Resolva as pendências acima para ${acao === 'emitir' ? 'emitir' : 'conferir'}.`;
    if (acao === 'emitir' && modeloSemAprovacao) return `${EMISSAO_INDISPONIVEL_MODELO}.`;
    if (acao === 'encaminhar' && !destinatario) return 'Escolha o coordenador que vai conferir.';
    if (!html) return 'Aguarde a prévia para concluir.';
    if (!conferiu) return 'Marque "Conferi a prévia com os documentos" para concluir.';
    return null;
  }

  const numeroVinculo = documento?.numeroVinculo ?? fonteOriginal?.numeroVinculo ?? props.numeroVinculo ?? null;
  const nomeTela = documento?.nome ?? fonteEdicao?.nome ?? servidor.nome;
  const fechar = () => {
    if (props.confirmarSaida()) {
      onPendente(false);
      props.onFechar();
    }
  };

  if (emissao) {
    return (
      <section className="painel" aria-labelledby={`${id}-emitida`}>
        <h2 id={`${id}-emitida`} ref={tituloEmitida} tabIndex={-1}>
          {rotulo} emitida
        </h2>
        <p>
          {nomeTela} — matrícula {documento?.matricula ?? servidor.matricula}.
        </p>
        <PainelEmissao situacao={emissao} onErro={onErro} onLimpar={onLimpar} />
        <button type="button" className="secundario" onClick={() => props.onFechar()}>
          {props.rotuloFechar}
        </button>
      </section>
    );
  }

  const indice = etapas.findIndex(([codigo]) => codigo === etapa);
  const anterior = etapas[indice - 1];
  const proxima = etapas[indice + 1];
  const numeroEtapa = (codigo: EtapaDtc) => etapas.findIndex(([item]) => item === codigo) + 1;
  const baseEtapa = { id, tipo, conteudo, bloqueado, alterar };
  return (
    <section
      className={`estudio-dof assistente-dof assistente-dtc${previaRecolhida ? ' previa-recolhida' : ''}`}
      aria-labelledby={`${id}-titulo`}
    >
      <div className="area-dof">
        <div className="editor-dof">
          <div className="cabecalho-assistente">
            <div>
              <p className="identificador-documento">{rotulo} · declaração de tempo de contribuição</p>
              <h2 id={`${id}-titulo`} ref={titulo} tabIndex={-1}>
                {rotulo} — {nomeTela}
              </h2>
            </div>
            <button type="button" className="secundario" disabled={ocupado !== null} onClick={fechar}>
              {props.rotuloFechar}
            </button>
          </div>
          <p>
            {nomeTela} — matrícula{' '}
            <span className="nowrap">{documento?.matricula ?? fonteEdicao?.matricula ?? servidor.matricula}</span>
            {numeroVinculo !== null ? ` · vínculo ${numeroVinculo}` : ''}. Admissão na fonte:{' '}
            {(documento?.admissao ?? fonteOriginal?.admissao)
              ? dataTabela((documento?.admissao ?? fonteOriginal?.admissao)!)
              : 'não informada'}
            .
          </p>
          <p>
            {!documento
              ? 'DTC nova: nada é gravado até você salvar.'
              : conferida
                ? `Conferida — revisão ${documento.revisao}. A emissão é feita na revisão, em Conferidas.`
                : `${encaminhamento ? 'Rascunho encaminhado' : 'Rascunho'} — revisão ${documento.revisao}. Ainda não conferido nem emitido.`}
          </p>
          <AvisoDoTipo tipo={tipo} />
          {aindaDevolvida && documento && !encaminhamento && !conferida && autorDoRascunho && (
            <FaixaDevolucaoDtc
              id={documento.id}
              revisao={documento.revisao}
              onIrParaEtapa={podeEditar ? () => irPara('periodos') : null}
            />
          )}
          {conflito && (
            <div className="aviso erro conflito-edicao" role="alert">
              <p>
                <strong>Esta DTC foi alterada em outra aba ou por outra pessoa depois que você a abriu.</strong> Nada
                foi gravado nem sobrescrito; o que você digitou continua nesta tela. Recarregue a DTC para ver a revisão
                atual e refaça as alterações.
              </p>
              <p className="detalhe-conflito">{conflito}</p>
              {props.onRecarregar && (
                <button
                  type="button"
                  className="secundario"
                  onClick={() => {
                    if (!props.confirmarSaida()) return;
                    onPendente(false);
                    props.onRecarregar?.();
                  }}
                >
                  Recarregar a DTC
                </button>
              )}
            </div>
          )}
          <div className="abas-dof etapas-dof" role="tablist" aria-label="Etapas da DTC">
            {etapas.map(([codigo, nome], posicao) => (
              <button
                key={codigo}
                type="button"
                role="tab"
                id={`${id}-aba-${codigo}`}
                aria-controls={`${id}-painel-${codigo}`}
                aria-selected={etapa === codigo}
                tabIndex={etapa === codigo ? 0 : -1}
                onClick={() => {
                  if (codigo !== etapa) irPara(codigo);
                }}
                onKeyDown={(evento) => {
                  let destino: number;
                  if (evento.key === 'ArrowRight') destino = (posicao + 1) % etapas.length;
                  else if (evento.key === 'ArrowLeft') destino = (posicao + etapas.length - 1) % etapas.length;
                  else if (evento.key === 'Home') destino = 0;
                  else if (evento.key === 'End') destino = etapas.length - 1;
                  else return;
                  evento.preventDefault();
                  const alvo = etapas[destino][0];
                  if (alvo !== etapa) irPara(alvo, `${id}-aba-${alvo}`);
                }}
              >
                {posicao + 1}. {nome}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${id}-painel-dados`} aria-labelledby={`${id}-aba-dados`} hidden={etapa !== 'dados'}>
            <EtapaDados
              {...baseEtapa}
              numero={numeroEtapa('dados')}
              titulo={titulos.dados as Ref<HTMLHeadingElement>}
              somenteLeitura={!podeEditar}
              fonteOriginal={podeEditar ? fonteOriginal : null}
              fonteLeitura={fonteEdicao ?? fonteLeitura}
              numeroVinculo={numeroVinculo}
              mascaras={documento?.mascarasProcesso ?? []}
            />
          </div>
          <div
            role="tabpanel"
            id={`${id}-painel-periodos`}
            aria-labelledby={`${id}-aba-periodos`}
            hidden={etapa !== 'periodos'}
          >
            <EtapaPeriodos
              {...baseEtapa}
              numero={numeroEtapa('periodos')}
              titulo={titulos.periodos as Ref<HTMLHeadingElement>}
            />
          </div>
          {tipo === 'DTC_COMISSIONADO' && (
            <div
              role="tabpanel"
              id={`${id}-painel-cargos`}
              aria-labelledby={`${id}-aba-cargos`}
              hidden={etapa !== 'cargos'}
            >
              <EtapaCargos
                {...baseEtapa}
                numero={numeroEtapa('cargos')}
                titulo={titulos.cargos as Ref<HTMLHeadingElement>}
              />
            </div>
          )}
          {tipo === 'DTC_INSS' && (
            <div
              role="tabpanel"
              id={`${id}-painel-documentacao`}
              aria-labelledby={`${id}-aba-documentacao`}
              hidden={etapa !== 'documentacao'}
            >
              <EtapaDocumentacao
                {...baseEtapa}
                numero={numeroEtapa('documentacao')}
                titulo={titulos.documentacao as Ref<HTMLHeadingElement>}
              />
            </div>
          )}
          <div
            role="tabpanel"
            id={`${id}-painel-revisar`}
            aria-labelledby={`${id}-aba-revisar`}
            hidden={etapa !== 'revisar'}
          >
            <h3 id={`${id}-titulo-revisar`} ref={titulos.revisar} tabIndex={-1}>
              {numeroEtapa('revisar')}. Revisar
            </h3>
            {resultado ? (
              <dl className="dados-servidor totais-dtc">
                {resultado.linhasTotais.map((linha) => (
                  <div key={linha.codigo}>
                    <dt>
                      {linha.rotulo}
                      {linha.provisoria ? ' (provisório)' : ''}
                    </dt>
                    <dd>{linha.texto || '0 dias'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="aviso">Os totais aparecem quando as etapas estiverem completas.</p>
            )}
            {avisosCalculo.length > 0 && (
              <ul className="orientacoes-dof">
                {avisosCalculo.map((aviso) => (
                  <li key={aviso}>{aviso}</li>
                ))}
              </ul>
            )}
            <section aria-labelledby={`${id}-pendencias`}>
              <h4 id={`${id}-pendencias`}>Pendências</h4>
              {pendencias.length === 0 ? (
                <p>Nenhuma pendência encontrada.</p>
              ) : (
                <ul className="pendencias-dof">
                  {pendencias.map((pendencia) => (
                    <li key={pendencia.id}>
                      <span id={`${id}-pend-${pendencia.id}`}>
                        {etapas.find(([codigo]) => codigo === pendencia.etapa)?.[1] ?? 'Revisar'}: {pendencia.mensagem}
                      </span>
                      {pendencia.etapa !== 'revisar' && podeEditar && (
                        <button
                          type="button"
                          className="secundario"
                          aria-describedby={`${id}-pend-${pendencia.id}`}
                          onClick={() => irPara(pendencia.etapa, pendencia.alvo)}
                        >
                          Corrigir
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {podeEditar && (podeEncaminhar || podeConferir || podeEmitir) && (
              <section className="separado conclusao-dtc" aria-labelledby={`${id}-concluir`}>
                <h4 id={`${id}-concluir`}>Como concluir</h4>
                {salvarAntes && (
                  <p className="aviso">
                    {documento
                      ? 'A ação escolhida salva antes as alterações, com o motivo informado no rodapé.'
                      : 'A ação escolhida cria o rascunho (sem motivo) e conclui no mesmo gesto.'}
                  </p>
                )}
                <label className="marcador">
                  <input
                    type="checkbox"
                    checked={conferiu}
                    disabled={ocupado !== null || !html}
                    onChange={(evento) => setConferidoEm(evento.target.checked ? textoConteudo : null)}
                  />
                  Conferi a prévia com os documentos
                </label>
                {podeEncaminhar && visitouRevisar && (
                  <div className="gesto-dtc">
                    <EscolhaCoordenadorDof
                      id={id}
                      destinatario={destinatario}
                      desabilitado={ocupado !== null}
                      onEscolher={setDestinatario}
                      onErro={onErro}
                    />
                    <BotaoGesto
                      id={`${id}-enviar`}
                      rotulo={salvarAntes ? 'Salvar e encaminhar' : 'Enviar para conferência'}
                      ocupado={ocupado === 'encaminhar' ? 'Enviando...' : null}
                      motivo={motivoAcao('encaminhar')}
                      principal
                      onClick={() => void concluir('encaminhar')}
                    />
                  </div>
                )}
                {(podeConferir || podeEmitir) && (
                  <div className="gesto-dtc">
                    {podeConferir && (
                      <BotaoGesto
                        id={`${id}-conferir`}
                        rotulo={salvarAntes ? 'Salvar e conferir' : 'Conferir'}
                        ocupado={ocupado === 'conferir' ? 'Conferindo...' : null}
                        motivo={motivoAcao('conferir')}
                        principal={!podeEncaminhar}
                        onClick={() => void concluir('conferir')}
                      />
                    )}
                    {podeEmitir && (
                      <BotaoGesto
                        id={`${id}-emitir`}
                        rotulo="Emitir agora"
                        ocupado={ocupado === 'emitir' ? 'Emitindo...' : null}
                        motivo={motivoAcao('emitir')}
                        onClick={() => void concluir('emitir')}
                      />
                    )}
                  </div>
                )}
                {podeEmitir && modeloSemAprovacao && <AvisoModeloSemAprovacao tipo={rotulo} />}
              </section>
            )}
            {podeRetirar && documento?.encaminhamento && (
              <section className="separado" aria-labelledby={`${id}-encaminhada`}>
                <h4 id={`${id}-encaminhada`} ref={tituloEncaminhada} tabIndex={-1}>
                  Encaminhada para conferência
                </h4>
                <p>
                  Encaminhada a <strong>{documento.encaminhamento.destinatarioNome}</strong>, desde{' '}
                  {dataTabela(documento.encaminhamento.encaminhadoEm.slice(0, 10))}. As edições ficam bloqueadas até a
                  retirada ou a devolução.
                </p>
                {!documento.encaminhamento.destinatarioDisponivel && (
                  <p className="aviso erro" role="alert">
                    O destinatário deixou de ser coordenador ativo. Retire o encaminhamento e escolha outro.
                  </p>
                )}
                <button type="button" className="secundario" disabled={ocupado !== null} onClick={() => void retirar()}>
                  {ocupado === 'recolher' ? 'Retirando...' : 'Retirar encaminhamento'}
                </button>
              </section>
            )}
            {!podeEditar && !podeRetirar && (
              <p className="aviso">
                {conferida
                  ? 'DTC conferida: a emissão ou a devolução é feita na revisão, em Conferidas.'
                  : 'Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.'}
              </p>
            )}
          </div>
          {mensagem && (
            <p className="aviso sucesso" role="status">
              {mensagem}
            </p>
          )}
        </div>
        <aside className="painel-previa" aria-label="Prévia do documento">
          <p className="identificador-documento">Prévia do documento · sem validade oficial</p>
          {!previaRecolhida && (
            <p>
              Reflete o que está na tela, inclusive o que ainda não foi salvo. Contém dados pessoais: proteja a tela.
            </p>
          )}
          {html ? (
            <PreviaDocumento
              titulo={`Prévia da ${rotulo}`}
              html={html}
              rodape={rodape}
              recolhivel
              recolhida={previaRecolhida}
              onRecolher={setPreviaRecolhida}
            />
          ) : (
            <>
              {!previaRecolhida && (
                <p className="aviso" role="status">
                  {calculoLocal && 'erro' in calculoLocal ? calculoLocal.erro : 'Preparando a prévia...'}
                </p>
              )}
              <button
                type="button"
                className="secundario"
                aria-expanded={!previaRecolhida}
                onClick={() => setPreviaRecolhida((valor) => !valor)}
              >
                {previaRecolhida ? 'Mostrar prévia' : 'Recolher prévia'}
              </button>
            </>
          )}
        </aside>
      </div>
      <footer className="barra-totais rodape-assistente" ref={rodape} aria-label="Totais e gravação da DTC">
        <dl>
          <div>
            <dt>Dias no período</dt>
            <dd>{numero(resultado?.totais.diasBrutos)}</dd>
          </div>
          <div>
            <dt>Efetivo exercício</dt>
            <dd>{numero(resultado?.totais.efetivoExercicio)}</dd>
          </div>
          <div>
            <dt>Contribuição</dt>
            <dd>{numero(resultado?.totais.totalContribuicao)}</dd>
          </div>
          <div>
            <dt>Incorporações</dt>
            <dd>
              {numero(
                resultado ? resultado.totais.pb + resultado.totais.pv + resultado.totais.licencaPremio : undefined,
              )}
            </dd>
          </div>
        </dl>
        <div className="acoes">
          {podeEditar && (
            <span id={`${id}-indicador`} className={`indicador-salvo${naoSalvo ? ' nao-salvo' : ''}`} role="status">
              {naoSalvo ? 'Alterações não salvas' : documento ? 'Tudo salvo' : ''}
            </span>
          )}
          {podeEditar && documento && alterado && (
            <label className="motivo-rodape">
              Motivo da alteração
              <input
                id={`${id}-motivo`}
                value={motivo}
                maxLength={2000}
                onChange={(evento) => setMotivo(evento.target.value)}
              />
            </label>
          )}
          {podeEditar && (
            <button
              type="button"
              className="secundario"
              disabled={ocupado !== null || bloqueioSalvar !== null}
              aria-keyshortcuts="Control+S"
              aria-describedby={bloqueioSalvar ? `${id}-motivo-salvar` : undefined}
              onClick={() => void gravar('salvar')}
            >
              {ocupado === 'salvar' ? 'Salvando...' : documento ? 'Salvar alterações' : 'Salvar rascunho'}
            </button>
          )}
          {podeEditar && <MotivoBloqueio id={`${id}-motivo-salvar`} motivo={bloqueioSalvar} />}
          {anterior && (
            <button type="button" className="secundario" onClick={() => irPara(anterior[0])}>
              Anterior: {anterior[1]}
            </button>
          )}
          {proxima && (
            <button type="button" onClick={() => irPara(proxima[0])}>
              Próximo: {proxima[1]}
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}

/** Botão de um gesto da etapa Revisar, com o motivo do bloqueio em texto ao lado (FR-032). */
function BotaoGesto({
  id,
  rotulo,
  ocupado,
  motivo,
  principal = false,
  onClick,
}: {
  id: string;
  rotulo: string;
  ocupado: string | null;
  motivo: string | null;
  principal?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="acoes">
      <button
        type="button"
        className={principal ? undefined : 'secundario'}
        disabled={motivo !== null || ocupado !== null}
        aria-describedby={motivo ? `${id}-motivo` : undefined}
        onClick={onClick}
      >
        {ocupado ?? rotulo}
      </button>
      <MotivoBloqueio id={`${id}-motivo`} motivo={motivo} />
    </div>
  );
}
