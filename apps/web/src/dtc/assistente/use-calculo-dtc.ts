import { calcularDtc } from '@sisdoc/calculo';
import {
  aplicarAjustesCadastro,
  conteudoDtcSchema,
  type ConteudoDtc,
  type FonteEmissaoDtc,
  type PreviaDtc,
  type ResultadoCalculoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { renderizarDocumentoDtc, renderizarPreviaDtc } from '@sisdoc/templates';
import { useEffect, useMemo } from 'react';
import { avisosDoCalculo, bloqueioDoSalvamento, pendenciasDaTela, pendenciasDoConteudo } from './pendencias-dtc';
import type { PermissoesDtc } from './permissoes-dtc';
import type { PendenciaDtc, PropsAssistenteDtc } from './tipos-assistente-dtc';
import type { EstadoDtc } from './use-estado-dtc';

type CalculoLocal = { resultado: ResultadoCalculoDtc } | { erro: string } | null;

export type CalculoDtc = {
  textoConteudo: string;
  alterado: boolean;
  naoSalvo: boolean;
  conferiu: boolean;
  fonteLeitura: FonteEmissaoDtc | null;
  fonteEdicao: FonteEmissaoDtc | null;
  pendenciasLocais: PendenciaDtc[];
  calculoLocal: CalculoLocal;
  resultado: ResultadoCalculoDtc | null;
  html: string | null;
  avisosCalculo: string[];
  pendencias: PendenciaDtc[];
  salvarAntes: boolean;
  bloqueioSalvar: string | null;
  numeroVinculo: number | null;
  nomeTela: string;
};

const hoje = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** A prévia da API vale enquanto a revisão dela é a gravada e nada mudou na tela; senão, o cálculo é local. */
function calcularNaTela(
  previaServidor: PreviaDtc | null,
  fonteEdicao: FonteEmissaoDtc | null,
  pendenciasLocais: PendenciaDtc[],
  conteudo: ConteudoDtc,
  tipo: TipoDtc,
): CalculoLocal {
  if (previaServidor) return null;
  if (!fonteEdicao) return { erro: 'Carregando dados do servidor para a prévia...' };
  if (pendenciasLocais.length)
    return { erro: 'Complete as etapas para ver a prévia: as pendências estão na etapa Revisar.' };
  if (!fonteEdicao.admissao)
    return { erro: 'Sem a admissão na fonte (ou ajustada nesta declaração), a DTC não pode ser calculada.' };
  const validado = conteudoDtcSchema.safeParse(conteudo);
  if (!validado.success) return { erro: 'Confira os campos das etapas: há valor fora do formato aceito.' };
  return calcularDtc(tipo, validado.data, fonteEdicao.admissao, hoje());
}

function htmlDaPrevia(
  previaServidor: PreviaDtc | null,
  fonteEdicao: FonteEmissaoDtc | null,
  calculoLocal: CalculoLocal,
  conteudo: ConteudoDtc,
  tipo: TipoDtc,
): string | null {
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
}

function resultadoDaTela(previaServidor: PreviaDtc | null, calculoLocal: CalculoLocal): ResultadoCalculoDtc | null {
  if (previaServidor) return previaServidor.documento.resultado;
  if (calculoLocal && 'resultado' in calculoLocal) return calculoLocal.resultado;
  return null;
}

type EntradaCalculo = EstadoDtc & PermissoesDtc & { id: string; props: PropsAssistenteDtc };

/**
 * Derivados do conteúdo: o "não salvo" (avisado ao pai), a prévia (da API ou local), os totais, as pendências e o
 * motivo de "Salvar" não gravar agora.
 */
export function useCalculoDtc(entrada: EntradaCalculo): CalculoDtc {
  const { id, conteudo, documento, previa, fonteOriginal, podeEditar } = entrada;
  const { tipo, onPendente } = entrada.props;
  const textoConteudo = JSON.stringify(conteudo);
  const alterado = textoConteudo !== entrada.base;
  const naoSalvo = podeEditar && alterado;
  useEffect(() => {
    onPendente(naoSalvo);
  }, [naoSalvo, onPendente]);
  const conferiu = entrada.conferidoEm === textoConteudo;
  const ajustes = conteudo.ajustesCadastro;
  const fonteEdicao = useMemo(
    () => (fonteOriginal ? aplicarAjustesCadastro(fonteOriginal, ajustes) : null),
    [fonteOriginal, ajustes],
  );
  const pendenciasLocais = useMemo(() => pendenciasDoConteudo(id, tipo, conteudo), [id, tipo, conteudo]);
  const previaServidor =
    previa && documento && previa.documento.revisao === documento.revisao && !alterado ? previa : null;
  const calculoLocal = useMemo(
    () => calcularNaTela(previaServidor, fonteEdicao, pendenciasLocais, conteudo, tipo),
    [previaServidor, fonteEdicao, pendenciasLocais, conteudo, tipo],
  );
  const resultado = resultadoDaTela(previaServidor, calculoLocal);
  const html = useMemo(
    () => htmlDaPrevia(previaServidor, fonteEdicao, calculoLocal, conteudo, tipo),
    [previaServidor, fonteEdicao, calculoLocal, conteudo, tipo],
  );
  const erroDoCalculo = calculoLocal && 'erro' in calculoLocal && fonteEdicao ? calculoLocal.erro : null;
  const pendencias = pendenciasDaTela(pendenciasLocais, documento, alterado, erroDoCalculo);
  const salvarAntes = !documento || alterado;
  const bloqueioSalvar = bloqueioDoSalvamento({
    podeEditar,
    ocupado: entrada.ocupado !== null,
    pendenciasLocais,
    pendencias,
    documento,
    conferiu,
    alterado,
    motivo: entrada.motivo,
  });
  return {
    textoConteudo,
    alterado,
    naoSalvo,
    conferiu,
    fonteLeitura: previa?.fonte ?? null,
    fonteEdicao,
    pendenciasLocais,
    calculoLocal,
    resultado,
    html,
    avisosCalculo: avisosDoCalculo(resultado, tipo),
    pendencias,
    salvarAntes,
    bloqueioSalvar,
    numeroVinculo: documento?.numeroVinculo ?? fonteOriginal?.numeroVinculo ?? entrada.props.numeroVinculo ?? null,
    nomeTela: documento?.nome ?? fonteEdicao?.nome ?? entrada.props.servidor.nome,
  };
}
