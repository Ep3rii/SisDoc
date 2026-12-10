// API fictícia dos objetivos (d) e (e) (fluxos-cliques-dtc.test.ts): ficha, lista de DTCs, criação, alteração,
// prévia e conferência da DTC. Gravações e motivos digitados são contados no objeto da simulação.
import type { Page } from 'playwright';
import type { ConteudoDtc, DocumentoDtc, TipoDtc } from '@sisdoc/contratos';
import { dtcFicticia, motivoDevolucao } from './cliques-dtc-dados.js';
import { coordenador, cpf, csrf, pessoas, situacao, vinculos } from './cliques-massa.js';
import { consultaReferenciaValida } from './consulta-referencia';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';
import { semCampos } from './objetos.js';

export type SimulacaoDtc = { motivos: number; gravacoes: string[]; erros: string[]; nativos: string[] };

export function novaSimulacaoDtc(): SimulacaoDtc {
  return { motivos: 0, gravacoes: [], erros: [], nativos: [] };
}

/** Registra os ouvintes de erro e de diálogo nativo e a API fictícia; com `devolvidaInicial`, a DTC começa devolvida. */
export async function simularApiDtc(pagina: Page, sim: SimulacaoDtc, devolvidaInicial?: DocumentoDtc): Promise<void> {
  let atual = devolvidaInicial ?? null;
  let devolvida = Boolean(devolvidaInicial);
  pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
  pagina.on('dialog', (dialogo) => {
    sim.nativos.push(dialogo.message());
    void dialogo.dismiss();
  });
  await pagina.route('**/api/v1/**', async (rota) => {
    const req = rota.request();
    const url = new URL(req.url());
    const caminho = url.pathname.replace('/api/v1/', '');
    const corpo = req.method() === 'GET' ? {} : ((req.postDataJSON() ?? {}) as Record<string, unknown>);
    if (req.method() !== 'GET') sim.gravacoes.push(`${req.method()} ${caminho}`);
    if (typeof corpo.motivo === 'string' && req.method() === 'PATCH') sim.motivos += 1;
    const ok = (resposta: unknown, status = 200) =>
      rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(resposta) });
    const zero = { DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] };
    if (caminho === 'auth/me') {
      return ok({
        usuario: {
          id: '44444444-4444-4444-8444-444444444444',
          matricula: 'ANALISTA-FICTICIO',
          nome: 'Analista fictício',
          papel: 'analista',
          trocaSenhaObrigatoria: false,
        },
        csrf,
      });
    }
    if (caminho === 'notificacoes/declaracoes') return ok({ encaminhados: 0, retornos: devolvida ? 1 : 0 });
    if (caminho === 'pendencias') {
      return ok({
        meusRascunhos: zero,
        devolvidasAMim:
          devolvida && atual ? { DOF: 0, DTC: 1, unicoDocumentoId: atual.id, tiposDtc: ['DTC_IPAM'] } : zero,
        encaminhadasPorMim: zero,
        aguardandoMinhaConferencia: null,
        prontasParaEmitir: zero,
        prontasComDadosAlterados: zero,
        modeloAprovado: { DOF: true, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: true },
      });
    }
    if (rotaDoInicio(`/api/v1/${caminho}`)) return ok(respostaDoInicio(`/api/v1/${caminho}`));
    if (caminho === 'sincronizacao/situacao') return ok(situacao);
    if (caminho === `servidores/${pessoas[0]}/ficha`) {
      return ok({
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
        totalHistoricoFuncional: 0,
      });
    }
    if (caminho === `servidores/${pessoas[0]}/referencias`) {
      if (!consultaReferenciaValida(url.toString())) sim.erros.push(`consulta inválida: ${url.search}`);
      return ok({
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
        registros: [],
        proximoCursor: null,
      });
    }
    if (caminho === 'documentos/coordenadores') {
      return ok({
        itens: [{ id: coordenador, nome: 'Coordenadora fictícia', matricula: 'COORD-1' }],
        proximoCursor: null,
      });
    }
    if (caminho === 'documentos/lista') {
      const aba = url.searchParams.get('aba');
      const itens =
        atual && url.searchParams.get('grupo') === 'DTC' && aba === (devolvida ? 'devolvidas' : 'rascunhos')
          ? [
              {
                id: atual.id,
                pessoaId: atual.pessoaId,
                vinculoId: atual.vinculoId,
                tipo: atual.tipo,
                nome: atual.nome,
                matricula: atual.matricula,
                numeroVinculo: 1,
                autorNome: atual.autorNome,
                situacao: aba,
                revisao: atual.revisao,
                atualizadoEm: atual.atualizadoEm,
                somenteLeitura: false,
                acoes: { editar: true, conferir: true, devolver: false, emitir: true, retirarEncaminhamento: false },
                encaminhamento: null,
                devolucao: devolvida
                  ? { devolvidoPorNome: 'Coordenadora fictícia', devolvidoEm: '2026-01-02T12:00:00.000Z' }
                  : null,
                conferencia: null,
                emissao: null,
              },
            ]
          : [];
      return ok({
        itens,
        total: itens.length,
        totalPaginas: itens.length ? 1 : 0,
        pagina: 1,
        contagens: {
          rascunhos: devolvida ? 0 : itens.length,
          encaminhadas: 0,
          devolvidas: devolvida ? itens.length : 0,
          conferidas: 0,
        },
      });
    }
    if (caminho === 'dtc' && req.method() === 'POST') {
      const tipo = corpo.tipo;
      const conteudo = semCampos(corpo, ['tipo', 'pessoaId', 'vinculoId', 'confirmacaoDados']);
      atual = dtcFicticia(conteudo as ConteudoDtc, 1, tipo as TipoDtc);
      return ok(atual, 201);
    }
    if (atual && caminho === `dtc/${atual.id}` && req.method() === 'PATCH') {
      const revisao = corpo.revisao;
      const conteudo = semCampos(corpo, ['revisao', 'motivo']);
      atual = dtcFicticia(conteudo as ConteudoDtc, Number(revisao) + 1, atual.tipo);
      devolvida = false;
      return ok(atual);
    }
    if (atual && caminho === `dtc/${atual.id}/previa`) {
      return ok({
        documento: atual,
        fonte: {
          documentoId: atual.id,
          revisao: atual.revisao,
          provaFonte: 'c'.repeat(64),
          consultadoEm: '2026-01-01T12:00:00.000Z',
          nome: atual.nome,
          matricula: '15-1',
          cpf,
          nascimento: null,
          nomeMae: null,
          nomePai: null,
          rg: null,
          rgOrgao: null,
          rgExpedicao: null,
          pisPasep: null,
          tituloEleitor: null,
          endereco: null,
          regimeJuridico: null,
          cargo: null,
          referencia: null,
          orgao: null,
          admissao: '2005-03-01',
          periodosIpam: [],
          numeroVinculo: 1,
          situacao: 'ATIVO',
        },
        fonteSelecionadaAlterada: null,
      });
    }
    if (atual && caminho === `dtc/${atual.id}/ultima-devolucao`) {
      return ok({
        documentoId: atual.id,
        revisao: atual.revisao,
        devolucao: {
          devolvidoPorNome: 'Coordenadora fictícia',
          devolvidoEm: '2026-01-02T12:00:00.000Z',
          origem: 'encaminhada',
          motivo: motivoDevolucao,
        },
      });
    }
    if (atual && caminho === `dtc/${atual.id}/conferir`)
      return ok({ documentoId: atual.id, revisao: atual.revisao + 1, status: 'conferido' });
    sim.erros.push(`${req.method()} ${caminho}`);
    return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota fictícia ausente"}' });
  });
}
