// Consulta do cadastro no modelo de dados alvo (spec 000-baseline, US3). Somente leitura:
// correção de dado acontece na origem e chega por carga (princípio II, decisão R7).
import { NotFoundException } from '@nestjs/common';
import {
  cpfSchema,
  detalheServidorSchema,
  documentosServidorSchema,
  fichaServidorSchema,
  mascararCpf,
  normalizarNomeBusca,
  type BuscarServidoresQuery,
  type Configuracao,
  type DetalheServidor,
  type DocumentosServidor,
  type FichaServidor,
  type PaginaBuscaServidores,
  type ReferenciaServidor,
  type ReferenciaServidorQuery,
} from '@sisdoc/contratos';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { decifrarTexto, ProtetorDados } from '../seguranca/protecao-dados';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { MAXIMO_TENTATIVAS_PDF } from '../documentos/processador-pdf-emissao';
import { enderecoDe } from './endereco';

type LinhaVinculo = {
  id: string;
  matricula: string;
  matricula_2: string | null;
  numero_vinculo: number;
  situacao: string;
  categoria: string | null;
  regime_juridico: string;
  tipo_vinculo: string | null;
  cargo_descricao: string;
  classe: string | null;
  nivel: string | null;
  referencia: string | null;
  setor: string | null;
  orgao: string | null;
  unidade_exercicio: string | null;
  turno: string | null;
  jornada_semanal: number | null;
  data_admissao: string;
  data_desligamento: string | null;
};

const COLUNAS_VINCULO = `v.id::text, v.matricula, m.matricula_2, v.numero_vinculo, v.situacao, v.categoria, v.regime_juridico,
  v.tipo_vinculo, v.cargo_descricao, v.classe, v.nivel, v.referencia, v.setor, v.orgao, v.unidade_exercicio, v.turno,
  v.jornada_semanal, to_char(v.data_admissao, 'YYYY-MM-DD') AS data_admissao,
  to_char(v.data_desligamento, 'YYYY-MM-DD') AS data_desligamento`;

/** Campos exibidos de cada histórico, com os cifrados decifrados na resposta. */
const HISTORICOS = {
  historico_funcional: {
    campos: [
      'tipo',
      'data_inicio',
      'data_fim',
      'dias',
      'codigo_ocorrencia',
      'portaria',
      'aquisitivo_inicio',
      'aquisitivo_fim',
      'situacao',
      'terco_constitucional',
      'evento_setor',
      'evento_cargo',
      'evento_referencia',
      'evento_jornada_semanal',
    ],
    cifrados: ['descricao_cifrada', 'observacao_cifrada'],
  },
  historico_financeiro: {
    campos: [
      'tipo',
      'data_inicio',
      'data_fim',
      'referencia',
      'vigencia_tabela',
      'codigo',
      'simbolo',
      'descricao',
      'valor',
      'observacao',
    ],
    cifrados: [],
  },
} as const;

export class ServidoresService {
  private readonly protetor: ProtetorDados;

  constructor(
    private readonly banco: Pool,
    configuracao: Configuracao,
  ) {
    this.protetor = new ProtetorDados(configuracao.chaves);
  }

  private cpf(pessoaId: string, cifrado: Buffer): string {
    return cpfSchema.parse(decifrarTexto(this.protetor, pessoaId, 'pessoa', 'cpf_cifrado', cifrado));
  }

  /**
   * Busca por nome, CPF (HMAC), matrícula ou matrícula 2; uma linha por vínculo, em ordem de matrícula e número.
   * Sempre com termo (FR-005: não há lista de pessoas sem termo) e com o CPF mascarado (D8).
   */
  async buscar(sessao: SessaoAutenticada, ip: string, consulta: BuscarServidoresQuery): Promise<PaginaBuscaServidores> {
    const termo = consulta.q;
    const nome = normalizarNomeBusca(termo);
    const cpf = cpfSchema.safeParse(consulta.q);
    const padraoNome =
      (consulta.tipo === 'nome' || !consulta.tipo) && nome.length >= 3 ? `%${nome.replace(/[#%_]/g, '#$&')}%` : null;
    const matricula =
      (consulta.tipo === 'matricula' || !consulta.tipo) && termo.length > 0 && termo.length <= 15 ? termo.trim() : null;
    const cpfHash = (consulta.tipo === 'cpf' || !consulta.tipo) && cpf.success ? this.protetor.hashCpf(cpf.data) : null;
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
      const resultado = await cliente.query<{
        pessoa_id: string;
        vinculo_id: string;
        nome: string;
        cpf_cifrado: Buffer;
        matricula: string;
        numero_vinculo: number;
        situacao: string;
        cargo_descricao: string;
        orgao: string | null;
      }>(
        `
        SELECT p.id::text AS pessoa_id, v.id::text AS vinculo_id, p.nome, p.cpf_cifrado, v.matricula, v.numero_vinculo,
          v.situacao, v.cargo_descricao, v.orgao
        FROM nucleo.vinculo v
        JOIN nucleo.matricula m ON m.matricula = v.matricula
        JOIN nucleo.pessoa p ON p.id = v.pessoa_id
        WHERE ($4::uuid IS NULL OR (v.matricula, v.numero_vinculo) >
            (SELECT c.matricula, c.numero_vinculo FROM nucleo.vinculo c WHERE c.id = $4::uuid))
          AND (($1::text IS NOT NULL AND p.nome_busca LIKE $1 ESCAPE '#')
            OR ($2::text IS NOT NULL AND (v.matricula = $2 OR m.matricula_2 = $2))
            OR ($3::bytea IS NOT NULL AND p.cpf_hash = $3))
        ORDER BY v.matricula, v.numero_vinculo LIMIT $5
      `,
        [padraoNome, matricula, cpfHash, consulta.cursor ?? null, consulta.limite + 1],
      );
      await auditarConsultaFuncional(cliente, sessao, 'servidores_pesquisados', 'busca', null, null, ip);
      const itens = resultado.rows.slice(0, consulta.limite);
      return {
        itens: itens.map((linha) => ({
          pessoaId: linha.pessoa_id,
          vinculoId: linha.vinculo_id,
          nome: linha.nome,
          cpfMascarado: mascararCpf(this.cpf(linha.pessoa_id, linha.cpf_cifrado)),
          matricula: linha.matricula,
          numeroVinculo: linha.numero_vinculo,
          situacao: linha.situacao,
          cargo: linha.cargo_descricao,
          orgao: linha.orgao,
        })),
        proximoCursor: resultado.rows.length > consulta.limite ? itens[itens.length - 1].vinculo_id : null,
      };
    });
  }

  private async lerDetalhe(cliente: PoolClient, pessoaId: string): Promise<DetalheServidor> {
    const pessoas = await cliente.query<{ id: string; nome: string; cpf_cifrado: Buffer }>(
      'SELECT id::text, nome, cpf_cifrado FROM nucleo.pessoa WHERE id = $1',
      [pessoaId],
    );
    const pessoa = pessoas.rows[0];
    if (!pessoa) throw new NotFoundException('Pessoa não encontrada.');
    const matriculas = await cliente.query<{ matricula: string; matricula_2: string | null }>(
      'SELECT matricula, matricula_2 FROM nucleo.matricula WHERE pessoa_id = $1 ORDER BY matricula',
      [pessoaId],
    );
    const vinculos = await cliente.query<LinhaVinculo>(
      `
      SELECT ${COLUNAS_VINCULO} FROM nucleo.vinculo v JOIN nucleo.matricula m ON m.matricula = v.matricula
      WHERE v.pessoa_id = $1 ORDER BY v.matricula, v.numero_vinculo`,
      [pessoaId],
    );
    return detalheServidorSchema.parse({
      pessoa: { id: pessoa.id, nome: pessoa.nome, cpf: this.cpf(pessoa.id, pessoa.cpf_cifrado) },
      matriculas: matriculas.rows.map((m) => ({
        matricula: m.matricula,
        matricula2: m.matricula_2,
        vinculos: vinculos.rows
          .filter((v) => v.matricula === m.matricula)
          .map((v) => ({
            id: v.id,
            numeroVinculo: v.numero_vinculo,
            situacao: v.situacao,
            categoria: v.categoria,
            regimeJuridico: v.regime_juridico,
            tipoVinculo: v.tipo_vinculo,
            cargo: v.cargo_descricao,
            classe: v.classe,
            nivel: v.nivel,
            referencia: v.referencia,
            setor: v.setor,
            orgao: v.orgao,
            unidadeExercicio: v.unidade_exercicio,
            turno: v.turno,
            jornadaSemanal: v.jornada_semanal,
            admissao: v.data_admissao,
            desligamento: v.data_desligamento,
          })),
      })),
    });
  }

  /** Pessoa com suas matrículas e, em cada matrícula, seus vínculos. */
  async detalhar(sessao: SessaoAutenticada, ip: string, pessoaId: string): Promise<DetalheServidor> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
      const detalhe = await this.lerDetalhe(cliente, pessoaId);
      await auditarConsultaFuncional(cliente, sessao, 'servidor_consultado', 'pessoa', pessoaId, pessoaId, ip);
      return detalhe;
    });
  }

  /** Detalhe, dependentes e contagens para a ficha do servidor. */
  async ficha(sessao: SessaoAutenticada, ip: string, pessoaId: string): Promise<FichaServidor> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
      const detalhe = await this.lerDetalhe(cliente, pessoaId);
      const dependentes = await cliente.query<{
        seq: number;
        nome_cifrado: Buffer;
        cpf_dependente_cifrado: Buffer | null;
        parentesco: string;
        data_nascimento: string;
      }>(
        `
        SELECT seq, nome_cifrado, cpf_dependente_cifrado, parentesco, to_char(data_nascimento, 'YYYY-MM-DD') AS data_nascimento
        FROM nucleo.dependente WHERE pessoa_id = $1 ORDER BY seq`,
        [pessoaId],
      );
      const contagens = await cliente.query<{ vinculos: number; historico: number }>(
        `
        SELECT (SELECT count(*)::int FROM nucleo.vinculo WHERE pessoa_id = $1) AS vinculos,
          (SELECT count(*)::int FROM nucleo.historico_funcional h JOIN nucleo.vinculo v
            ON v.matricula = h.matricula AND v.numero_vinculo = h.numero_vinculo WHERE v.pessoa_id = $1) AS historico`,
        [pessoaId],
      );
      await auditarConsultaFuncional(cliente, sessao, 'ficha_servidor_consultada', 'pessoa', pessoaId, pessoaId, ip);
      return fichaServidorSchema.parse({
        ...detalhe,
        dependentes: dependentes.rows.map((d) => {
          const registroId = `${pessoaId}/${d.seq}`;
          return {
            seq: d.seq,
            parentesco: d.parentesco,
            dataNascimento: d.data_nascimento,
            nome: decifrarTexto(this.protetor, registroId, 'dependente', 'nome_cifrado', d.nome_cifrado) ?? '',
            cpf: decifrarTexto(
              this.protetor,
              registroId,
              'dependente',
              'cpf_dependente_cifrado',
              d.cpf_dependente_cifrado,
            ),
          };
        }),
        totalVinculos: contagens.rows[0].vinculos,
        totalHistoricoFuncional: contagens.rows[0].historico,
      });
    });
  }

  /** Dados da fonte de um vínculo e uma página de históricos ou dependentes. */
  async referencia(
    sessao: SessaoAutenticada,
    ip: string,
    pessoaId: string,
    consulta: ReferenciaServidorQuery,
  ): Promise<ReferenciaServidor> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_pessoa'));
      const resultado = await cliente.query<{
        id: string;
        revisao_pessoa: string;
        revisao_vinculo: string;
        nome: string;
        data_nascimento: string;
        rg_orgao_emissor: string | null;
        rg_data_expedicao: string | null;
        matricula: string;
        numero_vinculo: number;
        situacao: string;
        regime_juridico: string;
        cargo_descricao: string;
        classe: string | null;
        nivel: string | null;
        referencia: string | null;
        setor: string | null;
        codigo_orgao: string | null;
        orgao: string | null;
        data_admissao: string;
        data_desligamento: string | null;
        end_bairro: string | null;
        end_cidade: string | null;
        end_uf: string | null;
        cpf_cifrado: Buffer;
        nome_mae_cifrado: Buffer | null;
        nome_pai_cifrado: Buffer | null;
        pis_pasep_cifrado: Buffer | null;
        rg_numero_cifrado: Buffer | null;
        titulo_eleitor_cifrado: Buffer | null;
        end_logradouro_cifrado: Buffer | null;
        end_numero_cifrado: Buffer | null;
        end_cep_cifrado: Buffer | null;
      }>(
        `SELECT p.id::text, p.revisao_fonte::text AS revisao_pessoa, v.revisao_fonte::text AS revisao_vinculo, p.nome,
          to_char(p.data_nascimento, 'YYYY-MM-DD') AS data_nascimento, p.rg_orgao_emissor,
          to_char(p.rg_data_expedicao, 'YYYY-MM-DD') AS rg_data_expedicao, p.end_bairro, p.end_cidade, p.end_uf,
          p.cpf_cifrado, p.nome_mae_cifrado, p.nome_pai_cifrado, p.pis_pasep_cifrado, p.rg_numero_cifrado,
          p.titulo_eleitor_cifrado, p.end_logradouro_cifrado, p.end_numero_cifrado, p.end_cep_cifrado,
          v.matricula, v.numero_vinculo, v.situacao, v.regime_juridico, v.cargo_descricao, v.classe, v.nivel, v.referencia,
          v.setor, v.codigo_orgao, v.orgao, to_char(v.data_admissao, 'YYYY-MM-DD') AS data_admissao,
          to_char(v.data_desligamento, 'YYYY-MM-DD') AS data_desligamento
        FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id WHERE p.id = $1 AND v.id = $2`,
        [pessoaId, consulta.vinculoId],
      );
      const p = resultado.rows[0];
      if (!p) throw new NotFoundException('Vínculo não encontrado para esta pessoa.');
      const texto = (campo: keyof typeof p & `${string}_cifrado`) =>
        decifrarTexto(this.protetor, p.id, 'pessoa', campo, p[campo] as Buffer | null);
      const endereco = enderecoDe({
        logradouro: texto('end_logradouro_cifrado'),
        numero: texto('end_numero_cifrado'),
        bairro: p.end_bairro,
        cidade: p.end_cidade,
        uf: p.end_uf,
        cep: texto('end_cep_cifrado'),
      });
      const cadastro: ReferenciaServidor['cadastro'] = {
        nome: p.nome,
        cpf: this.cpf(p.id, p.cpf_cifrado),
        nascimento: p.data_nascimento,
        nomeMae: texto('nome_mae_cifrado'),
        nomePai: texto('nome_pai_cifrado'),
        pisPasep: texto('pis_pasep_cifrado'),
        rgNumero: texto('rg_numero_cifrado'),
        rgOrgao: p.rg_orgao_emissor,
        rgExpedicao: p.rg_data_expedicao,
        tituloEleitor: texto('titulo_eleitor_cifrado'),
        endereco,
        matricula: p.matricula,
        numeroVinculo: p.numero_vinculo,
        situacao: p.situacao,
        regimeJuridico: p.regime_juridico,
        cargo: p.cargo_descricao,
        classe: p.classe,
        nivel: p.nivel,
        referencia: p.referencia,
        setor: p.setor,
        orgaoCodigo: p.codigo_orgao,
        orgao: p.orgao,
        admissao: p.data_admissao,
        desligamento: p.data_desligamento,
      };
      const pessoa: ReferenciaServidor['pessoa'] = {
        Nome: p.nome,
        CPF: cadastro.cpf,
        Nascimento: p.data_nascimento,
        Mãe: cadastro.nomeMae,
        Pai: cadastro.nomePai,
        'PIS/PASEP': cadastro.pisPasep,
        RG: cadastro.rgNumero,
        'Órgão expedidor': p.rg_orgao_emissor,
        'Expedição RG': p.rg_data_expedicao,
        'Título de eleitor': cadastro.tituloEleitor,
        Endereço: endereco,
      };
      const { registros, proximoCursor } =
        consulta.tipo === 'dependentes'
          ? await this.dependentes(cliente, pessoaId, consulta)
          : await this.historico(cliente, consulta.tipo, p.matricula, p.numero_vinculo, consulta);
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'referencias_consultadas',
        consulta.tipo,
        consulta.vinculoId,
        pessoaId,
        ip,
      );
      return {
        pessoaId: p.id,
        vinculoId: consulta.vinculoId,
        revisaoPessoa: p.revisao_pessoa,
        revisaoVinculo: p.revisao_vinculo,
        cadastro,
        pessoa,
        registros,
        proximoCursor,
      };
    });
  }

  /** Linha do tempo do vínculo, ordenada por data de início (e id). */
  private async historico(
    cliente: PoolClient,
    tabela: 'historico_funcional' | 'historico_financeiro',
    matricula: string,
    numero: number,
    consulta: ReferenciaServidorQuery,
  ) {
    const definicao = HISTORICOS[tabela];
    const colunas = definicao.campos.map((campo) => `${campo}::text AS ${campo}`).concat([...definicao.cifrados]);
    const resultado = await cliente.query<Record<string, string | Buffer | null>>(
      `
      SELECT id::text, ${colunas.join(', ')} FROM nucleo.${tabela} h
      WHERE matricula = $1 AND numero_vinculo = $2 AND ($3::text IS NULL OR tipo = $3)
        AND ($4::int8 IS NULL OR (data_inicio, id) > (SELECT c.data_inicio, c.id FROM nucleo.${tabela} c WHERE c.id = $4::int8))
      ORDER BY data_inicio, id LIMIT $5`,
      [matricula, numero, consulta.tipoRegistro ?? null, consulta.cursor ?? null, consulta.limite + 1],
    );
    const registros = resultado.rows.slice(0, consulta.limite).map((registro) => {
      const id = String(registro.id);
      const campos: Record<string, string | null> = {};
      for (const campo of definicao.campos) campos[campo] = (registro[campo] as string | null) ?? null;
      for (const campo of definicao.cifrados) {
        campos[campo.replace(/_cifrad[oa]$/, '')] = decifrarTexto(
          this.protetor,
          id,
          tabela,
          campo,
          registro[campo] as Buffer | null,
        );
      }
      return { id, campos };
    });
    return {
      registros,
      proximoCursor: resultado.rows.length > consulta.limite ? registros[registros.length - 1].id : null,
    };
  }

  private async dependentes(cliente: PoolClient, pessoaId: string, consulta: ReferenciaServidorQuery) {
    const resultado = await cliente.query<{
      seq: number;
      nome_cifrado: Buffer;
      cpf_dependente_cifrado: Buffer | null;
      parentesco: string;
      data_nascimento: string;
    }>(
      `
      SELECT seq, nome_cifrado, cpf_dependente_cifrado, parentesco, to_char(data_nascimento, 'YYYY-MM-DD') AS data_nascimento
      FROM nucleo.dependente WHERE pessoa_id = $1 AND ($2::int IS NULL OR seq > $2::int) ORDER BY seq LIMIT $3`,
      [pessoaId, consulta.cursor ?? null, consulta.limite + 1],
    );
    const registros = resultado.rows.slice(0, consulta.limite).map((d) => {
      const registroId = `${pessoaId}/${d.seq}`;
      return {
        id: String(d.seq),
        campos: {
          nome: decifrarTexto(this.protetor, registroId, 'dependente', 'nome_cifrado', d.nome_cifrado),
          cpf: decifrarTexto(
            this.protetor,
            registroId,
            'dependente',
            'cpf_dependente_cifrado',
            d.cpf_dependente_cifrado,
          ),
          parentesco: d.parentesco,
          data_nascimento: d.data_nascimento,
        },
      };
    });
    return {
      registros,
      proximoCursor: resultado.rows.length > consulta.limite ? registros[registros.length - 1].id : null,
    };
  }

  async documentos(
    sessao: SessaoAutenticada,
    ip: string,
    pessoaId: string,
    limite: number,
    cursor?: string,
  ): Promise<DocumentosServidor> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const pessoa = await cliente.query('SELECT id FROM nucleo.pessoa WHERE id = $1', [pessoaId]);
      if (!pessoa.rowCount) throw new NotFoundException('Pessoa não encontrada.');
      const consulta = await cliente.query<{
        id: string;
        vinculo_id: string;
        matricula: string;
        numero_vinculo: number;
        tipo: DocumentosServidor['itens'][number]['tipo'];
        situacao: DocumentosServidor['itens'][number]['situacao'];
        atualizado_em: Date;
        numero: string | null;
        emissao_id: string | null;
        abrivel: boolean;
        falha_pdf: DocumentosServidor['itens'][number]['falhaPdf'];
      }>(
        `
        WITH pagina AS (
        SELECT d.id, d.vinculo_id, v.matricula, v.numero_vinculo, d.tipo, d.atualizado_em, d.status, d.criado_por, d.revisao,
          CASE WHEN d.status = 'rascunho' AND EXISTS (
            SELECT 1 FROM documentos.encaminhamento_dof x WHERE x.documento_id = d.id AND x.recolhido_em IS NULL
          ) THEN 'encaminhado' ELSE d.status END AS situacao,
          e.numero_formatado AS numero, e.id AS emissao_id
        FROM documentos.documento d
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        LEFT JOIN documentos.emissao e ON e.documento_id = d.id
        WHERE d.pessoa_id = $1 AND ($2::uuid IS NULL OR d.id > $2)
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND (
            d.status = 'rascunho'
            OR (d.status = 'conferido' AND (d.criado_por = $3 OR $4::boolean
              OR (d.tipo <> 'DOF' AND $5::boolean)
              OR EXISTS (SELECT 1 FROM documentos.encaminhamento_dof x
                JOIN seguranca.usuario u ON u.id = x.destinatario_id
                WHERE x.documento_id = d.id AND x.destinatario_id = $3 AND x.recolhido_em IS NULL
                  AND u.ativo AND u.papel IN ('coordenador', 'admin'))))
            OR (d.status IN ('emitido', 'cancelado') AND e.id IS NOT NULL
              AND EXISTS (SELECT 1 FROM documentos.emissao_aprovacao a WHERE a.emissao_id = e.id)
              AND (d.criado_por = $3 OR e.emitido_por = $3 OR $5::boolean))
          )
        ORDER BY d.id LIMIT $6
        )
        -- Fatia 5 (revisão): só nos itens da página, se a sessão abre o item e a falha do PDF da emissão.
        -- abrivel do não emitido = a mesma visibilidade de GET /documentos/lista (lista-documentos.ts, visiveis),
        -- pela aba em que o item cai; assim a ficha só oferece abrir o que a lista desta sessão mostra.
        SELECT pagina.id, pagina.vinculo_id, pagina.matricula, pagina.numero_vinculo, pagina.tipo, pagina.atualizado_em,
          pagina.situacao, pagina.numero, pagina.emissao_id,
          CASE
            WHEN pagina.status IN ('emitido', 'cancelado') THEN pagina.emissao_id IS NOT NULL
            WHEN pagina.status = 'conferido' AND pagina.tipo <> 'DOF' THEN pagina.criado_por = $3 OR $4::boolean OR $7::boolean
            WHEN pagina.status = 'conferido' THEN c.conferido_em IS NOT NULL AND (pagina.criado_por = $3 OR $4::boolean
              OR (enc.destinatario_id = $3 AND $7::boolean)
              OR ($7::boolean AND c.conferido_por = pagina.criado_por AND enc.destinatario_id IS NULL))
            WHEN enc.documento_id IS NOT NULL THEN pagina.criado_por = $3 OR $4::boolean OR (enc.destinatario_id = $3 AND $7::boolean)
            WHEN EXISTS (SELECT 1 FROM documentos.encaminhamento_dof x WHERE x.documento_id = pagina.id
                AND x.recolhido_em IS NOT NULL AND x.recolhido_por <> x.encaminhado_por AND x.recolhido_em >= pagina.atualizado_em)
              OR EXISTS (SELECT 1 FROM documentos.devolucao_conferido_dof x WHERE x.documento_id = pagina.id
                AND x.devolvido_em >= pagina.atualizado_em)
              OR EXISTS (SELECT 1 FROM documentos.devolucao_conferido_dtc x WHERE x.documento_id = pagina.id
                AND x.devolvido_em >= pagina.atualizado_em)
              THEN pagina.criado_por = $3 OR $4::boolean
            ELSE pagina.criado_por = $3 OR $4::boolean OR $7::boolean
          END AS abrivel,
          CASE WHEN j.status = 'falhou' THEN CASE WHEN j.erro_sanitizado IS NOT NULL AND j.tentativas >= $8
            THEN 'persistente' ELSE 'nova_tentativa' END END AS falha_pdf
        FROM pagina
        LEFT JOIN documentos.encaminhamento_dof enc ON enc.documento_id = pagina.id AND enc.recolhido_em IS NULL
        LEFT JOIN documentos.conferencia_dof c ON c.documento_id = pagina.id AND pagina.tipo = 'DOF'
          AND c.revisao_documento = pagina.revisao
        LEFT JOIN documentos.job_pdf j ON j.emissao_id = pagina.emissao_id
        ORDER BY pagina.id
      `,
        [
          pessoaId,
          cursor ?? null,
          sessao.usuario.id,
          sessao.usuario.papel === 'admin',
          perfilPermiteAcao(sessao.usuario.papel, 'historico_terceiros'),
          limite + 1,
          sessao.usuario.papel === 'coordenador',
          MAXIMO_TENTATIVAS_PDF,
        ],
      );
      await auditarConsultaFuncional(
        cliente,
        sessao,
        'documentos_servidor_consultados',
        'pessoa',
        pessoaId,
        pessoaId,
        ip,
      );
      return documentosServidorSchema.parse({
        itens: consulta.rows.slice(0, limite).map((linha) => ({
          id: linha.id,
          vinculoId: linha.vinculo_id,
          matricula: linha.matricula,
          numeroVinculo: linha.numero_vinculo,
          tipo: linha.tipo,
          situacao: linha.situacao,
          atualizadoEm: linha.atualizado_em.toISOString(),
          numero: linha.numero,
          emissaoId: linha.emissao_id,
          abrivel: linha.abrivel,
          falhaPdf: linha.falha_pdf,
        })),
        proximoCursor: consulta.rows.length > limite ? consulta.rows[limite - 1].id : null,
      });
    });
  }
}
