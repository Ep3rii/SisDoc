// Ocorrências e contagens da conferência da base de 18 tabelas (spec 003, T062; FR-022, FR-038, FR-065; Q13):
// cada ocorrência gravada tem planilha, arquivo, linha física (cabeçalho = 1), regra, campo e efeito; as contagens
// por planilha batem com as linhas dos arquivos e com o que foi injetado; cada etapa lê só as linhas que passaram
// pelas anteriores; nenhum valor sensível fica em claro e a saída do processo (pela CLI, que roda a conferência no
// próprio processo) não traz valor de campo. Uma conferência só, com os casos em servidores diferentes. Banco
// descartável e dados fictícios.
import { execFile as execFileCallback } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { CAMPOS_SENSIVEIS, CATALOGO_REGRAS, NOMES_PLANILHAS } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import { comColunaAMais } from './apoio/base18-casos';
import {
  cascataDaCarga,
  comValores,
  contagensDaCarga,
  estadosNoPreparo,
  linhasFisicas,
  ocorrenciasDaCarga,
  ocorrenciasDaLinha,
  planilhaDe,
  totalDeLinhas,
  trocarPlanilha,
  zipDasPlanilhas,
  type OcorrenciaGravada,
  type Seletor,
  type ValoresLinha,
} from './apoio/base18-consultas';
import {
  pastaTemporariaZip,
  planilhasBase18,
  type PastaTemporaria,
  type PlanilhaSintetica,
} from './apoio/base18-sintetica';
import { servidorSintetico } from './apoio/base18-valores';
import { cpfSintetico } from './apoio/dados-sinteticos';

const execFile = promisify(execFileCallback);
const CLI = path.join(process.cwd(), 'apps', 'api', 'dist', 'importacao', 'base', 'importacao-base.cli.js');
const PREFIXO = 'impocor';
const SERVIDORES = 10;
/** Marcadores fictícios: um em campo sensível (nome), outro em campo comum (tipo_ato). */
const MARCADOR_SENSIVEL = 'MARCADORSIGILO7319';
const MARCADOR_COMUM = 'MARCALOG5521';

const daMatricula =
  (indice: number): Seletor =>
  (valores) =>
    valores.matricula === servidorSintetico(indice).matricula;
const doCpf =
  (indice: number): Seletor =>
  (valores) =>
    valores.cpf === cpfSintetico(indice);
const naOrdem =
  (ordem: number): Seletor =>
  (_valores, atual) =>
    atual === ordem;

type Caso = { arquivo: string; seletor: Seletor; novos: ValoresLinha };

/** Casos injetados, um por servidor (ou por linha do financeiro, de servidores sem outro caso). */
const CASOS = {
  admissaoInvalida: {
    arquivo: 'vinculo.csv',
    seletor: daMatricula(2),
    novos: { data_admissao: '2020-02-30', cod_pessoa: '599999' },
  },
  nascimentoInvalido: {
    arquivo: 'pessoa.csv',
    seletor: doCpf(5),
    novos: { data_nascimento: '31/02/1980', cod_pessoa: servidorSintetico(6).codPessoa },
  },
  nomeComEspaco: {
    arquivo: 'pessoa.csv',
    seletor: doCpf(7),
    novos: { nome: `PESSOA ${MARCADOR_SENSIVEL} ` },
  },
  cepCurto: { arquivo: 'pessoa.csv', seletor: doCpf(8), novos: { endereco_cep: '1234567' } },
  tipoAtoComEspaco: { arquivo: 'ato_funcional.csv', seletor: naOrdem(11), novos: { tipo_ato: ` ${MARCADOR_COMUM} ` } },
  mesInvalido: { arquivo: 'lancamento_financeiro_2024.csv', seletor: naOrdem(9), novos: { mes: '13' } },
  quantidadeComVirgula: {
    arquivo: 'lancamento_financeiro_2023.csv',
    seletor: naOrdem(10),
    novos: { quantidade: '12,50' },
  },
} satisfies Readonly<Record<string, Caso>>;

function planilhasComCasos(): PlanilhaSintetica[] {
  let planilhas = trocarPlanilha(planilhasBase18({ servidores: SERVIDORES }), 'historico_cargo.csv', (planilha) =>
    comColunaAMais(planilha, 'coluna_extra'),
  );
  for (const caso of Object.values<Caso>(CASOS))
    planilhas = trocarPlanilha(planilhas, caso.arquivo, (planilha) => comValores(planilha, caso.seletor, caso.novos));
  return planilhas;
}

const ARQUIVO_VALIDO = /^(?:[a-z_]+\.csv|lancamento_financeiro_\d{4}\.csv)$/;
const REGRAS = new Set(CATALOGO_REGRAS.map((regra) => regra.codigo));

describe('Ocorrências e contagens da conferência da base', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: PREFIXO });
  const planilhas = planilhasComCasos();
  let pasta: PastaTemporaria;
  let saida = '';
  let cargaId = '';
  let ocorrencias: OcorrenciaGravada[] = [];

  /** Conferência pela CLI, para ter a saída completa do processo que lê o pacote. */
  async function conferirPelaCli(pacote: string): Promise<string> {
    const configuracao = path.join(amb.servico().raiz, 'config', 'aplicacao.json');
    const argumentos = ['--conferir', '--pacote', pacote, '--usuario', `${PREFIXO.toUpperCase()}-ADMIN`];
    try {
      const { stdout, stderr } = await execFile(process.execPath, [CLI, ...argumentos, '--data-corte', '2025-12-31'], {
        env: { ...process.env, SISDOC_CONFIG: configuracao },
        timeout: 300_000,
        windowsHide: true,
      });
      return `${stdout}${stderr}`;
    } catch (erro) {
      const falha = erro as { stdout?: string; stderr?: string };
      return `${falha.stdout ?? ''}${falha.stderr ?? ''}`;
    }
  }

  const linhaDo = (nome: keyof typeof CASOS): number => {
    const caso = CASOS[nome];
    const [linha] = linhasFisicas(planilhaDe(planilhas, caso.arquivo), caso.seletor);
    return linha;
  };
  const doCaso = (nome: keyof typeof CASOS): OcorrenciaGravada[] =>
    ocorrenciasDaLinha(ocorrencias, CASOS[nome].arquivo, linhaDo(nome));

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    saida = await conferirPelaCli(await zipDasPlanilhas(pasta.caminho('ocorrencias.zip'), planilhas));
    cargaId = /Carga ([0-9a-f-]{36})/.exec(saida)?.[1] ?? '';
    if (!cargaId) throw new Error(`A CLI não abriu a carga: ${saida}`);
    ocorrencias = await ocorrenciasDaCarga(amb.servico().banco, cargaId);
  }, 300_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  it('a conferência termina conferida e cada ocorrência tem planilha, arquivo, linha, regra, campo e efeito', () => {
    expect(saida).toContain(`Carga ${cargaId}: conferida`);
    expect(ocorrencias.length).toBeGreaterThan(0);
    for (const item of ocorrencias) {
      expect(NOMES_PLANILHAS, JSON.stringify(item)).toContain(item.tabela);
      expect(item.arquivo ?? '', JSON.stringify(item)).toMatch(ARQUIVO_VALIDO);
      const esperado =
        item.tabela === 'lancamento_financeiro' ? /^lancamento_financeiro_\d{4}\.csv$/ : `${item.tabela}.csv`;
      expect(item.arquivo ?? '').toMatch(esperado);
      expect(item.posicao ?? 0).toBeGreaterThanOrEqual(item.regra === 'G2' ? 1 : 2);
      expect(REGRAS.has(item.regra ?? ''), JSON.stringify(item)).toBe(true);
      expect(item.campo ?? '').not.toBe('');
      expect(['rejeitada', 'normalizada', 'aviso']).toContain(item.tipo);
      expect(item.causa_ocorrencia_id).toBeNull();
    }
  });

  it('linha física, arquivo e campo dos casos injetados, inclusive no financeiro e na coluna a mais (G2)', () => {
    expect(doCaso('mesInvalido')).toMatchObject([
      { tabela: 'lancamento_financeiro', regra: 'N34', campo: 'mes', tipo: 'rejeitada', valor_original: '13' },
    ]);
    expect(linhaDo('mesInvalido')).toBe(10);
    expect(doCaso('quantidadeComVirgula')).toMatchObject([
      { regra: 'G8', campo: 'quantidade', tipo: 'normalizada', valor_original: '12,50', valor_novo: '12.50' },
    ]);
    expect(doCaso('tipoAtoComEspaco')).toMatchObject([
      { tabela: 'ato_funcional', regra: 'G10', campo: 'tipo_ato', tipo: 'normalizada', valor_novo: MARCADOR_COMUM },
    ]);
    const g2 = ocorrencias.filter((item) => item.regra === 'G2');
    expect(g2).toMatchObject([
      { tabela: 'historico_cargo', arquivo: 'historico_cargo.csv', posicao: 1, campo: 'coluna_extra', tipo: 'aviso' },
    ]);
  });

  it('carga_contagem: lidas batem com os arquivos e as demais contagens com as ocorrências e a cascata', async () => {
    const contagens = await contagensDaCarga(amb.servico().banco, cargaId);
    const cascata = await cascataDaCarga(amb.servico().banco, cargaId);
    for (const nome of NOMES_PLANILHAS) {
      const arquivos = planilhas.filter((item) => item.arquivo.replace(/(_\d{4})?\.csv$/, '') === nome);
      const lidas = arquivos.reduce((total, item) => total + totalDeLinhas(item), 0);
      const linhasCom = (tipo: string): number =>
        new Set(
          ocorrencias
            .filter((item) => item.tabela === nome && item.tipo === tipo && (item.posicao ?? 0) > 1)
            .map((item) => `${item.arquivo}:${item.posicao}`),
        ).size;
      const emCascata = cascata.filter((item) => item.planilha === nome).reduce((total, item) => total + item.total, 0);
      expect(contagens.get(nome), nome).toEqual({
        planilha: nome,
        lidas,
        normalizadas: linhasCom('normalizada'),
        rejeitadas_diretas: linhasCom('rejeitada'),
        rejeitadas_cascata: emCascata,
        com_aviso: linhasCom('aviso'),
      });
    }
    expect(contagens.get('pessoa')).toMatchObject({ normalizadas: 1, rejeitadas_diretas: 1 });
    expect(contagens.get('pessoa')?.com_aviso).toBeGreaterThanOrEqual(1);
    expect(contagens.get('ato_funcional')).toMatchObject({ normalizadas: 1, rejeitadas_diretas: 0 });
    expect(contagens.get('historico_cargo')?.com_aviso).toBe(0);
    expect(contagens.get('lancamento_financeiro')?.normalizadas).toBe(1);
    expect(contagens.get('lancamento_financeiro')?.rejeitadas_diretas).toBeGreaterThanOrEqual(1);
    expect(contagens.get('vinculo')?.rejeitadas_diretas).toBeGreaterThanOrEqual(1);
  });

  it('as etapas (b) e (c) leem só o que passou: o vínculo com G7 não tem K nem N15 e leva a cascata', async () => {
    const [g7, ...outras] = doCaso('admissaoInvalida');
    expect(g7).toMatchObject({ regra: 'G7', campo: 'data_admissao', tipo: 'rejeitada', valor_original: '2020-02-30' });
    expect(outras).toEqual([]);
    const estados = await estadosNoPreparo(amb.servico().banco, 'vinculo', [linhaDo('admissaoInvalida')]);
    expect(estados).toEqual([{ linha: linhaDo('admissaoInvalida'), estado: 'rejeitada', causa: g7.id }]);
    const levadas = (await cascataDaCarga(amb.servico().banco, cargaId)).filter(
      (item) => item.causa_ocorrencia_id === g7.id,
    );
    expect(levadas.map((item) => item.planilha)).toContain('historico_vinculo');
    for (const item of levadas) {
      const proprias = ocorrencias.filter(
        (ocorrencia) => ocorrencia.arquivo === item.arquivo && item.linhas.includes(ocorrencia.posicao ?? 0),
      );
      expect(proprias, item.planilha).toEqual([]);
    }
  });

  it('a pessoa rejeitada na (a) não aparece também em K4 ou K5, nem com o cod_pessoa repetido', () => {
    const daPessoa = doCaso('nascimentoInvalido');
    expect(daPessoa.map((item) => [item.regra, item.campo, item.tipo])).toEqual([
      ['G7', 'data_nascimento', 'rejeitada'],
    ]);
    expect(ocorrencias.filter((item) => item.regra === 'K4' || item.regra === 'K5')).toEqual([]);
  });

  it('nenhuma ocorrência de campo sensível traz o valor em claro; o original e o novo ficam cifrados', () => {
    const sensiveis = ocorrencias.filter((item) => CAMPOS_SENSIVEIS.includes(`${item.tabela}.${item.campo}`));
    expect(sensiveis.length).toBeGreaterThanOrEqual(3);
    for (const item of sensiveis)
      expect([item.valor_original, item.valor_novo], JSON.stringify(item)).toEqual([null, null]);
    expect(doCaso('nomeComEspaco')).toMatchObject([
      { regra: 'G10', campo: 'nome', tipo: 'normalizada', original_cifrado: true, novo_cifrado: true },
    ]);
    expect(doCaso('cepCurto')).toMatchObject([
      { regra: 'N3', campo: 'endereco_cep', tipo: 'aviso', original_cifrado: true },
    ]);
    expect(doCaso('nascimentoInvalido')[0]).toMatchObject({ original_cifrado: true });
  });

  it('a saída do processo, as ocorrências em claro e o detalhe da carga não trazem valor marcado nem CPF', async () => {
    const resposta = await amb
      .servico()
      .requisitar({ metodo: 'GET', rota: `admin/importacoes/${cargaId}`, sessao: amb.sessao() });
    expect(resposta.status, resposta.corpo).toBe(200);
    for (const texto of [saida, resposta.corpo]) {
      expect(texto).not.toContain(MARCADOR_SENSIVEL);
      expect(texto).not.toContain(MARCADOR_COMUM);
    }
    const cpfs = Array.from({ length: SERVIDORES }, (_, posicao) => cpfSintetico(posicao + 1));
    expect(cpfs.filter((cpf) => saida.includes(cpf) || resposta.corpo.includes(cpf))).toEqual([]);
    const emClaro = ocorrencias.filter((item) =>
      [item.valor_original, item.valor_novo].some((valor) => valor?.includes(MARCADOR_SENSIVEL)),
    );
    expect(emClaro).toEqual([]);
  });
});
