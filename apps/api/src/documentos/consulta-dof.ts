import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import {
  blocoRascunhoDofSchema,
  numeroProcessoSchema,
  rascunhoDofSchema,
  resultadoCalculoDofSchema,
  solicitarCalculoDofSchema,
  type BlocoRascunhoDof,
  type DadosFontePreviaDof,
  type RascunhoDof,
} from '@sisdoc/contratos';
import { timingSafeEqual } from 'node:crypto';
import { type PoolClient } from 'pg';
import { ProtetorDados } from '../seguranca/protecao-dados';
import {
  confirmacaoInicioProtegidaSchema,
  type LinhaEncaminhamento,
  type LinhaRascunho,
  type RevisoesFonte,
} from './contexto-dof';
import {
  encaminhamentoApresentado,
  inicioAjustadoConfirmado,
  montarFonteDof,
  validarConfirmacaoInicio,
  validarIdentidadeRascunhoDof,
  validarRegraEPeriodoRascunhoDof,
} from './coerencia-rascunho-dof';
import { lerCpfDof, lerNomeMaeDof } from './identidade-fonte-dof';
import {
  sqlLinhaDof,
  SQL_ACESSO_TERCEIROS_DOF,
  SQL_EDICAO_COMPARTILHADA_DOF,
  SQL_FONTE_DOF,
  type LinhaFonteDof,
} from './sql-consulta-dof';

/** Consultas e validação da revisão/fonte DOF com o cliente e os locks da operação chamadora. */
export class ConsultasDof {
  /** Compartilha protetor e máscaras; todos os métodos recebem o cliente da transação chamadora. */
  constructor(
    private readonly protetor: ProtetorDados,
    private readonly mascarasProcesso: string[],
  ) {}

  /** Decifra JSON com contexto de tabela, UUID e campo; corrupção ou JSON inválido não viram valores vazios. */
  ler(tabela: string, id: string, campo: string, valor: Buffer): unknown {
    return JSON.parse(
      this.protetor
        .decifrar(valor, {
          schema: 'documentos',
          tabela,
          registroId: id,
          campo,
        })
        .toString('utf8'),
    );
  }

  /** Vincula prova HMAC à revisão do documento, da pessoa e do vínculo selecionado. */
  private assinarFonte(linha: LinhaRascunho, revisoes: RevisoesFonte): Buffer {
    return this.protetor.assinarRevisaoFonteDof({
      documentoId: linha.id,
      documentoRevisao: linha.revisao,
      pessoaId: linha.pessoa_id,
      pessoaRevisao: revisoes.pessoa_revisao,
      vinculoId: linha.vinculo_id,
      vinculoRevisao: revisoes.vinculo_revisao,
    });
  }

  /** Consulta revisões com o cliente da transação existente; ausência de pessoa/vínculo é inconsistência. */
  async consultarRevisoesFonte(cliente: PoolClient, linha: LinhaRascunho): Promise<RevisoesFonte> {
    const consulta = await cliente.query<RevisoesFonte>(
      `
      SELECT p.revisao_fonte::text AS pessoa_revisao, v.revisao_fonte::text AS vinculo_revisao
      FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id
      WHERE p.id = $1 AND v.id = $2
    `,
      [linha.pessoa_id, linha.vinculo_id],
    );
    if (!consulta.rows[0]) throw new Error('Pessoa ou vínculo da verificação deixou de existir.');
    return consulta.rows[0];
  }

  /** Compara a prova da prévia em tempo constante após conferir o comprimento. */
  fonteCorresponde(linha: LinhaRascunho, revisoes: RevisoesFonte, prova: string): boolean {
    const recebida = Buffer.from(prova, 'hex');
    const esperada = this.assinarFonte(linha, revisoes);
    return recebida.length === esperada.length && timingSafeEqual(recebida, esperada);
  }

  /** Lê blocos ordenados e exige texto cifrado e ordem consecutiva antes de apresentar. */
  private async blocos(cliente: PoolClient, documentoId: string): Promise<BlocoRascunhoDof[]> {
    const consulta = await cliente.query<{
      id: string;
      codigo: string;
      ordem: number;
      ativo: boolean;
      texto_final_cifrado: Buffer | null;
    }>(
      `
      SELECT b.id, t.codigo, b.ordem, b.ativo, b.texto_final_cifrado
      FROM documentos.documento_bloco b
      JOIN documentos.bloco_versao v ON v.id = b.bloco_versao_id
      JOIN documentos.bloco_texto t ON t.id = v.bloco_id
      WHERE b.documento_id = $1 ORDER BY b.ordem
    `,
      [documentoId],
    );
    return consulta.rows.map((linha, indice) => {
      if (linha.ordem !== indice + 1 || !linha.texto_final_cifrado) {
        throw new Error('Conteúdo ou ordem dos blocos do rascunho é inconsistente.');
      }
      return blocoRascunhoDofSchema.parse({
        id: linha.id,
        codigo: linha.codigo,
        ativo: linha.ativo,
        texto: this.ler('documento_bloco', linha.id, 'texto_final_cifrado', linha.texto_final_cifrado),
      });
    });
  }

  /** Lê encaminhamento ativo e indica se o destinatário continua coordenador ativo. */
  async encaminhamento(cliente: PoolClient, documentoId: string): Promise<LinhaEncaminhamento | undefined> {
    const consulta = await cliente.query<LinhaEncaminhamento>(
      `
      SELECT e.id, e.destinatario_id, u.nome AS destinatario_nome,
        (u.ativo AND u.papel = 'coordenador') AS destinatario_disponivel, e.encaminhado_em
      FROM documentos.encaminhamento_dof e
      JOIN seguranca.usuario u ON u.id = e.destinatario_id
      WHERE e.documento_id = $1 AND e.recolhido_em IS NULL
    `,
      [documentoId],
    );
    return consulta.rows[0];
  }

  /** Valida identidade, regra, período e confirmação de início antes de montar a revisão salva. */
  async apresentar(cliente: PoolClient, linha: LinhaRascunho): Promise<RascunhoDof> {
    if (!linha.resultado_calculo_cifrado) throw new Error('Rascunho sem resultado de cálculo protegido.');
    const entrada = solicitarCalculoDofSchema.parse(
      this.ler('documento', linha.id, 'entrada_cifrada', linha.entrada_cifrada),
    );
    validarIdentidadeRascunhoDof(linha, entrada);
    const resultado = resultadoCalculoDofSchema.parse(
      this.ler('documento', linha.id, 'resultado_calculo_cifrado', linha.resultado_calculo_cifrado),
    );
    validarRegraEPeriodoRascunhoDof(linha, entrada, resultado);
    const confirmacaoInicio = linha.confirmacao_inicio_cifrada
      ? confirmacaoInicioProtegidaSchema.parse(
          this.ler('documento', linha.id, 'confirmacao_inicio_cifrada', linha.confirmacao_inicio_cifrada),
        )
      : null;
    validarConfirmacaoInicio(linha, confirmacaoInicio);
    const encaminhamento = await this.encaminhamento(cliente, linha.id);
    return rascunhoDofSchema.parse({
      id: linha.id,
      pessoaId: linha.pessoa_id,
      vinculoId: linha.vinculo_id,
      nome: linha.nome,
      matricula: linha.matricula,
      admissao: linha.admissao,
      revisao: linha.revisao,
      criadoEm: linha.criado_em.toISOString(),
      atualizadoEm: linha.atualizado_em.toISOString(),
      status: 'rascunho',
      entrada,
      resultado,
      inicioAjustadoConfirmado: inicioAjustadoConfirmado(linha, entrada, resultado, confirmacaoInicio),
      blocos: await this.blocos(cliente, linha.id),
      processo: linha.processo_cifrado
        ? numeroProcessoSchema.parse(this.ler('documento', linha.id, 'processo_cifrado', linha.processo_cifrado))
        : null,
      mascarasProcesso: this.mascarasProcesso,
      encaminhamento: encaminhamentoApresentado(encaminhamento),
    });
  }

  /**
   * Consulta DOF acessível e revalida acesso de terceiros depois do lock para impedir uso de encaminhamento recolhido.
   * Leitura e alteração são separadas (fatia 2, R1): com `bloquear: 'alteracao'` o admin não tem acesso de
   * terceiros, nem pela edição compartilhada; com `permitirConferidoPeloAutor`, o coordenador ativo alcança a
   * DOF conferida pelo próprio autor e sem encaminhamento aberto (R14), para ler e emitir.
   */
  async linha(
    cliente: PoolClient,
    id: string,
    autorId: string,
    bloquear?: 'leitura' | 'alteracao',
    permitirEncaminhado = false,
    estado: 'rascunho' | 'conferido' = 'rascunho',
    permitirEdicaoCompartilhada = false,
    permitirConferidoPeloAutor = false,
  ): Promise<LinhaRascunho | undefined> {
    if ((permitirEncaminhado || permitirEdicaoCompartilhada || permitirConferidoPeloAutor) && !bloquear) {
      throw new Error('Acesso compartilhado requer bloqueio do documento.');
    }
    const leituraAdmin = bloquear !== 'alteracao';
    const consulta = await cliente.query<LinhaRascunho>(sqlLinhaDof(bloquear), [
      id,
      autorId,
      REGRAS_PLANILHA.codigo,
      REGRAS_PLANILHA.versao,
      JSON.stringify(REGRAS_PLANILHA),
      permitirEncaminhado || permitirConferidoPeloAutor,
      estado,
      permitirEdicaoCompartilhada,
      leituraAdmin,
    ]);
    const linha = consulta.rows[0];
    if (linha) this.aplicarAjustesCadastroNaLinha(linha);
    if (!linha || linha.criado_por === autorId) return linha;
    const permitido = await this.acessoDeTerceiros(cliente, id, autorId, {
      leituraAdmin,
      estado,
      permitirEdicaoCompartilhada,
      permitirEncaminhado,
      permitirConferidoPeloAutor,
    });
    return permitido ? linha : undefined;
  }

  /** Nome, matrícula e admissão ajustados no cadastro do documento prevalecem sobre os da fonte. */
  private aplicarAjustesCadastroNaLinha(linha: LinhaRascunho): void {
    const entrada = solicitarCalculoDofSchema.parse(
      this.ler('documento', linha.id, 'entrada_cifrada', linha.entrada_cifrada),
    );
    linha.nome = entrada.ajustesCadastro?.nome ?? linha.nome;
    linha.matricula = entrada.ajustesCadastro?.matricula ?? linha.matricula;
    linha.admissao = entrada.ajustesCadastro?.admissao ?? linha.admissao;
  }

  /** Quem não é o autor: edição compartilhada do rascunho e, depois, a revalidação de acesso de terceiros. */
  private async acessoDeTerceiros(
    cliente: PoolClient,
    id: string,
    autorId: string,
    acesso: {
      leituraAdmin: boolean;
      estado: 'rascunho' | 'conferido';
      permitirEdicaoCompartilhada: boolean;
      permitirEncaminhado: boolean;
      permitirConferidoPeloAutor: boolean;
    },
  ): Promise<boolean> {
    if (acesso.estado === 'rascunho' && acesso.permitirEdicaoCompartilhada) {
      const elegivel = await cliente.query(SQL_EDICAO_COMPARTILHADA_DOF, [autorId, acesso.leituraAdmin]);
      if ((elegivel.rowCount ?? 0) > 0) return true;
    }
    // Revalida após bloquear o documento, para não aceitar um encaminhamento recolhido durante a espera.
    const terceiros = await cliente.query(SQL_ACESSO_TERCEIROS_DOF, [
      id,
      autorId,
      acesso.leituraAdmin,
      acesso.permitirEncaminhado,
      acesso.permitirConferidoPeloAutor,
    ]);
    return (terceiros.rowCount ?? 0) > 0;
  }

  /** Lê fonte autenticada e assinada, recusando identidade inválida e conferência sem registro correspondente. */
  async lerFonte(
    cliente: PoolClient,
    atual: LinhaRascunho,
    estado: 'rascunho' | 'conferido',
  ): Promise<
    { fonte: DadosFontePreviaDof; fonteSelecionadaAlterada: boolean | null } | { erro: 'identidade' | 'fonte' }
  > {
    const consulta = await cliente.query<LinhaFonteDof>(SQL_FONTE_DOF, [
      atual.pessoa_id,
      atual.vinculo_id,
      atual.id,
      atual.revisao,
    ]);
    const origem = consulta.rows[0];
    if (!origem) throw new Error('Pessoa ou vínculo da prévia deixou de existir.');
    if (estado === 'conferido' && origem.fonte_selecionada_alterada === null) {
      throw new Error('DOF conferida sem registro correspondente.');
    }
    const cpf = lerCpfDof(this.protetor, atual.pessoa_id, origem.cpf_cifrado, origem.cpf_hash);
    const nomeMae = lerNomeMaeDof(this.protetor, atual.pessoa_id, origem.nome_mae_cifrado);
    if ('erro' in cpf || 'erro' in nomeMae) return { erro: 'identidade' };
    const entrada = solicitarCalculoDofSchema.parse(
      this.ler('documento', atual.id, 'entrada_cifrada', atual.entrada_cifrada),
    );
    const fonte = montarFonteDof(atual, origem, { cpf: cpf.valor, nomeMae: nomeMae.valor }, entrada, () =>
      this.assinarFonte(atual, origem).toString('hex'),
    );
    if (!fonte.success) return { erro: 'fonte' };
    return { fonte: fonte.data, fonteSelecionadaAlterada: origem.fonte_selecionada_alterada };
  }
}
