import type { TabelaCarga } from '@sisdoc/contratos';
import { useState } from 'react';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import { enviarBruto, ErroApi, jsonDaResposta, validar } from '../../infraestrutura/api';
import {
  consultaDoEnvio,
  motivoDeConferir,
  motivoDeGravar,
  resumoDaGravacao,
  type ModoEnvio,
} from './envio-importacao';
import { abasSchema, LIMITE_BYTES, respostaCargaSchema, type RespostaCarga } from './esquemas-importacao';

type EntradaImportacao = {
  csrf: string;
  confirmar: Confirmar;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
  /** Importação gravada: a lista de "Importações realizadas" é relida. */
  onGravada: () => void;
};

export type ImportacaoArquivo = {
  arquivo: File | null;
  tabela: TabelaCarga | '';
  completa: boolean;
  abas: string[] | null;
  abaArquivo: string;
  relatorio: RespostaCarga | null;
  gravado: boolean;
  enviando: boolean;
  xlsx: boolean;
  zip: boolean;
  precisaTabela: boolean;
  motivoConferir: string | null;
  motivoGravar: string | null;
  /** A troca de arquivo zera as abas consultadas e o relatório. */
  escolherArquivo: (arquivo: File | null) => void;
  escolherTabela: (tabela: TabelaCarga | '') => void;
  escolherCompleta: (completa: boolean) => void;
  escolherAba: (aba: string) => void;
  consultarAbas: () => Promise<void>;
  processar: (modo: ModoEnvio) => Promise<void>;
};

type Estado = Pick<
  ImportacaoArquivo,
  'arquivo' | 'tabela' | 'completa' | 'abaArquivo' | 'relatorio' | 'xlsx' | 'zip'
> & {
  setAbas: (abas: string[] | null) => void;
  setAbaArquivo: (aba: string) => void;
  setRelatorio: (relatorio: RespostaCarga | null) => void;
  setGravado: (gravado: boolean) => void;
  setEnviando: (enviando: boolean) => void;
  limpar: () => void;
};

function consultaDasAbas(estado: Estado, entrada: EntradaImportacao): () => Promise<void> {
  return async function consultarAbas(): Promise<void> {
    if (!estado.arquivo) return;
    estado.setEnviando(true);
    try {
      const resposta = await enviarBruto(
        'admin/cargas/abas',
        entrada.csrf,
        estado.arquivo,
        'application/octet-stream',
        'Não foi possível consultar as abas.',
      );
      const nomes = validar(abasSchema, await jsonDaResposta(resposta));
      estado.setAbas(nomes);
      estado.setAbaArquivo(nomes[0]);
      estado.limpar();
    } catch (erro) {
      entrada.onErro(erro);
    } finally {
      estado.setEnviando(false);
    }
  };
}

/** Recusa antes do envio: sem arquivo, acima de 64 MB ou CSV sem planilha escolhida. */
function arquivoRecusado(estado: Estado, onErro: (erro: unknown) => void): boolean {
  const { arquivo } = estado;
  if (!arquivo) return true;
  if (arquivo.size > LIMITE_BYTES) {
    onErro(new ErroApi(413, 'O arquivo excede o limite de 64 MB.'));
    return true;
  }
  if (!estado.zip && !estado.xlsx && !estado.tabela) {
    onErro(new ErroApi(400, 'Escolha a planilha deste arquivo CSV.'));
    return true;
  }
  return false;
}

function processamento(estado: Estado, entrada: EntradaImportacao): (modo: ModoEnvio) => Promise<void> {
  const { arquivo, completa, relatorio } = estado;
  return async function processar(modo): Promise<void> {
    if (arquivoRecusado(estado, entrada.onErro) || !arquivo) return;
    if (
      modo === 'gravar' &&
      relatorio &&
      !(await entrada.confirmar({
        titulo: 'Gravar importação',
        rotuloAcao: 'Gravar importação',
        resumo: resumoDaGravacao(arquivo, completa, relatorio),
        descricao:
          'Os dados conferidos são aplicados ao cadastro. A importação pode ser desfeita depois em Importações realizadas.',
      }))
    )
      return;
    const consulta = consultaDoEnvio(modo, completa, estado.tabela, estado.abaArquivo, relatorio);
    estado.setEnviando(true);
    try {
      const resposta = await enviarBruto(
        `admin/cargas?${consulta}`,
        entrada.csrf,
        arquivo,
        'application/octet-stream',
        'Não foi possível processar o arquivo.',
      );
      const resultado = validar(respostaCargaSchema, await jsonDaResposta(resposta));
      estado.setRelatorio(resultado);
      estado.setGravado(modo === 'gravar' && resultado.cargaId !== null);
      if (modo !== 'gravar') return;
      entrada.onMensagem(
        resultado.cargaId ? 'Importação gravada.' : 'Nada a gravar: o cadastro já está igual ao arquivo.',
      );
      entrada.onGravada();
    } catch (erro) {
      entrada.onErro(erro);
    } finally {
      estado.setEnviando(false);
    }
  };
}

/** Arquivo escolhido, planilha, aba e relatório da conferência, com as ações de consultar abas, conferir e gravar. */
export function useImportacaoArquivo(entrada: EntradaImportacao): ImportacaoArquivo {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [tabela, setTabela] = useState<TabelaCarga | ''>('');
  const [completa, setCompleta] = useState(false);
  const [abas, setAbas] = useState<string[] | null>(null);
  const [abaArquivo, setAbaArquivo] = useState('');
  const [relatorio, setRelatorio] = useState<RespostaCarga | null>(null);
  const [gravado, setGravado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const xlsx = arquivo?.name.toLowerCase().endsWith('.xlsx') ?? false;
  const zip = arquivo?.name.toLowerCase().endsWith('.zip') ?? false;
  const precisaTabela = !!arquivo && !zip && !(xlsx && !tabela);
  const motivoConferir = motivoDeConferir(enviando, arquivo, precisaTabela, tabela, xlsx);
  const motivoGravar = motivoDeGravar(enviando, motivoConferir, relatorio, gravado);
  const limpar = (): void => {
    setRelatorio(null);
    setGravado(false);
  };
  const lido = { arquivo, tabela, completa, abas, abaArquivo, relatorio, gravado, enviando, xlsx, zip, precisaTabela };
  const valores = { ...lido, motivoConferir, motivoGravar };
  const alteracoes = { setAbas, setAbaArquivo, setRelatorio, setGravado, setEnviando, limpar };
  const estado: Estado = { ...lido, ...alteracoes };
  return {
    ...valores,
    escolherArquivo: (escolhido) => {
      setArquivo(escolhido);
      setAbas(null);
      setAbaArquivo('');
      limpar();
    },
    escolherTabela: (escolhida) => {
      setTabela(escolhida);
      limpar();
    },
    escolherCompleta: (marcada) => {
      setCompleta(marcada);
      limpar();
    },
    escolherAba: (aba) => {
      setAbaArquivo(aba);
      limpar();
    },
    consultarAbas: consultaDasAbas(estado, entrada),
    processar: processamento(estado, entrada),
  };
}
