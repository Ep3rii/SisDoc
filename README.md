# SisDoc

Sistema da Prefeitura de São Luís (SEMAD) para buscar dados funcionais e
preparar, conferir e emitir declarações: **DOF** (Declaração de Ocorrências
Funcionais) e **DTC** IPAM, Comissionado e INSS (Declaração de Tempo de
Contribuição), com PDF, histórico e auditoria.

Busca, cálculo, prévia e emissão usam somente o banco local, alimentado por
importação de planilhas, da base legada ou, opcionalmente, por sincronização
com uma API externa. Roda em Linux e Windows: o Caddy atende os usuários em
HTTPS e encaminha para a API, que escuta HTTP só em `127.0.0.1`.

Uso operacional local autorizado desde 31/10/2026. A emissão exige aprovação
formal por tipo da regra e do template vigentes; os modelos v2 aguardam essa
aprovação, e as prévias não têm validade oficial.

## Perfis

| Perfil | Quem | Pode |
|---|---|---|
| Analista | setor de Cadastro | consultar, calcular, criar e editar rascunhos, conferir |
| Coordenador | setor de Cadastro | o mesmo, mais receber encaminhamentos, devolver e emitir |
| Administrador | Informática | operar documentos existentes (editar, conferir, emitir, cancelar, excluir), usuários, auditoria, importação/exportação, sincronização e cadastro local; **não cria** DOF/DTC |

Detalhes em [docs/OPERACAO.md](docs/OPERACAO.md).

## Estrutura do monorepo

| Pasta | Conteúdo |
|---|---|
| `apps/api` | API NestJS 12 (PostgreSQL 16, sem ORM), instalador, CLIs e esquema do banco |
| `apps/web` | interface React/Vite, servida pela API |
| `packages/contratos` | schemas Zod e tipos compartilhados |
| `packages/calculo` | motor puro de cálculo DOF/DTC (API e navegador) |
| `packages/templates` | HTML das prévias e emissões, versionados |
| `scripts` | executor de testes, diagnóstico da instalação, gerador de modelos |
| `ops` | modelos de serviço (systemd, WinSW) e `Caddyfile` |
| `tests` | testes Vitest/Playwright com dados sintéticos |
| `referencias` | modelos de importação e API simulada (sintéticos) |
| `Modelos e Documentação` | requisitos originais, regras de cálculo e guia descritivo |
| `docs` | documentação (mapa abaixo) |

## Início rápido

### Rodar localmente (desenvolvimento)

Windows ou Linux x64, Node.js 24, sem administrador, PostgreSQL instalado nem
Caddy:

```sh
npm ci
npx playwright install chromium   # PDFs; no Linux: --with-deps
npm run dev                       # abre em https://localhost:8443 (Ctrl+C encerra)
```

Na primeira vez, `scripts/dev.cjs` compila, cria um PostgreSQL 16 embutido,
roda o instalador real e gera um certificado autoassinado (OpenSSL; o Git for
Windows já traz) numa pasta fora do checkout (`%PUBLIC%\SisDoc-dev` ou
`/var/tmp/sisdoc-dev-<usuário>`; mude com `SISDOC_DEV_RAIZ`). O login inicial
aparece no terminal e fica em `dev.json` nessa pasta. Nas execuções seguintes
ele só recompila se houver fontes alteradas e sobe banco, API e um proxy HTTPS
que faz o papel do Caddy. Para recomeçar do zero, apague a pasta. Portas:
`SISDOC_DEV_PORTA_PROXY` (8443), `SISDOC_DEV_PORTA_API` (3543),
`SISDOC_DEV_PORTA_BANCO` (54329). Não use na Produção.

### Desenvolvimento e testes

Node.js 24 x64 e npm, em Linux ou Windows, num checkout com caminho ASCII
(nunca no checkout de Produção; use um worktree descartável):

```sh
npm ci
npx playwright install chromium   # no Linux: --with-deps
npm run typecheck
npm test                          # build + testes com PostgreSQL descartável
npm run test:visual               # auditoria visual (saídas não versionadas)
```

Os testes usam dados sintéticos e clusters PostgreSQL descartáveis, nunca a
configuração ou o banco reais. A CI roda em Linux e Windows
(`.github/workflows/ci.yml`), sem a auditoria visual.

### Instalação

`npm run setup` cria o banco a partir do esquema consolidado, a configuração e
o administrador inicial; não instala PostgreSQL, Caddy nem serviços. Para
ligar uma instalação existente use os serviços (`systemctl` ou
`Start-Service`), nunca o setup. Passo a passo em
[docs/INSTALACAO.md](docs/INSTALACAO.md).

Configuração, senhas, chaves e certificados ficam fora do Git; não os
publique nem cole em logs.

## Documentação

| Documento | Conteúdo |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | histórico de entregas |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | componentes, módulos, banco, segurança, workers e testes |
| [docs/INSTALACAO.md](docs/INSTALACAO.md) | pré-requisitos, setup, serviços, Caddy, ligar/atualizar, verificação, backup |
| [docs/OPERACAO.md](docs/OPERACAO.md) | perfis, fluxos DOF/DTC, administração, aprovação de modelos, falhas comuns |
| [docs/DADOS_E_IMPORTACAO.md](docs/DADOS_E_IMPORTACAO.md) | formatos, validação, Legado, sincronização, exportação |
| [docs/DADOS_SISDOC.md](docs/DADOS_SISDOC.md) | modelo de dados alvo (pessoa, matrícula, vínculo, históricos) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | pendências e planos |
| [docs/decisoes/](docs/decisoes/README.md) | decisões registradas |
| [docs/ia/](docs/ia/CONTEXTO.md) | contexto, invariantes e regras de cálculo para agentes de IA |
| [Guia descritivo](Modelos%20e%20Documentação/guia_descritivo_declaracoes_funcionais_e_tempo_contribuicao.md) | descrição das declarações |

## Licença

Código distribuído sob a licença [MIT](LICENSE). Para relatar uma vulnerabilidade, veja a
[política de segurança](SECURITY.md).
