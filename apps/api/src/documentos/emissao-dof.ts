import type { EmitirDof, ResultadoCopiaEmitido, SituacaoEmissao } from '@sisdoc/contratos';
import { DatabaseError, type Pool, type PoolClient } from 'pg';
import { transacao } from '../banco';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos } from '../seguranca/permissoes';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { ConsultasDof } from './consulta-dof';
import { copiarDofEmitida } from './copia-dof';
import type { ContextoEmissaoDof, DependenciasEmissaoDof } from './dependencias-emissao-dof';
import { emitirDofConferida } from './emissao-dof-conferida';
import {
  conferirNaEmissaoDireta,
  emissaoDofPorChave,
  localizarDofParaEmissao,
  validarFonteDaPrevia,
  validarPedidoEmissaoDof,
} from './emissao-dof-direta';
import { EscritaDof } from './escrita-dof';
import { concluir, FalhaComDesfazimento, type Tentativa } from './resultado-transacao';

/** Duas emissões concorrentes com a mesma chave: a perdedora relê a emissão já gravada. */
function chaveDeEmissaoRepetida(erro: unknown): boolean {
  return erro instanceof DatabaseError && erro.code === '23505' && erro.constraint === 'emissao_chave_idempotencia_key';
}

/** Emissão oficial e cópia DOF com conferência, aprovação e snapshot transacionais. */
export class EmissaoDofService {
  private readonly dependencias: DependenciasEmissaoDof;

  /** Reutiliza pool, protetor, consultas e escrita do domínio; cada operação mantém sua transação única. */
  constructor(
    private readonly banco: Pool,
    protetor: ProtetorDados,
    consulta: ConsultasDof,
    escrita: EscritaDof,
  ) {
    this.dependencias = { consulta, protetor, escrita };
  }

  /**
   * Valida conferência e aprovação, reservando número, snapshot e job PDF atomicamente e sem duplicar emissão.
   * Em `rascunho` faz a emissão direta ("Emitir agora", R2): confere em nome do emitente e emite na mesma
   * transação; os inserts não informam `conferido_em` nem `emitido_em` (padrões das colunas, regra do "mesmo ato").
   * A repetição é restrita ao conflito da chave idempotente, e uma só.
   */
  async emitir(
    sessao: SessaoAutenticada,
    ip: string,
    id: string,
    chave: string,
    dados: EmitirDof,
  ): Promise<SituacaoEmissao> {
    const executar = (): Promise<Tentativa<SituacaoEmissao>> =>
      transacao<Tentativa<SituacaoEmissao>>(this.banco, (cliente) =>
        this.tentarEmitir({ cliente, sessao, ip }, id, chave, dados),
      );
    try {
      return concluir(await executar());
    } catch (erro) {
      // A transação já foi desfeita; a recusa chega ao operador com a mensagem dela (409), não como erro interno.
      if (erro instanceof FalhaComDesfazimento) return concluir({ falha: erro.falha });
      if (chaveDeEmissaoRepetida(erro)) return concluir(await executar());
      throw erro;
    }
  }

  /** Uma tentativa completa de emissão, dentro da transação aberta por `emitir`. */
  private async tentarEmitir(
    contexto: ContextoEmissaoDof,
    id: string,
    chave: string,
    dados: EmitirDof,
  ): Promise<Tentativa<SituacaoEmissao>> {
    const dependencias = this.dependencias;
    await confirmarSessao(contexto.cliente, contexto.sessao, papeisPermitidos('emitir'));
    const repetida = await emissaoDofPorChave(contexto, id, chave);
    if (repetida) return repetida;
    const localizada = await localizarDofParaEmissao(dependencias, contexto, id, chave);
    if (!('linha' in localizada)) return localizada;
    const { direta } = localizada;
    const recusa = await validarPedidoEmissaoDof(dependencias, contexto, id, dados, localizada);
    if (recusa) return recusa;
    const previa = await validarFonteDaPrevia(dependencias, contexto, id, dados, direta);
    if ('falha' in previa) return previa;
    let atual = previa.atual;
    if (direta) {
      const conferida = await conferirNaEmissaoDireta(dependencias, contexto, id, dados, previa);
      if ('falha' in conferida) return conferida;
      atual = conferida.atual;
    }
    const resultado = await emitirDofConferida(dependencias, contexto, { id, chave, atual, direta });
    // Depois da conferência gravada na emissão direta, uma recusa desfaz a transação inteira.
    if (direta && 'falha' in resultado) throw new FalhaComDesfazimento(resultado.falha);
    return resultado;
  }

  /** Cria pedido autorizado a partir do snapshot oficial, recalculando pela fonte atual e usando novos UUIDs de blocos. */
  async copiar(sessao: SessaoAutenticada, ip: string, documentoId: string): Promise<ResultadoCopiaEmitido> {
    const tentativa = await transacao<Tentativa<ResultadoCopiaEmitido>>(this.banco, async (cliente: PoolClient) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('criar_rascunho'));
      return copiarDofEmitida(this.dependencias, { cliente, sessao, ip }, documentoId);
    });
    return concluir(tentativa);
  }
}
