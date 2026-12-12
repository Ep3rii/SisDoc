# SisDOC — documentação de dados

> **Duas camadas.** O **modelo do banco** (seções 2.1, 3 e 4) é o modelo de dados alvo aprovado pelo responsável em 25/11/2026 e implementado pela spec `000-baseline`; o que a Produção ainda não cumpre está na [frente H do ROADMAP](ROADMAP.md#h-adequação-ao-modelo-de-dados-alvo--implementada-pela-spec-000-baseline). A **base de alimentação** (seções 1.1, 2.2 e 5) é a estrutura de 18 tabelas em 5 módulos que a origem vai exportar, definida pelo responsável nos documentos entregues em 04/12/2026 junto com a [base fictícia](BASE_FICTICIA.md), que serviu para testá-la. A passagem de uma camada para a outra foi decidida em 04/12/2026 (seção 6): importação única das 18 tabelas, adaptadas ao núcleo por um de-para versionado, com o núcleo ampliado onde não há destino, e cruzamento interno antes de gravar ([DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#importação-única-da-base-de-18-tabelas)). Ela depende da spec da importação, que ainda não existe, e da emenda 2.0.0 da constituição. Até lá, a carga continua no pacote de 6 tabelas.

Sistema interno de emissão de DOFs e DTCs, Prefeitura Municipal de São Luís (SEMAD).

Campos marcados com **(\*)** foram acrescentados a partir dos layouts da ficha funcional (FFR1) e do histórico funcional completo (FFR2). Não estavam na lista original.

## 1. Visão geral

O banco do SisDoc é separado em 3 grupos de tabelas:

1. **Dados funcionais** (cadastro)
2. **Histórico funcional** (licenças, faltas, abonos, férias)
3. **Histórico financeiro**

### 1.1 Base de alimentação: 18 tabelas em 5 módulos

A origem entrega um arquivo CSV por tabela (formato em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#formato-da-base-de-18-tabelas)). São 214 campos: 154 obrigatórios, 17 condicionais e 43 opcionais. A planilha do responsável diz 156 e 15; a diferença é a `data_efeito_financeiro` da progressão e da promoção, que só existe quando o resultado é CONCEDIDA (seção 5.1).

| Módulo | Tabelas | Campos | Obrig. | Cond. | Situação na origem | Núcleo atual | Núcleo ampliado | Só cruzamento |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| 1. Cadastro | `pessoa` | 33 | 19 | 0 | Disponível no SIARH | 24 | 9 | 0 |
| 2. Vínculo funcional | `vinculo` | 45 | 24 | 7 | Disponível no SIARH | 21 | 18 | 6 |
| 3. Histórico funcional | `historico_vinculo`, `historico_cargo`, `ferias`, `afastamento_licenca`, `ato_funcional`, `documento_digitalizado` | 69 | 53 | 4 | Férias disponível; 39 campos falta exportar; atos e dossiês por cadastro ou OCR | 32 | 35 | 2 |
| 4. Financeiro | `evento`, `lancamento_financeiro` | 14 | 13 | 0 | Disponível com ressalva (PDF, só SEMED 01 a 10/2026) | 0 | 10 | 4 |
| 5. Avaliação e carreira | `estagio_probatorio`, `avaliacao`, `avaliacao_fator`, `fator_avaliacao`, `progressao`, `promocao`, `capacitacao_titulacao`, `comissao_desenvolvimento` | 53 | 45 | 6 | Nasce no SisDoc (cadastro) | 0 | 53 | 0 |
| **Total** | **18** | **214** | **154** | **17** | 103 disponíveis, 39 falta exportar, 72 cadastro/dossiê | **77** | **125** | **12** |

**Versão 1 do de-para (spec 003, fatia 1, 11/12/2026).** O de-para versionado
(`packages/contratos/src/importacao-base/depara.ts`, `VERSAO_DEPARA = 1`) fixa um destino
para cada um dos 214 campos: **62** em coluna que já existia no núcleo, **136** no núcleo
ampliado (coluna ou tabela nova), **4** gravados como vieram e traduzidos por uma
correspondência aprovada pela área (`cod_vinculo`, `tipo_mudanca`, `tipo_afastamento` e o
`status` das férias) e **12** só no cruzamento. Os números diferem dos 77 / 125 / 12 da
tabela acima porque a versão 1 guarda em coluna própria o que vinha só por renomeação ou
correspondência (o texto do vínculo, o tipo e a situação como vieram, o `movi_id` na chave
de carga), põe secretaria e local em colunas próprias (decisão D4) e conta a matrícula do
SIARH como coluna nova do vínculo. A matrícula do SIARH é **por vínculo**
(`vinculo.matricula_siarh`, única e buscável), e não `matricula.matricula_2`: quem tem dois
vínculos tem duas matrículas do SIARH para o mesmo `numfunc` (FR-010). A ficha e a busca a
mostram como "matrícula 2". O teste `tests/importacao-base-depara.test.ts` guarda estas
contagens.

O que isso quer dizer (decisões de 04/12/2026, seção 6):

- **Todas as 18 tabelas entram**, num só pacote (DI-1), adaptadas ao núcleo por um de-para versionado. Onde o núcleo não tem destino, ele é ampliado (DI-2).
- **Núcleo atual:** 77 campos cabem em colunas que já existem, com renomeação ou correspondência (matrícula e número do vínculo, regime jurídico, situação, tipos do histórico).
- **Núcleo ampliado:** 125 campos pedem coluna nova (pessoa, vínculo e históricos) ou tabela nova (catálogo de eventos, lançamentos, atos, referências de dossiê e o módulo de avaliação e carreira). Os nomes propostos estão na seção 5 e são fixados na spec.
- **Só cruzamento:** 12 campos são lidos e conferidos, mas não gravados. Repetem o que já vem de outro campo (`demitido`, `comissionado`, cargo atual e cargo em comissão, `cod_pessoa` do vínculo, `cod_vinculo` do histórico), são marcações mantidas no SisDoc (os 4 indicadores do evento, DI-11) ou estão pendentes (`texto_ocr`).
- O levantamento anterior (89 campos com destino) punha atos, progressões e promoções no histórico funcional. Pela DI-10, eles vão para tabelas próprias, e o fato vem só de `historico_vinculo`.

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

Na base de 18 tabelas, o histórico salarial vem de `historico_cargo` (períodos com referência e valor) e a folha mensal de `lancamento_financeiro`. Não vêm períodos de vantagens (só eventos da folha) nem do cargo em comissão de efetivos e estabilizados, que aparece só como movimento em `historico_vinculo` (nomeação e exoneração). Os comissionados puros (`cod_vinculo` 4) têm o cargo em comissão como período em `historico_cargo` (tabela `TAB-CC`). Pela decisão DI-9, a nomeação e a exoneração em comissão viram um período `COMISSAO` no histórico financeiro.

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

- `historico_vinculo.(matricula, data_movimento, tipo_mudanca)` = `ato_funcional.(matricula, data_efeito, assunto)`: 1:1 nas 442.823 linhas. O mesmo fato vem duas vezes: pela decisão DI-10, `historico_vinculo` manda e o ato é cruzado com ele (C7).
- `afastamento_licenca.(matricula, data_inicio, tipo_afastamento)` = `ato_funcional.(matricula, data_efeito, assunto)` nos 92.595 afastamentos com ato (C7). Os 535.418 atos ligam-se todos a um fato: 442.823 de `historico_vinculo` e 92.595 de `afastamento_licenca`.
- `historico_cargo.cod_unidade` = `vinculo.cod_local` (lotação) e `historico_cargo.cod_unidade_pai` = `vinculo.cod_unidade` (secretaria). Os nomes estão trocados em relação ao vínculo.

**Catálogos implícitos.** A planilha marca "FK cargo", "FK unidade" e "FK" (tipo de vínculo) sem tabela de destino. Nos dados, código e descrição andam juntos (1:1) em todas as tabelas: cargo (34), tipo de vínculo (6), motivo de vacância (8), secretaria (18) e local (352, cada um numa só secretaria). A descrição vem repetida em cada linha.

**Como a base entra no banco (seção 2.1; decisões de 04/12/2026):** `numfunc` vira a matrícula, `numvinc` o número do vínculo, e a matrícula do SIARH fica como identificador alternativo, buscável (DI-3; P1, P2). O CPF continua a chave da pessoa, com `cod_pessoa` guardado e cruzado; históricos sem `id` usam chave natural composta (padrões a confirmar). Dependentes continuam sem exportação (P9).

## 3. Fluxo de dados

### 3.1 Origem

- Todos os dados, desde o primeiro sistema de informática da prefeitura, já estão migrados para o sistema atual.
- A importação é única: um só banco, sem separação por período. O único campo de origem é o que a própria fonte traz como dado do registro (`ato_funcional.origem`, DI-7), gravado como veio (princípio I, emenda 2.0.0 proposta). O uso dele em tela, filtro ou cálculo fica para a spec da importação.
- O SisDOC consulta somente o banco local, alimentado por essa importação.
- A exportação prevista da origem tem 18 tabelas (seção 1.1). Os módulos 1 e 2 e as férias já vêm do SIARH; `historico_vinculo`, `historico_cargo` e `afastamento_licenca` dependem de nova exportação; atos, dossiês e o módulo de avaliação e carreira são cadastrados ou extraídos dos dossiês na origem. Decidido em 04/12/2026: as 18 tabelas entram pelo mesmo pacote (DI-1), inclusive atos, referências de dossiê e o módulo de avaliação e carreira.

### 3.2 Fora do fluxo: dossiês físicos anteriores à informatização

- Os dossiês físicos antigos serão digitalizados e tratados à parte (imagens), com inserção em sistema separado.
- As imagens não fazem parte da importação nem das tabelas.
- A definir: se o SisDOC vai consultar esse sistema (por exemplo, link para o dossiê digitalizado na ficha do servidor).
- Decidido em 04/12/2026 (DI-7; emenda do princípio VI): a importação traz `documento_digitalizado` só como referência (caminho, página, tipo, situação e conferência do OCR), sem a imagem, e os atos com origem DOSSIÊ FÍSICO ligados à página. Importar ou não o `texto_ocr` está pendente (P4; recomendação: não importar), e o uso do conteúdo do OCR depende dessa decisão.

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

A linha de DOF/DTC é genérica. Confirmar a lista exata ao fechar as regras de cada modelo. Hoje o motor de cálculo trabalha com dias por ano digitados no rascunho e não lê lançamentos da folha; os indicadores `base_ipam`, `base_inss`, `usar_em_dof` e `usar_em_dtc` do catálogo de eventos não têm consumidor. Pela decisão DI-11, essas marcações são mantidas no SisDoc pela área; o uso delas em DOF e DTC fica na frente D do ROADMAP (P10).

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

A base de 18 tabelas não traz dependentes. Enquanto não houver exportação deles (P9), o bloco do dependente não tem fonte.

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
| matricula_2 | TEXTO(15) | N | Identificador alternativo. Na base de 18 tabelas, a matrícula do SIARH (DI-3; P2) |

#### `vinculo` (1 registro por vínculo da matrícula)

| Coluna | Tipo | OBR | Observação |
|---|---|---|---|
| matricula | TEXTO(10) | S | PK, FK → matricula |
| numero_vinculo | INTEIRO | S | PK. Vínculo nº 1, 2... |
| situacao | TEXTO(20) | S | Ativo, inativo etc. A base de 18 tabelas tem valor com 27 caracteres: tamanho a ampliar para 30 (padrão de 04/12/2026) |
| categoria | TEXTO(40) | N | Ex.: cargo efetivo |
| regime_juridico | TEXTO(30) | S | Ex.: estatutário. A base de 18 tabelas não traz: vem da correspondência aprovada de `cod_vinculo` (padrão de 04/12/2026; P5) |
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
| classe | TEXTO(10) | N | Na base de 18 tabelas: `historico_cargo.classe` do período vigente |
| nivel | TEXTO(10) | N | A base de 18 tabelas tem valores com até 12 caracteres: tamanho a ampliar (padrão de 04/12/2026) |
| referencia | TEXTO(10) | N | Ex.: XI-G / 40. A base de 18 tabelas traz tabela + classe, com até 11 caracteres: tamanho a ampliar; composição nos documentos pendente (P8) |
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
- **Regra ou domínio**: condição, domínio observado ou observação da planilha. Os códigos (G, K, N, C, R, X) são as regras do cruzamento interno, com o efeito de cada uma, em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#cruzamento-interno).
- **Destino no núcleo** (decisão DI-2): coluna do banco da spec `000-baseline` que recebe o campo, por renomeação ou correspondência; "núcleo ampliado: tabela.coluna" = coluna ou tabela nova proposta, a fixar na spec; "só cruzamento" = campo lido e conferido, mas não gravado. Nenhum destino vale antes da spec da importação e da emenda 2.0.0 da constituição.
- "Origem 91%" e semelhantes = preenchimento na origem segundo a planilha. Esses campos são obrigatórios, mas vêm vazios para parte dos servidores; a recomendação é avisar, não rejeitar (regra G5a). Falta a decisão (pendência P15); até lá, o vazio rejeita a linha.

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

Uma tabela, 33 campos: 19 obrigatórios, 0 condicionais e 14 opcionais. 24 vão para o núcleo atual e 9 para o núcleo ampliado.

#### `pessoa`

- **Chave:** cpf; `cod_pessoa` é guardado e o par (cod_pessoa, cpf) é cruzado (na base limpa, cada um também é único sozinho).
- **Linhas na base limpa:** 100.000. **Origem prevista:** FPT0040, disponível.
- **Campos:** 33 (19 obrigatórios, 0 condicionais). **No núcleo:** nucleo.pessoa (chave: o CPF; `cod_pessoa` guardado e cruzado); 24 no núcleo atual e 9 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| cod_pessoa | inteiro | Sim | Guardado e cruzado com o CPF (padrão, a confirmar). Inteiro: zero à esquerda normaliza com aviso (K8a) | núcleo ampliado: pessoa.cod_pessoa |
| cpf | texto(11) | Sim | 11 dígitos, sem máscara, DV válido | pessoa.cpf |
| nome | texto | Sim |  | pessoa.nome |
| nome_social | texto | Não | Se houver, usar nos documentos (modelos v3 não têm o campo) | núcleo ampliado: pessoa.nome_social |
| data_nascimento | data | Sim | Não posterior à data de corte da carga. Define o mês da progressão | pessoa.data_nascimento |
| sexo | texto(1) | Sim | F ou M | pessoa.sexo |
| estado_civil | texto | Não | 5 valores (CASADO(A), SOLTEIRO(A)…) | pessoa.estado_civil |
| nome_mae | texto | Sim | Origem 91% preenchida: vazio cai na G5a (pendência P15; até lá, rejeita) | pessoa.nome_mae |
| nome_pai | texto | Não | Conferir Tipo Responsavel2 = Pai | pessoa.nome_pai |
| nacionalidade | texto | Sim | BRASILEIRA ou NATURALIZADA | pessoa.nacionalidade |
| naturalidade | texto | Sim | Só a cidade; a UF vem em uf_nascimento. Origem 94%: vazio avisa | pessoa.naturalidade |
| uf_nascimento | texto(2) | Sim | Uma das 27 UFs. Origem 95%: vazio avisa | núcleo ampliado: pessoa.uf_nascimento |
| rg_numero | texto | Sim | Não é único. Origem 84%: vazio avisa | pessoa.rg_numero |
| rg_orgao_emissor | texto | Sim | SSP, SESP, DETRAN (sem a UF). Origem 86%: vazio avisa | pessoa.rg_orgao_emissor |
| rg_uf | texto(2) | Sim | Uma das 27 UFs. Origem 83%: vazio avisa | núcleo ampliado: pessoa.rg_uf |
| rg_data_emissao | data | Não | Não posterior ao corte (a base fictícia traz 5.924 datas futuras) | pessoa.rg_data_expedicao |
| pis_pasep | texto(11) | Sim | 11 dígitos, DV válido (inválido avisa). Origem 98%: vazio avisa | pessoa.pis_pasep |
| titulo_eleitor | texto | Não |  | pessoa.titulo_eleitor |
| titulo_zona | texto | Não |  | pessoa.titulo_zona |
| titulo_secao | texto | Não |  | pessoa.titulo_secao |
| ctps_numero | texto | Não |  | pessoa.ctps_numero |
| ctps_serie | texto | Não |  | pessoa.ctps_serie |
| ctps_uf | texto(2) | Não | Uma das 27 UFs | núcleo ampliado: pessoa.ctps_uf |
| escolaridade | texto | Sim | 6 valores. Usada na promoção | núcleo ampliado: pessoa.escolaridade |
| endereco_logradouro | texto | Sim | Origem 87%: vazio avisa | pessoa.end_logradouro |
| endereco_numero | texto | Não |  | pessoa.end_numero |
| endereco_complemento | texto | Não |  | núcleo ampliado: pessoa.end_complemento |
| endereco_bairro | texto | Sim | Origem 86%: vazio avisa | pessoa.end_bairro |
| endereco_cidade | texto | Sim | Origem 86%: vazio avisa | pessoa.end_cidade |
| endereco_uf | texto(2) | Sim | Uma das 27 UFs. Origem 87%: vazio avisa | pessoa.end_uf |
| endereco_cep | texto(8) | Sim | 8 dígitos; não completar CEP de 7 dígitos. Origem 85%: vazio avisa | pessoa.end_cep |
| email | texto | Não |  | núcleo ampliado: pessoa.email (dado pessoal) |
| telefone | texto | Não |  | núcleo ampliado: pessoa.telefone (dado pessoal) |

### 5.3 Vínculo funcional

Uma tabela, 45 campos: 24 obrigatórios, 7 condicionais e 14 opcionais. 21 vão para o núcleo atual, 18 para o núcleo ampliado e 6 só para o cruzamento.

#### `vinculo`

- **Chave:** matricula. FK da pessoa: (cod_pessoa, cpf). Chave alternativa: numfunc + numvinc.
- **Linhas na base limpa:** 108.000. **Origem prevista:** FPT1007, disponível.
- **Campos:** 45 (24 obrigatórios, 7 condicionais). **No núcleo:** nucleo.matricula (`numfunc`) e nucleo.vinculo (`numfunc` + `numvinc`), pela decisão DI-3; 21 no núcleo atual, 18 no ampliado e 6 só no cruzamento.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim | Matrícula do SIARH, 7 dígitos, uma por vínculo e única (K6). Liga todas as tabelas | matricula.matricula_2, buscável (DI-3; ver P2) |
| id_funcionario | inteiro | Sim | Único. Liga à ficha financeira do SIARH | núcleo ampliado: vinculo.id_funcionario |
| numfunc | inteiro | Não | Por pessoa: um CPF por numfunc e vice-versa (K20). Origem 96%: vazio rejeita o vínculo (K19; P3) | matricula.matricula (DI-3) |
| numvinc | inteiro | Não | 1 ou 2: número do vínculo da pessoa; numfunc + numvinc único (K21) | vinculo.numero_vinculo (DI-3) |
| cod_pessoa | inteiro | Sim | Com cpf, FK da pessoa | só cruzamento: par (cod_pessoa, cpf) na pessoa (K8, K9) |
| cpf | texto(11) | Sim | Com cod_pessoa, FK da pessoa; o par precisa existir | matricula.cpf |
| data_admissao | data | Sim |  | vinculo.data_admissao |
| data_nomeacao | data | Não | Sugestão: condicional (efetivo, estabilizado, comissionado) | vinculo.data_nomeacao |
| processo_admissao | texto | Não |  | núcleo ampliado: vinculo.processo_admissao |
| cod_vinculo | inteiro | Sim | 1 a 6 (catálogo implícito). Define IPAM (1 e 2) ou INSS (demais) | vinculo.regime_juridico e tipo_vinculo por correspondência aprovada (X5); núcleo ampliado: vinculo.cod_vinculo |
| vinculo | texto | Sim | ESTATUTÁRIO EFETIVO, ESTABILIZADO, CONTRATO TEMPORÁRIO, COMISSIONADO, SERVIÇO PRESTADO, CELETISTA | vinculo.tipo_vinculo (com a correspondência de cod_vinculo) |
| status_admissao | texto | Não | Na base, sempre CONCLUÍDA | núcleo ampliado: vinculo.status_admissao |
| demitido | sim/não | Sim | SIM ou NÃO | só cruzamento: com data_demissao (N7, N8) |
| data_demissao | data | Condicional | Obrigatória se demitido = SIM; não anterior à admissão | vinculo.data_desligamento |
| fim_contrato | data | Condicional | Só CONTRATO TEMPORÁRIO; pode ser futura (contrato vigente) | núcleo ampliado: vinculo.fim_contrato |
| mov_vacancia_cod | inteiro | Condicional | Obrigatório se demitido = SIM; 1 a 8 (catálogo implícito) | núcleo ampliado: vinculo.motivo_codigo |
| mov_vacancia | texto | Condicional | Obrigatório se demitido = SIM; 8 motivos | vinculo.motivo |
| cod_cargo_atual | inteiro | Sim | Cargo em comissão quando o efetivo ocupa CC hoje | só cruzamento: igual ao efetivo, ou ao cargo em comissão quando comissionado (C6) |
| cargo_atual | texto | Sim |  | só cruzamento (C6) |
| cod_cargo_efetivo | inteiro | Sim | Cargo do vínculo nos documentos (DI-9) | vinculo.cargo_codigo (DI-9) |
| cargo_efetivo | texto | Sim |  | vinculo.cargo_descricao (DI-9) |
| comissionado | sim/não | Sim | SIM = ocupa cargo em comissão hoje (não é o tipo de vínculo) | só cruzamento: nomeação em comissão aberta em historico_vinculo (C6) |
| cod_cargo_comissionado | inteiro | Condicional | Obrigatório se comissionado = SIM | só cruzamento: igual a cod_cargo_atual (C6); o período vem de historico_vinculo (DI-9) |
| cargo_origem | texto | Não |  | núcleo ampliado: vinculo.cargo_origem |
| cbo | texto | Não | Segue o cargo efetivo | vinculo.cargo_cbo |
| carreira | texto | Sim | Grupo ocupacional (Lei 4.616, art. 3º); 9 valores | núcleo ampliado: vinculo.carreira |
| nivel | texto | Sim | Até 12 caracteres (FUNDAMENTAL, COMISSIONADO) | vinculo.nivel (tamanho ampliado; padrão, a confirmar) |
| referencia | texto | Sim | Tabela + classe (ex.: TAB-MAG-I), não o padrão. Até 11 caracteres; composição nos documentos pendente (P8) | vinculo.referencia (tamanho ampliado; padrão, a confirmar) |
| tabela | texto | Sim | Tabela salarial (TAB-XXX); 9 valores | núcleo ampliado: vinculo.tabela_salarial |
| letra_padrao | texto | Sim | A a J (Lei 4.616, art. 43) | núcleo ampliado: vinculo.letra_padrao |
| valor_salario | decimal | Sim | Não negativo (zero avisa). Na base, reajustado ao ano de corte | núcleo ampliado: vinculo.valor_salario (valor recebido; não é o salário vigente do banco; P13) |
| horas_semanais | inteiro | Sim | 20, 30 ou 40 | vinculo.jornada_semanal |
| horas_mensais_efetivo | inteiro | Não |  | núcleo ampliado: vinculo.horas_mensais |
| cod_unidade | inteiro | Sim | Secretaria (catálogo implícito de 18) | vinculo.codigo_orgao |
| unidade | texto | Sim |  | vinculo.orgao |
| sigla_unidade | texto | Sim | Só a sigla da secretaria (a planilha prevê "SEMAD | CAI — …") | vinculo.setor_sigla? (pendência de lotação) |
| cod_local | inteiro | Não | Lotação detalhada, filha da secretaria (352 na base) | núcleo ampliado: vinculo.codigo_local (pendência de lotação) |
| local | texto | Não |  | vinculo.setor ou unidade_exercicio? (pendência de lotação) |
| data_base_tempo | data | Não | Sugestão: condicional (efetivo, estabilizado). Alimenta a progressão | núcleo ampliado: vinculo.data_base_tempo |
| readaptado | sim/não | Não | SIM ou NÃO | núcleo ampliado: vinculo.readaptado (cruzado com READAPTAÇÃO, C4) |
| data_aposentadoria | data | Condicional | Obrigatória se mov_vacancia = APOSENTADORIA | núcleo ampliado: vinculo.data_aposentadoria |
| beneficio_aposentadoria | texto | Condicional | Obrigatório se mov_vacancia = APOSENTADORIA | núcleo ampliado: vinculo.beneficio_aposentadoria |
| data_licenca_premio | data | Não |  | núcleo ampliado: vinculo.data_licenca_premio |
| situacao_atual | texto | Sim | ATIVO, DESLIGADO, APOSENTADO, ATIVO EM CARGO COMISSIONADO (até 27 caracteres) | vinculo.situacao (tamanho ampliado para 30; padrão, a confirmar) |
| tipo_orcamento | texto | Não | FUNDEB, TESOURO ou SUS | núcleo ampliado: vinculo.tipo_orcamento |

### 5.4 Histórico funcional

6 tabelas, 69 campos: 53 obrigatórios, 4 condicionais e 12 opcionais. 32 vão para o núcleo atual, 35 para o núcleo ampliado e 2 só para o cruzamento.

#### `historico_vinculo`

- **Chave:** natural: matricula + data_movimento + tipo_mudanca (a planilha declara só matricula + data_movimento: 8.244 repetições). Pedir id estável (P6).
- **Linhas na base limpa:** 442.823. **Origem prevista:** FPT0058, falta exportar (veio só 1 linha por matrícula).
- **Campos:** 12 (10 obrigatórios, 0 condicionais). **No núcleo:** nucleo.historico_funcional, que manda nos fatos (DI-10), com chave natural; 8 no núcleo atual, 3 no ampliado e 1 só no cruzamento. A nomeação e a exoneração em comissão também geram um período `COMISSAO` em nucleo.historico_financeiro (DI-9).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_funcional.matricula + numero_vinculo (pelo vínculo) |
| data_movimento | data | Sim | Chave com matricula e tipo_mudanca | historico_funcional.data_inicio |
| tipo_mudanca | texto | Sim | 25 valores (ADMISSÃO, PROGRESSÃO X→Y, PROMOÇÃO, DESLIGAMENTO - motivo…). Entra na chave. Manda no histórico (DI-10) | historico_funcional.tipo (correspondência aprovada, X6) e descricao |
| ato_numero | texto | Sim | Número do ato (sem o ano) | historico_funcional.portaria (com ato_ano) |
| ato_ano | inteiro | Sim | Definir se é o ano do ato ou do movimento | historico_funcional.portaria (com ato_numero) |
| ato_descricao | texto | Sim | Vazio na exportação atual | historico_funcional.descricao |
| cod_vinculo | inteiro | Sim | Igual ao do vínculo | só cruzamento: igual a vinculo.cod_vinculo (C4) |
| cod_cargo | inteiro | Sim |  | núcleo ampliado: historico_funcional.evento_cargo_codigo |
| cargo | texto | Sim |  | historico_funcional.evento_cargo (só EVENTO) |
| horas_mensais | inteiro | Sim |  | núcleo ampliado: historico_funcional.evento_horas_mensais |
| cod_salario | texto (planilha: inteiro) | Não | Formato TAB-XXX-L (tabela + letra) | historico_funcional.evento_referencia (só EVENTO) |
| valor_salario | decimal | Não |  | núcleo ampliado: historico_funcional.evento_valor |

#### `historico_cargo`

- **Chave:** natural: matricula + data_inicio. Pedir id estável (P6).
- **Linhas na base limpa:** 382.253. **Origem prevista:** FPT0051, falta exportar (veio vazia).
- **Campos:** 19 (14 obrigatórios, 1 condicionais). **No núcleo:** nucleo.historico_financeiro, tipo SALARIO, com chave natural; 8 no núcleo atual e 11 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_financeiro.matricula (SALARIO) |
| cod_cargo | inteiro | Sim |  | núcleo ampliado: historico_financeiro.cargo_codigo |
| cargo | texto | Sim |  | núcleo ampliado: historico_financeiro.cargo_descricao |
| data_inicio | data | Sim | Chave com matricula | historico_financeiro.data_inicio |
| data_fim | data | Condicional | Vazia só no período vigente; não anterior ao início | historico_financeiro.data_fim |
| horas_mensais | inteiro | Sim |  | núcleo ampliado: historico_financeiro.horas_mensais |
| cod_referencia | texto | Sim | Tabela-classe-letra (ex.: TAB-MAG-I-A) | historico_financeiro.referencia |
| letra_padrao | texto | Sim | A a J | núcleo ampliado: historico_financeiro.letra_padrao |
| tabela | texto | Sim |  | núcleo ampliado: historico_financeiro.tabela_salarial |
| nivel | texto | Sim |  | vinculo.nivel (período vigente) e núcleo ampliado: historico_financeiro.nivel |
| classe | texto | Sim | I, II ou III (Lei 4.616, art. 25). Fonte possível do campo Classe da DOF | vinculo.classe (período vigente) e núcleo ampliado: historico_financeiro.classe |
| valor_salario | decimal | Sim | Valor do início do período (não é o salário vigente) | historico_financeiro.valor |
| cod_unidade | inteiro | Sim | É a lotação (= vinculo.cod_local), apesar do nome | núcleo ampliado: historico_financeiro.lotacao_codigo |
| unidade | texto | Sim | É a lotação (= vinculo.local) | núcleo ampliado: historico_financeiro.lotacao |
| cod_unidade_pai | inteiro | Não | É a secretaria (= vinculo.cod_unidade) | núcleo ampliado: historico_financeiro.secretaria_codigo |
| unidade_pai | texto | Não | É a secretaria (= vinculo.unidade) | núcleo ampliado: historico_financeiro.secretaria |
| especialidade | texto | Não |  | núcleo ampliado: historico_financeiro.especialidade |
| carreira | texto | Sim |  | núcleo ampliado: historico_financeiro.carreira |
| observacao | texto | Não | Sempre vazio na base fictícia | historico_financeiro.observacao |

#### `ferias`

- **Chave:** movi_id.
- **Linhas na base limpa:** 1.139.953. **Origem prevista:** FPT0072, disponível.
- **Campos:** 11 (9 obrigatórios, 0 condicionais). **No núcleo:** nucleo.historico_funcional, tipo FERIAS; 11 no núcleo atual (`status` por correspondência aprovada).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| movi_id | inteiro | Sim | Único. Mesma faixa de ato_funcional.id_ato, sem conflito com a chave de carga por tabela | historico_funcional (chave de carga: ferias + movi_id) |
| matricula | texto | Sim | Cod Func = Matrícula | historico_funcional.matricula |
| movimento | texto | Sim | Base: só FÉRIAS. Planilha prevê também 1/3 FÉRIAS e DESCANSO | historico_funcional.tipo = FERIAS |
| data_inicio | data | Sim |  | historico_funcional.data_inicio |
| data_fim | data | Sim | Não anterior ao início | historico_funcional.data_fim |
| qtd_dias | inteiro | Sim | fim − início + 1 (contagem inclusiva) | historico_funcional.dias |
| aquisitivo_inicio | data | Sim |  | historico_funcional.aquisitivo_inicio |
| aquisitivo_fim | data | Sim | Não anterior ao início do aquisitivo | historico_funcional.aquisitivo_fim |
| status | texto | Sim | ABERTA, FECHADA ou RETIFICADA | historico_funcional.situacao por correspondência aprovada (X4) |
| memorando | texto | Não |  | historico_funcional.portaria ou descricao (decidir) |
| observacao | texto | Não | Na base, só nas RETIFICADA | historico_funcional.observacao |

#### `afastamento_licenca`

- **Chave:** natural: matricula + tipo_afastamento + data_inicio + data_fim + ato_numero (sem os dois últimos, repete 7 vezes; matricula + data_inicio repete 18). Pedir id estável (P6).
- **Linhas na base limpa:** 132.145. **Origem prevista:** ainda sem relatório no SIARH, falta exportar.
- **Campos:** 8 (6 obrigatórios, 0 condicionais). **No núcleo:** nucleo.historico_funcional, tipo por correspondência aprovada, com chave natural; 5 no núcleo atual e 3 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | historico_funcional.matricula |
| tipo_afastamento | texto | Sim | 10 valores (licenças e afastamentos do Estatuto) | historico_funcional.tipo por correspondência aprovada (X3) |
| data_inicio | data | Sim | Chave natural com matricula, tipo_afastamento, data_fim e ato_numero | historico_funcional.data_inicio |
| data_fim | data | Sim | Não anterior ao início | historico_funcional.data_fim |
| conta_efetivo_exercicio | sim/não | Sim | SIM ou NÃO (Lei 4.616, arts. 18 §1º e 26 §1º) | núcleo ampliado: historico_funcional.conta_efetivo_exercicio |
| suspende_estagio | sim/não | Sim | SIM ou NÃO (Estatuto, art. 42 §1º) | núcleo ampliado: historico_funcional.suspende_estagio |
| ato_numero | texto | Não | Formato número/ano, diferente de ato_funcional.numero_ato | historico_funcional.portaria |
| ato_data | data | Não | Definir se é a data do ato ou da publicação | núcleo ampliado: historico_funcional.ato_data |

#### `ato_funcional`

- **Chave:** id_ato.
- **Linhas na base limpa:** 535.418. **Origem prevista:** SIARH e dossiê físico, cadastro no SisDoc ou OCR dos dossiês.
- **Campos:** 10 (8 obrigatórios, 1 condicionais). **No núcleo:** tabela nova de atos (DI-2), com a origem (DI-7), ligada ao fato de `historico_vinculo` ou `afastamento_licenca` (C7); 10 no ampliado. Não gera linha no histórico funcional (DI-10).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| id_ato | inteiro | Sim | Único. Mesma faixa de ferias.movi_id, sem conflito: os atos ficam em tabela própria | núcleo ampliado: ato_funcional.id_ato |
| matricula | texto | Sim |  | núcleo ampliado: ato_funcional.matricula |
| tipo_ato | texto | Sim | Base: PORTARIA ou DECRETO | núcleo ampliado: ato_funcional.tipo_ato |
| numero_ato | texto | Sim |  | núcleo ampliado: ato_funcional.numero_ato |
| data_ato | data | Sim |  | núcleo ampliado: ato_funcional.data_ato |
| data_publicacao_dom | data | Não | Diário Oficial do Município | núcleo ampliado: ato_funcional.data_publicacao_dom |
| assunto | texto | Sim | 35 valores. Liga o ato ao fato de historico_vinculo ou afastamento_licenca (C7) | núcleo ampliado: ato_funcional.assunto |
| data_efeito | data | Sim |  | núcleo ampliado: ato_funcional.data_efeito |
| origem | texto | Sim | SIARH, DOSSIÊ FÍSICO ou CADASTRO MANUAL. Campo de origem da própria fonte (DI-7) | núcleo ampliado: ato_funcional.origem |
| id_documento | inteiro | Condicional | Obrigatório se origem = DOSSIÊ FÍSICO. Inexistente avisa (K16) | núcleo ampliado: ato_funcional.id_documento (referência de dossiê) |

#### `documento_digitalizado`

- **Chave:** id_documento (uma linha por página; matricula + pagina também é único).
- **Linhas na base limpa:** 327.610. **Origem prevista:** dossiê físico, OCR.
- **Campos:** 9 (6 obrigatórios, 2 condicionais). **No núcleo:** tabela nova de referências de dossiê, sem a imagem (DI-7); 8 no ampliado; `texto_ocr` pendente (P4).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| id_documento | inteiro | Sim |  | núcleo ampliado: documento_referencia.id_documento |
| matricula | texto | Sim |  | núcleo ampliado: documento_referencia.matricula |
| caminho_arquivo | texto | Sim | Caminho da imagem ou PDF; a imagem não entra (DI-7) | núcleo ampliado: documento_referencia.caminho_arquivo |
| pagina | inteiro | Sim | Único com matricula | núcleo ampliado: documento_referencia.pagina |
| tipo_documento | texto | Sim |  | núcleo ampliado: documento_referencia.tipo_documento |
| texto_ocr | texto longo | Não | Sugestão: condicional (status_ocr ≠ PENDENTE) | não importado (pendência P4; recomendação: não importar) |
| status_ocr | texto | Sim | PENDENTE, PROCESSADO ou CONFERIDO | núcleo ampliado: documento_referencia.status_ocr |
| conferido_por | texto | Condicional | Matrícula de quem conferiu; obrigatório se CONFERIDO. Inexistente avisa (K22) | núcleo ampliado: documento_referencia.conferido_por |
| data_conferencia | data | Condicional | Obrigatória se CONFERIDO | núcleo ampliado: documento_referencia.data_conferencia |

### 5.5 Financeiro

2 tabelas, 14 campos: 13 obrigatórios, 0 condicionais e 1 opcional. 10 vão para tabelas novas do núcleo e 4 (as marcações do evento) só para o cruzamento.

#### `evento`

- **Chave:** cod_evento.
- **Linhas na base limpa:** 28. **Origem prevista:** FPJ1262, disponível com ressalva (PDF).
- **Campos:** 7 (7 obrigatórios, 0 condicionais). **No núcleo:** catálogo novo de eventos (DI-2); 3 no ampliado. As 4 marcações são mantidas no SisDoc pela área (DI-11).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| cod_evento | inteiro | Sim | 185 no relatório real; 28 na base fictícia (116 e 117 fictícios) | núcleo ampliado: evento.cod_evento |
| nome_evento | texto | Sim |  | núcleo ampliado: evento.nome_evento |
| tipo_evento | texto | Sim | PROVENTO ou DESCONTO | núcleo ampliado: evento.tipo_evento |
| base_ipam | sim/não | Sim | SIM ou NÃO. Lida e conferida; vale a marcação do SisDoc | só cruzamento: a marcação é mantida no SisDoc pela área (DI-11; X1, X2) |
| base_inss | sim/não | Sim | SIM ou NÃO. Lida e conferida; vale a marcação do SisDoc | só cruzamento: a marcação é mantida no SisDoc pela área (DI-11; X1, X2) |
| usar_em_dof | sim/não | Sim | SIM ou NÃO. Lida e conferida; vale a marcação do SisDoc | só cruzamento: a marcação é mantida no SisDoc pela área (DI-11; X1, X2) |
| usar_em_dtc | sim/não | Sim | SIM ou NÃO. Lida e conferida; vale a marcação do SisDoc | só cruzamento: a marcação é mantida no SisDoc pela área (DI-11; X1, X2) |

#### `lancamento_financeiro`

- **Chave:** matricula + ano + mes + tipo_folha + cod_evento.
- **Linhas na base limpa:** 19.768.885 (5 arquivos, 2021 a 2025). **Origem prevista:** FPJ1262, disponível com ressalva (PDF, só SEMED de 01 a 10/2026).
- **Campos:** 7 (6 obrigatórios, 0 condicionais). **No núcleo:** tabela nova de lançamentos (DI-2), ligada ao vínculo pela matrícula do SIARH; 7 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | núcleo ampliado: lancamento_financeiro (vínculo pela matrícula do SIARH) |
| ano | inteiro | Sim | Igual ao ano do arquivo | núcleo ampliado: lancamento_financeiro.ano |
| mes | inteiro | Sim | 1 a 12 | núcleo ampliado: lancamento_financeiro.mes |
| tipo_folha | texto | Sim | Pagamento, Férias, Suplementar, Primeira Parcela 13, Segunda Parcela 13 | núcleo ampliado: lancamento_financeiro.tipo_folha |
| cod_evento | inteiro | Sim | Existe no catálogo evento | núcleo ampliado: lancamento_financeiro.cod_evento |
| quantidade | decimal | Não | Dias, % ou parcela | núcleo ampliado: lancamento_financeiro.quantidade |
| valor | decimal | Sim | Não negativo; desconto vem positivo com tipo_evento = DESCONTO | núcleo ampliado: lancamento_financeiro.valor |

### 5.6 Avaliação e carreira

8 tabelas, 53 campos: 45 obrigatórios, 6 condicionais e 2 opcionais. Todos vão para o módulo novo de avaliação e carreira do núcleo (DI-2). Os valores calculados que vêm prontos são gravados como recebidos e recalculados (DI-5). Progressão e promoção não geram linha no histórico funcional: o fato vem de `historico_vinculo` (DI-10).

#### `estagio_probatorio`

- **Chave:** matricula.
- **Linhas na base limpa:** 63.013. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 6 (4 obrigatórios, 2 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 6 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim | Um estágio por vínculo efetivo (cod_vinculo 1) | núcleo ampliado: estagio_probatorio.matricula |
| data_inicio | data | Sim | Início do exercício (= admissão na base) | núcleo ampliado: estagio_probatorio.data_inicio |
| data_fim_prevista | data | Sim | Recebido e recalculado: início + 3 anos civis + dias_suspensos (R5, DI-5) | núcleo ampliado: estagio_probatorio.data_fim_prevista |
| dias_suspensos | inteiro | Sim | Recebido e recalculado pelos afastamentos com suspende_estagio = SIM (R4, DI-5); não negativo | núcleo ampliado: estagio_probatorio.dias_suspensos |
| resultado | texto | Condicional | Base: APROVADO, EM ANDAMENTO, INTERROMPIDO, REPROVADO; sugestão: obrigatório | núcleo ampliado: estagio_probatorio.resultado |
| data_estabilidade | data | Condicional | Obrigatória se resultado = APROVADO | núcleo ampliado: estagio_probatorio.data_estabilidade |

#### `avaliacao`

- **Chave:** id_avaliacao.
- **Linhas na base limpa:** 944.589. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 13 (10 obrigatórios, 2 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 13 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| id_avaliacao | inteiro | Sim |  | núcleo ampliado: avaliacao.id_avaliacao |
| matricula | texto | Sim |  | núcleo ampliado: avaliacao.matricula |
| tipo | texto | Sim | ESTÁGIO PROBATÓRIO ou DESEMPENHO ANUAL | núcleo ampliado: avaliacao.tipo |
| periodo_referencia | texto | Sim | Ano (desempenho) ou etapa (estágio) | núcleo ampliado: avaliacao.periodo_referencia |
| avaliador_matricula | texto | Sim | Chefia imediata; existe no vínculo e ≠ avaliado | núcleo ampliado: avaliacao.avaliador_matricula |
| nota_autoavaliacao | decimal (%) | Sim | 0 a 100 | núcleo ampliado: avaliacao.nota_autoavaliacao |
| nota_chefia | decimal (%) | Sim | 0 a 100; recebida e recalculada como média dos 5 fatores (R1) | núcleo ampliado: avaliacao.nota_chefia |
| divergencia_maior_20 | sim/não | Sim | Recebida e recalculada: \|auto − chefia\| / chefia > 0,20 (N23, DI-5) | núcleo ampliado: avaliacao.divergencia_maior_20 |
| nota_final | decimal (%) | Sim | 0 a 100; recebida e recalculada (= chefia, salvo nota revista; R2) | núcleo ampliado: avaliacao.nota_final |
| conceito | texto | Condicional | Só estágio; recebido e recalculado pela faixa: INSATISFATÓRIO < 60 ≤ REGULAR < 75 ≤ BOM < 90 ≤ EXCELENTE (R3) | núcleo ampliado: avaliacao.conceito |
| decisao_comissao | texto | Condicional | Obrigatória se divergencia_maior_20 = SIM | núcleo ampliado: avaliacao.decisao_comissao |
| data_ciencia | data | Sim | Não há data da avaliação na tabela | núcleo ampliado: avaliacao.data_ciencia |
| recurso | texto | Não |  | núcleo ampliado: avaliacao.recurso |

#### `avaliacao_fator`

- **Chave:** id_avaliacao + fator.
- **Linhas na base limpa:** 4.722.945. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 3 (3 obrigatórios, 0 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 3 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| id_avaliacao | inteiro | Sim | Existe na avaliacao; 5 fatores por avaliação | núcleo ampliado: avaliacao_fator.id_avaliacao |
| fator | inteiro (planilha: texto) | Sim | É o código do fator (FK fator_avaliacao.cod_fator) | núcleo ampliado: avaliacao_fator.fator |
| nota | decimal | Sim | 0 a 100 | núcleo ampliado: avaliacao_fator.nota |

#### `fator_avaliacao`

- **Chave:** cod_fator.
- **Linhas na base limpa:** 7. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 4 (4 obrigatórios, 0 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 4 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| cod_fator | inteiro | Sim | Tabela configurável | núcleo ampliado: fator_avaliacao.cod_fator |
| descricao | texto | Sim |  | núcleo ampliado: fator_avaliacao.descricao |
| peso | decimal | Sim |  | núcleo ampliado: fator_avaliacao.peso |
| vigencia_inicio | data | Sim | Conjunto de fatores muda em 2020; vale pela data da avaliação | núcleo ampliado: fator_avaliacao.vigencia_inicio |

#### `progressao`

- **Chave:** matricula + data_processamento.
- **Linhas na base limpa:** 230.381. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 8 (7 obrigatórios, 1 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 8 no ampliado. O fato da progressão concedida vem de `historico_vinculo` (DI-10; C8).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | núcleo ampliado: progressao.matricula |
| padrao_anterior | texto | Sim | A a J | núcleo ampliado: progressao.padrao_anterior |
| padrao_novo | texto | Sim | A a J; CONCEDIDA sobe exatamente uma letra | núcleo ampliado: progressao.padrao_novo |
| inicio_intersticio | data | Sim | Processamento ≥ início + 3 anos civis (art. 18 II) | núcleo ampliado: progressao.inicio_intersticio |
| media_avaliacoes | decimal (%) | Sim | 0 a 100; CONCEDIDA exige ≥ 70. Recebida e recalculada (R6; fórmula pendente, P7) | núcleo ampliado: progressao.media_avaliacoes |
| data_processamento | data | Sim | Chave com matricula. Mês de aniversário (art. 24) | núcleo ampliado: progressao.data_processamento |
| data_efeito_financeiro | data | Condicional (planilha: Sim) | Obrigatória só se CONCEDIDA; 1º dia do mês seguinte (art. 23) | núcleo ampliado: progressao.data_efeito_financeiro |
| resultado | texto | Sim | Base: CONCEDIDA ou NEGADA | núcleo ampliado: progressao.resultado |

#### `promocao`

- **Chave:** matricula + data_processamento.
- **Linhas na base limpa:** 19.144. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 8 (7 obrigatórios, 1 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 8 no ampliado. O fato da promoção concedida vem de `historico_vinculo` (DI-10; C8).

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | núcleo ampliado: promocao.matricula |
| classe_anterior | texto | Sim | I, II ou III | núcleo ampliado: promocao.classe_anterior |
| classe_nova | texto | Sim | I, II ou III; CONCEDIDA sobe uma classe | núcleo ampliado: promocao.classe_nova |
| inicio_intersticio | data | Sim | 3 anos na classe (art. 26); começa no efeito da anterior | núcleo ampliado: promocao.inicio_intersticio |
| media_3_ultimas | decimal (%) | Sim | 0 a 100; CONCEDIDA exige ≥ 70. Recebida e recalculada (R7; fórmula pendente, P7) | núcleo ampliado: promocao.media_3_ultimas |
| data_processamento | data | Sim | Chave com matricula. Conforme vaga e orçamento (art. 30) | núcleo ampliado: promocao.data_processamento |
| data_efeito_financeiro | data | Condicional (planilha: Sim) | Obrigatória só se CONCEDIDA (art. 31) | núcleo ampliado: promocao.data_efeito_financeiro |
| resultado | texto | Sim | CONCEDIDA, NEGADA ou AGUARDANDO VAGA/ORÇAMENTO | núcleo ampliado: promocao.resultado |

#### `capacitacao_titulacao`

- **Chave:** natural: todos os campos menos id_documento (matricula + tipo + título + data repete 1 vez). Pedir id estável (P6).
- **Linhas na base limpa:** 63.239. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 7 (6 obrigatórios, 0 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 7 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula | texto | Sim |  | núcleo ampliado: capacitacao_titulacao.matricula |
| tipo | texto | Sim | CURSO, ESPECIALIZAÇÃO, MESTRADO ou DOUTORADO | núcleo ampliado: capacitacao_titulacao.tipo |
| titulo_curso | texto | Sim |  | núcleo ampliado: capacitacao_titulacao.titulo_curso |
| instituicao | texto | Sim |  | núcleo ampliado: capacitacao_titulacao.instituicao |
| carga_horaria | inteiro | Sim | Planilha: 180 h / 240 h para a promoção (art. 58 §2º). Base: CURSO de 20 a 240 h, ESPECIALIZAÇÃO 360, MESTRADO 720, DOUTORADO 1.440 | núcleo ampliado: capacitacao_titulacao.carga_horaria |
| data_conclusao | data | Sim | Não posterior ao corte | núcleo ampliado: capacitacao_titulacao.data_conclusao |
| id_documento | inteiro | Não | Certificado; sempre vazio na base fictícia | núcleo ampliado: capacitacao_titulacao.id_documento (referência de dossiê) |

#### `comissao_desenvolvimento`

- **Chave:** matricula_membro + mandato_inicio.
- **Linhas na base limpa:** 35. **Origem prevista:** nasce no SisDoc (cadastro).
- **Campos:** 4 (4 obrigatórios, 0 condicionais). **No núcleo:** tabela nova do módulo de avaliação e carreira (DI-2); 4 no ampliado.

| Campo | Tipo | Obrig. | Regra ou domínio | Destino no núcleo |
| --- | --- | --- | --- | --- |
| matricula_membro | texto | Sim | Chave com mandato_inicio; 5 membros por mandato (art. 35) | núcleo ampliado: comissao_desenvolvimento.matricula_membro |
| forma_ingresso | texto | Sim | INDICADO ou ELEITO | núcleo ampliado: comissao_desenvolvimento.forma_ingresso |
| mandato_inicio | data | Sim | Rodízio a cada 3 anos (art. 36) | núcleo ampliado: comissao_desenvolvimento.mandato_inicio |
| mandato_fim | data | Sim | Não anterior ao início | núcleo ampliado: comissao_desenvolvimento.mandato_fim |

## 6. Pendências

**Modelagem**

- **Lotação:** confirmar a origem dos campos `orgao`, `orgao_vinculacao`, `setor` e `unidade_exercicio`. A base de 18 tabelas traz secretaria (`cod_unidade`, `unidade`, `sigla_unidade`) e lotação detalhada (`cod_local`, `local`), sem setor nem órgão de vinculação.
- **Eventos do vínculo:** decidir entre tabela própria (`evento_vinculo`) ou tipo `EVENTO` no histórico funcional.
- **Comissões:** pela DI-9, a nomeação e a exoneração em comissão de `historico_vinculo` viram um período `COMISSAO`. Falta confirmar se nomeação em comissão (ficha) e designação em comissão (histórico) são o mesmo evento. Na base de 18 tabelas, o cargo em comissão de efetivos e estabilizados aparece só como movimento em `historico_vinculo`; o dos comissionados puros (`cod_vinculo` 4) vem como período em `historico_cargo` (tabela `TAB-CC`).

**Dados**

- **CPF do dependente:** na tabela `dependente` o `cpf_dependente` é opcional (menores podem não ter). Definir o que o cabeçalho mostra quando o dependente não tem CPF (por exemplo, "Não consta") e quais documentos exigem o CPF do dependente.
- **Documentos com dependente:** confirmar quais documentos (ficha, DOF, DTC IPAM, comissionado, INSS) levam o bloco do dependente. A ficha funcional hoje lista os dependentes em tabela, sem bloco de cabeçalho próprio.
- **Conflito de carga horária:** pessoa com mais de uma matrícula ou vínculo só pode acumular se os horários não conflitarem. Definir se o SisDOC apenas exibe ou também sinaliza conflito entre `turno`, `horario_inicio`, `horario_fim` e `jornada_semanal` de vínculos da mesma pessoa.
- **Férias:** validar se faltam períodos anteriores a 2008 na tabela, ou se a migração não os trouxe e o dado só existe no dossiê físico. Na base de 18 tabelas, os gozos começam em 2010 (aquisitivos a partir de 2009); nada anterior a 2009.
- **Histórico salarial:** validar a relação entre referência, período de exercício e vigência da tabela.
- **Divergências:** nenhuma correção automática. Divergência vira pendência para conferir na origem.
- **Servidores antigos:** quem tem vínculo anterior à informatização pode ter histórico incompleto. Avaliar uma nota nos documentos ("histórico anterior à informatização consta no dossiê físico").

**Base de 18 tabelas: decisões de 04/12/2026**

Tomadas por escrito pelo responsável em 04/12/2026, depois da análise da base fictícia. As DI-1 a DI-11 resolvem Q1, Q2, Q5, Q6, Q10, Q11, Q12, Q16 e Q17 daquela análise (coluna "Resolve"). Q3, Q7, Q8 (tamanho), Q9, Q13, Q14 e Q15 seguem padrões adotados, a confirmar. Q4 continua aberta (P9). O que muda princípio da constituição pede a emenda 2.0.0 ([constituição](../.specify/memory/constitution.md)). O contrato do banco ([data-model.md](../specs/000-baseline/data-model.md)) só muda junto com a implementação, pela spec da importação. Como a importação aplica as decisões: [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#importação-única-da-base-de-18-tabelas).

| # | Decisão | Resolve |
| --- | --- | --- |
| DI-1 | **Escopo:** a importação é única: um só pacote com as 18 tabelas da base, que foi construída a partir da documentação extraída do SIARH e é o contrato do futuro banco e da futura API do SIARH. Todas as 18 entram | Q12 |
| DI-2 | **Destino:** adaptar ao núcleo atual, com de-para versionado e documentado campo a campo numa tabela de correspondência aprovada; não espelhar as 18 tabelas. Onde o núcleo não tem destino, ampliá-lo: colunas novas nas tabelas existentes e tabelas novas só para o que não cabe (catálogo de eventos, lançamentos da folha, módulo de avaliação e carreira, referências de dossiê e atos) | Q5 (estrutura), Q12, Q14 (indicadores) |
| DI-3 | **Matrícula:** mantém `NÚMERO-N`. `matricula` = `numfunc`, `numero_vinculo` = `numvinc`, e a matrícula do SIARH (7 dígitos) vai em `matricula_2`, buscável. Cruzamentos obrigatórios: `numfunc` único por pessoa, `numfunc` + `numvinc` único e matrícula do SIARH única (K6, K19 a K21) | Q2 (falta confirmar: P1, P2) |
| DI-4 | **Erros:** a linha com erro e tudo que depende dela (cascata) não entram, com a causa raiz no relatório; o resto é gravado. Formatos óbvios são normalizados com aviso: data `dd/mm/aaaa`, vírgula decimal, espaços nas pontas, CPF com máscara ou sem os zeros à esquerda, `cod_pessoa` com zero à esquerda e codificação recuperável sem resíduo (G6, G8, G10, G11a, K1, K2, K8a). Codificação sem conserto determinístico é rejeitada (G11b). O valor original fica na ocorrência. Pede a emenda do princípio II | Q17 |
| DI-5 | **Valores calculados que vêm prontos** (`nota_final`, `divergencia_maior_20`, `media_avaliacoes`, `media_3_ultimas`, `dias_suspensos`, `data_fim_prevista` etc.): o SisDoc grava o valor recebido como dado da origem e o recalcula a partir das tabelas da base; se não bater, gera aviso com o valor esperado e o recebido (R1 a R7, N20, N23). Pede a emenda do princípio III | Q11 |
| DI-6 | **Modo:** carga completa sem apagar. O que está no banco e não veio vira ocorrência `removida` para conferência; nada é apagado | — |
| DI-7 | **Origem e dossiês:** importar `ato_funcional.origem` (SIARH, DOSSIÊ FÍSICO, CADASTRO MANUAL) e `documento_digitalizado` como referência (caminho, página, tipo, situação e conferência do OCR), sem as imagens. Revê a decisão de 25/11/2026 (sem campo de origem). Pede a emenda dos princípios I e VI | Q1, Q6 |
| DI-8 | **Canal:** ZIP com os CSV enviado pela tela Dados › Importar, processado em segundo plano, em lotes. A futura API do SIARH entra pelo mesmo caminho, com o mesmo contrato das 18 tabelas. A spec revê os limites atuais (500 mil linhas e 64 MB por tabela, gravação tudo ou nada) | — |
| DI-9 | **Cargo:** o vínculo mostra o cargo efetivo; o cargo em comissão entra como período no histórico (é o que a DTC Comissionado usa) | Q10 |
| DI-10 | **Fato repetido:** `historico_vinculo` manda no histórico funcional. `ato_funcional`, `progressao` e `promocao` são cruzados com ele (ato, data, padrão e classe), e a divergência vira ocorrência (C7, C8). Nenhum fato é contado duas vezes | Q16 |
| DI-11 | **Eventos:** o pacote traz código, nome e tipo do evento. As marcações `base_ipam`, `base_inss`, `usar_em_dof` e `usar_em_dtc` são mantidas no SisDoc pela área, com registro de quem mudou. Evento novo chega sem marcação e vira pendência (X1) | Q5 |

**Padrões adotados sem pergunta** (a confirmar pelo responsável):

| Padrão | Resolve |
| --- | --- |
| CPF é a chave única da pessoa. `cod_pessoa` é guardado e o par (cod_pessoa, cpf) precisa ser coerente (K4, K5, K8, K9) | Q3 |
| Históricos sem `id` usam chave natural composta, por tabela ([quadro de chaves](DADOS_E_IMPORTACAO.md#de-para-para-o-núcleo-di-2)). Pedir `id` estável ao SIARH para a API | Q7 |
| Tamanhos de `nivel`, `referencia` e `situacao` ampliados no núcleo | Q8 e Q9 (tamanho) |
| Regime jurídico e tipo de vínculo derivados de `cod_vinculo` por tabela de correspondência | Q9 |
| Tipos de afastamento e situação das férias por tabela de correspondência aprovada pela área, sem suposição | Q14, Q15 |
| A base fictícia não é referência numérica para cálculo (IPAM de 14%, eventos 116 e 117) | Q13 |

Correspondência das perguntas: Q1 → DI-7; Q2 → DI-3 (P1, P2); Q3 → padrão, a confirmar; Q4 → aberta (P9); Q5 → DI-11 e DI-2 (P10); Q6 → DI-7 (P4); Q7 → padrão, a confirmar (P6); Q8 → padrão no tamanho, a confirmar; composição aberta (P8); Q9 → padrão, a confirmar (P5); Q10 → DI-9; Q11 → DI-5 (P7); Q12 → DI-1 e DI-2; Q13 → padrão, a confirmar; Q14 → padrão, a confirmar, e DI-2 nos indicadores (P5); Q15 → padrão, a confirmar (P5); Q16 → DI-10; Q17 → DI-4 (P15 para o obrigatório da pessoa).

**Base de 18 tabelas: pendências que continuam abertas**

| # | Pendência | Vem de |
| --- | --- | --- |
| P1 | Confirmar no SIARH real, num servidor com dois vínculos, que o `NÚMERO` da matrícula da Produção é o `numfunc` | DI-3 |
| P2 | `matricula_2` é da matrícula (uma por `numfunc`) e única, mas quem tem dois vínculos tem duas matrículas do SIARH para o mesmo `numfunc` (8.000 pessoas na base limpa). Proposta: guardar a matrícula do SIARH no vínculo, em coluna nova única e buscável, a fixar na spec | DI-3 |
| P3 | `numfunc` tem 96% de preenchimento na origem, e vínculo sem ele é rejeitado (K19). Pedir à origem o preenchimento | DI-3 |
| P4 | Importar ou não `documento_digitalizado.texto_ocr`. Recomendação: não importar (é conteúdo do dossiê, tem dado pessoal e volume) | DI-7 |
| P5 | Tabelas de correspondência aprovadas pela área: tipo de afastamento → tipo do histórico (inclusive P/F), status das férias → situação, `cod_vinculo` → regime jurídico e tipo de vínculo, `tipo_mudanca` → tipo do histórico (X3 a X6) | Q9, Q14, Q15 |
| P6 | `id` estável por registro na exportação e na API; hoje 4 tabelas usam chave natural | Q7 |
| P7 | Fórmulas das médias de progressão e promoção (a base fictícia não as reproduz: DIV-8 a DIV-10), arredondamento na regra da média ≥ 70 (DIV-17) e data da avaliação para a vigência dos fatores | DI-5 |
| P8 | Composição de "referência/padrão" e de "Classe" nos documentos (tabela, classe e letra); só depois ajustar a leitura do nível na DOF | Q8 |
| P9 | Exportação dos dependentes e a chave deles. Recomendação: até lá, nenhum documento exige o bloco do dependente (a confirmar) | Q4 |
| P10 | Uso das marcações de evento em DOF e DTC (frente D do ROADMAP) e regra do IPAM do 13º e da suplementar (DIV-1, DIV-2) | Q5 |
| P11 | Manifesto do pacote (data de corte, versão do layout, linhas e SHA-256 por arquivo) e novos limites de tamanho | DI-8 |
| P12 | Estágio: o resultado deriva dos conceitos (art. 39 da Lei 4.615)? A base fictícia não aplica a regra (DIV-11) | DI-5 |
| P13 | Semântica de `vinculo.valor_salario` (reajustado até o corte, inclusive para desligados) e o que a ficha mostra como salário | DI-2 |
| P14 | Nomeação em comissão sem exoneração em vínculo desligado (202 na base limpa, DIV-21): o período em comissão fica sem fim até a área definir | DI-9 |
| P15 | Obrigatório da pessoa com 83% a 98% de preenchimento na origem (`nome_mae`, `naturalidade`, `uf_nascimento`, `rg_*`, `pis_pasep`, `endereco_*`): avisar ou rejeitar quando vem vazio (regra G5a). Recomendação da análise: aviso, que impede só o documento que usa o campo. Até a decisão, rejeita como G5 | DI-4 |
| P16 | Exceções à comparação do modo completa: aceitar pacote com só parte dos anos do financeiro e comparar só os anos presentes; deixar fora da comparação as tabelas que a base não traz (como `dependente`). Sem a decisão, tudo o que está no banco e não veio vira `removida` | DI-1, DI-6 |

**Fora das tabelas**

- Dossiês físicos anteriores à informatização ficam em sistema separado.
