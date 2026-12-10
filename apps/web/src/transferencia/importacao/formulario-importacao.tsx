import { TABELAS_CARGA, type TabelaCarga } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { nomesTabela } from './nomes-importacao';
import { Relatorio } from './relatorio-importacao';
import type { ImportacaoArquivo } from './use-importacao-arquivo';

type PropsImportacao = { importacao: ImportacaoArquivo };

export function FormularioImportacao({ importacao }: PropsImportacao): JSX.Element {
  const { relatorio, xlsx, tabela } = importacao;
  return (
    <div className="painel fluxo-importacao">
      <form
        className="formulario-importacao"
        onSubmit={(evento) => {
          evento.preventDefault();
          void importacao.processar('validar');
        }}
      >
        <CamposArquivo importacao={importacao} />
        {xlsx && tabela && <AbaDoXlsx importacao={importacao} />}
        <RequisitosFormato />
        <AcoesImportacao importacao={importacao} />
      </form>
      {relatorio && <Relatorio relatorio={relatorio} gravado={importacao.gravado} />}
    </div>
  );
}

function CamposArquivo({ importacao }: PropsImportacao): JSX.Element {
  const { xlsx } = importacao;
  return (
    <fieldset className="etapa-formulario">
      <legend>1. Arquivo</legend>
      <div className="grade-formulario campos-importacao">
        <label>
          Arquivo CSV, XLSX ou ZIP
          <input
            type="file"
            required
            accept=".csv,.xlsx,.zip,text/csv,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(evento) => importacao.escolherArquivo(evento.target.files?.[0] ?? null)}
          />
        </label>
        {!importacao.zip && (
          <label>
            Planilha do arquivo{xlsx ? ' (vazio = uma aba por planilha)' : ''}
            <select
              value={importacao.tabela}
              onChange={(e) => importacao.escolherTabela(e.target.value as TabelaCarga | '')}
            >
              <option value="">{xlsx ? 'Arquivo com uma aba por planilha' : 'Escolha a planilha'}</option>
              {TABELAS_CARGA.map((item) => (
                <option key={item} value={item}>
                  {nomesTabela[item]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="marcador">
          <input
            type="checkbox"
            checked={importacao.completa}
            onChange={(e) => importacao.escolherCompleta(e.target.checked)}
          />
          Conferir ausências (registros do cadastro ausentes do arquivo viram ocorrência para conferir; nada é apagado)
        </label>
      </div>
    </fieldset>
  );
}

function AbaDoXlsx({ importacao }: PropsImportacao): JSX.Element {
  const { enviando, abas } = importacao;
  return (
    <fieldset className="etapa-formulario">
      <legend>2. Aba do XLSX</legend>
      <div className="grade-formulario campos-importacao">
        <button
          type="button"
          className="secundario"
          disabled={enviando}
          onClick={() => void importacao.consultarAbas()}
        >
          Consultar abas do arquivo
        </button>
        <label>
          Aba a importar
          <select
            disabled={enviando || !abas}
            value={importacao.abaArquivo}
            onChange={(e) => importacao.escolherAba(e.target.value)}
          >
            <option value="">Primeira aba</option>
            {abas?.map((nome) => (
              <option key={nome} value={nome}>
                {nome}
              </option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

function RequisitosFormato(): JSX.Element {
  return (
    <details className="grupo-formulario orientacao-formato">
      <summary>Requisitos de formato</summary>
      <p>
        Cabeçalho com os nomes das colunas do dicionário de dados; datas AAAA-MM-DD; valores com ponto decimal; CPF com
        11 dígitos. Modelos em <code>referencias/modelos-importacao</code>. Limite de 64 MB.
      </p>
    </details>
  );
}

function AcoesImportacao({ importacao }: PropsImportacao): JSX.Element {
  const { enviando, arquivo, precisaTabela, tabela, xlsx, relatorio, gravado } = importacao;
  const { motivoConferir, motivoGravar } = importacao;
  return (
    <div className="acoes importacao-acoes">
      <button
        type="submit"
        disabled={enviando || !arquivo || (precisaTabela && !tabela && !xlsx)}
        aria-describedby={motivoConferir ? 'motivo-conferir-arquivo' : undefined}
      >
        {enviando ? 'Processando...' : 'Conferir arquivo'}
      </button>
      <MotivoBloqueio id="motivo-conferir-arquivo" motivo={motivoConferir} />
      <button
        type="button"
        className="secundario"
        disabled={enviando || !relatorio || gravado || !relatorio.podeGravar}
        aria-describedby={motivoGravar ? 'motivo-gravar-importacao' : undefined}
        onClick={() => void importacao.processar('gravar')}
      >
        Gravar importação
      </button>
      <MotivoBloqueio id="motivo-gravar-importacao" motivo={motivoGravar} />
    </div>
  );
}
