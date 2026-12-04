# SisDOC — documentação de dados

> **Duas camadas.** O **modelo do banco** (seções 2.1, 3 e 4) é o modelo de dados alvo aprovado pelo responsável em 25/11/2026 e implementado pela spec `000-baseline`; o que a Produção ainda não cumpre está na [frente H do ROADMAP](ROADMAP.md#h-adequação-ao-modelo-de-dados-alvo--implementada-pela-spec-000-baseline). A **base de alimentação** (seções 1.1, 2.2 e 5) é a estrutura de 18 tabelas em 5 módulos que a origem vai exportar, definida pelo responsável nos documentos entregues em 04/12/2026 junto com a [base fictícia](BASE_FICTICIA.md), que serviu para testá-la. A passagem de uma camada para a outra depende da spec da importação da base de 18 tabelas, que ainda não existe. Até lá, a carga continua no pacote de 6 tabelas descrito em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md).

Sistema interno de emissão de DOFs e DTCs, Prefeitura Municipal de São Luís (SEMAD).

Campos marcados com **(\*)** foram acrescentados a partir dos layouts da ficha funcional (FFR1) e do histórico funcional completo (FFR2). Não estavam na lista original.

## 1. Visão geral

O banco do SisDoc é separado em 3 grupos de tabelas:

1. **Dados funcionais** (cadastro)
2. **Histórico funcional** (licenças, faltas, abonos, férias)
3. **Histórico financeiro**

### 1.1 Base de alimentação: 18 tabelas em 5 módulos

A origem entrega um arquivo CSV por tabela (formato em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#formato-da-base-de-18-tabelas)). São 214 campos: 154 obrigatórios, 17 condicionais e 43 opcionais. A planilha do responsável diz 156 e 15; a diferença é a `data_efeito_financeiro` da progressão e da promoção, que só existe quando o resultado é CONCEDIDA (seção 5.1).

| Módulo | Tabelas | Campos | Obrig. | Cond. | Situação na origem | Destino no banco atual |
| --- | --- | ---: | ---: | ---: | --- | --- |
| 1. Cadastro | `pessoa` | 33 | 19 | 0 | Disponível no SIARH | `pessoa` (24 campos) |
| 2. Vínculo funcional | `vinculo` | 45 | 24 | 7 | Disponível no SIARH | `matricula` e `vinculo` (21 campos) |
| 3. Histórico funcional | `historico_vinculo`, `historico_cargo`, `ferias`, `afastamento_licenca`, `ato_funcional`, `documento_digitalizado` | 69 | 53 | 4 | Férias disponível; 39 campos falta exportar; atos e dossiês por cadastro ou OCR | `historico_funcional` e `historico_financeiro` (36 campos) |
| 4. Financeiro | `evento`, `lancamento_financeiro` | 14 | 13 | 0 | Disponível com ressalva (PDF, só SEMED 01 a 10/2026) | nenhum |
| 5. Avaliação e carreira | `estagio_probatorio`, `avaliacao`, `avaliacao_fator`, `fator_avaliacao`, `progressao`, `promocao`, `capacitacao_titulacao`, `comissao_desenvolvimento` | 53 | 45 | 6 | Nasce no SisDoc (cadastro) | só progressões e promoções concedidas, como fato do histórico (8 campos) |
| **Total** | **18** | **214** | **154** | **17** | 103 disponíveis, 39 falta exportar, 72 cadastro/dossiê | **89 com destino, 125 sem destino** |

O que isso quer dizer:

- **Cadastro e vínculo** cabem quase inteiros no banco atual, com renomeações e três de-paras (número do vínculo, regime jurídico e situação; pendências Q2, Q8 e Q9).
- **Histórico funcional** cabe no `historico_funcional` e no `historico_financeiro`, mas três tabelas não têm `id` estável (Q7) e há tipos sem correspondência (Q14, Q15).
- **Financeiro** (folha mensal por evento) não tem destino: o histórico financeiro do banco é por período. É a frente A do [ROADMAP](ROADMAP.md).
- **Avaliação e carreira** é um módulo que o SisDoc não tem (Q12).
- **Dossiês** (`documento_digitalizado`) e a origem dos atos conflitam com a constituição e com a decisão de 25/11/2026 (Q1, Q6).

### 1.2 Dados funcionais: alimentam a documentação com

- Nome
- CPF
- Nome da mãe
- Nome do pai
- Nascimento
- Sexo (\*)
- Estado civil (\*)
- Nacionalidade (\*)
- Naturalidade (\*)
- Endereço
- PIS/PASEP
- RG
- Órgão expedidor do RG
- Expedição do RG (data)
- Título de eleitor (\*número, zona e seção)
- CTPS (\*número e série)
- Habilitação (\*)
- Dependentes (\*nome, CPF, parentesco, nascimento)
- Matrícula
- Matrícula 2 (\*)
- Regime jurídico
- Categoria (\*)
- Tipo de vínculo (\*)
- Cargo
- Código do cargo / CBO (\*)
- Classe
- Nível
- Referência
- Setor
- Código do órgão
- Órgão (lotação)
- Órgão de vinculação (\*)
- Unidade de exercício (\*)
- Turno, jornada semanal e horário (\*)
- Admissão
- Nomeação, posse e exercício (\*datas)
- Desligamento
- Situação (\*ativo, inativo etc.)
- Forma de pagamento, banco, agência, conta e sindicato (\*)

Na base de 18 tabelas, vêm dos módulos 1 e 2. Não vêm: habilitação, dependentes, regime jurídico (só por de-para do tipo de vínculo), posse, exercício, turno, horário, órgão de vinculação, vínculo anterior e posterior, forma de pagamento, dados bancários e sindicato.

### 1.3 Histórico funcional: alimenta a documentação com

- Licença prêmio
- Licença para tratamento de saúde
- Licença sem remuneração
- Licença para capacitação (\*)
- Outras licenças e afastamentos (tipo, início, término)
- Férias (período aquisitivo, período de gozo, situação, 1/3 constitucional)
- Faltas
- Abonos
- Frequência (\*código e tipo de ocorrência, dias)
- Mapa anual (\*ano, mês, código, dias)
- Eventos do vínculo (\*nomeação, designação, com período, setor, cargo, referência e jornada)
- Promoções
- Progressões
- Histórico geral (\*data, assunto, descrição, portaria)
- Observações (recadastramento etc.)
- Tempo de serviço (\*calculado a partir dos dados acima, não armazenado)

Na base de 18 tabelas, vêm do módulo 3 e, para promoções e progressões, do módulo 5. Não vêm: faltas e abonos como registro (as faltas só aparecem como evento 681 da folha), frequência, mapa anual, averbações de tempo público e privado (PB e PV) e o 1/3 constitucional das férias (só como evento 180 da folha).

### 1.4 Histórico financeiro: alimenta a documentação com

- Histórico salarial (período de exercício início e fim, referência, vigência da tabela, valor)
- Salário base (vigente)
- Cargos em comissão / funções gratificadas (início, término, código, símbolo, valor)
- Vantagens (descrição, valor, período início e fim, observações, indicador de vigente)

Na base de 18 tabelas, o histórico salarial vem de `historico_cargo` (períodos com referência e valor) e a folha mensal de `lancamento_financeiro`. Não vêm períodos de vantagens (só eventos da folha) nem do cargo em comissão de efetivos e estabilizados, que aparece só como movimento em `historico_vinculo` (nomeação e exoneração). Os comissionados puros (`cod_vinculo` 4) têm o cargo em comissão como período em `historico_cargo` (tabela `TAB-CC`).

## 2. Relacionamento entre as tabelas

### 2.1 Banco do SisDoc (modelo alvo)

**Hierarquia**

```
pessoa (CPF)  →  matrícula  →  vínculo  →  registros dos históricos
   1 : N            1 : N         1 : N
```

- A **pessoa** é identificada pelo **CPF**. Os dados pessoais ficam em um só lugar.
- Uma pessoa pode ter mais de uma **matrícula** (duas matrículas para o mesmo CPF).
- Uma matrícula pode ter mais de um **vínculo** (vínculo nº 1, 2...).
- Regra de negócio: uma pessoa pode acumular matrículas e vínculos **desde que não haja conflito de horário (carga horária)**.
- A chave dos vínculos e dos históricos é **matrícula + número do vínculo**.
- As informações cadastrais e de pagamento costumam não mudar de uma matrícula para outra, por isso ficam na pessoa.
- A matrícula 2 do cadastro é um identificador alternativo da matrícula.
- Os documentos (ficha, histórico funcional, DOF e DTC) são emitidos **por vínculo de cada matrícula**.

| Tabela | Chave | Relação |
|---|---|---|
| Dados funcionais: pessoa | CPF | 1 pessoa para N matrículas e N dependentes. Não depende das outras tabelas |
| Dados funcionais: matrícula | matrícula (FK: CPF) | 1 matrícula para N vínculos |
| Dados funcionais: vínculo | matrícula + número do vínculo | 1 vínculo para N registros nos históricos |
| Dados funcionais: dependente | CPF do titular + sequência | N dependentes por pessoa |
| Histórico funcional | FK matrícula + número do vínculo | 1 vínculo para N registros (licenças, férias, faltas, abonos, promoções, progressões, observações) |
| Histórico financeiro | FK matrícula + número do vínculo | 1 vínculo para N registros (períodos salariais, comissões, vantagens) |

### 2.2 Base de alimentação (18 tabelas)

```
pessoa (cod_pessoa + cpf)
 └─ vinculo (matricula)                              1 pessoa : 1 ou 2 vínculos
     ├─ historico_vinculo, historico_cargo, ferias, afastamento_licenca
     ├─ ato_funcional ── id_documento ──► documento_digitalizado
     ├─ lancamento_financeiro ── cod_evento ──► evento
     ├─ estagio_probatorio, progressao, promocao, capacitacao_titulacao
     ├─ avaliacao (id_avaliacao; avaliador_matricula ──► vinculo)
     │   └─ avaliacao_fator ── fator ──► fator_avaliacao
     └─ comissao_desenvolvimento (matricula_membro ──► vinculo)
```

- A **pessoa** tem chave `cod_pessoa` + `cpf`. O vínculo aponta para a pessoa pelo par.
- Cada **vínculo** tem a sua própria **matrícula** (7 dígitos). Quem tem dois vínculos tem duas matrículas; `numfunc` (por pessoa) + `numvinc` (1 ou 2) numeram os vínculos da pessoa. Na base limpa, 8.000 pessoas têm 2 vínculos, 6.234 delas com os dois vínculos sobrepostos em algum período (2.690 com os dois ativos hoje).
- **Todas as demais tabelas** ligam ao vínculo pela `matricula`. Não há tabela de matrícula separada nem número de vínculo dentro da matrícula.
- Não há **dependentes**.

**Chaves estrangeiras** (conferidas na base limpa inteira; nenhum órfão):

| De | Para | Cardinalidade na base limpa |
| --- | --- | --- |
| `vinculo.(cod_pessoa, cpf)` | `pessoa.(cod_pessoa, cpf)` | N:1 (92.000 pessoas com 1 vínculo e 8.000 com 2) |
| `historico_vinculo`, `historico_cargo`, `ferias`, `afastamento_licenca`, `ato_funcional`, `documento_digitalizado`, `estagio_probatorio`, `avaliacao`, `progressao`, `promocao`, `capacitacao_titulacao`, `lancamento_financeiro` `.matricula` | `vinculo.matricula` | N:1 (estágio 1:1, só efetivos) |
| `avaliacao.avaliador_matricula` | `vinculo.matricula` | N:1 (nunca o próprio avaliado) |
| `comissao_desenvolvimento.matricula_membro` | `vinculo.matricula` | N:1 (7 mandatos × 5 membros) |
| `documento_digitalizado.conferido_por` | `vinculo.matricula` | N:1 (não declarada na planilha) |
| `avaliacao_fator.id_avaliacao` | `avaliacao.id_avaliacao` | N:1 (exatamente 5 fatores por avaliação) |
| `avaliacao_fator.fator` | `fator_avaliacao.cod_fator` | N:1 (planilha declara o campo como texto) |
| `lancamento_financeiro.cod_evento` | `evento.cod_evento` | N:1 |
| `ato_funcional.id_documento`, `capacitacao_titulacao.id_documento` | `documento_digitalizado.id_documento` | 1:1 nos atos de dossiê; vazio na capacitação |

**Ligações que existem nos dados, mas não estão declaradas:**

- `historico_vinculo.(matricula, data_movimento, tipo_mudanca)` = `ato_funcional.(matricula, data_efeito, assunto)`: 1:1 nas 442.823 linhas. O mesmo fato vem duas vezes (pendência Q16).
- `afastamento_licenca.(matricula, data_inicio, tipo_afastamento)` = `ato_funcional.(matricula, data_efeito, assunto)` nos 92.595 afastamentos com ato.
- `historico_cargo.cod_unidade` = `vinculo.cod_local` (lotação) e `historico_cargo.cod_unidade_pai` = `vinculo.cod_unidade` (secretaria). Os nomes estão trocados em relação ao vínculo.

**Catálogos implícitos.** A planilha marca "FK cargo", "FK unidade" e "FK" (tipo de vínculo) sem tabela de destino. Nos dados, código e descrição andam juntos (1:1) em todas as tabelas: cargo (34), tipo de vínculo (6), motivo de vacância (8), secretaria (18) e local (352, cada um numa só secretaria). A descrição vem repetida em cada linha.

**Diferenças em relação ao banco (seção 2.1):** matrícula por vínculo em vez de matrícula + número do vínculo (Q2); chave da pessoa com `cod_pessoa` (Q3); nenhum dependente (Q4); históricos sem `id` estável (Q7).

## 3. Fluxo de dados

### 3.1 Origem

- Todos os dados, desde o primeiro sistema de informática da prefeitura, já estão migrados para o sistema atual.
- A importação é única: um só banco, sem separação por período e sem campo de origem.
- O SisDOC consulta somente o banco local, alimentado por essa importação.
- A exportação prevista da origem tem 18 tabelas (seção 1.1). Os módulos 1 e 2 e as férias já vêm do SIARH; `historico_vinculo`, `historico_cargo` e `afastamento_licenca` dependem de nova exportação; atos, dossiês e o módulo de avaliação e carreira seriam cadastrados no SisDoc ou extraídos dos dossiês. Este último ponto ainda não foi decidido (Q1, Q6, Q12).

### 3.2 Fora do fluxo: dossiês físicos anteriores à informatização

- Os dossiês físicos antigos serão digitalizados e tratados à parte (imagens), com inserção em sistema separado.
- Não fazem parte da importação nem das 3 tabelas.
- A definir: se o SisDOC vai consultar esse sistema (por exemplo, link para o dossiê digitalizado na ficha do servidor).
- A base de 18 tabelas traz os dossiês para dentro (`documento_digitalizado`, com página, OCR e conferência, e atos com origem DOSSIÊ FÍSICO). Isso conflita com o princípio VI da constituição e fica como pendência (Q6).

### 3.3 Carga

- **Localização do servidor:** a busca pode ser por matrícula ou por CPF. Pelo CPF, o sistema lista as matrículas da pessoa para o analista escolher.
- **Dados funcionais:** a pessoa é carregada pelo CPF da matrícula escolhida, junto com os vínculos dessa matrícula.
- **Histórico funcional e financeiro:** carregados por matrícula + vínculo, já em uma única linha do tempo ordenada por data. Não se misturam registros de vínculos ou matrículas diferentes no mesmo documento: cada documento é emitido para um único vínculo.

### 3.4 Uso nos documentos

| Documento | Dados funcionais | Histórico funcional | Histórico financeiro |
|---|---|---|---|
| Ficha funcional | Todos os campos | Eventos do vínculo | Salário base vigente |
| Histórico funcional completo | Nome, matrícula, CPF, situação (cabeçalho) | Licenças, férias, frequência, mapa anual, tempo de serviço, histórico geral | Histórico salarial, comissões, vantagens |
| DOF / DTC (IPAM, comissionado, INSS) | Identificação | Tempo de serviço e descontos | Valores e períodos de contribuição |

Todos os documentos são emitidos **por vínculo de cada matrícula**. Uma pessoa com duas matrículas, ou uma matrícula com dois vínculos, gera um documento para cada vínculo.

A linha de DOF/DTC é genérica. Confirmar a lista exata ao fechar as regras de cada modelo. Hoje o motor de cálculo trabalha com dias por ano digitados no rascunho e não lê lançamentos da folha; os indicadores `base_ipam`, `base_inss`, `usar_em_dof` e `usar_em_dtc` do catálogo de eventos não têm consumidor (Q5).

### 3.5 Cabeçalho dos documentos: titular e dependente

O cabeçalho de identificação deve distinguir claramente o **CPF do titular** (o servidor) do **CPF do dependente**, para que um não seja confundido com o outro.

**Bloco do titular (sempre presente)**

| Campo no cabeçalho | Origem |
|---|---|
| Servidor (titular) | `pessoa.nome` |
| CPF do titular | `pessoa.cpf` |
| Matrícula | `matricula.matricula` |
| Vínculo | `vinculo.numero_vinculo` |
| Situação | `vinculo.situacao` |

**Bloco do dependente (só quando o documento se refere a um dependente)**

| Campo no cabeçalho | Origem |
|---|---|
| Dependente | `dependente.nome` |
| CPF do dependente | `dependente.cpf_dependente` |
| Parentesco | `dependente.parentesco` |
| Data de nascimento | `dependente.data_nascimento` |

Regras de apresentação:

- Os rótulos são sempre "CPF do titular" e "CPF do dependente". Nunca apenas "CPF" quando houver dependente no documento.
- O bloco do dependente aparece separado do bloco do titular, com título próprio ("Dependente").
- Se o documento não se refere a dependente, o bloco do dependente não aparece.
- Os dados do vínculo (cargo, lotação, datas, histórico) sempre pertencem ao titular.

A base de 18 tabelas não traz dependentes. Enquanto não houver exportação deles (Q4), o bloco do dependente não tem fonte.

## 4. Dicionário do banco (modelo alvo)

Legenda: **PK** chave primária · **FK** chave estrangeira · **OBR** obrigatório (S/N).
Tipos genéricos: TEXTO(n), DATA, INTEIRO, DECIMAL(15,2), HORA.

O contrato do banco é o [data-model.md](../specs/000-baseline/data-model.md) da spec `000-baseline`. Esta seção resume o modelo alvo.

### 4.1 Dados funcionais

#### `pessoa` (1 registro por CPF)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| cpf | TEXTO(11) | S | PK. Só números |
| nome | TEXTO(120) | S | |
| data_nascimento | DATA | S | Idade é calculada, não armazenada |
| sexo | TEXTO(1) | N | Feminino / masculino |
| estado_civil | TEXTO(20) | N | |
| nacionalidade | TEXTO(30) | N | |
| naturalidade | TEXTO(60) | N | Cidade / UF |
| nome_mae | TEXTO(120) | N | |
| nome_pai | TEXTO(120) | N | |
| rg_numero | TEXTO(20) | N | |
| rg_orgao_emissor | TEXTO(15) | N | Ex.: SSP/MA |
| rg_data_expedicao | DATA | N | |
| titulo_eleitor | TEXTO(15) | N | |
| titulo_zona | TEXTO(5) | N | |
| titulo_secao | TEXTO(5) | N | |
| ctps_numero | TEXTO(10) | N | |
| ctps_serie | TEXTO(10) | N | |
| pis_pasep | TEXTO(14) | N | |
| habilitacao | TEXTO(15) | N | "Não consta" quando vazio |
| end_logradouro | TEXTO(100) | N | |
| end_numero | TEXTO(10) | N | |
| end_bairro | TEXTO(60) | N | |
| end_cidade | TEXTO(60) | N | |
| end_uf | TEXTO(2) | N | |
| end_cep | TEXTO(8) | N | |
| forma_pagamento | TEXTO(20) | N | Ex.: mensalista. Costuma não mudar entre matrículas |
| banco | TEXTO(40) | N | |
| agencia | TEXTO(10) | N | |
| conta_corrente | TEXTO(15) | N | |
| sindicato | TEXTO(60) | N | "Não filiado" quando vazio |

#### `matricula` (1 registro por matrícula)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| matricula | TEXTO(10) | S | PK |
| cpf | TEXTO(11) | S | FK → pessoa. Uma pessoa pode ter N matrículas |
| matricula_2 | TEXTO(15) | N | Identificador alternativo |

#### `vinculo` (1 registro por vínculo da matrícula)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| matricula | TEXTO(10) | S | PK, FK → matricula |
| numero_vinculo | INTEIRO | S | PK. Vínculo nº 1, 2... |
| situacao | TEXTO(20) | S | Ativo, inativo etc. A base de 18 tabelas tem valor com 27 caracteres (Q9) |
| categoria | TEXTO(40) | N | Ex.: cargo efetivo |
| regime_juridico | TEXTO(30) | S | Ex.: estatutário. A base de 18 tabelas não traz (Q9) |
| tipo_vinculo | TEXTO(30) | N | Ex.: efetivo |
| motivo | TEXTO(60) | N | |
| data_nomeacao | DATA | N | |
| data_posse | DATA | N | |
| data_exercicio | DATA | N | |
| data_admissao | DATA | S | |
| data_desligamento | DATA | N | Vazio = ainda ativo |
| cargo_codigo | TEXTO(10) | S | |
| cargo_descricao | TEXTO(100) | S | |
| cargo_cbo | TEXTO(10) | N | |
| classe | TEXTO(10) | N | Fonte possível: `historico_cargo.classe` do período vigente (Q8) |
| nivel | TEXTO(10) | N | A base de 18 tabelas tem valores com até 12 caracteres (Q8) |
| referencia | TEXTO(10) | N | Ex.: XI-G / 40. A base de 18 tabelas tem outro formato (Q8) |
| codigo_orgao | TEXTO(10) | N | |
| orgao | TEXTO(100) | N | Órgão de lotação |
| orgao_vinculacao | TEXTO(100) | N | Ver pendência de lotação |
| setor_sigla | TEXTO(15) | N | Ex.: CAI |
| setor | TEXTO(100) | N | Ex.: Coordenação de administração interna |
| unidade_exercicio | TEXTO(100) | N | Ver pendência de lotação |
| turno | TEXTO(15) | N | |
| jornada_semanal | INTEIRO | N | Horas |
| horario_inicio | HORA | N | |
| horario_fim | HORA | N | |
| vinculo_anterior | TEXTO(30) | N | |
| vinculo_posterior | TEXTO(30) | N | |

#### `dependente` (N por pessoa)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| cpf_titular | TEXTO(11) | S | PK, FK → pessoa.cpf. CPF do servidor (titular) |
| seq | INTEIRO | S | PK. Ordem do dependente dentro do titular |
| nome | TEXTO(120) | S | |
| cpf_dependente | TEXTO(11) | N | CPF do próprio dependente. Opcional (menores podem não ter). Só números |
| parentesco | TEXTO(20) | S | Filho, cônjuge etc. |
| data_nascimento | DATA | S | |

- A chave é **`cpf_titular` + `seq`**. O `cpf_dependente` não faz parte da chave, porque pode estar vazio.
- `cpf_dependente` nunca pode ser igual a `cpf_titular`.
- Um mesmo `cpf_dependente` não se repete para o mesmo titular.

### 4.2 Histórico funcional

#### `historico_funcional` (N por vínculo)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| id | INTEIRO | S | PK |
| matricula | TEXTO(10) | S | FK → vinculo |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo | TEXTO(30) | S | Ver lista de tipos abaixo |
| data_inicio | DATA | S | |
| data_fim | DATA | N | Vazio = sem data final |
| dias | INTEIRO | N | Dias do registro (falta, abono) |
| descricao | TEXTO(255) | N | Detalhe da licença, assunto etc. |
| codigo_ocorrencia | TEXTO(5) | N | Frequência e mapa anual |
| portaria | TEXTO(15) | N | Número da portaria |
| aquisitivo_inicio | DATA | N | Só para FERIAS |
| aquisitivo_fim | DATA | N | Só para FERIAS |
| situacao | TEXTO(30) | N | FERIAS: gozadas, parcial, programada |
| terco_constitucional | TEXTO(1) | N | FERIAS: S/N (1/3 pago) |
| observacao | TEXTO(255) | N | Recadastramento etc. |

**Valores de `tipo`:** `LICENCA_PREMIO`, `LICENCA_SAUDE`, `LICENCA_SEM_REMUNERACAO`, `INCORPORACAO_PUBLICA` (PB: tempo de serviço público averbado), `INCORPORACAO_PRIVADA` (PV: tempo de serviço privado averbado), `INCORPORACAO_LICENCA_PREMIO` (LIC/PRE: licença-prêmio contada como tempo), `LICENCA_CAPACITACAO`, `LICENCA_OUTRA`, `FERIAS`, `FALTA`, `ABONO`, `PROMOCAO`, `PROGRESSAO`, `EVENTO` (nomeação, designação), `REGISTRO_GERAL`, `OBSERVACAO`.

Os eventos do vínculo (tipo `EVENTO`) usam também setor, cargo, referência e jornada. Para não alargar a tabela, guardar em `descricao` ou criar a tabela `evento_vinculo` (decidir ao modelar).

**Não armazenados** (calculados a partir desta tabela):

- Tempo de serviço (bruto, descontos, líquido)
- Mapa anual (agrupamento por ano e mês)

### 4.3 Histórico financeiro

#### `historico_financeiro` (N por vínculo)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| id | INTEIRO | S | PK |
| matricula | TEXTO(10) | S | FK → vinculo |
| numero_vinculo | INTEIRO | S | FK → vinculo |
| tipo | TEXTO(20) | S | SALARIO, COMISSAO ou VANTAGEM |
| data_inicio | DATA | S | Início do período de exercício |
| data_fim | DATA | N | Vazio = vigente |
| referencia | TEXTO(15) | N | Referência salarial |
| vigencia_tabela | DATA | N | Vigência da tabela salarial |
| codigo | TEXTO(10) | N | Código da comissão |
| simbolo | TEXTO(10) | N | Símbolo da comissão |
| descricao | TEXTO(150) | N | Descrição da vantagem |
| valor | DECIMAL(15,2) | S | |
| observacao | TEXTO(255) | N | |

- Vigente = `data_fim` vazia (não precisa de coluna própria).
- O salário base da ficha funcional é o registro tipo `SALARIO` vigente.
- Mesmo período com mais de uma vigência de tabela gera mais de um registro, diferenciados por `vigencia_tabela`.

## 5. Dicionário da base de alimentação (18 tabelas)

### 5.1 Como ler

- Fonte: planilha *SisDoc — Campos para alimentação do sistema* do responsável (214 campos), conferida com os cabeçalhos e os dados da base fictícia de 04/12/2026. Os cabeçalhos dos CSV têm os mesmos campos, na mesma ordem.
- **Tipo** e **Obrig.** são os da planilha, com três correções confirmadas pelos dados: `avaliacao_fator.fator` é inteiro (é o código do fator), `historico_vinculo.cod_salario` é texto (formato `TAB-XXX-L`) e `data_efeito_financeiro` da progressão e da promoção é condicional (só CONCEDIDA). Outras mudanças de obrigatoriedade que os dados sugerem aparecem como "Sugestão" na regra e dependem do responsável.
- **Regra ou domínio**: condição, domínio observado ou observação da planilha. As regras de validação da importação, com severidade, estão em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#validação-recomendada-para-a-base-de-18-tabelas).
- **Destino no esquema atual**: coluna do banco da spec `000-baseline` que receberia o campo, por renomeação ou de-para. "—" = sem destino hoje. Um destino não autoriza a carga: as decisões Q1 a Q17 (seção 6) vêm antes.
- "Origem 91%" e semelhantes = preenchimento na origem segundo a planilha. Esses campos são obrigatórios, mas vêm vazios para parte dos servidores; a recomendação é avisar, não rejeitar (regra G5a).

**Semântica a registrar** (vale para a base fictícia; confirmar na exportação real):

- `vinculo.valor_salario` vem reajustado até o ano do corte, inclusive para desligados. `historico_cargo.valor_salario` traz o valor do início de cada período. Nenhum dos dois é o "salário vigente" do banco, que é calculado (princípio III).
- `vinculo.cod_unidade` é a secretaria; a lotação detalhada é `cod_local`.
- Para efetivos e estabilizados em cargo em comissão, o CC não gera período em `historico_cargo` (que guarda o cargo efetivo) e aparece só em `historico_vinculo` (nomeação e exoneração) e em `vinculo.cod_cargo_atual`. Os comissionados puros (`cod_vinculo` 4) têm o CC como período em `historico_cargo` (tabela `TAB-CC`).
- `vinculo.comissionado = SIM` quer dizer "ocupa cargo em comissão hoje": comissionados puros desligados têm NÃO.
- A vigência dos fatores de avaliação depende da data da avaliação, que a tabela não tem (só `data_ciencia`).
- O interstício da progressão começa no processamento da anterior; o da promoção, no efeito da anterior.
- A média ≥ 70 da progressão e da promoção é comparada com o valor arredondado a 2 casas.
- O IPAM só aparece para `cod_vinculo` 1 e 2 (efetivo e estabilizado); os demais têm INSS.
- A origem do ato (`ato_funcional.origem`) segue a data de efeito, não a do ato.

### 5.2 Cadastro

Uma tabela, 33 campos: 19 obrigatórios, 0 condicionais e 14 opcionais. 24 campos têm destino no esquema atual e 9 não têm.

#### `pessoa`

- **Chave:** cod_pessoa + cpf (na base limpa, cada um também é único sozinho).
- **Linhas na base limpa:** 100.000. **Origem prevista:** FPT0040, disponível.
- **Campos:** 33 (19 obrigatórios, 0 condicionais). **No esquema atual:** nucleo.pessoa (chave só o CPF); 24 campos com destino, 9 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| cod_pessoa | inteiro | Sim | Chave com o CPF. Inteiro; decidir se zero à esquerda é erro (Q3) | — |
| cpf | texto(11) | Sim | 11 dígitos, sem máscara, DV válido | pessoa.cpf |
| nome | texto | Sim |  | pessoa.nome |
| nome_social | texto | Não | Se houver, usar nos documentos (modelos v3 não têm o campo) | — |
| data_nascimento | data | Sim | Não posterior à data de corte da carga. Define o mês da progressão | pessoa.data_nascimento |
| sexo | texto(1) | Sim | F ou M | pessoa.sexo |
| estado_civil | texto | Não | 5 valores (CASADO(A), SOLTEIRO(A)…) | pessoa.estado_civil |
| nome_mae | texto | Sim | Origem 91% preenchida: vazio avisa, não bloqueia (G5a) | pessoa.nome_mae |
| nome_pai | texto | Não | Conferir Tipo Responsavel2 = Pai | pessoa.nome_pai |
| nacionalidade | texto | Sim | BRASILEIRA ou NATURALIZADA | pessoa.nacionalidade |
| naturalidade | texto | Sim | Só a cidade; a UF vem em uf_nascimento. Origem 94%: vazio avisa | pessoa.naturalidade |
| uf_nascimento | texto(2) | Sim | Uma das 27 UFs. Origem 95%: vazio avisa | — |
| rg_numero | texto | Sim | Não é único. Origem 84%: vazio avisa | pessoa.rg_numero |
| rg_orgao_emissor | texto | Sim | SSP, SESP, DETRAN (sem a UF). Origem 86%: vazio avisa | pessoa.rg_orgao_emissor |
| rg_uf | texto(2) | Sim | Uma das 27 UFs. Origem 83%: vazio avisa | — |
| rg_data_emissao | data | Não | Não posterior ao corte (a base fictícia traz 5.924 datas futuras) | pessoa.rg_data_expedicao |
| pis_pasep | texto(11) | Sim | 11 dígitos, DV válido (inválido avisa). Origem 98%: vazio avisa | pessoa.pis_pasep |
| titulo_eleitor | texto | Não |  | pessoa.titulo_eleitor |
| titulo_zona | texto | Não |  | pessoa.titulo_zona |
| titulo_secao | texto | Não |  | pessoa.titulo_secao |
| ctps_numero | texto | Não |  | pessoa.ctps_numero |
| ctps_serie | texto | Não |  | pessoa.ctps_serie |
| ctps_uf | texto(2) | Não | Uma das 27 UFs | — |
| escolaridade | texto | Sim | 6 valores. Usada na promoção | — |
| endereco_logradouro | texto | Sim | Origem 87%: vazio avisa | pessoa.end_logradouro |
| endereco_numero | texto | Não |  | pessoa.end_numero |
| endereco_complemento | texto | Não |  | — |
| endereco_bairro | texto | Sim | Origem 86%: vazio avisa | pessoa.end_bairro |
| endereco_cidade | texto | Sim | Origem 86%: vazio avisa | pessoa.end_cidade |
| endereco_uf | texto(2) | Sim | Uma das 27 UFs. Origem 87%: vazio avisa | pessoa.end_uf |
| endereco_cep | texto(8) | Sim | 8 dígitos; não completar CEP de 7 dígitos. Origem 85%: vazio avisa | pessoa.end_cep |
| email | texto | Não |  | — |
| telefone | texto | Não |  | — |

### 5.3 Vínculo funcional

Uma tabela, 45 campos: 24 obrigatórios, 7 condicionais e 14 opcionais. 21 campos têm destino no esquema atual e 24 não têm.

#### `vinculo`

- **Chave:** matricula. FK da pessoa: (cod_pessoa, cpf). Chave alternativa: numfunc + numvinc.
- **Linhas na base limpa:** 108.000. **Origem prevista:** FPT1007, disponível.
- **Campos:** 45 (24 obrigatórios, 7 condicionais). **No esquema atual:** nucleo.matricula + nucleo.vinculo; 21 campos com destino, 24 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim | 7 dígitos; uma matrícula por vínculo (Q2). Liga todas as tabelas | matricula.matricula e vinculo.matricula (Q2) |
| id_funcionario | inteiro | Sim | Único. Liga à ficha financeira do SIARH | — |
| numfunc | inteiro | Não | Por pessoa; com numvinc forma chave alternativa (Q2). Origem 96% | de-para: matricula / matricula_2 (Q2) |
| numvinc | inteiro | Não | 1 ou 2: número do vínculo da pessoa (Q2) | de-para: vinculo.numero_vinculo (Q2) |
| cod_pessoa | inteiro | Sim | Com cpf, FK da pessoa | — |
| cpf | texto(11) | Sim | Com cod_pessoa, FK da pessoa; o par precisa existir | matricula.cpf |
| data_admissao | data | Sim |  | vinculo.data_admissao |
| data_nomeacao | data | Não | Sugestão: condicional (efetivo, estabilizado, comissionado) | vinculo.data_nomeacao |
| processo_admissao | texto | Não |  | — |
| cod_vinculo | inteiro | Sim | 1 a 6 (catálogo implícito). Define IPAM (1 e 2) ou INSS (demais) | de-para: regime_juridico, tipo_vinculo (Q9) |
| vinculo | texto | Sim | ESTATUTÁRIO EFETIVO, ESTABILIZADO, CONTRATO TEMPORÁRIO, COMISSIONADO, SERVIÇO PRESTADO, CELETISTA | de-para: regime_juridico, tipo_vinculo (Q9) |
| status_admissao | texto | Não | Na base, sempre CONCLUÍDA | — |
| demitido | sim/não | Sim | SIM ou NÃO | — |
| data_demissao | data | Condicional | Obrigatória se demitido = SIM; não anterior à admissão | vinculo.data_desligamento |
| fim_contrato | data | Condicional | Só CONTRATO TEMPORÁRIO; pode ser futura (contrato vigente) | — |
| mov_vacancia_cod | inteiro | Condicional | Obrigatório se demitido = SIM; 1 a 8 (catálogo implícito) | — |
| mov_vacancia | texto | Condicional | Obrigatório se demitido = SIM; 8 motivos | vinculo.motivo |
| cod_cargo_atual | inteiro | Sim | Cargo em comissão quando o efetivo ocupa CC hoje (Q10) | vinculo.cargo_codigo (Q10) |
| cargo_atual | texto | Sim |  | vinculo.cargo_descricao (Q10) |
| cod_cargo_efetivo | inteiro | Sim | Difere do atual quando comissionado | — |
| cargo_efetivo | texto | Sim |  | — |
| comissionado | sim/não | Sim | SIM = ocupa cargo em comissão hoje (não é o tipo de vínculo) | — |
| cod_cargo_comissionado | inteiro | Condicional | Obrigatório se comissionado = SIM | — |
| cargo_origem | texto | Não |  | — |
| cbo | texto | Não | Segue o cargo efetivo | vinculo.cargo_cbo |
| carreira | texto | Sim | Grupo ocupacional (Lei 4.616, art. 3º); 9 valores | — |
| nivel | texto | Sim | Até 12 caracteres (FUNDAMENTAL, COMISSIONADO); o SisDoc aceita 10 (Q8) | vinculo.nivel (tamanho, Q8) |
| referencia | texto | Sim | Tabela + classe (ex.: TAB-MAG-I), não o padrão. Até 11 caracteres (Q8) | vinculo.referencia (tamanho e sentido, Q8) |
| tabela | texto | Sim | Tabela salarial (TAB-XXX); 9 valores | — |
| letra_padrao | texto | Sim | A a J (Lei 4.616, art. 43) | — |
| valor_salario | decimal | Sim | Não negativo (zero avisa). Na base, reajustado ao ano de corte | — |
| horas_semanais | inteiro | Sim | 20, 30 ou 40 | vinculo.jornada_semanal |
| horas_mensais_efetivo | inteiro | Não |  | — |
| cod_unidade | inteiro | Sim | Secretaria (catálogo implícito de 18) | vinculo.codigo_orgao |
| unidade | texto | Sim |  | vinculo.orgao |
| sigla_unidade | texto | Sim | Só a sigla da secretaria (a planilha prevê "SEMAD | CAI — …") | vinculo.setor_sigla? (pendência de lotação) |
| cod_local | inteiro | Não | Lotação detalhada, filha da secretaria (352 na base) | — |
| local | texto | Não |  | vinculo.setor ou unidade_exercicio? (pendência de lotação) |
| data_base_tempo | data | Não | Sugestão: condicional (efetivo, estabilizado). Alimenta a progressão | — |
| readaptado | sim/não | Não | SIM ou NÃO | — |
| data_aposentadoria | data | Condicional | Obrigatória se mov_vacancia = APOSENTADORIA | — |
| beneficio_aposentadoria | texto | Condicional | Obrigatório se mov_vacancia = APOSENTADORIA | — |
| data_licenca_premio | data | Não |  | — |
| situacao_atual | texto | Sim | ATIVO, DESLIGADO, APOSENTADO, ATIVO EM CARGO COMISSIONADO (27 caracteres; o SisDoc aceita 20, Q9) | vinculo.situacao (tamanho, Q9) |
| tipo_orcamento | texto | Não | FUNDEB, TESOURO ou SUS | — |

### 5.4 Histórico funcional

6 tabelas, 69 campos: 53 obrigatórios, 4 condicionais e 12 opcionais. 36 campos têm destino no esquema atual e 33 não têm.

#### `historico_vinculo`

- **Chave:** matricula + data_movimento + tipo_mudanca (a planilha declara só matricula + data_movimento: 8.244 repetições).
- **Linhas na base limpa:** 442.823. **Origem prevista:** FPT0058, falta exportar (veio só 1 linha por matrícula).
- **Campos:** 12 (10 obrigatórios, 0 condicionais). **No esquema atual:** nucleo.historico_funcional (sem id: Q7); 8 campos com destino, 4 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_funcional.matricula |
| data_movimento | data | Sim | Chave com matricula e tipo_mudanca | historico_funcional.data_inicio |
| tipo_mudanca | texto | Sim | 25 valores (ADMISSÃO, PROGRESSÃO X→Y, PROMOÇÃO, DESLIGAMENTO - motivo…). Entra na chave | historico_funcional.tipo (de-para) e descricao |
| ato_numero | texto | Sim | Número do ato (sem o ano) | historico_funcional.portaria (com ato_ano) |
| ato_ano | inteiro | Sim | Definir se é o ano do ato ou do movimento | historico_funcional.portaria (com ato_numero) |
| ato_descricao | texto | Sim | Vazio na exportação atual | historico_funcional.descricao |
| cod_vinculo | inteiro | Sim | Igual ao do vínculo | — |
| cod_cargo | inteiro | Sim |  | — |
| cargo | texto | Sim |  | historico_funcional.evento_cargo (só EVENTO) |
| horas_mensais | inteiro | Sim |  | — |
| cod_salario | texto (planilha: inteiro) | Não | Formato TAB-XXX-L (tabela + letra) | historico_funcional.evento_referencia (só EVENTO) |
| valor_salario | decimal | Não |  | — |

#### `historico_cargo`

- **Chave:** matricula + data_inicio.
- **Linhas na base limpa:** 382.253. **Origem prevista:** FPT0051, falta exportar (veio vazia).
- **Campos:** 19 (14 obrigatórios, 1 condicionais). **No esquema atual:** nucleo.historico_financeiro, tipo SALARIO (sem id: Q7); 8 campos com destino, 11 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_financeiro.matricula (SALARIO) |
| cod_cargo | inteiro | Sim |  | — |
| cargo | texto | Sim |  | — |
| data_inicio | data | Sim | Chave com matricula | historico_financeiro.data_inicio |
| data_fim | data | Condicional | Vazia só no período vigente; não anterior ao início | historico_financeiro.data_fim |
| horas_mensais | inteiro | Sim |  | — |
| cod_referencia | texto | Sim | Tabela-classe-letra (ex.: TAB-MAG-I-A) | historico_financeiro.referencia |
| letra_padrao | texto | Sim | A a J | — |
| tabela | texto | Sim |  | — |
| nivel | texto | Sim |  | vinculo.nivel (período vigente) |
| classe | texto | Sim | I, II ou III (Lei 4.616, art. 25). Fonte possível do campo Classe da DOF | vinculo.classe (período vigente) |
| valor_salario | decimal | Sim | Valor do início do período (não é o salário vigente) | historico_financeiro.valor |
| cod_unidade | inteiro | Sim | É a lotação (= vinculo.cod_local), apesar do nome | — |
| unidade | texto | Sim | É a lotação (= vinculo.local) | — |
| cod_unidade_pai | inteiro | Não | É a secretaria (= vinculo.cod_unidade) | — |
| unidade_pai | texto | Não | É a secretaria (= vinculo.unidade) | — |
| especialidade | texto | Não |  | — |
| carreira | texto | Sim |  | — |
| observacao | texto | Não | Sempre vazio na base fictícia | historico_financeiro.observacao |

#### `ferias`

- **Chave:** movi_id.
- **Linhas na base limpa:** 1.139.953. **Origem prevista:** FPT0072, disponível.
- **Campos:** 11 (9 obrigatórios, 0 condicionais). **No esquema atual:** nucleo.historico_funcional, tipo FERIAS; 10 campos com destino, 1 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| movi_id | inteiro | Sim | Único; mesma faixa numérica de ato_funcional.id_ato (Q7) | historico_funcional.id (colide com id_ato, Q7) |
| matricula | texto | Sim | Cod Func = Matrícula | historico_funcional.matricula |
| movimento | texto | Sim | Base: só FÉRIAS. Planilha prevê também 1/3 FÉRIAS e DESCANSO | historico_funcional.tipo = FERIAS |
| data_inicio | data | Sim |  | historico_funcional.data_inicio |
| data_fim | data | Sim | Não anterior ao início | historico_funcional.data_fim |
| qtd_dias | inteiro | Sim | fim − início + 1 (contagem inclusiva) | historico_funcional.dias |
| aquisitivo_inicio | data | Sim |  | historico_funcional.aquisitivo_inicio |
| aquisitivo_fim | data | Sim | Não anterior ao início do aquisitivo | historico_funcional.aquisitivo_fim |
| status | texto | Sim | ABERTA, FECHADA ou RETIFICADA (Q15) | — |
| memorando | texto | Não |  | historico_funcional.portaria ou descricao (decidir) |
| observacao | texto | Não | Na base, só nas RETIFICADA | historico_funcional.observacao |

#### `afastamento_licenca`

- **Chave:** sem chave natural única (matricula + data_inicio repete 18 vezes): precisa de id (Q7).
- **Linhas na base limpa:** 132.145. **Origem prevista:** ainda sem relatório no SIARH, falta exportar.
- **Campos:** 8 (6 obrigatórios, 0 condicionais). **No esquema atual:** nucleo.historico_funcional, tipos LICENCA_* (sem id: Q7); 5 campos com destino, 3 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_funcional.matricula |
| tipo_afastamento | texto | Sim | 10 valores (licenças e afastamentos do Estatuto; Q14) | historico_funcional.tipo (de-para, Q14) |
| data_inicio | data | Sim | Chave declarada (matricula + data_inicio) não é única: precisa de id (Q7) | historico_funcional.data_inicio |
| data_fim | data | Sim | Não anterior ao início | historico_funcional.data_fim |
| conta_efetivo_exercicio | sim/não | Sim | SIM ou NÃO (Lei 4.616, arts. 18 §1º e 26 §1º) | — |
| suspende_estagio | sim/não | Sim | SIM ou NÃO (Estatuto, art. 42 §1º) | — |
| ato_numero | texto | Não | Formato número/ano, diferente de ato_funcional.numero_ato | historico_funcional.portaria |
| ato_data | data | Não | Definir se é a data do ato ou da publicação | — |

#### `ato_funcional`

- **Chave:** id_ato.
- **Linhas na base limpa:** 535.418. **Origem prevista:** SIARH e dossiê físico, cadastro no SisDoc ou OCR dos dossiês.
- **Campos:** 10 (8 obrigatórios, 1 condicionais). **No esquema atual:** nucleo.historico_funcional, tipo REGISTRO_GERAL (Q1, Q6); 5 campos com destino, 5 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| id_ato | inteiro | Sim | Único; mesma faixa de ferias.movi_id (Q7) | historico_funcional.id (colide com movi_id, Q7) |
| matricula | texto | Sim |  | historico_funcional.matricula |
| tipo_ato | texto | Sim | Base: PORTARIA ou DECRETO | — |
| numero_ato | texto | Sim |  | historico_funcional.portaria |
| data_ato | data | Sim |  | historico_funcional.data_inicio |
| data_publicacao_dom | data | Não | Diário Oficial do Município | — |
| assunto | texto | Sim | 35 valores; repete fatos de historico_vinculo e afastamento_licenca | historico_funcional.descricao (tipo REGISTRO_GERAL) |
| data_efeito | data | Sim |  | — |
| origem | texto | Sim | SIARH, DOSSIÊ FÍSICO ou CADASTRO MANUAL. Conflita com a decisão de 25/11/2026 (Q1) | — |
| id_documento | inteiro | Condicional | Obrigatório se origem = DOSSIÊ FÍSICO (Q6) | — |

#### `documento_digitalizado`

- **Chave:** id_documento (uma linha por página; matricula + pagina também é único).
- **Linhas na base limpa:** 327.610. **Origem prevista:** dossiê físico, OCR.
- **Campos:** 9 (6 obrigatórios, 2 condicionais). **No esquema atual:** nenhum: dossiê fica fora (princípio VI, Q6); 0 campos com destino, 9 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| id_documento | inteiro | Sim |  | — |
| matricula | texto | Sim |  | — |
| caminho_arquivo | texto | Sim | Imagem/PDF digitalizado | — |
| pagina | inteiro | Sim | Único com matricula | — |
| tipo_documento | texto | Sim |  | — |
| texto_ocr | texto longo | Não | Sugestão: condicional (status_ocr ≠ PENDENTE) | — |
| status_ocr | texto | Sim | PENDENTE, PROCESSADO ou CONFERIDO | — |
| conferido_por | texto | Condicional | Matrícula de quem conferiu; obrigatório se CONFERIDO | — |
| data_conferencia | data | Condicional | Obrigatória se CONFERIDO | — |

### 5.5 Financeiro

2 tabelas, 14 campos: 13 obrigatórios, 0 condicionais e 1 opcional. Nenhum dos 14 campos tem destino no esquema atual.

#### `evento`

- **Chave:** cod_evento.
- **Linhas na base limpa:** 28. **Origem prevista:** FPJ1262, disponível com ressalva (PDF).
- **Campos:** 7 (7 obrigatórios, 0 condicionais). **No esquema atual:** nenhum (frente A, Q5); 0 campos com destino, 7 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| cod_evento | inteiro | Sim | 185 no relatório real; 28 na base fictícia (116 e 117 fictícios) | — |
| nome_evento | texto | Sim |  | — |
| tipo_evento | texto | Sim | PROVENTO ou DESCONTO | — |
| base_ipam | sim/não | Sim | SIM ou NÃO; marcar evento a evento com o setor (Q5) | — |
| base_inss | sim/não | Sim | SIM ou NÃO (Q5) | — |
| usar_em_dof | sim/não | Sim | SIM ou NÃO; sem consumidor no SisDoc (Q5) | — |
| usar_em_dtc | sim/não | Sim | SIM ou NÃO; sem consumidor no SisDoc (Q5) | — |

#### `lancamento_financeiro`

- **Chave:** matricula + ano + mes + tipo_folha + cod_evento.
- **Linhas na base limpa:** 19.768.885 (5 arquivos, 2021 a 2025). **Origem prevista:** FPJ1262, disponível com ressalva (PDF, só SEMED de 01 a 10/2026).
- **Campos:** 7 (6 obrigatórios, 0 condicionais). **No esquema atual:** nenhum: o histórico financeiro é por período (frente A, Q5); 0 campos com destino, 7 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | — |
| ano | inteiro | Sim | Igual ao ano do arquivo | — |
| mes | inteiro | Sim | 1 a 12 | — |
| tipo_folha | texto | Sim | Pagamento, Férias, Suplementar, Primeira Parcela 13, Segunda Parcela 13 | — |
| cod_evento | inteiro | Sim | Existe no catálogo evento | — |
| quantidade | decimal | Não | Dias, % ou parcela | — |
| valor | decimal | Sim | Não negativo; desconto vem positivo com tipo_evento = DESCONTO | — |

### 5.6 Avaliação e carreira

8 tabelas, 53 campos: 45 obrigatórios, 6 condicionais e 2 opcionais. 8 campos têm destino no esquema atual e 45 não têm. Em `progressao` e `promocao`, o valor anterior e o novo contam como dois campos, ambos em `historico_funcional.descricao` (o levantamento de 04/12/2026 os contou como um só e chegou a 87 e 127 no total; vale 89 e 125).

#### `estagio_probatorio`

- **Chave:** matricula.
- **Linhas na base limpa:** 63.013. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 6 (4 obrigatórios, 2 condicionais). **No esquema atual:** nenhum (Q12); 0 campos com destino, 6 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim | Um estágio por vínculo efetivo (cod_vinculo 1) | — |
| data_inicio | data | Sim | Início do exercício (= admissão na base) | — |
| data_fim_prevista | data | Sim | Calculado: início + 3 anos + dias_suspensos (Q11) | — |
| dias_suspensos | inteiro | Sim | Calculado; não negativo (Estatuto, art. 42 §1º; Q11) | — |
| resultado | texto | Condicional | Base: APROVADO, EM ANDAMENTO, INTERROMPIDO, REPROVADO; sugestão: obrigatório | — |
| data_estabilidade | data | Condicional | Obrigatória se resultado = APROVADO | — |

#### `avaliacao`

- **Chave:** id_avaliacao.
- **Linhas na base limpa:** 944.589. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 13 (10 obrigatórios, 2 condicionais). **No esquema atual:** nenhum (Q12); 0 campos com destino, 13 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| id_avaliacao | inteiro | Sim |  | — |
| matricula | texto | Sim |  | — |
| tipo | texto | Sim | ESTÁGIO PROBATÓRIO ou DESEMPENHO ANUAL | — |
| periodo_referencia | texto | Sim | Ano (desempenho) ou etapa (estágio) | — |
| avaliador_matricula | texto | Sim | Chefia imediata; existe no vínculo e ≠ avaliado | — |
| nota_autoavaliacao | decimal (%) | Sim | 0 a 100 | — |
| nota_chefia | decimal (%) | Sim | 0 a 100; = média dos 5 fatores | — |
| divergencia_maior_20 | sim/não | Sim | Calculado: |auto − chefia| / chefia > 0,20 (Q11) | — |
| nota_final | decimal (%) | Sim | 0 a 100; calculado (= chefia, salvo nota revista; Q11) | — |
| conceito | texto | Condicional | Só estágio: INSATISFATÓRIO < 60 ≤ REGULAR < 75 ≤ BOM < 90 ≤ EXCELENTE | — |
| decisao_comissao | texto | Condicional | Obrigatória se divergencia_maior_20 = SIM | — |
| data_ciencia | data | Sim | Não há data da avaliação na tabela | — |
| recurso | texto | Não |  | — |

#### `avaliacao_fator`

- **Chave:** id_avaliacao + fator.
- **Linhas na base limpa:** 4.722.945. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 3 (3 obrigatórios, 0 condicionais). **No esquema atual:** nenhum (Q12); 0 campos com destino, 3 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| id_avaliacao | inteiro | Sim | Existe na avaliacao; 5 fatores por avaliação | — |
| fator | inteiro (planilha: texto) | Sim | É o código do fator (FK fator_avaliacao.cod_fator) | — |
| nota | decimal | Sim | 0 a 100 | — |

#### `fator_avaliacao`

- **Chave:** cod_fator.
- **Linhas na base limpa:** 7. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 4 (4 obrigatórios, 0 condicionais). **No esquema atual:** nenhum (Q12); 0 campos com destino, 4 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| cod_fator | inteiro | Sim | Tabela configurável | — |
| descricao | texto | Sim |  | — |
| peso | decimal | Sim |  | — |
| vigencia_inicio | data | Sim | Conjunto de fatores muda em 2020; vale pela data da avaliação | — |

#### `progressao`

- **Chave:** matricula + data_processamento.
- **Linhas na base limpa:** 230.381. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 8 (7 obrigatórios, 1 condicionais). **No esquema atual:** em parte: historico_funcional, tipo PROGRESSAO, só as concedidas (Q12); 4 campos com destino, 4 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_funcional.matricula (PROGRESSAO) |
| padrao_anterior | texto | Sim | A a J | historico_funcional.descricao |
| padrao_novo | texto | Sim | A a J; CONCEDIDA sobe exatamente uma letra | historico_funcional.descricao |
| inicio_intersticio | data | Sim | Processamento ≥ início + 3 anos civis (art. 18 II) | — |
| media_avaliacoes | decimal (%) | Sim | 0 a 100; CONCEDIDA exige ≥ 70 (calculado, Q11) | — |
| data_processamento | data | Sim | Chave com matricula. Mês de aniversário (art. 24) | — |
| data_efeito_financeiro | data | Condicional (planilha: Sim) | Obrigatória só se CONCEDIDA; 1º dia do mês seguinte (art. 23) | historico_funcional.data_inicio |
| resultado | texto | Sim | Base: CONCEDIDA ou NEGADA | — |

#### `promocao`

- **Chave:** matricula + data_processamento.
- **Linhas na base limpa:** 19.144. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 8 (7 obrigatórios, 1 condicionais). **No esquema atual:** em parte: historico_funcional, tipo PROMOCAO, só as concedidas (Q12); 4 campos com destino, 4 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_funcional.matricula (PROMOCAO) |
| classe_anterior | texto | Sim | I, II ou III | historico_funcional.descricao |
| classe_nova | texto | Sim | I, II ou III; CONCEDIDA sobe uma classe | historico_funcional.descricao |
| inicio_intersticio | data | Sim | 3 anos na classe (art. 26); começa no efeito da anterior | — |
| media_3_ultimas | decimal (%) | Sim | 0 a 100; CONCEDIDA exige ≥ 70 (calculado, Q11) | — |
| data_processamento | data | Sim | Chave com matricula. Conforme vaga e orçamento (art. 30) | — |
| data_efeito_financeiro | data | Condicional (planilha: Sim) | Obrigatória só se CONCEDIDA (art. 31) | historico_funcional.data_inicio |
| resultado | texto | Sim | CONCEDIDA, NEGADA ou AGUARDANDO VAGA/ORÇAMENTO | — |

#### `capacitacao_titulacao`

- **Chave:** sem chave natural (1 repetição em matricula + tipo + título + data): precisa de id.
- **Linhas na base limpa:** 63.239. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 7 (6 obrigatórios, 0 condicionais). **No esquema atual:** nenhum (Q12); 0 campos com destino, 7 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | — |
| tipo | texto | Sim | CURSO, ESPECIALIZAÇÃO, MESTRADO ou DOUTORADO | — |
| titulo_curso | texto | Sim |  | — |
| instituicao | texto | Sim |  | — |
| carga_horaria | inteiro | Sim | Planilha: 180 h / 240 h para a promoção (art. 58 §2º). Base: CURSO de 20 a 240 h, ESPECIALIZAÇÃO 360, MESTRADO 720, DOUTORADO 1.440 | — |
| data_conclusao | data | Sim | Não posterior ao corte | — |
| id_documento | inteiro | Não | Certificado; sempre vazio na base fictícia | — |

#### `comissao_desenvolvimento`

- **Chave:** matricula_membro + mandato_inicio.
- **Linhas na base limpa:** 35. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 4 (4 obrigatórios, 0 condicionais). **No esquema atual:** nenhum (Q12); 0 campos com destino, 4 sem destino.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no esquema atual |
| --- | --- | --- | --- | --- |
| matricula_membro | texto | Sim | Chave com mandato_inicio; 5 membros por mandato (art. 35) | — |
| forma_ingresso | texto | Sim | INDICADO ou ELEITO | — |
| mandato_inicio | data | Sim | Rodízio a cada 3 anos (art. 36) | — |
| mandato_fim | data | Sim | Não anterior ao início | — |

## 6. Pendências

**Modelagem**

- **Lotação:** confirmar a origem dos campos `orgao`, `orgao_vinculacao`, `setor` e `unidade_exercicio`. A base de 18 tabelas traz secretaria (`cod_unidade`, `unidade`, `sigla_unidade`) e lotação detalhada (`cod_local`, `local`), sem setor nem órgão de vinculação.
- **Eventos do vínculo:** decidir entre tabela própria (`evento_vinculo`) ou tipo `EVENTO` no histórico funcional.
- **Comissões:** confirmar se nomeação em comissão (ficha) e designação em comissão (histórico) são o mesmo evento. Na base de 18 tabelas, o cargo em comissão de efetivos e estabilizados aparece só como movimento em `historico_vinculo`; o dos comissionados puros (`cod_vinculo` 4) vem como período em `historico_cargo` (tabela `TAB-CC`).

**Dados**

- **CPF do dependente:** na tabela `dependente` o `cpf_dependente` é opcional (menores podem não ter). Definir o que o cabeçalho mostra quando o dependente não tem CPF (por exemplo, "Não consta") e quais documentos exigem o CPF do dependente.
- **Documentos com dependente:** confirmar quais documentos (ficha, DOF, DTC IPAM, comissionado, INSS) levam o bloco do dependente. A ficha funcional hoje lista os dependentes em tabela, sem bloco de cabeçalho próprio.
- **Conflito de carga horária:** pessoa com mais de uma matrícula ou vínculo só pode acumular se os horários não conflitarem. Definir se o SisDOC apenas exibe ou também sinaliza conflito entre `turno`, `horario_inicio`, `horario_fim` e `jornada_semanal` de vínculos da mesma pessoa.
- **Férias:** validar se faltam períodos anteriores a 2008 na tabela, ou se a migração não os trouxe e o dado só existe no dossiê físico. Na base de 18 tabelas, os gozos começam em 2010 (aquisitivos a partir de 2009); nada anterior a 2009.
- **Histórico salarial:** validar a relação entre referência, período de exercício e vigência da tabela.
- **Divergências:** nenhuma correção automática. Divergência vira pendência para conferir na origem.
- **Servidores antigos:** quem tem vínculo anterior à informatização pode ter histórico incompleto. Avaliar uma nota nos documentos ("histórico anterior à informatização consta no dossiê físico").

**Base de 18 tabelas: decisões do responsável**

Cada item traz a recomendação da análise de 04/12/2026. Nenhuma foi aplicada. Os conflitos com decisões registradas ou com a constituição (Q1, Q2, Q6, Q11, Q17) não podem ser resolvidos pela equipe de desenvolvimento.

| # | Pendência | Conflita com | Recomendação |
| --- | --- | --- | --- |
| Q1 | `ato_funcional.origem` (SIARH, DOSSIÊ FÍSICO, CADASTRO MANUAL) é um campo de origem. O documento "Campos do banco de dados e contagem" diz que "o campo origem diz de onde veio cada registro" | Decisão de 25/11/2026 (sem campo de origem) e princípio I | Manter a decisão: não importar `origem`. Atos do SIARH entram pela carga; atos de dossiê e de cadastro manual ficam fora até a spec de dossiês (Q6) |
| Q2 | Matrícula: na base, uma matrícula numérica por vínculo, e 8.000 pessoas com duas matrículas, ligadas por `numfunc` + `numvinc`. A Produção usa matrícula no formato `NÚMERO-N` (N = vínculo), sem pessoa com duas matrículas. O `NÚMERO-N` é `numfunc-numvinc`? Qual identificador o servidor e os documentos chamam de matrícula? | Hierarquia pessoa → matrícula → vínculo do modelo alvo; princípio IV (matrícula + número do vínculo) | Se `NÚMERO-N` = `numfunc-numvinc`: `matricula` = `numfunc`, `numero_vinculo` = `numvinc` e `matricula_2` = matrícula da base. Senão: `matricula` = matrícula da base, `numero_vinculo` = 1 e `matricula_2` = `numfunc-numvinc`. Nos dois casos, os filhos (que só têm `matricula`) precisam de tabela de correspondência. Princípio IV: na 1ª alternativa, `numero_vinculo` = `numvinc`; na 2ª, cada matrícula da base é um vínculo e `numero_vinculo` = 1 cumpre a chave, mas a pessoa com dois vínculos fica com duas matrículas |
| Q3 | Chave da pessoa: a base usa `cod_pessoa` + `cpf`; o banco usa só o CPF | — | CPF como chave única, sem guardar `cod_pessoa`. CPF com mais de um `cod_pessoa` vira ocorrência |
| Q4 | A base não tem dependentes. O dicionário indica `numfunc`/`numvinc` como chave dos dependentes no SIARH | Tabela `dependente` do modelo alvo | Pedir a exportação. Se vier por `numfunc` + `numvinc`, converter para `cpf_titular` + `seq` na carga. Até lá, nenhum documento exige o bloco do dependente |
| Q5 | Catálogo de eventos e indicadores `base_ipam`, `base_inss`, `usar_em_dof`, `usar_em_dtc`: o motor não usa a folha, e os indicadores não reproduzem o IPAM da própria base (13º e suplementar) | — | Não ligar a folha ao cálculo agora. `evento` + `lancamento_financeiro` entram na frente A como consulta (ficha financeira), com spec própria. Uso em DOF/DTC fica na frente D, com regra escrita pela folha e pela previdência |
| Q6 | `documento_digitalizado` e `ato_funcional.id_documento` trazem os dossiês para dentro da base | Princípio VI | Manter o princípio: não importar `documento_digitalizado`; no máximo um link por vínculo, na spec de integração com dossiês (frente C) |
| Q7 | `historico_vinculo`, `historico_cargo` e `afastamento_licenca` não têm `id`, e `capacitacao_titulacao` não tem chave declarada nem natural (1 repetição em matrícula, tipo, título e data); `ferias.movi_id` e `ato_funcional.id_ato` usam a mesma faixa numérica (535.418 coincidências). As respostas D1 e D2 da proposta de importação (27/11/2026, registradas em [specs/002-telas-operador/spec.md](../specs/002-telas-operador/spec.md), Assumptions, "Dependência") dizem que há código fixo por registro e nº do vínculo | `id` estável obrigatório nos históricos | Pedir o código fixo de cada registro em toda tabela de histórico e em `capacitacao_titulacao`. No banco, a chave passa a ser (tabela de origem, código) ou o `id` ganha faixa por tabela, definida na spec. Sem isso, não carregar essas tabelas |
| Q8 | Referência, nível, padrão e classe: a base tem `referencia` = tabela-classe (TAB-MAG-I), `letra_padrao` A–J, `classe` I–III (só em `historico_cargo`) e `nivel` com até 12 caracteres. O banco espera `referencia` como "XI-G / 40" e `nivel`/`referencia` com até 10 | Dicionário do banco (`data-model.md`) | A folha ou a gestão de pessoas define o que vai em "referência/padrão" e em "Classe" da DOF. Ampliar `nivel` e `referencia` no dicionário em vez de abreviar na carga. Ajustar a leitura do nível na DOF só depois |
| Q9 | Situação e regime jurídico: `situacao_atual` tem valor com 27 caracteres (limite 20) e não há regime jurídico | Dicionário do banco | Ampliar `situacao` para 30. Correspondência `cod_vinculo` → regime e tipo de vínculo aprovada pela gestão de pessoas, aplicada na conversão |
| Q10 | 1.468 efetivos e estabilizados (1.465 + 3) estão hoje em cargo em comissão. DOF e DTC usam o cargo atual ou o efetivo? | — | Cargo efetivo no vínculo; o comissionado como período (`historico_financeiro` tipo `COMISSAO` ou o bloco da DTC Comissionado). Confirmar com a área |
| Q11 | Valores calculados na base: `data_fim_prevista`, `dias_suspensos`, `nota_final`, `divergencia_maior_20`, `media_avaliacoes`, `media_3_ultimas`. Na base fictícia, as médias não se reproduzem pelas avaliações gravadas | Princípio III | Importar só os fatos (datas, notas por fator, decisões) e calcular o resto, com regra e exemplos na spec. Só vale se o módulo entrar (Q12) |
| Q12 | Escopo: as 8 tabelas de avaliação e carreira servem a um módulo de progressão e promoção (Lei 4.616) que o SisDoc não tem | — | Se entrar, como frente nova do [ROADMAP](ROADMAP.md) (frente I), com spec própria, fora da fatia 13. Progressões e promoções concedidas podem entrar antes como `PROGRESSAO`/`PROMOCAO` no histórico funcional, sem as médias |
| Q13 | A base usa alíquota de IPAM fictícia (14%), tabelas de INSS e IRRF de 2025 em todos os anos e eventos 116 e 117 que não existem no catálogo real | — | Não usar a base como referência numérica para as divergências do total IPAM e da SOMA DEDUÇÕES nem para homologar regra. A homologação depende do dossiê real (T074) e da área (frente D) |
| Q14 | Afastamentos: licença por doença em pessoa da família (P/F) tem limite próprio no motor, mas não tem `tipo` no histórico (cairia em `LICENCA_OUTRA`). `conta_efetivo_exercicio` e `suspende_estagio` não têm destino | Tipos do histórico só mudam por spec | Criar os tipos e os indicadores na spec da frente B, com a correspondência aprovada pela gestão de pessoas. O motor continua com dias digitados |
| Q15 | Situação das férias: a base tem ABERTA, FECHADA e RETIFICADA; o banco tem GOZADAS, PARCIAL e PROGRAMADA | — | Não mapear por suposição. Deixar `situacao` vazia até a área aprovar uma correspondência |
| Q16 | O mesmo fato vem em mais de uma tabela: `historico_vinculo` × `ato_funcional` (1:1) e `progressao`/`promocao` × `historico_vinculo` | Aceite da frente B (um evento não é contado duas vezes) | Definir na spec da importação qual tabela é a fonte de cada fato e descartar a outra na carga |
| Q17 | Severidade "Normaliza e avisa" da validação recomendada (G6, G8, G10, G11, K1, K2 e K8a: data `dd/mm/aaaa`, decimal com vírgula, espaços, codificação, CPF com máscara ou sem zeros, `cod_pessoa` com zero) e aceitação de linha com campo vazio (G5a, obrigatórios da pessoa; G7, data opcional inválida gravada vazia), em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#validação-recomendada-para-a-base-de-18-tabelas) | Princípio II (o sistema não corrige nem completa; regras só sinalizam) e regra atual da carga (obrigatório vazio = linha rejeitada) | Até a decisão, "Bloqueia, com a correção sugerida para a origem". Se o responsável aceitar normalizar só o formato, registrar a exceção ao princípio II na constituição e manter o aviso por linha. G5a e G7 precisam da mesma decisão |

**Fora das tabelas**

- Dossiês físicos anteriores à informatização ficam em sistema separado.
