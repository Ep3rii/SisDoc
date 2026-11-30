import {
  atualizarRascunhoDofSchema,
  criarRascunhoDofSchema,
  dataFuncionalSchema,
  solicitarCalculoDofSchema,
  aplicarAjustesCadastro, referenciaServidorSchema, type ReferenciaServidor, type AjustesCadastro,
  type AnoCalculo,
  type DadosFontePreviaDof,
  type ProvaFontePreviaDof,
  type RascunhoDof,
  type ResultadoCalculoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState, useMemo, type FormEvent } from 'react';
import { calcularPreviaDof, nivelDof } from '@sisdoc/calculo';
import { api, ErroApi, requisitar, validar } from '../infraestrutura/api';
import { campos, tamanhoPagina, type Aba, type Campo, type Props, type Tabela, type ValoresAno } from './contexto-editor-dof';

/** Coordena cálculo, gravação, revisões e pendências; o estado da prévia continua montado ao trocar abas. */
export function useEditorDof({
  pessoaId, vinculoId, nome, matricula, admissao, csrf, podeSalvar, somenteLeitura = false, rascunhoInicial,
  abaInicial, onAba, onSalvo, onFechar, onErro, onLimpar, onPendente, confirmarSaida,
}: Props) {
  const id = useId();
  const [aba, setAba] = useState<Aba>(abaInicial ?? (rascunhoInicial ? 'tabela' : 'periodo'));
  // A etapa vai para o endereço só quando muda (fatia 6); a aba inicial não gera nova escrita.
  const abaAvisada = useRef(aba);
  const avisarAba = useRef(onAba);
  avisarAba.current = onAba;
  useEffect(() => {
    if (abaAvisada.current === aba) return;
    abaAvisada.current = aba;
    avisarAba.current?.(aba);
  }, [aba]);
  const avisarSalvo = useRef(onSalvo);
  avisarSalvo.current = onSalvo;
  const [destinoPrevia, setDestinoPrevia] = useState<HTMLDivElement | null>(null);
  const [fontePrevia, setFontePrevia] = useState<DadosFontePreviaDof | null>(null);
  const [referencia, setReferencia] = useState<ReferenciaServidor | null>(null);
  const [ajustesCadastro, setAjustesCadastro] = useState<AjustesCadastro>(rascunhoInicial?.entrada.ajustesCadastro ?? {});
  useEffect(() => {
    let corrente = true;
    requisitar(`servidores/${pessoaId}/referencias?${new URLSearchParams({ vinculoId, tipo: 'historico_funcional', limite: '1' })}`)
      .then((dados) => { if (corrente) setReferencia(validar(referenciaServidorSchema, dados)); })
      .catch((erro: unknown) => { if (corrente) onErro(erro); });
    return () => { corrente = false; };
  }, [pessoaId, vinculoId, onErro]);
  const admissaoAlterada = Boolean(rascunhoInicial &&
    (rascunhoInicial.entrada.ajustesCadastro?.admissao ?? admissao) !== rascunhoInicial.resultado.admissaoConsiderada);
  const [admissaoAtual, setAdmissaoAtual] = useState(rascunhoInicial?.entrada.ajustesCadastro?.admissao ?? admissao);
  const [inicio, setInicio] = useState(rascunhoInicial?.entrada.inicio ?? admissao ?? '');
  const [fim, setFim] = useState(rascunhoInicial?.entrada.fim ?? '');
  const [tabela, setTabela] = useState<Tabela | null>(() => {
    if (!rascunhoInicial || (admissaoAlterada && admissao)) return null;
    return {
      inicio: rascunhoInicial.entrada.inicio,
      fim: rascunhoInicial.entrada.fim,
      anos: rascunhoInicial.entrada.anos.map((ano) => ano.ano),
    };
  });
  const [valores, setValores] = useState<Record<number, ValoresAno>>(() => {
    const registros: Record<number, ValoresAno> = {};
    for (const ano of rascunhoInicial?.entrada.anos ?? []) {
      const preenchidos: ValoresAno = {};
      for (const [campo] of campos) preenchidos[campo] = String(ano[campo]);
      registros[ano.ano] = preenchidos;
    }
    return registros;
  });
  const [abrangencias] = useState<Record<number, AnoCalculo['abrangencia']>>(() =>
    Object.fromEntries((rascunhoInicial?.entrada.anos ?? []).map((ano) => [ano.ano, ano.abrangencia])));
  const [anteriorTs, setAnteriorTs] = useState(rascunhoInicial?.entrada.acumuladoAnterior?.ts.toString() ?? '');
  const [anteriorPf, setAnteriorPf] = useState(rascunhoInicial?.entrada.acumuladoAnterior?.pf.toString() ?? '');
  const [origemAnterior, setOrigemAnterior] = useState(rascunhoInicial?.entrada.acumuladoAnterior?.origem ?? '');
  const [pagina, setPagina] = useState(0);
  const [confirmado, setConfirmado] = useState(Boolean(rascunhoInicial && !admissaoAlterada));
  const [resultado, setResultado] = useState<ResultadoCalculoDof | null>(rascunhoInicial?.resultado ?? null);
  const [pedidoCalculado, setPedidoCalculado] = useState<SolicitarCalculoDof | null>(
    rascunhoInicial && !admissaoAlterada ? rascunhoInicial.entrada : null,
  );
  const [rascunho, setRascunho] = useState<RascunhoDof | null>(rascunhoInicial ?? null);
  const [provaPrevia, setProvaPrevia] = useState<ProvaFontePreviaDof | null>(null);
  const [resultadoSalvo, setResultadoSalvo] = useState(Boolean(rascunhoInicial));
  const [motivo, setMotivo] = useState('');
  const [confirmouRemocao, setConfirmouRemocao] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [calculoPendente, setCalculoPendente] = useState(false);
  const [blocosPendentes, setBlocosPendentes] = useState(false);
  const [processoPendente, setProcessoPendente] = useState(false);
  const [encaminhamentoPendente, setEncaminhamentoPendente] = useState(false);
  const [operacaoEncaminhamento, setOperacaoEncaminhamento] = useState(false);
  const [operacaoConferencia, setOperacaoConferencia] = useState(false);
  const pendencias = useRef({
    calculo: false, blocos: false, processo: false, encaminhamento: false, conferencia: false,
  });
  const ativa = useRef(true);
  useEffect(() => {
    ativa.current = true;
    return () => { ativa.current = false; };
  }, []);

  /** Atualiza uma seção e comunica a soma das pendências, sem apagar as das outras seções. */
  function marcar(secao: keyof typeof pendencias.current, valor: boolean) {
    pendencias.current[secao] = valor;
    onPendente(Object.values(pendencias.current).some(Boolean));
  }

  /** Pendência do cálculo (tabela e período). */
  function marcarCalculo(valor: boolean) {
    setCalculoPendente(valor);
    marcar('calculo', valor);
  }

  /** Pendência dos blocos de texto. */
  function marcarBlocos(valor: boolean) {
    setBlocosPendentes(valor);
    marcar('blocos', valor);
  }

  /** Pendência do número de processo. */
  function marcarProcesso(valor: boolean) {
    setProcessoPendente(valor);
    marcar('processo', valor);
  }

  /** Edição pendente do encaminhamento. */
  function marcarEncaminhamento(valor: boolean) {
    setEncaminhamentoPendente(valor);
    marcar('encaminhamento', valor);
  }

  /** Operação de conferência ativa: protege saída/edição enquanto durar. */
  function marcarConferencia(valor: boolean) {
    setOperacaoConferencia(valor);
    marcar('conferencia', valor);
  }

  /** Invalida resultado e confirmação locais sem apagar a revisão já salva utilizada pela prévia. */
  function invalidar() {
    marcarCalculo(true);
    setConfirmado(false);
    setResultado(null);
    setPedidoCalculado(null);
    setResultadoSalvo(false);
    setConfirmouRemocao(false);
    setMensagem('');
  }

  /** Valida datas/admissão e prepara intervalo anual mantendo valores já digitados para conferência. */
  function preparar() {
    if (!admissaoAtual) {
      onErro(new ErroApi(400, 'A admissão não está informada na fonte. Reabra o vínculo após a correção.'));
      return;
    }
    const inicioValido = dataFuncionalSchema.safeParse(inicio);
    const fimValido = dataFuncionalSchema.safeParse(fim);
    if (!inicioValido.success || !fimValido.success || fim < inicio) {
      onErro(new ErroApi(400, 'Informe datas válidas e uma data final igual ou posterior à inicial.'));
      return;
    }
    const inicioEfetivo = inicio < admissaoAtual ? admissaoAtual : inicio;
    if (fim < inicioEfetivo) {
      onErro(new ErroApi(400, 'O período termina antes da admissão do vínculo.'));
      return;
    }
    const primeiroAno = Number(inicioEfetivo.slice(0, 4));
    const ultimoAno = Number(fim.slice(0, 4));
    const anos = Array.from({ length: ultimoAno - primeiroAno + 1 }, (_, indice) => primeiroAno + indice);
    setTabela({ inicio, fim, anos });
    setAba('tabela');
    setPagina(0);
    invalidar();
    onLimpar();
  }

  /** Altera uma célula anual e exige novo cálculo e confirmação antes da gravação. */
  function atualizar(ano: number, campo: Campo, valor: string) {
    setValores((anteriores) => ({ ...anteriores, [ano]: { ...anteriores[ano], [campo]: valor } }));
    invalidar();
  }

  /** Valida todos os lançamentos e consulta cálculo sem gravar; admissão divergente exige nova preparação. */
  async function calcular(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!admissaoAtual) {
      onErro(new ErroApi(400, 'A admissão não está informada na fonte. Reabra o vínculo após a correção.'));
      return;
    }
    if (!tabela || tabela.inicio !== inicio || tabela.fim !== fim) {
      onErro(new ErroApi(400, 'Prepare novamente a tabela para as datas informadas.'));
      return;
    }
    /** Converte células vazias confirmáveis em zero e preserva abrangência do ano do rascunho. */
    const ano = (numero: number): AnoCalculo => {
      const preenchidos = valores[numero] ?? {};
      return {
        ano: numero,
        abrangencia: abrangencias[numero] ?? 'intervalo_declarado',
        faltas: Number(preenchidos.faltas || 0),
        ts: Number(preenchidos.ts || 0),
        pf: Number(preenchidos.pf || 0),
        ip: Number(preenchidos.ip || 0),
        outros: Number(preenchidos.outros || 0),
        pb: Number(preenchidos.pb || 0),
        pv: Number(preenchidos.pv || 0),
        licencaPremio: Number(preenchidos.licencaPremio || 0),
      };
    };
    const inicioEfetivo = inicio < admissaoAtual ? admissaoAtual : inicio;
    /** Retorna NaN para acumulado omitido, permitindo ao contrato recusar campo obrigatório ausente. */
    const numeroObrigatorio = (valor: string): number => valor.trim() !== '' ? Number(valor) : Number.NaN;
    const acumuladoAnterior = inicioEfetivo > admissaoAtual ? {
      ts: numeroObrigatorio(anteriorTs),
      pf: numeroObrigatorio(anteriorPf),
      origem: origemAnterior,
    } : undefined;
    const validacao = solicitarCalculoDofSchema.safeParse({
      pessoaId, vinculoId, inicio, fim, anos: tabela.anos.map(ano),
      ...(acumuladoAnterior ? { acumuladoAnterior } : {}),
      confirmacaoDados: confirmado,
      ajustesCadastro,
    });
    if (!validacao.success) {
      onErro(new ErroApi(400, 'Confira os valores anuais, o acumulado anterior e a confirmação dos dados.'));
      return;
    }
    try {
      onLimpar();
      setOcupado(true);
      setResultado(null);
      setPedidoCalculado(null);
      setResultadoSalvo(false);
      setMensagem('');
      const calculado = await api.calcularDof(csrf, validacao.data);
      if (ativa.current && calculado.admissaoConsiderada !== admissaoAtual) {
        setAdmissaoAtual(calculado.admissaoConsiderada);
        setTabela(null);
        invalidar();
        onErro(new ErroApi(409, 'A admissão mudou na fonte. Prepare a tabela novamente e confira todos os valores.'));
      } else if (ativa.current) {
        const alterado = !rascunho || JSON.stringify(validacao.data) !== JSON.stringify(rascunho.entrada);
        setResultado(calculado);
        setPedidoCalculado(validacao.data);
        setResultadoSalvo(!alterado);
        marcarCalculo(alterado);
      }
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  /** Grava entrada calculada com revisão e confirmação dos anos removidos; falha de rede exige conferir antes de repetir. */
  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!pedidoCalculado || !resultado || !podeSalvar) {
      onErro(new ErroApi(400, 'Calcule e confira os lançamentos antes de salvar.'));
      return;
    }
    if (anosExcluidos.length > 0 && !confirmouRemocao) {
      onErro(new ErroApi(400, 'Confirme os anos removidos antes de salvar o rascunho.'));
      return;
    }
    // O primeiro salvamento (criação) dispensa o motivo (D4, FR-011); toda alteração seguinte o exige.
    const criacao = criarRascunhoDofSchema.safeParse({ calculo: pedidoCalculado, admissaoEsperada: resultado.admissaoConsiderada });
    const alteracao = rascunho ? atualizarRascunhoDofSchema.safeParse({
      calculo: pedidoCalculado, admissaoEsperada: resultado.admissaoConsiderada, motivo, revisao: rascunho.revisao,
      ...(anosExcluidos.length > 0 ? { anosRemovidosConfirmados: anosExcluidos } : {}),
    }) : null;
    if (rascunho ? !alteracao?.success : !criacao.success) {
      onErro(new ErroApi(400, rascunho ? 'Informe o motivo dos lançamentos ou da alteração, com até 2.000 caracteres.'
        : 'Calcule e confira os lançamentos antes de salvar.'));
      return;
    }
    try {
      onLimpar();
      setOcupado(true);
      setMensagem('');
      const salvo = rascunho && alteracao?.success
        ? await api.atualizarRascunhoDof(csrf, rascunho.id, alteracao.data)
        : criacao.success ? await api.criarRascunhoDof(csrf, criacao.data) : null;
      if (!salvo) return;
      if (ativa.current) {
        setRascunho(salvo);
        avisarSalvo.current?.(salvo);
        marcarCalculo(false);
        setAdmissaoAtual(salvo.admissao);
        setResultado(salvo.resultado);
        setResultadoSalvo(true);
        setMotivo('');
        setConfirmouRemocao(false);
        if (salvo.admissao !== salvo.resultado.admissaoConsiderada) {
          setTabela(null);
          setConfirmado(false);
          setPedidoCalculado(null);
          setMensagem(`Rascunho salvo na revisão ${salvo.revisao}, mas a admissão mudou. Reabra o vínculo e confira novamente.`);
        } else {
          setPedidoCalculado(salvo.entrada);
          setMensagem(`Rascunho salvo na revisão ${salvo.revisao}. Ele não foi conferido nem emitido.`);
        }
      }
    } catch (erro) {
      if (ativa.current) {
        onErro(erro instanceof ErroApi && erro.status === 0
          ? new ErroApi(0, 'Não foi possível confirmar a gravação. Reabra seus rascunhos e confira antes de tentar novamente.')
          : erro);
      }
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  const admissaoParaTabela = admissaoAtual ?? rascunho?.resultado.admissaoConsiderada ?? inicio;
  const inicioEfetivo = inicio < admissaoParaTabela ? admissaoParaTabela : inicio;
  const anosPagina = tabela?.anos.slice(pagina * tamanhoPagina, (pagina + 1) * tamanhoPagina) ?? [];
  const anosTabela = new Set(tabela?.anos ?? []);
  const anosExcluidos = rascunho && tabela
    ? rascunho.entrada.anos.filter((ano) => !anosTabela.has(ano.ano)).map((ano) => ano.ano)
    : [];
  const edicaoIndisponivel = somenteLeitura || Boolean(rascunho?.encaminhamento);
  const bloqueioCalculo = ocupado || blocosPendentes || processoPendente || encaminhamentoPendente
    || operacaoEncaminhamento || operacaoConferencia || edicaoIndisponivel || !admissaoAtual;
  const bloqueioSalvar = ocupado || blocosPendentes || processoPendente || encaminhamentoPendente
    || operacaoEncaminhamento || operacaoConferencia || edicaoIndisponivel;
  const fonteCadastro: Omit<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'> | null = referencia ? {
    ...referencia.cadastro, consultadoEm: rascunho?.atualizadoEm ?? new Date().toISOString(),
    nivel: nivelDof(referencia.cadastro.referencia ?? '').nivel || null,
    avisoNivel: null,
  } : null;
  const fonteReferencia = fonteCadastro ?? fontePrevia ?? { nome, matricula, admissao: admissaoAtual };
  const fonteEdicao = aplicarAjustesCadastro(fonteReferencia, ajustesCadastro);
  const fonteCompleta = fonteCadastro ? aplicarAjustesCadastro(fonteCadastro, ajustesCadastro) : null;
  if (fonteCompleta) {
    const nivel = nivelDof(fonteCompleta.referencia ?? '');
    fonteCompleta.nivel = nivel.nivel || null;
    fonteCompleta.avisoNivel = nivel.avisos.join(' ') || null;
  }
  const previaLocal = useMemo(() => {
    if (!admissaoAtual || !tabela || tabela.inicio !== inicio || tabela.fim !== fim) return { erro: 'Informe um período válido e prepare a tabela anual.' };
    if (!confirmado && tabela.anos.some((ano) => campos.some(([campo]) => !(valores[ano]?.[campo] ?? '').trim()))) {
      return { erro: 'Há dias não informados. Preencha os valores ou confirme o tratamento dos vazios como zero.' };
    }
    const entrada = solicitarCalculoDofSchema.safeParse({
      pessoaId, vinculoId, inicio, fim, confirmacaoDados: true, ajustesCadastro,
      anos: tabela.anos.map((ano) => ({
        ano, abrangencia: abrangencias[ano] ?? 'intervalo_declarado',
        ...Object.fromEntries(campos.map(([campo]) => [campo, Number(valores[ano]?.[campo] || 0)])),
      })),
      ...(inicio > admissaoAtual ? { acumuladoAnterior: {
        ts: anteriorTs.trim() ? Number(anteriorTs) : NaN, pf: anteriorPf.trim() ? Number(anteriorPf) : NaN, origem: origemAnterior,
      } } : {}),
    });
    if (!entrada.success) return { erro: 'Confira datas, identificação, dias anuais e acumulados. A prévia não usa totais antigos.' };
    return calcularPreviaDof(entrada.data, admissaoAtual, new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }));
  }, [pessoaId, vinculoId, inicio, fim, tabela, valores, confirmado, ajustesCadastro, admissaoAtual, abrangencias, anteriorTs, anteriorPf, origemAnterior]);
  function alterarCadastro(ajustes: AjustesCadastro) {
    setAjustesCadastro(ajustes);
    setAdmissaoAtual(ajustes.admissao ?? referencia?.cadastro.admissao ?? admissao);
    invalidar();
  }
  return { ajustesCadastro, alterarCadastro, fonteEdicao, fonteReferencia, fonteCompleta, referencia, previaLocal, id, rascunho, nome, matricula, admissaoAtual, somenteLeitura, podeSalvar, onErro, onLimpar, resultado, aba, setAba, csrf, calculoPendente, blocosPendentes, encaminhamentoPendente, operacaoEncaminhamento, operacaoConferencia, ocupado, edicaoIndisponivel, setRascunho, onPendente, marcarProcesso, bloqueioCalculo, inicio, setInicio, setTabela, invalidar, fim, setFim, preparar, calcular, tabela, inicioEfetivo, anteriorTs, setAnteriorTs, anteriorPf, setAnteriorPf, origemAnterior, setOrigemAnterior, pagina, anosPagina, abrangencias, valores, atualizar, setPagina, confirmado, setConfirmado, marcarCalculo, resultadoSalvo, mensagem, pedidoCalculado, salvar, bloqueioSalvar, anosExcluidos, confirmouRemocao, setConfirmouRemocao, motivo, setMotivo, destinoPrevia, setFontePrevia, processoPendente, marcarBlocos, setProvaPrevia, setOcupado, provaPrevia, marcarConferencia, onFechar, marcarEncaminhamento, setOperacaoEncaminhamento, setDestinoPrevia, confirmarSaida, rascunhoInicial };
}
