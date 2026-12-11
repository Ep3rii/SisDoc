// Dados semeados da auditoria filtrada (fatia 9) num serviço descartável: eventos antigos, um lote de 10.001
// logins, os usuários dos perfis, duas pessoas fictícias, uma DTC IPAM emitida e uma ficha aberta.
import { previaDtcSchema, documentoDtcSchema, situacaoEmissaoSchema, type SituacaoEmissao } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { inserirFonteSintetica } from './fonte-sintetica.js';
import { type ServicoDescartavel, type SessaoTeste } from './servico-descartavel';
import { anosSemOcorrencias } from './periodos-sinteticos.js';

export type Chave = 'analista' | 'coordenador' | 'admin' | 'formula';
export type UsuarioAuditoria = { id: string; sessao: SessaoTeste };
export type PessoaAuditoria = { pessoaId: string; vinculoId: string; matricula: string };

/**
 * Eventos antigos, gravados antes de tudo (o id cresce com o tempo, como na Produção): limites do dia em São Paulo
 * (UTC-3) e um lote de 10.001 eventos para o limite da exportação.
 */
async function semearEventosAntigos(servico: ServicoDescartavel): Promise<void> {
  const marcadorId = randomUUID();
  await servico.banco.query(
    `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, 'MARCADOR-FICTICIO', 'Operador marcador fictício', 'x', 'analista', false)`,
    [marcadorId],
  );
  await servico.banco.query(
    `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip, detalhes, em) VALUES
      ($1, 'logout', 'autenticacao', '10.9.8.7', '{"segredo":"Detalhe fictício que nunca sai"}', '2024-01-16T02:59:59Z'),
      ($1, 'logout', 'autenticacao', '10.9.8.7', '{}', '2024-01-16T03:00:00Z')`,
    [marcadorId],
  );
  await servico.banco.query(
    `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, em)
      SELECT $1, 'login', 'autenticacao', '2024-02-20T12:00:00Z'::timestamptz + (n || ' milliseconds')::interval
      FROM generate_series(1, 10001) AS n`,
    [marcadorId],
  );
}

/** Usuários dos perfis, a aprovação do modelo da DTC IPAM e as duas pessoas fictícias. */
async function semearUsuariosEPessoas(
  servico: ServicoDescartavel,
  usuarios: Map<Chave, UsuarioAuditoria>,
  pessoas: PessoaAuditoria[],
): Promise<void> {
  for (const [chave, papel] of [
    ['analista', 'analista'],
    ['coordenador', 'coordenador'],
    ['admin', 'admin'],
    ['formula', 'analista'],
  ] as const) {
    usuarios.set(chave, await servico.criarUsuario(chave, papel));
  }
  // Nomes que começam como fórmula de planilha: o CSV os escapa.
  await servico.banco.query("UPDATE seguranca.usuario SET nome = '=SOMA(1;2) fictícia' WHERE id = $1", [
    usuarios.get('formula')!.id,
  ]);
  await registrarAprovacaoModelo(servico.banco, {
    tipo: 'DTC_IPAM',
    aprovadoPor: 'Aprovador fictício',
    referenciaDecisao: 'Decisão sintética',
  });
  for (const [indice, matricula] of ['AUD1', 'AUD2'].entries()) {
    const fonte = await inserirFonteSintetica(servico.banco, servico.protetor, {
      nome: `Pessoa Auditoria ${indice + 1} Fictícia`,
      cpf: cpfSintetico(960000000 + indice),
      matricula,
    });
    pessoas.push(fonte);
  }
}

/** O coordenador cria e emite direto uma DTC IPAM da pessoa. */
async function emitirDtcDoCoordenador(
  servico: ServicoDescartavel,
  sessao: SessaoTeste,
  pessoa: PessoaAuditoria,
): Promise<SituacaoEmissao> {
  const criada = await servico.requisitar({
    metodo: 'POST',
    rota: 'dtc',
    sessao,
    corpo: {
      tipo: 'DTC_IPAM',
      pessoaId: pessoa.pessoaId,
      vinculoId: pessoa.vinculoId,
      confirmacaoDados: true,
      periodos: [
        {
          inicio: '1980-01-01',
          fim: '1981-12-31',
          categoria: null,
          cargo: null,
          anos: anosSemOcorrencias([1980, 1981]),
        },
      ],
      cargos: [],
      processo: '1234/5678',
      confirmarInicioAjustado: false,
      inss: null,
    },
  });
  expect(criada.status, criada.corpo).toBe(201);
  const documento = documentoDtcSchema.parse(JSON.parse(criada.corpo));
  const previa = previaDtcSchema.parse(
    JSON.parse((await servico.requisitar({ metodo: 'GET', rota: `dtc/${documento.id}/previa`, sessao })).corpo),
  );
  const resposta = await servico.requisitar({
    metodo: 'POST',
    rota: `dtc/${documento.id}/emitir`,
    sessao,
    chave: randomUUID(),
    corpo: { revisao: previa.documento.revisao, provaFonte: previa.fonte.provaFonte, revisaoConfirmada: true },
  });
  expect(resposta.status, resposta.corpo).toBe(200);
  return situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
}

/** Grava os eventos e documentos que os testes da auditoria filtrada consultam; preenche usuarios e pessoas. */
export async function semearAuditoriaFiltrada(
  servico: ServicoDescartavel,
  usuarios: Map<Chave, UsuarioAuditoria>,
  pessoas: PessoaAuditoria[],
): Promise<SituacaoEmissao> {
  const sessao = (chave: Chave) => usuarios.get(chave)!.sessao;
  await semearEventosAntigos(servico);
  await semearUsuariosEPessoas(servico, usuarios, pessoas);
  const emitida = await emitirDtcDoCoordenador(servico, sessao('coordenador'), pessoas[0]);
  // O analista abre a ficha da pessoa 2.
  const ficha = await servico.requisitar({
    metodo: 'GET',
    rota: `servidores/${pessoas[1].pessoaId}/ficha`,
    sessao: sessao('analista'),
  });
  expect(ficha.status, ficha.corpo).toBe(200);
  return emitida;
}
