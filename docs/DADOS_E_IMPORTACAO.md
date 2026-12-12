# Dados e importação

Como os dados funcionais chegam ao SisDoc. O banco segue o modelo de
[DADOS_SISDOC.md](DADOS_SISDOC.md): pessoa (CPF) → matrícula → vínculo
(matrícula + número do vínculo) → históricos funcional e financeiro, com os
dependentes ligados à pessoa. O dicionário com tipos, tamanhos e
obrigatoriedade é o [data-model.md](../specs/000-baseline/data-model.md).

A importação é **um único processo com dois canais**, que passam pelas mesmas
validações e gravam o mesmo tipo de carga (spec 000-baseline, FR-023 a FR-031):

- **arquivo** no layout do SisDoc, enviado pelo administrador (contrato
  [layout-carga.md](../specs/000-baseline/contracts/layout-carga.md));
- **pull da API externa**, automático a cada 12 horas por padrão (contrato
  [api-pull.md](../specs/000-baseline/contracts/api-pull.md)).

Hoje nenhuma tabela tem campo de origem. A conversão da planilha legada, o
esquema `legado`, os tipos de importação antigos (`dados_funcionais`,
`afastamentos` etc.), o XML SisDoc v1 e a exportação do Núcleo foram
removidos. O cadastro não é editado na tela: a correção é feita na origem e
chega pela próxima carga.

> **Próxima importação: base de 18 tabelas.** Decidida em 04/12/2026: um só
> pacote com as 18 tabelas da base construída a partir da documentação do
> SIARH, adaptado ao núcleo por um de-para versionado e conferido por um
> cruzamento interno antes de gravar. Tudo está em
> [Importação única da base de 18 tabelas](#importação-única-da-base-de-18-tabelas).
> Isso só vale depois da spec da importação (fatia 13 da spec 002) e da
> emenda 2.0.0 da constituição, que traz o campo de origem dos atos, a
> normalização de formato e os valores calculados recebidos. Até lá, a carga
> continua no pacote de 6 tabelas descrito nas seções seguintes, que recusa
> os arquivos da base como vêm.

> Arquivos reais ficam **somente** em `dados-reais/` (ignorada pelo Git);
> nunca os anexe a issues, commits ou mensagens. Os modelos em
> [`referencias/modelos-importacao/`](../referencias/modelos-importacao/) têm
> só dados fictícios, um CSV e um XLSX por tabela (regenere com
> `npm run build` e `node scripts/gerar-modelos-importacao.cjs`).

## Pacote de carga (canal arquivo)

Um pacote traz de 1 a 6 tabelas: `pessoa`, `matricula`, `vinculo`,
`dependente`, `historico_funcional` e `historico_financeiro`. Formas aceitas:

- **XLSX com uma aba por tabela**, cada aba com o nome da tabela;
- **ZIP com um arquivo por tabela**, nomeado pela tabela (`pessoa.csv`,
  `vinculo.xlsx`…); vale o nome do arquivo, mesmo dentro de pasta (o mesmo
  nome duas vezes recusa o pacote), e arquivos ocultos e `__MACOSX/` são
  ignorados;
- **um CSV ou XLSX de uma única tabela**, informada no envio (no XLSX, a
  primeira aba ou a escolhida).

As tabelas são aplicadas sempre na ordem acima, qualquer que seja a ordem de
envio. O pacote inteiro é validado antes de gravar, e a gravação é tudo ou
nada.

### Formato

- **CSV** em UTF-8 (com ou sem BOM), separador `;` ou `,` detectado no
  cabeçalho, aspas no padrão RFC 4180.
- **Cabeçalho** na primeira linha, com os nomes lógicos do dicionário
  (maiúsculas e minúsculas tanto faz). Não há sinônimos. Linhas vazias são
  ignoradas: no CSV, a linha sem nenhum caractere; no XLSX, a linha só com
  células vazias. Uma linha de CSV só com separadores (`;;;`) não é vazia.
- **Limites:** 64 MB por arquivo, 500 mil linhas por tabela e 256 MB
  descompactados no XLSX ou no ZIP.

| Tipo | Formato no arquivo |
| --- | --- |
| DATA | `AAAA-MM-DD` (no XLSX, célula de data também serve) |
| HORA | `HH:MM` (no XLSX, célula de hora também serve) |
| INTEIRO | só dígitos |
| Valor | ponto decimal e duas casas (`1234.50`); no XLSX, célula numérica com até 2 casas |
| CPF | 11 dígitos, sem pontuação, com dígitos verificadores válidos |
| Vazio | célula vazia (nunca `0`, `-` ou `NULL` como texto) |

O pacote inteiro é **recusado**, sem gravar nada, quando há coluna
desconhecida ou repetida no cabeçalho, aba ou arquivo com nome fora da lista,
tabela repetida, arquivo vazio, XML, CSV fora de UTF-8 ou limite excedido.
Coluna opcional ausente do cabeçalho vale vazio em todas as linhas; coluna
obrigatória ausente faz todas as linhas serem rejeitadas.

### Colunas

Obrigatórias em **negrito**.

| Tabela | Colunas | Chave |
| --- | --- | --- |
| `pessoa` | **cpf**, **nome**, **data_nascimento**, sexo (`F`/`M`), estado_civil, nacionalidade, naturalidade, nome_mae, nome_pai, rg_numero, rg_orgao_emissor, rg_data_expedicao, titulo_eleitor, titulo_zona, titulo_secao, ctps_numero, ctps_serie, pis_pasep, habilitacao, end_logradouro, end_numero, end_bairro, end_cidade, end_uf, end_cep, forma_pagamento, banco, agencia, conta_corrente, sindicato | cpf |
| `matricula` | **matricula**, **cpf**, matricula_2 | matricula |
| `vinculo` | **matricula**, **numero_vinculo**, **situacao**, categoria, **regime_juridico**, tipo_vinculo, motivo, data_nomeacao, data_posse, data_exercicio, **data_admissao**, data_desligamento, **cargo_codigo**, **cargo_descricao**, cargo_cbo, classe, nivel, referencia, codigo_orgao, orgao, orgao_vinculacao, setor_sigla, setor, unidade_exercicio, turno, jornada_semanal, horario_inicio, horario_fim, vinculo_anterior, vinculo_posterior | matricula + numero_vinculo |
| `dependente` | **cpf_titular**, **seq**, **nome**, cpf_dependente, **parentesco**, **data_nascimento** | cpf_titular + seq |
| `historico_funcional` | **id**, **matricula**, **numero_vinculo**, **tipo**, **data_inicio**, data_fim, dias, descricao, codigo_ocorrencia, portaria, aquisitivo_inicio, aquisitivo_fim, situacao, terco_constitucional, evento_setor, evento_cargo, evento_referencia, evento_jornada_semanal, observacao | id |
| `historico_financeiro` | **id**, **matricula**, **numero_vinculo**, **tipo**, **data_inicio**, data_fim, referencia, vigencia_tabela, codigo, simbolo, descricao, **valor**, observacao | id |

- `tipo` do histórico funcional: `LICENCA_PREMIO`, `LICENCA_SAUDE`,
  `LICENCA_SEM_REMUNERACAO`, `LICENCA_CAPACITACAO`, `LICENCA_OUTRA`,
  `INCORPORACAO_PUBLICA`, `INCORPORACAO_PRIVADA`,
  `INCORPORACAO_LICENCA_PREMIO`, `FERIAS`, `FALTA`, `ABONO`, `PROMOCAO`,
  `PROGRESSAO`, `EVENTO`, `REGISTRO_GERAL` e `OBSERVACAO`. Período aquisitivo,
  `situacao` (`GOZADAS`, `PARCIAL`, `PROGRAMADA`) e `terco_constitucional`
  (`S`/`N`) só valem para `FERIAS`; os campos `evento_*` só valem para
  `EVENTO`.
- `tipo` do histórico financeiro: `SALARIO`, `COMISSAO` ou `VANTAGEM`; `valor`
  não pode ser negativo. Vigente é o registro com `data_fim` vazia.
- Datas finais não podem ser anteriores às iniciais (inclusive desligamento
  antes da admissão). O CPF do dependente não pode ser o do titular.
- O `id` dos históricos é o identificador do registro na origem: a mesma
  linha enviada de novo altera o registro, não cria outro.
- Dados sensíveis são gravados cifrados: CPF, nome da mãe e do pai, números
  de RG, título de eleitor, CTPS, PIS/PASEP e habilitação, logradouro,
  número e CEP, agência e conta, nome e CPF do dependente, e descrição e
  observação do histórico funcional. O CPF da pessoa e o do dependente têm
  também um HMAC para busca e unicidade.

## Validação, ocorrências e gravação

O SisDoc não corrige, completa nem deduz dado: o que não se encaixa é
rejeitado com o motivo, e a correção acontece na origem. Na importação da
base de 18 tabelas, só o formato pode ser normalizado, sempre com aviso e
com o valor original registrado (DI-4; ver
[cruzamento interno](#cruzamento-interno)).

Cada linha é comparada com o banco pela chave da tabela e vira **incluir**,
**alterar** (a origem prevalece), **inalterada** ou uma ocorrência. As
ocorrências ficam em `importacao.carga_ocorrencia`, com a tabela, a posição
(linha do arquivo, com o cabeçalho como linha 1 e sem contar linhas em
branco, ou item da API) e o motivo, nunca com CPF ou outro dado pessoal em
claro.

| Ocorrência | Efeito | Exemplos |
| --- | --- | --- |
| `rejeitada` | linha não gravada | campo obrigatório vazio, CPF inválido, tipo fora da lista, data final antes da inicial, chave repetida no pacote, matrícula sem pessoa, vínculo sem matrícula, histórico sem vínculo |
| `divergente` | linha não gravada; conferir na origem | matrícula que já pertence a outra pessoa, `id` de histórico que já pertence a outro vínculo, registro alterado por arquivo depois do último pull |
| `removida` | nada é apagado; só conferência | registro ausente de uma carga completa; pessoa marcada como removida pela API |

Referências entre tabelas valem dentro do pacote e no banco: uma matrícula
pode apontar para uma pessoa enviada no mesmo pacote ou já existente. Se uma
pessoa nova for rejeitada, as matrículas, vínculos, dependentes e históricos
que dependem dela também são.

**Modos:**

- `incremental` (padrão): inclui e altera; o que não está no pacote não é
  tocado.
- `completa`: além disso, registros do banco ausentes das tabelas enviadas
  viram ocorrência `removida` para conferência. Nada é apagado.

**Relatório da validação:** por tabela, linhas, a incluir, a alterar,
inalteradas, rejeitadas e divergentes, e as ocorrências (até mil na
resposta; todas ficam registradas na carga gravada).

**Gravação:** cada gravação vira uma carga em `importacao.carga` (canal
`arquivo` ou `api`, modo, responsável, SHA-256 do pacote, contagens e
situação). Pacote sem nada a incluir ou alterar não grava carga. Para cada
registro incluído ou alterado, `importacao.carga_alteracao` guarda a chave e,
quando alterado, a imagem anterior cifrada; cada registro do núcleo aponta a
última carga que o gravou (`carga_id`).

- **Exclusão mútua:** um bloqueio consultivo impede duas cargas (arquivo,
  pull ou desfazer) gravando ao mesmo tempo; a segunda espera a primeira.
- **Não destrutivo:** documentos emitidos mantêm seu snapshot; carga nenhuma
  apaga registro que não incluiu.

## Desfazer uma carga

Uma carga `gravada` pode ser desfeita: os registros que ela incluiu são
removidos e os que alterou voltam à imagem anterior. A carga fica como
`desfeita`, com a data. O desfazer é recusado quando:

- uma carga posterior, ainda gravada, alterou os mesmos registros (desfaça
  antes as mais recentes);
- há documentos ou outros registros que dependem de dados incluídos pela
  carga.

Depois disso, corrija por nova carga. Desfazer é auditado (`carga_desfeita`).
Desfazer uma carga do pull não volta o cursor da API: os dados desfeitos só
voltam com um pull completo ou quando mudarem de novo na origem.

## Importação pela tela

**Administração → Importação**, aba **Importar**:

1. Escolha o arquivo (CSV, XLSX ou ZIP). Para um CSV, ou um XLSX de uma única
   tabela, informe a tabela; no XLSX de uma tabela, **Consultar abas do
   arquivo** permite escolher a aba (padrão: a primeira).
2. Marque **Carga completa** só quando o pacote trouxer tudo da origem.
3. **Validar pacote** mostra o relatório; nada é gravado.
4. **Gravar carga** só fica disponível depois de validar o mesmo arquivo com
   as mesmas opções e pede confirmação. Trocar arquivo, tabela, aba ou modo
   exige validar de novo.

A aba **Cargas** lista as cargas (arquivo e pull) com canal, modo, situação e
responsável; **Ocorrências** mostra as ocorrências registradas (até 5 mil) e
**Desfazer** aparece quando a carga ainda pode ser desfeita. Validação,
gravação, consulta da lista e desfazer são auditados.

## Importação pela linha de comando

Com a mesma configuração da aplicação (caminho padrão ou `SISDOC_CONFIG`) e o
código compilado:

```sh
npm run importacao -- --arquivo dados-reais/pacote.xlsx --usuario <matrícula admin>                 # valida
npm run importacao -- --arquivo dados-reais/pacote.xlsx --usuario <matrícula admin> --commit        # grava
npm run importacao -- --arquivo dados-reais/vinculo.csv --tabela vinculo --usuario <matrícula admin>
npm run importacao -- --desfazer <id da carga> --usuario <matrícula admin>
```

- `--usuario`: matrícula de administrador ativo, registrada na carga.
- `--tabela` para um arquivo de uma tabela; `--aba` escolhe a aba de um XLSX
  de uma tabela; `--completa` usa o modo completo.
- Sem `--commit`, só valida. Com `--commit`, valida e grava na mesma
  execução, sem a etapa de confirmação da tela.
- O terminal mostra as contagens e até 50 ocorrências;
  `--relatorio <arquivo.json>` grava o relatório (até mil ocorrências). Não
  grave o relatório dentro do repositório.
- `npm run importacao -- --ajuda` mostra as opções.

## Pull da API externa (canal api)

O SisDoc busca na API externa, só para leitura, o que mudou desde o último
pull bem-sucedido e grava pela mesma importação, como carga de canal `api`.
Enquanto a API real não existir, o contrato é atendido pela API simulada dos
testes; exemplo fictício em
[`referencias/api-simulada/`](../referencias/api-simulada/).

### Contrato esperado

```http
GET {url}/v1/pessoas?alterado_desde={cursor}&limite={n}
Authorization: Bearer {token}
```

- Sem `alterado_desde`, a busca é completa. A resposta traz `itens`,
  `proximo_cursor` (repete-se com ele até vir `null`) e `cursor_final`
  (guardado como cursor do próximo pull).
- Cada item é o pacote de uma pessoa: `pessoa`, `matriculas[]` (com
  `vinculos[]` e, em cada vínculo, `historico_funcional[]` e
  `historico_financeiro[]`), `dependentes[]` e `removido`. As colunas são as
  mesmas do layout de arquivo.
- Campo desconhecido rejeita o item ou a linha com motivo, sem mapeamento.
  `removido: true` vira ocorrência `removida`; nada é apagado.

### Configuração

Bloco `sincronizacao` em `aplicacao.json`. URL e token ficam fora do Git, e
mudanças só valem depois de reiniciar o serviço. Sem o bloco, o pull fica
desativado e a importação funciona só por arquivo.

| Campo | Padrão | Faixa e observação |
| --- | --- | --- |
| `url` | obrigatório | `http`/`https` (use HTTPS), sem usuário, senha, parâmetros ou fragmento |
| `credencialArquivo` | — | caminho absoluto, fora do repositório, do token Bearer (8 a 4096 caracteres ASCII visíveis) |
| `intervaloMinutos` | 720 (12 h) | 5 a 10080; ignorado se houver `horarios` |
| `horarios` | — | lista `HH:MM` na hora local do servidor, ex.: `["06:00","18:00"]` |
| `limitePagina` | 50 | 1 a 50 |
| `timeoutMs` | 10000 | 100 a 60000, por requisição |
| `pausaDisjuntorMinutos` | 15 | 1 a 1440 |
| `esperaRepeticaoMs` | 1000 | 10 a 60000; espera inicial entre repetições (dobra a cada uma) |

Campo fora da tabela torna a configuração inválida e impede o serviço de
subir. `SISDOC_SINCRONIZACAO_AGENDADA=desligado` desativa a execução
automática; o pull manual continua disponível.

### Comportamento

- **Agenda:** pull incremental no intervalo ou nos horários configurados. Na
  primeira subida com o bloco configurado, o primeiro pull automático fica
  para um intervalo depois (ou para o próximo horário fixo); faça o primeiro
  pela tela. Se o serviço estava parado na hora prevista, há um único pull
  de recuperação ao subir.
- **Primeiro pull:** sem cursor guardado, é executado como completo.
- **Manual:** o administrador dispara um pull incremental ou completo a
  qualquer momento (`POST /api/v1/admin/sincronizacoes` com
  `{ "tipo": "incremental" | "completa" }`); ele roda em segundo plano.
- **Resultado:** pull sem mudanças e sem ocorrências não grava carga, só
  atualiza a situação. Com mudanças ou ocorrências, grava uma carga `api`,
  com relatório e desfazer, como as de arquivo. O pull completo também marca
  como `removida` o que existe no banco e não veio da API.
- **Proteção do arquivo:** registro gravado por carga de arquivo concluída
  depois do último pull bem-sucedido não é sobrescrito pelo pull; a diferença
  vira ocorrência `divergente`.
- **Repetições:** até 3 para falha de rede, tempo limite, 5xx e 429 (respeita
  `Retry-After` de até 60 s). 401/403, resposta fora do contrato e página
  maior que 10 MB não se repetem.
- **Disjuntor:** 5 falhas seguidas suspendem o pull por
  `pausaDisjuntorMinutos`; o pull manual recebe 409 com o horário de
  liberação. Depois da pausa, uma nova falha suspende de novo; um sucesso zera
  a contagem.
- **Situação** (`GET /api/v1/sincronizacao/situacao`, todos os perfis): último
  pull concluído, última tentativa, próximo previsto, resultado, falhas
  seguidas e suspensão, guardados em `importacao.pull_estado`. Quando nenhum
  pull foi concluído, o último sucesso passa de duas vezes o período ou o
  pull está suspenso, todas as telas mostram um aviso de dados possivelmente
  desatualizados, sem bloquear o trabalho.
- Pedido, conclusão e falha do pull são auditados (`pull_solicitado`,
  `pull_concluido`, `pull_falhou`), sem dados pessoais.

## Idade dos dados nos documentos

A pré-conferência da DOF usa a data da última carga que gravou o vínculo:
sem carga registrada, com data futura ou com mais de 24 horas, ela gera um
aviso, não um bloqueio. Como pull sem mudanças não grava carga, um vínculo
que não muda na origem há mais de 24 horas também recebe esse aviso.

## O que a origem precisa fornecer

### Para a carga atual (pacote de 6 tabelas)

- **Obrigatório:** por pessoa, CPF válido, nome e nascimento; por matrícula,
  o CPF da pessoa; por vínculo, número do vínculo, situação, regime jurídico,
  admissão e cargo (código e descrição); nos históricos, um `id` estável por
  registro, o vínculo, o tipo, a data inicial e, no financeiro, o valor.
- **Para a DOF:** sem nome da mãe, referência ou órgão do vínculo (vindos
  da origem ou de ajuste feito na própria declaração), a pré-conferência da
  DOF fica bloqueada.
- **Para documentos completos:** filiação, documentos, setor do vínculo e
  os históricos de licenças, faltas, incorporações,
  férias, salários, comissões e vantagens com início e fim.
- **Na API:** cursor incremental estável, paginação até 50 itens e indicação
  de pessoas removidas.

### Para a base de 18 tabelas

Pedidos à origem que continuam abertos depois das decisões de 04/12/2026
([DADOS_SISDOC.md](DADOS_SISDOC.md#6-pendências)):

- **Código fixo por registro** em todas as tabelas, sobretudo na futura API
  do SIARH. Hoje `historico_vinculo`, `historico_cargo`,
  `afastamento_licenca` e `capacitacao_titulacao` não têm `id`, e o
  importador usa chave natural composta (padrão adotado, a confirmar).
- **Confirmação da matrícula:** num servidor com dois vínculos, conferir no
  SIARH real que o `NÚMERO` da matrícula `NÚMERO-N` da Produção é o
  `numfunc` (DI-3). Pedir também `numfunc` sempre preenchido: a planilha
  indica 96% na origem, e vínculo sem `numfunc` é rejeitado.
- **Manifesto do pacote:** data de corte, versão do layout e, por arquivo,
  número de linhas e SHA-256. Também que o LEIA-ME diga o fim de linha.
- **Dependentes** e a chave deles (`numfunc` + `numvinc` ou CPF do titular).
- **Referência, nível, padrão e classe:** o que compõe "referência/padrão" e
  "Classe" nos documentos.

## Importação única da base de 18 tabelas

Decidida pelo responsável em 04/12/2026: decisões DI-1 a DI-11, em
[DADOS_SISDOC.md](DADOS_SISDOC.md#6-pendências). As DI resolvem as
perguntas Q1, Q2, Q5, Q6, Q10, Q11, Q12, Q16 e Q17. Q3, Q7, Q8 (tamanho),
Q9, Q13, Q14 e Q15 seguem padrões adotados, a confirmar. Q4 continua aberta
(P9). A base de 18 tabelas foi construída a partir da documentação extraída
do SIARH e é o contrato do futuro banco e da futura API do SIARH.

- **Um só pacote** com as 18 tabelas (DI-1). Todas entram.
- **Adaptado ao núcleo**, não espelhado: um de-para versionado, campo a
  campo, numa tabela de correspondência aprovada. Onde o núcleo não tem
  destino, ele é ampliado (DI-2).
- **Cruzamento interno** antes de gravar: formato, chaves, integridade e
  coerência entre as tabelas e recálculo dos valores que vêm prontos.
- **O erro não derruba o pacote:** a linha com erro e o que depende dela não
  entram, com a causa raiz no relatório; o resto é gravado (DI-4).

**Padrões adotados, a confirmar pelo responsável.** Valem nesta seção até a
confirmação, e cada regra que depende deles leva a marca "padrão, a
confirmar":

- CPF é a chave única da pessoa; `cod_pessoa` é guardado e cruzado com o CPF
  (quadro de chaves, K4, K5, K8, K9).
- Históricos sem `id` usam chave natural composta (quadro de chaves).
- Tamanhos de `nivel`, `referencia` e `situacao` ampliados no núcleo (G13).
- Regime jurídico e tipo de vínculo derivados de `cod_vinculo` por tabela
  de correspondência (de-para de `vinculo`, X5).
- Tipos de afastamento e situação das férias por tabela de correspondência
  aprovada pela área, sem suposição (X3, X4; também X6).
- A base fictícia não é referência numérica para cálculo (N37).

O que não é decisão nem padrão está marcado como proposta para a spec ou
como pendência (P1 a P16).

**Situação:** proposta para a spec da importação (a criar com
`/speckit-specify` a partir desta seção; fatia 13 da spec 002). Nada aqui
está implementado e **nenhuma regra está ativa**. A constituição exige
testar cada regra contra amostra real antes de ativá-la; a
[base fictícia](BASE_FICTICIA.md) não substitui esse teste. As decisões
pedem a emenda 2.0.0 da [constituição](../.specify/memory/constitution.md)
(princípios I, II, III e VI). O contrato do banco
([data-model.md](../specs/000-baseline/data-model.md)) só muda junto com a
implementação.

O caminho de um pacote:

1. O pacote chega pela tela ou pela API e é conferido inteiro (regras P).
2. As tabelas são lidas na ordem de dependência e passam pelo cruzamento
   interno, etapas (a) a (f).
3. O que passou é comparado com o banco: incluir, alterar, inalterada,
   divergente ou removida.
4. O relatório mostra tudo, sem gravar nada.
5. A gravação roda em segundo plano, em lotes, só com o que passou.

### Formato da base de 18 tabelas

- **ZIP com um CSV por tabela.** Nomes reconhecidos: `<tabela>.csv` para as
  17 tabelas não financeiras (`pessoa.csv`, `vinculo.csv`…) e
  `lancamento_financeiro_<aaaa>.csv` para cada ano do financeiro. Vale o
  nome do arquivo, mesmo dentro de pasta. Arquivos ocultos e `__MACOSX/` são
  ignorados.
- **Completo:** as 18 tabelas (DI-1): as 17 não financeiras e o
  financeiro. **Proposta para a spec, a confirmar (P16):** aceitar pacote
  com só parte dos anos do financeiro (pelo menos um), e o ano que não veio
  não é comparado com o banco. A DI-6 não prevê essa exceção.
- **Manifesto** (proposta, a pedir à origem): `manifesto.csv` com a versão
  do layout, a data de corte e, por arquivo, linhas e SHA-256. Sem
  manifesto, a data de corte é informada no envio.
- **CSV** em UTF-8 (com ou sem BOM), separador `;`, fim de linha LF ou CRLF,
  primeira linha com os nomes dos campos na ordem do
  [dicionário](DADOS_SISDOC.md#5-dicionário-da-base-de-alimentação-18-tabelas),
  aspas opcionais no padrão RFC 4180 (a base limpa põe aspas em todo texto;
  a suja, em nenhum).
- **Valores:** datas `aaaa-mm-dd`; decimais com ponto, sem separador de
  milhar (`1234.56`); sim/não como `SIM` e `NÃO`; vazio = sem informação.
- **Data de corte:** parâmetro da carga, nunca constante (31/12/2025 na
  base fictícia).
- **Volume:** a base fictícia limpa (100 mil servidores) tem 1,5 GB, 19,8
  milhões de lançamentos (cerca de 4 milhões e 170 MB por ano), 4,7 milhões
  de notas de fator e 1,1 milhão de férias. Os limites atuais (500 mil
  linhas e 64 MB por tabela, 256 MB descompactados, gravação tudo ou nada)
  não comportam isso. A spec fixa os novos (DI-8).

**Regras do pacote** (o pacote é recusado inteiro, sem gravar nada):

| # | Condição |
| --- | --- |
| P1 | Arquivo com nome fora da lista |
| P2 | Falta tabela não financeira, ou não há nenhum ano do financeiro (com financeiro parcial só se a P16 for aceita) |
| P3 | Mesma tabela, ou mesmo ano, duas vezes |
| P4 | Arquivo vazio, sem cabeçalho ou fora de UTF-8 |
| P5 | Linhas ou SHA-256 diferentes do manifesto |
| G1 | Coluna do dicionário ausente do cabeçalho |

### Canal: tela e API, em segundo plano (DI-8)

- **Tela Dados › Importar** (fatia 13 da spec 002): o administrador envia o
  ZIP, acompanha o progresso por tabela e por lote e pode fechar a tela. O
  relatório fica na carga.
- **Futura API do SIARH:** entra pelo mesmo caminho, com o mesmo contrato
  das 18 tabelas (mesmos nomes de tabela e de campo), como carga do canal
  `api`. O contrato atual do pull
  ([api-pull.md](../specs/000-baseline/contracts/api-pull.md), um pacote por
  pessoa com 6 tabelas) será substituído na spec.
- **Segundo plano e lotes:** leitura em fluxo; o financeiro, um ano por vez.
  Só os conjuntos de chaves ficam na memória (na base limpa, 100 mil
  pessoas, 108 mil vínculos e 944.589 avaliações). O servidor também roda a
  Produção.
- Continuam a exclusão mútua entre cargas, a auditoria e o desfazer.

### Ordem de carga

A validação lê todas as tabelas antes de gravar qualquer uma. A gravação
segue a mesma ordem.

| Passo | Tabelas | Por quê |
| ---: | --- | --- |
| 1 | `evento`, `fator_avaliacao` | Catálogos, sem dependência |
| 2 | `pessoa` | Raiz do cadastro |
| 3 | `vinculo` | Gera a matrícula (`numfunc`) e o vínculo (`numfunc` + `numvinc`); todas as demais tabelas ligam pela matrícula do SIARH |
| 4 | `documento_digitalizado` | Os atos e a capacitação apontam para o documento |
| 5 | `historico_vinculo` | Manda no histórico funcional (DI-10) |
| 6 | `historico_cargo`, `ferias`, `afastamento_licenca` | Dependem só do vínculo |
| 7 | `ato_funcional` | Liga-se ao fato de `historico_vinculo` ou `afastamento_licenca` e ao documento |
| 8 | `estagio_probatorio` | O recálculo de `dias_suspensos` usa os afastamentos |
| 9 | `capacitacao_titulacao`, `comissao_desenvolvimento` | Dependem do vínculo e do documento |
| 10 | `avaliacao`, depois `avaliacao_fator` | O fator depende da avaliação e do catálogo |
| 11 | `progressao`, `promocao` | Cruzam com `historico_vinculo`, `historico_cargo` e as avaliações |
| 12 | `lancamento_financeiro` | Um ano por vez, em fluxo |

Em relação à ordem do relatório de 04/12/2026, os atos e o estágio passam
para depois dos fatos de que dependem.

### De-para para o núcleo (DI-2)

Resumo por tabela. O detalhe campo a campo, com a coluna proposta para cada
campo sem destino, está no
[dicionário](DADOS_SISDOC.md#5-dicionário-da-base-de-alimentação-18-tabelas).
Nomes de coluna e de tabela novos são proposta, a fixar na spec.

| Tabela da base | Destino no núcleo | Como |
| --- | --- | --- |
| `pessoa` | `pessoa` | Renomeações (`endereco_*` → `end_*`, `rg_data_emissao` → `rg_data_expedicao`); 9 colunas novas, entre elas `cod_pessoa`, guardado e cruzado com o CPF |
| `vinculo` | `matricula` e `vinculo` | `matricula` = `numfunc`, `numero_vinculo` = `numvinc`, matrícula do SIARH em `matricula_2` e buscável (DI-3; onde guardá-la para quem tem dois vínculos é a pendência P2). Cargo do vínculo = cargo efetivo (DI-9). Regime jurídico e tipo de vínculo por correspondência de `cod_vinculo` (padrão, a confirmar). 18 colunas novas |
| `historico_vinculo` | `historico_funcional` | `tipo` por correspondência de `tipo_mudanca`. É a fonte dos fatos (DI-10). Em efetivos e estabilizados (`cod_vinculo` 1 e 2), a nomeação e a exoneração em comissão viram também um período `COMISSAO` em `historico_financeiro` (DI-9). 3 colunas novas |
| `historico_cargo` | `historico_financeiro` (`SALARIO`) | A classe do período aberto vai para `vinculo.classe`. 11 colunas novas (cargo, padrão, tabela, lotação, secretaria…). No comissionado puro (`cod_vinculo` 4), que não tem nomeação em `historico_vinculo`, o período `COMISSAO` sai dos próprios períodos (tabela `TAB-CC`) (proposta, a fixar na spec) |
| `ferias` | `historico_funcional` (`FERIAS`) | `status` → `situacao` por correspondência aprovada |
| `afastamento_licenca` | `historico_funcional` (`LICENCA_*`) | `tipo` por correspondência aprovada; 3 colunas novas (`conta_efetivo_exercicio`, `suspende_estagio`, `ato_data`) |
| `ato_funcional` | tabela nova de atos | Com a origem do registro (DI-7), ligada ao fato e ao documento. Não gera linha no histórico |
| `documento_digitalizado` | tabela nova de referências de dossiê | Caminho, página, tipo, situação e conferência do OCR, sem a imagem (DI-7). `texto_ocr` pendente (recomendação: não importar) |
| `evento` | catálogo novo de eventos | Código, nome e tipo. As marcações `base_ipam`, `base_inss`, `usar_em_dof` e `usar_em_dtc` são mantidas no SisDoc pela área (DI-11) |
| `lancamento_financeiro` | tabela nova de lançamentos | Por vínculo, ano, mês, tipo de folha e evento |
| 8 tabelas de avaliação e carreira | módulo novo de avaliação e carreira | Uma tabela para cada; valores calculados gravados como recebidos e conferidos (DI-5). Progressão e promoção não geram linha no histórico: o fato vem de `historico_vinculo` (DI-10) |

**Nenhum fato contado duas vezes (DI-10).** Só `historico_vinculo`,
`ferias` e `afastamento_licenca` geram linhas no histórico funcional. Atos,
progressões e promoções ficam nas próprias tabelas e são cruzados com o
histórico (C7 e C8).

**Chave de cada tabela.** Onde a base não traz `id`, vale a chave natural
composta (padrão adotado, a confirmar). Nos históricos do núcleo, a chave de
carga passa a ser a tabela do pacote mais o `id` ou a chave natural. Isso
também resolve a colisão entre `ferias.movi_id` e `ato_funcional.id_ato`
(os 535.418 `id_ato` coincidem com `movi_id`).

| Tabela | Chave | Repetições na base limpa |
| --- | --- | ---: |
| `pessoa` | `cpf` (`cod_pessoa` cruzado com ele) (padrão, a confirmar) | 0 |
| `vinculo` | `matricula` do SIARH; também `numfunc` + `numvinc` e `id_funcionario` (K24) | 0 |
| `historico_vinculo` | `matricula` + `data_movimento` + `tipo_mudanca` (natural) | 0 |
| `historico_cargo` | `matricula` + `data_inicio` (natural) | 0 |
| `ferias` | `movi_id` | 0 |
| `afastamento_licenca` | `matricula` + `tipo_afastamento` + `data_inicio` + `data_fim` + `ato_numero` (natural; sem `data_fim` e `ato_numero` repete 7 vezes) | 0 |
| `ato_funcional` | `id_ato` | 0 |
| `documento_digitalizado` | `id_documento`; também `matricula` + `pagina` (K25) | 0 |
| `evento`, `fator_avaliacao` | `cod_evento`, `cod_fator` | 0 |
| `lancamento_financeiro` | `matricula` + `ano` + `mes` + `tipo_folha` + `cod_evento` | 0 |
| `estagio_probatorio` | `matricula` | 0 |
| `avaliacao` | `id_avaliacao` | 0 |
| `avaliacao_fator` | `id_avaliacao` + `fator` | 0 |
| `progressao`, `promocao` | `matricula` + `data_processamento` | 0 |
| `capacitacao_titulacao` | todos os campos, menos `id_documento` (natural; com matrícula, tipo, título e data repete 1 vez) | 0 |
| `comissao_desenvolvimento` | `matricula_membro` + `mandato_inicio` | 0 |

Com chave natural, mudar na origem um campo da chave faz a linha antiga
virar `removida` e a nova entrar como inclusão. Por isso o pedido de `id`
estável na API continua (P6). O risco é concreto no afastamento: o
`ato_numero` está vazio em 39.550 de 132.145 linhas da base limpa e é
preenchido depois, quando o ato sai. Nesse momento a chave muda, e o mesmo
afastamento apareceria duas vezes no histórico (contra a DI-10) se a
inclusão fosse gravada sem conferência. Até haver `id` estável, a spec
precisa tratar esse caso, ou trocar o desempate por um campo que não seja
preenchido depois.

<a id="validação-recomendada-para-a-base-de-18-tabelas"></a>

### Cruzamento interno

Seis etapas, na ordem: (a) cada linha; (b) chaves e duplicidade; (c)
integridade entre tabelas; (d) coerência entre tabelas; (e) recálculo dos
valores que vêm prontos; (f) o que fica para a área. Os códigos G, K e N são
os do teste de 04/12/2026 ([BASE_FICTICIA.md](BASE_FICTICIA.md)); P, C, R e
X são novos. Uma etapa só avalia o que passou pelas anteriores: uma data
inválida não gera também "fim antes do início".

**Efeitos** (as ocorrências ficam em `importacao.carga_ocorrencia`;
`normalizada` e `aviso` são novas):

| Efeito | Ocorrência | O que acontece |
| --- | --- | --- |
| Recusa o pacote | — | Nada é lido nem gravado (regras P e G1) |
| Normaliza e avisa | `normalizada` | A linha entra com o valor no formato do dicionário. A ocorrência guarda o valor original e o normalizado (DI-4) |
| Rejeita a linha e a cascata | `rejeitada` | A linha e tudo que depende dela não entram. Cada linha da cascata aponta a causa raiz |
| Aviso | `aviso` | A linha entra. Fica uma pendência para conferência: divergência entre tabelas, valor recebido diferente do recalculado ou falta de marcação |
| Divergente | `divergente` | Conflito com o banco (já existe): a linha e a cascata não são gravadas |
| Removida | `removida` | Registro do banco cuja chave não aparece em nenhuma linha do pacote; nada é apagado |

Toda ocorrência grava tabela, arquivo, linha (cabeçalho = linha 1), regra,
campo e efeito. Quando é efeito de outra linha, grava também a causa raiz
(tabela, linha e regra).

#### (a) Cada linha: formato, tipo, obrigatório e domínio

As regras de formato valem para **todo campo preenchido**, obrigatório ou
não: na base suja, de 6% a 12% dos erros de data, codificação e espaço
caíram em campos opcionais.

| # | Campo | Condição | Efeito |
| --- | --- | --- | --- |
| G2 | cabeçalho | Coluna fora do dicionário | Aviso; a coluna é ignorada |
| G3 | linha | Número de campos diferente do cabeçalho | Rejeita |
| G4 | linha | Cópia exata de linha anterior, comparando a linha bruta (antes de normalizar) | Rejeita a cópia; a 1ª entra |
| G5 | obrigatório | Vazio depois de tirar os espaços | Rejeita |
| G5a | `pessoa`: `nome_mae`, `naturalidade`, `uf_nascimento`, `rg_*`, `pis_pasep`, `endereco_*` | Vazio (na origem, de 83% a 98% preenchidos) | Rejeita, como G5 (DI-4), até a decisão da pendência P15. Recomendação da análise: aviso, que impede só o documento que usa o campo |
| G6 | data | `dd/mm/aaaa` válida | Normaliza para `aaaa-mm-dd` |
| G7 | data | Formato inválido ou data impossível (30/02, mês 13, dia 00) | Rejeita |
| G8 | decimal | Vírgula decimal, com milhar opcional só em grupos de 3: `^-?\d+,\d{1,2}$` (`123,45`) ou `^-?\d{1,3}(\.\d{3})+,\d{1,2}$` (`1.234,56`) | Normaliza (`123.45`, `1234.56`); o sinal segue para as regras de domínio (N13, N36). Qualquer outro formato com vírgula rejeita |
| G9 | decimal, inteiro | Não numérico | Rejeita |
| G10 | todos | Espaço no início ou no fim | Normaliza |
| G11a | texto | Codificação quebrada (por exemplo `NÃ` + caractere de controle U+0083 → `NÃO`) que, relida como latin1 → UTF-8 de forma estrita, dá texto válido sem caractere de controle e sem padrão de mojibake | Normaliza |
| G11b | texto | Avaliada **depois** da tentativa de G11a: a releitura estrita falha, ou o resultado ainda tem caractere de controle ou padrão de mojibake (`â€”`, dupla codificação) | Rejeita |
| G12 | sim/não | Fora de `SIM` e `NÃO` | Rejeita |
| G13 | todos | Maior que o tamanho da coluna no núcleo (com `nivel`, `referencia` e `situacao` ampliados: padrão, a confirmar) | Rejeita |
| N1 | `pessoa` | Nascimento depois da data de corte | Rejeita |
| N2 | `pessoa` | UF fora das 27 (`uf_nascimento`, `rg_uf`, `ctps_uf`, `endereco_uf`) | Rejeita |
| N3 | `pessoa` | CEP sem 8 dígitos (não completar CEP de 7) | Aviso |
| N4 | `pessoa` | PIS/PASEP com DV inválido | Aviso |
| N5 | `pessoa` | Sexo fora de `F`/`M` | Rejeita |
| N6 | `vinculo` | Demissão antes da admissão | Rejeita |
| N7 | `vinculo` | `demitido = SIM` sem data de demissão | Rejeita |
| N8 | `vinculo` | `demitido = NÃO` com data de demissão | Aviso |
| N9 | `vinculo` | Demissão depois da data de corte | Aviso |
| N10 | `vinculo` | `comissionado = SIM` sem cargo em comissão | Rejeita |
| N11 | `vinculo`, `historico_cargo` | `letra_padrao` fora de A a J | Rejeita |
| N12 | `vinculo` | `horas_semanais` fora de 20, 30 e 40 | Rejeita |
| N13 | `vinculo` | Salário negativo | Rejeita |
| N14 | `vinculo` | Salário zero | Aviso |
| N16 | `ferias`, `afastamento_licenca`, `historico_cargo` | Fim antes do início | Rejeita |
| N17 | `ferias` | Fim do aquisitivo antes do início | Rejeita |
| N18 | `comissao_desenvolvimento` | Fim do mandato antes do início | Rejeita |
| N19 | `estagio_probatorio` | `data_fim_prevista` antes do início | Rejeita |
| N21 | `avaliacao` | Nota fora de 0 a 100 | Rejeita |
| N22 | `avaliacao_fator` | Nota fora de 0 a 100 | Rejeita |
| N24 | `progressao` | Padrão fora de A a J | Rejeita |
| N25 | `progressao` | Padrão novo pula mais de uma letra | Rejeita |
| N26 | `progressao` | CONCEDIDA sem avanço de padrão | Aviso |
| N27 | `progressao` | CONCEDIDA com média abaixo de 70 | Rejeita |
| N28 | `promocao` | CONCEDIDA com média abaixo de 70 | Rejeita |
| N29 | `progressao`, `promocao` | Média fora de 0 a 100 | Rejeita |
| N30 | `progressao`, `promocao` | Processamento antes de início do interstício + 3 anos civis | Rejeita |
| N31 | `progressao`, `promocao` | CONCEDIDA sem data de efeito financeiro (vazia nos demais casos é o certo) | Rejeita |
| N32 | `progressao`, `promocao` | Efeito financeiro antes do processamento | Aviso |
| N33 | tabelas com domínio fechado | `resultado`, `status`, `status_ocr`, `origem`, `tipo`, `tipo_folha`, `classe` fora da lista do dicionário | Rejeita |
| N34 | `lancamento_financeiro` | Mês fora de 1 a 12 | Rejeita |
| N35 | `lancamento_financeiro` | Ano diferente do ano do arquivo | Rejeita |
| N36 | `lancamento_financeiro` | Valor negativo (descontos vêm positivos) | Rejeita |
| N38 | `estagio_probatorio` | `dias_suspensos` negativo | Rejeita |

N15 está na etapa (c), porque depende de K8 e K9; N20 e N23, na etapa (e);
N37, na etapa (f), porque depende da marcação da área.

**Normalizados com aviso** (DI-4; só formato, nunca conteúdo; a ocorrência
guarda o valor original): data `dd/mm/aaaa` (G6), decimal com vírgula (G8),
espaços nas pontas (G10), codificação recuperável sem resíduo (G11a), CPF
com máscara (K1), CPF sem os zeros à esquerda quando o DV confere (K2) e
`cod_pessoa` com zero à esquerda (K8a).

**Codificação quebrada.** Na base suja, os 2.401 casos de
`ENCODING_QUEBRADO` voltam ao valor original exato com a releitura latin1 →
UTF-8; nenhum precisou de cp1252. A correção é determinística só quando a
releitura é estrita e não deixa nenhum resíduo do padrão. Todos os 2.401
valores quebrados têm caractere de controle (U+0080 a U+009F) antes da
releitura (`Ã` + U+0083 em 1.300 deles, `Ã` + U+0089 em 776); depois dela,
nenhum. Por isso o caractere de controle só conta **depois** da tentativa
de G11a. O que não passa (mojibake de `—`, `“` e `€`, dupla codificação,
controle que sobra) é rejeitado.

**Rejeitados:** tudo o que não se lê com segurança (G3, G7, G8 fora do
padrão, G9, G11b, G13), obrigatório vazio (G5 e, até a P15, G5a), cópia (G4), valor fora do
domínio (G12, N2, N5, N11, N12, N24, N33, N34) e violação de regra da
própria linha (N1, N6, N7, N10, N13, N16 a N19, N21, N22, N25, N27 a N31,
N35, N36, N38). Campo opcional com valor ilegível também rejeita a linha:
gravar vazio seria mudar o conteúdo. Pelo mesmo motivo, nenhuma regra grava
vazio no lugar de um valor recebido (K16, X4).

#### (b) Chaves e duplicidade

| # | Tabela | Condição | Efeito |
| --- | --- | --- | --- |
| K1 | `pessoa`, `vinculo` | CPF com máscara `999.999.999-99` | Normaliza |
| K2 | `pessoa`, `vinculo` | CPF com menos de 11 dígitos (zeros à esquerda perdidos) | Normaliza, se o DV conferir depois |
| K3 | `pessoa`, `vinculo` | CPF com DV inválido ou 11 dígitos iguais | Rejeita |
| K4 | `pessoa` | Mesmo `cod_pessoa` com CPF diferente (padrão, a confirmar) | Rejeita as duas linhas (não dá para saber qual está errada) |
| K5 | `pessoa` | Mesmo CPF com `cod_pessoa` diferente (padrão, a confirmar) | Rejeita as duas |
| K6 | `vinculo` | Matrícula do SIARH repetida | Rejeita as duas |
| K7 | `vinculo` | Matrícula do SIARH fora do formato de 7 dígitos | Aviso |
| K17 | todas | Chave da tabela (declarada ou natural, quadro acima) repetida em linhas diferentes | Rejeita as duas |
| K19 | `vinculo` | `numfunc` ou `numvinc` vazio (DI-3) | Rejeita |
| K20 | `vinculo` | `numfunc` com mais de um CPF, ou CPF com mais de um `numfunc` (DI-3) | Rejeita as linhas envolvidas |
| K21 | `vinculo` | `numfunc` + `numvinc` repetido (DI-3) | Rejeita as duas |
| K24 | `vinculo` | `id_funcionario` repetido (o dicionário diz "Único") | Rejeita as duas |
| K25 | `documento_digitalizado` | `matricula` + `pagina` repetido (o dicionário diz "Único com matricula") | Rejeita as duas |

G4 vem antes de K17: a cópia exata é rejeitada sozinha e a 1ª linha
continua. Chave inteiramente vazia nunca conta como valor repetido. Na
chave composta, um componente vazio conta como valor (vazio = vazio): dois
afastamentos com a mesma matrícula, tipo, início e fim e os dois sem
`ato_numero` repetem a chave. K24 e K25 dão 0 na base limpa.

#### (c) Integridade entre tabelas

| # | De | Para | Condição | Efeito |
| --- | --- | --- | --- | --- |
| K8 | `vinculo.cod_pessoa` | `pessoa` | Inexistente | Rejeita |
| K8a | `vinculo.cod_pessoa` | `pessoa` | Zero à esquerda (`cod_pessoa` é inteiro) | Normaliza; então K8 passa |
| K9 | `vinculo.(cod_pessoa, cpf)` | `pessoa` | `cod_pessoa` existe, mas o par não (padrão, a confirmar) | Rejeita |
| N15 | `vinculo.cod_pessoa` | `pessoa.data_nascimento` | Idade na admissão fora de 16 a 75 anos; avaliada só depois de K8 e K9 | Aviso |
| K10 | `matricula` das 12 tabelas filhas | `vinculo` | Inexistente | Rejeita, com a causa raiz quando o vínculo foi rejeitado |
| K11 | `avaliacao.avaliador_matricula` | `vinculo` | Inexistente | Aviso |
| K12 | `comissao_desenvolvimento.matricula_membro` | `vinculo` | Inexistente | Rejeita |
| K13 | `avaliacao_fator.id_avaliacao` | `avaliacao` | Inexistente | Rejeita |
| K14 | `avaliacao_fator.fator` | `fator_avaliacao` | Inexistente | Rejeita |
| K15 | `lancamento_financeiro.cod_evento` | `evento` | Inexistente | Rejeita |
| K16 | `ato_funcional.id_documento`, `capacitacao_titulacao.id_documento` | `documento_digitalizado` | Inexistente | Aviso; a linha entra com o `id_documento` como veio, marcado como referência pendente. O valor recebido não é apagado |
| K18 | `pessoa` | `vinculo` | Pessoa sem nenhum vínculo | Aviso |
| K22 | `documento_digitalizado.conferido_por` | `vinculo` | Inexistente | Aviso |
| K23 | códigos de cargo, tipo de vínculo, vacância, secretaria e local | catálogos implícitos | Mesmo código com descrições diferentes, ou local em duas secretarias | Aviso |

**Cascata.** A rejeição desce pelas dependências. Uma linha `divergente`
(conflito com o banco, como matrícula que já pertence a outra pessoa)
também não é gravada e desce do mesmo jeito: os dependentes dela não
entram e apontam a causa raiz (tabela, linha e regra da divergência).

| Linha rejeitada ou divergente | Leva junto |
| --- | --- |
| `pessoa` | Os vínculos dela (pelo par `cod_pessoa`, `cpf`) e tudo o que eles levam |
| `vinculo` | As linhas das 12 tabelas filhas com a matrícula dele (K10) e a comissão em que ele é membro (K12) |
| `avaliacao` | Os 5 fatores dela (K13) |
| `evento`, `fator_avaliacao` | Os lançamentos do evento (K15) e as notas do fator (K14) |

Avaliador, documento e conferente inexistentes não levam nada: viram aviso,
e o valor recebido fica gravado.

No teste de 04/12/2026, 40 erros na matrícula do vínculo da base suja
deixaram 10.186 linhas filhas órfãs, 8.333 delas no financeiro. Esse número
é só o efeito da matrícula alterada. Com "rejeita as duas" (K4, K6), a
cascata também leva os filhos do dono legítimo: na base suja, as 37
matrículas repetidas têm 9.181 linhas filhas, e os 42 vínculos dos 41
`cod_pessoa` repetidos têm 10.174. A cascata real é maior e precisa ser
medida de novo no teste da spec. O relatório mostra cada causa raiz uma vez,
com a contagem da cascata, e não milhares de erros soltos. Quando a origem
corrige a linha raiz, o próximo pacote inclui a cascata.

#### (d) Coerência entre tabelas

Todas geram aviso: a linha entra e a divergência fica para conferência
(DI-10). A coluna da base limpa mostra o que o teste de 04/12/2026 e a
revisão do mesmo dia encontraram (DIV-x em
[BASE_FICTICIA.md](BASE_FICTICIA.md#5-divergências-na-própria-base)).

**Linha que falta porque foi rejeitada.** Como na etapa (e), uma regra C não
marca a falta de uma linha de outra tabela quando essa linha foi rejeitada
ou ficou divergente no mesmo pacote. Exemplos: vínculo ativo sem período
aberto porque o período foi rejeitado (C1), vínculo sem `ADMISSÃO` porque a
linha do histórico foi rejeitada (C4), fato sem ato porque o ato foi
rejeitado (C7), concedida sem linha no histórico (C8). Nesses casos, a
ocorrência, se houver, aponta a causa raiz. Na base suja, só as linhas
rejeitadas por erro injetado incluem 1.050 em `historico_cargo` (172
períodos abertos), 925 em `historico_vinculo` (220 `ADMISSÃO` e 76
`DESLIGAMENTO`), 1.168 em `ato_funcional`, 774 progressões e 58 promoções.

| # | Tabelas | Condição | Base limpa |
| --- | --- | --- | --- |
| C1 | `vinculo` × `historico_cargo` | Vínculo ativo sem exatamente um período aberto; desligado com período aberto; fim do último período diferente de `data_demissao` | 0 |
| C2 | `vinculo` × `historico_cargo` | Período aberto com cargo diferente de `cod_cargo_efetivo`, letra diferente de `letra_padrao`, `tabela` ou `nivel` diferentes dos do vínculo, `cod_unidade` diferente de `cod_local` ou `cod_unidade_pai` diferente de `vinculo.cod_unidade` | 0 |
| C3 | `historico_cargo` | Períodos sobrepostos, com lacuna (o seguinte não começa no dia seguinte ao fim do anterior) ou antes da admissão; 1º período fora da admissão | 0 |
| C4 | `vinculo` × `historico_vinculo` | Sem exatamente uma `ADMISSÃO` na data de admissão; desligado sem exatamente um `DESLIGAMENTO - <mov_vacancia>` na data de demissão; ativo com desligamento; `readaptado = SIM` sem `READAPTAÇÃO`; `cod_vinculo` diferente do vínculo | 0 |
| C5 | `historico_vinculo`, `ato_funcional`, `progressao`, `promocao` × `vinculo` | Movimento, ato ou efeito depois do desligamento | DIV-16 (progressões e promoções) |
| C6 | `vinculo` × `historico_vinculo` (DI-9), só efetivos e estabilizados (`cod_vinculo` 1 e 2) | Vínculo ativo com `comissionado = SIM` sem nomeação em comissão aberta, ou o contrário; `cod_cargo_comissionado` diferente de `cod_cargo_atual`; não comissionado com cargo atual diferente do efetivo; vínculo desligado com nomeação sem exoneração (o período em comissão fica sem fim) | 0; desligados: DIV-21 |
| C6a | `vinculo` × `historico_vinculo`, `historico_cargo`, só comissionados puros (`cod_vinculo` 4) | Ativo com `comissionado` diferente de `SIM` ou com `cod_cargo_comissionado`, `cod_cargo_atual` e `cod_cargo_efetivo` diferentes entre si; desligado com `comissionado = SIM`; nomeação em comissão em `historico_vinculo`; período fora da tabela `TAB-CC` | 0 |
| C7 | `ato_funcional` × `historico_vinculo`, `afastamento_licenca` (DI-10) | Cada ato liga a exatamente um fato por matrícula, data de efeito e assunto: ato sem fato, fato de `historico_vinculo` sem ato, ligação ambígua ou número do ato diferente. O número compara `numero_ato` com o ano da **data de efeito** do ato (não o de `data_ato`): no histórico, `ato_numero` + `ato_ano`; no afastamento, `ato_numero` no formato `NNNN/AAAA`. `afastamento_licenca.ato_data` não é cruzado com `data_ato` (coincide em só 3.133 de 65.044 preenchidos) | 0; ambíguas: DIV-20 |
| C8 | `progressao`, `promocao` × `historico_vinculo` (DI-10) | CONCEDIDA sem a linha `PROGRESSÃO X→Y` ou `PROMOÇÃO CLASSE` na data de efeito, com as mesmas letras ou classes; linha no histórico sem concedida correspondente | 0 |
| C9 | `progressao`, `promocao` × `vinculo`, `historico_cargo` | `letra_padrao` do vínculo diferente do padrão novo da última progressão concedida com efeito até o desligamento (ou até o corte, se ativo); classe do último período diferente da classe nova da última promoção concedida, com o mesmo limite. O que tem efeito depois do desligamento é da C5 | 0 |
| C10 | `progressao`, `promocao` × `vinculo`, `estagio_probatorio` | Vínculo que não é efetivo nem estabilizado; efetivo sem estágio APROVADO com `data_estabilidade` até a `data_processamento`; interstício diferente do processamento da progressão anterior ou do efeito da promoção anterior | 0 nas progressões; promoções: DIV-23 |
| C11 | `ferias` × `vinculo` | Gozo ou aquisitivo antes da admissão; aquisitivo depois do desligamento; fim do gozo depois do desligamento | DIV-13 |
| C12 | `afastamento_licenca` × `vinculo` | Início antes da admissão ou fim depois do desligamento; afastamentos da mesma matrícula sobrepostos | DIV-14 |
| C13 | `estagio_probatorio` × `vinculo`, `historico_vinculo` | Estágio de quem não é ESTATUTÁRIO EFETIVO; efetivo sem estágio; início diferente da admissão; REPROVADO sem desligamento por reprovação, ou o contrário; APROVADO com estabilidade diferente do fim previsto | 0 |
| C14 | `avaliacao` × `vinculo` | Avaliador igual ao avaliado; avaliação de estágio de quem não é efetivo; ciência fora do período do vínculo | DIV-15 |
| C15 | `avaliacao` × `avaliacao_fator` × `fator_avaliacao` | Número de fatores diferente de 5; fator fora do conjunto vigente no ano de referência (só desempenho anual: no estágio não há data da avaliação); decisão da comissão sem divergência, ou o contrário | 0 |
| C16 | `lancamento_financeiro` × `vinculo` | Competência antes do mês da admissão ou depois do mês do desligamento | 0 |
| C17 | todas | Data de fato já ocorrido depois da data de corte (admissão, movimentos, data do ato, publicação e efeito dos atos, ciência, conclusão, emissão do RG, conferência do OCR…). Nas férias que não estão ABERTA, só o início do gozo: o fim pode passar do corte quando o início é até o corte (gozo em curso; 5.269 na base limpa). Podem ser futuras: `fim_contrato`, `data_fim_prevista`, `mandato_fim` e férias ABERTA | DIV-3 a DIV-7, DIV-22, DIV-24 |
| C18 | `ato_funcional` × `documento_digitalizado` | Documento do ato de outra matrícula, ou o mesmo documento ligado a mais de um ato | 0 |

#### (e) Recálculo dos valores que vêm prontos (DI-5)

O SisDoc grava o valor recebido como dado da origem e o recalcula a partir
das tabelas da própria base. Se não bater, gera aviso com o valor esperado e
o recebido; o recebido continua gravado. O recálculo só roda quando as
linhas de entrada passaram nas etapas anteriores; se alguma foi rejeitada, o
aviso diz que o valor não foi recalculado e aponta a causa raiz.

| # | Valor | Fórmula | Base limpa |
| --- | --- | --- | --- |
| R1 | `avaliacao.nota_chefia` | Soma de nota × peso do fator (`fator_avaliacao.peso`) dos 5 fatores, tolerância de 0,01. Na base, todos os pesos são 0,2 | 0 |
| R2 | `avaliacao.nota_final` | Igual à `nota_chefia`, salvo `decisao_comissao` = NOTA REVISTA PELA COMISSÃO (então não é recalculada) | 0 |
| N23 | `avaliacao.divergencia_maior_20` | \|auto − chefia\| / chefia **maior que** 0,20, com a chefia como denominador. Roda em toda linha que passou na etapa (a), inclusive nas rejeitadas em cascata | 0 |
| R3 | `avaliacao.conceito` (só estágio) | Faixa da nota final: INSATISFATÓRIO < 60 ≤ REGULAR < 75 ≤ BOM < 90 ≤ EXCELENTE | 0 |
| N20 | `ferias.qtd_dias` | Contagem inclusiva: fim − início + 1. Como a N23, usa só a própria linha e roda em toda linha que passou na etapa (a), inclusive nas rejeitadas em cascata | 0 |
| R4 | `estagio_probatorio.dias_suspensos` | Soma de (fim − início + 1) dos afastamentos com `suspende_estagio = SIM`, em ordem de início, que começam antes do fim já prorrogado | DIV-12 |
| R5 | `estagio_probatorio.data_fim_prevista` | Início + 3 anos civis + `dias_suspensos` dias. 29/02 + 3 anos = 28/02 quando o ano não é bissexto (os 45 estágios que começam em 29/02 usam 28/02; somar anos com `Date` do JavaScript daria 01/03) | 0 |
| R6 | `progressao.media_avaliacoes` | Média das notas finais das avaliações de desempenho anual com ano de referência maior que o ano do início do interstício e até o ano do processamento, com 2 casas (proposta; fórmula a confirmar) | DIV-8 a DIV-10 |
| R7 | `promocao.media_3_ultimas` | Média das notas finais das 3 últimas avaliações de desempenho anual com ano até o do processamento, com 2 casas (proposta; fórmula a confirmar) | DIV-8 a DIV-10 |

A regra do interstício não é valor calculado, mas usa a mesma convenção de
datas: N30 compara o processamento com início + 3 anos **civis** (40.387
progressões têm exatamente 1.095 dias; `dias < 1.096` as marcaria), com a
mesma regra de 29/02 da R5 (28/02 quando o ano não é bissexto).

Na base fictícia, as médias R6 e R7 **não se reproduzem** pelas avaliações
gravadas: 72.381 progressões e 5.916 promoções diferem, 272 e 24 resultados
se inverteriam, e 15.748 e 1.332 não têm nenhuma avaliação anual. As outras
fórmulas fecham em 100% da base limpa.

#### (f) O que fica para a área

| # | Condição | Efeito |
| --- | --- | --- |
| X1 | Evento novo, sem marcação no SisDoc (DI-11) | Aviso. O evento e os lançamentos entram; a área marca `base_ipam`, `base_inss`, `usar_em_dof` e `usar_em_dtc`, com registro de quem mudou |
| X2 | Marcação do pacote diferente da do SisDoc | Aviso. Vale a do SisDoc |
| X3 | `tipo_afastamento` sem correspondência aprovada com o `tipo` do histórico (padrão, a confirmar) | Rejeita a linha (o tipo é obrigatório) e abre pendência para a área |
| X4 | `ferias.status` sem correspondência aprovada com a `situacao` (padrão, a confirmar) | Rejeita a linha e abre pendência para a área, como X3 e X6. A situação não é gravada vazia |
| X5 | `cod_vinculo` sem correspondência aprovada com regime jurídico e tipo de vínculo (padrão, a confirmar) | Rejeita o vínculo e a cascata; pendência para a área |
| X6 | `tipo_mudanca` sem correspondência aprovada com o `tipo` do histórico | Rejeita a linha; pendência para a área |
| N37 | IPAM (evento 810) do `lancamento_financeiro` diferente da alíquota sobre a base marcada pela área, por matrícula e mês, só na folha Pagamento e só depois de todas as linhas do grupo passarem | Aviso. Só roda com marcação `base_ipam` aprovada (DI-11) e fica fora do critério de aceite: a base fictícia não é referência numérica (padrão, a confirmar) |

As tabelas de correspondência (afastamento, férias, regime e tipo de
movimento) são aprovadas pela área, sem suposição, e versionadas junto com o
de-para (padrão adotado, a confirmar; pendência P5).

### Relatório da validação

- **Por tabela:** linhas lidas, normalizadas, rejeitadas (diretas e em
  cascata), com aviso, a incluir, a alterar, inalteradas, divergentes e
  removidas.
- **Por regra:** quantas linhas cada regra marcou, com o efeito.
- **Por causa raiz:** cada linha rejeitada que leva cascata aparece uma vez,
  com a contagem do que levou, por tabela.
- **Por ocorrência:** tabela, arquivo, linha, regra, campo, efeito e causa
  raiz. Na normalização, o valor original e o normalizado; no recálculo, o
  esperado e o recebido. Valor de campo sensível (CPF e os demais cifrados
  do núcleo) é gravado cifrado e não aparece em claro na tela nem no CSV.
- Lista completa para baixar em CSV; na tela, filtros por tabela, regra e
  efeito.

### Gravação, modo e desfazer

- **Em lotes:** a gravação começa só depois de validar o pacote inteiro.
  Grava por tabela, na ordem de carga, em lotes, cada lote numa transação. A
  carga fica `gravando` com o progresso e termina `gravada`. Se parar no
  meio, fica `interrompida`: os lotes gravados continuam, e reenviar o mesmo
  pacote completa o resto (idempotência) ou o administrador desfaz.
- **Modo completa, sem apagar (DI-6):** é o modo desta importação. O que
  está no banco e não veio no pacote vira ocorrência `removida` para
  conferência; nada é apagado. Só gera `removida` a chave que não aparece em
  nenhuma linha do pacote. A linha rejeitada (direta ou em cascata) ou
  divergente cuja chave existe no banco deixa o registro do banco como está,
  sem `removida`; a ocorrência fica só como `rejeitada` ou `divergente`, com
  a causa raiz. **Proposta para a spec, a confirmar (P16):** no financeiro,
  comparar só os anos presentes no pacote, e deixar fora da comparação as
  tabelas que a base não traz (como `dependente`). A DI-6 não prevê essas
  exceções.
- **Desfazer:** como hoje. Os registros incluídos são removidos e os
  alterados voltam à imagem anterior; é recusado se uma carga posterior
  alterou os mesmos registros ou se há documentos que dependem deles. Para
  milhões de registros, a spec revê `carga_alteracao`: incluídos marcados
  pela carga, sem imagem; só os alterados guardam a imagem anterior.
- **Idempotência:** reenviar o mesmo pacote não inclui nem altera nada.
  Todas as linhas saem `inalterada`, inclusive as normalizadas, porque a
  comparação é feita depois da normalização, e não se grava carga nova. As
  ocorrências se repetem iguais.

### Critério de aceite com a base fictícia

Com as tabelas de correspondência de teste preenchidas para a base fictícia
(X3 a X6):

- **Base limpa:** zero rejeições, zero normalizações e zero divergentes.
  Avisos só os conhecidos: X1 na primeira carga (28 eventos sem marcação) e
  as divergências do gerador DIV-3 a DIV-10, DIV-12 a DIV-16 e DIV-20 a
  DIV-24 de [BASE_FICTICIA.md](BASE_FICTICIA.md#5-divergências-na-própria-base),
  cada uma pela regra indicada nas etapas (d) e (e). N37 fica de fora
  (DIV-1 e DIV-2).
- **Base suja:** 100% dos 47.335 erros injetados detectados, cada um pela
  regra do seu tipo e no campo certo (quadro abaixo). Toda outra marcação é
  cascata ou vítima atribuída à causa raiz (no teste de 04/12/2026, as
  10.805 linhas marcadas sem erro injetado tinham causa) ou um aviso DIV
  conhecido. Nenhuma marcação sem causa. As regras C e R ainda não foram
  medidas na base suja: medir antes de fixar este critério na spec.
- **Volume:** a base limpa inteira, com os 5 anos do financeiro, processada
  em segundo plano no servidor, sem carregar um ano inteiro na memória.
- **Idempotência:** reenviar a base limpa dá 100% `inalterada`.
- O `validar.py` do fornecedor não é critério de aceite (defeitos em
  [BASE_FICTICIA.md](BASE_FICTICIA.md#6-defeitos-do-validarpy-do-fornecedor)).

| Tipo de erro injetado | Regra | Tipo de erro injetado | Regra |
| --- | --- | --- | --- |
| LINHA_DUPLICADA | G4 | FIM_ANTES_DO_INICIO | N16 |
| OBRIGATORIO_VAZIO | G5 (na pessoa, G5a, que rejeita até a P15) | QTD_DIAS_INCOERENTE | N20 |
| MATRICULA_INEXISTENTE | K10 | FLAG_DIVERGENCIA_INCOERENTE | N23 |
| EVENTO_INEXISTENTE | K15 | LETRA_PADRAO_INVALIDA | N11 |
| MES_INVALIDO | N34 | CONCEDIDA_COM_MEDIA_ABAIXO_DE_70 | N27, N28 |
| ESPACOS_EXTRAS | G10 | INTERSTICIO_MENOR_QUE_3_ANOS | N30 |
| VALOR_COM_VIRGULA_DECIMAL | G8 | PADRAO_PULADO | N25 |
| VALOR_NEGATIVO | N36 | CEP_INVALIDO | N3 |
| DATA_IMPOSSIVEL | G7 | UF_INVALIDA | N2 |
| DATA_FORMATO_BRASILEIRO | G6 | NASCIMENTO_NO_FUTURO | N1 |
| ENCODING_QUEBRADO | G11a | PESSOA_INEXISTENTE | K8a |
| NOTA_FORA_DE_0_A_100 | N21, N22 | CPF_DV_INVALIDO | K3 |
| AVALIACAO_INEXISTENTE | K13 | SALARIO_NEGATIVO | N13 |
| COD_PESSOA_REPETIDO | K4 | CPF_COM_MASCARA | K1 |
| MATRICULA_DUPLICADA | K6 | CPF_DIVERGENTE_DA_PESSOA | K9 |
| SALARIO_COM_VIRGULA_DECIMAL | G8 | HORAS_SEMANAIS_INVALIDAS | N12 |
| DEMITIDO_SEM_DATA_DEMISSAO | N7 | DEMISSAO_ANTES_DA_ADMISSAO | N6 |
| CPF_SEM_ZEROS_A_ESQUERDA | K2 | COMISSIONADO_SEM_CARGO_CC | N10 |

Além disso, a constituição continua exigindo testar cada regra contra
amostra real antes de ativá-la (T072 da spec 000-baseline; T178 da spec
002).
