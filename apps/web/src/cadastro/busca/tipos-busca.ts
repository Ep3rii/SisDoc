import type { TipoDtc } from '@sisdoc/contratos';
import type { ReactNode } from 'react';
import type { Rota } from '../../aplicacao/rotas';
import type { Servidor } from '../../dtc/contexto';
import type { Props, ProtecaoEdicao } from '../contexto';
import type { Consulta } from './memoria-busca';
import type { AbrirDocumentoServidor } from '../documentos-servidor';
import type { AbrirCopia } from '../ficha/tipos-ficha';

export type RotaCadastro = Extract<Rota, { tela: 'inicio' | 'servidores' | 'servidor' }>;
export type RotaFicha = Extract<Rota, { tela: 'servidor' }>;

export type PropsServidores = Props &
  ProtecaoEdicao & {
    csrf: string;
    podeSalvar: boolean;
    rota: RotaCadastro;
    /** Muda a cada busca nova pedida pelo operador (o termo vem da memória da aba). */
    versaoBusca: number;
    /** Área de trabalho do Início (fatia 8): pendências ou painel do admin e "Continuar de onde parei". */
    inicio?: ReactNode;
    onRota: (rota: Rota, modo: 'push' | 'replace') => void;
    onBuscar: (consulta: Consulta) => void;
    onNovaDtc: (tipo: TipoDtc, servidor: Servidor) => void;
    onCalcularDof: (pessoaId: string, vinculoId: string) => void;
    /** Abre um documento da ficha pelo endereço do documento (fatias 5 e 6). */
    onAbrirDocumento?: AbrirDocumentoServidor;
    /** "Nova DOF a partir da última emitida" (fatia 7): abre o rascunho criado pela cópia da emissão. */
    onAbrirCopia?: AbrirCopia;
  };
