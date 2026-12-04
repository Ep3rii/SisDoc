# Contrato: listas de documentos, filas e elegibilidade (FR-015, FR-017, FR-018, FR-035)

Base: `/api/v1`. Altera de forma compatível `GET /documentos/lista`
(`apps/api/src/documentos/lista-documentos.ts`, contrato
`packages/contratos/src/lista-documentos.ts`) e `GET /dtc`.

## 1. `GET /documentos/lista` — campos novos por item

Consulta sem mudança (`consultaListaDocumentosSchema`). Cada item de `listaDocumentosSchema`
ganha:

```text
encaminhamento: z.strictObject({
  destinatarioNome: z.string(),
  encaminhadoEm: z.iso.datetime(),
}).nullable(),
devolucao: z.strictObject({
  devolvidoPorNome: z.string(),
  devolvidoEm: z.iso.datetime(),
}).nullable(),                         // sem o motivo (lido sob demanda)
conferencia: z.strictObject({
  conferidoPorNome: z.string(),
  conferidoEm: z.iso.datetime(),
  peloAutor: z.boolean(),
}).nullable(),
acoes: z.strictObject({
  editar: z.boolean(),
  conferir: z.boolean(),
  devolver: z.boolean(),
  emitir: z.boolean(),
  retirarEncaminhamento: z.boolean(),
}),
emissao: z.strictObject({
  elegivel: z.boolean(),
  motivo: z.enum(['dados_mudaram', 'modelo_sem_aprovacao', 'encaminhamento_aberto', 'pendencias']).nullable(),
}).nullable(),                         // só em itens 'conferida' ou de quem pode emitir
```

- `acoes.*` = matriz (`perfilPermiteAcao`) **e** regra de linha
  ([permissoes-e-emissao.md](permissoes-e-emissao.md), seção 2). Para o admin, todas `false`
  e `somenteLeitura = true`.
- `emissao.motivo` alimenta o selo visível ("Dados mudaram: devolver", "Emissão indisponível:
  modelo aguardando aprovação"). Os inelegíveis continuam na lista (FR-017).
- `contagens` continuam de visibilidade, como hoje. Os cartões do Início usam
  [pendencias.md](pendencias.md), não estas contagens.
- O campo `conferenciaDof`, mantido por compatibilidade, saiu na fatia 11 (T169): quem conferiu e a
  elegibilidade vêm só de `conferencia` e `emissao`.

## 2. `GET /dtc` — mesmos campos

`itens` de `GET /dtc` (`dtcs.ts:188-215`) ganham `devolucao`, `conferencia`, `acoes` e
`emissao` com a mesma forma. Com B2, também `encaminhamento`.

## 3. Fila de emissão (fatia 11)

Sem endpoint novo: a fila percorre, um a um, os documentos selecionados com
`GET /documentos/:id/previa-conferida` (ou a prévia da DTC) e `POST .../emitir`, cada um com
a sua `Idempotency-Key` e a sua confirmação "Revisei e autorizo". A seleção fica no navegador
só como lista de UUIDs ([rotas-web.md](rotas-web.md)). Interrompida a fila, o que foi emitido
continua emitido; o resumo é refeito pelas listas.
