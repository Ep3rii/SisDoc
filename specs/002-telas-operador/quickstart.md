# Quickstart: validar a 002-telas-operador

Roteiros que provam a feature de ponta a ponta. Todos rodam em ambiente descartável
(worktree `C:\SisDocSpec` + PostgreSQL temporário do embedded-postgres), com dados
**fictícios** gerados pelos testes (`tests/apoio/`). **Nenhum** roteiro usa o banco, a
configuração ou os serviços da Produção (`C:\SisDoc`).

Os arquivos marcados *(novo)* são criados na fatia indicada. Até lá, o roteiro correspondente
não se aplica.

## Pré-requisitos

- Node conforme `.nvmrc` (24.20.0); `npm ci`.
- `npm run build`: compila contratos, cálculo, templates, web e API. Os comandos abaixo usam
  a compilação.
- Forma geral de execução:

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" <arquivos>
```

## 1. Nenhuma lista sem termo (fatia 1; FR-005, SC-005, US1 cena 2)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/fundacao.test.ts tests/referencias-transferencia.test.ts tests/contratos.test.ts \
  tests/interface-busca-servidor.test.ts tests/interface-ajustes-visuais.test.ts
```

Esperado:

- `GET /api/v1/servidores`, `?limite=50` e `?cursor={uuid}` **sem** `q` respondem 400
  "Informe o termo de busca.", sem `itens` no corpo;
- sem sessão, 401;
- com termo, a busca é igual à de hoje (CPF pontuado, matrícula, nome com 3 ou mais letras,
  11 dígitos procurando CPF e matrícula 2), com `cpfMascarado` no formato `***.000.001-**`
  e sem o campo `cpf`;
- ao abrir `#/inicio`, o navegador não faz nenhuma requisição a `/api/v1/servidores`.

## 2. Matriz de permissões real (fatias 1 e 2; FR-015a, FR-035, SC-007)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/permissoes.test.ts tests/emissao.test.ts tests/dtc.test.ts tests/fundacao.test.ts \
  tests/encaminhamento-dof.test.ts tests/interface-rascunhos.test.ts tests/interface-dtc.test.ts
```

Esperado:

- a matriz é a de [data-model.md](data-model.md), seção 3, lida de `packages/contratos`;
- admin: 403 em editar, conferir, devolver, encaminhar, retirar, emitir e
  `GET /documentos/encaminhados`; 200 ao consultar documentos e emissões; cancelar e excluir
  continuam;
- analista: `POST /documentos/:id/conferir` na própria DOF responde 200, e na própria DTC
  também (decisão de 27/11/2026); em documento de outro autor, 404. Antes de B1, emitir
  responde 403;
- coordenador: confere, devolve e emite; "Emitir agora" no próprio rascunho emite numa
  transação;
- `tests/visual/fixtures.ts` monta `podeCopiar`, `podeCancelar` e `podeExcluir` com
  `perfilPermiteAcao`, e nenhuma captura mostra "Cancelar" ao coordenador.

## 3. Emissão com e sem conferência (fatia 2; FR-015b, US3 cena 6 com B1)

Mesmo comando do roteiro 2, filtrando os casos de emissão:

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" tests/emissao.test.ts tests/dtc.test.ts -t "confer"
```

O filtro `-t "confer"` vale para os casos novos da fatia 2, que levam "conferência" no
título. Sem o filtro, o comando roda as duas suítes inteiras.

Esperado, com documentos fictícios:

| Caso | Resultado |
| --- | --- |
| Coordenador emite o próprio rascunho direto | `conferencia = 'sem_conferencia'`; texto "Emitida sem conferência"; snapshot com `assinaturas.conferente` = `assinaturas.autor` = emitente (campo já existente); auditoria `dof_emitida` com `detalhes.direta = true` |
| Analista encaminha; coordenador confere; coordenador emite | `conferencia = 'coordenador'`, "Conferida por {coordenador} em dd/mm/aaaa" |
| Analista confere a própria DOF; coordenador emite | `conferencia = 'autor'`, "Conferida pelo autor em dd/mm/aaaa", com `conferidoEm` da conferência e o coordenador como emitente |
| Regra do "mesmo ato" | na emissão direta, `documento.conferido_em >= emissao.emitido_em`; na conferência anterior, `conferido_em < emitido_em` |
| Autor tenta emitir direto com encaminhamento aberto | 409 "Retire o encaminhamento antes de emitir." |
| Mesma `Idempotency-Key` repetida na emissão direta | mesma emissão, revisão `+1` nos dois retornos |
| Documento conferido pelo autor e emitido depois por outra pessoa | "Conferida pelo autor em dd/mm/aaaa" (absorve a P9); copiar, PDF e situação continuam funcionando, porque o snapshot não muda |
| Admin tenta emitir, conferir ou devolver | 403; consulta da mesma emissão, 200 |
| Com B1 (fatia 3): analista autor emite direto | 200, "Emitida sem conferência"; analista não autor → 404 |
| Com B1 (fatia 3): analista confere o próprio documento e emite depois | 200, "Conferida pelo autor em dd/mm/aaaa" |

## 4. Motivo dispensado na criação (fatia 2; D4, FR-011)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/contratos.test.ts tests/encaminhamento-dof.test.ts tests/blocos-dof.test.ts tests/processo.test.ts \
  tests/dtc.test.ts
```

Esperado:

- `POST /documentos` sem `motivo` cria a DOF; `ajuste_campo` decifrado mostra
  "Criação do rascunho de DOF.", com usuário e data; com `motivo`, grava o motivo informado;
- `PATCH /documentos/:id`, `/blocos` e `/processo` sem motivo respondem 400 (e
  `PATCH /documentos/:id/completo`, *novo na fatia 10*, também);
- `POST /dtc` continua sem motivo e grava "Criação do rascunho de DTC." (comportamento atual);
  `PATCH /dtc/:id` sem motivo responde 400.

## 5. DTC: motivo da devolução e encaminhamento (fatias 5 e 3; FR-021, SC-008)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" tests/dtc.test.ts tests/encaminhamento-dof.test.ts
```

Esperado:

- `GET /dtc/:id/ultima-devolucao` devolve quem devolveu, quando e o motivo ao autor e ao
  coordenador que devolveu; 403 para outro analista e para o admin;
- cada leitura grava `devolucao_dtc_consultada`;
- motivo corrompido → 409 e conflito auditado;
- a mesma regra vale para a DOF;
- a aba Devolvidas mostra "Devolvida por · em" sem decifrar o motivo;
- com B2: encaminhar, retirar e devolver o encaminhamento da DTC funcionam, e alterar um
  cargo de DTC Comissionado encaminhada é recusado.

## 6. Rotas e LGPD no navegador (fatia 6; FR-001, FR-002, SC-005)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" tests/rotas-web.test.ts tests/lgpd-navegador.test.ts
```

*(novos, fatia 6)*. Esperado:

- `lerRota(hashRota(r))` = `r` para todas as rotas de [contracts/rotas-web.md](contracts/rotas-web.md);
- os aliases antigos chegam ao destino novo; `#/dofs/{uuid}` não vira aba e `#/dofs/rascunhos`
  não vira documento;
- F5, Voltar e Avançar mantêm ficha, vínculo e aba, documento e etapa, revisão e as áreas
  Dados e Administração;
- nos resultados da busca, Voltar e Avançar mantêm a lista; o F5 mostra "Faça a busca de
  novo", porque o termo fica só na memória da aba (P1, aceita em 27/11/2026);
- percorrendo as telas com a massa fictícia, `location.href`, `document.title`,
  `localStorage` e `sessionStorage` não contêm nenhum CPF (com ou sem pontuação), nenhum
  nome da massa nem o termo de busca digitado;
- "Continuar de onde parei" guarda só `{ t, id, v?, em }`;
- rota restrita mostra "Sem acesso" com o caminho de volta;
- depois do login, o operador volta à mesma tela.

## 7. Pendências, Documentos emitidos e Auditoria (fatias 8 e 9; FR-023, FR-025, FR-029, SC-004)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/pendencias.test.ts tests/emissoes-busca.test.ts tests/auditoria-filtros.test.ts
```

*(novos, fatias 8 e 9)*. Esperado:

- `/pendencias`:
  - analista com 2 DTCs devolvidas → `devolvidasAMim.DTC = 2`;
  - coordenador com 1 DOF encaminhada → `aguardandoMinhaConferencia.DOF = 1` e
    `unicoDocumentoId` preenchido;
  - rascunhos de terceiros não entram em `meusRascunhos`;
  - admin com as filas `null`;
  - nenhuma linha de auditoria gravada.
- `/emissoes`, com 200 emissões fictícias:
  - a primeira é achada por número (`N° 1P/2026`, `1P/2026`, `1`), por matrícula, por
    matrícula 2, por CPF pontuado e por nome;
  - o período respeita o fuso de `America/Sao_Paulo`;
  - o cursor percorre tudo sem repetir nem pular;
  - o analista só vê as próprias, e `escopo=todos` sem filtro responde 400;
  - a auditoria guarda só os nomes dos filtros;
  - cada resposta leva menos de 1 s.
- Auditoria:
  - filtros por usuário, matrícula do servidor, documento (UUID e número), período e ação;
  - frase, nome e matrícula do usuário;
  - nunca `detalhes` nem `ip`;
  - período acima de 92 dias sem outro filtro → 400;
  - CSV com cabeçalho e escape de `=`, `+`, `-` e `@`; 403 para quem não é admin.

## 8. Auditoria visual (todas as fatias de tela; SC-006, SC-007)

```bash
npm run test:visual
```

Esperado:

- todas as telas principais (as do inventário da auditoria, seção 4, inclusive Dados e
  Administração, e as rotas novas) passam a 1366x768, a 1024x768 e com zoom de 150% e de
  200%, sem rolagem horizontal da página;
- tabelas largas rolam no contêiner, com a primeira coluna fixa;
- axe-core sem violações graves;
- botões desabilitados com aparência de desabilitados e motivo em texto;
- estados com `role="status"` (carregando) e `role="alert"` (erro);
- o relatório fica em `tests/visual/relatorio.html`, e o baseline é regerado só quando a
  mudança visual for intencional.

## 9. Contagem de cliques dos objetivos (a)–(j) (fatias 7 a 12; SC-001, SC-002, SC-004, SC-009)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" tests/fluxos-cliques.test.ts
```

*(novo, cresce a cada fatia)*. O teste roda no Playwright, com a massa fictícia, e conta
cada `click` e cada tecla de ação (Enter na busca, Ctrl+S), a partir de uma tela qualquer
depois do login. Também conta motivos digitados, gravações (`POST`/`PATCH` de documento) e
trocas de aba.

| Objetivo (auditoria, seção 5) | Perfil | Meta | Critério |
| --- | --- | --- | --- |
| (a) achar servidor e ler os históricos | todos | até 4 cliques; 20 registros funcionais em até 2 telas a 1366x768 | SC-003 |
| (b) preparar e encaminhar DOF a partir da ficha | analista | até 8 cliques, no máximo 1 motivo, 1 gravação, nenhuma troca de aba | SC-001 |
| (c) conferir ou devolver encaminhada a partir do Início | coordenador | até 3 cliques | SC-002 |
| (c) emitir fila de 10 | coordenador (analista nos próprios, com B1) | até 15 cliques, 10 autorizações registradas | SC-002 |
| (d) preparar DTC a partir da ficha | analista | 4 a 6 cliques (até 7 na Comissionado, pela etapa Cargos; decisão de 04/12/2026), 1 tela, 1 confirmação | auditoria R4 |
| (e) corrigir DTC devolvida | analista | cerca de 4 cliques, motivo visível | SC-008 |
| (f) importar planilhas / ver problemas | admin | 5 / 2 cliques | auditoria R6 (fatia 13) |
| (g) atualização automática | admin | 3 cliques | auditoria (g) |
| (h) editar usuário / filtrar auditoria | admin | 3 / até 3 cliques | US8 |
| (i) localizar e baixar emissão antiga, por número e por matrícula | todos | até 3 cliques (fatia 9) | SC-004 |
| (j) copiar emissão como rascunho e abrir | analista (própria), coordenador | cerca de 4 cliques, sem busca | US6 cena 2 |

O SC-009 (90% dos operadores concluem (a) a (e) na primeira tentativa) depende de uma sessão
com operadores reais, combinada com o responsável. Ela usa a instalação de teste com dados
fictícios, nunca a Produção.

## 10. Suíte completa

```bash
npm test
npm run test:visual
```

Esperado: tudo verde em Windows e Linux (CI). `tests/esquema-baseline.test.ts` continua
verde: o esquema não muda. Se o pacote B1/B2 for autorizado, também passam o teste do script
de atualização e os casos novos de gatilho em `tests/fundacao.test.ts`.

## Produção (fora do ambiente de teste)

- As fatias 1, 2 e 4 a 13 vão pelo procedimento normal de atualização (compilar e reiniciar),
  sem mudança no banco (SC-010).
- A fatia 3 só vai depois da decisão B1/B2. Ela segue o plano próprio de
  [contracts/bloqueio-banco.md](contracts/bloqueio-banco.md): backup verificado, script
  idempotente e reversão ensaiada, com autorização explícita do responsável.
