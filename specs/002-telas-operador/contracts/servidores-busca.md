# Contrato: busca de servidores sem lista sem termo (US1, FR-005, FR-006, SC-005)

Base: `/api/v1`. Decisão em [research.md](../research.md) R10.

## `GET /servidores` — alterado (fatia 1; mudança que recusa chamadas sem termo)

- **Permissão**: `consultar_pessoa` (todos). Sem mudança.
- **Consulta** (`buscarServidoresQuerySchema`, `packages/contratos/src/servidores.ts:10-29`):

```text
z.strictObject({
  q: z.string().trim().min(1, 'Informe o termo de busca.').max(200).regex(sem controles),  // OBRIGATÓRIO
  tipo: z.enum(['nome', 'cpf', 'matricula']).optional(),
  cursor: z.uuid().optional(),
  limite: limitePaginaSchema.prefault('50'),
}).superRefine(regras atuais de nome ≥ 3, CPF válido e matrícula ≤ 15)
```

- **Serviço**: sai o parâmetro `$6` e o ramo `$6::boolean OR` que lista todos os vínculos
  (`apps/api/src/servidores/servidores.ts:79-80`). A busca com termo continua idêntica,
  inclusive os 11 dígitos sem tipo (CPF ou matrícula 2).
- **Resposta 200** (`paginaBuscaServidoresSchema`, `servidores.ts:40-53`): o campo `cpf` é
  trocado por `cpfMascarado: z.string().regex(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/)` (D8,
  `***.000.001-**`). Uma linha por vínculo, como hoje; a tela agrupa por pessoa.
- **Erros**: 400 "Informe o termo de busca." sem `q` (inclusive `?limite=50` e
  `?cursor=...` sem `q`), **sem** `itens` no corpo; 401 sem sessão (a guarda roda antes da
  validação, `tests/fundacao.test.ts:1080`).
- **Auditoria**: `servidores_pesquisados`, como hoje.

## Ficha — sem mudança de contrato

`GET /servidores/:id`, `GET /servidores/:id/ficha`, `GET /servidores/:id/referencias`
(`historico_funcional`, `historico_financeiro`, `dependentes`) e `GET /servidores/:id/documentos`
continuam. *Fatia 5 (revisão, 29/11/2026):* cada item de `GET /servidores/:id/documentos` ganhou `abrivel`
(boolean: a sessão abre o item — a emissão, ou o não emitido pela mesma visibilidade de `GET /documentos/lista`) e
`falhaPdf` (`nova_tentativa` | `persistente` | `null`), ambos obrigatórios. O
CPF completo, com máscara de exibição, aparece só na ficha. Quando a busca por CPF ou
matrícula acha uma única pessoa, a web abre a ficha direto (FR-006), sem chamada nova.

## Web

- `apps/web/src/infraestrutura/cadastro.api.ts:19`: `q` obrigatório na assinatura.
- `apps/web/src/cadastro/servidores.tsx:28-48`: não busca sem consulta; mostra "Busque por
  nome, CPF ou matrícula"; esconde "Atualizar resultados" e a paginação sem consulta; sai o
  texto "Vínculos em ordem de matrícula, 50 por página" (`:53`).
- `apps/web/src/dtc/busca-servidor.tsx` e `cadastro/busca-global.tsx` já exigem `q`; passam a
  ler `cpfMascarado`.
