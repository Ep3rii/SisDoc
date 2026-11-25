# Arquitetura

O SisDoc é um **monólito modular local**: uma API NestJS que também serve o
build da interface React, um PostgreSQL 16 e um proxy Caddy. Não há ORM,
microsserviços, filas externas nem outros bancos. O histórico das decisões
está em `docs/decisoes/` e no [CHANGELOG](../CHANGELOG.md).

## Componentes e fluxo de uma requisição

```text
navegador ──HTTPS──> Caddy ──HTTP──> API NestJS (127.0.0.1:<porta>) ──> PostgreSQL 16 (loopback)
                                        │
                                        ├─ serve apps/web/dist (React)
                                        ├─ worker de PDF (Playwright/Chromium)
                                        ├─ worker de exclusão controlada
                                        └─ agendador de sincronização (opcional)
```

1. O Caddy termina o TLS, acrescenta o IP do cliente em `X-Forwarded-For` e
   encaminha para a API em HTTP loopback (`ops/Caddyfile`).
2. A API define CSP com hashes dos estilos fixos das prévias, HSTS,
   `nosniff`, `Referrer-Policy: no-referrer` e `Cache-Control: no-store`.
   As rotas ficam sob `/api/v1`; o restante serve a interface.
3. A guarda global confere sessão, perfil (matriz de ações em
   `seguranca/permissoes.ts`), `Origin` e CSRF nas escritas; cada serviço
   reconfirma a sessão dentro da transação.
4. Serviços usam o pool único (`pg`) com SQL explícito, transações curtas,
   locks e revisões para concorrência. Erros seguem Problem Details.

Ao iniciar (`apps/api/src/main.ts`), a API valida `aplicacao.json`
(`configuracao.ts`, schema Zod em `@sisdoc/contratos`), confirma que o banco
contém o esquema do SisDoc e escuta somente `127.0.0.1`. Instalação e
serviços: [INSTALACAO.md](INSTALACAO.md).

## Módulos da API (`apps/api/src`)

| Pasta | Responsabilidade |
|---|---|
| `main.ts`, `aplicacao.ts`, `app.module.ts`, `injecao.ts` | inicialização, cabeçalhos/CSP, assets e composição dos módulos |
| `infraestrutura/` | recursos globais únicos (pool `BANCO`, `CONFIGURACAO`), health e encerramento |
| `seguranca/` | autenticação, sessões, guarda, permissões, usuários, auditoria, cifragem, CLI `usuario` |
| `servidores/` | busca, ficha, referências, edição do cadastro local, histórico funcional/financeiro |
| `calculos/` | cálculo DOF/DTC pela API com o motor compartilhado |
| `documentos/` | rascunhos DOF, DTC, encaminhamento, pré-conferência, conferência, emissão, histórico, exclusão, workers |
| `importacao/` | importação/exportação CSV/XLSX/XML, Legado e promoção para o Núcleo, CLIs |
| `sincronizacao/` | cliente da API externa, staging, disjuntor e agendamento |
| `esquema/` | `esquema.sql` (estado completo do banco), `aplicarEsquema()` e constantes fixas |
| `setup/` | instalador (`npm run setup`), provisionamento e aprovação de modelos |

Regras de composição:

- `InfraestruturaModule.registrar(...)` é registrado uma vez no módulo raiz;
  só `BANCO` e `CONFIGURACAO` são globais. Controllers e serviços pertencem a
  seus módulos; nova dependência entre domínios precisa de justificativa.
- A guarda é registrada por `APP_GUARD` no módulo de segurança.
- DOF, DTC, emissões e workers ficam juntos em `documentos/` porque
  compartilham fronteiras transacionais. Unidades auxiliares (`consulta-*`,
  `escrita-dof`, `calculo-dtc`, persistência da sincronização, gravação da
  importação) recebem o cliente da operação e não abrem conexão nem
  transação próprias.
- Hooks `onModuleDestroy` dos workers terminam antes de
  `onApplicationShutdown` fechar o pool.
- `configuracao.ts` resolve a raiz do repositório a partir de `__dirname`;
  movê-lo exige revisar seus consumidores.

## Interface (`apps/web/src`)

React + Vite, roteamento por hash (`/#/inicio`, `/#/dofs/<aba>`,
`/#/dtcs/<aba>?tipo=...`, `/#/historico`, `/#/administracao/<seção>`).

| Pasta | Conteúdo |
|---|---|
| `aplicacao/` | sessão, menu, rotas e proteção de saída com edição pendente |
| `autenticacao/` | login e troca obrigatória de senha |
| `infraestrutura/` | transporte HTTP (cookies, CSRF, erros, validação de respostas) e clientes tipados por domínio |
| `cadastro/` | busca global, ficha, referências, eventos, histórico, editor e sugestões de cadastro |
| `dof/`, `dtc/` | editores, cálculo, blocos, processo, encaminhamento, conferência |
| `documentos/` | listas, histórico, emissão (inclusive em lote) e exclusão |
| `transferencia/` | importação/exportação, promoção do Legado e sincronização |
| `administracao/` | usuários e auditoria |
| `compartilhado/` | abas, filtros, prévia, pendências e estilos |

A interface não guarda dados pessoais em `localStorage`/`sessionStorage`.
As prévias são renderizadas em iframe sandbox sem execução de scripts.

## Pacotes (`packages/`)

| Pacote | Papel |
|---|---|
| `@sisdoc/contratos` | schemas Zod e tipos compartilhados (configuração, domínio, DOF/DTC, importação, sincronização) |
| `@sisdoc/calculo` | motor puro de cálculo DOF/DTC, calendário e texto; sem relógio, banco, rede ou HTTP; usado pela API e pelo navegador |
| `@sisdoc/templates` | HTML das prévias e emissões; versões v1 (históricas) e v2, selecionadas pela versão gravada no snapshot (`TEMPLATES_OFICIAIS`) |

Pacotes não importam aplicações. Os estilos fixos dos templates entram na CSP
por hash: frontend, API e templates são publicados juntos.

## Banco de dados

O banco nasce de `apps/api/src/esquema/esquema.sql`, aplicado pelo instalador
numa única transação com o papel proprietário (o marcador
`{{PAPEL_APLICATIVO}}` recebe o login do aplicativo; o arquivo é lido sempre
com LF). Não há migrações. Alterações de estrutura numa instalação existente
seguem a invariante OP-03, com `esquema.sql` atualizado no mesmo commit.

| Schema | Conteúdo principal |
|---|---|
| `seguranca` | `usuario`, `sessao` (hash do token), `auditoria` (append-only), `limite_login` |
| `nucleo` | `pessoa`, `pessoa_origem`, `vinculo`, `evento_funcional`, `afastamento`, `incorporacao`, `periodo_ipam`, `historico_servidor` e revisões, auditoria da edição do cadastro, lotes de importação e sincronização, `staging_api` |
| `documentos` | `documento`, períodos, cargos, blocos e versões, ajustes, encaminhamento, conferências e devoluções, `regra_versao`, `template_versao`, `aprovacao_modelo`, `numeracao`, `emissao`, `job_pdf`, `artefato_pdf`, exclusão controlada |
| `legado` | `planilha_lote` e `planilha_linha` (cópia fiel cifrada das planilhas) |
| `extensoes` | extensões do PostgreSQL |

O login do aplicativo tem só os privilégios necessários (por exemplo, sem
`DELETE` em dados pessoais e sem gravar aprovações). Operações privilegiadas —
aprovação de modelo e rollback de importação — usam o papel proprietário do
provisionamento, pelas CLIs.

## Segurança

- **Cifragem:** AES-256-GCM para CPF, documentos pessoais, endereço, nome da
  mãe, snapshots, lotes e conteúdo do histórico. CPF é pesquisado por
  HMAC-SHA-256 com separação de domínio. Chaves de 32 bytes em
  `aplicacao.json`, fora do banco e do repositório.
- **Senhas:** Argon2id, 10 a 1024 caracteres, rejeição pela lista local de
  senhas comuns. Bloqueio após 5 falhas por matrícula ou 20 por IP em 15
  minutos, com mensagem única.
- **Sessão:** token opaco no cookie `__Host-sisdoc` (`HttpOnly`, `Secure`,
  `SameSite=Lax`), duração máxima de 8 horas e expiração após 30 minutos sem
  uso; o banco guarda só o hash. Alterar perfil, desativar ou redefinir senha
  revoga as sessões afetadas.
- **CSRF e Origin:** escritas autenticadas exigem token CSRF e `Origin` igual
  a `proxy.origemPublica`.
- **IP real:** em conexões vindas de loopback, o último item de
  `X-Forwarded-For` (acrescentado pelo Caddy); itens anteriores são
  ignorados. Usado em limites de login e auditoria.
- **Auditoria:** consultas e ações sensíveis são registradas; a aplicação
  não altera nem apaga a auditoria. O termo de busca não é registrado.

## Workers

- **PDF:** a emissão grava número, snapshot cifrado e job na mesma
  transação. Depois do commit, o worker (`worker-pdf-emissao.ts`) renderiza o
  snapshot com o template da versão gravada e gera o PDF no Chromium do
  Playwright, em `pdf.diretorio`. Falhas são reprocessadas com o mesmo job e
  número. `SISDOC_WORKER_PDF=desligado` desativa.
- **Exclusão controlada:** processa solicitações pendentes de exclusão física
  (remove PDF e registros, preserva auditoria e numeração).
  `SISDOC_WORKER_EXCLUSAO=desligado` desativa.
- **Sincronização agendada:** só com `sincronizacao.intervaloMinutos`;
  `SISDOC_SINCRONIZACAO_AGENDADA=desligado` desativa.

## Testes

- `npm test` faz o build e executa `scripts/executar-testes.cjs` (sem a auditoria visual), que roda o
  Vitest com clusters PostgreSQL 16 descartáveis (embedded-postgres), dados
  sintéticos e `SISDOC_CONFIG`/`SISDOC_PROVISIONAMENTO` apontando para
  arquivos inexistentes, de modo que a configuração e o banco reais nunca são
  usados. Exige caminhos ASCII para o checkout e a pasta temporária
  (`SISDOC_TEST_TEMP` escolhe outra pasta; no Windows usa-se o nome 8.3).
- Testes de interface usam Playwright com API simulada e dados fictícios.
- `npm run test:visual` roda a auditoria visual e os testes de interface;
  gera `tests/visual/{screenshots,resultados,evidencias}` e `relatorio.html`,
  que não são versionados. A baseline (`tests/visual/baseline.json`) é a do
  Windows de Produção.
- A CI (`.github/workflows/ci.yml`) roda tipos, build e testes em Linux e
  Windows, sem a auditoria visual.
- `npm run typecheck` verifica os tipos de todos os workspaces e dos testes.
