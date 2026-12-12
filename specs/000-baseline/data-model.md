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
🔒); `TEXTO` = texto sem limite (só no preparo e em textos internos); `DATA`; `INTEIRO`;
`DECIMAL(15,2)`, `DECIMAL(5,2)` (notas e médias), `DECIMAL(6,4)` (pesos) e `DECIMAL` (sem escala, só no
preparo); `BOOLEANO`; `HORA`; `UUID`; `MOMENTO` = data e hora com fuso; `JSON`; `BINÁRIO`;
`LISTA DE INTEIROS`.

**Spec 003 (importação única da base de 18 tabelas do SIARH), fatia 1:** núcleo ampliado, importação
ampliada e esquema `preparo`, de uma vez e aditivos (specs/003-importacao-base-18/data-model.md).
**Valor calculado recebido** (princípio III): gravado como veio, marcado "(valor recebido; regra Rn)" e
com `COMMENT ON COLUMN` "Valor calculado recebido da origem; conferido pela regra Rn"; o valor
recalculado nunca é gravado no núcleo. `carga_inclusao_id` (FK → `importacao.carga`) registra a carga
que incluiu o registro (desfazer em escala).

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
| cod_pessoa | INTEIRO | N | Código da pessoa no SIARH; único quando preenchido; cruzado com o CPF (K4, K5, K8, K9) |
| nome_social | TEXTO(120) | N | Mesma proteção do `nome` |
| uf_nascimento | TEXTO(2) | N | Uma das 27 UFs (conferida na carga, N2) |
| rg_uf | TEXTO(2) | N | Uma das 27 UFs |
| ctps_uf | TEXTO(2) | N | Uma das 27 UFs |
| escolaridade | TEXTO(40) | N | |
| end_complemento | TEXTO(60) 🔒 | N | |
| email | TEXTO(120) 🔒 | N | |
| telefone | TEXTO(20) 🔒 | N | |
| hash_sensivel | BINÁRIO | N | HMAC-SHA-256 da chave e dos campos cifrados normalizados (32 bytes), só para a comparação da carga; não serve para busca |
| revisao_fonte | INTEIRO | S | Começa em 1 e incrementa a cada gravação (gatilho; prova de revisão de rascunhos) |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga; carga que incluiu o registro |
| atualizado_em | MOMENTO | S | |

### `matricula` (1 por matrícula)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK. Sem espaços nas pontas |
| pessoa_id | UUID | S | FK → pessoa.id (lógico: `cpf`). Uma pessoa, N matrículas. (`matricula`, `pessoa_id`) é único, para a FK do vínculo |
| matricula_2 | TEXTO(15) | N | Identificador alternativo; único quando informado. Fica vazia nas matrículas da base de 18 tabelas: a matrícula do SIARH é por vínculo (`vinculo.matricula_siarh`) |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `vinculo` (1 por vínculo da matrícula)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK, FK → matricula |
| numero_vinculo | INTEIRO | S | PK. ≥ 1 |
| id | UUID | S | Identificador interno único, estável entre cargas; usado pelos documentos (FK de `documentos`) |
| pessoa_id | UUID | S | Redundante e garantido por FK (`matricula`, `pessoa_id`) → matricula, com `ON UPDATE CASCADE`; (`id`, `pessoa_id`) é único e permite aos documentos referenciar o vínculo |
| situacao | TEXTO(30) | S | Ampliada de 20 para 30 (spec 003, G13) |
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
| nivel | TEXTO(20) | N | Ampliado de 10 para 20 (spec 003) |
| referencia | TEXTO(20) | N | Ampliada de 10 para 20 (spec 003); composição nos documentos pendente (P8) |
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
| matricula_siarh | TEXTO(15) | N | Matrícula do SIARH (7 dígitos) do vínculo; única e buscável; mostrada como "matrícula 2" na ficha e na busca (spec 003, FR-010) |
| id_funcionario | INTEIRO | N | Liga à ficha financeira do SIARH; único (K24) |
| cod_vinculo | INTEIRO | N | Código do vínculo como veio; regime e tipo vêm da correspondência aprovada (X5) |
| tipo_vinculo_descricao | TEXTO(40) | N | Texto do vínculo como veio (FR-014) |
| processo_admissao | TEXTO(30) | N | |
| status_admissao | TEXTO(20) | N | |
| fim_contrato | DATA | N | Só contrato temporário; pode ser futura |
| motivo_codigo | INTEIRO | N | Código do motivo da vacância; o texto fica em `motivo` |
| cargo_origem | TEXTO(100) | N | |
| carreira | TEXTO(60) | N | |
| tabela_salarial | TEXTO(15) | N | |
| letra_padrao | TEXTO(1) | N | A a J (conferida na carga, N11) |
| valor_salario | DECIMAL(15,2) | N | Valor recebido da origem; não é o salário vigente (princípio III); ≥ 0 |
| horas_mensais | INTEIRO | N | ≥ 0 |
| secretaria_codigo | TEXTO(10) | N | Secretaria (decisão D4 da spec 003) |
| secretaria | TEXTO(100) | N | |
| secretaria_sigla | TEXTO(15) | N | |
| local_codigo | TEXTO(10) | N | Lotação detalhada (pendência de lotação) |
| local | TEXTO(100) | N | |
| data_base_tempo | DATA | N | |
| readaptado | BOOLEANO | N | |
| data_aposentadoria | DATA | N | |
| beneficio_aposentadoria | TEXTO(60) | N | |
| data_licenca_premio | DATA | N | |
| tipo_orcamento | TEXTO(10) | N | |
| revisao_fonte | INTEIRO | S | Começa em 1; incrementa a cada gravação do vínculo e a cada comando que inclui, altera ou exclui histórico dele (gatilhos). Prova de revisão de rascunhos |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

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
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `historico_funcional` (N por vínculo)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, ≥ 1. Gerado pelo banco quando não informado (identidade por padrão); o pacote de 6 tabelas continua informando o seu (R3) |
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
| evento_setor | TEXTO(100) | N | Só `EVENTO` ou linha de `historico_vinculo` (R5) |
| evento_cargo | TEXTO(100) | N | Só `EVENTO` ou linha de `historico_vinculo` |
| evento_referencia | TEXTO(10) | N | Só `EVENTO` ou linha de `historico_vinculo` |
| evento_jornada_semanal | INTEIRO | N | Só `EVENTO` ou linha de `historico_vinculo`; horas, 1 a 168 |
| observacao | TEXTO(255) 🔒 | N | |
| chave_carga | TEXTO(200) | N | Única. Linha do pacote que alimenta o registro: `historico_vinculo:<matrícula SIARH>:<data>:<tipo_mudanca>`, `ferias:<movi_id>` ou `afastamento_licenca:<matrícula>:<tipo>:<início>:<fim>:<ato>` (FR-020) |
| tipo_recebido | TEXTO(60) | N | `tipo_mudanca`, `tipo_afastamento` ou `movimento` como veio; `tipo` vem da correspondência (X3, X6) ou do de-para (FERIAS) |
| situacao_recebida | TEXTO(20) | N | `ferias.status` como veio; `situacao` vem da correspondência (X4) |
| conta_efetivo_exercicio | BOOLEANO | N | Afastamento |
| suspende_estagio | BOOLEANO | N | Afastamento |
| ato_data | DATA | N | Afastamento |
| memorando | TEXTO(30) | N | Férias |
| evento_cargo_codigo | TEXTO(10) | N | Só `EVENTO` ou linha de `historico_vinculo` |
| evento_horas_mensais | INTEIRO | N | Só `EVENTO` ou linha de `historico_vinculo`; ≥ 0 |
| evento_valor | DECIMAL(15,2) | N | Só `EVENTO` ou linha de `historico_vinculo`; ≥ 0 |
| hash_sensivel | BINÁRIO | N | HMAC da chave e dos campos cifrados normalizados (32 bytes), só para a comparação da carga |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

**`tipo`**: `LICENCA_PREMIO`, `LICENCA_SAUDE`, `LICENCA_SEM_REMUNERACAO`,
`INCORPORACAO_PUBLICA` (PB: tempo de serviço público averbado), `INCORPORACAO_PRIVADA`
(PV: tempo de serviço privado averbado), `INCORPORACAO_LICENCA_PREMIO` (LIC/PRE: licença-prêmio
contada como tempo),
`LICENCA_CAPACITACAO`, `LICENCA_OUTRA`, `FERIAS`, `FALTA`, `ABONO`, `PROMOCAO`,
`PROGRESSAO`, `EVENTO`, `REGISTRO_GERAL`, `OBSERVACAO`. Só muda por spec.

**`evento_*`**: só em `tipo` = `EVENTO` ou em linha que vem de `historico_vinculo` (`chave_carga`
começando por `historico_vinculo:`), de qualquer `tipo`: o movimento traz cargo, horas, referência e
valor em todos os tipos (spec 003, FR-008).

### `historico_financeiro` (N por vínculo)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, ≥ 1. Gerado pelo banco quando não informado (identidade por padrão); o pacote de 6 tabelas continua informando o seu (R3) |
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
| valor | DECIMAL(15,2) | N | ≥ 0. Obrigatório, salvo no período `COMISSAO` derivado de `historico_vinculo` sem valor (`chave_carga` começando por `historico_vinculo:comissao:`; decisão D3 da spec 003) |
| observacao | TEXTO(255) | N | |
| chave_carga | TEXTO(200) | N | Única. `historico_cargo:<matrícula SIARH>:<início>` (SALARIO), `historico_cargo:cc:<matrícula>:<início>` (COMISSAO do comissionado puro) ou `historico_vinculo:comissao:<matrícula>:<nomeação>` (COMISSAO de efetivo e estabilizado) |
| cargo_codigo | TEXTO(10) | N | |
| cargo_descricao | TEXTO(100) | N | |
| horas_mensais | INTEIRO | N | ≥ 0 |
| letra_padrao | TEXTO(1) | N | |
| tabela_salarial | TEXTO(15) | N | |
| nivel | TEXTO(20) | N | |
| classe | TEXTO(5) | N | I, II ou III; a do período aberto vai também para `vinculo.classe` |
| lotacao_codigo | TEXTO(10) | N | |
| lotacao | TEXTO(100) | N | |
| secretaria_codigo | TEXTO(10) | N | |
| secretaria | TEXTO(100) | N | |
| especialidade | TEXTO(100) | N | |
| carreira | TEXTO(60) | N | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `evento` (catálogo de eventos da folha; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| cod_evento | INTEIRO | S | PK |
| nome_evento | TEXTO(100) | S | |
| tipo_evento | TEXTO(10) | S | `PROVENTO` ou `DESCONTO` |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `evento_marcacao` (marcações mantidas no SisDoc pela área; DI-11, FR-019)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| cod_evento | INTEIRO | S | FK → evento |
| base_ipam | BOOLEANO | S | |
| base_inss | BOOLEANO | S | |
| usar_em_dof | BOOLEANO | S | |
| usar_em_dtc | BOOLEANO | S | |
| referencia_aprovacao | TEXTO(200) | S | Referência da aprovação da área |
| registrado_por | UUID | S | FK → seguranca.usuario (admin) |
| registrado_em | MOMENTO | S | |
| substituida_em | MOMENTO | N | Vazia = marcação vigente; uma vigente por evento (índice único parcial) |

As quatro marcações do pacote são só lidas e comparadas com a vigente (X1, X2).

### `lancamento_financeiro` (lançamentos da folha; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco quando não informado |
| matricula | TEXTO(10) | S | FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| ano | INTEIRO | S | Igual ao ano do arquivo (N35) |
| mes | INTEIRO | S | 1 a 12 |
| tipo_folha | TEXTO(25) | S | 5 valores (N33) |
| cod_evento | INTEIRO | S | FK → evento |
| quantidade | DECIMAL(15,2) | N | Dias, % ou parcela |
| valor | DECIMAL(15,2) | S | ≥ 0 (descontos vêm positivos) |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

Chave: `matricula` + `numero_vinculo` + `ano` + `mes` + `tipo_folha` + `cod_evento` (única).

### `ato_funcional` (atos; DI-7, DI-10; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id_ato | INTEIRO | S | PK, da origem |
| matricula | TEXTO(10) | S | FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo_ato | TEXTO(20) | S | |
| numero_ato | TEXTO(20) | S | |
| data_ato | DATA | S | |
| data_publicacao_dom | DATA | N | |
| assunto | TEXTO(60) | S | Liga o ato ao fato (C7) |
| data_efeito | DATA | S | |
| origem | TEXTO(20) | S | SIARH, DOSSIÊ FÍSICO ou CADASTRO MANUAL, como veio; fora de cálculo (princípio I; FR-017) |
| id_documento | INTEIRO | N | Referência ao documento, **sem FK**: documento inexistente é aviso (K16) e o valor fica gravado |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

Não gera linha no histórico funcional (DI-10).

### `documento_referencia` (referências de dossiê; princípio VI; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id_documento | INTEIRO | S | PK |
| matricula | TEXTO(10) | S | FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| caminho_arquivo | TEXTO(500) | S | Só o caminho; a imagem não entra |
| pagina | INTEIRO | S | ≥ 1; única com o vínculo (K25) |
| tipo_documento | TEXTO(60) | S | |
| status_ocr | TEXTO(12) | S | `PENDENTE`, `PROCESSADO`, `CONFERIDO` |
| conferido_por | TEXTO(15) | N | Matrícula do SIARH como veio, sem FK (K22) |
| data_conferencia | DATA | N | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

`texto_ocr` é lido e não gravado (FR-018; P4).

### `fator_avaliacao` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| cod_fator | INTEIRO | S | PK |
| descricao | TEXTO(100) | S | |
| peso | DECIMAL(6,4) | S | |
| vigencia_inicio | DATA | S | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `estagio_probatorio` (1 por vínculo; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK, FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | PK, FK → vinculo |
| data_inicio | DATA | S | |
| data_fim_prevista | DATA | S | Valor recebido; regra R5 |
| dias_suspensos | INTEIRO | S | Valor recebido; regra R4; ≥ 0 |
| resultado | TEXTO(15) | N | |
| data_estabilidade | DATA | N | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `avaliacao` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id_avaliacao | INTEIRO | S | PK |
| matricula | TEXTO(10) | S | FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo | TEXTO(20) | S | |
| periodo_referencia | TEXTO(20) | S | |
| avaliador_matricula | TEXTO(15) | S | Matrícula do SIARH como veio, sem FK (K11) |
| nota_autoavaliacao | DECIMAL(5,2) | S | |
| nota_chefia | DECIMAL(5,2) | S | Valor recebido; regra R1 |
| divergencia_maior_20 | BOOLEANO | S | Valor recebido; regra N23 |
| nota_final | DECIMAL(5,2) | S | Valor recebido; regra R2 |
| conceito | TEXTO(15) | N | Valor recebido; regra R3 |
| decisao_comissao | TEXTO(60) | N | |
| data_ciencia | DATA | S | |
| recurso | TEXTO(200) | N | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `avaliacao_fator` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id_avaliacao | INTEIRO | S | PK, FK → avaliacao |
| fator | INTEIRO | S | PK, FK → fator_avaliacao.cod_fator |
| nota | DECIMAL(5,2) | S | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `progressao` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK, FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | PK, FK → vinculo |
| padrao_anterior | TEXTO(1) | S | |
| padrao_novo | TEXTO(1) | S | |
| inicio_intersticio | DATA | S | |
| media_avaliacoes | DECIMAL(5,2) | S | Valor recebido; regra R6 (proposta, P7) |
| data_processamento | DATA | S | PK |
| data_efeito_financeiro | DATA | N | Só na concedida |
| resultado | TEXTO(12) | S | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `promocao` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK, FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | PK, FK → vinculo |
| classe_anterior | TEXTO(5) | S | |
| classe_nova | TEXTO(5) | S | |
| inicio_intersticio | DATA | S | |
| media_3_ultimas | DECIMAL(5,2) | S | Valor recebido; regra R7 (proposta, P7) |
| data_processamento | DATA | S | PK |
| data_efeito_financeiro | DATA | N | Só na concedida |
| resultado | TEXTO(30) | S | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `capacitacao_titulacao` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco quando não informado |
| chave_carga | TEXTO(600) | S | Única. Chave natural: todos os campos menos `id_documento` (FR-020) |
| matricula | TEXTO(10) | S | FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo | TEXTO(15) | S | |
| titulo_curso | TEXTO(200) | S | |
| instituicao | TEXTO(200) | S | |
| carga_horaria | INTEIRO | S | ≥ 0 |
| data_conclusao | DATA | S | |
| id_documento | INTEIRO | N | Referência ao documento, sem FK (K16) |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

### `comissao_desenvolvimento` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| matricula | TEXTO(10) | S | PK, FK → vinculo (com `numero_vinculo`); a matrícula do SIARH recebida é resolvida para o vínculo na conferência |
| numero_vinculo | INTEIRO | S | PK, FK → vinculo |
| forma_ingresso | TEXTO(10) | S | |
| mandato_inicio | DATA | S | PK |
| mandato_fim | DATA | S | |
| carga_id | UUID | N | FK → importacao.carga |
| carga_inclusao_id | UUID | N | FK → importacao.carga |

Valores calculados recebidos (princípio III): `estagio_probatorio.data_fim_prevista` (R5) e
`dias_suspensos` (R4), `avaliacao.nota_chefia` (R1), `divergencia_maior_20` (N23), `nota_final` (R2) e
`conceito` (R3), `progressao.media_avaliacoes` (R6) e `promocao.media_3_ultimas` (R7). Progressão e
promoção não geram linha no histórico funcional (DI-10).

## Esquema `importacao` — cargas (importação única)

### `carga`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | UUID | S | PK |
| canal | TEXTO(10) | S | `arquivo` ou `api` |
| modo | TEXTO(12) | S | `incremental` ou `completa` (a base de 18 tabelas usa sempre `completa`) |
| usuario_id | UUID | N | FK → seguranca.usuario; obrigatório quando `canal` = `arquivo`; vazio quando automática (pull) |
| hash_pacote | TEXTO(64) | N | SHA-256 do pacote recebido, em 64 dígitos hexadecimais minúsculos |
| situacao | TEXTO(12) | S | `validada`, `gravada`, `falhou`, `desfeita` e, na base de 18 tabelas, `conferindo`, `conferida`, `gravando`, `interrompida`, `desfazendo`, `descartada`, `recusada`. Só uma carga em `conferindo`, `gravando` ou `desfazendo` por vez (índice único parcial) |
| contagens | JSON | S | Incluídos, alterados, inalterados, rejeitados, divergentes por tabela. Padrão `{}` |
| iniciada_em | MOMENTO | S | |
| concluida_em | MOMENTO | N | |
| desfeita_em | MOMENTO | N | Preenchido se e somente se `situacao` = `desfeita` |
| formato | TEXTO(10) | S | `pacote6` (padrão; pacote de 6 tabelas, até a retirada) ou `base18` |
| fase | TEXTO(12) | N | Etapa em curso: `recebendo`, `lendo`, `chaves`, `integridade`, `coerencia`, `recalculo`, `area`, `comparacao`, `gravando`, `desfazendo` |
| data_corte | DATA | N | Obrigatória no formato `base18` |
| manifesto | BOOLEANO | N | O pacote trouxe manifesto |
| versao_depara | INTEIRO | N | Versão do de-para usada (FK lógica para `versao_artefato`) |
| versao_catalogo | INTEIRO | N | Versão do catálogo de regras usada |
| versoes_correspondencia | JSON | N | Id da versão de cada tabela de correspondência usada |
| retoma_carga_id | UUID | N | FK → carga; carga interrompida que esta completa |
| conferida_em | MOMENTO | N | |
| gravacao_iniciada_em | MOMENTO | N | |
| cancelamento_pedido_em | MOMENTO | N | |
| cancelado_por | UUID | N | FK → seguranca.usuario |
| interrompida_em | MOMENTO | N | |
| motivo_interrupcao | TEXTO(20) | N | `cancelamento`, `parada_do_servico`, `falta_de_espaco`, `falha`, `desfazer_incompleto` |
| motivo_descarte | TEXTO(20) | N | `cancelada`, `sem_mudancas`, `substituida`, `parada_do_servico` |
| motivo_recusa | TEXTO(500) | N | Regra P, G1 ou do ZIP e o arquivo, sem dado pessoal |
| desfazer_motivo | TEXTO(500) | N | |
| desfeita_por | UUID | N | FK → seguranca.usuario |
| pulso_em | MOMENTO | N | Pulso do processo da importação |

### `carga_alteracao` (permite desfazer)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| carga_id | UUID | S | FK → carga |
| tabela | TEXTO(30) | S | Uma das tabelas de dado do esquema `nucleo`: `pessoa`, `matricula`, `vinculo`, `dependente`, `historico_funcional`, `historico_financeiro` e as 12 tabelas novas da spec 003 que a carga grava (todas menos `evento_marcacao`). Na base de 18 tabelas, só os alterados geram linha; os incluídos são marcados por `carga_inclusao_id` |
| chave | JSON | S | Chave do registro (sem CPF em claro: usa `pessoa_id`) |
| acao | TEXTO(10) | S | `incluido`, `alterado` |
| anterior | BINÁRIO 🔒 | N | Imagem anterior completa: obrigatória quando `alterado`, vazia quando `incluido` |

Imutável: gatilho recusa alteração e exclusão.

### `carga_ocorrencia`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| carga_id | UUID | S | FK → carga |
| tabela | TEXTO(30) | S | Uma das seis tabelas do pacote de 6 tabelas ou uma das 18 planilhas da base |
| posicao | INTEIRO | N | ≥ 1. Linha do arquivo (cabeçalho = 1) ou posição no lote da API |
| tipo | TEXTO(12) | S | `rejeitada`, `divergente`, `removida` (removida na API: só conferência), `normalizada`, `aviso` |
| motivo | TEXTO(500) | N | Sem dado pessoal em claro. Obrigatório sem `regra`; na base de 18 tabelas o texto vem do catálogo pela regra |
| arquivo | TEXTO(60) | N | Nome do arquivo (`lancamento_financeiro_2023.csv`) |
| regra | TEXTO(6) | N | Código do catálogo (G6, K10, C11…) |
| campo | TEXTO(60) | N | |
| causa_ocorrencia_id | INTEIRO | N | FK → carga_ocorrencia; ocorrência raiz quando a linha caiu por outra |
| valor_original | TEXTO(200) | N | Original (ou recebido), só em campo não sensível |
| valor_novo | TEXTO(200) | N | Normalizado (ou esperado), só em campo não sensível |
| valor_original_cifrado | BINÁRIO | N | O mesmo, cifrado, em campo sensível (FR-065); exclusivo com `valor_original` |
| valor_novo_cifrado | BINÁRIO | N | O mesmo, cifrado, em campo sensível; exclusivo com `valor_novo` |
| nao_recalculado | BOOLEANO | S | Aviso de "não recalculado", com a causa raiz (FR-030). Padrão falso |

Imutável: gatilho recusa alteração e exclusão, salvo apagar as ocorrências de carga `descartada` há
mais de 30 dias (pela `concluida_em`; R24).

### `carga_arquivo` (arquivos reconhecidos; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| carga_id | UUID | S | FK → carga |
| nome | TEXTO(60) | S | Nome do arquivo no pacote |
| planilha | TEXTO(30) | S | Planilha reconhecida |
| ano | INTEIRO | N | Só no financeiro |
| linhas | INTEIRO | N | ≥ 0 |
| bytes | INTEIRO | N | ≥ 0 |
| sha256 | TEXTO(64) | N | 64 dígitos hexadecimais minúsculos |

Imutável a partir da gravação (carga `gravando`, `gravada`, `interrompida`, `desfazendo` ou `desfeita`).

### `carga_progresso` (progresso por planilha e fase; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| carga_id | UUID | S | PK, FK → carga |
| planilha | TEXTO(30) | S | PK |
| fase | TEXTO(20) | S | PK |
| linhas_total | INTEIRO | S | ≥ 0 |
| linhas_feitas | INTEIRO | S | ≥ 0 |
| lotes_total | INTEIRO | S | ≥ 0 |
| lotes_feitos | INTEIRO | S | ≥ 0 |
| atualizado_em | MOMENTO | S | |

### `carga_contagem` (relatório por planilha; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| carga_id | UUID | S | PK, FK → carga |
| planilha | TEXTO(30) | S | PK |
| lidas | INTEIRO | S | |
| normalizadas | INTEIRO | S | |
| rejeitadas_diretas | INTEIRO | S | |
| rejeitadas_cascata | INTEIRO | S | |
| com_aviso | INTEIRO | S | |
| incluir | INTEIRO | S | |
| alterar | INTEIRO | S | |
| inalteradas | INTEIRO | S | |
| divergentes | INTEIRO | S | |
| removidas | INTEIRO | S | |

### `carga_cascata` (cascata por causa raiz, compacta; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| carga_id | UUID | S | FK → carga |
| causa_ocorrencia_id | INTEIRO | S | FK → carga_ocorrencia |
| planilha | TEXTO(30) | S | |
| arquivo | TEXTO(60) | S | |
| total | INTEIRO | S | ≥ 1 |
| linhas | LISTA DE INTEIROS | S | Linhas levadas pela causa |

Imutável, com a mesma exceção de retenção de `carga_ocorrencia` (as duas são apagadas juntas).

### `versao_artefato` (versões do de-para e do catálogo; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| tipo | TEXTO(10) | S | PK. `depara` ou `catalogo` |
| versao | INTEIRO | S | PK. ≥ 1 |
| sha256 | TEXTO(64) | S | SHA-256 do conteúdo serializado |
| conteudo | JSON | S | |
| registrada_em | MOMENTO | S | |

Imutável.

### `correspondencia_versao` (tabelas aprovadas pela área; spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| id | INTEIRO | S | PK, gerado pelo banco |
| tipo | TEXTO(15) | S | `afastamento`, `ferias_status`, `cod_vinculo`, `tipo_mudanca`; único com `versao` |
| versao | INTEIRO | S | ≥ 1 |
| referencia_aprovacao | TEXTO(200) | S | |
| registrada_por | UUID | S | FK → seguranca.usuario |
| registrada_em | MOMENTO | S | |

Imutável.

### `correspondencia_item` (spec 003)

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| versao_id | INTEIRO | S | PK, FK → correspondencia_versao |
| codigo_origem | TEXTO(100) | S | PK |
| valor | JSON | S | `tipo`; `situacao`; ou `regime_juridico` + `tipo_vinculo` |

Imutável.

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

## Esquema `preparo` — conferência da base de 18 tabelas (spec 003)

Tabelas `UNLOGGED`, uma por planilha, descartáveis: esvaziadas por `TRUNCATE` no início de cada
conferência, ao fim da gravação, no descarte e na interrupção (research.md R5 da spec 003). A etapa (a)
grava a linha já normalizada e tipada; as etapas seguintes são comandos SQL sobre estas tabelas. Os
campos cifrados no núcleo entram cifrados (🔒) e o CPF também como HMAC (#), para as junções das regras
K. `texto_ocr` não entra: é lido e descartado (FR-018). O papel do aplicativo tem `SELECT`, `INSERT`,
`UPDATE`, `DELETE` e `TRUNCATE`, sem `CREATE`; o `ANALYZE` é feito por `preparo.atualizar_estatisticas()`
(SECURITY DEFINER). Os índices das junções (linha, matrícula, CPF, códigos) são criados pelo esquema.

### `pessoa`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| cod_pessoa | INTEIRO | N | |
| cpf | TEXTO 🔒 # | N | Campo `cpf` cifrado; HMAC para as junções das regras K |
| nome | TEXTO | N | |
| nome_social | TEXTO | N | |
| data_nascimento | DATA | N | |
| sexo | TEXTO | N | |
| estado_civil | TEXTO | N | |
| nome_mae | TEXTO 🔒 | N | Campo `nome_mae` cifrado |
| nome_pai | TEXTO 🔒 | N | Campo `nome_pai` cifrado |
| nacionalidade | TEXTO | N | |
| naturalidade | TEXTO | N | |
| uf_nascimento | TEXTO | N | |
| rg_numero | TEXTO 🔒 | N | Campo `rg_numero` cifrado |
| rg_orgao_emissor | TEXTO | N | |
| rg_uf | TEXTO | N | |
| rg_data_emissao | DATA | N | |
| pis_pasep | TEXTO 🔒 | N | Campo `pis_pasep` cifrado |
| titulo_eleitor | TEXTO 🔒 | N | Campo `titulo_eleitor` cifrado |
| titulo_zona | TEXTO | N | |
| titulo_secao | TEXTO | N | |
| ctps_numero | TEXTO 🔒 | N | Campo `ctps_numero` cifrado |
| ctps_serie | TEXTO | N | |
| ctps_uf | TEXTO | N | |
| escolaridade | TEXTO | N | |
| endereco_logradouro | TEXTO 🔒 | N | Campo `endereco_logradouro` cifrado |
| endereco_numero | TEXTO 🔒 | N | Campo `endereco_numero` cifrado |
| endereco_complemento | TEXTO 🔒 | N | Campo `endereco_complemento` cifrado |
| endereco_bairro | TEXTO | N | |
| endereco_cidade | TEXTO | N | |
| endereco_uf | TEXTO | N | |
| endereco_cep | TEXTO 🔒 | N | Campo `endereco_cep` cifrado |
| email | TEXTO 🔒 | N | Campo `email` cifrado |
| telefone | TEXTO 🔒 | N | Campo `telefone` cifrado |

### `vinculo`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| id_funcionario | INTEIRO | N | |
| numfunc | INTEIRO | N | |
| numvinc | INTEIRO | N | |
| cod_pessoa | INTEIRO | N | |
| cpf | TEXTO 🔒 # | N | Campo `cpf` cifrado; HMAC para as junções das regras K |
| data_admissao | DATA | N | |
| data_nomeacao | DATA | N | |
| processo_admissao | TEXTO | N | |
| cod_vinculo | INTEIRO | N | |
| vinculo | TEXTO | N | |
| status_admissao | TEXTO | N | |
| demitido | BOOLEANO | N | |
| data_demissao | DATA | N | |
| fim_contrato | DATA | N | |
| mov_vacancia_cod | INTEIRO | N | |
| mov_vacancia | TEXTO | N | |
| cod_cargo_atual | INTEIRO | N | |
| cargo_atual | TEXTO | N | |
| cod_cargo_efetivo | INTEIRO | N | |
| cargo_efetivo | TEXTO | N | |
| comissionado | BOOLEANO | N | |
| cod_cargo_comissionado | INTEIRO | N | |
| cargo_origem | TEXTO | N | |
| cbo | TEXTO | N | |
| carreira | TEXTO | N | |
| nivel | TEXTO | N | |
| referencia | TEXTO | N | |
| tabela | TEXTO | N | |
| letra_padrao | TEXTO | N | |
| valor_salario | DECIMAL | N | |
| horas_semanais | INTEIRO | N | |
| horas_mensais_efetivo | INTEIRO | N | |
| cod_unidade | INTEIRO | N | |
| unidade | TEXTO | N | |
| sigla_unidade | TEXTO | N | |
| cod_local | INTEIRO | N | |
| local | TEXTO | N | |
| data_base_tempo | DATA | N | |
| readaptado | BOOLEANO | N | |
| data_aposentadoria | DATA | N | |
| beneficio_aposentadoria | TEXTO | N | |
| data_licenca_premio | DATA | N | |
| situacao_atual | TEXTO | N | |
| tipo_orcamento | TEXTO | N | |

### `historico_vinculo`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| data_movimento | DATA | N | |
| tipo_mudanca | TEXTO | N | |
| ato_numero | TEXTO | N | |
| ato_ano | INTEIRO | N | |
| ato_descricao | TEXTO 🔒 | N | Campo `ato_descricao` cifrado |
| cod_vinculo | INTEIRO | N | |
| cod_cargo | INTEIRO | N | |
| cargo | TEXTO | N | |
| horas_mensais | INTEIRO | N | |
| cod_salario | TEXTO | N | |
| valor_salario | DECIMAL | N | |

### `historico_cargo`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| cod_cargo | INTEIRO | N | |
| cargo | TEXTO | N | |
| data_inicio | DATA | N | |
| data_fim | DATA | N | |
| horas_mensais | INTEIRO | N | |
| cod_referencia | TEXTO | N | |
| letra_padrao | TEXTO | N | |
| tabela | TEXTO | N | |
| nivel | TEXTO | N | |
| classe | TEXTO | N | |
| valor_salario | DECIMAL | N | |
| cod_unidade | INTEIRO | N | |
| unidade | TEXTO | N | |
| cod_unidade_pai | INTEIRO | N | |
| unidade_pai | TEXTO | N | |
| especialidade | TEXTO | N | |
| carreira | TEXTO | N | |
| observacao | TEXTO | N | |

### `ferias`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| movi_id | INTEIRO | N | |
| matricula | TEXTO | N | |
| movimento | TEXTO | N | |
| data_inicio | DATA | N | |
| data_fim | DATA | N | |
| qtd_dias | INTEIRO | N | |
| aquisitivo_inicio | DATA | N | |
| aquisitivo_fim | DATA | N | |
| status | TEXTO | N | |
| memorando | TEXTO | N | |
| observacao | TEXTO 🔒 | N | Campo `observacao` cifrado |

### `afastamento_licenca`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| tipo_afastamento | TEXTO | N | |
| data_inicio | DATA | N | |
| data_fim | DATA | N | |
| conta_efetivo_exercicio | BOOLEANO | N | |
| suspende_estagio | BOOLEANO | N | |
| ato_numero | TEXTO | N | |
| ato_data | DATA | N | |

### `ato_funcional`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| id_ato | INTEIRO | N | |
| matricula | TEXTO | N | |
| tipo_ato | TEXTO | N | |
| numero_ato | TEXTO | N | |
| data_ato | DATA | N | |
| data_publicacao_dom | DATA | N | |
| assunto | TEXTO | N | |
| data_efeito | DATA | N | |
| origem | TEXTO | N | |
| id_documento | INTEIRO | N | |

### `documento_digitalizado`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| id_documento | INTEIRO | N | |
| matricula | TEXTO | N | |
| caminho_arquivo | TEXTO | N | |
| pagina | INTEIRO | N | |
| tipo_documento | TEXTO | N | |
| status_ocr | TEXTO | N | |
| conferido_por | TEXTO | N | |
| data_conferencia | DATA | N | |

### `evento`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| cod_evento | INTEIRO | N | |
| nome_evento | TEXTO | N | |
| tipo_evento | TEXTO | N | |
| base_ipam | BOOLEANO | N | |
| base_inss | BOOLEANO | N | |
| usar_em_dof | BOOLEANO | N | |
| usar_em_dtc | BOOLEANO | N | |

### `lancamento_financeiro`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Ano do arquivo do financeiro |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| ano | INTEIRO | N | |
| mes | INTEIRO | N | |
| tipo_folha | TEXTO | N | |
| cod_evento | INTEIRO | N | |
| quantidade | DECIMAL | N | |
| valor | DECIMAL | N | |

### `estagio_probatorio`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| data_inicio | DATA | N | |
| data_fim_prevista | DATA | N | |
| dias_suspensos | INTEIRO | N | |
| resultado | TEXTO | N | |
| data_estabilidade | DATA | N | |

### `avaliacao`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| id_avaliacao | INTEIRO | N | |
| matricula | TEXTO | N | |
| tipo | TEXTO | N | |
| periodo_referencia | TEXTO | N | |
| avaliador_matricula | TEXTO | N | |
| nota_autoavaliacao | DECIMAL | N | |
| nota_chefia | DECIMAL | N | |
| divergencia_maior_20 | BOOLEANO | N | |
| nota_final | DECIMAL | N | |
| conceito | TEXTO | N | |
| decisao_comissao | TEXTO | N | |
| data_ciencia | DATA | N | |
| recurso | TEXTO | N | |

### `avaliacao_fator`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| id_avaliacao | INTEIRO | N | |
| fator | INTEIRO | N | |
| nota | DECIMAL | N | |

### `fator_avaliacao`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| cod_fator | INTEIRO | N | |
| descricao | TEXTO | N | |
| peso | DECIMAL | N | |
| vigencia_inicio | DATA | N | |

### `progressao`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| padrao_anterior | TEXTO | N | |
| padrao_novo | TEXTO | N | |
| inicio_intersticio | DATA | N | |
| media_avaliacoes | DECIMAL | N | |
| data_processamento | DATA | N | |
| data_efeito_financeiro | DATA | N | |
| resultado | TEXTO | N | |

### `promocao`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| classe_anterior | TEXTO | N | |
| classe_nova | TEXTO | N | |
| inicio_intersticio | DATA | N | |
| media_3_ultimas | DECIMAL | N | |
| data_processamento | DATA | N | |
| data_efeito_financeiro | DATA | N | |
| resultado | TEXTO | N | |

### `capacitacao_titulacao`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula | TEXTO | N | |
| tipo | TEXTO | N | |
| titulo_curso | TEXTO | N | |
| instituicao | TEXTO | N | |
| carga_horaria | INTEIRO | N | |
| data_conclusao | DATA | N | |
| id_documento | INTEIRO | N | |

### `comissao_desenvolvimento`

| Coluna | Tipo | OBR | Observação |
| --- | --- | --- | --- |
| linha | INTEIRO | S | Linha no arquivo (cabeçalho = 1) |
| arquivo | INTEIRO | N | Vazio (só o financeiro tem um arquivo por ano) |
| resumo_bruto | BINÁRIO | S | SHA-256 da linha bruta (G4) |
| estado | TEXTO | S | `formato_ok`, `rejeitada`, `divergente`, `ok` |
| causa_ocorrencia_id | INTEIRO | N | Ocorrência raiz quando a linha caiu em cascata |
| acao | TEXTO | N | `incluir`, `alterar`, `inalterada`, `divergente`, depois da comparação |
| chave_bruta | TEXTO | N | Chave como lida, para a `removida` mesmo em linha rejeitada |
| registro_destino | TEXTO | N | Chave do registro do núcleo a alterar |
| matricula_membro | TEXTO | N | |
| forma_ingresso | TEXTO | N | |
| mandato_inicio | DATA | N | |
| mandato_fim | DATA | N | |

## Gatilhos dos esquemas `nucleo` e `importacao`

- `nucleo.atualizar_revisao_fonte`: em `pessoa` e `vinculo`, põe `revisao_fonte` = 1 na
  inclusão e soma 1 a cada alteração.
- `nucleo.revisar_vinculo_do_historico`: inclusão, alteração ou exclusão em
  `historico_funcional` ou `historico_financeiro` incrementa a `revisao_fonte` do vínculo. Gatilho por
  comando, com tabela de transição (spec 003, R11): cada vínculo afetado sobe uma vez por comando.
- `nucleo.validar_cpf_dependente`: recusa dependente cujo CPF seja o do titular (comparação
  pelo HMAC).
- `nucleo.bloquear_escrita_na_conferencia`: toda escrita em `pessoa`, `matricula`, `vinculo`,
  `dependente` e nos dois históricos toma, em modo exclusivo, o bloqueio consultivo que a
  leitura da fonte das DOFs e DTCs toma em modo compartilhado (`CHAVE_BLOQUEIO_FONTE_DOF`). As 13
  tabelas novas da spec 003 não o tomam: nenhum documento as lê nesta spec (P10).
- `seguranca.bloquear_mutacao`: torna `carga_alteracao`, `versao_artefato`,
  `correspondencia_versao` e `correspondencia_item` imutáveis.
- `importacao.proteger_ocorrencia_retida`: torna `carga_ocorrencia` e `carga_cascata` imutáveis, salvo
  apagar as de carga `descartada` há mais de 30 dias (R24).
- `importacao.proteger_arquivo_de_carga_gravada`: `carga_arquivo` fica imutável a partir da gravação.

Função de manutenção (não é gatilho): `nucleo.atualizar_estatisticas()`, com SECURITY DEFINER do
proprietário e EXECUTE só para o papel do aplicativo, roda ANALYZE nas tabelas do núcleo. O aplicativo a
chama logo depois de cada carga confirmada (arquivo, pull e desfazer), porque o papel do aplicativo não é
dono das tabelas e, no PostgreSQL 16, não pode rodar ANALYZE. Sem ela, até o autovacuum agir, a busca por
nome usa um plano ruim. Na spec 003 ela passa a incluir as 13 tabelas novas, e `preparo.atualizar_estatisticas()`
faz o mesmo no preparo, depois da carga de cada planilha.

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
