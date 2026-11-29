# Contrato: matriz de permissões, conferência e emissão (D1, D3, FR-015, FR-015a, FR-015b)

Base: `/api/v1`. Sessão por cookie e CSRF, como hoje. As respostas de erro seguem o formato
atual da API (`{ statusCode, message }`). Decisões em [research.md](../research.md) R1, R2,
R3 e R14.

## 1. Matriz (fonte única)

- Arquivo novo `packages/contratos/src/permissoes.ts` com `matrizPermissoes`, `Acao`,
  `ACOES`, `papeisPermitidos(acao)` e `perfilPermiteAcao(papel, acao)`.
- `apps/api/src/seguranca/permissoes.ts` passa a reexportar desse arquivo. A web
  (`apps/web/src/aplicacao/app.tsx:191-194`, `documentos/lista-documentos.tsx:52, 133, 146,
  181, 214, 221`, `dtc/documento.tsx:62, 102`, `dof/conferidos-dof.tsx:14, 149`) e as fixtures
  (`tests/visual/fixtures.ts:167-169`) deixam de fixar papéis no código.
- Valores por fatia:

| Ação | Fatia 2 | Fatia 3 (com B1) |
| --- | --- | --- |
| `editar_rascunho` | analista, coordenador | igual |
| `receber_encaminhamento` | coordenador | igual |
| `conferir` | analista, coordenador | igual |
| `emitir` | coordenador | analista, coordenador |
| `cancelar_rascunho` | analista, coordenador | igual |

As demais ações não mudam (ver [data-model.md](../data-model.md), seção 3). Na matriz, o
analista tem `conferir` para conferir o próprio documento, DOF e DTC (decisão do responsável
de 27/11/2026); a restrição ao próprio documento é a regra de linha da seção 2.

## 2. Regra de escopo em nível de linha (serviço)

| Operação | analista | coordenador | admin |
| --- | --- | --- | --- |
| Ler documento | como hoje (próprio e rascunho compartilhado) | como hoje | todos, só leitura |
| Editar rascunho | próprio ou compartilhado, como hoje | idem | **não** (403) |
| Conferir | só o próprio documento, DOF e DTC (a emissão mostra "Conferida pelo autor"); documento de outro autor → 404 (R14) | o próprio, o encaminhado a ele, DTC de qualquer autor | **não** (403) |
| Devolver encaminhado / conferido | não | destinatário; DOF conferida própria ou encaminhada a ele; DTC conferida de qualquer autor | **não** (403) |
| Encaminhar / retirar | autor | autor | **não** (403) |
| Emitir | só o próprio, conferido por ele, por um coordenador ou direto (fatia 3) | o próprio; o encaminhado a ele; conferidos visíveis (inclui DOF conferida pelo autor sem encaminhamento, R14) | **não** (403) |
| Cancelar emissão / excluir | não | não | sim (sem mudança) |

`linha()` de `consulta-dof.ts` e `consulta-dtc.ts` separa leitura de alteração: com
`bloquear: 'alteracao'`, o admin não tem acesso de terceiros. Saem os bypasses do admin de
`rascunhos.ts:136, 179, 761, 790, 812-813, 912`, `lista-documentos.ts:65, 80` e
`interacoes.ts:37, 55` (ver [research.md](../research.md) R1).

**Erros**: ação fora da matriz → 403 "Seu perfil não permite esta ação." (guarda
`@ExigirAcao`, como hoje); documento fora do escopo de linha → 404 "Documento não
encontrado." (como hoje, para não revelar a existência).

## 3. `POST /documentos/:id/emitir` (DOF) — alterado

- **Permissão**: `emitir`. Escopo da seção 2.
- **Cabeçalho**: `Idempotency-Key` (16 a 200 caracteres), como hoje.
- **Corpo** (`emitirDofSchema`, `packages/contratos/src/emissao.ts:15-18`):

```text
z.strictObject({
  revisao: revisaoSchema,
  provaFonte: provaFonteDofSchema,
  // novos, exigidos só quando o documento está em 'rascunho' (emissão direta):
  provaRelatorio: provaFonteDofSchema.optional(),
  revisaoConfirmada: z.literal(true).optional(),
})
```

- **Estados aceitos**:
  - `conferido`: como hoje;
  - `rascunho` (emissão direta, R2): exige `provaRelatorio` (a mesma da pré-conferência,
    `GET /documentos/:id/preconferencia`) e `revisaoConfirmada: true`. Numa transação: grava
    `conferencia_dof` com `conferido_por` = emitente, passa a `conferido`, grava `emissao` e
    `emissao_aprovacao`, passa a `emitido`.
- **Resposta 200**: `situacaoEmissaoSchema` ampliado (seção 6). Repetir a mesma chave devolve
  a mesma emissão (idempotência atual).
- **Erros novos ou alterados**:
  - 400 "Revise a prévia e confirme antes de emitir." (rascunho sem `provaRelatorio` ou sem
    `revisaoConfirmada`);
  - 409 "Retire o encaminhamento antes de emitir." (autor emitindo direto com encaminhamento
    aberto, P6);
  - 409 de revisão divergente (mensagem atual);
  - 409 de modelo sem aprovação formal (regra atual; a tela já avisa antes, FR-018);
  - 403 para o admin (antes, 409 sem aprovação ou sucesso).
- **Auditoria**: `dof_emitida` (código atual, `emissao-dof.ts:214`), com `detalhes.direta` =
  `true` na emissão direta, como rastro. A indicação da conferência não vai para a auditoria
  nem é gravada: é derivada na leitura (seção 6).

## 4. `POST /dtc/:id/emitir` (DTC) — alterado

- Igual à seção 3, com `emitirDtcSchema` (`packages/contratos/src/dtc.ts:299-302`) ganhando
  `revisaoConfirmada: z.literal(true).optional()`. Na emissão direta, a conferência roda com
  a `provaFonte` e o `registrarAjustes` que o `POST /dtc/:id/conferir` usa hoje
  (`dtcs.ts:363-404`).
- Erros e auditoria equivalentes (`dtc_emitida`, com `detalhes.direta`).

## 5. Conferir e devolver — alterados só no escopo

| Rota | Ação | Mudança |
| --- | --- | --- |
| `POST /documentos/:id/conferir` | `conferir` | admin → 403; analista autor continua aceito (201, código atual da rota); analista que não é o autor → 404 "Rascunho não encontrado para conferência." (R14) |
| `POST /dtc/:id/conferir` | `conferir` | admin → 403; analista autor aceito (200, código atual da rota); analista que não é o autor → 404 |
| `POST /documentos/:id/devolver-conferido` | `receber_encaminhamento` | admin → 403 |
| `POST /documentos/:id/devolver` | `receber_encaminhamento` | admin → 403 |
| `POST /dtc/:id/devolver` | `receber_encaminhamento` | admin → 403 |
| `POST /documentos/:id/encaminhar`, `/recolher` | `editar_rascunho` | admin → 403 |
| `GET /documentos/encaminhados` | `receber_encaminhamento` | admin → 403 |
| `GET /documentos/conferidos` | `conferir` | admin → 403; coordenador vê também DOF conferida pelo autor sem encaminhamento (R14) |
| `GET /documentos/coordenadores` | `editar_rascunho` | admin → 403 |
| `PATCH /documentos/:id`, `/blocos`, `/processo`, `POST /confirmar-inicio`, `PATCH /dtc/:id` | `editar_rascunho` | admin → 403. Confirmações de início antigas feitas por admin continuam legíveis (`consulta-dof.ts:118`) |

Sem mudança: `POST /documentos/:id/cancelar`, `POST /admin/documentos/:id/excluir` (só admin),
`POST /documentos/:id/copia` e `POST /dtc/:id/copia` (`criar_rascunho`).

## 6. Leitura do registro de conferência

`situacaoEmissaoSchema` (`packages/contratos/src/emissao.ts:85-100`) ganha:

```text
autorNome: z.string(),
conferencia: z.enum(['autor', 'coordenador', 'sem_conferencia']),   // derivada na leitura
conferidoPorNome: z.string().nullable(),   // null em 'sem_conferencia'
conferidoEm: z.iso.datetime().nullable(),  // null em 'sem_conferencia'
```

O campo `houveConferencia` da versão anterior deste contrato sai (decisão do responsável de
27/11/2026: a conferência é mostrada literalmente, e a do próprio autor é válida).

Regra de `conferencia`, calculada na leitura ([research.md](../research.md) R2;
[data-model.md](../data-model.md) §2.4):

1. `conferido_por ≠ criado_por` → `coordenador` (inclui o coordenador destinatário que
   emite direto, P5);
2. senão, se a conferência foi gravada no mesmo ato da emissão (emissão direta) →
   `sem_conferencia`. "Mesmo ato" = `documento.conferido_em >= emissao.emitido_em`:
   `conferido_em` vem de `clock_timestamp()` e `emitido_em` de `now()`, o início da
   transação (`esquema.sql:1007, 1027, 1190`); uma conferência feita antes, em outra
   transação, tem sempre `conferido_em` menor;
3. senão → `autor` (o autor conferiu em ato próprio, antes da emissão).

Fonte: `documento.criado_por`, `documento.conferido_por`, `documento.conferido_em`,
`emissao.emitido_por` e `emissao.emitido_em`, com os nomes de `seguranca.usuario`. Nada disso
é gravado de novo (princípio III). A auditoria `detalhes.direta` é rastro, não fonte.

Os campos valem para `GET /emissoes/:id`, para a resposta de emitir e para os itens de
`GET /emissoes` ([emitidos-busca.md](emitidos-busca.md)). Texto na tela, ao lado da linha de
quem emitiu ("Emitida por {emitidoPorNome} em dd/mm/aaaa"):

- `coordenador`: "Conferida por {conferidoPorNome} em {dd/mm/aaaa}";
- `autor`: "Conferida pelo autor em {dd/mm/aaaa}" (absorve a P9);
- `sem_conferencia`: "Emitida sem conferência".

## 7. Snapshot da emissão

**Sem mudança.** `snapshotEmissaoDofSchema` e `snapshotEmissaoDtcSchema` já gravam
`assinaturas.autor`, `assinaturas.conferente` e `assinaturas.emitente`
(`packages/contratos/src/emissao.ts:71-75`, `packages/contratos/src/dtc.ts:337-341`). Na
emissão direta, `conferente` = emitente. O "quando" da conferência fica em
`documento.conferido_em` e `conferencia_dof/dtc`, que o banco já protege contra alteração
(`esquema.sql:698-700`, `:2525`, `:2553`). Os snapshots antigos continuam válidos sem
adaptação, e o PDF não muda (princípio V).

## 8. Dependência de banco (fatia 3)

A emissão pelo analista falha hoje no banco (`validar_emissao_aprovacao`,
`esquema.sql:756-758`, erro `23514`). A matriz da fatia 3 só entra junto com a
atualização do banco (B1, decidida em 27/11/2026) descrita em [bloqueio-banco.md](bloqueio-banco.md). Até lá, um analista
que chamasse `emitir` receberia 403 pela matriz, nunca o erro do banco.
