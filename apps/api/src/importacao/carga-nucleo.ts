// Importação única (spec 000-baseline): valida referências, compara com o banco, grava a carga
// e registra a imagem anterior para desfazer. Comum aos canais arquivo e API.
// Nada é corrigido, completado ou inferido (princípio II); sem campo de origem (princípio I).
import { randomUUID } from 'node:crypto';
import {
  normalizarNomeBusca,
  TABELAS_CARGA,
  type OcorrenciaCarga,
  type RelatorioCarga,
  type TabelaCarga,
} from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { CHAVE_BLOQUEIO_IMPORTACAO } from './estado-importacao';
import type { PacoteInterno } from './pacote';
import { CHAVES_FISICAS, COLUNAS_NUCLEO, listaSelecao } from './tabelas-nucleo';

type Linha = Record<string, unknown>;
type Contagem = RelatorioCarga['contagens'][TabelaCarga] & object;

export type OpcoesCarga = {
  canal: 'arquivo' | 'api';
  modo: 'incremental' | 'completa';
  usuarioId: string | null;
  gravar: boolean;
  hashPacote: string;
  /** Tabelas presentes no pacote (o modo completa só olha estas). */
  tabelas: readonly TabelaCarga[];
  /** Ocorrências já detectadas na leitura (linhas inválidas). */
  ocorrenciasLeitura: readonly OcorrenciaCarga[];
  /** Máximo de ocorrências devolvidas no relatório (todas são gravadas na carga). */
  limiteOcorrencias?: number;
  /**
   * Canal API: registros gravados por carga de arquivo concluída depois deste instante não são
   * sobrescritos; a diferença vira ocorrência `divergente`.
   */
  protegerArquivoDesde?: Date | null;
  /**
   * Canal API: grava a carga também quando não há mudança mas há ocorrências (rejeição, divergência,
   * remoção na origem), para que fiquem registradas para conferência.
   */
  gravarComOcorrencias?: boolean;
};

export type ResultadoCarga = { relatorio: RelatorioCarga; cargaId: string | null };

type Plano = { incluir: Linha[]; alterar: { nova: Linha; anterior: Linha }[] };

const LOTE = 500;

function contagemVazia(): Contagem {
  return { linhas: 0, incluir: 0, alterar: 0, inalteradas: 0, rejeitadas: 0, divergentes: 0 };
}

/** Valor para json_populate_recordset: bytea vira literal hexadecimal. */
function paraJson(linha: Linha): Linha {
  return Object.fromEntries(
    Object.entries(linha).map(([chave, valor]) => [
      chave,
      Buffer.isBuffer(valor) ? `\\x${valor.toString('hex')}` : valor,
    ]),
  );
}

/** Imagem anterior serializável: bytea em base64 marcado. */
function serializar(linha: Linha): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(linha).map(([chave, valor]) => [
        chave,
        Buffer.isBuffer(valor) ? { $b: valor.toString('base64') } : valor,
      ]),
    ),
  );
}

export function desserializar(texto: string): Linha {
  return Object.fromEntries(
    Object.entries(JSON.parse(texto) as Linha).map(([chave, valor]) => [
      chave,
      valor && typeof valor === 'object' && '$b' in valor
        ? Buffer.from(String((valor as { $b: string }).$b), 'base64')
        : valor,
    ]),
  );
}

function contextoCifra(tabela: TabelaCarga, registroId: string, campo: string) {
  return { schema: 'nucleo' as const, tabela, registroId, campo };
}

/** Valores lógicos de uma linha do banco (decifrando o que for cifrado). */
function logicoDe(protetor: ProtetorDados, tabela: TabelaCarga, linha: Linha, registroId: string): Linha {
  const logico: Linha = {};
  for (const coluna of COLUNAS_NUCLEO[tabela]) {
    const valor = linha[coluna.fisica];
    if (valor === null || valor === undefined) logico[coluna.logica] = null;
    else if (coluna.cifrada)
      logico[coluna.logica] = protetor
        .decifrar(valor as Buffer, contextoCifra(tabela, registroId, coluna.fisica))
        .toString('utf8');
    else if (coluna.tipo === 'inteiro') logico[coluna.logica] = Number(valor);
    else logico[coluna.logica] = valor;
  }
  return logico;
}

/** Colunas físicas a partir do registro lógico (cifrando e calculando HMAC quando preciso). */
function fisicoDe(protetor: ProtetorDados, tabela: TabelaCarga, dado: Linha, registroId: string): Linha {
  const fisico: Linha = {};
  for (const coluna of COLUNAS_NUCLEO[tabela]) {
    const valor = dado[coluna.logica] ?? null;
    if (coluna.cifrada) {
      fisico[coluna.fisica] =
        valor === null
          ? null
          : protetor.cifrar(Buffer.from(String(valor), 'utf8'), contextoCifra(tabela, registroId, coluna.fisica));
      if (coluna.hash) fisico[coluna.hash] = valor === null ? null : protetor.hashCpf(String(valor));
    } else {
      fisico[coluna.fisica] = valor;
    }
  }
  return fisico;
}

function iguais(
  protetor: ProtetorDados,
  tabela: TabelaCarga,
  existente: Linha,
  dado: Linha,
  registroId: string,
): boolean {
  const atual = logicoDe(protetor, tabela, existente, registroId);
  return COLUNAS_NUCLEO[tabela].every((coluna) => (atual[coluna.logica] ?? null) === (dado[coluna.logica] ?? null));
}

async function selecionarPor(
  cliente: ClientBase,
  tabela: TabelaCarga,
  filtro: string,
  parametros: unknown[],
): Promise<Linha[]> {
  return (
    await cliente.query<Linha>(`SELECT ${listaSelecao(tabela)} FROM nucleo.${tabela} WHERE ${filtro}`, parametros)
  ).rows;
}

async function emLotes<T>(itens: T[], executar: (lote: T[]) => Promise<void>): Promise<void> {
  for (let inicio = 0; inicio < itens.length; inicio += LOTE) await executar(itens.slice(inicio, inicio + LOTE));
}

async function inserir(cliente: ClientBase, esquemaTabela: string, linhas: Linha[]): Promise<void> {
  if (!linhas.length) return;
  const colunas = Object.keys(linhas[0]);
  await emLotes(linhas, async (lote) => {
    await cliente.query(
      `INSERT INTO ${esquemaTabela} (${colunas.join(', ')})
      SELECT ${colunas.join(', ')} FROM json_populate_recordset(NULL::${esquemaTabela}, $1::json)`,
      [JSON.stringify(lote.map(paraJson))],
    );
  });
}

async function atualizar(cliente: ClientBase, tabela: TabelaCarga, linhas: Linha[]): Promise<void> {
  if (!linhas.length) return;
  const chaves = CHAVES_FISICAS[tabela];
  const colunas = Object.keys(linhas[0]).filter((coluna) => !chaves.includes(coluna));
  const atribuicao =
    colunas.length === 1
      ? `${colunas[0]} = s.${colunas[0]}`
      : `(${colunas.join(', ')}) = (${colunas.map((coluna) => `s.${coluna}`).join(', ')})`;
  await emLotes(linhas, async (lote) => {
    await cliente.query(
      `UPDATE nucleo.${tabela} AS d SET ${atribuicao}
      FROM json_populate_recordset(NULL::nucleo.${tabela}, $1::json) AS s
      WHERE ${chaves.map((chave) => `d.${chave} = s.${chave}`).join(' AND ')}`,
      [JSON.stringify(lote.map(paraJson))],
    );
  });
}

function chaveDe(tabela: TabelaCarga, linha: Linha): Linha {
  return Object.fromEntries(CHAVES_FISICAS[tabela].map((chave) => [chave, linha[chave]]));
}

/** Processa um pacote: valida, compara e, se pedido, grava como uma carga. */
export async function processarCarga(
  cliente: ClientBase,
  protetor: ProtetorDados,
  pacote: PacoteInterno,
  opcoes: OpcoesCarga,
): Promise<ResultadoCarga> {
  await cliente.query('SELECT pg_advisory_xact_lock($1, $2)', [...CHAVE_BLOQUEIO_IMPORTACAO]);
  const cargaId = randomUUID();
  const agora = new Date().toISOString();
  const ocorrencias: OcorrenciaCarga[] = [...opcoes.ocorrenciasLeitura];
  const contagens: Partial<Record<TabelaCarga, Contagem>> = {};
  for (const tabela of opcoes.tabelas) {
    const contagem = contagemVazia();
    // Linhas recusadas ou divergentes já na leitura não estão no pacote, mas são linhas do envio.
    const daLeitura = opcoes.ocorrenciasLeitura.filter((o) => o.tabela === tabela);
    contagem.rejeitadas = daLeitura.filter((o) => o.tipo === 'rejeitada').length;
    contagem.divergentes = daLeitura.filter((o) => o.tipo === 'divergente').length;
    contagem.linhas = pacote[tabela].length + contagem.rejeitadas + contagem.divergentes;
    contagens[tabela] = contagem;
  }
  const planos = Object.fromEntries(
    TABELAS_CARGA.map((tabela) => [tabela, { incluir: [], alterar: [] }]),
  ) as unknown as Record<TabelaCarga, Plano>;
  const contar = (tabela: TabelaCarga, campo: keyof Contagem) => {
    const c = contagens[tabela];
    if (c) c[campo] += 1;
  };
  const rejeitar = (tabela: TabelaCarga, posicao: number, motivo: string) => {
    ocorrencias.push({ tabela, posicao, tipo: 'rejeitada', motivo });
    contar(tabela, 'rejeitadas');
  };
  const divergir = (tabela: TabelaCarga, posicao: number | null, motivo: string) => {
    ocorrencias.push({ tabela, posicao, tipo: 'divergente', motivo });
    contar(tabela, 'divergentes');
  };

  // Cargas de arquivo recentes protegidas contra sobrescrita pelo pull.
  const protegidas = new Set<string>();
  if (opcoes.protegerArquivoDesde) {
    const recentes = await cliente.query<{ id: string }>(
      "SELECT id::text FROM importacao.carga WHERE canal = 'arquivo' AND situacao = 'gravada' AND concluida_em > $1",
      [opcoes.protegerArquivoDesde],
    );
    for (const linha of recentes.rows) protegidas.add(linha.id);
  }
  /** Decide entre inalterado, alterar e divergente (pull sobre alteração recente do arquivo). */
  const decidir = (tabela: TabelaCarga, posicao: number, existente: Linha, nova: Linha, igual: boolean): void => {
    if (igual) {
      contar(tabela, 'inalteradas');
      return;
    }
    if (existente.carga_id && protegidas.has(String(existente.carga_id))) {
      divergir(
        tabela,
        posicao,
        'O registro foi alterado por carga de arquivo depois do último pull; não foi sobrescrito.',
      );
      return;
    }
    planos[tabela].alterar.push({ nova, anterior: existente });
    contar(tabela, 'alterar');
  };
  const incluir = (tabela: TabelaCarga, nova: Linha) => {
    planos[tabela].incluir.push(nova);
    contar(tabela, 'incluir');
  };
  const chaveVinculo = (matricula: string, numero: number) => `${matricula}/${numero}`;

  // Chaves de linhas recusadas na leitura: vieram no envio, então o modo completa não as acusa como ausentes.
  const recusadas = {
    pessoa: [] as string[],
    matricula: [] as string[],
    vinculo: [] as string[],
    dependente: [] as [string, number][],
    historico_funcional: [] as number[],
    historico_financeiro: [] as number[],
  };
  for (const r of pacote.recusadas ?? []) {
    switch (r.tabela) {
      case 'pessoa':
        if (r.chave.cpf !== undefined) recusadas.pessoa.push(r.chave.cpf);
        break;
      case 'matricula':
        if (r.chave.matricula !== undefined) recusadas.matricula.push(r.chave.matricula);
        break;
      case 'vinculo':
        if (r.chave.matricula !== undefined && r.chave.numero_vinculo !== undefined)
          recusadas.vinculo.push(chaveVinculo(r.chave.matricula, r.chave.numero_vinculo));
        break;
      case 'dependente':
        if (r.chave.cpf_titular !== undefined && r.chave.seq !== undefined)
          recusadas.dependente.push([r.chave.cpf_titular, r.chave.seq]);
        break;
      default:
        if (r.chave.id !== undefined) recusadas[r.tabela].push(r.chave.id);
    }
  }

  // ---- pessoa -------------------------------------------------------------------------------
  const cpfsReferenciados = new Set<string>([
    ...pacote.pessoa.map((r) => r.dado.cpf),
    ...pacote.matricula.map((r) => r.dado.cpf),
    ...pacote.dependente.map((r) => r.dado.cpf_titular),
    ...recusadas.pessoa,
    ...recusadas.dependente.map(([cpf]) => cpf),
  ]);
  const hashPorCpf = new Map([...cpfsReferenciados].map((cpf) => [cpf, protetor.hashCpf(cpf)] as const));
  const pessoasExistentes = new Map<string, Linha>();
  for (let inicio = 0, lista = [...hashPorCpf.values()]; inicio < lista.length; inicio += 5000) {
    for (const linha of await selecionarPor(cliente, 'pessoa', 'cpf_hash = ANY($1::bytea[])', [
      lista.slice(inicio, inicio + 5000),
    ])) {
      pessoasExistentes.set((linha.cpf_hash as Buffer).toString('hex'), linha);
    }
  }
  const pessoaPorCpf = new Map<string, string>();
  for (const [cpf, hash] of hashPorCpf) {
    const existente = pessoasExistentes.get(hash.toString('hex'));
    if (existente) pessoaPorCpf.set(cpf, String(existente.id));
  }
  const cpfsNoPacote = new Set<string>();
  for (const { posicao, dado } of pacote.pessoa) {
    if (cpfsNoPacote.has(dado.cpf)) {
      rejeitar('pessoa', posicao, 'CPF repetido no pacote.');
      continue;
    }
    cpfsNoPacote.add(dado.cpf);
    const hash = hashPorCpf.get(dado.cpf) as Buffer;
    const existente = pessoasExistentes.get(hash.toString('hex'));
    const id = existente ? String(existente.id) : randomUUID();
    const nova: Linha = {
      id,
      cpf_cifrado: protetor.cifrar(Buffer.from(dado.cpf, 'ascii'), contextoCifra('pessoa', id, 'cpf_cifrado')),
      cpf_hash: hash,
      nome_busca: normalizarNomeBusca(dado.nome),
      ...fisicoDe(protetor, 'pessoa', dado, id),
      carga_id: cargaId,
      atualizado_em: agora,
    };
    if (!existente) {
      incluir('pessoa', nova);
      pessoaPorCpf.set(dado.cpf, id);
      continue;
    }
    decidir('pessoa', posicao, existente, nova, iguais(protetor, 'pessoa', existente, dado, id));
  }

  // ---- matrícula ----------------------------------------------------------------------------
  const matriculasReferenciadas = [
    ...new Set([...pacote.matricula.map((r) => r.dado.matricula), ...pacote.vinculo.map((r) => r.dado.matricula)]),
  ];
  const matriculasExistentes = new Map<string, Linha>();
  for (const linha of await selecionarPor(cliente, 'matricula', 'matricula = ANY($1::text[])', [
    matriculasReferenciadas,
  ])) {
    matriculasExistentes.set(String(linha.matricula), linha);
  }
  const pessoaPorMatricula = new Map<string, string>(
    [...matriculasExistentes].map(([m, l]) => [m, String(l.pessoa_id)]),
  );
  // A matrícula 2 é única no cadastro: conferida antes de gravar, para que a repetição vire divergência
  // da matrícula e não uma falha que derruba a carga inteira.
  const matriculasPorMatricula2 = new Map<string, Set<string>>();
  const vistas = new Set<string>();
  for (const { dado } of pacote.matricula) {
    if (vistas.has(dado.matricula)) continue;
    vistas.add(dado.matricula);
    if (dado.matricula_2 === null) continue;
    const matriculas = matriculasPorMatricula2.get(dado.matricula_2) ?? new Set<string>();
    matriculas.add(dado.matricula);
    matriculasPorMatricula2.set(dado.matricula_2, matriculas);
  }
  const donoMatricula2 = new Map<string, string>();
  for (const linha of (
    await cliente.query<{ matricula: string; matricula_2: string }>(
      'SELECT matricula, matricula_2 FROM nucleo.matricula WHERE matricula_2 = ANY($1::text[])',
      [[...matriculasPorMatricula2.keys()]],
    )
  ).rows) {
    donoMatricula2.set(linha.matricula_2, linha.matricula);
  }
  /** Matrículas do envio que ficaram para conferência: nem elas nem seus vínculos e históricos são gravados. */
  const matriculasDivergentes = new Set<string>();
  const matriculasNoPacote = new Set<string>();
  for (const { posicao, dado } of pacote.matricula) {
    if (matriculasNoPacote.has(dado.matricula)) {
      rejeitar('matricula', posicao, 'Matrícula repetida no pacote.');
      continue;
    }
    matriculasNoPacote.add(dado.matricula);
    const pessoaId = pessoaPorCpf.get(dado.cpf);
    if (!pessoaId) {
      rejeitar('matricula', posicao, 'A pessoa (CPF) da matrícula não existe ou foi rejeitada.');
      pessoaPorMatricula.delete(dado.matricula);
      continue;
    }
    const existente = matriculasExistentes.get(dado.matricula);
    if (existente && String(existente.pessoa_id) !== pessoaId) {
      divergir('matricula', posicao, 'A matrícula já pertence a outra pessoa; confira na origem.');
      continue;
    }
    if (dado.matricula_2 !== null) {
      // Quem já tem a matrícula 2 no cadastro e a mantém não diverge; outra matrícula que a reivindique, sim.
      const dono = donoMatricula2.get(dado.matricula_2);
      const motivo =
        dono !== undefined
          ? dono === dado.matricula
            ? null
            : 'A matrícula 2 já pertence a outra matrícula no cadastro; a matrícula, seus vínculos e históricos não foram gravados. Confira na origem.'
          : (matriculasPorMatricula2.get(dado.matricula_2)?.size ?? 0) > 1
            ? 'A mesma matrícula 2 aparece em mais de uma matrícula do envio; a matrícula, seus vínculos e históricos não foram gravados. Confira na origem.'
            : null;
      if (motivo) {
        divergir('matricula', posicao, motivo);
        matriculasDivergentes.add(dado.matricula);
        pessoaPorMatricula.delete(dado.matricula);
        continue;
      }
    }
    const nova: Linha = {
      matricula: dado.matricula,
      pessoa_id: pessoaId,
      ...fisicoDe(protetor, 'matricula', dado, dado.matricula),
      carga_id: cargaId,
    };
    pessoaPorMatricula.set(dado.matricula, pessoaId);
    if (!existente) {
      incluir('matricula', nova);
      continue;
    }
    decidir('matricula', posicao, existente, nova, iguais(protetor, 'matricula', existente, dado, dado.matricula));
  }

  // ---- vínculo ------------------------------------------------------------------------------
  const paresVinculo = new Map<string, [string, number]>();
  for (const r of [...pacote.vinculo, ...pacote.historico_funcional, ...pacote.historico_financeiro]) {
    paresVinculo.set(chaveVinculo(r.dado.matricula, r.dado.numero_vinculo), [r.dado.matricula, r.dado.numero_vinculo]);
  }
  const vinculosExistentes = new Map<string, Linha>();
  const pares = [...paresVinculo.values()];
  for (let inicio = 0; inicio < pares.length; inicio += 5000) {
    const lote = pares.slice(inicio, inicio + 5000);
    for (const linha of await selecionarPor(
      cliente,
      'vinculo',
      '(matricula, numero_vinculo) IN (SELECT * FROM unnest($1::text[], $2::int[]))',
      [lote.map((p) => p[0]), lote.map((p) => p[1])],
    )) {
      vinculosExistentes.set(chaveVinculo(String(linha.matricula), Number(linha.numero_vinculo)), linha);
    }
  }
  const vinculosValidos = new Set<string>(vinculosExistentes.keys());
  const vinculosNoPacote = new Set<string>();
  for (const { posicao, dado } of pacote.vinculo) {
    const chave = chaveVinculo(dado.matricula, dado.numero_vinculo);
    if (vinculosNoPacote.has(chave)) {
      rejeitar('vinculo', posicao, 'Vínculo (matrícula + número) repetido no pacote.');
      continue;
    }
    vinculosNoPacote.add(chave);
    if (matriculasDivergentes.has(dado.matricula)) {
      rejeitar(
        'vinculo',
        posicao,
        'A matrícula do vínculo ficou para conferência (divergente); o vínculo não foi gravado.',
      );
      vinculosValidos.delete(chave);
      continue;
    }
    const pessoaId = pessoaPorMatricula.get(dado.matricula);
    if (!pessoaId) {
      rejeitar('vinculo', posicao, 'A matrícula do vínculo não existe ou foi rejeitada.');
      vinculosValidos.delete(chave);
      continue;
    }
    const existente = vinculosExistentes.get(chave);
    const id = existente ? String(existente.id) : randomUUID();
    const nova: Linha = {
      matricula: dado.matricula,
      numero_vinculo: dado.numero_vinculo,
      id,
      pessoa_id: pessoaId,
      ...fisicoDe(protetor, 'vinculo', dado, id),
      carga_id: cargaId,
    };
    vinculosValidos.add(chave);
    if (!existente) {
      incluir('vinculo', nova);
      continue;
    }
    decidir('vinculo', posicao, existente, nova, iguais(protetor, 'vinculo', existente, dado, id));
  }

  // ---- dependente ---------------------------------------------------------------------------
  const pessoasDependentes = [
    ...new Set(pacote.dependente.map((r) => pessoaPorCpf.get(r.dado.cpf_titular)).filter((id): id is string => !!id)),
  ];
  const dependentesExistentes = new Map<string, Linha>();
  for (const linha of await selecionarPor(cliente, 'dependente', 'pessoa_id = ANY($1::uuid[])', [pessoasDependentes])) {
    dependentesExistentes.set(`${String(linha.pessoa_id)}/${String(linha.seq)}`, linha);
  }
  const dependentesNoPacote = new Set<string>();
  const cpfDependentePorTitular = new Map<string, string>();
  for (const { posicao, dado } of pacote.dependente) {
    const pessoaId = pessoaPorCpf.get(dado.cpf_titular);
    if (!pessoaId) {
      rejeitar('dependente', posicao, 'A pessoa titular (CPF) não existe ou foi rejeitada.');
      continue;
    }
    const chave = `${pessoaId}/${dado.seq}`;
    if (dependentesNoPacote.has(chave)) {
      rejeitar('dependente', posicao, 'Dependente (titular + sequência) repetido no pacote.');
      continue;
    }
    dependentesNoPacote.add(chave);
    if (dado.cpf_dependente) {
      const marcador = `${pessoaId}/${dado.cpf_dependente}`;
      if (cpfDependentePorTitular.has(marcador)) {
        rejeitar('dependente', posicao, 'O mesmo CPF de dependente aparece duas vezes para o titular.');
        continue;
      }
      cpfDependentePorTitular.set(marcador, chave);
      const hash = protetor.hashCpf(dado.cpf_dependente).toString('hex');
      const outro = [...dependentesExistentes.entries()].find(
        ([k, l]) =>
          k !== chave &&
          k.startsWith(`${pessoaId}/`) &&
          l.cpf_dependente_hash &&
          (l.cpf_dependente_hash as Buffer).toString('hex') === hash,
      );
      if (outro && !dependentesNoPacote.has(outro[0])) {
        rejeitar('dependente', posicao, 'O CPF do dependente já está em outro dependente do titular.');
        continue;
      }
    }
    const existente = dependentesExistentes.get(chave);
    const nova: Linha = {
      pessoa_id: pessoaId,
      seq: dado.seq,
      ...fisicoDe(protetor, 'dependente', dado, chave),
      carga_id: cargaId,
    };
    if (!existente) {
      incluir('dependente', nova);
      continue;
    }
    decidir('dependente', posicao, existente, nova, iguais(protetor, 'dependente', existente, dado, chave));
  }

  // ---- históricos ---------------------------------------------------------------------------
  for (const tabela of ['historico_funcional', 'historico_financeiro'] as const) {
    const registros = pacote[tabela];
    const existentes = new Map<number, Linha>();
    const ids = registros.map((r) => r.dado.id);
    for (let inicio = 0; inicio < ids.length; inicio += 5000) {
      for (const linha of await selecionarPor(cliente, tabela, 'id = ANY($1::int8[])', [
        ids.slice(inicio, inicio + 5000),
      ])) {
        existentes.set(Number(linha.id), linha);
      }
    }
    const noPacote = new Set<number>();
    for (const { posicao, dado } of registros) {
      if (noPacote.has(dado.id)) {
        rejeitar(tabela, posicao, 'Id de histórico repetido no pacote.');
        continue;
      }
      noPacote.add(dado.id);
      if (matriculasDivergentes.has(dado.matricula)) {
        rejeitar(
          tabela,
          posicao,
          'A matrícula do histórico ficou para conferência (divergente); o histórico não foi gravado.',
        );
        continue;
      }
      if (!vinculosValidos.has(chaveVinculo(dado.matricula, dado.numero_vinculo))) {
        rejeitar(tabela, posicao, 'O vínculo (matrícula + número) do histórico não existe ou foi rejeitado.');
        continue;
      }
      const existente = existentes.get(dado.id);
      if (
        existente &&
        (String(existente.matricula) !== dado.matricula || Number(existente.numero_vinculo) !== dado.numero_vinculo)
      ) {
        divergir(tabela, posicao, 'O id do histórico já pertence a outro vínculo; confira na origem.');
        continue;
      }
      const registroId = String(dado.id);
      const nova: Linha = { id: dado.id, ...fisicoDe(protetor, tabela, dado, registroId), carga_id: cargaId };
      if (!existente) {
        incluir(tabela, nova);
        continue;
      }
      decidir(tabela, posicao, existente, nova, iguais(protetor, tabela, existente, dado, registroId));
    }
  }

  // ---- modo completa: existentes ausentes do pacote viram conferência, nunca exclusão --------
  // "Ausente" é o que não veio no envio: linha recusada ou divergente (no motor ou na leitura) veio.
  if (opcoes.modo === 'completa') {
    const cpfsEnviados = [...cpfsNoPacote, ...recusadas.pessoa];
    const dependentesEnviados = [
      ...dependentesNoPacote,
      ...recusadas.dependente
        .map(([cpf, seq]) => {
          const pessoaId = pessoaPorCpf.get(cpf);
          return pessoaId ? `${pessoaId}/${seq}` : null;
        })
        .filter((chave): chave is string => chave !== null),
    ];
    const ausentes: { tabela: TabelaCarga; sql: string; parametros: unknown[]; motivo: (l: Linha) => string }[] = [];
    const presentes = (tabela: TabelaCarga) => opcoes.tabelas.includes(tabela);
    if (presentes('pessoa'))
      ausentes.push({
        tabela: 'pessoa',
        sql: 'SELECT id::text FROM nucleo.pessoa WHERE NOT (cpf_hash = ANY($1::bytea[]))',
        parametros: [cpfsEnviados.map((cpf) => hashPorCpf.get(cpf))],
        motivo: (l) => `Pessoa existente ausente do pacote completo (identificador ${String(l.id)}).`,
      });
    if (presentes('matricula'))
      ausentes.push({
        tabela: 'matricula',
        sql: 'SELECT matricula FROM nucleo.matricula WHERE NOT (matricula = ANY($1::text[]))',
        parametros: [[...matriculasNoPacote, ...recusadas.matricula]],
        motivo: (l) => `Matrícula ${String(l.matricula)} existente ausente do pacote completo.`,
      });
    if (presentes('vinculo'))
      ausentes.push({
        tabela: 'vinculo',
        sql: "SELECT matricula, numero_vinculo FROM nucleo.vinculo WHERE NOT (matricula || '/' || numero_vinculo = ANY($1::text[]))",
        parametros: [[...vinculosNoPacote, ...recusadas.vinculo]],
        motivo: (l) =>
          `Vínculo ${String(l.matricula)}/${String(l.numero_vinculo)} existente ausente do pacote completo.`,
      });
    if (presentes('dependente'))
      ausentes.push({
        tabela: 'dependente',
        sql: "SELECT pessoa_id::text, seq FROM nucleo.dependente WHERE NOT (pessoa_id::text || '/' || seq = ANY($1::text[]))",
        parametros: [dependentesEnviados],
        motivo: (l) => `Dependente ${String(l.seq)} da pessoa ${String(l.pessoa_id)} ausente do pacote completo.`,
      });
    for (const tabela of ['historico_funcional', 'historico_financeiro'] as const) {
      if (presentes(tabela))
        ausentes.push({
          tabela,
          sql: `SELECT id::text FROM nucleo.${tabela} WHERE NOT (id = ANY($1::int8[]))`,
          parametros: [[...pacote[tabela].map((r) => r.dado.id), ...recusadas[tabela]]],
          motivo: (l) => `Histórico ${String(l.id)} existente ausente do pacote completo.`,
        });
    }
    for (const consulta of ausentes) {
      for (const linha of (await cliente.query<Linha>(consulta.sql, consulta.parametros)).rows) {
        ocorrencias.push({ tabela: consulta.tabela, posicao: null, tipo: 'removida', motivo: consulta.motivo(linha) });
      }
    }
  }

  const totalMudancas = TABELAS_CARGA.reduce(
    (total, tabela) => total + planos[tabela].incluir.length + planos[tabela].alterar.length,
    0,
  );
  const limite = opcoes.limiteOcorrencias ?? 1000;
  const relatorio: RelatorioCarga = {
    canal: opcoes.canal,
    modo: opcoes.modo,
    hashPacote: opcoes.hashPacote,
    contagens,
    ocorrencias: ocorrencias.slice(0, limite),
    ocorrenciasOmitidas: Math.max(0, ocorrencias.length - limite),
    podeGravar: totalMudancas > 0,
  };
  const registrarOcorrencias = opcoes.gravarComOcorrencias === true && ocorrencias.length > 0;
  if (!opcoes.gravar || (totalMudancas === 0 && !registrarOcorrencias)) return { relatorio, cargaId: null };

  // ---- gravação -----------------------------------------------------------------------------
  await cliente.query(
    `INSERT INTO importacao.carga (id, canal, modo, usuario_id, hash_pacote, situacao, contagens)
    VALUES ($1, $2, $3, $4, $5, 'validada', $6::jsonb)`,
    [cargaId, opcoes.canal, opcoes.modo, opcoes.usuarioId, opcoes.hashPacote, JSON.stringify(contagens)],
  );
  const alteracoes: Linha[] = [];
  for (const tabela of TABELAS_CARGA) {
    const plano = planos[tabela];
    await inserir(cliente, `nucleo.${tabela}`, plano.incluir);
    await atualizar(
      cliente,
      tabela,
      plano.alterar.map((item) => item.nova),
    );
    for (const nova of plano.incluir) {
      alteracoes.push({
        carga_id: cargaId,
        tabela,
        chave: chaveDe(tabela, nova),
        acao: 'incluido',
        anterior_cifrado: null,
      });
    }
    for (const { anterior } of plano.alterar) {
      alteracoes.push({
        carga_id: cargaId,
        tabela,
        chave: chaveDe(tabela, anterior),
        acao: 'alterado',
        anterior_cifrado: protetor.cifrar(Buffer.from(serializar(anterior), 'utf8'), {
          schema: 'importacao',
          tabela: 'carga_alteracao',
          registroId: cargaId,
          campo: 'anterior_cifrado',
        }),
      });
    }
  }
  await inserir(cliente, 'importacao.carga_alteracao', alteracoes);
  await inserir(
    cliente,
    'importacao.carga_ocorrencia',
    ocorrencias.map((o) => ({ carga_id: cargaId, ...o })),
  );
  await cliente.query("UPDATE importacao.carga SET situacao = 'gravada', concluida_em = now() WHERE id = $1", [
    cargaId,
  ]);
  return { relatorio, cargaId };
}
