import type { RascunhoDof, UltimaDevolucaoDof } from '@sisdoc/contratos';
import { useEffect, useState, type JSX } from 'react';
import { api, ErroApi } from '../infraestrutura/api';

type ConsultaProps = {
  rascunho: RascunhoDof;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

type ConsultaUltimaDevolucaoDof = {
  resultado: UltimaDevolucaoDof | null;
  falhou: boolean;
  /** Fatia 5: quem vê o rascunho mas não participa recebe 403; a seção some, sem erro (menos dado exposto). */
  semAcesso: boolean;
  tentarDeNovo: () => void;
};

type Devolucao = NonNullable<UltimaDevolucaoDof['devolucao']>;

/** Consulta a última devolução da revisão aberta; refaz a cada revisão nova ou nova tentativa. */
function useUltimaDevolucaoDof(
  id: string,
  revisao: number,
  onErro: (erro: unknown) => void,
): ConsultaUltimaDevolucaoDof {
  const [resultado, setResultado] = useState<UltimaDevolucaoDof | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [semAcesso, setSemAcesso] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativa = true;
    setResultado(null);
    setFalhou(false);
    setSemAcesso(false);
    api
      .ultimaDevolucaoDof(id)
      .then((resposta) => {
        if (!ativa) return;
        if (resposta.documentoId !== id || resposta.revisao !== revisao) {
          throw new ErroApi(409, 'O rascunho mudou. Reabra-o antes de consultar a devolução.');
        }
        setResultado(resposta);
      })
      .catch((erro: unknown) => {
        if (!ativa) return;
        if (erro instanceof ErroApi && erro.status === 403) {
          setSemAcesso(true);
          return;
        }
        setFalhou(true);
        onErro(erro);
      });
    return () => {
      ativa = false;
    };
  }, [id, revisao, tentativa, onErro]);

  return { resultado, falhou, semAcesso, tentarDeNovo: () => setTentativa((atual) => atual + 1) };
}

export function UltimaDevolucaoDof({ rascunho, onErro, onLimpar }: ConsultaProps): JSX.Element | null {
  const { id, revisao } = rascunho;
  const { resultado, falhou, semAcesso, tentarDeNovo } = useUltimaDevolucaoDof(id, revisao, onErro);

  if (semAcesso) return null;
  if (falhou) {
    return (
      <p className="aviso erro">
        Não foi possível consultar a última devolução.{' '}
        <button
          type="button"
          className="secundario"
          onClick={() => {
            onLimpar();
            tentarDeNovo();
          }}
        >
          Tentar novamente
        </button>
      </p>
    );
  }
  if (!resultado || resultado.documentoId !== id || resultado.revisao !== revisao) {
    return <p role="status">Consultando devoluções...</p>;
  }
  if (!resultado.devolucao) return null;
  return <QuadroUltimaDevolucaoDof devolucao={resultado.devolucao} />;
}

function QuadroUltimaDevolucaoDof({ devolucao }: { devolucao: Devolucao }): JSX.Element {
  return (
    <section className="aviso" aria-labelledby="ultima-devolucao-titulo">
      <h4 id="ultima-devolucao-titulo">Última devolução para ajustes</h4>
      <p>
        Por {devolucao.coordenadorNome}, em{' '}
        {new Date(devolucao.devolvidoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. O documento
        permanece não conferido.
      </p>
      <p className="texto-devolucao">{devolucao.motivo}</p>
    </section>
  );
}
