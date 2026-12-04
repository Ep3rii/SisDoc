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
  Informática: opera documentos existentes e administra importação, pull da
  API externa e usuários, mas não cria DOF/DTC (decisões [026](../decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao), [027](../decisoes/emissao-pdf-e-modelos.md#exclusao-fisica-de-documentos), [030](../decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao)).
- Há uma única instalação operacional (Produção, Windows). Testes usam apenas
  recursos descartáveis e dados fictícios.
- Emissão exige aprovação formal por tipo da regra e do template vigentes,
  registrada em `documentos.aprovacao_modelo`. Os templates v3 dos quatro
  tipos foram aprovados pelo responsável em 25/11/2026; o registro é feito no
  banco novo, logo após a troca da Produção, com `npm run aprovar-modelo`
  (decisão [029](../decisoes/emissao-pdf-e-modelos.md#aprovacao-formal)). Inferências e perfis
  provisórios não são aprovação administrativa. Texto oficial ausente não é
  inventado; recursos ausentes são sinalizados, não simulados.
- O sistema não corrige o dado: não há edição manual do cadastro. A correção
  acontece na origem e chega pela importação única. Ajustes na declaração
  continuam possíveis e não alteram o cadastro (decisão [033](../decisoes/dados-importacao-e-sincronizacao.md#ajuste-nesta-declaracao)).
- O banco da Produção ainda está no modelo antigo: a troca pelo banco novo
  (`npm run recriar-banco`, tarefa T065 da spec 000-baseline) está pendente
  e só é executada com a confirmação do responsável, no momento, do dia e da
  janela de manutenção. O banco novo começa sem servidores e os usuários são
  preservados.

Arquitetura, módulos e segurança: [ARQUITETURA.md](../ARQUITETURA.md).
Instalação: [INSTALACAO.md](../INSTALACAO.md). Operação:
[OPERACAO.md](../OPERACAO.md). Dados: [DADOS_SISDOC.md](../DADOS_SISDOC.md)
(modelo de dados alvo), `specs/000-baseline/data-model.md` (dicionário que
vale como contrato) e [DADOS_E_IMPORTACAO.md](../DADOS_E_IMPORTACAO.md).
Spec ativa: `specs/000-baseline`.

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
- **Dados:** datas funcionais sem hora; timestamps operacionais com fuso;
  valores monetários `numeric(15,2)`. Nenhuma tabela tem campo de origem e
  nenhuma feature presume de qual sistema veio um registro. Não armazenar
  valores derivados (idade, tempo de serviço, vigência). Não corrigir,
  completar nem inferir dado; não inventar datas ou campos ausentes. A
  emenda 2.0.0 da constituição (proposta em 04/12/2026; vale com a aprovação
  do PR) admite, só na importação da base de 18 tabelas, o campo de origem
  da própria fonte, a normalização de formato com aviso e o valor calculado
  recebido conferido por recálculo
  ([DADOS_E_IMPORTACAO.md](../DADOS_E_IMPORTACAO.md#importação-única-da-base-de-18-tabelas)).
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
- **Matrícula:** pertence a uma única pessoa; uma pessoa pode ter várias.
- **Vínculo:** relação funcional identificada por matrícula + número do
  vínculo; uma matrícula pode ter vários. Históricos e documentos pertencem a
  um único vínculo.
- **T/S, P/F, I/P:** licenças para tratamento de saúde, por doença em pessoa
  da família e para interesse particular.
- **PB, PV, LIC/PRE:** incorporações de tempo público, privado e de
  licença-prêmio, registradas no histórico funcional do vínculo com os tipos
  `INCORPORACAO_PUBLICA`, `INCORPORACAO_PRIVADA` e
  `INCORPORACAO_LICENCA_PREMIO`.
- **Efetivo exercício:** dias do período após deduções integrais e excessos
  de T/S e P/F.
- **Contribuição:** dias após faltas, I/P e outros, sem deduzir excessos de
  T/S e P/F.
- **Rascunho / conferido / emitido / cancelado:** estados do documento; a
  emissão grava snapshot imutável.
- **Núcleo:** schema com o cadastro usado pelas declarações (pessoa,
  matrícula, vínculo, dependente, históricos).
- **Regra provisória:** perfil de cálculo de referência, sujeito à aprovação
  da área responsável.
- **Importação única / carga:** processo único de entrada de dados, com dois
  canais (arquivo no layout do SisDoc e pull da API externa). Cada carga é
  validada antes de gravar, registra contagens e ocorrências (rejeitadas,
  divergentes, removidas na origem) e pode ser desfeita.
- **Pull:** leitura periódica da API externa (padrão: a cada 12 horas,
  configurável) que entra como carga `canal=api`.

## Modelo de dados

Hierarquia: pessoa (CPF) → matrícula → vínculo (matrícula +
`numero_vinculo`) → históricos funcional e financeiro do vínculo;
dependentes pertencem à pessoa. Dicionário em
[DADOS_SISDOC.md](../DADOS_SISDOC.md) e `specs/000-baseline/data-model.md`.

- `nucleo`: `pessoa`, `matricula`, `vinculo` (com `id` UUID referenciado
  pelos documentos), `dependente`, `historico_funcional` (licenças,
  incorporações, férias, faltas, eventos e outros tipos fixos) e
  `historico_financeiro` (períodos `SALARIO`, `COMISSAO` ou `VANTAGEM`). Cada
  registro guarda o `carga_id` da última carga que o gravou; não há campo de
  origem.
- `importacao`: `carga`, `carga_alteracao` (imagem anterior cifrada, para
  desfazer), `carga_ocorrencia` e `pull_estado`.
- `documentos`: documento (por pessoa e vínculo), períodos (com `categoria`
  e `cargo` da DTC INSS), cargos comissionados, blocos e versões, ajustes
  justificados, encaminhamento, conferências (`conferencia_dof`,
  `conferencia_dtc`) e devoluções, versões de regra e template, aprovação de
  modelo e numeração por tipo, emissão, job e artefato de PDF.
- `seguranca`: usuário, sessão (só o hash do token), auditoria append-only e
  limites de login.

O esquema antigo (afastamentos, incorporações e períodos IPAM em tabelas
próprias, origem do vínculo, staging da API e planilha legada) foi removido.
Afastamentos e incorporações vêm do histórico funcional do vínculo; os
períodos IPAM da DTC IPAM vêm só do que o analista informa no rascunho.

CPF (só números) é cifrado e seu HMAC é único; o CPF do dependente usa o
mesmo HMAC e não pode ser o do titular. Documento emitido conserva dados e
versões no snapshot mesmo após mudanças na fonte. Detalhes em
[ARQUITETURA.md](../ARQUITETURA.md#banco-de-dados).
