# Modelo de dados: 003-importacao-base-18

Este arquivo fixa o desenho do esquema que a spec deixou para o plano ("os nomes de coluna e de
tabela novos ficam para o plano e para o dicionário de dados"). Ele vale como proposta até a
fatia 1, que o leva para `apps/api/src/esquema/esquema.sql` e para o dicionário contratual
[specs/000-baseline/data-model.md](../000-baseline/data-model.md) no mesmo PR (restrição de
modelagem da constituição).

Decisões em [research.md](research.md): R5 (preparo), R10 (comparação), R13 (desfazer), R15
(esquema fechado e aditivo), R16 (versões).

Conteúdo:

1. convenções;
2. núcleo atual: colunas novas e mudanças;
3. núcleo ampliado: tabelas novas;
4. esquema `importacao`;
5. esquema `preparo`;
6. compatibilidade com DOF, DTC, ficha e a importação atual;
7. situações da carga;
8. de-para, versão 1, por planilha;
9. o que muda no dicionário contratual.

## 1. Convenções

- **Tipos** como no dicionário: TEXTO(n) = `text` com `CHECK (char_length <= n)`; DATA = `date`;
  valores monetários `numeric(15,2)`; notas `numeric(5,2)`; datas nunca como texto.
- **Campo sensível** (FR-065, R8): gravado cifrado (`*_cifrado bytea`, AES-256-GCM pelo
  `ProtetorDados`), como os campos pessoais atuais. Nome, data de nascimento e valores continuam
  em claro no núcleo, como hoje, com acesso controlado (FR-066).
- **`hash_sensivel bytea`**: HMAC-SHA-256 da chave do registro mais os campos cifrados
  normalizados, só para a comparação da carga (R10). Não serve para busca.
- **`chave_carga text`**: identidade do registro na origem (planilha + `id` ou chave natural),
  única por tabela. Não é campo de origem no sentido do princípio I: não diz de que sistema veio
  o dado; diz qual linha do pacote alimenta o registro (FR-020).
- **`carga_id uuid`**: última carga que gravou o registro (já existe).
- **`carga_inclusao_id uuid`**: carga que incluiu o registro (novo; R13). As duas colunas têm FK
  para `importacao.carga`.
- **Valor calculado recebido** (princípio III, DI-5): gravado como veio e identificado no
  dicionário e por `COMMENT ON COLUMN` com o texto "Valor calculado recebido da origem; conferido
  pela regra Rn". O valor recalculado nunca é gravado no núcleo; só aparece na ocorrência.
- **Gatilhos**: as tabelas que a DOF e a DTC leem continuam com o bloqueio da conferência por
  comando; as tabelas novas não o têm (nenhum documento as lê; P10). `revisar_vinculo_do_historico`
  passa a ser por comando, com tabela de transição (R11).
- **(a confirmar)** marca o que segue um padrão da spec ainda não confirmado pelo responsável.

## 2. Núcleo atual: colunas novas e mudanças

### 2.1 `nucleo.pessoa`

| Coluna nova             | Tipo       | Obrig. | De                            | Observação                                                                |
| ----------------------- | ---------- | ------ | ----------------------------- | ------------------------------------------------------------------------- |
| cod_pessoa              | INTEIRO    | N      | `pessoa.cod_pessoa`           | Único quando preenchido; cruzado com o CPF (K4, K5, K8, K9) (a confirmar) |
| nome_social             | TEXTO(120) | N      | `pessoa.nome_social`          | Mesma proteção do `nome`                                                  |
| uf_nascimento           | TEXTO(2)   | N      | `pessoa.uf_nascimento`        | Uma das 27 UFs (N2)                                                       |
| rg_uf                   | TEXTO(2)   | N      | `pessoa.rg_uf`                | Uma das 27 UFs                                                            |
| ctps_uf                 | TEXTO(2)   | N      | `pessoa.ctps_uf`              | Uma das 27 UFs                                                            |
| escolaridade            | TEXTO(40)  | N      | `pessoa.escolaridade`         |                                                                           |
| end_complemento_cifrado | bytea      | N      | `pessoa.endereco_complemento` | Sensível                                                                  |
| email_cifrado           | bytea      | N      | `pessoa.email`                | Sensível                                                                  |
| telefone_cifrado        | bytea      | N      | `pessoa.telefone`             | Sensível                                                                  |
| hash_sensivel           | bytea(32)  | N      | —                             | Comparação da carga (R10)                                                 |
| carga_inclusao_id       | uuid       | N      | —                             | Desfazer (R13)                                                            |

Obrigatoriedade no banco: as colunas novas são anuláveis porque o núcleo também guarda pessoas
gravadas pelo pacote de 6 tabelas até a retirada (seção 6). A obrigatoriedade da base (G5, G5a)
é conferida pela importação.

### 2.2 `nucleo.matricula`

Sem coluna nova. `matricula` = `numfunc` (DI-3; P1). `matricula_2` continua existindo e fica vazia
nas matrículas da base: a matrícula do SIARH é por vínculo (FR-010, seção 2.3).

### 2.3 `nucleo.vinculo`

| Coluna                  | Tipo           | Obrig. | De                        | Observação                                                                                       |
| ----------------------- | -------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------ |
| situacao                | TEXTO(**30**)  | S      | `situacao_atual`          | Era 20 (a confirmar, G13)                                                                        |
| nivel                   | TEXTO(**20**)  | N      | `nivel`                   | Era 10 (a confirmar)                                                                             |
| referencia              | TEXTO(**20**)  | N      | `referencia`              | Era 10; composição nos documentos pendente (P8) (a confirmar)                                    |
| matricula_siarh         | TEXTO(15)      | N      | `vinculo.matricula`       | **Nova.** Única, buscável, mostrada como "matrícula 2" na ficha e na busca (FR-010; a confirmar) |
| id_funcionario          | INTEIRO grande | N      | `id_funcionario`          | **Nova.** Única (K24)                                                                            |
| cod_vinculo             | INTEIRO        | N      | `cod_vinculo`             | **Nova.** Regime e tipo vêm da correspondência X5                                                |
| tipo_vinculo_descricao  | TEXTO(40)      | N      | `vinculo` (texto)         | **Nova.** Texto como veio; `tipo_vinculo` vem da correspondência (FR-014)                        |
| processo_admissao       | TEXTO(30)      | N      | `processo_admissao`       | **Nova**                                                                                         |
| status_admissao         | TEXTO(20)      | N      | `status_admissao`         | **Nova**                                                                                         |
| fim_contrato            | DATA           | N      | `fim_contrato`            | **Nova**                                                                                         |
| motivo_codigo           | INTEIRO        | N      | `mov_vacancia_cod`        | **Nova**; o texto vai para `motivo`                                                              |
| cargo_origem            | TEXTO(100)     | N      | `cargo_origem`            | **Nova**                                                                                         |
| carreira                | TEXTO(60)      | N      | `carreira`                | **Nova**                                                                                         |
| tabela_salarial         | TEXTO(15)      | N      | `tabela`                  | **Nova**                                                                                         |
| letra_padrao            | TEXTO(1)       | N      | `letra_padrao`            | **Nova**; A a J (N11)                                                                            |
| valor_salario           | DECIMAL(15,2)  | N      | `valor_salario`           | **Nova.** Valor recebido; não é o salário vigente (princípio III; P13)                           |
| horas_mensais           | INTEIRO        | N      | `horas_mensais_efetivo`   | **Nova**                                                                                         |
| secretaria_codigo       | TEXTO(10)      | N      | `cod_unidade`             | **Nova** (decisão aberta D4)                                                                     |
| secretaria              | TEXTO(100)     | N      | `unidade`                 | **Nova** (D4)                                                                                    |
| secretaria_sigla        | TEXTO(15)      | N      | `sigla_unidade`           | **Nova** (D4)                                                                                    |
| local_codigo            | TEXTO(10)      | N      | `cod_local`               | **Nova** (pendência de lotação)                                                                  |
| local                   | TEXTO(100)     | N      | `local`                   | **Nova** (pendência de lotação)                                                                  |
| data_base_tempo         | DATA           | N      | `data_base_tempo`         | **Nova**                                                                                         |
| readaptado              | booleano       | N      | `readaptado`              | **Nova**; cruzado com READAPTAÇÃO (C4)                                                           |
| data_aposentadoria      | DATA           | N      | `data_aposentadoria`      | **Nova**                                                                                         |
| beneficio_aposentadoria | TEXTO(60)      | N      | `beneficio_aposentadoria` | **Nova**                                                                                         |
| data_licenca_premio     | DATA           | N      | `data_licenca_premio`     | **Nova**                                                                                         |
| tipo_orcamento          | TEXTO(10)      | N      | `tipo_orcamento`          | **Nova**                                                                                         |
| carga_inclusao_id       | uuid           | N      | —                         | **Nova** (R13)                                                                                   |

`orgao`, `orgao_vinculacao`, `setor`, `setor_sigla` e `unidade_exercicio` não recebem dado da
base na versão 1 do de-para: a base não traz órgão nem setor, e a pré-conferência da DOF desses
vínculos fica bloqueada até a origem trazer o dado ou um ajuste na declaração (Edge Cases da
spec; pendência de lotação). A decisão aberta D4 pode mudar isso numa versão nova do de-para,
sem mudar o esquema.

### 2.4 `nucleo.historico_funcional`

| Coluna                  | Tipo           | Obrig. | Observação                                                                                                                                                                       |
| ----------------------- | -------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                      | INTEIRO grande | S      | Passa a `GENERATED BY DEFAULT AS IDENTITY`; o pacote de 6 tabelas continua informando o seu até a retirada                                                                       |
| chave_carga             | TEXTO(200)     | N      | **Nova.** Única. `historico_vinculo:<matrícula SIARH>:<data_movimento>:<tipo_mudanca>`, `ferias:<movi_id>`, `afastamento_licenca:<matrícula>:<tipo>:<início>:<fim>:<ato_numero>` |
| tipo_recebido           | TEXTO(60)      | N      | **Nova.** `tipo_mudanca`, `tipo_afastamento` ou `movimento` como veio; `tipo` vem da correspondência (X3, X6) ou do de-para (FERIAS)                                             |
| situacao_recebida       | TEXTO(20)      | N      | **Nova.** `ferias.status` como veio; `situacao` vem da correspondência (X4)                                                                                                      |
| conta_efetivo_exercicio | booleano       | N      | **Nova** (afastamento)                                                                                                                                                           |
| suspende_estagio        | booleano       | N      | **Nova** (afastamento)                                                                                                                                                           |
| ato_data                | DATA           | N      | **Nova** (afastamento)                                                                                                                                                           |
| memorando               | TEXTO(30)      | N      | **Nova** (férias; a fonte dizia "portaria ou descricao, decidir")                                                                                                                |
| evento_cargo_codigo     | TEXTO(10)      | N      | **Nova** (`historico_vinculo.cod_cargo`)                                                                                                                                         |
| evento_horas_mensais    | INTEIRO        | N      | **Nova**                                                                                                                                                                         |
| evento_valor            | DECIMAL(15,2)  | N      | **Nova** (`historico_vinculo.valor_salario`)                                                                                                                                     |
| hash_sensivel           | bytea(32)      | N      | **Nova** (descrição e observação cifradas)                                                                                                                                       |
| carga_inclusao_id       | uuid           | N      | **Nova**                                                                                                                                                                         |

Mudança de restrição: `historico_funcional_evento_check` deixa de exigir `tipo = 'EVENTO'` para
os campos `evento_*` quando a linha vem de `historico_vinculo` (`chave_carga LIKE
'historico_vinculo:%'`), porque o movimento traz cargo, horas, referência e valor em todos os
tipos e nenhum campo pode se perder (FR-008). Os valores de `tipo` não mudam (FR-015).

### 2.5 `nucleo.historico_financeiro`

| Coluna                        | Tipo                  | Obrig.                     | Observação                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                            | INTEIRO grande        | S                          | `GENERATED BY DEFAULT AS IDENTITY`                                                                                                                                                                                                                    |
| chave_carga                   | TEXTO(200)            | N                          | **Nova.** Única. `historico_cargo:<matrícula>:<data_inicio>` (SALARIO), `historico_cargo:cc:<matrícula>:<data_inicio>` (COMISSAO do comissionado puro), `historico_vinculo:comissao:<matrícula>:<data_nomeacao>` (COMISSAO de efetivo e estabilizado) |
| valor                         | DECIMAL(15,2)         | S, salvo COMISSAO derivada | Vazio permitido só no período COMISSAO derivado de `historico_vinculo` sem valor (decisão aberta D3)                                                                                                                                                  |
| cargo_codigo, cargo_descricao | TEXTO(10), TEXTO(100) | N                          | **Novas**                                                                                                                                                                                                                                             |
| horas_mensais                 | INTEIRO               | N                          | **Nova**                                                                                                                                                                                                                                              |
| letra_padrao                  | TEXTO(1)              | N                          | **Nova**                                                                                                                                                                                                                                              |
| tabela_salarial               | TEXTO(15)             | N                          | **Nova**                                                                                                                                                                                                                                              |
| nivel                         | TEXTO(20)             | N                          | **Nova**                                                                                                                                                                                                                                              |
| classe                        | TEXTO(5)              | N                          | **Nova** (I, II, III)                                                                                                                                                                                                                                 |
| lotacao_codigo, lotacao       | TEXTO(10), TEXTO(100) | N                          | **Novas** (`historico_cargo.cod_unidade`, `unidade`)                                                                                                                                                                                                  |
| secretaria_codigo, secretaria | TEXTO(10), TEXTO(100) | N                          | **Novas** (`cod_unidade_pai`, `unidade_pai`)                                                                                                                                                                                                          |
| especialidade                 | TEXTO(100)            | N                          | **Nova**                                                                                                                                                                                                                                              |
| carreira                      | TEXTO(60)             | N                          | **Nova**                                                                                                                                                                                                                                              |
| carga_inclusao_id             | uuid                  | N                          | **Nova**                                                                                                                                                                                                                                              |

A classe do período aberto vai também para `vinculo.classe` (FR-012). O período COMISSAO
(DI-9; FR-012): nos efetivos e estabilizados, da nomeação à exoneração em comissão de
`historico_vinculo`; nos comissionados puros (`cod_vinculo` 4), um período SALARIO e um COMISSAO
por período de `historico_cargo` (tabela `TAB-CC`) (a confirmar). Nomeação sem exoneração em
vínculo desligado gera período sem fim, com aviso (P14).

### 2.6 `nucleo.dependente` e `nucleo.matricula`

Só `carga_inclusao_id`. A base não traz dependentes (P9).

## 3. Núcleo ampliado: tabelas novas

Todas no esquema `nucleo`, com `carga_id` e `carga_inclusao_id`. O vínculo é referenciado por
`(matricula, numero_vinculo)` com FK para `nucleo.vinculo` (princípio IV); a matrícula do SIARH
recebida é resolvida para o vínculo na conferência.

### 3.1 Catálogo e lançamentos da folha

**`nucleo.evento`** (chave `cod_evento`)

| Coluna      | Tipo       | Obrig. | Observação           |
| ----------- | ---------- | ------ | -------------------- |
| cod_evento  | INTEIRO    | S      | PK                   |
| nome_evento | TEXTO(100) | S      |                      |
| tipo_evento | TEXTO(10)  | S      | PROVENTO ou DESCONTO |

**`nucleo.evento_marcacao`** (histórico das marcações mantidas no SisDoc; DI-11, FR-019)

| Coluna                                         | Tipo           | Obrig. | Observação                                                              |
| ---------------------------------------------- | -------------- | ------ | ----------------------------------------------------------------------- |
| id                                             | INTEIRO grande | S      | PK                                                                      |
| cod_evento                                     | INTEIRO        | S      | FK → evento                                                             |
| base_ipam, base_inss, usar_em_dof, usar_em_dtc | booleano       | S      |                                                                         |
| referencia_aprovacao                           | TEXTO(200)     | S      | Referência da aprovação da área                                         |
| registrado_por                                 | uuid           | S      | FK → usuário (admin)                                                    |
| registrado_em                                  | timestamp      | S      |                                                                         |
| substituida_em                                 | timestamp      | N      | Vazia = marcação vigente; uma vigente por evento (índice único parcial) |

As quatro marcações do pacote são "só cruzamento": lidas e comparadas com a vigente (X1, X2).

**`nucleo.lancamento_financeiro`** (chave `matricula` + `numero_vinculo` + `ano` + `mes` +
`tipo_folha` + `cod_evento`)

| Coluna                    | Tipo               | Obrig. | Observação                                        |
| ------------------------- | ------------------ | ------ | ------------------------------------------------- |
| id                        | INTEIRO grande     | S      | PK, identidade                                    |
| matricula, numero_vinculo | TEXTO(10), INTEIRO | S      | FK → vínculo                                      |
| ano                       | INTEIRO            | S      | Igual ao ano do arquivo (N35)                     |
| mes                       | INTEIRO            | S      | 1 a 12 (N34)                                      |
| tipo_folha                | TEXTO(25)          | S      | 5 valores (N33)                                   |
| cod_evento                | INTEIRO            | S      | FK → evento                                       |
| quantidade                | DECIMAL(15,2)      | N      |                                                   |
| valor                     | DECIMAL(15,2)      | S      | Não negativo (N36); sensível na exibição (FR-065) |

Índices: a chave única e `carga_inclusao_id`. Cerca de 20 milhões de linhas na base limpa;
tabela sem partição na versão 1 (a medição da fatia 5 pode pedir partição por ano, o que seria
mudança de esquema e nova troca).

### 3.2 Atos e referências de dossiê

**`nucleo.ato_funcional`** (chave `id_ato`; DI-7, DI-10)

| Coluna                    | Tipo           | Obrig. | Observação                                                                                                                                                        |
| ------------------------- | -------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id_ato                    | INTEIRO grande | S      | PK, da origem                                                                                                                                                     |
| matricula, numero_vinculo |                | S      | FK → vínculo                                                                                                                                                      |
| tipo_ato                  | TEXTO(20)      | S      |                                                                                                                                                                   |
| numero_ato                | TEXTO(20)      | S      |                                                                                                                                                                   |
| data_ato                  | DATA           | S      |                                                                                                                                                                   |
| data_publicacao_dom       | DATA           | N      |                                                                                                                                                                   |
| assunto                   | TEXTO(60)      | S      | Liga o ato ao fato (C7)                                                                                                                                           |
| data_efeito               | DATA           | S      |                                                                                                                                                                   |
| origem                    | TEXTO(20)      | S      | SIARH, DOSSIÊ FÍSICO ou CADASTRO MANUAL, como veio; fora de cálculo (FR-017)                                                                                      |
| id_documento              | INTEIRO grande | N      | Referência ao documento, **sem FK**: documento inexistente é aviso (K16) e o valor fica gravado. "Pendente" é calculado na leitura, nunca gravado (princípio III) |

Não gera linha no histórico funcional (DI-10).

**`nucleo.documento_referencia`** (chave `id_documento`; princípio VI)

| Coluna                    | Tipo           | Obrig. | Observação                                 |
| ------------------------- | -------------- | ------ | ------------------------------------------ |
| id_documento              | INTEIRO grande | S      | PK                                         |
| matricula, numero_vinculo |                | S      | FK → vínculo; único com `pagina` (K25)     |
| caminho_arquivo           | TEXTO(500)     | S      | Só o caminho; a imagem não entra           |
| pagina                    | INTEIRO        | S      |                                            |
| tipo_documento            | TEXTO(60)      | S      |                                            |
| status_ocr                | TEXTO(12)      | S      | PENDENTE, PROCESSADO, CONFERIDO            |
| conferido_por             | TEXTO(15)      | N      | Matrícula do SIARH como veio, sem FK (K22) |
| data_conferencia          | DATA           | N      |                                            |

`texto_ocr` é lido e não gravado (FR-018; P4).

### 3.3 Avaliação e carreira

| Tabela                            | Chave                                                                    | Colunas (além de vínculo, `carga_id`, `carga_inclusao_id`)                                                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `nucleo.fator_avaliacao`          | `cod_fator`                                                              | descricao TEXTO(100), peso DECIMAL(6,4), vigencia_inicio DATA                                                                                                                                                                                                                                                                        |
| `nucleo.estagio_probatorio`       | vínculo                                                                  | data_inicio, data_fim_prevista **(recebido; R5)**, dias_suspensos **(recebido; R4)**, resultado TEXTO(15), data_estabilidade                                                                                                                                                                                                         |
| `nucleo.avaliacao`                | `id_avaliacao`                                                           | tipo TEXTO(20), periodo_referencia TEXTO(20), avaliador_matricula TEXTO(15) (sem FK; K11), nota_autoavaliacao, nota_chefia **(recebido; R1)**, divergencia_maior_20 booleano **(recebido; N23)**, nota_final **(recebido; R2)**, conceito TEXTO(15) **(recebido; R3)**, decisao_comissao TEXTO(60), data_ciencia, recurso TEXTO(200) |
| `nucleo.avaliacao_fator`          | `id_avaliacao` + `fator`                                                 | nota DECIMAL(5,2); FK → avaliacao e → fator_avaliacao                                                                                                                                                                                                                                                                                |
| `nucleo.progressao`               | vínculo + `data_processamento`                                           | padrao_anterior, padrao_novo TEXTO(1), inicio_intersticio, media_avaliacoes **(recebido; R6, proposta P7)**, data_efeito_financeiro, resultado TEXTO(12)                                                                                                                                                                             |
| `nucleo.promocao`                 | vínculo + `data_processamento`                                           | classe_anterior, classe_nova TEXTO(5), inicio_intersticio, media_3_ultimas **(recebido; R7, proposta P7)**, data_efeito_financeiro, resultado TEXTO(30)                                                                                                                                                                              |
| `nucleo.capacitacao_titulacao`    | natural: todos os campos menos `id_documento`, guardada em `chave_carga` | tipo TEXTO(15), titulo_curso TEXTO(200), instituicao TEXTO(200), carga_horaria INTEIRO, data_conclusao, id_documento (sem FK; K16)                                                                                                                                                                                                   |
| `nucleo.comissao_desenvolvimento` | membro (vínculo) + `mandato_inicio`                                      | forma_ingresso TEXTO(10), mandato_fim                                                                                                                                                                                                                                                                                                |

Notas e médias em DECIMAL(5,2). Progressão e promoção não geram linha no histórico (DI-10).

## 4. Esquema `importacao`

### 4.1 `importacao.carga` (ampliada)

| Coluna                                                                                | Tipo             | Observação                                                                                                                                        |
| ------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| id, canal, usuario_id, hash_pacote, contagens, iniciada_em, concluida_em, desfeita_em |                  | Já existem                                                                                                                                        |
| modo                                                                                  | texto            | Já existe; a importação da base usa sempre `completa` (DI-6)                                                                                      |
| formato                                                                               | texto            | **Novo.** `pacote6` (atual, até a retirada) ou `base18`                                                                                           |
| situacao                                                                              | texto            | Valores novos: `conferindo`, `conferida`, `gravando`, `interrompida`, `desfazendo`, `descartada`, `recusada` (além dos atuais)                    |
| fase                                                                                  | texto            | **Novo.** Etapa em curso: `recebendo`, `lendo`, `chaves`, `integridade`, `coerencia`, `recalculo`, `area`, `comparacao`, `gravando`, `desfazendo` |
| data_corte                                                                            | DATA             | **Novo.** Obrigatória no formato `base18` (FR-005)                                                                                                |
| manifesto                                                                             | booleano         | **Novo.** O pacote trouxe manifesto                                                                                                               |
| versao_depara, versao_catalogo                                                        | INTEIRO          | **Novos.** FK lógica para `versao_artefato`                                                                                                       |
| versoes_correspondencia                                                               | jsonb            | **Novo.** Id da versão de cada tipo usada                                                                                                         |
| retoma_carga_id                                                                       | uuid             | **Novo.** Carga interrompida que esta completa (FR-045)                                                                                           |
| conferida_em, gravacao_iniciada_em                                                    | timestamp        | **Novos**                                                                                                                                         |
| cancelamento_pedido_em, cancelado_por                                                 | timestamp, uuid  | **Novos** (FR-044)                                                                                                                                |
| interrompida_em, motivo_interrupcao                                                   | timestamp, texto | **Novos.** `cancelamento`, `parada_do_servico`, `falta_de_espaco`, `falha`, `desfazer_incompleto`                                                 |
| motivo_descarte                                                                       | texto            | **Novo.** `cancelada`, `sem_mudancas`, `substituida`, `parada_do_servico`                                                                         |
| motivo_recusa                                                                         | TEXTO(500)       | **Novo.** Regra P/G1/ZIP e o arquivo, sem dado pessoal                                                                                            |
| desfazer_motivo, desfeita_por                                                         | TEXTO(500), uuid | **Novos** (FR-047)                                                                                                                                |
| pulso_em                                                                              | timestamp        | **Novo.** Pulso do processo filho (R1)                                                                                                            |

Índice único parcial: uma única carga em `conferindo`, `gravando` ou `desfazendo` (R14).

### 4.2 Tabelas novas

| Tabela                              | Colunas principais                                                                                                                                | Uso                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `importacao.carga_arquivo`          | carga_id, nome, planilha, ano (financeiro), linhas, bytes, sha256                                                                                 | Arquivos reconhecidos (US1 cena 1); conferência com o manifesto        |
| `importacao.carga_progresso`        | carga_id, planilha, fase, linhas_total, linhas_feitas, lotes_total, lotes_feitos, atualizado_em                                                   | Progresso por planilha e por lote (FR-043, SC-009)                     |
| `importacao.carga_contagem`         | carga_id, planilha, lidas, normalizadas, rejeitadas_diretas, rejeitadas_cascata, com_aviso, incluir, alterar, inalteradas, divergentes, removidas | Relatório por planilha (FR-036)                                        |
| `importacao.carga_cascata`          | carga_id, causa_ocorrencia_id, planilha, arquivo, total, linhas INTEIRO[]                                                                         | Cascata por causa raiz, compacta (R9)                                  |
| `importacao.versao_artefato`        | tipo (`depara`, `catalogo`), versao, sha256, conteudo jsonb, registrada_em                                                                        | Versões usadas (FR-008, FR-032)                                        |
| `importacao.correspondencia_versao` | id, tipo (`afastamento`, `ferias_status`, `cod_vinculo`, `tipo_mudanca`), versao, referencia_aprovacao, registrada_por, registrada_em             | Tabelas aprovadas pela área (FR-014, FR-059)                           |
| `importacao.correspondencia_item`   | versao_id, codigo_origem, valor jsonb (`tipo`; `situacao`; `regime_juridico` + `tipo_vinculo`)                                                    | Itens; o valor é conferido contra os tipos atuais no registro (FR-015) |

Imutáveis (gatilho `bloquear_mutacao`): `versao_artefato`, `correspondencia_versao`,
`correspondencia_item`, `carga_cascata` e `carga_arquivo` de carga gravada.

### 4.3 `importacao.carga_ocorrencia` (ampliada)

| Coluna                                      | Tipo           | Observação                                                                                                                      |
| ------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| id, carga_id, tabela, posicao, tipo, motivo |                | Já existem. `tabela` passa a aceitar as 18 planilhas; `posicao` é a linha (cabeçalho = 1); `tipo` ganha `normalizada` e `aviso` |
| arquivo                                     | TEXTO(60)      | **Novo.** Nome do arquivo (`lancamento_financeiro_2023.csv`)                                                                    |
| regra                                       | TEXTO(6)       | **Novo.** Código do catálogo (G6, K10, C11…)                                                                                    |
| campo                                       | TEXTO(60)      | **Novo**                                                                                                                        |
| causa_ocorrencia_id                         | INTEIRO grande | **Novo.** Ocorrência raiz, quando a linha caiu por outra                                                                        |
| valor_original, valor_novo                  | TEXTO(200)     | **Novos.** Original e normalizado, ou recebido e esperado, só em campo não sensível                                             |
| valor_original_cifrado, valor_novo_cifrado  | bytea          | **Novos.** Os mesmos, em campo sensível (FR-065)                                                                                |
| nao_recalculado                             | booleano       | **Novo.** Aviso de "não recalculado", com a causa raiz (FR-030)                                                                 |

`motivo` passa a ser opcional no formato `base18` (o texto vem do catálogo pela regra). O gatilho
de imutabilidade permite apagar só as ocorrências de carga `descartada` há mais de 30 dias (R24).

### 4.4 `importacao.carga_alteracao` (mesmo uso, menos linhas)

Continua com `carga_id`, `tabela`, `chave jsonb`, `acao` e `anterior_cifrado`. No formato
`base18`, só os registros **alterados** geram linha (com a imagem anterior cifrada); os incluídos
são marcados por `carga_inclusao_id` no próprio registro (R13). `tabela` passa a aceitar as tabelas
novas do núcleo.

### 4.5 `importacao.pull_estado`

Sem mudança de colunas. `cursor` fica vazio no canal novo (a carga é completa). `ultimo_resultado`
guarda também "não começou: carga em andamento" (US8 cena 3).

## 5. Esquema `preparo`

Tabelas `UNLOGGED`, uma por planilha (`preparo.pessoa`, `preparo.vinculo`, …,
`preparo.lancamento_financeiro`), criadas pelo `esquema.sql` e esvaziadas por `TRUNCATE` (R5).
Colunas comuns:

| Coluna              | Uso                                                                    |
| ------------------- | ---------------------------------------------------------------------- |
| linha               | Linha no arquivo (cabeçalho = 1)                                       |
| arquivo             | Ano do financeiro; nulo nas demais                                     |
| resumo_bruto        | SHA-256 da linha bruta, para a G4                                      |
| estado              | `formato_ok`, `rejeitada`, `divergente`, `ok`                          |
| causa_ocorrencia_id | Causa raiz quando a linha caiu em cascata                              |
| acao                | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta         | Chave como lida, para a `removida` mesmo em linha rejeitada            |
| registro_destino    | Chave do registro do núcleo a alterar (inclusive pela FR-021)          |

Mais uma coluna tipada por campo da planilha, com os sensíveis em `*_cifrado` e o CPF também em
`cpf_hash`. Índices criados depois da carga de cada planilha. O papel do aplicativo tem `SELECT,
INSERT, UPDATE, DELETE, TRUNCATE`; o `ANALYZE` é feito pela função
`preparo.atualizar_estatisticas()` com `SECURITY DEFINER`.

## 6. Compatibilidade

| Quem lê                                       | O que muda para ele                                                                                                                          | Efeito                                                                                                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| DOF e DTC (pré-conferência, cálculo, emissão) | Nada nas colunas que leem; `situacao`, `nivel` e `referencia` maiores; `tipo` dos históricos igual; período COMISSAO pode vir sem valor (D3) | PDF igual para os mesmos dados (`tests/modelos-oficiais.test.ts`); snapshot da emissão inalterado (FR-049). Aviso de carga em andamento (R23) |
| Pré-conferência da DOF                        | `orgao` vazio nos vínculos da base (seção 2.3)                                                                                               | Bloqueio já previsto na spec até a lotação                                                                                                    |
| Ficha e busca (`servidores/`)                 | `matricula_siarh` mostrada como "matrícula 2" e buscável junto com `matricula_2`                                                             | Mesma tela; a coluna nova entra na consulta                                                                                                   |
| Revisão das DOFs abertas                      | Gatilho do histórico por comando                                                                                                             | Mesma subida de `revisao_fonte` por vínculo alterado                                                                                          |
| Importação de 6 tabelas e pull atuais         | `id` dos históricos com identidade por padrão; colunas novas anuláveis; `formato = pacote6`                                                  | Continuam funcionando até a fatia 9; a primeira carga `base18` exige o núcleo sem registros `pacote6` (R15)                                   |
| Painel do admin                               | `importacao.carga` com situações novas                                                                                                       | Lista as situações novas com os rótulos do glossário                                                                                          |

## 7. Situações da carga

```text
                      ┌──────── recusada (P1–P5, G1, ZIP, limites, data de corte)
                      │
envio ─> conferindo ──┼──> conferida ──gravar──> gravando ──> gravada ──desfazer──> desfazendo ──> desfeita
              │       │        │                    │            ▲                     │
              │       │        │                    │            │                     │
              │       │   descartar / nova          cancelar,    retomada (nova carga,  parada no meio
              │       │   conferência / sem         parada,      retoma_carga_id)       │
              │       │   mudanças                  falta de     │                      ▼
              ▼       ▼        ▼                    espaço       │               interrompida
          descartada (cancelada, parada do serviço,  ▼            │               (desfazer incompleto)
                      sem mudanças, substituída)   interrompida ──┴──desfazer──> desfazendo
```

| Situação             | Ativa (R14) | Pode desfazer                 | Preparo         |
| -------------------- | ----------- | ----------------------------- | --------------- |
| conferindo           | sim         | não                           | sendo carregado |
| conferida            | não         | não                           | cheio           |
| recusada, descartada | não         | não                           | vazio           |
| gravando             | sim         | não                           | cheio           |
| gravada              | não         | sim, se sem conflito (FR-048) | vazio           |
| interrompida         | não         | sim, se sem retomada viva     | vazio           |
| desfazendo           | sim         | —                             | vazio           |
| desfeita             | não         | não                           | vazio           |

## 8. De-para, versão 1, por planilha

Resumo; o detalhe campo a campo é o código versionado (`depara.ts`, R16), conferido por um teste
contra o dicionário de `docs/DADOS_SISDOC.md`, seção 5 (cada um dos 214 campos tem exatamente um
destino ou "só cruzamento").

| Planilha                            | Destino                                                          | Notas                                                                                                                                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pessoa`                            | `pessoa`                                                         | Renomeações `endereco_*` → `end_*`, `rg_data_emissao` → `rg_data_expedicao`; 9 colunas novas                                                                                                                                                                    |
| `vinculo`                           | `matricula` + `vinculo`                                          | `numfunc` → `matricula`, `numvinc` → `numero_vinculo`, `matricula` → `vinculo.matricula_siarh`; cargo efetivo (DI-9); regime e tipo por X5. Só cruzamento: `demitido`, `comissionado`, `cod_cargo_atual`, `cargo_atual`, `cod_cargo_comissionado`, `cod_pessoa` |
| `historico_vinculo`                 | `historico_funcional` (+ COMISSAO em `historico_financeiro`)     | `tipo` por X6; `ato_numero`/`ato_ano` → `portaria`; `ato_descricao` → `descricao`. Só cruzamento: `cod_vinculo`                                                                                                                                                 |
| `historico_cargo`                   | `historico_financeiro` SALARIO (+ COMISSAO do comissionado puro) | Classe do período aberto → `vinculo.classe`                                                                                                                                                                                                                     |
| `ferias`                            | `historico_funcional` FERIAS                                     | `status` por X4; `qtd_dias` → `dias`                                                                                                                                                                                                                            |
| `afastamento_licenca`               | `historico_funcional`                                            | `tipo` por X3; `ato_numero` → `portaria`                                                                                                                                                                                                                        |
| `ato_funcional`                     | `ato_funcional`                                                  | Origem como veio                                                                                                                                                                                                                                                |
| `documento_digitalizado`            | `documento_referencia`                                           | Só cruzamento: `texto_ocr` (P4)                                                                                                                                                                                                                                 |
| `evento`                            | `evento`                                                         | Só cruzamento: as 4 marcações (DI-11)                                                                                                                                                                                                                           |
| `lancamento_financeiro`             | `lancamento_financeiro`                                          | Vínculo pela matrícula do SIARH                                                                                                                                                                                                                                 |
| 8 planilhas de avaliação e carreira | uma tabela para cada                                             | Valores calculados recebidos marcados (seção 3.3)                                                                                                                                                                                                               |

**Contagens.** A versão 1 guarda em coluna própria três campos que o dicionário dava como
renomeação ou correspondência (`vinculo` texto, `tipo_mudanca`/`tipo_afastamento`/`movimento` e
`status` como vieram, além do destino por correspondência) e põe secretaria e local em colunas
próprias (D4). Por isso os números finais podem diferir dos 77 / 125 / 12 de
`docs/DADOS_SISDOC.md`, seção 1.1; o teste do de-para registra os números da versão 1 e a fatia 1
atualiza o documento.

## 9. O que muda no dicionário contratual

No PR da fatia 1, `specs/000-baseline/data-model.md` recebe: as colunas novas das seções 2 e 3;
os tamanhos de `situacao`, `nivel` e `referencia`; a matrícula do SIARH por vínculo; a marca de
valor calculado recebido (princípio III); a obrigatoriedade de `historico_financeiro.valor`
conforme a decisão D3; a regra de `evento_*`; e as tabelas de `importacao` e `preparo`. O teste
`tests/apoio/dicionario-dados.ts` (que compara o dicionário com o esquema) cobre as tabelas novas.
