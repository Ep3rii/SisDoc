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

export async function prepararPreconferenciaDof(ambiente: AmbienteFundacao) {
  const { arquivoConfig } = ambiente;

  const config = await carregarConfiguracao(arquivoConfig);
  const protetor = new ProtetorDados(config.chaves);
  const cliente = await conectarBanco(ambiente, 'migrador');
  const pessoaId = randomUUID();
  const vinculoId = randomUUID();
  const cpf = cpfSintetico(900000003);
  const senha = 'RevisaoFonteFicticia!12345';
  const senhaHash = await gerarHashSenha(senha);
  const usuarios = [
    { chave: 'autor', papel: 'analista' },
    { chave: 'destinatario', papel: 'coordenador' },
    { chave: 'outro', papel: 'coordenador' },
  ].map((usuario) => ({
    ...usuario,
    id: randomUUID(),
    matricula: `REVISAO-${usuario.chave.toUpperCase()}`,
  }));
  return { ambiente, cliente, cpf, pessoaId, protetor, senha, senhaHash, usuarios, vinculoId };
}

export async function inserirFonteDaPreconferencia(contexto: SaidaDe<typeof prepararPreconferenciaDof>) {
  const { cliente, cpf, pessoaId, protetor, senhaHash, usuarios, vinculoId } = contexto;

  await cliente.query(
    `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento, revisao_fonte)
        VALUES ($1, $2, $3, 'Pessoa de revisão fictícia', 'pessoa de revisao ficticia', '1980-01-01', 99)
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
    ],
  );
  await cliente.query("INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ('REVISAO-1', $1)", [pessoaId]);
  await cliente.query(
    `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao, referencia, revisao_fonte)
        VALUES ('REVISAO-1', 1, $1, $2, 'ATIVO', 'Regime fictício', '2020-01-01', 'C1', 'Cargo fictício', 'PNS-A', 99)
      `,
    [vinculoId, pessoaId],
  );
  for (const usuario of usuarios) {
    await cliente.query(
      `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)
        `,
      [usuario.id, usuario.matricula, `Usuário sintético ${usuario.chave}`, senhaHash, usuario.papel],
    );
  }
  const versoesIniciais = await cliente.query<{ pessoa: string; vinculo: string }>(
    `
        SELECT p.revisao_fonte::text AS pessoa, v.revisao_fonte::text AS vinculo
        FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id WHERE p.id = $1 AND v.id = $2
      `,
    [pessoaId, vinculoId],
  );
  expect(versoesIniciais.rows[0]).toEqual({ pessoa: '1', vinculo: '1' });
  return contexto;
}

export async function conferirProvaDaFonte(contexto: SaidaDe<typeof inserirFonteDaPreconferencia>) {
  const { cpf, pessoaId, senha, usuarios, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;

  const sessoes = await entrarPerfis(portaHttps, usuarios, senha, 'Cookie sintético da revisão de fonte ausente.');
  const sessao = (chave: string) => {
    const resultado = sessoes.get(chave);
    if (!resultado) throw new Error('Sessão sintética da revisão de fonte ausente.');
    return resultado;
  };
  const autor = sessao('autor');
  const destinatario = sessao('destinatario');
  const destinatarioId = usuarios.find((usuario) => usuario.chave === 'destinatario')?.id;
  if (!destinatarioId) throw new Error('Destinatário sintético ausente.');
  const calculo = {
    pessoaId,
    vinculoId,
    inicio: '2020-01-01',
    fim: '2020-12-31',
    confirmacaoDados: true,
    anos: [
      {
        ano: 2020,
        abrangencia: 'intervalo_declarado',
        faltas: 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      },
    ],
  };
  const criado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo, admissaoEsperada: '2020-01-01', motivo: 'Revisão sintética da fonte' },
    ...autor,
  });
  expect(criado.status, criado.corpo).toBe(201);
  const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
  const rota = `/api/v1/documentos/${rascunho.id}`;
  const abrir = async (cookie = autor.cookie) => {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `${rota}/dados-previa`,
      cookie,
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(resposta.headers['cache-control']).toContain('no-store');
    return dadosFontePreviaDofSchema.parse(JSON.parse(resposta.corpo));
  };
  const verificar = (provaFonte?: string, cookie = autor.cookie) =>
    requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `${rota}/preconferencia`,
      cookie,
      provaFonte,
    });
  const previaInicial = await abrir();
  expect(previaInicial.provaFonte).toMatch(/^[0-9a-f]{64}$/);
  const semPrevia = await verificar();
  expect(semPrevia.status, semPrevia.corpo).toBe(200);
  expect(preconferenciaDofSchema.parse(JSON.parse(semPrevia.corpo)).fontePreviaValidada).toBe(false);
  const vinculada = await verificar(previaInicial.provaFonte);
  expect(vinculada.status, vinculada.corpo).toBe(200);
  expect(preconferenciaDofSchema.parse(JSON.parse(vinculada.corpo))).toMatchObject({
    fontePreviaValidada: true,
    status: 'nao_conferido',
    conferenciaDisponivel: true,
  });
  expect(vinculada.corpo).not.toContain(previaInicial.provaFonte);
  expect(vinculada.corpo).not.toContain(cpf);
  expect((await verificar('inválida')).status).toBe(400);
  const adulterada = `${previaInicial.provaFonte[0] === 'a' ? 'b' : 'a'}${previaInicial.provaFonte.slice(1)}`;
  expect((await verificar(adulterada)).status).toBe(409);
  expect((await verificar(previaInicial.provaFonte, sessao('outro').cookie)).status).toBe(404);
  const html = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `${rota}/previa`,
    cookie: autor.cookie,
  });
  expect(html.status, html.corpo).toBe(200);
  expect(html.corpo).not.toContain(previaInicial.provaFonte);

  return { ...contexto, abrir, autor, calculo, destinatario, destinatarioId, previaInicial, rascunho, rota, verificar };
}
