import {
  fonteEmissaoDtcSchema,
  referenciaServidorSchema,
  type FonteEmissaoDtc,
  type ReferenciaServidor,
} from '@sisdoc/contratos';
import { useEffect } from 'react';
import { requisitar, validar } from '../../infraestrutura/api';
import type { Servidor } from '../contexto';

/** Cadastro de referência do vínculo (sem os ajustes desta declaração), para a etapa Dados e a prévia local. */
export function fonteDaReferencia(referencia: ReferenciaServidor): FonteEmissaoDtc {
  const cadastro = referencia.cadastro;
  return validar(fonteEmissaoDtcSchema, {
    rg: cadastro.rgNumero,
    rgOrgao: cadastro.rgOrgao,
    rgExpedicao: cadastro.rgExpedicao,
    nome: cadastro.nome,
    cpf: cadastro.cpf,
    nascimento: cadastro.nascimento,
    nomeMae: cadastro.nomeMae,
    nomePai: cadastro.nomePai,
    pisPasep: cadastro.pisPasep,
    tituloEleitor: cadastro.tituloEleitor,
    endereco: cadastro.endereco,
    matricula: cadastro.matricula,
    regimeJuridico: cadastro.regimeJuridico,
    cargo: cadastro.cargo,
    referencia: cadastro.referencia,
    orgao: cadastro.orgao,
    admissao: cadastro.admissao,
    numeroVinculo: cadastro.numeroVinculo,
    situacao: cadastro.situacao,
    // Sem períodos IPAM na base (R6): a DTC IPAM usa os períodos do rascunho.
    consultadoEm: new Date().toISOString(),
    periodosIpam: [],
  });
}

/** O cadastro de referência (sem os ajustes) só é lido por quem edita: quem consulta vê os dados da prévia. */
export function useFonteReferenciaDtc(
  servidor: Servidor,
  podeEditar: boolean,
  onErro: (erro: unknown) => void,
  setFonteOriginal: (fonte: FonteEmissaoDtc) => void,
): void {
  useEffect(() => {
    if (!podeEditar) return undefined;
    let corrente = true;
    requisitar(
      `servidores/${servidor.pessoaId}/referencias?${new URLSearchParams({ vinculoId: servidor.vinculoId, tipo: 'historico_funcional', limite: '1' })}`,
    )
      .then((resultado) => {
        if (corrente) setFonteOriginal(fonteDaReferencia(validar(referenciaServidorSchema, resultado)));
      })
      .catch((erro: unknown) => {
        if (corrente) onErro(erro);
      });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma leitura por vínculo, enquanto a sessão edita
  }, [servidor.pessoaId, servidor.vinculoId, podeEditar]);
}
