import {
  paginaAuditoriaSchema,
  paginaUsuariosSchema,
  usuarioAdministrativoSchema,
  type AtualizarUsuario,
  type CriarUsuario,
  type FiltrosConsultaAuditoria,
  type PaginaAuditoria,
  type PaginaUsuarios,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import { buscarArquivo, confirmar, ErroApi, parametros, requisitar, validar } from './http';

/** Filtros preenchidos, em ordem fixa (fatia 9; contracts/auditoria.md §1). */
function filtrosAuditoria(filtros: FiltrosConsultaAuditoria): URLSearchParams {
  const busca = new URLSearchParams();
  for (const chave of ['de', 'ate', 'usuario', 'acao', 'documento', 'matricula'] as const) {
    const valor = filtros[chave];
    if (valor) busca.set(chave, valor);
  }
  return busca;
}

export const administracaoApi = {
  /** Carrega uma página de usuários no escopo administrativo autorizado. */
  async listarUsuarios(cursor?: string): Promise<PaginaUsuarios> {
    return validar(paginaUsuariosSchema, await requisitar(`admin/usuarios?${parametros(cursor)}`));
  },
  /** Cria uma conta com os dados validados pelo servidor e token CSRF. */
  async criarUsuario(csrf: string, dados: CriarUsuario): Promise<UsuarioAdministrativo> {
    return validar(usuarioAdministrativoSchema, await requisitar('admin/usuarios', 'POST', dados, csrf));
  },
  /** Atualiza identidade, perfil e situação de uma conta autorizada. */
  async atualizarUsuario(csrf: string, id: string, dados: AtualizarUsuario): Promise<UsuarioAdministrativo> {
    return validar(usuarioAdministrativoSchema, await requisitar(`admin/usuarios/${id}`, 'PATCH', dados, csrf));
  },
  /** Redefine a senha e exige confirmação da revogação das sessões. */
  async redefinirSenha(csrf: string, id: string, senha: string): Promise<void> {
    confirmar(await requisitar(`admin/usuarios/${id}/redefinir-senha`, 'POST', { senha }, csrf), 'redefinida');
  },
  /** Eventos da auditoria filtrados no servidor (fatia 9): frase, nome, matrícula e alvo; nunca detalhes nem ip. */
  async auditoria(filtros: FiltrosConsultaAuditoria, cursor?: string): Promise<PaginaAuditoria> {
    const busca = filtrosAuditoria(filtros);
    if (cursor) busca.set('cursor', cursor);
    return validar(paginaAuditoriaSchema, await requisitar(`admin/auditoria?${busca.toString()}`));
  },
  /** Exportação da auditoria em CSV com os mesmos filtros (fatia 9; contracts/auditoria.md §2). */
  async exportarAuditoria(filtros: FiltrosConsultaAuditoria): Promise<{ nome: string; arquivo: Blob }> {
    const resposta = await buscarArquivo(
      `admin/auditoria/exportacao?${filtrosAuditoria(filtros).toString()}`,
      'text/csv',
      'Não foi possível exportar a auditoria. Tente novamente mais tarde.',
    );
    const nome = /filename="(auditoria-\d{8}-\d{6}\.csv)"/.exec(resposta.headers.get('Content-Disposition') ?? '')?.[1];
    if (!nome || !(resposta.headers.get('Content-Type') ?? '').startsWith('text/csv')) {
      throw new ErroApi(0, 'O servidor retornou um arquivo inválido. Contate o administrador.');
    }
    return { nome, arquivo: await resposta.blob() };
  },
};
