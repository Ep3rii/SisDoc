import {
  abaDocumentosSchema,
  perfilPermiteAcao,
  tipoDtcSchema,
  type AbaDocumentos,
  type Acao,
  type Papel,
  type TipoDtc,
} from '@sisdoc/contratos';

/**
 * Rotas da web por hash (contracts/rotas-web.md; research.md R11). O hash é a fonte da verdade: a tela é derivada
 * dele e `lerRota(hashRota(r))` = `r` para toda rota válida. Só identificadores no caminho e nos parâmetros (UUIDs,
 * enums, datas de filtro e números de documento); nunca CPF, nome, matrícula de servidor ou termo de busca livre.
 * Parâmetro fora do formato é descartado na leitura, e por isso nunca volta a ser escrito.
 */
export type Grupo = 'DOF' | 'DTC';
export const ABAS_FICHA = ['resumo', 'funcional', 'financeiro', 'dependentes', 'documentos'] as const;
export type AbaFicha = (typeof ABAS_FICHA)[number];
export const ETAPAS_DOF = ['lancamentos', 'texto', 'concluir'] as const;
export type EtapaDof = (typeof ETAPAS_DOF)[number];
export const ETAPAS_DTC = ['dados', 'periodos', 'cargos', 'documentacao', 'revisar'] as const;
export type EtapaDtc = (typeof ETAPAS_DTC)[number];

/** Filtros opcionais de Documentos emitidos (§2); os por nome, CPF ou matrícula ficam só na memória (§4). */
export type FiltrosEmitidos = {
  escopo?: 'proprio' | 'todos';
  grupo?: Grupo;
  tipo?: 'DOF' | TipoDtc;
  situacao?: 'emitido' | 'cancelado';
  numero?: string;
  de?: string;
  ate?: string;
};
/** Filtros opcionais da Auditoria (§2): `documento` é UUID ou número de documento. */
export type FiltrosAuditoria = { de?: string; ate?: string; acao?: string; documento?: string };

export type Rota =
  | { tela: 'inicio' }
  | { tela: 'servidores' }
  | { tela: 'servidor'; pessoaId: string; vinculo?: string; aba?: AbaFicha }
  | { tela: 'lista'; grupo: Grupo; aba: AbaDocumentos; tipo?: TipoDtc }
  | { tela: 'nova'; grupo: 'DOF'; vinculo?: string; copia?: string }
  | { tela: 'nova'; grupo: 'DTC'; vinculo?: string; tipo?: TipoDtc }
  | { tela: 'documento'; grupo: 'DOF'; id: string; etapa?: EtapaDof }
  | { tela: 'documento'; grupo: 'DTC'; id: string; etapa?: EtapaDtc }
  | { tela: 'revisao'; grupo: Grupo; id: string }
  | { tela: 'lote'; grupo: Grupo }
  | { tela: 'emitidos'; filtros: FiltrosEmitidos }
  | { tela: 'importar' }
  | { tela: 'importacoes' }
  | { tela: 'atualizacao' }
  | { tela: 'usuarios' }
  | { tela: 'auditoria'; filtros: FiltrosAuditoria };
export type Tela = Rota['tela'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_PARAMETRO = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
/** Número de documento: "N° nP/aaaa" (P2) ou o formato antigo "DOF/aaaa/n". Sempre com barra: um CPF nunca passa. */
const NUMERO = /^(?:(?:N° ?)?\d{1,6}[A-Z]{0,3}\/\d{4}|(?:DOF|DTC-[A-Z]{3,13})\/\d{4}\/\d{1,6})$/;
/** Ação da auditoria: código em minúsculas, com ou sem sublinhado, como gravado (`login`, `devolucao_dtc_consultada`). */
const ACAO = /^[a-z]+(?:_[a-z]+)*$/;

const de = <T extends string>(valores: readonly T[], valor: string | null | undefined): T | undefined =>
  valor !== null && valor !== undefined && (valores as readonly string[]).includes(valor) ? (valor as T) : undefined;
const uuid = (valor: string | null) => (valor !== null && UUID_PARAMETRO.test(valor) ? valor.toLowerCase() : undefined);
const data = (valor: string | null) => (valor !== null && DATA.test(valor) ? valor : undefined);
const tipoDtc = (valor: string | null) => de(tipoDtcSchema.options, valor);
/** Monta o objeto só com os campos presentes, para a ida e volta comparar sem `undefined`. */
function definidos<T extends Record<string, unknown>>(objeto: T): T {
  return Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== undefined)) as T;
}

/** Aliases das abas da DOF (§3): os endereços antigos continuam funcionando. */
const ALIASES_DOF: Record<string, AbaDocumentos> = {
  rascunhos: 'rascunhos',
  'dofs-conferidas': 'conferidas',
  conferidos: 'conferidas',
  encaminhados: 'encaminhadas',
  'todos-os-encaminhados': 'encaminhadas',
  'todos-encaminhados': 'encaminhadas',
  'encaminhados-a-mim': 'encaminhadas',
  retornos: 'devolvidas',
  'retornos-para-ajustes': 'devolvidas',
};
const ALIASES_DTC: Record<string, TipoDtc> = {
  dtc_ipam: 'DTC_IPAM',
  dtc_comissionado: 'DTC_COMISSIONADO',
  dtc_inss: 'DTC_INSS',
};
const ALIASES_ADMINISTRACAO: Record<string, Rota> = {
  usuarios: { tela: 'usuarios' },
  auditoria: { tela: 'auditoria', filtros: {} },
  importacao: { tela: 'importar' },
  sincronizacao: { tela: 'atualizacao' },
};

/** Documento, revisão, fila, criação ou aba, nesta ordem (§2). */
function rotaDoGrupo(grupo: Grupo, partes: string[], parametros: URLSearchParams): Rota {
  const alvo = partes[1];
  if (alvo && UUID.test(alvo)) {
    if (partes[2] === 'revisao') return { tela: 'revisao', grupo, id: alvo };
    if (grupo === 'DOF')
      return definidos({ tela: 'documento', grupo, id: alvo, etapa: de(ETAPAS_DOF, parametros.get('etapa')) });
    return definidos({ tela: 'documento', grupo, id: alvo, etapa: de(ETAPAS_DTC, parametros.get('etapa')) });
  }
  if (alvo === 'lote') return { tela: 'lote', grupo };
  if (alvo === 'nova') {
    const vinculo = uuid(parametros.get('vinculo'));
    return grupo === 'DOF'
      ? definidos({ tela: 'nova', grupo, vinculo, copia: uuid(parametros.get('copia')) })
      : definidos({ tela: 'nova', grupo, vinculo, tipo: tipoDtc(parametros.get('tipo')) });
  }
  const aba = abaDocumentosSchema.safeParse(alvo ?? 'rascunhos');
  return definidos({
    tela: 'lista',
    grupo,
    aba: aba.success ? aba.data : 'rascunhos',
    tipo: grupo === 'DTC' ? tipoDtc(parametros.get('tipo')) : undefined,
  });
}

/** Lê o hash (ou o caminho antigo, `#/rascunhos`) e devolve a rota; desconhecida → Início. */
export function lerRota(hash: string): Rota {
  const [caminho = '', consulta = ''] = hash.replace(/^#?\/?/, '').split('?');
  const partes = caminho.toLowerCase().split('/').filter(Boolean);
  const parametros = new URLSearchParams(consulta);
  const base = partes[0];
  if (!base || base === 'inicio' || base === 'busca') return { tela: 'inicio' };
  if (ALIASES_DOF[base]) return { tela: 'lista', grupo: 'DOF', aba: ALIASES_DOF[base] };
  if (ALIASES_DTC[base]) return { tela: 'lista', grupo: 'DTC', aba: 'rascunhos', tipo: ALIASES_DTC[base] };
  if (base === 'dofs') return rotaDoGrupo('DOF', partes, parametros);
  if (base === 'dtcs') return rotaDoGrupo('DTC', partes, parametros);
  if (base === 'servidores' && partes.length === 1) return { tela: 'servidores' };
  if (base === 'servidor' && partes[1] && UUID.test(partes[1])) {
    return definidos({
      tela: 'servidor',
      pessoaId: partes[1],
      vinculo: uuid(parametros.get('vinculo')),
      aba: de(ABAS_FICHA, parametros.get('aba')),
    });
  }
  if (base === 'emitidos' || base === 'historico') {
    const tipo = parametros.get('tipo');
    return {
      tela: 'emitidos',
      filtros: definidos<FiltrosEmitidos>({
        escopo: de(['proprio', 'todos'], parametros.get('escopo')),
        grupo: de(['DOF', 'DTC'], parametros.get('grupo')),
        tipo: tipo === 'DOF' ? 'DOF' : tipoDtc(tipo),
        situacao: de(['emitido', 'cancelado'], parametros.get('situacao')),
        numero: NUMERO.test(parametros.get('numero') ?? '') ? (parametros.get('numero') ?? undefined) : undefined,
        de: data(parametros.get('de')),
        ate: data(parametros.get('ate')),
      }),
    };
  }
  if (base === 'dados' && partes.length === 2) {
    if (partes[1] === 'importar') return { tela: 'importar' };
    if (partes[1] === 'importacoes') return { tela: 'importacoes' };
    if (partes[1] === 'atualizacao') return { tela: 'atualizacao' };
  }
  if (base === 'admin' && partes.length === 2) {
    if (partes[1] === 'usuarios') return { tela: 'usuarios' };
    if (partes[1] === 'auditoria') {
      const documento = parametros.get('documento') ?? '';
      return {
        tela: 'auditoria',
        filtros: definidos<FiltrosAuditoria>({
          de: data(parametros.get('de')),
          ate: data(parametros.get('ate')),
          acao: ACAO.test(parametros.get('acao') ?? '') ? (parametros.get('acao') ?? undefined) : undefined,
          documento: UUID_PARAMETRO.test(documento)
            ? documento.toLowerCase()
            : NUMERO.test(documento)
              ? documento
              : undefined,
        }),
      };
    }
  }
  // Alias antigo da Administração: a seção desconhecida continua levando a Usuários, como antes.
  if (base === 'administracao') return ALIASES_ADMINISTRACAO[partes[1] ?? ''] ?? { tela: 'usuarios' };
  return { tela: 'inicio' };
}

/** Parâmetros em ordem fixa, só os presentes (o hash é canônico). */
function comParametros(caminho: string, pares: Array<[string, string | undefined]>): string {
  const parametros = new URLSearchParams();
  for (const [nome, valor] of pares) if (valor !== undefined) parametros.set(nome, valor);
  const texto = parametros.toString();
  return `#/${caminho}${texto ? `?${texto}` : ''}`;
}

/** Escreve a rota na forma canônica do contrato (§2). */
export function hashRota(rota: Rota): string {
  const prefixo = (grupo: Grupo) => (grupo === 'DOF' ? 'dofs' : 'dtcs');
  switch (rota.tela) {
    case 'inicio':
      return '#/inicio';
    case 'servidores':
      return '#/servidores';
    case 'servidor':
      return comParametros(`servidor/${rota.pessoaId}`, [
        ['vinculo', rota.vinculo],
        ['aba', rota.aba],
      ]);
    case 'lista':
      return comParametros(`${prefixo(rota.grupo)}/${rota.aba}`, [
        ['tipo', rota.grupo === 'DTC' ? rota.tipo : undefined],
      ]);
    case 'nova':
      return rota.grupo === 'DOF'
        ? comParametros('dofs/nova', [
            ['vinculo', rota.vinculo],
            ['copia', rota.copia],
          ])
        : comParametros('dtcs/nova', [
            ['vinculo', rota.vinculo],
            ['tipo', rota.tipo],
          ]);
    case 'documento':
      return comParametros(`${prefixo(rota.grupo)}/${rota.id}`, [['etapa', rota.etapa]]);
    case 'revisao':
      return `#/${prefixo(rota.grupo)}/${rota.id}/revisao`;
    case 'lote':
      return `#/${prefixo(rota.grupo)}/lote`;
    case 'emitidos': {
      const f = rota.filtros;
      return comParametros('emitidos', [
        ['escopo', f.escopo],
        ['grupo', f.grupo],
        ['tipo', f.tipo],
        ['situacao', f.situacao],
        ['numero', f.numero],
        ['de', f.de],
        ['ate', f.ate],
      ]);
    }
    case 'importar':
      return '#/dados/importar';
    case 'importacoes':
      return '#/dados/importacoes';
    case 'atualizacao':
      return '#/dados/atualizacao';
    case 'usuarios':
      return '#/admin/usuarios';
    case 'auditoria': {
      const f = rota.filtros;
      return comParametros('admin/auditoria', [
        ['de', f.de],
        ['ate', f.ate],
        ['acao', f.acao],
        ['documento', f.documento],
      ]);
    }
  }
}

/** Nome de cada aba das listas de documentos (título e trilha). */
export const NOMES_ABAS: Record<AbaDocumentos, string> = {
  rascunhos: 'Rascunhos',
  encaminhadas: 'Encaminhadas',
  devolvidas: 'Devolvidas',
  conferidas: 'Conferidas',
};
/** Título da aba do navegador, "{tela} · SisDoc", sem dado pessoal (§1). */
export function tituloRota(rota: Rota): string {
  const nome = (() => {
    switch (rota.tela) {
      case 'inicio':
        return 'Início';
      case 'servidores':
        return 'Resultados da busca';
      case 'servidor':
        return 'Ficha do servidor';
      case 'lista':
        return `${rota.grupo === 'DOF' ? 'DOFs' : 'DTCs'} · ${NOMES_ABAS[rota.aba]}`;
      case 'nova':
        return `Nova ${rota.grupo}`;
      case 'documento':
        return `${rota.grupo} em rascunho`;
      case 'revisao':
        return `Revisão de ${rota.grupo}`;
      case 'lote':
        return 'Emissão em fila';
      case 'emitidos':
        return 'Documentos emitidos';
      case 'importar':
        return 'Importar planilhas';
      case 'importacoes':
        return 'Importações realizadas';
      case 'atualizacao':
        return 'Atualização automática';
      case 'usuarios':
        return 'Usuários';
      case 'auditoria':
        return 'Auditoria';
    }
  })();
  return `${nome} · SisDoc`;
}
export const tituloSisdoc = (tela: string) => `${tela} · SisDoc`;

/** Ação da matriz que cada rota restrita exige (FR-035); as demais rotas são de todos os perfis. */
const ACAO_DA_ROTA: Partial<Record<Tela, Acao>> = {
  importar: 'administrar_importacao',
  importacoes: 'administrar_importacao',
  atualizacao: 'administrar_sincronizacao',
  usuarios: 'gerenciar_usuarios',
  auditoria: 'consultar_auditoria',
  lote: 'emitir',
};
/**
 * A rota pode ser aberta pelo perfil. A nova DTC exige criar rascunho; a nova DOF fica aberta a todos porque o
 * cálculo sem gravação continua disponível ao admin (só leitura), como antes da fatia 6; gravar segue a matriz.
 */
export function podeAbrirRota(papel: Papel, rota: Rota): boolean {
  if (rota.tela === 'nova' && rota.grupo === 'DTC') return perfilPermiteAcao(papel, 'criar_rascunho');
  const acao = ACAO_DA_ROTA[rota.tela];
  return !acao || perfilPermiteAcao(papel, acao);
}

/** Áreas do administrador, cada uma com as seções e a ação da matriz que cada seção exige (FR-003, FR-035). */
export const SECOES_DADOS = [
  ['importar', 'Importar planilhas', 'administrar_importacao'],
  ['atualizacao', 'Atualização automática', 'administrar_sincronizacao'],
] as const satisfies ReadonlyArray<readonly [Tela, string, Acao]>;
export const SECOES_ADMINISTRACAO = [
  ['usuarios', 'Usuários', 'gerenciar_usuarios'],
  ['auditoria', 'Auditoria', 'consultar_auditoria'],
] as const satisfies ReadonlyArray<readonly [Tela, string, Acao]>;
export const telaDeDados = (tela: Tela) => tela === 'importar' || tela === 'importacoes' || tela === 'atualizacao';
export const telaDeAdministracao = (tela: Tela) => tela === 'usuarios' || tela === 'auditoria';
/** Seções de uma área que a matriz autoriza ao perfil; vazio esconde a área do menu. */
export function secoesPermitidas<T extends readonly (readonly [Tela, string, Acao])[]>(
  secoes: T,
  papel: Papel,
): T[number][] {
  return secoes.filter(([, , acao]) => perfilPermiteAcao(papel, acao));
}
/** Rota de uma seção sem parâmetros. */
export function rotaDaSecao(tela: 'importar' | 'atualizacao' | 'usuarios' | 'auditoria'): Rota {
  return tela === 'auditoria' ? { tela, filtros: {} } : { tela };
}
