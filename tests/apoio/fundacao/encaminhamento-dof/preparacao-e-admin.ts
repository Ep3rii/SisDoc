import { rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../../../apps/api/dist/seguranca/senhas.js';
import { cpfSintetico } from '../../dados-sinteticos.js';
import { inserirFonteSintetica } from '../../fonte-sintetica.js';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { entrarPerfis, requisitarApi } from '../http';

export async function prepararEncaminhamentoDof(ambiente: AmbienteFundacao) {
  const { arquivoConfig } = ambiente;

  const config = await carregarConfiguracao(arquivoConfig);
  const protetor = new ProtetorDados(config.chaves);
  const cliente = await conectarBanco(ambiente, 'migrador');
  const cpf = cpfSintetico(900000002);
  const senha = 'EncaminhamentoFicticio!12345';
  const hashSenha = await gerarHashSenha(senha);
  const usuarios = [
    { chave: 'autor', papel: 'analista' },
    { chave: 'outro-analista', papel: 'analista' },
    { chave: 'primeiro-coordenador', papel: 'coordenador' },
    { chave: 'segundo-coordenador', papel: 'coordenador' },
    { chave: 'administrador', papel: 'admin' },
  ].map((usuario) => ({ ...usuario, id: randomUUID(), matricula: `ENC-${usuario.chave.toUpperCase()}` }));
  return { ambiente, cliente, config, cpf, hashSenha, protetor, senha, usuarios };
}

export async function inserirFonteDoEncaminhamento(contexto: SaidaDe<typeof prepararEncaminhamentoDof>) {
  const { cliente, cpf, hashSenha, protetor, usuarios } = contexto;

  const { pessoaId, vinculoId } = await inserirFonteSintetica(cliente, protetor, {
    nome: 'Pessoa encaminhada fictícia',
    cpf,
    matricula: 'ENC-1',
    nomeMae: null,
    nomePai: null,
    referencia: null,
    orgao: null,
  });
  for (const usuario of usuarios) {
    await cliente.query(
      `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)
        `,
      [usuario.id, usuario.matricula, `Usuário fictício ${usuario.chave}`, hashSenha, usuario.papel],
    );
  }
  const porChave = (chave: string) => {
    const usuario = usuarios.find((item) => item.chave === chave);
    if (!usuario) throw new Error('Usuário sintético ausente.');
    return usuario;
  };
  return { ...contexto, pessoaId, porChave, vinculoId };
}

type Sessao = { cookie: string; csrf: string };
type Calculo = {
  pessoaId: string;
  vinculoId: string;
  inicio: string;
  fim: string;
  anos: unknown[];
  confirmacaoDados: boolean;
};
type Bloco = { id: string; codigo: string; ativo: boolean; texto: string };
/** O que as conferências do admin compartilham: a porta, as sessões, o rascunho e o pedido de cálculo. */
type CenarioAdmin = {
  portaHttps: number;
  administrador: Sessao;
  autor: Sessao;
  rascunhoId: string;
  calculo: Calculo;
  bloco: Bloco;
};

export async function conferirRascunhoEAdminDoEncaminhamento(contexto: SaidaDe<typeof inserirFonteDoEncaminhamento>) {
  const { cliente, pessoaId, porChave, protetor, senha, usuarios, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;

  const sessoes = await entrarPerfis(portaHttps, usuarios, senha, 'Cookie sintético de encaminhamento ausente.');
  const sessao = (chave: string) => {
    const resultado = sessoes.get(chave);
    if (!resultado) throw new Error('Sessão sintética de encaminhamento ausente.');
    return resultado;
  };
  const autor = sessao('autor');
  const primeiro = sessao('primeiro-coordenador');
  const segundo = sessao('segundo-coordenador');
  const anos = montarAnosDeclarados();
  const calculo = { pessoaId, vinculoId, inicio: '1980-01-01', fim: '2024-12-31', anos, confirmacaoDados: true };
  const { rascunho, bloco, processo } = await criarRascunhoComBlocoEProcesso(portaHttps, autor, calculo);
  // Fatia 2 (FR-015a; contracts/permissoes-e-emissao.md §5): o admin não escreve em documento.
  // Cada recusa vem acompanhada de uma leitura do admin que continua 200 (plan.md "Riscos").
  const cenario: CenarioAdmin = {
    portaHttps,
    administrador: sessao('administrador'),
    autor,
    rascunhoId: rascunho.id,
    calculo,
    bloco,
  };
  await conferirAdminSemEscritaNoDocumento(cenario);
  await conferirConfirmacaoAntigaDoAdmin(cenario, { cliente, protetor, administradorId: porChave('administrador').id });
  return { ...contexto, anos, autor, bloco, calculo, primeiro, processo, rascunho, segundo, sessao };
}

/** Os 45 anos declarados de 1980 a 2024, sem ocorrências. */
function montarAnosDeclarados() {
  return Array.from({ length: 45 }, (_, indice) => ({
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
  }));
}

/** O autor cria o rascunho, grava um bloco com variáveis ausentes e informa o processo (revisão 3). */
async function criarRascunhoComBlocoEProcesso(portaHttps: number, autor: Sessao, calculo: Calculo) {
  const criado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Lançamentos fictícios' },
    ...autor,
  });
  expect(criado.status, criado.corpo).toBe(201);
  const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
  expect(rascunho.encaminhamento).toBeNull();
  const bloco = {
    id: randomUUID(),
    codigo: 'complementares',
    ativo: true,
    texto: 'Bloco fictício {{nome}} {{inexistente}} {{malformada',
  };
  const blocos = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${rascunho.id}/blocos`,
    corpo: { revisao: 1, blocos: [bloco], motivo: 'Bloco fictício' },
    ...autor,
  });
  expect(blocos.status, blocos.corpo).toBe(200);
  const processo = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${rascunho.id}/processo`,
    corpo: { revisao: 2, processo: '1234/5678', motivo: 'Processo fictício' },
    ...autor,
  });
  expect(processo.status, processo.corpo).toBe(200);
  return { rascunho, bloco, processo };
}

/** Lê uma rota como admin, que deve continuar podendo ler. */
async function lerComoAdmin(portaHttps: number, administrador: Sessao, rotaLeitura: string) {
  const resposta = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaLeitura,
    cookie: administrador.cookie,
  });
  expect(resposta.status, `${rotaLeitura}: ${resposta.corpo}`).toBe(200);
  return resposta;
}

/** Cada escrita do admin (rascunho, blocos, processo, confirmação, DTC) é recusada e a revisão não muda. */
async function conferirAdminSemEscritaNoDocumento({
  portaHttps,
  administrador,
  rascunhoId,
  calculo,
  bloco,
}: CenarioAdmin) {
  const rotaDocumento = `/api/v1/documentos/${rascunhoId}`;
  for (const escrita of [
    {
      metodo: 'PATCH' as const,
      rota: rotaDocumento,
      corpo: { calculo, admissaoEsperada: '1980-01-01', revisao: 3, motivo: 'Edição administrativa' },
    },
    {
      metodo: 'PATCH' as const,
      rota: `${rotaDocumento}/blocos`,
      corpo: { revisao: 3, blocos: [bloco], motivo: 'Blocos administrativos' },
    },
    {
      metodo: 'PATCH' as const,
      rota: `${rotaDocumento}/processo`,
      corpo: { revisao: 3, processo: '4321/8765', motivo: 'Processo administrativo' },
    },
    {
      metodo: 'POST' as const,
      rota: `${rotaDocumento}/confirmar-inicio`,
      corpo: { revisao: 3, confirmar: true },
    },
    {
      metodo: 'PATCH' as const,
      rota: `/api/v1/dtc/${randomUUID()}`,
      corpo: { revisao: 1, motivo: 'Edição administrativa de DTC' },
    },
  ]) {
    const recusa = await requisitarApi(portaHttps, caPem, { ...escrita, ...administrador });
    expect(recusa.status, `${escrita.metodo} ${escrita.rota}: ${recusa.corpo}`).toBe(403);
    expect(JSON.parse(recusa.corpo).detail).toBe('Seu perfil não permite esta ação.');
    const lido = rascunhoDofSchema.parse(
      JSON.parse((await lerComoAdmin(portaHttps, administrador, rotaDocumento)).corpo),
    );
    expect(lido.revisao).toBe(3);
  }
  await lerComoAdmin(portaHttps, administrador, `${rotaDocumento}/dados-previa`);
  await lerComoAdmin(portaHttps, administrador, '/api/v1/documentos/lista?grupo=DOF');
}

/** Confirmações de início antigas feitas por admin continuam legíveis (consulta-dof.ts, perfilConfirmante). */
async function conferirConfirmacaoAntigaDoAdmin(
  { portaHttps, administrador, autor, calculo }: CenarioAdmin,
  {
    cliente,
    protetor,
    administradorId,
  }: Pick<SaidaDe<typeof inserirFonteDoEncaminhamento>, 'cliente' | 'protetor'> & { administradorId: string },
) {
  const legado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: {
      calculo: { ...calculo, inicio: '1979-01-01' },
      admissaoEsperada: '1980-01-01',
      motivo: 'Rascunho com confirmação antiga',
    },
    ...autor,
  });
  expect(legado.status, legado.corpo).toBe(201);
  const legadoId = rascunhoDofSchema.parse(JSON.parse(legado.corpo)).id;
  const confirmacaoAntiga = {
    inicio: '1979-01-01',
    admissao: '1980-01-01',
    confirmadoPor: administradorId,
    confirmadoEm: new Date().toISOString(),
    perfilConfirmante: 'admin',
  };
  await cliente.query('UPDATE documentos.documento SET confirmacao_inicio_cifrada = $2 WHERE id = $1', [
    legadoId,
    protetor.cifrar(Buffer.from(JSON.stringify(confirmacaoAntiga), 'utf8'), {
      schema: 'documentos',
      tabela: 'documento',
      registroId: legadoId,
      campo: 'confirmacao_inicio_cifrada',
    }),
  ]);
  const lidoLegado = rascunhoDofSchema.parse(
    JSON.parse((await lerComoAdmin(portaHttps, administrador, `/api/v1/documentos/${legadoId}`)).corpo),
  );
  expect(lidoLegado.inicioAjustadoConfirmado).toBe(true);
  const doAutor = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${legadoId}`,
    cookie: autor.cookie,
  });
  expect(doAutor.status, doAutor.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(doAutor.corpo)).inicioAjustadoConfirmado).toBe(true);
  const confirmarAdmin = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `/api/v1/documentos/${legadoId}/confirmar-inicio`,
    corpo: { revisao: lidoLegado.revisao, confirmar: true },
    ...administrador,
  });
  expect(confirmarAdmin.status, confirmarAdmin.corpo).toBe(403);
}
