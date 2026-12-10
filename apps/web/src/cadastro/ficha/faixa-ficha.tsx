import { mascararCpf } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { DadosDe } from '../../compartilhado/dados-de';
import { AcoesFaixaFicha, TiposNovaDtc } from './acoes-faixa-ficha';
import type { FichaEmTela } from './tipos-ficha';

type PropsFaixa = { ficha: FichaEmTela };

/** Faixa fixa da ficha: identificação, vínculo, ações de novo documento e o aviso da cópia. */
export function FaixaFicha({ ficha }: PropsFaixa): JSX.Element {
  const { detalhe, vinculos, ativo, escolha, copia } = ficha;
  return (
    <div className="faixa-ficha">
      <IdentificacaoFicha ficha={ficha} />
      {detalhe && vinculos.length > 0 && <AcoesFaixaFicha ficha={ficha} />}
      {ficha.props.podeSalvar && ativo && escolha.escolhendoTipo && detalhe && (
        <TiposNovaDtc ficha={ficha} ativo={ativo} detalhe={detalhe} />
      )}
      {copia.avisoCopia && (
        <p className="aviso" role="status">
          {copia.avisoCopia}
        </p>
      )}
    </div>
  );
}

function IdentificacaoFicha({ ficha }: PropsFaixa): JSX.Element {
  const { detalhe, lidoEm, trocarContexto } = ficha;
  const { onVoltarResultados, onFechar } = ficha.props;
  return (
    <div className="ficha-cabecalho">
      <div className="faixa-identificacao">
        <h2 id="detalhe-titulo">Ficha do servidor</h2>
        {detalhe && (
          <>
            <h3>{detalhe.pessoa.nome}</h3>
            <div className="linha-faixa">
              <p>
                CPF <span className="nowrap">{mascararCpf(detalhe.pessoa.cpf)}</span> · {detalhe.matriculas.length}{' '}
                matrícula(s) · {detalhe.totalVinculos} vínculo(s)
              </p>
              {lidoEm && <DadosDe momento={lidoEm} />}
            </div>
          </>
        )}
      </div>
      <div className="acoes">
        {onVoltarResultados && (
          <button type="button" className="secundario" onClick={() => trocarContexto(onVoltarResultados)}>
            Voltar aos resultados
          </button>
        )}
        <button type="button" className="secundario" onClick={() => trocarContexto(onFechar)}>
          Trocar servidor
        </button>
      </div>
    </div>
  );
}
