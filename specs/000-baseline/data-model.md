# Dicionário de dados do SisDoc (contrato)

> Contrato do banco conforme a constituição ("Restrições de modelagem"): mudança de
> tabela, coluna, tipo, tamanho ou obrigatoriedade exige atualizar este arquivo no mesmo PR.
> Referência de negócio: [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md). Decisões de
> tradução física: [research.md](research.md) (R1 a R6). Fonte física única:
> `apps/api/src/esquema/esquema.sql`; o teste `tests/esquema-baseline.test.ts` lê as tabelas
> deste arquivo e falha se as colunas, os tipos ou a obrigatoriedade divergirem do banco criado.

**Legenda**: PK chave primária · FK chave estrangeira · OBR obrigatório (S/N) ·
🔒 cifrado em repouso · # HMAC para busca/unicidade.
**Tipos**: `TEXTO(n)` = texto com no máximo *n* caracteres (validado antes de cifrar quando
🔒); `DATA`; `INTEIRO`; `DECIMAL(15,2)`; `HORA`; `UUID`; `MOMENTO` = data e hora com fuso.

**Regras gerais**

- Nenhuma tabela tem campo de origem (sistema legado de procedência).
- `carga_id` (FK → `importacao.carga`) registra a última carga que gravou o registro.
- Não se armazena: idade, tempo de serviço, mapa anual, indicador de vigente, salário base
  vigente. Vigente = `data_fim` vazia.
- CPF só com números, 11 dígitos, dígitos verificadores válidos.
- **Nome físico das colunas 🔒**: nome lógico + `_cifrado` (`bytea`), ou `_cifrada` quando o
  nome é feminino (`habilitacao_cifrada`, `agencia_cifrada`, `conta_corrente_cifrada`,
  `descricao_cifrada`, `observacao_cifrada`). Coluna # tem ainda `<nome>_hash` (HMAC, 32 bytes).
  No dependente, `nome` → `nome_cifrado`.
- `revisao_fonte` (pessoa e vínculo) incrementa a cada gravação — inclusive quando um
  histórico do vínculo muda — e alimenta a prova de revisão dos rascunhos.

## Esquema `nucleo` — dados funcionais e históricos

### `pessoa` (1 por CPF)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | UUID | S | PK (física; ver R1) |
| cpf | TEXTO(11) 🔒 # | S | Único (pelo HMAC). Lógico: PK do DADOS_SISDOC.md |
| nome | TEXTO(120) | S | Em claro para busca; também guardado normalizado na coluna de apoio `nome_busca` (texto obrigatório, índice trigram), que não tem linha própria aqui |
| data_nascimento | DATA | S | |
| sexo | TEXTO(1) | N | `F` ou `M` |
| estado_civil | TEXTO(20) | N | |
| nacionalidade | TEXTO(30) | N | |
| naturalidade | TEXTO(60) | N | Cidade / UF |
| nome_mae | TEXTO(120) 🔒 | N | |
| nome_pai | TEXTO(120) 🔒 | N | |
| rg_numero | TEXTO(20) 🔒 | N | |
| rg_orgao_emissor | TEXTO(15) | N | |
| rg_data_expedicao | DATA | N | |
| titulo_eleitor | TEXTO(15) 🔒 | N | |
| titulo_zona | TEXTO(5) | N | |
| titulo_secao | TEXTO(5) | N | |
| ctps_numero | TEXTO(10) 🔒 | N | |
| ctps_serie | TEXTO(10) | N | |
| pis_pasep | TEXTO(14) 🔒 | N | |
| habilitacao | TEXTO(15) 🔒 | N | Exibição "Não consta" quando vazio |
| end_logradouro | TEXTO(100) 🔒 | N | |
| end_numero | TEXTO(10) 🔒 | N | |
| end_bairro | TEXTO(60) | N | |
| end_cidade | TEXTO(60) | N | |
| end_uf | TEXTO(2) | N | Duas letras maiúsculas |
| end_cep | TEXTO(8) 🔒 | N | Só números |
| forma_pagamento | TEXTO(20) | N | |
| banco | TEXTO(40) | N | |
| agencia | TEXTO(10) 🔒 | N | |
| conta_corrente | TEXTO(15) 🔒 | N | |
| sindicato | TEXTO(60) | N | Exibição "Não filiado" quando vazio |
| revisao_fonte | INTEIRO | S | Começa em 1 e incrementa a cada gravação (gatilho; prova de revisão de rascunhos) |
| carga_id | UUID | N | FK → importacao.carga |
| atualizado_em | MOMENTO | S | |

### `matricula` (1 por matrícula)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK. Sem espaços nas pontas |
| pessoa_id | UUID | S | FK → pessoa.id (lógico: `cpf`). Uma pessoa, N matrículas. (`matricula`, `pessoa_id`) é único, para a FK do vínculo |
| matricula_2 | TEXTO(15) | N | Identificador alternativo; único quando informado |
| carga_id | UUID | N | FK → importacao.carga |

### `vinculo` (1 por vínculo da matrícula)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK, FK → matricula |
| numero_vinculo | INTEIRO | S | PK. ≥ 1 |
| id | UUID | S | Identificador interno único, estável entre cargas; usado pelos documentos (FK de `documentos`) |
| pessoa_id | UUID | S | Redundante e garantido por FK (`matricula`, `pessoa_id`) → matricula, com `ON UPDATE CASCADE`; (`id`, `pessoa_id`) é único e permite aos documentos referenciar o vínculo |
| situacao | TEXTO(20) | S | |
| categoria | TEXTO(40) | N | |
| regime_juridico | TEXTO(30) | S | |
| tipo_vinculo | TEXTO(30) | N | |
| motivo | TEXTO(60) | N | |
| data_nomeacao | DATA | N | |
| data_posse | DATA | N | |
| data_exercicio | DATA | N | |
| data_admissao | DATA | S | |
| data_desligamento | DATA | N | Vazio = ativo; ≥ data_admissao |
| cargo_codigo | TEXTO(10) | S | |
| cargo_descricao | TEXTO(100) | S | |
| cargo_cbo | TEXTO(10) | N | |
| classe | TEXTO(10) | N | |
| nivel | TEXTO(10) | N | |
| referencia | TEXTO(10) | N | |
| codigo_orgao | TEXTO(10) | N | |
| orgao | TEXTO(100) | N | Lotação |
| orgao_vinculacao | TEXTO(100) | N | Origem a confirmar (pendência de lotação) |
| setor_sigla | TEXTO(15) | N | |
| setor | TEXTO(100) | N | |
| unidade_exercicio | TEXTO(100) | N | Origem a confirmar (pendência de lotação) |
| turno | TEXTO(15) | N | |
| jornada_semanal | INTEIRO | N | Horas; 1 a 168 |
| horario_inicio | HORA | N | |
| horario_fim | HORA | N | |
| vinculo_anterior | TEXTO(30) | N | |
| vinculo_posterior | TEXTO(30) | N | |
| revisao_fonte | INTEIRO | S | Começa em 1; incrementa a cada gravação do vínculo e a cada inclusão, alteração ou exclusão de histórico dele (gatilhos). Prova de revisão de rascunhos |
| carga_id | UUID | N | FK → importacao.carga |

### `dependente` (N por pessoa)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| pessoa_id | UUID | S | PK, FK → pessoa.id (lógico: `cpf_titular`) |
| seq | INTEIRO | S | PK. ≥ 1 |
| nome | TEXTO(120) 🔒 | S | |
| cpf_dependente | TEXTO(11) 🔒 # | N | Único por titular (pelo HMAC); ≠ CPF do titular (gatilho) |
| parentesco | TEXTO(20) | S | |
| data_nascimento | DATA | S | |
| carga_id | UUID | N | FK → importacao.carga |

### `historico_funcional` (N por vínculo)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, ≥ 1. Vem da carga (R3) |
| matricula | TEXTO(10) | S | FK → vinculo |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo | TEXTO(30) | S | Valores abaixo |
| data_inicio | DATA | S | |
| data_fim | DATA | N | ≥ data_inicio |
| dias | INTEIRO | N | ≥ 0 |
| descricao | TEXTO(255) 🔒 | N | |
| codigo_ocorrencia | TEXTO(5) | N | |
| portaria | TEXTO(15) | N | |
| aquisitivo_inicio | DATA | N | Só `FERIAS` |
| aquisitivo_fim | DATA | N | Só `FERIAS`; ≥ aquisitivo_inicio |
| situacao | TEXTO(30) | N | Só `FERIAS`: `GOZADAS`, `PARCIAL`, `PROGRAMADA` |
| terco_constitucional | TEXTO(1) | N | Só `FERIAS`: `S` ou `N` |
| evento_setor | TEXTO(100) | N | Só `EVENTO` (R5) |
| evento_cargo | TEXTO(100) | N | Só `EVENTO` |
| evento_referencia | TEXTO(10) | N | Só `EVENTO` |
| evento_jornada_semanal | INTEIRO | N | Só `EVENTO`; horas, 1 a 168 |
| observacao | TEXTO(255) 🔒 | N | |
| carga_id | UUID | N | FK → importacao.carga |

**`tipo`**: `LICENCA_PREMIO`, `LICENCA_SAUDE`, `LICENCA_SEM_REMUNERACAO`,
`INCORPORACAO_PUBLICA` (PB: tempo de serviço público averbado), `INCORPORACAO_PRIVADA`
(PV: tempo de serviço privado averbado), `INCORPORACAO_LICENCA_PREMIO` (LIC/PRE: licença-prêmio
contada como tempo),
`LICENCA_CAPACITACAO`, `LICENCA_OUTRA`, `FERIAS`, `FALTA`, `ABONO`, `PROMOCAO`,
`PROGRESSAO`, `EVENTO`, `REGISTRO_GERAL`, `OBSERVACAO`. Só muda por spec.

### `historico_financeiro` (N por vínculo)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, ≥ 1. Vem da carga (R3) |
| matricula | TEXTO(10) | S | FK → vinculo |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo | TEXTO(20) | S | `SALARIO`, `COMISSAO` ou `VANTAGEM`. Só muda por spec |
| data_inicio | DATA | S | |
| data_fim | DATA | N | Vazio = vigente; ≥ data_inicio |
| referencia | TEXTO(15) | N | |
| vigencia_tabela | DATA | N | |
| codigo | TEXTO(10) | N | Comissão |
| simbolo | TEXTO(10) | N | Comissão |
| descricao | TEXTO(150) | N | Vantagem |
| valor | DECIMAL(15,2) | S | ≥ 0 |
| observacao | TEXTO(255) | N | |
| carga_id | UUID | N | FK → importacao.carga |

## Esquema `importacao` — cargas (importação única)

### `carga`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | UUID | S | PK |
| canal | TEXTO(10) | S | `arquivo` ou `api` |
| modo | TEXTO(12) | S | `incremental` ou `completa` |
| usuario_id | UUID | N | FK → seguranca.usuario; obrigatório quando `canal` = `arquivo`; vazio quando automática (pull) |
| hash_pacote | TEXTO(64) | N | SHA-256 do pacote recebido, em 64 dígitos hexadecimais minúsculos |
| situacao | TEXTO(12) | S | `validada`, `gravada`, `falhou`, `desfeita` |
| contagens | JSON | S | Incluídos, alterados, inalterados, rejeitados, divergentes por tabela. Padrão `{}` |
| iniciada_em | MOMENTO | S | |
| concluida_em | MOMENTO | N | |
| desfeita_em | MOMENTO | N | Preenchido se e somente se `situacao` = `desfeita` |

### `carga_alteracao` (permite desfazer)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| carga_id | UUID | S | FK → carga |
| tabela | TEXTO(30) | S | Uma das seis tabelas do esquema `nucleo`: `pessoa`, `matricula`, `vinculo`, `dependente`, `historico_funcional`, `historico_financeiro` |
| chave | JSON | S | Chave do registro (sem CPF em claro: usa `pessoa_id`) |
| acao | TEXTO(10) | S | `incluido`, `alterado` |
| anterior | BINÁRIO 🔒 | N | Imagem anterior completa: obrigatória quando `alterado`, vazia quando `incluido` |

Imutável: gatilho recusa alteração e exclusão.

### `carga_ocorrencia`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| carga_id | UUID | S | FK → carga |
| tabela | TEXTO(30) | S | Uma das seis tabelas do esquema `nucleo` (mesma lista de `carga_alteracao`) |
| posicao | INTEIRO | N | ≥ 1. Linha do arquivo ou posição no lote da API |
| tipo | TEXTO(12) | S | `rejeitada`, `divergente`, `removida` (removida na API: só conferência) |
| motivo | TEXTO(500) | S | Sem dado pessoal em claro |

Imutável: gatilho recusa alteração e exclusão.

### `pull_estado` (linha única)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, sempre 1 |
| cursor | TEXTO(500) | N | Cursor incremental devolvido pela API |
| ultimo_sucesso_em | MOMENTO | N | |
| proximo_previsto_em | MOMENTO | N | |
| falhas_consecutivas | INTEIRO | S | ≥ 0; começa em 0 |
| suspenso_ate | MOMENTO | N | Disjuntor |
| ultima_tentativa_em | MOMENTO | N | Último pull iniciado (com ou sem sucesso) |
| ultimo_resultado | TEXTO(300) | N | Resumo do último pull, sem dado pessoal |
| ultima_carga_id | UUID | N | FK `carga`; carga gravada pelo último pull com mudanças |

## Gatilhos dos esquemas `nucleo` e `importacao`

- `nucleo.atualizar_revisao_fonte`: em `pessoa` e `vinculo`, põe `revisao_fonte` = 1 na
  inclusão e soma 1 a cada alteração.
- `nucleo.revisar_vinculo_do_historico`: inclusão, alteração ou exclusão em
  `historico_funcional` ou `historico_financeiro` incrementa a `revisao_fonte` do vínculo.
- `nucleo.validar_cpf_dependente`: recusa dependente cujo CPF seja o do titular (comparação
  pelo HMAC).
- `nucleo.bloquear_escrita_na_conferencia`: toda escrita em `pessoa`, `matricula`, `vinculo`,
  `dependente` e nos dois históricos toma, em modo exclusivo, o bloqueio consultivo que a
  leitura da fonte das DOFs e DTCs toma em modo compartilhado (`CHAVE_BLOQUEIO_FONTE_DOF`).
- `seguranca.bloquear_mutacao`: torna `carga_alteracao` e `carga_ocorrencia` imutáveis.

Função de manutenção (não é gatilho): `nucleo.atualizar_estatisticas()`, com SECURITY DEFINER do
proprietário e EXECUTE só para o papel do aplicativo, roda ANALYZE nas tabelas do núcleo. O aplicativo a
chama logo depois de cada carga confirmada (arquivo, pull e desfazer), porque o papel do aplicativo não é
dono das tabelas e, no PostgreSQL 16, não pode rodar ANALYZE. Sem ela, até o autovacuum agir, a busca por
nome usa um plano ruim.

## Esquemas mantidos

- **`seguranca`** (usuários, sessões, limites de login, auditoria): estrutura mantida.
  Na troca da Produção, só `usuario` é preenchido a partir do arquivo exportado.
  `auditoria.pessoa_id` continua com FK → `nucleo.pessoa(id)`.
- **`documentos`** (rascunhos, conferências, emissões, modelos, regras, ajustes por
  declaração): estrutura mantida. Os documentos continuam referenciando a pessoa por
  `pessoa_id` → `nucleo.pessoa(id)` e o vínculo por
  (`vinculo_id`, `pessoa_id`) → `nucleo.vinculo(id, pessoa_id)`; a chave contratual do vínculo
  continua sendo `matricula` + `numero_vinculo` (PK), e o `id` é só o identificador interno
  (research.md R1). A função de bloqueio de períodos IPAM (`documentos.bloquear_periodos_ipam`)
  é removida (R6).

## Removidos em relação ao banco atual

`nucleo.pessoa_origem`, `nucleo.afastamento`, `nucleo.evento_funcional`,
`nucleo.incorporacao`, `nucleo.periodo_ipam`, `nucleo.historico_servidor`,
`nucleo.historico_servidor_revisao`, `nucleo.edicao_servidor_auditoria`,
`nucleo.importacao_lote`, `nucleo.importacao_registro`, `nucleo.staging_api`,
`nucleo.sincronizacao_lote`, `nucleo.sincronizacao_estado`, esquema `legado` inteiro,
as funções `nucleo.chave_matricula_natural` e `nucleo.validar_expurgo_staging`, e as colunas
de origem de todas as tabelas.

## Validações de carga (rejeição com motivo; nada é corrigido)

| Regra | Onde |
| --- | --- |
| CPF com 11 dígitos e dígitos verificadores válidos | pessoa, dependente |
| CPF único | pessoa |
| Matrícula referencia pessoa existente (pelo CPF) | matricula |
| Vínculo referencia matrícula existente | vinculo |
| Dependente: `cpf_dependente` ≠ CPF do titular e único no titular | dependente |
| Histórico referencia vínculo existente | históricos |
| `tipo` dentro da lista | históricos |
| Campos de férias só em `FERIAS`; campos de evento só em `EVENTO` | historico_funcional |
| Datas finais ≥ iniciais | vínculo, históricos |
| Valor com no máximo 2 casas e ≥ 0 | historico_financeiro |
| Tamanho máximo de cada `TEXTO(n)` | todas |
| Obrigatórios preenchidos | todas |
