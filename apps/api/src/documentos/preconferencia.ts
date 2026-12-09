import { isDeepStrictEqual } from 'node:util';
import { nivelDof } from '@sisdoc/calculo';
import {
  preconferenciaDofSchema,
  processoCorrespondeMascara,
  type PreconferenciaDof,
  type RascunhoDof,
} from '@sisdoc/contratos';
import { verificarVariaveisDof } from '@sisdoc/templates';
import type { PoolClient } from 'pg';
import { calcularDofNaTransacao } from '../calculos/calculos';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { lerCpfDof, lerNomeMaeDof } from './identidade-fonte-dof';

type LinhaFonte = {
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

export async function verificarPreconferenciaDof(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  ip: string,
  rascunho: RascunhoDof,
  regraAtual: boolean,
  protetor: ProtetorDados,
  provaFonte?: string,
): Promise<PreconferenciaDof> {
  const consulta = await cliente.query<LinhaFonte>(
    `
    SELECT p.cpf_cifrado, p.cpf_hash, to_char(p.data_nascimento, 'YYYY-MM-DD') AS nascimento,
      p.nome_mae_cifrado,
      v.matricula, v.regime_juridico, v.cargo_descricao AS cargo, v.referencia, v.orgao AS orgao_nome,
      to_char(v.data_admissao, 'YYYY-MM-DD') AS admissao,
      c.concluida_em AS sincronizado_em, c.concluida_em < now() - interval '24 hours' AS desatualizado,
      c.concluida_em > now() + interval '5 minutes' AS data_futura, now() AS verificado_em
    FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id
    LEFT JOIN importacao.carga c ON c.id = v.carga_id
    WHERE p.id = $1 AND v.id = $2
  `,
    [rascunho.pessoaId, rascunho.vinculoId],
  );
  const fonte = consulta.rows[0];
  if (!fonte) throw new Error('Pessoa ou vínculo do rascunho deixou de existir.');
  const ajustes = rascunho.entrada.ajustesCadastro;
  fonte.admissao = ajustes?.admissao ?? fonte.admissao;
  for (const [campo, valor] of Object.entries(ajustes ?? {})) {
    if (campo === 'nascimento') fonte.nascimento = valor;
    if (campo === 'cargo') fonte.cargo = valor;
    if (campo === 'regimeJuridico') fonte.regime_juridico = valor;
    if (campo === 'referencia') fonte.referencia = valor;
    if (campo === 'orgao') fonte.orgao_nome = valor;
  }
  const bloqueios: PreconferenciaDof['bloqueios'] = [];
  const avisos: PreconferenciaDof['avisos'] = [
    {
      codigo: 'aprovacao_modelo_nao_verificada',
      mensagem: 'O modelo e os campos obrigatórios não foram aprovados. A conferência não autoriza emissão.',
    },
    { codigo: 'regra_provisoria', mensagem: 'A regra de cálculo é provisória e depende de aprovação para emissão.' },
  ];

  const cpf = lerCpfDof(protetor, rascunho.pessoaId, fonte.cpf_cifrado, fonte.cpf_hash);
  if ('erro' in cpf) {
    const mensagens = {
      cpf_indisponivel:
        'O CPF protegido não pôde ser lido. Solicite a verificação de integridade e das chaves ao administrador.',
      cpf_invalido: 'O CPF do vínculo é inválido. Solicite a correção na fonte.',
      cpf_hash_inconsistente:
        'O CPF não corresponde ao identificador protegido. Solicite a verificação da fonte e das chaves.',
    } as const;
    bloqueios.push({ codigo: cpf.erro, mensagem: mensagens[cpf.erro] });
  }
  const nomeMaeFonte = lerNomeMaeDof(protetor, rascunho.pessoaId, fonte.nome_mae_cifrado);
  const nomeMae =
    'erro' in nomeMaeFonte
      ? nomeMaeFonte
      : { valor: ajustes && 'nomeMae' in ajustes ? (ajustes.nomeMae ?? null) : nomeMaeFonte.valor };
  if ('erro' in nomeMae) {
    bloqueios.push({
      codigo: nomeMae.erro,
      mensagem:
        nomeMae.erro === 'nome_mae_indisponivel'
          ? 'O nome da mãe protegido não pôde ser lido. Solicite a verificação de integridade e das chaves ao administrador.'
          : 'O nome da mãe protegido está vazio ou contém texto inválido. Solicite a correção na fonte.',
    });
  }
  const nivel = nivelDof(fonte.referencia ?? '');
  if (nivel.avisos.length) {
    avisos.push({ codigo: 'nivel_referencia', mensagem: nivel.avisos.join(' ') });
  }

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
    bloqueios.push({
      codigo: 'campos_referencia_ausentes',
      mensagem: `Para a conferência provisória, informe na fonte os campos de referência ausentes: ${ausentes.join(', ')}. A obrigatoriedade institucional depende do modelo aprovado.`,
    });
  }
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

  const periodos = await cliente.query<{ ordem: number; inicio: string; fim: string }>(
    `
    SELECT ordem, to_char(inicio, 'YYYY-MM-DD') AS inicio, to_char(fim, 'YYYY-MM-DD') AS fim
    FROM documentos.documento_periodo WHERE documento_id = $1 ORDER BY ordem
  `,
    [rascunho.id],
  );
  if (
    periodos.rows.length !== 1 ||
    periodos.rows[0].ordem !== 1 ||
    periodos.rows[0].inicio !== rascunho.entrada.inicio ||
    periodos.rows[0].fim !== rascunho.entrada.fim
  ) {
    bloqueios.push({
      codigo: 'periodo_inconsistente',
      mensagem: 'O período gravado não corresponde à entrada do cálculo. Reabra e corrija o rascunho.',
    });
  }
  if (!regraAtual) {
    bloqueios.push({
      codigo: 'regra_incompativel',
      mensagem: 'A versão da regra do rascunho não está disponível para validação.',
    });
  } else if (fonte.admissao && fonte.admissao === rascunho.resultado.admissaoConsiderada) {
    const calculo = await calcularDofNaTransacao(cliente, sessao, ip, rascunho.entrada, fonte.admissao);
    if ('erro' in calculo || 'conflito' in calculo) {
      bloqueios.push({
        codigo: 'calculo_invalido',
        mensagem: 'O cálculo não passou na validação atual. Recalcule e confira os lançamentos.',
      });
    } else if (!isDeepStrictEqual(calculo.resultado, rascunho.resultado)) {
      bloqueios.push({
        codigo: 'calculo_divergente',
        mensagem: 'O resultado salvo difere do recálculo. Reabra e confira os lançamentos.',
      });
    }
  }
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
    bloqueios.push({
      codigo: 'variaveis_ausentes',
      mensagem: `Há variáveis indisponíveis em blocos ativos: ${variaveis.indisponiveis.join(', ')}.`,
    });
  }
  if (variaveis.malformadas) {
    bloqueios.push({
      codigo: 'variaveis_malformadas',
      mensagem: 'Há expressões de variáveis malformadas em blocos ativos. Confira as marcações na prévia.',
    });
  }

  const provaRelatorio =
    provaFonte === undefined
      ? null
      : protetor
          .assinarRelatorioDof(
            sessao.hash,
            Buffer.from(
              JSON.stringify([
                rascunho.id.toLowerCase(),
                rascunho.revisao,
                provaFonte,
                bloqueios.map(({ codigo, mensagem }) => [codigo, mensagem]),
                avisos.map(({ codigo, mensagem }) => [codigo, mensagem]),
              ]),
              'utf8',
            ),
          )
          .toString('hex');
  return preconferenciaDofSchema.parse({
    documentoId: rascunho.id,
    revisao: rascunho.revisao,
    verificadoEm: fonte.verificado_em.toISOString(),
    status: 'nao_conferido',
    conferenciaDisponivel: true,
    fontePreviaValidada: provaFonte !== undefined,
    provaRelatorio,
    bloqueios,
    avisos,
  });
}
