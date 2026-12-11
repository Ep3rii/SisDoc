import { dadosFontePreviaDofSchema, preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../../../apps/api/dist/seguranca/senhas.js';
import { cpfSintetico } from '../../dados-sinteticos.js';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { entrarPerfis, requisitarApi } from '../http';

export async function prepararConferenciaDof(ambiente: AmbienteFundacao) {
  const { arquivoConfig } = ambiente;

  const config = await carregarConfiguracao(arquivoConfig);
  const protetor = new ProtetorDados(config.chaves);
  const cliente = await conectarBanco(ambiente, 'migrador');
  const pessoaId = randomUUID();
  const vinculoId = randomUUID();
  const cpf = cpfSintetico(900000004);
  const senha = 'ConferenciaFicticia!12345';
  const senhaHash = await gerarHashSenha(senha);
  const usuarios = [
    { chave: 'autor', papel: 'analista' },
    { chave: 'destinatario', papel: 'coordenador' },
    { chave: 'outro', papel: 'coordenador' },
    { chave: 'administrador', papel: 'admin' },
  ].map((usuario) => ({
    ...usuario,
    id: randomUUID(),
    matricula: `CONFERENCIA-${usuario.chave.toUpperCase()}`,
  }));
  return { ambiente, cliente, cpf, pessoaId, protetor, senha, senhaHash, usuarios, vinculoId };
}

export async function inserirFonteDaConferencia(contexto: SaidaDe<typeof prepararConferenciaDof>) {
  const { cliente, cpf, pessoaId, protetor, senhaHash, usuarios, vinculoId } = contexto;

  await cliente.query(
    `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento, nome_mae_cifrado)
        VALUES ($1, $2, $3, 'Pessoa de conferência fictícia', 'pessoa de conferencia ficticia', '1960-05-04', $4)
      `,
    [
      pessoaId,
      protetor.cifrar(Buffer.from(cpf, 'ascii'), {
        schema: 'nucleo',
        tabela: 'pessoa',
        registroId: pessoaId,
        campo: 'cpf_cifrado',
      }),
      protetor.hashCpf(cpf),
      protetor.cifrar(Buffer.from('Filiação fictícia', 'utf8'), {
        schema: 'nucleo',
        tabela: 'pessoa',
        registroId: pessoaId,
        campo: 'nome_mae_cifrado',
      }),
    ],
  );
  await cliente.query("INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ('CONF-1', $1)", [pessoaId]);
  await cliente.query(
    `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao, referencia, orgao)
        VALUES ('CONF-1', 1, $1, $2, 'ATIVO', 'Regime fictício', '1980-01-01', 'C1', 'Cargo fictício', 'PNS-A', 'Órgão fictício')
      `,
    [vinculoId, pessoaId],
  );
  for (const usuario of usuarios) {
    await cliente.query(
      `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)
        `,
      [usuario.id, usuario.matricula, `Operador sintético ${usuario.chave}`, senhaHash, usuario.papel],
    );
  }
  return contexto;
}

type Sessao = { cookie: string; csrf: string };
type AcoesConferencia = ReturnType<typeof criarAcoesDaConferencia>;

export async function conferirBloqueiosDaConferencia(contexto: SaidaDe<typeof inserirFonteDaConferencia>) {
  const { cliente, pessoaId, protetor, senha, usuarios, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;

  const sessoes = await entrarPerfis(portaHttps, usuarios, senha, 'Cookie sintético de conferência ausente.');
  const sessao = (chave: string) => {
    const resultado = sessoes.get(chave);
    if (!resultado) throw new Error('Sessão sintética de conferência ausente.');
    return resultado;
  };
  const autor = sessao('autor');
  const destinatario = sessao('destinatario');
  const destinatarioId = usuarios.find((usuario) => usuario.chave === 'destinatario')?.id;
  if (!destinatarioId) throw new Error('Destinatário sintético ausente.');
  const rascunho = await criarRascunhoDe45Anos(portaHttps, { pessoaId, vinculoId }, autor);
  const rota = `/api/v1/documentos/${rascunho.id}`;
  const acoes = criarAcoesDaConferencia(portaHttps, rota, autor);
  const { abrir, verificar, pedirConferencia } = acoes;
  await conferirBloqueioSemProcesso(portaHttps, rota, acoes, autor);
  const comProcesso = await salvarProcessoDoRascunho(portaHttps, rota, autor);
  await conferirCamposDaFonteAusentes({ cliente, pessoaId, protetor, vinculoId }, acoes, autor, comProcesso.revisao);
  await conferirConferenciaAntesDoEnvio(acoes, autor, destinatario, comProcesso.revisao);
  return {
    ...contexto,
    abrir,
    autor,
    comProcesso,
    destinatario,
    destinatarioId,
    pedirConferencia,
    rascunho,
    rota,
    sessao,
    verificar,
  };
}

/** O autor cria um rascunho com os 45 anos declarados, sem ocorrências. */
async function criarRascunhoDe45Anos(
  portaHttps: number,
  { pessoaId, vinculoId }: { pessoaId: string; vinculoId: string },
  autor: Sessao,
) {
  const calculo = {
    pessoaId,
    vinculoId,
    inicio: '1980-01-01',
    fim: '2024-12-31',
    confirmacaoDados: true,
    anos: Array.from({ length: 45 }, (_, indice) => ({
      ano: 1980 + indice,
      abrangencia: 'intervalo_declarado',
      faltas: 0,
      ts: 0,
      pf: 0,
      ip: 0,
      outros: 0,
      pb: 0,
      pv: 0,
      licencaPremio: 0,
    })),
  };
  const criado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Cálculo sintético de 45 anos' },
    ...autor,
  });
  expect(criado.status, criado.corpo).toBe(201);
  const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
  expect(rascunho.resultado.periodo.linhas).toHaveLength(45);
  return rascunho;
}

/** Ações sobre o rascunho: abrir os dados da prévia, pedir a pré-conferência e pedir a conferência. */
function criarAcoesDaConferencia(portaHttps: number, rota: string, autor: Sessao) {
  const abrir = async (usuario = autor) => {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `${rota}/dados-previa`,
      cookie: usuario.cookie,
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return dadosFontePreviaDofSchema.parse(JSON.parse(resposta.corpo));
  };
  const verificar = async (prova: string, usuario = autor) => {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `${rota}/preconferencia`,
      cookie: usuario.cookie,
      provaFonte: prova,
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return preconferenciaDofSchema.parse(JSON.parse(resposta.corpo));
  };
  const pedirConferencia = (
    usuario: { cookie: string; csrf: string },
    revisao: number,
    provaFonte: string,
    provaRelatorio: string,
  ) =>
    requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: `${rota}/conferir`,
      corpo: { revisao, provaFonte, provaRelatorio, confirmar: true },
      ...usuario,
    });
  return { abrir, verificar, pedirConferencia };
}

/** Sem processo, a pré-conferência bloqueia e a conferência é recusada; sem provas, o pedido é inválido. */
async function conferirBloqueioSemProcesso(
  portaHttps: number,
  rota: string,
  { abrir, verificar, pedirConferencia }: AcoesConferencia,
  autor: Sessao,
) {
  const previaSemProcesso = await abrir();
  const bloqueada = await verificar(previaSemProcesso.provaFonte);
  expect(bloqueada.bloqueios.map((item) => item.codigo)).toContain('processo_ausente');
  if (!bloqueada.provaRelatorio) throw new Error('Prova sintética do relatório ausente.');
  expect((await pedirConferencia(autor, 1, previaSemProcesso.provaFonte, bloqueada.provaRelatorio)).status).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/conferir`,
        corpo: { revisao: 1, confirmar: true },
        ...autor,
      })
    ).status,
  ).toBe(400);
}

/** O autor informa o processo; devolve o rascunho com a nova revisão. */
async function salvarProcessoDoRascunho(portaHttps: number, rota: string, autor: Sessao) {
  const processo = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `${rota}/processo`,
    corpo: { revisao: 1, processo: '1234/5678', motivo: 'Processo fictício' },
    ...autor,
  });
  expect(processo.status, processo.corpo).toBe(200);
  const comProcesso = rascunhoDofSchema.parse(JSON.parse(processo.corpo));
  return comProcesso;
}

/** Cada campo de referência ausente na fonte bloqueia a conferência, com o nome do campo na mensagem. */
async function conferirCamposDaFonteAusentes(
  {
    cliente,
    pessoaId,
    protetor,
    vinculoId,
  }: Pick<SaidaDe<typeof inserirFonteDaConferencia>, 'cliente' | 'pessoaId' | 'protetor' | 'vinculoId'>,
  { abrir, verificar, pedirConferencia }: AcoesConferencia,
  autor: Sessao,
  revisao: number,
) {
  // Nascimento, regime jurídico e cargo são obrigatórios no modelo novo; não há como faltarem na fonte.
  const camposFonte = [
    {
      nome: 'nome da mãe',
      id: pessoaId,
      sql: 'UPDATE nucleo.pessoa SET nome_mae_cifrado = $2 WHERE id = $1',
      ausente: null,
      completo: protetor.cifrar(Buffer.from('Filiação fictícia', 'utf8'), {
        schema: 'nucleo',
        tabela: 'pessoa',
        registroId: pessoaId,
        campo: 'nome_mae_cifrado',
      }),
    },
    {
      nome: 'referência/padrão',
      id: vinculoId,
      sql: 'UPDATE nucleo.vinculo SET referencia = $2 WHERE id = $1',
      ausente: '',
      completo: 'PNS-A',
    },
    {
      nome: 'órgão de origem',
      id: vinculoId,
      sql: 'UPDATE nucleo.vinculo SET orgao = $2 WHERE id = $1',
      ausente: null,
      completo: 'Órgão fictício',
    },
  ];
  for (const campo of camposFonte) {
    await cliente.query(campo.sql, [campo.id, campo.ausente]);
    const previaIncompleta = await abrir();
    const incompleta = await verificar(previaIncompleta.provaFonte);
    expect(incompleta.bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem).toContain(
      campo.nome,
    );
    if (!incompleta.provaRelatorio) throw new Error('Prova sintética do relatório incompleto ausente.');
    expect(
      (await pedirConferencia(autor, revisao, previaIncompleta.provaFonte, incompleta.provaRelatorio)).status,
    ).toBe(409);
    await cliente.query(campo.sql, [campo.id, campo.completo]);
  }
}

/** Antes do envio, nem o destinatário encontra o documento para conferir. */
async function conferirConferenciaAntesDoEnvio(
  { abrir, verificar, pedirConferencia }: AcoesConferencia,
  autor: Sessao,
  destinatario: Sessao,
  revisao: number,
) {
  const previaAntesEnvio = await abrir();
  const relatorioAntesEnvio = await verificar(previaAntesEnvio.provaFonte);
  if (!relatorioAntesEnvio.provaRelatorio) throw new Error('Prova sintética do relatório ausente.');
  expect(
    (await pedirConferencia(destinatario, revisao, previaAntesEnvio.provaFonte, relatorioAntesEnvio.provaRelatorio))
      .status,
  ).toBe(404);
}
