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
                                        └─ agendador do pull da API externa (opcional)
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
| `servidores/` | consulta somente leitura do cadastro (`/servidores`): busca por nome, CPF ou matrícula; ficha da pessoa com matrículas, vínculos e dependentes; referências de um vínculo (histórico funcional, histórico financeiro, dependentes); documentos da pessoa |
| `calculos/` | cálculo DOF/DTC pela API com o motor compartilhado |
| `documentos/` | rascunhos DOF, DTC, encaminhamento, pré-conferência, conferência, emissão, histórico de emissões, exclusão, workers |
| `importacao/` | importação única no layout do SisDoc (`/admin/cargas`): leitura do pacote (`pacote.ts`, `planilhas.ts`), validação e gravação da carga (`carga-nucleo.ts`), desfazer (`rollback-importacao.ts`) e CLI `npm run importacao` |
| `sincronizacao/` | pull da API externa: cliente HTTP, conversão de cada item no pacote da importação única (`mapeamento-sincronizacao.ts`), disjuntor, agenda e pull manual (`/admin/sincronizacoes`, `/sincronizacao/situacao`) |
| `esquema/` | `esquema.sql` (estado completo do banco), `aplicarEsquema()` e constantes fixas |
| `setup/` | instalador (`npm run setup`), provisionamento, exportação dos usuários (`npm run exportar-usuarios`), troca do banco da Produção (`npm run recriar-banco`) e aprovação de modelos (`npm run aprovar-modelo`) |

Removidos pela spec 000-baseline, junto com o esquema antigo: a edição manual
do cadastro e o histórico do servidor importado à parte (`servidores/`), a
importação/exportação CSV/XLSX/XML no formato antigo, a planilha legada e
sua promoção para o Núcleo, a conferência de importação (`importacao/`) e a
área de staging da sincronização (`sincronizacao/`). Dado errado é corrigido
na origem e chega pela importação única; ajustes continuam possíveis só
dentro de cada declaração.

Regras de composição:

- `InfraestruturaModule.registrar(...)` é registrado uma vez no módulo raiz;
  só `BANCO` e `CONFIGURACAO` são globais. Controllers e serviços pertencem a
  seus módulos; nova dependência entre domínios precisa de justificativa.
- A guarda é registrada por `APP_GUARD` no módulo de segurança.
- DOF, DTC, emissões e workers ficam juntos em `documentos/` porque
  compartilham fronteiras transacionais. Unidades auxiliares (`consulta-*`,
  `escrita-dof`, `calculo-dtc`, `processarCarga` e `desfazerCarga` da
  importação) recebem o cliente da operação e não abrem conexão nem
  transação próprias.
- Arquivo e pull são dois canais da mesma importação: `sincronizacao/` grava
  pelo `processarCarga` de `importacao/` (canal `api`), com o mesmo bloqueio
  consultivo, relatório e desfazer das cargas de arquivo.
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
| `cadastro/` | busca global, ficha da pessoa, referências por vínculo e documentos da pessoa (somente leitura) |
| `dof/`, `dtc/` | editores, cálculo, blocos, processo, encaminhamento, conferência |
| `documentos/` | listas, histórico, emissão (inclusive em lote) e exclusão |
| `transferencia/` | importação única (envio, validação, gravação, ocorrências e desfazer de cargas), situação do pull e pull manual |
| `administracao/` | usuários e auditoria |
| `compartilhado/` | abas, filtros, prévia, pendências, ajustes da declaração, aviso de aprovação de modelo e estilos |

A interface não guarda dados pessoais em `localStorage`/`sessionStorage`.
As prévias são renderizadas em iframe sandbox sem execução de scripts.

## Pacotes (`packages/`)

| Pacote | Papel |
|---|---|
| `@sisdoc/contratos` | schemas Zod e tipos compartilhados (configuração, domínio, servidores, DOF/DTC, emissão, carga da importação única, pull) |
| `@sisdoc/calculo` | motor puro de cálculo DOF/DTC, calendário e texto; sem relógio, banco, rede ou HTTP; usado pela API e pelo navegador |
| `@sisdoc/templates` | HTML das prévias e emissões; versões v3 vigentes (`TEMPLATES_OFICIAIS`: `emissao-dof-3`, `emissao-dtc-ipam-3`, `emissao-dtc-comissionado-3`, `emissao-dtc-inss-3`, com matrícula, número do vínculo e situação) e renderizadores v1 para snapshots antigos; o layout é escolhido pela versão gravada no snapshot. A v2 foi removida sem ter sido emitida |

Pacotes não importam aplicações. Os estilos fixos dos templates entram na CSP
por hash: frontend, API e templates são publicados juntos.

## Banco de dados

O banco nasce de `apps/api/src/esquema/esquema.sql`, aplicado pelo instalador
numa única transação com o papel proprietário (o marcador
`{{PAPEL_APLICATIVO}}` recebe o login do aplicativo; o arquivo é lido sempre
com LF). Não há migrações. Alterações de estrutura numa instalação existente
seguem a invariante OP-03, com `esquema.sql` atualizado no mesmo commit.

O núcleo segue o modelo de dados alvo ([DADOS_SISDOC.md](DADOS_SISDOC.md));
o dicionário que vale como contrato é
`specs/000-baseline/data-model.md`. A hierarquia é pessoa (CPF) → matrícula
→ vínculo (matrícula + `numero_vinculo`) → históricos do vínculo. Nenhuma
tabela tem campo de origem: o rastreio de cada registro é o `carga_id` da
carga que o gravou por último. A importação única da base de 18 tabelas
(decidida em 04/12/2026, ainda sem spec) amplia o núcleo e traz a origem dos
atos ([DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#importação-única-da-base-de-18-tabelas)).

| Schema | Conteúdo principal |
|---|---|
| `seguranca` | `usuario`, `sessao` (hash do token), `auditoria` (append-only), `limite_login` |
| `nucleo` | `pessoa` (uma por CPF: dados pessoais, documentos, endereço e pagamento), `matricula` (chave `matricula`, com `matricula_2` opcional), `vinculo` (chave `matricula` + `numero_vinculo`, com `id` UUID usado pelos documentos), `dependente` (pessoa + `seq`), `historico_funcional` e `historico_financeiro` (por vínculo e período; tipos fixos por `CHECK`, financeiro `SALARIO`, `COMISSAO` ou `VANTAGEM`) |
| `importacao` | `carga` (canal `arquivo` ou `api`, modo `incremental` ou `completa`, situação e contagens), `carga_alteracao` (imagem anterior cifrada, para desfazer), `carga_ocorrencia` (linhas `rejeitada`, `divergente` ou `removida`) e `pull_estado` (cursor, agenda e disjuntor do pull) |
| `documentos` | `documento` (por `pessoa_id` + `vinculo_id`), períodos, cargos, blocos e versões, ajustes, encaminhamento, conferências e devoluções, `regra_versao`, `template_versao`, `aprovacao_modelo`, `numeracao`, `emissao`, `job_pdf`, `artefato_pdf`, exclusão controlada |
| `extensoes` | extensões do PostgreSQL (`pg_trgm`, para a busca por nome) |

Gatilhos do núcleo: `revisao_fonte` de pessoa e vínculo sobe a cada
alteração, e a alteração de um histórico sobe a revisão do vínculo (prova de
revisão dos rascunhos e conferências); toda escrita no núcleo toma o bloqueio
consultivo da conferência (`CHAVE_BLOQUEIO_FONTE_DOF`); o CPF do dependente
não pode ser o do titular; `carga_alteracao` e `carga_ocorrencia` são
imutáveis.

O login do aplicativo tem só os privilégios necessários (por exemplo, sem
gravar aprovações). No núcleo ele tem `INSERT`, `UPDATE` e `DELETE`, usados
somente pela importação única: o `DELETE` remove o que uma carga incluiu
quando ela é desfeita. Ausência na carga nunca apaga registro. Operações
privilegiadas — criação do esquema, troca do banco e aprovação de modelo —
usam o papel proprietário do provisionamento, pelas CLIs.

### Instalação e troca do banco

- `npm run setup` cria o banco a partir de `esquema.sql` e só aceita um banco
  vazio (recusa qualquer banco que já tenha esquemas ou objetos). Pode importar os usuários de outra instalação a partir
  do arquivo de `npm run exportar-usuarios` (SHA-256 conferido) em vez de
  criar o administrador.
- `npm run recriar-banco` troca o banco da Produção pelo esquema novo em 9
  passos: backup com `pg_dump` verificado por restauração num cluster
  PostgreSQL temporário, cópia da configuração e do Caddyfile, exportação
  dos usuários, parada dos serviços, esvaziamento do banco, arquivamento da
  instalação atual, setup oficial com os usuários preservados, serviços de
  volta e verificação final com login de teste. Cada passo destrutivo pede
  confirmação digitada; falha a partir da parada oferece reversão a partir do
  backup. O banco novo
  começa sem servidores; os dados entram pela importação única. Contrato em
  [troca-producao.md](../specs/000-baseline/contracts/troca-producao.md),
  ensaio em [ensaio-troca.md](../specs/000-baseline/ensaio-troca.md) e
  roteiro do dia em [OPERACAO.md](OPERACAO.md).
- **A troca na Produção (T065) ainda não foi feita.** Ela depende da
  confirmação do responsável, no momento, do dia e da janela de manutenção.
  Depois dela, a aprovação dos modelos v3 é registrada no banco novo com
  `npm run aprovar-modelo` para cada tipo.

## Segurança

- **Cifragem:** AES-256-GCM para CPF, nomes da mãe e do pai, RG, título de
  eleitor, CTPS, PIS/PASEP, habilitação, logradouro, número e CEP, agência e
  conta, nome e CPF do dependente, descrição e observação do histórico
  funcional, imagem anterior das cargas e dados dos documentos (entrada,
  ajustes, cálculo e snapshots). CPF do titular e do dependente é pesquisado
  por HMAC-SHA-256 com separação de domínio. Chaves de 32 bytes em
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
- **Pull agendado da API externa:** só quando o bloco `sincronizacao` está em
  `aplicacao.json`. Roda a cada `intervaloMinutos` (padrão 720, ou seja,
  12 horas) ou nos `horarios` fixos, se informados; ao subir, faz no máximo
  um pull de recuperação. Cada pull com mudanças ou ocorrências vira uma
  carga `canal=api`; falhas seguidas suspendem as tentativas por
  `pausaDisjuntorMinutos`. `SISDOC_SINCRONIZACAO_AGENDADA=desligado`
  desativa a agenda; o pull manual do administrador continua disponível.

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
- O ensaio da troca do banco (`tests/troca-producao.test.ts`) roda o
  `recriar-banco` de ponta a ponta em recursos descartáveis e exige os
  binários do PostgreSQL 16 (`SISDOC_PG_BIN` ou o local padrão); sem eles, a
  suíte é pulada.
- A CI (`.github/workflows/ci.yml`) roda tipos, build e testes em Linux e
  Windows, sem a auditoria visual. No Linux ela instala o PostgreSQL 16 para
  o ensaio da troca; no Windows o ensaio é pulado.
- `npm run typecheck` verifica os tipos de todos os workspaces e dos testes.
