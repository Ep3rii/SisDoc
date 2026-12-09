import { nivelDof } from '@sisdoc/calculo';
import { processoCorrespondeMascara, type PreconferenciaDof, type RascunhoDof } from '@sisdoc/contratos';
import { verificarVariaveisDof } from '@sisdoc/templates';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { lerNomeMaeDof, type lerCpfDof } from './identidade-fonte-dof';

/**
 * Verificações da pré-conferência da DOF. Cada uma acrescenta bloqueios ou avisos ao relatório; a ordem em que são
 * chamadas é a ordem mostrada na tela e assinada na prova do relatório, por isso não pode mudar.
 */
export type LinhaFontePreconferencia = {
  cpf_cifrado: Buffer;
  cpf_hash: Buffer;
  nascimento: string | null;
  nome_mae_cifrado: Buffer | null;
  matricula: string;
  regime_juridico: string | null;
  cargo: string | null;
  referencia: string | null;
  orgao_nome: string | null;
  admissao: string | null;
  sincronizado_em: Date | null;
  desatualizado: boolean | null;
  data_futura: boolean | null;
  verificado_em: Date;
};
export type RelatorioPreconferencia = Pick<PreconferenciaDof, 'bloqueios' | 'avisos'>;
type AjustesCadastro = RascunhoDof['entrada']['ajustesCadastro'];
type LeituraCpf = ReturnType<typeof lerCpfDof>;
type LeituraNomeMae = ReturnType<typeof lerNomeMaeDof>;
type NivelDof = ReturnType<typeof nivelDof>;

export function relatorioInicial(): RelatorioPreconferencia {
  return {
    bloqueios: [],
    avisos: [
      {
        codigo: 'aprovacao_modelo_nao_verificada',
        mensagem: 'O modelo e os campos obrigatórios não foram aprovados. A conferência não autoriza emissão.',
      },
      { codigo: 'regra_provisoria', mensagem: 'A regra de cálculo é provisória e depende de aprovação para emissão.' },
    ],
  };
}

/** Os ajustes de cadastro do documento valem sobre a fonte: a admissão primeiro, depois os demais campos. */
export function aplicarAjustesNaFonte(fonte: LinhaFontePreconferencia, ajustes: AjustesCadastro): void {
  fonte.admissao = ajustes?.admissao ?? fonte.admissao;
  for (const [campo, valor] of Object.entries(ajustes ?? {})) {
    if (campo === 'nascimento') fonte.nascimento = valor;
    if (campo === 'cargo') fonte.cargo = valor;
    if (campo === 'regimeJuridico') fonte.regime_juridico = valor;
    if (campo === 'referencia') fonte.referencia = valor;
    if (campo === 'orgao') fonte.orgao_nome = valor;
  }
}

export function verificarCpf(relatorio: RelatorioPreconferencia, cpf: LeituraCpf): void {
  if (!('erro' in cpf)) return;
  const mensagens = {
    cpf_indisponivel:
      'O CPF protegido não pôde ser lido. Solicite a verificação de integridade e das chaves ao administrador.',
    cpf_invalido: 'O CPF do vínculo é inválido. Solicite a correção na fonte.',
    cpf_hash_inconsistente:
      'O CPF não corresponde ao identificador protegido. Solicite a verificação da fonte e das chaves.',
  } as const;
  relatorio.bloqueios.push({ codigo: cpf.erro, mensagem: mensagens[cpf.erro] });
}

/** O nome da mãe ajustado no documento só substitui o da fonte quando o da fonte pôde ser lido. */
export function lerNomeMaeComAjuste(
  protetor: ProtetorDados,
  pessoaId: string,
  cifrado: Buffer | null,
  ajustes: AjustesCadastro,
): LeituraNomeMae {
  const nomeMaeFonte = lerNomeMaeDof(protetor, pessoaId, cifrado);
  return 'erro' in nomeMaeFonte
    ? nomeMaeFonte
    : { valor: ajustes && 'nomeMae' in ajustes ? (ajustes.nomeMae ?? null) : nomeMaeFonte.valor };
}

export function verificarNomeMae(relatorio: RelatorioPreconferencia, nomeMae: LeituraNomeMae): void {
  if (!('erro' in nomeMae)) return;
  relatorio.bloqueios.push({
    codigo: nomeMae.erro,
    mensagem:
      nomeMae.erro === 'nome_mae_indisponivel'
        ? 'O nome da mãe protegido não pôde ser lido. Solicite a verificação de integridade e das chaves ao administrador.'
        : 'O nome da mãe protegido está vazio ou contém texto inválido. Solicite a correção na fonte.',
  });
}

export function verificarNivel(relatorio: RelatorioPreconferencia, nivel: NivelDof): void {
  if (nivel.avisos.length) {
    relatorio.avisos.push({ codigo: 'nivel_referencia', mensagem: nivel.avisos.join(' ') });
  }
}

/** Matrícula, admissão (ausente ou diferente da usada no cálculo) e nascimento posterior à admissão. */
export function verificarCadastro(
  relatorio: RelatorioPreconferencia,
  rascunho: RascunhoDof,
  fonte: LinhaFontePreconferencia,
  ajustes: AjustesCadastro,
): void {
  const { bloqueios } = relatorio;
  if (!rascunho.matricula.trim() || (!ajustes?.matricula && rascunho.matricula.trim() !== fonte.matricula)) {
    bloqueios.push({
      codigo: 'matricula_inconsistente',
      mensagem: 'A matrícula do rascunho difere da matrícula do vínculo. Solicite a correção na fonte.',
    });
  }
  if (!fonte.admissao) {
    bloqueios.push({ codigo: 'admissao_ausente', mensagem: 'A admissão não está informada na fonte.' });
  } else if (fonte.admissao !== rascunho.resultado.admissaoConsiderada) {
    bloqueios.push({
      codigo: 'admissao_alterada',
      mensagem: 'A admissão atual difere da utilizada no cálculo. Recalcule e confira o rascunho.',
    });
  }
  if (fonte.nascimento && fonte.admissao && fonte.nascimento > fonte.admissao) {
    bloqueios.push({
      codigo: 'nascimento_inconsistente',
      mensagem: 'A data de nascimento é posterior à admissão. Solicite a correção na fonte.',
    });
  }
}

export function verificarCamposReferencia(
  relatorio: RelatorioPreconferencia,
  fonte: LinhaFontePreconferencia,
  nomeMae: LeituraNomeMae,
): void {
  const camposReferencia = [
    [fonte.nascimento, 'data de nascimento'],
    ['erro' in nomeMae || nomeMae.valor !== null, 'nome da mãe'],
    [fonte.regime_juridico?.trim(), 'regime jurídico'],
    [fonte.cargo?.trim(), 'cargo'],
    [fonte.referencia?.trim(), 'referência/padrão'],
    [fonte.orgao_nome?.trim(), 'órgão de origem'],
  ] as const;
  const ausentes = camposReferencia.filter(([valor]) => !valor).map(([, nome]) => nome);
  if (ausentes.length) {
    relatorio.bloqueios.push({
      codigo: 'campos_referencia_ausentes',
      mensagem: `Para a conferência provisória, informe na fonte os campos de referência ausentes: ${ausentes.join(', ')}. A obrigatoriedade institucional depende do modelo aprovado.`,
    });
  }
}

export function verificarIdadeCarga(relatorio: RelatorioPreconferencia, fonte: LinhaFontePreconferencia): void {
  const { avisos } = relatorio;
  if (!fonte.sincronizado_em) {
    avisos.push({
      codigo: 'dados_sem_data',
      mensagem: 'O vínculo não tem carga registrada; não é possível determinar a idade dos dados.',
    });
  } else if (fonte.data_futura) {
    avisos.push({
      codigo: 'data_fonte_futura',
      mensagem: 'A data da última carga do vínculo está no futuro. Verifique os relógios do servidor.',
    });
  } else if (fonte.desatualizado) {
    avisos.push({
      codigo: 'dados_antigos',
      mensagem: 'A última carga do vínculo tem mais de 24 horas. Confira a situação na origem.',
    });
  }
}

/** Início ajustado sem confirmação, processo ausente e processo fora das máscaras atuais, nessa ordem. */
export function verificarInicioEProcesso(relatorio: RelatorioPreconferencia, rascunho: RascunhoDof): void {
  const { bloqueios } = relatorio;
  if (rascunho.entrada.inicio < rascunho.resultado.admissaoConsiderada && !rascunho.inicioAjustadoConfirmado) {
    bloqueios.push({
      codigo: 'inicio_ajustado_sem_confirmacao',
      mensagem: 'O início foi ajustado à admissão; o autor deve confirmar explicitamente o ajuste.',
    });
  }
  if (!rascunho.processo) {
    bloqueios.push({ codigo: 'processo_ausente', mensagem: 'Informe o número do processo antes da conferência.' });
  }
  if (rascunho.mascarasProcesso.length === 0) {
    bloqueios.push({ codigo: 'mascaras_ausentes', mensagem: 'Nenhuma máscara de processo está configurada.' });
  } else if (
    rascunho.processo &&
    !rascunho.mascarasProcesso.some((mascara) => processoCorrespondeMascara(rascunho.processo ?? '', mascara))
  ) {
    bloqueios.push({ codigo: 'processo_invalido', mensagem: 'O processo salvo não corresponde às máscaras atuais.' });
  }
}

/** Variáveis dos blocos ativos; o CPF ajustado no documento prevalece sobre o da fonte. */
export function verificarVariaveis(
  relatorio: RelatorioPreconferencia,
  rascunho: RascunhoDof,
  fonte: LinhaFontePreconferencia,
  identidade: { cpf: LeituraCpf; nomeMae: LeituraNomeMae; nivel: NivelDof; ajustes: AjustesCadastro },
): void {
  const { cpf, nomeMae, nivel, ajustes } = identidade;
  const variaveis = verificarVariaveisDof({
    ...rascunho,
    fonte: {
      nome: rascunho.nome,
      matricula: rascunho.matricula,
      cpf: 'valor' in cpf ? (ajustes?.cpf ?? cpf.valor) : null,
      nascimento: fonte.nascimento,
      nomeMae: 'valor' in nomeMae ? nomeMae.valor : null,
      regimeJuridico: fonte.regime_juridico,
      cargo: fonte.cargo,
      nivel: nivel.nivel || null,
      referencia: fonte.referencia,
      orgao: fonte.orgao_nome,
    },
  });
  if (variaveis.indisponiveis.length) {
    relatorio.bloqueios.push({
      codigo: 'variaveis_ausentes',
      mensagem: `Há variáveis indisponíveis em blocos ativos: ${variaveis.indisponiveis.join(', ')}.`,
    });
  }
  if (variaveis.malformadas) {
    relatorio.bloqueios.push({
      codigo: 'variaveis_malformadas',
      mensagem: 'Há expressões de variáveis malformadas em blocos ativos. Confira as marcações na prévia.',
    });
  }
}

/** Prova HMAC do relatório ligada à sessão, ao documento, à revisão e à prova da fonte; sem prova da fonte, null. */
export function assinarRelatorioDof(
  protetor: ProtetorDados,
  sessao: SessaoAutenticada,
  rascunho: RascunhoDof,
  provaFonte: string | undefined,
  relatorio: RelatorioPreconferencia,
): string | null {
  if (provaFonte === undefined) return null;
  const conteudo = JSON.stringify([
    rascunho.id.toLowerCase(),
    rascunho.revisao,
    provaFonte,
    relatorio.bloqueios.map(({ codigo, mensagem }) => [codigo, mensagem]),
    relatorio.avisos.map(({ codigo, mensagem }) => [codigo, mensagem]),
  ]);
  return protetor.assinarRelatorioDof(sessao.hash, Buffer.from(conteudo, 'utf8')).toString('hex');
}
