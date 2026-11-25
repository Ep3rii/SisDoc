import {
  referenciaServidorSchema, tipoReferenciaSchema, type ReferenciaServidor, type TipoReferencia,
} from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { requisitar, validar } from '../infraestrutura/api';
import type { Props } from './contexto';
import { dataCivilTexto } from '../compartilhado/datas-tabela';

const nomesTipo: Record<TipoReferencia, string> = {
  historico_funcional: 'Histórico funcional',
  historico_financeiro: 'Histórico financeiro',
  dependentes: 'Dependentes',
};

/** Consulta auditada dos dados completos do vínculo e de seus históricos (somente leitura). */
export function Referencias({ pessoaId, vinculoId, onErro }: { pessoaId: string; vinculoId: string; onErro: Props['onErro'] }) {
  const [tipo, setTipo] = useState<TipoReferencia>('historico_funcional');
  const [cursor, setCursor] = useState<string | undefined>();
  const [dados, setDados] = useState<ReferenciaServidor | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let ativa = true;
    setDados(null);
    setFalhou(false);
    const query = new URLSearchParams({ vinculoId, tipo, limite: '50' });
    if (cursor) query.set('cursor', cursor);
    requisitar(`servidores/${pessoaId}/referencias?${query}`).then((resultado) => {
      if (ativa) setDados(validar(referenciaServidorSchema, resultado));
    }).catch((erro: unknown) => {
      if (ativa) { setFalhou(true); onErro(erro); }
    });
    return () => { ativa = false; };
  }, [pessoaId, vinculoId, tipo, cursor, versao, onErro]);
  return <section className="separado" aria-label="Dados de referência para DOF e DTC">
    <h4>Dados de referência — DOF e DTCs</h4>
    <p className="aviso">Dados pessoais completos. Consulte apenas para atividades autorizadas do setor; o acesso é auditado.
      Divergências são corrigidas na origem e chegam pela importação.</p>
    <label>Consultar<select value={tipo} onChange={(evento) => {
      const valor = tipoReferenciaSchema.safeParse(evento.target.value);
      if (valor.success) { setTipo(valor.data); setCursor(undefined); }
    }}>
      {(Object.keys(nomesTipo) as TipoReferencia[]).map((chave) => <option key={chave} value={chave}>{nomesTipo[chave]}</option>)}
    </select></label>
    {falhou ? <button type="button" onClick={() => setVersao((v) => v + 1)}>Tentar carregar novamente</button>
      : !dados ? <p role="status">Carregando...</p> : <>
        <details className="grupo-formulario" open><summary>Cadastro completo</summary>
        <dl className="dados-servidor">{Object.entries(dados.pessoa).map(([nome, valor]) => <div key={nome}><dt>{nome.replace(/_/g, ' ')}</dt><dd>{dataCivilTexto(valor)}</dd></div>)}</dl>
        </details>
        <details className="grupo-formulario" open><summary>{nomesTipo[tipo]}</summary>
        {dados.registros.length === 0 && <p>Nenhum registro.</p>}
        {dados.registros.map((registro) => <dl className="bloco" key={registro.id}>
          {Object.entries(registro.campos).filter(([, valor]) => valor !== null).map(([nome, valor]) =>
            <div key={nome}><dt>{nome.replace(/_/g, ' ')}</dt><dd>{dataCivilTexto(valor)}</dd></div>)}
        </dl>)}
        <div className="acoes">
          <button type="button" className="secundario" disabled={!cursor} onClick={() => setCursor(undefined)}>Primeira página</button>
          <button type="button" className="secundario" disabled={!dados.proximoCursor} onClick={() => setCursor(dados.proximoCursor ?? undefined)}>Próxima página</button>
        </div>
        </details>
      </>}
  </section>;
}
