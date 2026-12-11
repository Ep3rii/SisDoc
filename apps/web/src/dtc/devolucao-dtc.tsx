import type { UltimaDevolucaoDtc } from '@sisdoc/contratos';
import { useEffect, useState, type JSX } from 'react';
import { diaMes } from '../compartilhado/glossario';
import { api, ErroApi } from '../infraestrutura/api';

/**
 * Faixa "Devolvida por X em dd/mm: motivo" da DTC devolvida (fatia 5; US4 cena 1; FR-021). O motivo é lido só ao
 * abrir o documento, por `GET /dtc/:id/ultima-devolucao`, que confere a participação e audita cada leitura; a
 * lista nunca o traz. O motivo é texto puro (nada de HTML). Quem não participa recebe 403 e a faixa não aparece.
 */
export function FaixaDevolucaoDtc({
  id,
  revisao,
  onIrParaEtapa,
}: {
  id: string;
  revisao: number;
  /** Abre a etapa de edição; sem ela (documento que a sessão não edita), o botão não aparece. */
  onIrParaEtapa: (() => void) | null;
}): JSX.Element | null {
  const [resultado, setResultado] = useState<UltimaDevolucaoDtc | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativa = true;
    setResultado(null);
    setFalhou(false);
    api
      .ultimaDevolucaoDtc(id)
      .then((resposta) => {
        if (!ativa || resposta.documentoId !== id || resposta.revisao !== revisao) return;
        setResultado(resposta);
      })
      .catch((erro: unknown) => {
        // 403: a sessão vê o documento, mas não participa dele; nada a mostrar (menos dado exposto).
        if (ativa && !(erro instanceof ErroApi && erro.status === 403)) setFalhou(true);
      });
    return () => {
      ativa = false;
    };
  }, [id, revisao, tentativa]);

  if (falhou) {
    return (
      <p className="aviso erro faixa-devolucao-falha">
        Não foi possível consultar a última devolução. Nenhum dado foi alterado.{' '}
        <button type="button" className="secundario" onClick={() => setTentativa((atual) => atual + 1)}>
          Tentar de novo
        </button>
      </p>
    );
  }
  if (!resultado?.devolucao) return null;
  return <FaixaDevolucao devolucao={resultado.devolucao} onIrParaEtapa={onIrParaEtapa} />;
}

/** Devolução já lida (com o motivo). */
type DevolucaoLida = NonNullable<UltimaDevolucaoDtc['devolucao']>;

/** A faixa em si, sem leitura: o motivo e, quando a sessão edita o documento, "Ir para a etapa". */
function FaixaDevolucao({
  devolucao,
  onIrParaEtapa,
}: {
  devolucao: DevolucaoLida;
  onIrParaEtapa: (() => void) | null;
}): JSX.Element {
  const { devolvidoPorNome, devolvidoEm, motivo } = devolucao;
  return (
    <section className="aviso faixa-devolucao" aria-label="Devolução para ajustes">
      <p>
        <strong>
          Devolvida por {devolvidoPorNome} em {diaMes(devolvidoEm)}:
        </strong>{' '}
        <span className="texto-devolucao">{motivo}</span>
      </p>
      {onIrParaEtapa && (
        <div className="acoes">
          <button type="button" className="secundario" onClick={onIrParaEtapa}>
            Ir para a etapa
          </button>
        </div>
      )}
    </section>
  );
}
