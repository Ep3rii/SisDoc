# SisDOC — documentação de dados

> **Modelo de dados alvo**, aprovado pelo responsável em 25/11/2026. Descreve como os dados devem ficar; o que o banco atual ainda não cumpre está na [frente H do ROADMAP](ROADMAP.md#h-adequação-ao-modelo-de-dados-alvo).

Sistema interno de emissão de DOFs e DTCs, Prefeitura Municipal de São Luís (SEMAD).

Campos marcados com **(\*)** foram acrescentados a partir dos layouts da ficha funcional (FFR1) e do histórico funcional completo (FFR2). Não estavam na lista original.

## 1. Visão geral

A base é separada em 3 tabelas-chave:

1. **Dados funcionais** (cadastro)
2. **Histórico funcional** (licenças, faltas, abonos, férias)
3. **Histórico financeiro**

### 1.1 Dados funcionais: alimentam a documentação com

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

### 1.2 Histórico funcional: alimenta a documentação com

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

### 1.3 Histórico financeiro: alimenta a documentação com

- Histórico salarial (período de exercício início e fim, referência, vigência da tabela, valor)
- Salário base (vigente)
- Cargos em comissão / funções gratificadas (início, término, código, símbolo, valor)
- Vantagens (descrição, valor, período início e fim, observações, indicador de vigente)

## 2. Relacionamento entre as tabelas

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

## 3. Fluxo de dados

### 3.1 Origem

- Todos os dados, desde o primeiro sistema de informática da prefeitura, já estão migrados para o sistema atual.
- A importação é única: um só banco, sem separação por período e sem campo de origem.
- O SisDOC consulta somente o banco local, alimentado por essa importação.

### 3.2 Fora do fluxo: dossiês físicos anteriores à informatização

- Os dossiês físicos antigos serão digitalizados e tratados à parte (imagens), com inserção em sistema separado.
- Não fazem parte da importação nem das 3 tabelas.
- A definir: se o SisDOC vai consultar esse sistema (por exemplo, link para o dossiê digitalizado na ficha do servidor).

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

A linha de DOF/DTC é genérica. Confirmar a lista exata ao fechar as regras de cada modelo.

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

## 4. Dicionário de dados

Legenda: **PK** chave primária · **FK** chave estrangeira · **OBR** obrigatório (S/N).
Tipos genéricos: TEXTO(n), DATA, INTEIRO, DECIMAL(15,2), HORA.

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
| situacao | TEXTO(20) | S | Ativo, inativo etc. |
| categoria | TEXTO(40) | N | Ex.: cargo efetivo |
| regime_juridico | TEXTO(30) | S | Ex.: estatutário |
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
| classe | TEXTO(10) | N | |
| nivel | TEXTO(10) | N | |
| referencia | TEXTO(10) | N | Ex.: XI-G / 40 |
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

## 5. Pendências

**Modelagem**

- **Lotação:** confirmar a origem dos campos `orgao`, `orgao_vinculacao`, `setor` e `unidade_exercicio`.
- **Eventos do vínculo:** decidir entre tabela própria (`evento_vinculo`) ou tipo `EVENTO` no histórico funcional.
- **Comissões:** confirmar se nomeação em comissão (ficha) e designação em comissão (histórico) são o mesmo evento.

**Dados**

- **CPF do dependente:** na tabela `dependente` o `cpf_dependente` é opcional (menores podem não ter). Definir o que o cabeçalho mostra quando o dependente não tem CPF (por exemplo, "Não consta") e quais documentos exigem o CPF do dependente.
- **Documentos com dependente:** confirmar quais documentos (ficha, DOF, DTC IPAM, comissionado, INSS) levam o bloco do dependente. A ficha funcional hoje lista os dependentes em tabela, sem bloco de cabeçalho próprio.
- **Conflito de carga horária:** pessoa com mais de uma matrícula ou vínculo só pode acumular se os horários não conflitarem. Definir se o SisDOC apenas exibe ou também sinaliza conflito entre `turno`, `horario_inicio`, `horario_fim` e `jornada_semanal` de vínculos da mesma pessoa.
- **Férias:** validar se faltam períodos anteriores a 2008 na tabela, ou se a migração não os trouxe e o dado só existe no dossiê físico.
- **Histórico salarial:** validar a relação entre referência, período de exercício e vigência da tabela.
- **Divergências:** nenhuma correção automática. Divergência vira pendência para conferir na origem.
- **Servidores antigos:** quem tem vínculo anterior à informatização pode ter histórico incompleto. Avaliar uma nota nos documentos ("histórico anterior à informatização consta no dossiê físico").

**Fora das tabelas**

- Dossiês físicos anteriores à informatização ficam em sistema separado.
