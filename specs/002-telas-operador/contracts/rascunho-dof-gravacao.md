# Contrato: criação sem motivo e gravação única da DOF (D4, FR-010, FR-011, SC-001)

Base: `/api/v1`. Decisões em [research.md](../research.md) R5 e R13.

## 1. `POST /documentos` (criar DOF) — alterado (fatia 2)

- **Permissão**: `criar_rascunho` (analista, coordenador).
- **Corpo** (`criarRascunhoDofSchema`, `packages/contratos/src/rascunho-dof.ts:110-114`):

```text
z.strictObject({
  calculo: solicitarCalculoDofSchema,
  admissaoEsperada: dataFuncionalSchema,
  motivo: motivoSchema.optional(),          // dispensado no 1º salvamento; se vier, é gravado
  blocos: blocosDofSchema.optional(),       // novo: assistente grava tudo de uma vez
  processo: numeroProcessoSchema.nullable().optional(),  // novo
})
```

- **Registro**: `ajuste_campo` de cada campo gravado, com o motivo informado ou, sem ele, o
  texto fixo cifrado "Criação do rascunho de DOF."; quem e quando ficam em
  `ajuste_campo.usuario_id/em`; auditoria `rascunho_criado` (atual, `rascunhos.ts:525`). O
  "primeiro salvamento" é decidido pelo servidor (é a criação, sempre do próprio autor), nunca
  por uma marca enviada pelo cliente.
- **Resposta 201**: como hoje (`documentoId`, `revisao` = 1).
- `atualizarRascunhoDofSchema` passa a declarar `motivo: motivoSchema` obrigatório, em vez de
  herdá-lo por `.extend` de `criarRascunhoDofSchema`.

## 2. `PATCH /documentos/:id/completo` — novo (fatia 10)

- **Permissão**: `editar_rascunho` (analista, coordenador). Escopo de linha atual (autor ou
  rascunho compartilhado); admin → 403.
- **Corpo** (`salvarRascunhoDofSchema`, novo):

```text
z.strictObject({
  revisao: revisaoSchema,
  motivo: motivoSchema,                     // obrigatório: não é o 1º salvamento
  calculo: solicitarCalculoDofSchema.optional(),
  admissaoEsperada: dataFuncionalSchema.optional(),
  anosRemovidosConfirmados: z.array(ano).optional(),
  blocos: blocosDofSchema.optional(),
  processo: numeroProcessoSchema.nullable().optional(),
  confirmarRemocaoProcesso: z.boolean().optional(),
}).refine(ao menos uma seção presente)
  .refine(calculo e admissaoEsperada juntos)
  .refine(processo === null ⇔ confirmarRemocaoProcesso === true)
```

- **Semântica**: uma transação; trava o documento; confere a revisão; aplica só as seções que
  mudaram; um único `revisao + 1`; um `ajuste_campo` por campo alterado, todos com o mesmo
  motivo; a confirmação do início só é zerada se o cálculo mudar.
- **Resposta 200**: `{ documentoId, revisao, salvoEm, secoesAlteradas: ('calculo'|'blocos'|'processo')[] }`.
- **Erros**: 400 com a mensagem de validação; 409 "Nenhuma alteração foi identificada no rascunho." (frase atual, `rascunhos.ts:581`), só
  quando nenhuma seção mudou; 409 de revisão divergente e de documento encaminhado, com as
  mensagens atuais (o conflito é avisado, nunca sobrescrito em silêncio); 404 fora do escopo.
- **Auditoria**: `rascunho_salvo`, com `detalhes.secoes`.

## 3. Rotas mantidas por compatibilidade

`PATCH /documentos/:id`, `/blocos` e `/processo` continuam e deixam de ser usadas pelo
assistente. `tests/blocos-dof.test.ts`, `tests/processo.test.ts` e
`tests/confirmacao-inicio-dof.test.ts` continuam válidos.

## 4. Gestos compostos da etapa Concluir (web)

| Gesto | Chamadas |
| --- | --- |
| Salvar (botão ou Ctrl+S) | `POST /documentos` (1º salvamento) ou `PATCH /documentos/:id/completo` |
| Salvar e encaminhar | salvar, se houver alteração → `POST /documentos/:id/encaminhar` com a revisão devolvida |
| Emitir agora (com B1 para o analista) | salvar, se houver alteração → `GET /documentos/:id/preconferencia` → `POST /documentos/:id/emitir` (emissão direta) |

Se a segunda chamada falhar, o rascunho fica salvo e a tela diz o que falta ("Rascunho salvo;
o encaminhamento não foi feito: …"). Nada é desfeito em silêncio.
