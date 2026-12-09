import { perfilPermiteAcao, type Acao, type Papel } from '@sisdoc/contratos';

export const nomesPerfis: Readonly<Record<Papel, string>> = Object.freeze({
  analista: 'Analista',
  coordenador: 'Coordenador',
  admin: 'Administrador',
});

type Permite = (papel: Papel, acao: Acao) => boolean;
/** Trecho da descrição: entra quando a matriz dá (ou, com `false`, nega) a ação ao perfil. */
type Trecho = readonly [acao: Acao, permitida: boolean, texto: string];
type Grupo = { prefixo?: string; trechos: readonly Trecho[] };

/**
 * Descrição de cada perfil na tela de usuários (FR-028; data-model.md §3, "Descrição dos perfis"). Cada trecho
 * depende de uma ação da matriz única de @sisdoc/contratos: se a matriz mudar, a frase muda junto.
 */
const DESCRICAO: Readonly<Record<Papel, readonly Grupo[]>> = {
  analista: [
    { trechos: [['consultar_pessoa', true, 'consulta servidores']] },
    { trechos: [['criar_rascunho', true, 'prepara DOF e DTC']] },
    { trechos: [['conferir', true, 'confere os próprios documentos']] },
    { trechos: [['editar_rascunho', true, 'encaminha ao coordenador quando quer revisão']] },
    { trechos: [['emitir', true, 'emite os próprios documentos']] },
  ],
  coordenador: [
    {
      prefixo: 'também',
      trechos: [
        ['receber_encaminhamento', true, 'recebe encaminhamentos'],
        ['conferir', true, 'confere'],
        ['receber_encaminhamento', true, 'devolve com motivo'],
        ['emitir', true, 'emite'],
      ],
    },
    { trechos: [['historico_terceiros', true, 'vê as emissões de todos']] },
  ],
  admin: [
    { trechos: [['consultar_documentos', true, 'consulta documentos']] },
    {
      trechos: [
        ['administrar_importacao', true, 'cuida de dados'],
        ['gerenciar_usuarios', true, 'usuários'],
        ['consultar_auditoria', true, 'auditoria'],
      ],
    },
    {
      trechos: [
        ['cancelar_emitido', true, 'cancela'],
        ['administrar_documentos', true, 'exclui emissões'],
      ],
    },
    {
      trechos: [
        ['criar_rascunho', false, 'não prepara'],
        ['conferir', false, 'não confere'],
        ['emitir', false, 'não emite'],
      ],
    },
  ],
};

function juntar(itens: readonly string[]): string {
  return itens.length <= 1 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

export function descricaoPerfil(papel: Papel, permite: Permite = perfilPermiteAcao): string {
  const grupos = DESCRICAO[papel]
    .map((grupo) => {
      const itens = grupo.trechos
        .filter(([acao, permitida]) => permite(papel, acao) === permitida)
        .map(([, , texto]) => texto);
      return itens.length ? `${grupo.prefixo ? `${grupo.prefixo} ` : ''}${juntar(itens)}` : '';
    })
    .filter(Boolean);
  const frase = grupos.join('; ');
  return frase ? `${frase.charAt(0).toLocaleUpperCase('pt-BR')}${frase.slice(1)}.` : '';
}
