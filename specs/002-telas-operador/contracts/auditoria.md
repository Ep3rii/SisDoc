# Contrato: auditoria filtrada no servidor e exportação (US8, FR-029)

Base: `/api/v1`. Decisão em [research.md](../research.md) R9.

## 1. `GET /admin/auditoria` — estendido de forma compatível (fatia 9)

- **Permissão**: `consultar_auditoria` (admin). Sem mudança.
- **Consulta** (`paginaAuditoriaQuerySchema`, `packages/contratos/src/autenticacao.ts:41-45`):

```text
paginaAuditoriaQuerySchema.extend({
  de: z.iso.date().optional(),
  ate: z.iso.date().optional(),
  usuario: z.string().trim().min(1).max(40).optional(),     // matrícula do operador (upper/btrim)
  acao: z.string().regex(/^[a-z_]{3,80}$/).optional(),
  documento: z.union([z.uuid(), numeroEmissao]).optional(),  // UUID ou "N° 12P/2026"
  matricula: z.string().trim().min(1).max(15).optional(),    // matrícula do servidor
}).superRefine(de <= ate;
               sem usuario, matricula nem documento → de e ate obrigatórios, janela ≤ 92 dias)
```

  Sem filtros, o comportamento atual (cursor e limite) continua, para não quebrar
  `tests/fundacao.test.ts:1298-1310`; a tela nova sempre manda um período.
- **Resposta 200** (`paginaAuditoriaSchema`, `autenticacao.ts:70`, itens ampliados):

```text
itens: z.array(z.strictObject({
  id: z.string(),
  em: z.iso.datetime(),
  acao: z.string(),
  frase: z.string(),                       // do mapa código → frase; reserva "Ação registrada (código)"
  entidade: z.string(),
  entidadeId: z.string().nullable(),       // máscara atual mantida
  usuarioId: z.uuid().nullable(),
  usuarioNome: z.string().nullable(),
  usuarioMatricula: z.string().nullable(),
  alvo: z.strictObject({
    tipo: z.enum(['documento', 'emissao', 'pessoa', 'usuario', 'carga', 'outro']),
    rotulo: z.string().nullable(),         // "DOF N° 12P/2026", "matrícula 15-1", "documento excluído"
  }).nullable(),
})),
proximoCursor: ...                          // como hoje
```

- **Nunca** devolve `detalhes` nem `ip`.
- **Desempenho**: usuário → `auditoria_usuario_data`; matrícula do servidor e documento →
  `auditoria_pessoa_data`; só período ou ação → limites de `id` por busca binária na PK, com
  1 dia de folga; `SET LOCAL statement_timeout = '5s'` na transação.
- **Limite conhecido**: o filtro por documento não acha eventos gravados sem `pessoa_id`
  (`*_nao_encontrada`, `emissao_*_repetida`, `emissao_*_chave_reutilizada`). A tela informa.
- **Erros**: 400 com a mensagem de validação ("Informe um período de até 92 dias ou filtre
  por usuário, matrícula ou documento."); 403 sem permissão; 408/503 "A consulta demorou
  demais; reduza o período." quando o `statement_timeout` estoura.
- **Auditoria**: `auditoria_consultada` (código atual, `usuarios.ts:170`), acrescentando em `detalhes` os
  **nomes** dos filtros usados.

## 2. `GET /admin/auditoria/exportacao` — novo (fatia 9)

- **Permissão**: `consultar_auditoria`.
- **Consulta**: os mesmos filtros da seção 1, sem cursor; período obrigatório nas mesmas
  condições.
- **Resposta 200**: `text/csv; charset=utf-8`, `Content-Disposition: attachment;
  filename="auditoria-AAAAMMDD-HHMMSS.csv"`. Colunas: Data, Usuário, Matrícula do usuário,
  Ação, Alvo. Até 10.000 linhas; acima disso, 400 "Reduza o período: o limite é 10.000
  linhas.". Células iniciadas por `=`, `+`, `-` ou `@` são prefixadas com `'`.
- **Auditoria**: `auditoria_exportada`, com os nomes dos filtros e o total de linhas.

## 3. Mapa código → frase

- Arquivo novo `packages/contratos/src/frases-auditoria.ts`, com os cerca de 110 códigos de
  hoje (documentos, cadastro, autenticação, usuários, importação, atualização automática,
  aprovação de modelo, `documento_excluido_fisicamente`). Exemplo: `dof_conferida` →
  "Conferiu a {alvo}".
- Um teste garante que todo código gravado pelo código-fonte tem frase.
