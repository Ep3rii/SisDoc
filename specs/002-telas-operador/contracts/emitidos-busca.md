# Contrato: busca de documentos emitidos (US6, FR-025, FR-026, SC-004)

Base: `/api/v1`. Decisão em [research.md](../research.md) R7.

## `GET /emissoes` — novo (fatia 9)

- **Permissão**: `consultar_emissoes` (todos). `escopo=todos` exige também
  `historico_terceiros` (coordenador, admin) ou `cancelar_emitido` (admin).
- **Consulta** (`consultaEmissoesSchema`, novo em `packages/contratos/src/emissao.ts`):

```text
z.strictObject({
  escopo: z.enum(['proprio', 'todos']).default('proprio'),
  grupo: grupoHistoricoSchema.optional(),                 // 'DOF' | 'DTC'
  tipo: tipoDocumentoSchema.optional(),                   // coerente com grupo
  situacao: z.enum(['emitido', 'cancelado']).optional(),
  numero: z.string().trim().regex(/^(N[°º]\s*)?\d{1,9}P?(\/\d{4})?$/i).optional(),
  q: z.string().trim().min(1).max(200).optional(),        // nome, CPF ou matrícula
  tipoBusca: z.enum(['nome', 'cpf', 'matricula']).optional(),
  de: z.iso.date().optional(),
  ate: z.iso.date().optional(),
  cursor: z.uuid().optional(),
  limite: limitePaginaSchema,                             // até 50
}).superRefine(de <= ate; tipo coerente com grupo;
               q segue as regras de buscarServidoresQuerySchema (nome ≥ 3, CPF válido, matrícula ≤ 15);
               escopo 'todos' exige numero, q ou período)
```

- **Resposta 200** (`paginaEmissoesSchema`):

```text
z.strictObject({
  itens: z.array(itemHistoricoSchema.extend({
    autorNome: z.string(),
    conferencia: z.enum(['autor', 'coordenador', 'sem_conferencia']),
    conferidoPorNome: z.string().nullable(),
    conferidoEm: z.iso.datetime().nullable(),
  })).max(50),
  proximoCursor: z.uuid().nullable(),
})
```

  `itemHistoricoSchema` (`packages/contratos/src/emissao.ts:102-110`) já traz número,
  servidor, matrícula, situação, PDF e as flags `podeCopiar`, `podeCancelar`, `podeBaixar`,
  `podeExcluir` (regra atual de `emissoes.ts:196-224`, sem mudança). Ordem:
  `emitido_em DESC, id DESC`. `conferencia`, `conferidoPorNome` e `conferidoEm` seguem a regra
  de [permissoes-e-emissao.md](permissoes-e-emissao.md) §6, derivados na leitura.
- **Regras de busca**:
  - número: interpreta `[N°] n[P][/aaaa]`; `P` → DOF; sem ano, todos os anos; pode casar com
    até três DTCs de tipos diferentes (a tela mostra o tipo);
  - nome: nome **atual** do cadastro (`pessoa.nome_busca`), não o do snapshot;
  - CPF: `pessoa.cpf_hash`; 11 dígitos sem tipo procuram CPF e matrícula 2, como em
    `/servidores`;
  - matrícula: pela pessoa (vínculos e matrícula 2) e `v.matricula`;
  - período: dias inteiros em `America/Sao_Paulo`, com limites sargáveis;
  - exclusão pendente oculta a linha (como hoje); para o admin, a linha aparece com
    "Exclusão em andamento".
- **Erros**: 400 com a mensagem de validação ("Informe um número, um termo ou um período para
  buscar em todas as emissões."); 403 `escopo=todos` sem permissão; 409 "A lista mudou;
  recomece a busca." quando o cursor não existe mais.
- **Auditoria**: `historico_consultado` (próprio) ou `historico_geral_consultado` (todos),
  com `detalhes.filtros` = lista dos **nomes** dos filtros usados (`['numero','periodo']`),
  nunca os valores. Nome e CPF não vão para a auditoria.

## `GET /historico` — mantido

Sem mudança até a tela "Documentos emitidos" migrar (fatia 9); depois, marcado como
substituído. Os testes de teto 5/50 continuam válidos enquanto existir.

## `POST /documentos/:id/copia` e `POST /dtc/:id/copia` — sem mudança de API

A resposta já traz `documentoId` (`resultadoCopiaEmitidoSchema`). A web passa a abrir
`#/dofs/{documentoId}` ou `#/dtcs/{documentoId}` direto (fatia 1), com a faixa
"Cópia de {numero formatado}".

## Notas da implementação (fatia 9, 03/12/2026)

- O item da resposta é `itemHistoricoSchema` (que já traz `autorNome`, `conferencia`, `conferidoPorNome` e
  `conferidoEm`, §6) mais `exclusaoEmAndamento: boolean` (`itemEmissaoSchema`). Só o admin (`administrar_documentos`)
  recebe linhas com exclusão pendente, e nelas todas as flags de ação vêm falsas.
- `detalhes.filtros` usa os nomes, em ordem fixa: `grupo`, `tipo`, `situacao`, `numero`, `termo` (para `q`, sem dizer se
  foi nome, CPF ou matrícula) e `periodo`.
- `q` é resolvido antes para pessoas (nome atual com `LIKE` no `nome_busca`, CPF pelo `cpf_hash`) e matrículas
  (`matricula` ou `matricula_2`); acima de 1.000 pessoas pelo nome, 400 "O termo encontrou servidores demais; detalhe o
  nome ou use CPF ou matrícula.". Sem pessoa achada, a resposta é vazia (a consulta ainda é auditada).
- 400 só com as mensagens das regras do contrato ou a genérica "Confira os filtros da busca: número, termo, período,
  tipo e situação."; nunca o valor recebido.
- `GET /historico` ficou marcado como substituído (`@deprecated`), sem mudança de comportamento.
