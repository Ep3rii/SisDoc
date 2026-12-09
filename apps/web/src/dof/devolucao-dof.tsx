import type { RascunhoDof, UltimaDevolucaoDof } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { api, ErroApi } from '../infraestrutura/api';

type ConsultaProps = {
  rascunho: RascunhoDof;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

export function UltimaDevolucaoDof({ rascunho, onErro, onLimpar }: ConsultaProps) {
  const [resultado, setResultado] = useState<UltimaDevolucaoDof | null>(null);
  const [falhou, setFalhou] = useState(false);
  /** Fatia 5: quem vê o rascunho mas não participa recebe 403; a seção some, sem erro (menos dado exposto). */
  const [semAcesso, setSemAcesso] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const { id, revisao } = rascunho;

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
            setTentativa((atual) => atual + 1);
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
  return (
    <section className="aviso" aria-labelledby="ultima-devolucao-titulo">
      <h4 id="ultima-devolucao-titulo">Última devolução para ajustes</h4>
      <p>
        Por {resultado.devolucao.coordenadorNome}, em{' '}
        {new Date(resultado.devolucao.devolvidoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. O
        documento permanece não conferido.
      </p>
      <p className="texto-devolucao">{resultado.devolucao.motivo}</p>
    </section>
  );
}
