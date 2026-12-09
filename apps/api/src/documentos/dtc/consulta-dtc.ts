import {
  conteudoDtcSchema,
  documentoDtcSchema,
  numeroProcessoSchema,
  processoCorrespondeMascara,
  resultadoCalculoDtcSchema,
  validarConteudoDtc,
  type ConteudoDtc,
  type DocumentoDtc,
  type ResultadoCalculoDtc,
} from '@sisdoc/contratos';
import { type PoolClient } from 'pg';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { ProtetorDados } from '../../seguranca/protecao-dados';
import { lerCpfDof, lerNomeMaeDof } from '../identidade-fonte-dof';
import { MENSAGEM_PROCESSO_FORA_DA_MASCARA } from '../rascunhos/guardas-rascunho';
import { consultarOrigemFonteDtc, lerTextosPessoa, montarFonteDtc } from './fonte-dtc';
import {
  consultarLinhaDtc,
  lerJsonDocumento,
  type LeituraFonte,
  type LinhaDtc,
  type OpcoesLinhaDtc,
  type RevisoesFonte,
} from './linha-dtc';
import { assinarFonteDtc, lerPeriodosFonteDtc, provasDtcIguais } from './revisao-fonte-dtc';

export { TIPOS_DTC, type LeituraFonte, type LinhaDtc, type OpcoesLinhaDtc, type RevisoesFonte } from './linha-dtc';

/** Tipo e regra gravados no cálculo precisam ser os da linha, e cada período informado precisa ter seu cálculo. */
function verificarCoerenciaDoCalculo(linha: LinhaDtc, conteudo: ConteudoDtc, resultado: ResultadoCalculoDtc): void {
  if (
    resultado.tipo !== linha.tipo ||
    resultado.regra.codigo !== linha.regra_codigo ||
    resultado.regra.versao !== linha.regra_versao
  ) {
    throw new Error('Tipo ou versão de regra da DTC é inconsistente.');
  }
  if (resultado.periodos.length !== conteudo.periodos.length)
    throw new Error('Períodos calculados da DTC são inconsistentes.');
}

/** Encaminhamento ativo apresentado à tela, ou null sem encaminhamento. */
function encaminhamentoApresentado(linha: LinhaDtc): DocumentoDtc['encaminhamento'] {
  if (!linha.encaminhamento_id || !linha.destinatario_id || !linha.encaminhado_em) return null;
  return {
    destinatarioId: linha.destinatario_id,
    destinatarioNome: linha.destinatario_nome ?? '',
    destinatarioDisponivel: linha.destinatario_disponivel === true,
    encaminhadoEm: linha.encaminhado_em.toISOString(),
  };
}

/** Consulta e valida fonte DTC; locks e transações pertencem ao serviço chamador. */
export class ConsultasDtc {
  /** Compartilha o protetor e as máscaras configuradas sem criar pool ou sessão próprios. */
  constructor(
    private readonly protetor: ProtetorDados,
    private readonly mascarasProcesso: string[],
  ) {}

  /** Decifra JSON com contexto de tabela, registro e campo, impedindo troca de ciphertext. */
  private ler(tabela: string, id: string, campo: string, valor: Buffer): unknown {
    return lerJsonDocumento(this.protetor, tabela, id, campo, valor);
  }

  /** Aceita processo ausente em rascunho ou uma das máscaras da instalação. */
  processoValido(processo: string | null): boolean {
    return processo === null || this.mascarasProcesso.some((mascara) => processoCorrespondeMascara(processo, mascara));
  }

  /** Vincula prova HMAC à revisão do documento, pessoa, vínculo e períodos IPAM. */
  assinarFonte(linha: LinhaDtc, revisoes: RevisoesFonte): Buffer {
    return assinarFonteDtc(
      this.protetor,
      {
        documentoId: linha.id,
        documentoRevisao: linha.revisao,
        pessoaId: linha.pessoa_id,
        pessoaRevisao: revisoes.pessoa_revisao,
        vinculoId: linha.vinculo_id,
        vinculoRevisao: revisoes.vinculo_revisao,
      },
      revisoes.periodos,
    );
  }

  /** Lê as revisões com o cliente da transação chamadora, sem abrir outra conexão. */
  async consultarRevisoesFonte(cliente: PoolClient, linha: LinhaDtc): Promise<RevisoesFonte> {
    const consulta = await cliente.query<RevisoesFonte>(
      `
      SELECT p.revisao_fonte::text AS pessoa_revisao, v.revisao_fonte::text AS vinculo_revisao
      FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id
      WHERE p.id = $1 AND v.id = $2
    `,
      [linha.pessoa_id, linha.vinculo_id],
    );
    if (!consulta.rows[0]) throw new Error('Pessoa ou vínculo da DTC deixou de existir.');
    return { ...consulta.rows[0], periodos: await lerPeriodosFonteDtc() };
  }

  /** Compara a prova enviada com a fonte atual sem comparação textual vulnerável a timing. */
  fonteCorresponde(linha: LinhaDtc, revisoes: RevisoesFonte, prova: string): boolean {
    return provasDtcIguais(prova, this.assinarFonte(linha, revisoes));
  }

  /** Exige prova cifrada única da revisão conferida e confere todas as revisões da fonte. */
  async fonteConferidaCorresponde(cliente: PoolClient, linha: LinhaDtc, revisoes: RevisoesFonte): Promise<boolean> {
    const campo = `dtc.provaFonte.${linha.revisao}`;
    const consulta = await cliente.query<{ id: string; valor_novo_cifrado: Buffer }>(
      `
      SELECT id, valor_novo_cifrado FROM documentos.ajuste_campo WHERE documento_id = $1 AND campo = $2
    `,
      [linha.id, campo],
    );
    if (consulta.rows.length !== 1) return false;
    const registro = consulta.rows[0];
    const prova = this.ler('ajuste_campo', registro.id, 'valor_novo_cifrado', registro.valor_novo_cifrado);
    return typeof prova === 'string' && this.fonteCorresponde(linha, revisoes, prova);
  }

  /** Consulta documento visível ao perfil e aplica o lock solicitado na transação existente. */
  linha(
    cliente: PoolClient,
    sessao: SessaoAutenticada,
    id: string,
    opcoes: OpcoesLinhaDtc,
  ): Promise<LinhaDtc | undefined> {
    return consultarLinhaDtc(cliente, sessao, id, opcoes);
  }

  /** Pendências na ordem exibida: conteúdo, processo, início ajustado, regra vigente e admissão da fonte. */
  private pendenciasDoDocumento(
    linha: LinhaDtc,
    conteudo: ConteudoDtc,
    resultado: ResultadoCalculoDtc,
    admissao: string | null,
  ): string[] {
    const pendencias = validarConteudoDtc(linha.tipo, conteudo).map((problema) => problema.mensagem);
    if (!conteudo.processo) pendencias.push('Informe o número do processo.');
    else if (!this.processoValido(conteudo.processo)) pendencias.push(MENSAGEM_PROCESSO_FORA_DA_MASCARA);
    if (
      resultado.avisos.some((aviso) => aviso.codigo === 'inicio_ajustado_posse') &&
      !conteudo.confirmarInicioAjustado
    ) {
      pendencias.push('Confirme o ajuste do início do período à data de posse.');
    }
    if (!linha.regra_atual) pendencias.push('A versão de regra deste documento não é a vigente; crie uma cópia.');
    if (admissao !== resultado.admissaoConsiderada) {
      pendencias.push('A admissão mudou na fonte; salve o rascunho novamente para recalcular.');
    }
    return pendencias;
  }

  /** Valida conteúdo e cálculo decifrados e informa pendências sem alterar o documento. */
  apresentar(linha: LinhaDtc): DocumentoDtc {
    if (!linha.resultado_calculo_cifrado) throw new Error('DTC sem resultado de cálculo.');
    const entrada = conteudoDtcSchema.parse(this.ler('documento', linha.id, 'entrada_cifrada', linha.entrada_cifrada));
    const processo = linha.processo_cifrado
      ? numeroProcessoSchema.parse(this.ler('documento', linha.id, 'processo_cifrado', linha.processo_cifrado))
      : null;
    const conteudo: ConteudoDtc = { ...entrada, processo };
    const resultado = resultadoCalculoDtcSchema.parse(
      this.ler('documento', linha.id, 'resultado_calculo_cifrado', linha.resultado_calculo_cifrado),
    );
    verificarCoerenciaDoCalculo(linha, conteudo, resultado);
    const admissao = conteudo.ajustesCadastro?.admissao ?? linha.admissao;
    return documentoDtcSchema.parse({
      id: linha.id,
      tipo: linha.tipo,
      pessoaId: linha.pessoa_id,
      vinculoId: linha.vinculo_id,
      nome: conteudo.ajustesCadastro?.nome ?? linha.nome,
      matricula: conteudo.ajustesCadastro?.matricula ?? linha.matricula,
      numeroVinculo: linha.numero_vinculo,
      admissao,
      status: linha.status,
      revisao: linha.revisao,
      criadoEm: linha.criado_em.toISOString(),
      atualizadoEm: linha.atualizado_em.toISOString(),
      autorNome: linha.autor_nome,
      conferidoPorNome: linha.conferido_por_nome,
      conferidoEm: linha.conferido_em ? linha.conferido_em.toISOString() : null,
      conteudo,
      resultado,
      mascarasProcesso: this.mascarasProcesso,
      pendencias: this.pendenciasDoDocumento(linha, conteudo, resultado, admissao),
      encaminhamento: encaminhamentoApresentado(linha),
    });
  }

  /** Monta fonte completa e assinada; identidade ou campos inválidos impedem prévia e emissão. */
  async lerFonte(cliente: PoolClient, linha: LinhaDtc): Promise<LeituraFonte> {
    const origem = await consultarOrigemFonteDtc(cliente, linha);
    const periodos = await lerPeriodosFonteDtc();
    const revisoes = { ...origem, periodos };
    const cpf = lerCpfDof(this.protetor, linha.pessoa_id, origem.cpf_cifrado, origem.cpf_hash);
    const nomeMae = lerNomeMaeDof(this.protetor, linha.pessoa_id, origem.nome_mae_cifrado);
    if ('erro' in cpf || 'erro' in nomeMae) return { erro: 'identidade' };
    const textos = lerTextosPessoa(this.protetor, linha.pessoa_id, origem);
    if (!textos) return { erro: 'fonte' };
    const entrada = conteudoDtcSchema.parse(this.ler('documento', linha.id, 'entrada_cifrada', linha.entrada_cifrada));
    const fonte = montarFonteDtc({
      linha,
      origem,
      periodos,
      provaFonte: this.assinarFonte(linha, revisoes).toString('hex'),
      cpf: cpf.valor,
      nomeMae: nomeMae.valor,
      textos,
      ajustesCadastro: entrada.ajustesCadastro,
    });
    if (!fonte) return { erro: 'fonte' };
    return {
      fonte,
      fonteSelecionadaAlterada:
        linha.status === 'conferido' ? !(await this.fonteConferidaCorresponde(cliente, linha, revisoes)) : null,
    };
  }
}
