import { TABELAS_CARGA, type CargaResumo, type OcorrenciaCarga, type RelatorioCarga } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { nomeOcorrencia, nomesTabela } from './nomes-importacao';

export function Relatorio({ relatorio, gravado }: { relatorio: RelatorioCarga; gravado: boolean }): JSX.Element {
  const total = relatorio.ocorrencias.length + relatorio.ocorrenciasOmitidas;
  return (
    <div className="painel relatorio-importacao" role="status">
      <h3>{gravado ? 'Importação gravada' : 'Conferência concluída — nada foi gravado'}</h3>
      <TabelaContagens relatorio={relatorio} />
      {!relatorio.podeGravar && (
        <p className="aviso">Nada a incluir ou alterar: o cadastro já está igual a este arquivo.</p>
      )}
      {total > 0 && (
        <details open={total <= 20}>
          <summary>{total} ocorrência(s) para conferir no sistema de origem</summary>
          <Ocorrencias itens={relatorio.ocorrencias} canal={relatorio.canal} />
          {relatorio.ocorrenciasOmitidas > 0 && (
            <p>
              Mais {relatorio.ocorrenciasOmitidas} ocorrência(s) fora desta prévia; após gravar, todas ficam na
              importação.
            </p>
          )}
        </details>
      )}
    </div>
  );
}

function TabelaContagens({ relatorio }: { relatorio: RelatorioCarga }): JSX.Element {
  const tabelas = TABELAS_CARGA.filter((tabela) => relatorio.contagens[tabela]);
  return (
    <div className="tabela">
      <table>
        <thead>
          <tr>
            <th scope="col">Planilha</th>
            <th scope="col">Linhas</th>
            <th scope="col">Incluir</th>
            <th scope="col">Alterar</th>
            <th scope="col">Inalteradas</th>
            <th scope="col">Não gravadas</th>
            <th scope="col">Para conferir</th>
          </tr>
        </thead>
        <tbody>
          {tabelas.map((tabela) => {
            const c = relatorio.contagens[tabela]!;
            return (
              <tr key={tabela}>
                <th scope="row">{nomesTabela[tabela]}</th>
                <td>{c.linhas}</td>
                <td>{c.incluir}</td>
                <td>{c.alterar}</td>
                <td>{c.inalteradas}</td>
                <td>{c.rejeitadas}</td>
                <td>{c.divergentes}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Ocorrencias({
  itens,
  canal,
}: {
  itens: readonly OcorrenciaCarga[];
  canal: CargaResumo['canal'];
}): JSX.Element {
  return (
    <div className="tabela">
      <table>
        <thead>
          <tr>
            <th scope="col">Planilha</th>
            <th scope="col">Linha</th>
            <th scope="col">Tipo</th>
            <th scope="col">Motivo</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((item, indice) => (
            <tr key={indice}>
              <td>{nomesTabela[item.tabela]}</td>
              <td>{item.posicao ?? '—'}</td>
              <td>{nomeOcorrencia(item.tipo, canal)}</td>
              <td>{item.motivo}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
