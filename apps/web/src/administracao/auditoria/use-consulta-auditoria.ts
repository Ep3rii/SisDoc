import {
  FRASES_AUDITORIA,
  fraseAuditoria,
  type FiltrosConsultaAuditoria,
  type PaginaAuditoria,
} from '@sisdoc/contratos';
import { useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import type { FiltrosAuditoria } from '../../aplicacao/rotas';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { usePaginacaoCursor } from '../../compartilhado/paginacao';
import { memoriaFiltros } from '../../aplicacao/sessao/memoria-filtros';
import { api } from '../../infraestrutura/api';
import {
  chaveFiltros,
  consultaDe,
  filtrosDoEndereco,
  formularioInicial,
  formularioVazio,
  type Formulario,
} from './filtros-auditoria';

export type AvisoExportacao = { erro: boolean; texto: string };

export type ConsultaAuditoria = {
  formulario: Formulario;
  aplicada: FiltrosConsultaAuditoria;
  pagina: PaginaAuditoria | null;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  falha: string | null;
  avisoExportacao: AvisoExportacao | null;
  setAvisoExportacao: Dispatch<SetStateAction<AvisoExportacao | null>>;
  acoes: ReadonlyArray<readonly [codigo: string, frase: string]>;
  alterar: (campo: keyof Formulario, valor: string) => void;
  filtrar: (evento: FormEvent<HTMLFormElement>) => void;
  limpar: () => void;
  recarregar: () => void;
};

type LeituraAuditoria = { pagina: PaginaAuditoria | null; falha: string | null; recarregar: () => void };

/** Página de eventos com os filtros aplicados; relida pelo cursor, pela consulta nova ou por `recarregar`. */
function useLeituraAuditoria(
  aplicada: FiltrosConsultaAuditoria,
  cursor: string | undefined,
  onErro: (erro: unknown) => void,
): LeituraAuditoria {
  const [pagina, setPagina] = useState<PaginaAuditoria | null>(null);
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api
      .auditoria(aplicada, cursor)
      .then((resultado) => {
        if (ativa) setPagina(resultado);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [aplicada, cursor, versao, onErro]);
  return { pagina, falha, recarregar: () => setVersao((atual) => atual + 1) };
}

/** Formulário de filtros, consulta aplicada e leitura (o efeito de sincronia com o endereço vem antes da leitura). */
export function useConsultaAuditoria(
  filtros: FiltrosAuditoria,
  onFiltros: (filtros: FiltrosAuditoria) => void,
  onErro: (erro: unknown) => void,
): ConsultaAuditoria {
  const [formulario, setFormulario] = useState<Formulario>(() => formularioInicial(filtros));
  const [aplicada, setAplicada] = useState<FiltrosConsultaAuditoria>(() => consultaDe(formularioInicial(filtros)));
  const paginacao = usePaginacaoCursor();
  const [avisoExportacao, setAvisoExportacao] = useState<AvisoExportacao | null>(null);
  const escrito = useRef(chaveFiltros(filtros));
  const { cursor, reiniciar } = paginacao;
  // Ações em ordem alfabética da frase, com o código como valor (o endereço leva o código).
  const acoes = useMemo(
    () =>
      Object.keys(FRASES_AUDITORIA)
        .map((codigo) => [codigo, fraseAuditoria(codigo, null)] as const)
        .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')),
    [],
  );
  // Endereço trocado de fora (hash digitado, Voltar/Avançar): o formulário e a consulta seguem o endereço.
  useEffect(() => {
    const chave = chaveFiltros(filtros);
    if (chave === escrito.current) return;
    escrito.current = chave;
    const novo = formularioInicial(filtros);
    setFormulario(novo);
    setAplicada(consultaDe(novo));
    reiniciar();
  }, [filtros, reiniciar]);
  const { pagina, falha, recarregar } = useLeituraAuditoria(aplicada, cursor, onErro);
  const alterar = (campo: keyof Formulario, valor: string): void =>
    setFormulario((atual) => ({ ...atual, [campo]: valor }));
  function filtrar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    memoriaFiltros.guardarAuditoria({ usuario: formulario.usuario.trim(), matricula: formulario.matricula.trim() });
    const enderecado = filtrosDoEndereco(formulario);
    escrito.current = chaveFiltros(enderecado);
    onFiltros(enderecado);
    setAvisoExportacao(null);
    reiniciar();
    setAplicada(consultaDe(formulario));
    recarregar();
  }
  function limpar(): void {
    memoriaFiltros.guardarAuditoria({ usuario: '', matricula: '' });
    const novo = formularioVazio();
    setFormulario(novo);
    escrito.current = chaveFiltros({});
    onFiltros({});
    reiniciar();
    setAplicada(consultaDe(novo));
  }
  const consulta = { formulario, aplicada, pagina, paginacao, falha, avisoExportacao, setAvisoExportacao, acoes };
  return { ...consulta, alterar, filtrar, limpar, recarregar };
}
