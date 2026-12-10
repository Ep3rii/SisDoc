import { useState, type RefObject } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { useConfirmacao, type ItemResumo } from '../../compartilhado/dialogo-confirmacao';
import { api, ErroApi } from '../../infraestrutura/api';
import type { PropsDetalhe, VinculoComMatricula } from './tipos-ficha';
import type { ItemDocumentoServidor } from '../documentos-da-pessoa/use-documentos-servidor';
import { buscarUltimaDofEmitida } from './ultima-dof-emitida';

type EntradaCopia = Pick<
  PropsDetalhe,
  'pessoaId' | 'csrf' | 'onAbrirCopia' | 'confirmarSaida' | 'onLimpar' | 'onErro'
> & { ativa: RefObject<boolean> };

export type CopiaUltimaDof = {
  copiando: boolean;
  avisoCopia: string;
  setAvisoCopia: (aviso: string) => void;
  copiarUltima: (ativo: VinculoComMatricula | undefined) => Promise<void>;
};

export function resumoDaCopia(ultima: ItemDocumentoServidor, numero: string, ativo: VinculoComMatricula): ItemResumo[] {
  return [
    ['Documento', 'DOF'],
    ['Número', <span className="nowrap">{numero}</span>],
    ['Emitida em', dataTabela(ultima.atualizadoEm)],
    ['Matrícula', <span className="nowrap">{ativo.matricula}</span>],
    ['Vínculo', String(ativo.numeroVinculo)],
  ];
}

/**
 * "Nova DOF a partir da última emitida" (auditoria R3): procura, só quando pedido, a DOF emitida mais recente do
 * vínculo ativo entre os documentos que esta sessão vê, confirma com o resumo e cria o rascunho pela cópia da emissão
 * (`POST /documentos/:id/copia`, sem mudança de API). A emissão original não muda.
 */
export function useCopiaUltimaDof(entrada: EntradaCopia): CopiaUltimaDof {
  const { pessoaId, csrf, onAbrirCopia, confirmarSaida, onLimpar, onErro, ativa } = entrada;
  const [copiando, setCopiando] = useState(false);
  const [avisoCopia, setAvisoCopia] = useState('');
  const confirmar = useConfirmacao();
  async function copiarUltima(ativo: VinculoComMatricula | undefined): Promise<void> {
    // confirmarSaida pergunta ao operador: só é chamada se as guardas anteriores passarem.
    if (!ativo || !onAbrirCopia || copiando || !confirmarSaida()) return;
    onLimpar();
    setAvisoCopia('');
    setCopiando(true);
    try {
      const ultima = await buscarUltimaDofEmitida(pessoaId, ativo.id);
      if (!ativa.current) return;
      if (!ultima?.numero || !ultima.emissaoId) {
        setAvisoCopia('Nenhuma DOF emitida deste vínculo para copiar. Use "Nova DOF".');
        return;
      }
      const { numero, emissaoId } = ultima;
      const confirmado = await confirmar({
        titulo: 'Copiar como rascunho',
        rotuloAcao: 'Criar rascunho',
        descricao:
          'Cria um rascunho novo com os dados da última DOF emitida deste vínculo. A emissão original não é alterada.',
        resumo: resumoDaCopia(ultima, numero, ativo),
      });
      if (!confirmado) return;
      const resultado = await api.copiarEmitido(csrf, ultima.id, 'DOF');
      if (resultado.origemEmissaoId !== emissaoId) {
        throw new ErroApi(0, 'Não foi possível confirmar a cópia. Consulte os rascunhos antes de tentar novamente.');
      }
      if (ativa.current) onAbrirCopia('DOF', resultado.documentoId, numero);
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setCopiando(false);
    }
  }
  return { copiando, avisoCopia, setAvisoCopia, copiarUltima };
}
