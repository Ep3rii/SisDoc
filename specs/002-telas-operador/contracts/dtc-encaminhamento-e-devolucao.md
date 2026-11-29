# Contrato: DTC com encaminhamento e motivo da última devolução (D3, FR-013, FR-021, SC-008)

Base: `/api/v1`. Decisões em [research.md](../research.md) R4 e R6.

## 1. `GET /dtc/:id/ultima-devolucao` — novo (fatia 5, sem banco)

- **Permissão**: `consultar_documentos` e regra de participante: a sessão é autor, quem
  devolveu, quem conferiu ou, com B2, quem encaminhou ou o destinatário. O admin não é
  participante (P4).
- **Resposta 200** (`ultimaDevolucaoDtcSchema`, novo em `packages/contratos/src/dtc.ts`, com a
  mesma forma de `ultimaDevolucaoDofSchema`, `rascunho-dof.ts:94-102`):

```text
z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  devolucao: z.strictObject({
    devolvidoPorNome: z.string().min(1),
    devolvidoEm: z.iso.datetime(),
    origem: z.enum(['conferida', 'encaminhada']),   // 'encaminhada' só com B2
    motivo: motivoSchema,
  }).nullable(),
})
```

- **Fonte**: a última linha, por data, entre `devolucao_conferido_dtc` e (com B2) os
  `encaminhamento_dof` da DTC encerrados pelo destinatário. Decifração com o AAD atual
  (`cifrar('devolucao_conferido_dtc', id, 'motivo_cifrado', …)`, `dtcs.ts:433-438`).
- **Erros**: 404 documento inexistente ou fora do escopo; 403 "Só quem participa do
  documento vê o motivo da devolução." (operador que vê o documento mas não participa);
  409 "Não foi possível ler o motivo registrado." quando a decifração falha (com conflito
  auditado `devolucao_motivo_invalido`, como na DOF).
- **Auditoria**: `devolucao_dtc_consultada`, com `pessoa_id` do documento e
  `entidade_id` = documento. Uma linha por leitura.

## 2. `GET /documentos/:id/ultima-devolucao` (DOF) — alterado

- Mesma regra de participante da seção 1 (hoje qualquer operador ativo lê, porque a consulta
  usa o compartilhamento de rascunho, `rascunhos.ts:217`). Resposta sem mudança de forma.
- **Erro novo**: 403 com a mesma frase da seção 1.

## 3. Listas com quem devolveu e quando — alterado (fatia 5)

Ver [listas-documentos.md](listas-documentos.md): a aba Devolvidas traz
`devolucao: { devolvidoPorNome, devolvidoEm } | null` sem decifrar o motivo. O motivo vem pela
seção 1 ao abrir a linha ou o documento.

## 4. Encaminhamento da DTC — novo (fatia 3, **depende de B2**)

Reaproveita `documentos.encaminhamento_dof` (sem tabela nova) e as regras da DOF
(`rascunhos.ts:805-940`). Só entra depois da atualização de [bloqueio-banco.md](bloqueio-banco.md).

| Rota | Ação | Corpo | Regra | Auditoria |
| --- | --- | --- | --- | --- |
| `POST /dtc/:id/encaminhar` | `editar_rascunho` | `{ revisao, destinatarioId }` | só o autor; rascunho; destinatário coordenador ativo, diferente do autor (`esquema.sql:165-177`, `:1224`); um encaminhamento ativo por documento (`:2364`) | `dtc_encaminhada` com `detalhes.destinatarioId` |
| `POST /dtc/:id/recolher` | `editar_rascunho` | `{ revisao, motivo }` | só o autor ou quem encaminhou, com encaminhamento ativo | `dtc_encaminhamento_recolhido` |
| `POST /dtc/:id/devolver-encaminhamento` | `receber_encaminhamento` | `{ revisao, motivo }` | só o destinatário | `dtc_encaminhamento_devolvido` |
| `POST /dtc/:id/conferir` | `conferir` | como hoje | aceita também o destinatário do encaminhamento | `dtc_conferida` (atual) |
| `POST /dtc/:id/emitir` | `emitir` | ver [permissoes-e-emissao.md](permissoes-e-emissao.md) | aceita o destinatário; no rascunho encaminhado, o autor recebe 409 "Retire o encaminhamento antes de emitir."; conferida pelo destinatário com o encaminhamento aberto, o autor também emite (decisão de 29/11/2026); outro coordenador recebe 404 | `dtc_emitida` |

- **Contratos**: `encaminharRascunhoDofSchema` e `recolherRascunhoDofSchema`
  (`rascunho-dof.ts:53-61`) passam a ser reexportados com nomes neutros
  (`encaminharDocumentoSchema`, `recolherDocumentoSchema`), mantendo os nomes antigos como
  alias. `tests/encaminhamento-dof.test.ts` continua verde.
- **Edição durante o encaminhamento**: `PATCH /dtc/:id` recusa com 409 "Documento encaminhado:
  retire o encaminhamento para alterar." — a API bloqueia também os cargos, mesmo com a trigger
  `cargo_encaminhado` de B2.
- **Listas e contadores**: a aba Encaminhadas da DTC volta a existir; `GET /documentos/encaminhados`,
  `lista-documentos.ts:32-35` e `interacoes.ts:26-37` deixam de filtrar `d.tipo = 'DOF'`.

## 5. Paliativo enquanto B2 não for decidido (fatia 2)

- "Enviar para conferência" da DTC = `POST /dtc/:id/conferir` pelo autor (como hoje). A DTC
  vai para Conferidas, visível a todos os coordenadores, que emitem ou devolvem
  (`POST /dtc/:id/devolver`).
- A aba Encaminhadas da DTC continua fora da tela (fatia 1).
