import {
  atualizarUsuarioSchema,
  criarUsuarioSchema,
  type RespostaSessao,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import type { FormEvent } from 'react';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import type { usePaginacaoCursor } from '../../compartilhado/paginacao';
import { api, ErroApi } from '../../infraestrutura/api';
import { nomesPerfis } from '../perfis';

export type DialogoUsuarioAberto =
  | { tipo: 'novo' }
  | { tipo: 'editar'; usuario: UsuarioAdministrativo }
  | { tipo: 'senha'; usuario: UsuarioAdministrativo };

export type EntradaGravacaoUsuario = {
  sessao: RespostaSessao;
  /** Valor do render: um segundo envio durante a gravação não faz nada. */
  ocupado: boolean;
  setOcupado: (ocupado: boolean) => void;
  setErroDialogo: (mensagem: string) => void;
  setAberto: (dialogo: DialogoUsuarioAberto | null) => void;
  onPendente: (valor: boolean) => void;
  onMensagem: (mensagem: string) => void;
  onSessaoEncerrada: (mensagem: string) => void;
  focarTituloAposRecarga: () => void;
  recarregar: () => void;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  falhou: (erro: unknown, padrao: string) => void;
};

export type GravacaoComUsuario = (evento: FormEvent<HTMLFormElement>, usuario: UsuarioAdministrativo) => Promise<void>;

export function texto(formulario: FormData, campo: string): string {
  const valor = formulario.get(campo);
  if (typeof valor !== 'string') throw new ErroApi(400, 'Preencha todos os campos obrigatórios.');
  return valor;
}

/** Texto da linha usado pelo filtro da lista (só os itens da página carregada). */
export function textoDoFiltro(usuario: UsuarioAdministrativo): string {
  return `${usuario.nome} ${usuario.matricula} ${nomesPerfis[usuario.papel]} ${usuario.ativo ? 'Ativo' : 'Inativo'}${usuario.trocaSenhaObrigatoria ? ' Troca de senha pendente' : ''}`;
}

export function criacaoDeUsuario(
  entrada: EntradaGravacaoUsuario,
): (evento: FormEvent<HTMLFormElement>) => Promise<void> {
  return async function criar(evento): Promise<void> {
    evento.preventDefault();
    if (entrada.ocupado) return;
    const valores = new FormData(evento.currentTarget);
    try {
      entrada.setErroDialogo('');
      const resultado = criarUsuarioSchema.safeParse({
        matricula: texto(valores, 'matricula'),
        nome: texto(valores, 'nome'),
        email: texto(valores, 'email') || null,
        papel: texto(valores, 'papel'),
        senha: texto(valores, 'senha'),
      });
      if (!resultado.success)
        throw new ErroApi(400, 'Confira os dados e informe uma senha de pelo menos 10 caracteres.');
      entrada.setOcupado(true);
      await api.criarUsuario(entrada.sessao.csrf, resultado.data);
      entrada.onPendente(false);
      entrada.setAberto(null);
      entrada.focarTituloAposRecarga();
      entrada.paginacao.reiniciar();
      entrada.recarregar();
      entrada.onMensagem('Usuário criado. A troca da senha será exigida no primeiro acesso.');
    } catch (erro) {
      entrada.falhou(erro, 'Não foi possível criar o usuário. Tente novamente.');
    } finally {
      entrada.setOcupado(false);
    }
  };
}

/** Desativar encerra o acesso do usuário: confirmação no diálogo único, com o resumo (FR-031). */
function confirmarDesativacao(confirmar: Confirmar, usuario: UsuarioAdministrativo): Promise<boolean> {
  return confirmar({
    titulo: 'Desativar usuário',
    rotuloAcao: 'Desativar',
    perigo: true,
    descricao:
      'O usuário deixa de entrar no SisDoc e as sessões abertas dele são encerradas. Os registros e a auditoria continuam.',
    resumo: [
      ['Nome', usuario.nome],
      ['Matrícula', <span className="nowrap">{usuario.matricula}</span>],
      ['Perfil', nomesPerfis[usuario.papel]],
    ],
  });
}

export function atualizacaoDeUsuario(entrada: EntradaGravacaoUsuario, confirmar: Confirmar): GravacaoComUsuario {
  const { sessao } = entrada;
  return async function atualizar(evento, usuario): Promise<void> {
    evento.preventDefault();
    if (entrada.ocupado) return;
    const valores = new FormData(evento.currentTarget);
    try {
      entrada.setErroDialogo('');
      const resultado = atualizarUsuarioSchema.safeParse({
        nome: texto(valores, 'nome'),
        email: texto(valores, 'email') || null,
        papel: texto(valores, 'papel'),
        ativo: valores.has('ativo'),
      });
      if (!resultado.success) throw new ErroApi(400, 'Confira os dados do usuário.');
      if (usuario.ativo && !resultado.data.ativo && !(await confirmarDesativacao(confirmar, usuario))) return;
      entrada.setOcupado(true);
      const alterado = await api.atualizarUsuario(sessao.csrf, usuario.id, resultado.data);
      entrada.onPendente(false);
      entrada.setAberto(null);
      if (alterado.id === sessao.usuario.id && (alterado.papel !== sessao.usuario.papel || !alterado.ativo)) {
        entrada.onSessaoEncerrada('Sua sessão foi encerrada após a alteração do seu acesso.');
        return;
      }
      entrada.focarTituloAposRecarga();
      entrada.recarregar();
      entrada.onMensagem('Usuário atualizado.');
    } catch (erro) {
      entrada.falhou(erro, 'Não foi possível atualizar o usuário. Tente novamente.');
    } finally {
      entrada.setOcupado(false);
    }
  };
}

export function redefinicaoDeSenha(entrada: EntradaGravacaoUsuario): GravacaoComUsuario {
  const { sessao } = entrada;
  return async function redefinir(evento, usuario): Promise<void> {
    evento.preventDefault();
    if (entrada.ocupado) return;
    const valores = new FormData(evento.currentTarget);
    try {
      entrada.setErroDialogo('');
      const senha = texto(valores, 'senha');
      if (senha !== texto(valores, 'confirmacao')) throw new ErroApi(400, 'As senhas informadas não coincidem.');
      entrada.setOcupado(true);
      await api.redefinirSenha(sessao.csrf, usuario.id, senha);
      entrada.onPendente(false);
      entrada.setAberto(null);
      if (usuario.id === sessao.usuario.id) {
        entrada.onSessaoEncerrada('Sua sessão foi encerrada após a redefinição da senha.');
        return;
      }
      entrada.focarTituloAposRecarga();
      entrada.recarregar();
      entrada.onMensagem('Senha redefinida; as sessões do usuário foram revogadas.');
    } catch (erro) {
      entrada.falhou(erro, 'Não foi possível redefinir a senha. Tente novamente.');
    } finally {
      entrada.setOcupado(false);
    }
  };
}
