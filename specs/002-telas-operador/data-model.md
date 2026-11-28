# Modelo de dados: 002-telas-operador

Esta feature **não cria nem altera** tabelas, colunas, tipos ou obrigatoriedades. O
dicionário contratual continua em [specs/000-baseline/data-model.md](../000-baseline/data-model.md),
e nenhum item dele muda. Este arquivo registra:

1. as entidades consumidas e o que cada fatia lê delas;
2. as situações do documento, com a máquina de estados antes e depois das Clarifications;
3. a matriz de permissões antes e depois (perfil × ação);
4. os campos de leitura novos nas respostas da API;
5. o que fica no navegador.

A única exceção possível é o pacote B1/B2 ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md)),
que troca corpos de função e cria uma trigger, sem mudar o dicionário, e só entra com decisão
do responsável.

## 1. Entidades consumidas

| Entidade | Tabelas (esquema) | Uso nesta feature | Leitura nova |
| --- | --- | --- | --- |
| Pessoa | `nucleo.pessoa` | busca (nome, `cpf_hash`), ficha, rótulos | `cpfMascarado` na busca; rótulo em "Continuar de onde parei" e no alvo da auditoria |
| Matrícula, vínculo | `nucleo.matricula`, `nucleo.vinculo` | busca, ficha, filtro por matrícula em emitidos e auditoria | filtro por matrícula pela pessoa (não há índice em `documento.vinculo_id`) |
| Históricos funcional e financeiro, dependentes | `nucleo.historico_funcional`, `nucleo.historico_financeiro`, `nucleo.dependente` | abas da ficha, painel "Histórico funcional no período" | nenhuma (só exibição: rótulos, acentos, R$; o dado gravado não muda) |
| Documento (DOF, DTC) | `documentos.documento`, `documento_periodo`, `documento_bloco`, `documento_cargo_comissionado`, `ajuste_campo` | assistente, revisão, listas, contadores | flags de ação e elegibilidade por item; gravação única da DOF |
| Encaminhamento | `documentos.encaminhamento_dof` | Encaminhadas, "Aguardando minha conferência", retirar, devolver | destinatário e data na lista; DTC só com B2 |
| Conferência e devolução | `conferencia_dof`, `conferencia_dtc`, `devolucao_conferido_dof`, `devolucao_conferido_dtc` | revisão, faixa da devolução, registro literal da conferência (pelo autor, por coordenador ou sem conferência) | última devolução da DTC; quem devolveu e quando na lista |
| Emissão | `documentos.emissao`, `emissao_aprovacao`, `job_pdf`, `artefato_pdf`, `numeracao` | Documentos emitidos, fila, resumo | busca com filtros e cursor; `conferencia` (`autor`, `coordenador`, `sem_conferencia`), `conferidoPorNome`, `conferidoEm`, `autorNome` |
| Aprovação de modelo | `documentos.aprovacao_modelo`, `template_versao`, `regra_versao` | aviso "Emissão indisponível" antes da revisão | `modeloAprovado` por tipo em `/pendencias` |
| Exclusão | `documentos.exclusao_documento` | estado "Exclusão em andamento" e painel do admin | contagens pendente e com falha |
| Importação | `importacao.carga`, `carga_ocorrencia`, `pull_estado` | área Dados, painel do admin | última carga e próxima atualização no painel |
| Usuário, auditoria | `seguranca.usuario`, `seguranca.auditoria` | Administração, auditoria filtrada | nome e matrícula do usuário, frase, alvo legível; usuários bloqueados (`bloqueado_ate`) |

## 2. Situações do documento

### 2.1 Status gravado e situação exibida

O banco guarda quatro status (`documento_status_check`, `esquema.sql:1114`): `rascunho`,
`conferido`, `emitido`, `cancelado`. As situações que a tela mostra, sempre no feminino, são
derivadas na leitura pela classificação de `lista-documentos.ts` (nada derivado é gravado,
princípio III):

| Situação exibida | Regra |
| --- | --- |
| Rascunho | `status = 'rascunho'`, sem encaminhamento ativo e sem devolução posterior à última atualização |
| Encaminhada | `status = 'rascunho'` com `encaminhamento_dof` ativo (`recolhido_em IS NULL`) |
| Devolvida | `status = 'rascunho'` com retorno (encaminhamento encerrado pelo destinatário, ou devolução de conferida) e `atualizado_em <= data do retorno` |
| Conferida | `status = 'conferido'` |
| Emitida | `status = 'emitido'` |
| Cancelada | `status = 'cancelado'` (emissão cancelada pelo admin) |

Transições permitidas pelo banco (`validar_documento`, `esquema.sql:680-683`): rascunho →
conferido; conferido → rascunho (devolução) ou emitido; emitido → cancelado. Não existe
rascunho → emitido: a emissão direta passa por conferido dentro da mesma transação (R2).

### 2.2 Antes das Clarifications (hoje)

```mermaid
stateDiagram-v2
  [*] --> Rascunho: criar (analista, coordenador) + motivo
  Rascunho --> Encaminhada: encaminhar DOF (autor ou admin)
  Encaminhada --> Rascunho: retirar (autor, quem encaminhou ou admin) + motivo
  Encaminhada --> Devolvida: devolver (destinatário ou admin) + motivo
  Encaminhada --> Conferida: conferir (destinatário, autor ou admin)
  Rascunho --> Conferida: conferir (autor; admin; DTC também qualquer coordenador)
  Devolvida --> Rascunho: editar (autor) + motivo
  Conferida --> Devolvida: devolver conferida (DOF: coordenador autor/destinatário ou admin; DTC: qualquer coordenador ou admin) + motivo
  Conferida --> Emitida: emitir (coordenador no próprio/encaminhado/DTC; admin qualquer)
  Emitida --> Cancelada: cancelar (admin) + motivo
```

| De → Para | Quem dispara hoje | Ação da matriz |
| --- | --- | --- |
| — → Rascunho | analista, coordenador; motivo exigido na DOF | `criar_rascunho` |
| Rascunho → Rascunho (salvar) | autor; rascunho compartilhado; admin em qualquer um | `editar_rascunho` |
| Rascunho → Encaminhada (só DOF) | autor ou admin; destinatário coordenador | `editar_rascunho` |
| Encaminhada → Rascunho (retirar) | autor, quem encaminhou ou admin | `editar_rascunho` |
| Encaminhada → Devolvida | coordenador destinatário ou admin | `receber_encaminhamento` |
| Rascunho/Encaminhada → Conferida | DOF: autor, coordenador destinatário, admin. DTC: autor analista, qualquer coordenador ou admin | `conferir` |
| Conferida → Devolvida | DOF: coordenador autor ou destinatário, admin. DTC: qualquer coordenador ou admin | `receber_encaminhamento` |
| Conferida → Emitida | coordenador (próprio, encaminhado a ele, DTC conferida); admin qualquer | `emitir` |
| Emitida → Cancelada | admin | `cancelar_emitido` |
| qualquer → excluído (físico) | admin, com número digitado | `administrar_documentos` |

### 2.3 Depois das Clarifications

```mermaid
stateDiagram-v2
  [*] --> Rascunho: criar (analista, coordenador), sem motivo
  Rascunho --> Encaminhada: enviar para conferência (autor) — DTC só com B2
  Encaminhada --> Rascunho: retirar (autor ou quem encaminhou) + motivo
  Encaminhada --> Devolvida: devolver ao autor (coordenador destinatário) + motivo
  Encaminhada --> Conferida: conferir (coordenador destinatário)
  Rascunho --> Conferida: conferir (autor, analista ou coordenador, DOF e DTC; coordenador também DTC de qualquer autor)
  Devolvida --> Rascunho: corrigir (autor) + motivo
  Conferida --> Devolvida: devolver (coordenador) + motivo
  Conferida --> Emitida: emitir (coordenador; analista no próprio, com B1)
  Rascunho --> Emitida: emitir agora = conferência do emitente + emissão, numa transação (coordenador; analista no próprio, com B1)
  Emitida --> Cancelada: cancelar (admin) + motivo
```

| De → Para | Fatia 2 (sem banco) | Fatia 3 (com B1/B2) |
| --- | --- | --- |
| — → Rascunho | analista, coordenador; **motivo dispensado** (sem motivo, texto fixo "Criação do rascunho de DOF/DTC.") | igual |
| Rascunho → Rascunho (salvar) | autor ou rascunho compartilhado (analista, coordenador); motivo obrigatório; **admin não** | igual |
| Rascunho → Encaminhada | DOF: autor; destinatário coordenador. DTC: paliativo (conferência do autor, R4) | DOF e DTC: autor |
| Encaminhada → Rascunho (retirar) | autor ou quem encaminhou | igual, também DTC |
| Encaminhada → Devolvida | coordenador destinatário | igual, também DTC |
| → Conferida | coordenador (próprio, encaminhado a ele, DTC de qualquer autor); **analista no próprio documento, DOF e DTC** (decisão de 27/11/2026; outro autor → 404) | igual; destinatário da DTC encaminhada |
| Conferida → Devolvida | coordenador (DOF: autor ou destinatário, regra do banco; DTC: qualquer) | igual (opcional: qualquer coordenador na DOF) |
| Conferida → Emitida | coordenador (próprio, encaminhado, conferidos visíveis, inclusive DOF conferida pelo autor sem encaminhamento) | também analista no próprio (inclusive o que ele mesmo conferiu: "Conferida pelo autor") |
| Rascunho → Emitida (direta) | coordenador no próprio documento | também analista no próprio; recusada com encaminhamento aberto (P6) |
| Emitida → Cancelada | admin | igual |
| excluir | admin | igual |
| **admin** | só consulta; nenhuma transição de rascunho, conferência, devolução ou emissão | igual |

### 2.4 Registro literal da conferência (FR-015b)

Derivado na leitura, sem coluna nova e sem gravar valor derivado (decisão do responsável de
27/11/2026; [research.md](research.md) R2):

| Pergunta | Fonte |
| --- | --- |
| Quem emitiu e quando | `emissao.emitido_por`, `emissao.emitido_em` |
| Quem preparou | `documento.criado_por` |
| Quem conferiu e quando | `documento.conferido_por`, `documento.conferido_em`; `conferencia_dof/dtc` da revisão emitida |
| Indicação da conferência (`conferencia`) | `coordenador` se `conferido_por ≠ criado_por`; senão `sem_conferencia` se a conferência foi gravada no mesmo ato da emissão (emissão direta: `documento.conferido_em >= emissao.emitido_em`, porque `conferido_em` usa `clock_timestamp()` e `emitido_em` usa `now()`, o início da transação, `esquema.sql:1007, 1027, 1190`); senão `autor` |
| Registro imutável | `assinaturas.autor/conferente/emitente`, que o snapshot cifrado **já** grava (sem mudança de contrato); `documento.conferido_por/conferido_em`, protegidos por `validar_documento` (`esquema.sql:698-700`); `conferencia_dof/dtc`, imutáveis. A auditoria da emissão direta leva `detalhes.direta = true` (rastro, não fonte da indicação) |

Leitura na tela:

| `conferencia` | Texto |
| --- | --- |
| `coordenador` | "Conferida por {nome} em dd/mm/aaaa" (inclui o coordenador destinatário que emite direto, P5) |
| `autor` | "Conferida pelo autor em dd/mm/aaaa" (o autor conferiu em ato próprio; quem emitiu aparece na linha da emissão) |
| `sem_conferencia` | "Emitida sem conferência" (o autor emitiu direto, sem passar por "Conferir") |

## 3. Matriz de permissões (perfil × ação)

✅ = permitido; — = não; "próprio" = só documento com `criado_por` = sessão.

| Ação | Analista hoje | Analista depois | Coordenador hoje | Coordenador depois | Admin hoje | Admin depois |
| --- | --- | --- | --- | --- | --- | --- |
| `consultar_pessoa`, `calcular`, `consultar_documentos`, `consultar_emissoes`, `consultar_situacao_sincronizacao` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `criar_rascunho` | ✅ | ✅ (sem motivo no 1º salvamento) | ✅ | ✅ | — | — |
| `editar_rascunho` | ✅ | ✅ | ✅ | ✅ | ✅ | **—** |
| `receber_encaminhamento` (devolver) | — | — | ✅ | ✅ | ✅ | **—** |
| `conferir` | ✅ | ✅ próprio (DOF e DTC) | ✅ | ✅ | ✅ | **—** |
| `emitir` | — | **✅ próprio (fatia 3, B1)** | ✅ | ✅ | ✅ | **—** |
| `cancelar_rascunho` (sem endpoint, D10) | ✅ | ✅ | ✅ | ✅ | ✅ | **—** |
| `cancelar_emitido` | — | — | — | — | ✅ | ✅ |
| `administrar_documentos` (excluir) | — | — | — | — | ✅ | ✅ |
| `historico_terceiros`, `pesquisa_avancada` | — | — | ✅ | ✅ | ✅ | ✅ |
| `gerenciar_blocos`, `gerenciar_templates`, `gerenciar_usuarios`, `consultar_auditoria`, `administrar_importacao`, `administrar_sincronizacao` | — | — | — | — | ✅ | ✅ |

Descrição dos perfis na tela de usuários (FR-028), tirada desta matriz:

- **Analista**: consulta servidores; prepara DOF e DTC; confere os próprios documentos;
  encaminha ao coordenador quando quer revisão; emite os próprios documentos (com B1).
- **Coordenador**: também recebe encaminhamentos, confere, devolve com motivo e emite; vê as
  emissões de todos.
- **Administrador**: consulta documentos; cuida de dados, usuários e auditoria; cancela e
  exclui emissões; não prepara, não confere e não emite.

## 4. Campos de leitura novos nas respostas

| Resposta | Campos novos | Contrato |
| --- | --- | --- |
| `GET /servidores` | `cpfMascarado` no lugar de `cpf` | [servidores-busca](contracts/servidores-busca.md) |
| `GET /documentos/lista`, `GET /dtc` | `encaminhamento`, `devolucao` (quem e quando), `conferencia`, `acoes`, `emissao` (elegível e motivo) | [listas-documentos](contracts/listas-documentos.md) |
| `GET /dtc/:id/ultima-devolucao` (novo) | `devolucao: { devolvidoPorNome, devolvidoEm, origem, motivo }` | [dtc-encaminhamento-e-devolucao](contracts/dtc-encaminhamento-e-devolucao.md) |
| `GET /emissoes/:id`, resposta de emitir | `autorNome`, `conferencia` (`autor`, `coordenador`, `sem_conferencia`), `conferidoPorNome`, `conferidoEm` | [permissoes-e-emissao](contracts/permissoes-e-emissao.md) |
| `GET /emissoes` (novo) | página com cursor e os campos acima | [emitidos-busca](contracts/emitidos-busca.md) |
| `GET /pendencias`, `GET /recentes`, `GET /admin/painel` (novos) | contagens por perfil, rótulos dos recentes, painel do admin | [pendencias](contracts/pendencias.md) |
| `GET /admin/auditoria` | `em`, `frase`, `usuarioNome`, `usuarioMatricula`, `alvo` | [auditoria](contracts/auditoria.md) |
| Snapshot cifrado da emissão | nenhum (já grava `assinaturas.autor/conferente/emitente`) | [permissoes-e-emissao](contracts/permissoes-e-emissao.md) §7 |
| `PATCH /documentos/:id/completo` (novo) | `salvoEm`, `secoesAlteradas` | [rascunho-dof-gravacao](contracts/rascunho-dof-gravacao.md) |

## 5. O que fica no navegador

| Armazenamento | Conteúdo permitido | Proibido |
| --- | --- | --- |
| URL (hash) | UUIDs, abas, etapas, tipos, situações, datas e número de documento | CPF, nome, matrícula de servidor, termo de busca |
| `document.title` | nome da tela | qualquer dado pessoal |
| Memória da SPA (aba aberta) | termo de busca (perdido no F5, P1 aceita em 27/11/2026) e filtros por nome, CPF ou matrícula | — |
| `history.state` | pilha de cursores (UUIDs, ids numéricos), seleção da fila (UUIDs) | dado pessoal |
| `localStorage` | `sisdoc:recentes:{usuarioId}` com `{ t, id, v?, em }` (até 5); preferências de tela | nome, CPF, matrícula, termo |
| `sessionStorage` | nada novo | termo de busca (P1) |
