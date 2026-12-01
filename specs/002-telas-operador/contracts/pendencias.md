# Contrato: pendências do Início e "Continuar de onde parei" (US5, FR-003, FR-023, FR-024)

Base: `/api/v1`. Decisões em [research.md](../research.md) R8 e R11.

## 1. `GET /pendencias` — novo (fatia 8)

- **Permissão**: `consultar_documentos` (todos). Sem parâmetros.
- **Resposta 200** (`pendenciasSchema`, novo em `packages/contratos/src/pendencias.ts`):

```text
const contagem = z.strictObject({
  DOF: z.number().int().nonnegative(),
  DTC: z.number().int().nonnegative(),
  unicoDocumentoId: z.uuid().nullable(),   // preenchido só quando DOF + DTC = 1
  tiposDtc: z.array(tipoDtcSchema).max(3), // tipos das DTCs contadas, sem repetir; vazio só quando DTC = 0
});

z.strictObject({
  meusRascunhos: contagem.nullable(),
  devolvidasAMim: contagem.nullable(),
  encaminhadasPorMim: contagem.nullable(),
  aguardandoMinhaConferencia: contagem.nullable(),  // só quem tem receber_encaminhamento
  prontasParaEmitir: contagem.nullable(),           // só quem tem emitir
  prontasComDadosAlterados: contagem.nullable(),    // idem; inelegíveis, com motivo na lista
  modeloAprovado: z.strictObject({
    DOF: z.boolean(), DTC_IPAM: z.boolean(), DTC_COMISSIONADO: z.boolean(), DTC_INSS: z.boolean(),
  }),
})
```

- **Definições** (mesma classificação de `GET /documentos/lista`, extraída do CTE
  `classificados` de `lista-documentos.ts`):

| Campo | Regra |
| --- | --- |
| `meusRascunhos` | `criado_por` = sessão, classificação `rascunhos` |
| `devolvidasAMim` | `criado_por` = sessão, classificação `devolvidas` |
| `encaminhadasPorMim` | encaminhamento ativo com `encaminhado_por` = sessão (DTC = 0 até B2) |
| `aguardandoMinhaConferencia` | encaminhamento ativo com `destinatario_id` = sessão |
| `prontasParaEmitir` | status `conferido`, fonte inalterada, no escopo de emissão da sessão (coordenador: os conferidos visíveis a ele; analista com B1: os próprios) |
| `prontasComDadosAlterados` | como acima, com a fonte alterada depois da conferência |

- **Admin**: todos os campos de fila vêm `null`; o painel usa a seção 3.
- **Aviso do modelo (FR-018)**: o cartão cita como "Emissão indisponível" só os tipos que ele conta de fato
  (`DOF > 0` ou o tipo em `tiposDtc`) cujo `modeloAprovado` é falso (revisão da fatia 8).
- **Atualização**: ao entrar, ao focar a janela e no evento `sisdoc:alteracao`. Sem polling. O foco que só
  foi a um quadro da própria página (a prévia) e voltou não relê. Releitura que falha com números na tela
  mantém os cartões com um aviso de que podem estar desatualizados.
- **Auditoria**: nenhuma (só números e identificadores, P7).
- **Erros**: 401 sem sessão.

## 2. `GET /recentes` — novo (fatia 8)

- **Permissão**: `consultar_documentos`.
- **Consulta**: até 5 parâmetros `item`, cada um `s:{pessoaId}[:{vinculoId}]`, `d:{documentoId}`
  (DOF) ou `t:{documentoId}` (DTC). Só identificadores.
- **Resposta 200**:

```text
z.strictObject({
  itens: z.array(z.strictObject({
    item: z.string(),                    // eco do parâmetro
    rotulo: z.string(),                  // "Nome do servidor · matrícula 15-1" ou "DOF em rascunho · Nome"
    situacao: z.string().nullable(),
  })).max(5),
  descartados: z.array(z.string()).max(5), // itens sem acesso ou inexistentes
})
```

- O navegador guarda só `{ t, id, v?, em }` em `localStorage` (`sisdoc:recentes:{usuarioId}`);
  o nome existe só na resposta, nunca no armazenamento.
- **Auditoria**: `recentes_consultados`, uma linha por pessoa resolvida (com `pessoa_id`),
  só na carga do Início.

## 3. `GET /admin/painel` — novo (fatia 8)

- **Permissão**: `administrar_importacao` (admin).
- **Resposta 200** (`painelAdminSchema`, novo):

```text
z.strictObject({
  ultimaCarga: z.strictObject({ id: z.uuid(), canal: z.enum(['arquivo', 'api']), em: z.iso.datetime(),
    situacao: z.string(), ocorrencias: z.number().int().nonnegative() }).nullable(),
  atualizacaoAutomatica: z.strictObject({ configurada: z.boolean(), proximaEm: z.iso.datetime().nullable(),
    situacao: z.string() }),
  usuariosBloqueados: z.number().int().nonnegative(),     // seguranca.usuario.bloqueado_ate > now()
  exclusoes: z.strictObject({ pendentes: z.number().int().nonnegative(), comFalha: z.number().int().nonnegative() }),
})
```

- **Fonte**: `importacao.carga` e `carga_ocorrencia`, `importacao.pull_estado`
  (`proximo_previsto_em`, `suspenso_ate`, `ultimo_resultado`), `seguranca.usuario`
  (`bloqueado_ate`) e `documentos.exclusao_documento` (colunas existentes). "Com falha" =
  `status = 'pendente' AND erro_sanitizado IS NOT NULL`; não existe status de falha gravado.
  `configurada` vem da configuração do serviço, não do banco. Só contagens e datas, sem dado
  pessoal.
- **Auditoria**: nenhuma (P7).

## 4. `GET /notificacoes/declaracoes` — mantido e substituído

Continua por compatibilidade (`tests/dtc.test.ts:1009`), mas a web não o usa. Para o admin,
passa a devolver zero nas filas (D1).
