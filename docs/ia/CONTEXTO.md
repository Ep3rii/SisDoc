# Contexto para agentes

Resumo para qualquer agente de IA que trabalhe no SisDoc. Leia também
[INVARIANTES.md](INVARIANTES.md) (regras que nunca podem ser quebradas) e
[REGRAS_CALCULO.md](REGRAS_CALCULO.md).

## Fontes de verdade

- **Constituição:** `.specify/memory/constitution.md` vale para toda spec,
  plano, tarefa e código novos. Fluxo SDD pelos comandos spec-kit em
  `.claude/skills/speckit-*` (`specify` → `clarify` → `plan` → `tasks` →
  `analyze` → `implement`).
- **Requisitos originais** em `Modelos e Documentação/`: prompt de construção
  (`PROMPT_CONSTRUCAO_APLICACAO_DOF_DTC.md`), regras de cálculo
  (`REGRAS_E_BASES_DE_CALCULO_DOF_DTC.md`), guia descritivo das declarações e
  protótipo visual. Este contexto não substitui suas condições de aceite.
- **Decisões** vigentes em `docs/decisoes/`; histórico no
  [CHANGELOG](../../CHANGELOG.md); pendências no [ROADMAP](../ROADMAP.md).
- **Código e testes** prevalecem sobre a documentação: confirme o
  comportamento antes de afirmar algo. Conflito entre decisão, constituição e
  código deve ser explicitado, não resolvido por suposição.

## O sistema

Sistema da Prefeitura de São Luís (SEMAD) para agilizar a busca de dados
funcionais e preparar, conferir e emitir DOF, DTC IPAM, DTC Comissionado e
DTC INSS, com PDF, histórico e auditoria. Busca, cálculo, prévia e emissão
usam somente o banco local; só o módulo de sincronização acessa fonte externa.
O motor de cálculo é puro e compartilhado entre API e navegador.

- Usuários: setor de Cadastro (analista, coordenador). O administrador é da
  Informática: opera documentos existentes e administra cadastro, importação,
  sincronização e usuários, mas não cria DOF/DTC (decisões [026](../decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao), [027](../decisoes/emissao-pdf-e-modelos.md#exclusao-fisica-de-documentos), [030](../decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao)).
- Há uma única instalação operacional (Produção, Windows). Testes usam apenas
  recursos descartáveis e dados fictícios.
- Emissão exige aprovação formal por tipo da regra e do template vigentes; os
  templates v2 aguardam aprovação própria (decisão [029](../decisoes/emissao-pdf-e-modelos.md#modelos-oficiais-versionados)). Inferências e perfis
  provisórios não são aprovação administrativa. Texto oficial ausente não é
  inventado; recursos ausentes são sinalizados, não simulados.
- Ajustes na declaração não alteram o cadastro; a correção do cadastro local
  é ação separada do administrador (decisão [033](../decisoes/dados-importacao-e-sincronizacao.md#ajuste-nesta-declaracao)).

Arquitetura, módulos e segurança: [ARQUITETURA.md](../ARQUITETURA.md).
Instalação: [INSTALACAO.md](../INSTALACAO.md). Operação:
[OPERACAO.md](../OPERACAO.md). Dados: [DADOS_E_IMPORTACAO.md](../DADOS_E_IMPORTACAO.md).

## Convenções

- **Stack:** Node.js 24 (`.nvmrc`), TypeScript, NestJS, React/Vite,
  PostgreSQL 16 sem ORM, Zod, Vitest, Playwright/Chromium, Caddy. Não
  introduzir Docker, Redis, microsserviços, ORM, SSO ou outro banco sem
  decisão. Linux e Windows são suportados.
- **Estrutura:** `apps/api`, `apps/web`, `packages/{contratos,calculo,templates}`,
  `scripts/`, `ops/`, `tests/`, `docs/`, `referencias/`. O backend
  serve o build do frontend.
- **API:** prefixo `/api/v1`, erros Problem Details, paginação por cursor com
  limite máximo de 50 (salvo contratos específicos). Rotas funcionais exigem
  autenticação e autorização no servidor.
- **Banco:** estado completo em `apps/api/src/esquema/esquema.sql`; não há
  migrações. Mudança de estrutura = script SQL revisado + `esquema.sql` no
  mesmo commit (OP-03).
- **Dados:** datas funcionais sem hora; timestamps operacionais com fuso.
  Preservar matrícula original, normalizada, sufixo e origem. Não inventar
  datas ou campos ausentes.
- **Mensagens** explícitas e acionáveis em português; não ocultar dados
  ausentes, falhas de infraestrutura ou regras indefinidas.
- **Versionamento de conteúdo:** templates, regras e blocos são versionados;
  o snapshot registra suas versões.
- **Código:** JSDoc em funções nomeadas e métodos, explicando contrato,
  efeitos e referências não óbvias; comentários de domínio citam a seção do
  documento de regras. Não gerar comentários genéricos.
- **Testes:** `npm test` (PostgreSQL descartável, nunca a configuração real);
  verificar limiares e fluxos completos, não só a presença de componentes.
  CI em Linux e Windows.
- **Git:** commits descritivos em português; desenvolvimento em worktree
  descartável, nunca no checkout de Produção (OP-01).

## Glossário

- **DOF:** Declaração de Ocorrências Funcionais, com um período.
- **DTC IPAM:** Declaração de Tempo de Contribuição, Anexo III, até quatro
  períodos.
- **DTC Comissionado:** Anexo VIII, até três cargos em comissão e quatro
  períodos; regras de cálculo inferidas.
- **DTC INSS:** até quatro períodos, categoria funcional, afastamentos,
  documentação e observações; textos oficiais dependem de modelo aprovado.
- **Pessoa:** identidade consolidada por CPF, sem inferir ligações ambíguas.
- **Vínculo:** relação funcional identificada por origem e matrícula; uma
  pessoa pode ter vários.
- **T/S, P/F, I/P:** licenças para tratamento de saúde, por doença em pessoa
  da família e para interesse particular.
- **PB, PV, licença-prêmio:** incorporações, informadas com convenção e
  origem explícitas.
- **Efetivo exercício:** dias do período após deduções integrais e excessos
  de T/S e P/F.
- **Contribuição:** dias após faltas, I/P e outros, sem deduzir excessos de
  T/S e P/F.
- **Rascunho / conferido / emitido / cancelado:** estados do documento; a
  emissão grava snapshot imutável.
- **Núcleo / Legado:** schema canônico usado pelas declarações / cópia fiel
  das planilhas importadas, sem conversão automática.
- **Regra provisória:** perfil de cálculo de referência, sujeito à aprovação
  da área responsável.
- **Lote:** unidade rastreável de importação ou sincronização, com
  contagens, estado e erros minimizados.

## Modelo de dados

O modelo canônico separa pessoa, vínculo e eventos, com UUID nas entidades.

- `nucleo`: pessoa, vínculo, evento funcional, afastamento, incorporação,
  período IPAM, histórico funcional/financeiro, lotes de importação e
  sincronização, staging da API. Dados sincronizados preservam origem,
  identificador, hash, instante e remoção na fonte.
- `documentos`: documento, períodos (com `categoria` e `cargo` da DTC INSS),
  cargos comissionados, blocos e versões, ajustes justificados,
  encaminhamento, conferências (`conferencia_dof`, `conferencia_dtc`) e
  devoluções, versões de regra e template, aprovação de modelo e numeração
  por tipo, emissão, job e artefato de PDF.
- `seguranca`: usuário, sessão (só o hash do token), auditoria append-only e
  limites de login.
- `legado`: lotes e linhas das planilhas, cifrados.

CPF normalizado é cifrado e seu HMAC é único. Chaves de vínculo incluem a
origem. Documento emitido conserva dados e versões no snapshot mesmo após
mudanças na fonte. Detalhes em [ARQUITETURA.md](../ARQUITETURA.md#banco-de-dados).
