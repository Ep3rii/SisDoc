// API fictícia do describe "cliques por objetivo" (fluxos-cliques-ficha.test.ts): busca de servidores, ficha com os
// históricos, busca de emissões e criação e encaminhamento da DOF nova. Toda requisição que não é GET é contada.
import type { Page } from 'playwright';
import { calcularPreviaDof } from '@sisdoc/calculo';
import { criarRascunhoDofSchema, mascararCpf } from '@sisdoc/contratos';
import {
  coordenador,
  cpf,
  csrf,
  documentoNovo,
  emissoesFicticias,
  financeiro,
  funcional,
  pessoas,
  situacao,
  vinculos,
} from './cliques-massa.js';
import { consultaReferenciaValida } from './consulta-referencia';
import { cpfSintetico } from './dados-sinteticos.js';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';

export type SimulacaoFicha = {
  erros: string[];
  gravacoes: string[];
  motivos: number;
  criado: Record<string, unknown> | null;
};

export function novaSimulacaoFicha(): SimulacaoFicha {
  return { erros: [], gravacoes: [], motivos: 0, criado: null };
}

/** Registra o ouvinte de erro da página e a API fictícia. */
export async function simularApiFicha(pagina: Page, sim: SimulacaoFicha): Promise<void> {
  pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
  await pagina.route('**/api/v1/**', async (rota) => {
    const req = rota.request();
    const url = new URL(req.url());
    const caminho = url.pathname.replace('/api/v1/', '');
    if (req.method() !== 'GET') sim.gravacoes.push(`${req.method()} ${caminho}`);
    let resposta: unknown;
    if (caminho === 'auth/me') {
      resposta = {
        usuario: {
          id: '44444444-4444-4444-8444-444444444444',
          matricula: 'ANALISTA-FICTICIO',
          nome: 'Analista fictício',
          papel: 'analista',
          trocaSenhaObrigatoria: false,
        },
        csrf,
      };
    } else if (caminho === 'notificacoes/declaracoes') resposta = { encaminhados: 0, retornos: 0 };
    else if (rotaDoInicio(`/api/v1/${caminho}`)) resposta = respostaDoInicio(`/api/v1/${caminho}`);
    else if (caminho === 'sincronizacao/situacao') resposta = situacao;
    else if (caminho === 'servidores') {
      // Por CPF, uma só pessoa (a ficha abre direto); por nome, duas pessoas (homônimos).
      const porCpf = url.searchParams.get('tipo') === 'cpf';
      const quem = porCpf ? [0] : [0, 1];
      resposta = {
        itens: quem.map((i) => ({
          pessoaId: pessoas[i],
          vinculoId: vinculos[i],
          nome: `Servidora fictícia ${i + 1}`,
          cpfMascarado: mascararCpf(i ? cpfSintetico(930000029) : cpf),
          matricula: `15-${i + 1}`,
          numeroVinculo: 1,
          situacao: 'ATIVO',
          cargo: 'Cargo fictício',
          orgao: 'Órgão fictício',
        })),
        proximoCursor: null,
      };
    } else if (caminho === `servidores/${pessoas[0]}/ficha`) {
      resposta = {
        pessoa: { id: pessoas[0], nome: 'Servidora fictícia 1', cpf },
        matriculas: [
          {
            matricula: '15-1',
            matricula2: null,
            vinculos: [
              {
                id: vinculos[0],
                numeroVinculo: 1,
                situacao: 'ATIVO',
                categoria: null,
                regimeJuridico: 'ESTATUTARIO',
                tipoVinculo: null,
                cargo: 'Cargo fictício',
                classe: null,
                nivel: null,
                referencia: 'UNICA',
                setor: 'Setor fictício',
                orgao: 'Órgão fictício',
                unidadeExercicio: null,
                turno: null,
                jornadaSemanal: 40,
                admissao: '2005-03-01',
                desligamento: null,
              },
            ],
          },
        ],
        dependentes: [],
        totalVinculos: 1,
        totalHistoricoFuncional: 20,
      };
    } else if (caminho === `servidores/${pessoas[0]}/documentos`) resposta = { itens: [], proximoCursor: null };
    else if (caminho === `servidores/${pessoas[0]}/referencias`) {
      if (!consultaReferenciaValida(url.toString())) {
        sim.erros.push(`consulta inválida: ${url.search}`);
        return rota.fulfill({
          status: 400,
          contentType: 'application/json',
          body: '{"detail":"Consulta inválida."}',
        });
      }
      const filtro = url.searchParams.get('tipoRegistro');
      const fonte = url.searchParams.get('tipo') === 'historico_financeiro' ? financeiro : funcional;
      resposta = {
        pessoaId: pessoas[0],
        vinculoId: vinculos[0],
        revisaoPessoa: '1',
        revisaoVinculo: '1',
        cadastro: {
          nome: 'Servidora fictícia 1',
          cpf,
          nascimento: null,
          nomeMae: null,
          nomePai: null,
          pisPasep: null,
          rgNumero: null,
          rgOrgao: null,
          rgExpedicao: null,
          tituloEleitor: null,
          endereco: null,
          matricula: '15-1',
          numeroVinculo: 1,
          situacao: 'ATIVO',
          regimeJuridico: null,
          cargo: null,
          classe: null,
          nivel: null,
          referencia: null,
          setor: null,
          orgaoCodigo: null,
          orgao: null,
          admissao: '2005-03-01',
          desligamento: null,
        },
        pessoa: { Nome: 'Servidora fictícia 1' },
        registros: fonte.filter((r) => !filtro || r.campos.tipo === filtro),
        proximoCursor: null,
      };
    } else if (caminho === 'emissoes') {
      // Busca no servidor (fatia 9): número ou matrícula; sem filtro, as 25 mais recentes (a antiga não aparece).
      const numero = url.searchParams.get('numero');
      const termo = url.searchParams.get('q');
      const achadas = emissoesFicticias.filter(
        (item) => (!numero || item.numero === numero) && (!termo || item.matricula === termo),
      );
      resposta = { itens: achadas.slice(0, 25), proximoCursor: achadas.length > 25 ? achadas[24].emissaoId : null };
    } else if (/^emissoes\/[^/]+\/pdf$/.test(caminho)) {
      return rota.fulfill({
        status: 200,
        contentType: 'application/pdf',
        body: Buffer.from('%PDF-1.4 ficticio'),
        headers: { 'Content-Disposition': 'attachment; filename="DOF_Servidora_emitida_1.pdf"' },
      });
    } else if (caminho === 'documentos' && req.method() === 'POST') {
      const dados = criarRascunhoDofSchema.parse(req.postDataJSON());
      if ('motivo' in dados) sim.motivos += 1;
      const calculado = calcularPreviaDof(dados.calculo, '2005-03-01', '2026-01-01');
      if (!calculado.resultado) throw new Error('Cálculo fictício inválido.');
      const agora = new Date().toISOString();
      sim.criado = {
        id: documentoNovo,
        pessoaId: pessoas[0],
        vinculoId: vinculos[0],
        nome: 'Servidora fictícia 1',
        matricula: '15-1',
        revisao: 1,
        atualizadoEm: agora,
        criadoEm: agora,
        status: 'rascunho',
        admissao: '2005-03-01',
        entrada: dados.calculo,
        resultado: calculado.resultado,
        inicioAjustadoConfirmado: false,
        blocos: dados.blocos ?? [],
        processo: dados.processo ?? null,
        mascarasProcesso: ['####/####'],
        encaminhamento: null,
      };
      return rota.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(sim.criado) });
    } else if (caminho === 'documentos/coordenadores') {
      resposta = {
        itens: [{ id: coordenador, nome: 'Coordenadora fictícia', matricula: 'COORD-1' }],
        proximoCursor: null,
      };
    } else if (caminho === `documentos/${documentoNovo}/ultima-devolucao`) {
      resposta = { documentoId: documentoNovo, revisao: 1, devolucao: null };
    } else if (caminho === `documentos/${documentoNovo}/encaminhar` && sim.criado) {
      sim.criado = {
        ...sim.criado,
        revisao: 2,
        encaminhamento: {
          destinatarioId: coordenador,
          destinatarioNome: 'Coordenadora fictícia',
          destinatarioDisponivel: true,
          encaminhadoEm: new Date().toISOString(),
        },
      };
      return rota.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(sim.criado) });
    } else if (caminho === 'documentos/lista') {
      resposta = {
        itens: [],
        total: 0,
        totalPaginas: 0,
        pagina: 1,
        contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
      };
    } else {
      sim.erros.push(`${req.method()} ${caminho}`);
      return rota.fulfill({
        status: 404,
        contentType: 'application/json',
        body: '{"detail":"Rota fictícia ausente"}',
      });
    }
    return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
  });
}
