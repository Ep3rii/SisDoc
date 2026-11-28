# Contrato: rotas da web (FR-001, FR-002, FR-003, SC-005)

Rotas por hash em `apps/web/src/aplicacao/rotas.ts`. O hash é a fonte da verdade da
navegação: a tela é derivada dele, e `lerRota(hashRota(r))` = `r` para toda rota válida
(teste de ida e volta). Decisão em [research.md](../research.md) R11.

## 1. Regras gerais

- **Só identificadores** no caminho e nos parâmetros: UUIDs, enums (aba, etapa, tipo,
  situação), datas de filtro e números de documento. **Nunca** CPF, nome, matrícula de
  servidor ou termo de busca livre.
- Minúsculas só no caminho; parâmetros preservados como vieram.
- Rota desconhecida → `#/inicio`.
- Rota restrita ao perfil (ex.: `#/dados/*` para quem não é admin) → tela "Sem acesso" com
  "Voltar ao Início". A rota não muda.
- Troca de sub-rota da mesma entidade (aba, `vinculo`, `etapa`) → `replaceState`, sem
  remontar a tela e sem confirmação de saída. Troca de entidade ou de tela → `pushState` com
  `confirmarSaida` quando houver alteração não salva.
- `document.title` por tela, no formato "{tela} · SisDoc", sem dado pessoal.
- Depois do login (inclusive por sessão expirada), volta ao hash em que o operador estava.

## 2. Tabela de rotas

| Rota | Parâmetros | Tela (inventário da auditoria) | Perfis | Título |
| --- | --- | --- | --- | --- |
| `#/inicio` | — | 3 Início / 4 Painel do admin | todos | "Início · SisDoc" |
| `#/servidores` | — (termo só na memória da aba; no F5, "Faça a busca de novo") | 5 Resultados | todos | "Resultados da busca · SisDoc" |
| `#/servidor/{pessoaId}` | `vinculo={vinculoId}`, `aba=resumo\|funcional\|financeiro\|dependentes\|documentos` | 6–10 Ficha | todos | "Ficha do servidor · SisDoc" |
| `#/dofs/{aba}` | `aba` = `rascunhos\|encaminhadas\|devolvidas\|conferidas` | 12 Lista de DOFs | todos | "DOFs · {Aba} · SisDoc" |
| `#/dofs/nova` | `vinculo={vinculoId}`, `copia={emissaoId}`? | 13 Assistente (sem id ainda) | analista, coordenador | "Nova DOF · SisDoc" |
| `#/dofs/{documentoId}` | `etapa=lancamentos\|texto\|concluir` | 13 Assistente | analista, coordenador; admin vê só leitura | "DOF em rascunho · SisDoc" |
| `#/dofs/{documentoId}/revisao` | — | 14 Revisão | coordenador; analista (conferir o próprio; emitir o próprio, com B1); admin só leitura | "Revisão de DOF · SisDoc" |
| `#/dofs/lote` | — (seleção em `history.state`, só UUIDs) | 15 Fila de emissão | quem tem `emitir` | "Emissão em fila · SisDoc" |
| `#/dtcs/{aba}` | `tipo=DTC_IPAM\|DTC_COMISSIONADO\|DTC_INSS`? | 17 Lista de DTCs | todos | "DTCs · {Aba} · SisDoc" |
| `#/dtcs/nova` | `vinculo={vinculoId}`, `tipo={TIPO}` | 18 DTC (sem id ainda) | analista, coordenador | "Nova DTC · SisDoc" |
| `#/dtcs/{documentoId}` | `etapa=dados\|periodos\|cargos\|documentacao\|revisar` | 18 DTC | analista, coordenador; admin só leitura | "DTC em rascunho · SisDoc" |
| `#/dtcs/{documentoId}/revisao` | — | 19 Revisão da DTC | coordenador; analista (conferir a própria; emitir a própria, com B1); admin só leitura | "Revisão de DTC · SisDoc" |
| `#/dtcs/lote` | — (seleção em `history.state`) | 15 Fila | quem tem `emitir` | "Emissão em fila · SisDoc" |
| `#/emitidos` | `escopo`, `grupo`, `tipo`, `situacao`, `numero`, `de`, `ate` (opcionais) | 20 Documentos emitidos | todos | "Documentos emitidos · SisDoc" |
| `#/dados/importar` | — | 22 Importar planilhas | admin | "Importar planilhas · SisDoc" |
| `#/dados/importacoes` | — | 23 Importações realizadas | admin | "Importações realizadas · SisDoc" |
| `#/dados/atualizacao` | — | 24 Atualização automática | admin | "Atualização automática · SisDoc" |
| `#/admin/usuarios` | — | 25 Usuários | admin | "Usuários · SisDoc" |
| `#/admin/auditoria` | `de`, `ate`, `acao`, `documento` (UUID ou número) | 26 Auditoria | admin | "Auditoria · SisDoc" |

Ordem de interpretação em `#/dofs/X` e `#/dtcs/X`: UUID → documento (com `/revisao` no 3º
segmento); `lote` → fila; `nova` → criação; senão aba do enum (inválida → `rascunhos`).

## 3. Aliases mantidos

| Entrada | Vai para |
| --- | --- |
| `#/rascunhos`, `#/dofs-conferidas`, `#/conferidos`, `#/encaminhados`, `#/todos-os-encaminhados`, `#/todos-encaminhados`, `#/encaminhados-a-mim`, `#/retornos`, `#/retornos-para-ajustes` | `#/dofs/{aba}` correspondente (`rotas.ts:6-10`) |
| `#/dtc_ipam`, `#/dtc_comissionado`, `#/dtc_inss` | `#/dtcs/rascunhos?tipo=...` |
| `#/historico` | `#/emitidos` |
| `#/administracao/usuarios`, `#/administracao/auditoria` | `#/admin/usuarios`, `#/admin/auditoria` |
| `#/administracao/importacao` | `#/dados/importar` |
| `#/administracao/sincronizacao` | `#/dados/atualizacao` |
| `#/busca`, `#/` | `#/inicio` |

Os redirecionamentos da API para caminhos antigos (`apps/api/src/aplicacao.ts:37-40`;
`tests/dtc.test.ts:1097-1101`; `tests/interface-rascunhos.test.ts:648-657`) continuam.

## 4. O que nunca entra na URL nem no armazenamento

| Dado | Onde fica |
| --- | --- |
| Termo de busca (nome, CPF, matrícula) | só a memória da aba (P1, aceita em 27/11/2026); nunca `localStorage`, `sessionStorage`, URL ou título. Voltar e Avançar mantêm os resultados; o F5 em `#/servidores` mostra "Faça a busca de novo" (exceção de FR-001) |
| Filtros por nome, CPF ou matrícula em Documentos emitidos e Auditoria (`q`, `usuario`, `matricula`) | memória da SPA |
| Pilha de cursores da busca | `history.state` (são UUIDs ou ids numéricos) |
| Seleção da fila de emissão | `history.state` (UUIDs) |
| "Continuar de onde parei" | `localStorage` `sisdoc:recentes:{usuarioId}` com `{ t, id, v?, em }`, até 5 itens; rótulos vindos de `GET /recentes` |
| Aba lembrada, painel recolhido | `localStorage` (preferências, sem dado pessoal) |

Teste automatizado (SC-005): percorrer as rotas com dados fictícios e verificar que
`location.href`, `document.title`, `localStorage` e `sessionStorage` não contêm nenhum CPF
(com ou sem pontuação) nem nenhum nome da massa de teste.
