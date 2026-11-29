import {
  referenciaServidorSchema, tipoReferenciaSchema, type ReferenciaServidor, type TipoReferencia,
} from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { requisitar, validar } from '../infraestrutura/api';
import type { Props } from './contexto';
import { dataCivilTexto } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';

const nomesTipo: Record<TipoReferencia, string> = {
  historico_funcional: 'Histórico funcional',
  historico_financeiro: 'Histórico financeiro',
  dependentes: 'Dependentes',
};

/** Consulta auditada dos dados completos do vínculo e de seus históricos (somente leitura). */
export function Referencias({ pessoaId, vinculoId, onErro }: { pessoaId: string; vinculoId: string; onErro: Props['onErro'] }) {
  const [tipo, setTipo] = useState<TipoReferencia>('historico_funcional');
  const paginacao = usePaginacaoCursor();
  const [dados, setDados] = useState<ReferenciaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const { cursor, reiniciar } = paginacao;
  useEffect(() => {
    let ativa = true;
    setDados(null);
    setFalha(null);
    const query = new URLSearchParams({ vinculoId, tipo, limite: '50' });
    if (cursor) query.set('cursor', cursor);
    requisitar(`servidores/${pessoaId}/referencias?${query}`).then((resultado) => {
      if (ativa) setDados(validar(referenciaServidorSchema, resultado));
    }).catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { ativa = false; };
  }, [pessoaId, vinculoId, tipo, cursor, versao, onErro]);
  return <section className="separado" aria-label="Dados de referência para DOF e DTC">
    <h4>Dados de referência — DOF e DTCs</h4>
    <p className="aviso">Dados pessoais completos. Consulte apenas para atividades autorizadas do setor; o acesso é auditado.
      Divergências são corrigidas no sistema de origem e chegam pela importação.</p>
    <label>Consultar<select value={tipo} onChange={(evento) => {
      const valor = tipoReferenciaSchema.safeParse(evento.target.value);
      if (valor.success) { setTipo(valor.data); reiniciar(); }
    }}>
      {(Object.keys(nomesTipo) as TipoReferencia[]).map((chave) => <option key={chave} value={chave}>{nomesTipo[chave]}</option>)}
    </select></label>
    {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar os dados de referência." detalhe={falha}
      onTentarDeNovo={() => setVersao((v) => v + 1)} />
      : !dados ? <EstadoConteudo tipo="carregando" texto="Carregando dados de referência..." /> : <>
        <details className="grupo-formulario" open><summary>Cadastro completo</summary>
        <dl className="dados-servidor">{Object.entries(dados.pessoa).map(([nome, valor]) => <div key={nome}><dt>{nome.replace(/_/g, ' ')}</dt><dd>{dataCivilTexto(valor)}</dd></div>)}</dl>
        </details>
        <details className="grupo-formulario" open><summary>{nomesTipo[tipo]}</summary>
        {dados.registros.length === 0 && <EstadoConteudo tipo="vazio" texto={`Nenhum registro de ${nomesTipo[tipo].toLocaleLowerCase('pt-BR')} neste vínculo.`} />}
        {dados.registros.map((registro) => <dl className="bloco" key={registro.id}>
          {Object.entries(registro.campos).filter(([, valor]) => valor !== null).map(([nome, valor]) =>
            <div key={nome}><dt>{nome.replace(/_/g, ' ')}</dt><dd>{dataCivilTexto(valor)}</dd></div>)}
        </dl>)}
        {(dados.registros.length > 0 || paginacao.indice > 0) && <Paginacao rotulo={`Páginas de ${nomesTipo[tipo].toLocaleLowerCase('pt-BR')}`}
          indice={paginacao.indice} tamanho={50} quantidade={dados.registros.length} temProxima={Boolean(dados.proximoCursor)}
          onAnterior={paginacao.voltar} onProxima={() => { if (dados.proximoCursor) paginacao.avancar(dados.proximoCursor); }} />}
        </details>
      </>}
  </section>;
}
