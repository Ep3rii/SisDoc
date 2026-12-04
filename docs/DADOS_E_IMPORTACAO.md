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

Nenhuma tabela tem campo de origem. A conversão da planilha legada, o esquema
`legado`, os tipos de importação antigos (`dados_funcionais`, `afastamentos`
etc.), o XML SisDoc v1 e a exportação do Núcleo foram removidos. O cadastro não
é editado na tela: a correção é feita na origem e chega pela próxima carga.

> **Próxima importação: base de 18 tabelas.** A origem vai exportar 18 tabelas
> em 5 módulos (cadastro, vínculo, histórico funcional, financeiro, avaliação e
> carreira), descritas em [DADOS_SISDOC.md](DADOS_SISDOC.md#5-dicionário-da-base-de-alimentação-18-tabelas)
> e testadas com a [base fictícia de 04/12/2026](BASE_FICTICIA.md). A carga
> descrita nas seções seguintes **ainda usa o pacote de 6 tabelas** e recusa
> os arquivos da base de 18 tabelas como vêm. Isso só muda com a spec da
> importação da base de 18 tabelas (fatia 13 da spec 002). Formato, pedidos à
> origem e validação recomendada estão em
> [O que a origem precisa fornecer](#o-que-a-origem-precisa-fornecer).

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
rejeitado com o motivo, e a correção acontece na origem.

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

### Formato da base de 18 tabelas

É o formato que a origem vai exportar e que a base fictícia de 04/12/2026
segue. Dicionário campo a campo em
[DADOS_SISDOC.md](DADOS_SISDOC.md#5-dicionário-da-base-de-alimentação-18-tabelas).

- **Um CSV por tabela**, com o nome da tabela (`pessoa.csv`, `vinculo.csv`…).
  O financeiro vem **um arquivo por ano**: `lancamento_financeiro_2021.csv`
  a `lancamento_financeiro_2025.csv`.
- **UTF-8 sem BOM**, separador `;`, fim de linha **LF** (o importador deve
  aceitar LF e CRLF), primeira linha com os nomes dos campos, na ordem do
  dicionário. O LEIA-ME não fala do fim de linha: pedir que passe a dizer.
- **Aspas opcionais** (RFC 4180): a base limpa põe aspas em todo texto; a suja
  não põe. O importador precisa aceitar as duas formas.
- **Datas** em `aaaa-mm-dd`; **decimais com ponto** (`1234.56`), sem
  separador de milhar; **sim/não** como `SIM` e `NÃO`; **vazio** = sem
  informação.
- **Data de corte** da carga: na base fictícia, 31/12/2025. Na importação, é
  um parâmetro da carga, não uma constante.
- **Volume** da base fictícia limpa (100 mil servidores): 1,5 GB, com cerca
  de 4 milhões de lançamentos e 170 MB por ano no financeiro, 4,7 milhões de
  notas de fator e 1,1 milhão de férias. A carga atual tem limite de 500 mil
  linhas e 64 MB por tabela, valida o pacote inteiro na memória e grava tudo
  ou nada: **nem um ano de lançamentos cabe num pacote**.

**Teste com o leitor de pacote atual** (amostra de 3.000 pessoas da base
limpa, sem banco):

- os arquivos como vêm são **recusados inteiros** na primeira coluna fora do
  layout (`cod_pessoa`, `nome_social`, `uf_nascimento`, `rg_uf`,
  `rg_data_emissao`);
- com um mapeamento provisório, 968 de 3.232 vínculos (30%) são rejeitados
  por tamanho: `nivel` acima de 10 caracteres, `referencia` acima de 10 e
  `situacao` acima de 20. Na base limpa inteira seriam 29.975 de 108.000;
- afastamentos, histórico de cargo e histórico de vínculo não têm `id`: sem
  ele, 100% das linhas são rejeitadas.

**O que pedir à origem** (decisões em
[DADOS_SISDOC.md](DADOS_SISDOC.md#6-pendências), Q1 a Q17):

- código fixo por registro em `historico_vinculo`, `historico_cargo`,
  `afastamento_licenca` e `capacitacao_titulacao`, e faixas que não colidam entre `ferias.movi_id` e
  `ato_funcional.id_ato` (Q7);
- a correspondência entre a matrícula numérica da base, `numfunc` +
  `numvinc` e a matrícula `NÚMERO-N` da Produção (Q2);
- regime jurídico, ou a correspondência aprovada a partir de `cod_vinculo`
  (Q9);
- a exportação dos dependentes e a chave deles (Q4);
- a definição de referência, nível, padrão e classe (Q8).

**Até a spec da importação**, a carga continua no pacote de 6 tabelas, pela
tela e pela CLI. A conversão da base de 18 tabelas para o banco será feita
por um adaptador versionado, com a tabela de correspondência aprovada
(renomeações, de-paras de tipo, regime e situação). Ele não corrige nem
completa dado: o que não se encaixa vira ocorrência. Também ficam para a
spec: ampliar `nivel`, `referencia` e `situacao` no dicionário, tabelas
novas por spec (folha mensal, frente A; avaliação e carreira, se entrar) e
carga em lotes, por tabela e por ano, com validação em fluxo e gravação por
lote.

### Validação recomendada para a base de 18 tabelas

Resultado do teste com a base fictícia (detalhes em
[BASE_FICTICIA.md](BASE_FICTICIA.md)): com as regras abaixo, os 47.335
erros injetados na base suja foram detectados linha a linha, cada um pela
regra do seu tipo e no campo certo, e a base limpa não teve nenhuma marcação
nas regras G e K e nas N testadas. Ficaram fora do teste a N37 (IPAM) e as
datas "não posteriores ao corte" que o dicionário traz em outros campos
(`rg_data_emissao`, `data_conclusao`): aplicadas, elas marcam a base limpa
por defeito do gerador (divergências DIV-1 a DIV-7 de
[BASE_FICTICIA.md](BASE_FICTICIA.md#5-divergências-na-própria-base)).
**Nenhuma regra está ativa.** A constituição exige testar cada regra contra
amostra real antes de ativá-la; a base é fictícia e não substitui esse teste.

Severidades:

- **Bloqueia:** a linha não entra e fica em quarentena com o motivo.
- **Normaliza e avisa:** o importador corrige de forma determinística (só
  formato, nunca conteúdo) e registra a ocorrência. Normalizar em silêncio
  esconde o erro da origem. **Pendente (Q17):** normalizar conflita com o
  princípio II da constituição e com a regra atual desta página (o SisDoc
  não corrige dado). Até a decisão, estas regras valem como "Bloqueia, com a
  correção sugerida para a origem".
- **Avisa:** a linha entra e fica uma pendência para conferir. Em G5a e G7
  (linha com obrigatório vazio ou com data opcional gravada vazia), também
  depende de Q17: hoje, campo obrigatório vazio é linha rejeitada.

Toda ocorrência grava arquivo, linha (cabeçalho = linha 1), regra, campo e,
quando for efeito de outro erro, a **causa raiz**. Na base suja, 40 erros na
matrícula do vínculo deixaram 10.186 linhas filhas órfãs (8.333 no
financeiro). Os filhos ficam em quarentena e são reprocessados quando o pai
for corrigido, sem virar 10 mil erros soltos.

**Ordem de carga:** `evento` → `pessoa` → `vinculo` → demais tabelas filhas
→ `lancamento_financeiro`, um ano por vez, lido em fluxo. Só se as decisões
disserem que entram: `documento_digitalizado` logo depois de `vinculo` (Q6,
cuja recomendação é não importar) e o módulo de avaliação e carreira (Q12:
`fator_avaliacao` antes de `pessoa`, `avaliacao` antes das demais filhas e
`avaliacao_fator` depois delas). As regras dessas tabelas abaixo só valem
nesse caso.

**Regras gerais (todas as tabelas)**

| # | Campo | Condição | Severidade |
| --- | --- | --- | --- |
| G1 | cabeçalho | Coluna do dicionário ausente | Bloqueia o arquivo |
| G2 | cabeçalho | Coluna fora do dicionário | Avisa |
| G3 | linha | Número de campos diferente do cabeçalho | Bloqueia |
| G4 | linha | Cópia exata de linha anterior (da 2ª ocorrência em diante, comparando a linha bruta) | Bloqueia a cópia; a 1ª entra |
| G5 | obrigatório | Vazio depois de tirar os espaços | Bloqueia |
| G5a | `pessoa`: `nome_mae`, `naturalidade`, `uf_nascimento`, `rg_*`, `pis_pasep`, `endereco_*` | Vazio. Na origem esses campos têm de 83% a 98% de preenchimento; bloquear deixaria cerca de 15% das pessoas de fora | Avisa; a pendência só impede o documento que usa o campo |
| G6 | data | `dd/mm/aaaa` válida | Normaliza para `aaaa-mm-dd` e avisa |
| G7 | data | Formato inválido ou data impossível (dia 30/02, mês 13, dia 00) | Bloqueia se obrigatório; senão avisa e grava vazio |
| G8 | decimal | Formato `1.234,56` | Normaliza e avisa; qualquer outro formato com vírgula bloqueia |
| G9 | decimal, inteiro | Não numérico | Bloqueia se obrigatório; senão avisa |
| G10 | todos | Espaço no início ou no fim | Normaliza e avisa |
| G11 | todos | Texto com codificação quebrada (`Ã©`, `â€”`) ou caractere de controle | Normaliza (relê como latin1 → UTF-8) e avisa; se não der, bloqueia |
| G12 | sim/não | Fora de `SIM`/`NÃO` | Bloqueia |

As regras de formato valem para **todo campo preenchido**, obrigatório ou
não: na base suja, de 6% a 12% dos erros de data, codificação e espaço
caíram em campos opcionais.

**Chaves e integridade**

| # | Tabela | Condição | Severidade |
| --- | --- | --- | --- |
| K1 | `pessoa` | CPF com máscara `999.999.999-99` | Normaliza e avisa |
| K2 | `pessoa`, `vinculo` | CPF com menos de 11 dígitos (zeros à esquerda perdidos) | Normaliza e avisa, se o DV conferir depois |
| K3 | `pessoa`, `vinculo` | CPF com DV inválido ou 11 dígitos iguais | Bloqueia |
| K4 | `pessoa` | Mesmo `cod_pessoa` com CPF diferente | Bloqueia as duas linhas e manda para conferência |
| K5 | `pessoa` | Mesmo CPF com `cod_pessoa` diferente | Bloqueia as duas |
| K6 | `vinculo` | Matrícula repetida | Bloqueia as duas |
| K7 | `vinculo` | Matrícula fora do formato de 7 dígitos | Avisa |
| K8 | `vinculo` | `cod_pessoa` inexistente | Bloqueia |
| K8a | `vinculo` | `cod_pessoa` com zero à esquerda | Normaliza e avisa (depende de Q3) |
| K9 | `vinculo` | Par (`cod_pessoa`, `cpf`) inexistente na pessoa | Bloqueia |
| K10 | 12 tabelas filhas | `matricula` inexistente no vínculo | Bloqueia em quarentena, com a causa raiz |
| K11 | `avaliacao` | `avaliador_matricula` inexistente | Avisa |
| K12 | `comissao_desenvolvimento` | `matricula_membro` inexistente | Bloqueia |
| K13 | `avaliacao_fator` | `id_avaliacao` inexistente | Bloqueia em quarentena |
| K14 | `avaliacao_fator` | `fator` inexistente em `fator_avaliacao` | Bloqueia |
| K15 | `lancamento_financeiro` | `cod_evento` inexistente no catálogo | Bloqueia |
| K16 | `ato_funcional`, `capacitacao_titulacao` | `id_documento` inexistente | Avisa |
| K17 | tabelas com chave declarada | Chave repetida em linhas diferentes | Bloqueia as duas |
| K18 | `pessoa` | Pessoa sem nenhum vínculo | Avisa |

Chaves declaradas que não servem: `historico_vinculo` precisa de
`tipo_mudanca`; `afastamento_licenca` precisa de `id`. Sem chave declarada:
`capacitacao_titulacao` (1 repetição em matrícula, tipo, título e data)
também precisa de `id`. Pedir `id` estável também em `historico_cargo` (Q7).

**Regras de negócio**

| # | Tabela | Condição | Severidade |
| --- | --- | --- | --- |
| N1 | `pessoa` | Nascimento depois da data de corte | Bloqueia |
| N2 | `pessoa` | UF (`uf_nascimento`, `rg_uf`, `ctps_uf`, `endereco_uf`) fora das 27 | Bloqueia se obrigatório; senão avisa |
| N3 | `pessoa` | CEP sem 8 dígitos (não completar CEP de 7) | Avisa |
| N4 | `pessoa` | PIS/PASEP com DV inválido | Avisa |
| N5 | `pessoa` | Sexo fora de `F`/`M` | Bloqueia |
| N6 | `vinculo` | Demissão antes da admissão | Bloqueia |
| N7 | `vinculo` | `demitido = SIM` sem data de demissão | Bloqueia |
| N8 | `vinculo` | `demitido = NÃO` com data de demissão | Avisa |
| N9 | `vinculo` | Demissão depois da data de corte | Avisa |
| N10 | `vinculo` | `comissionado = SIM` sem cargo em comissão | Bloqueia |
| N11 | `vinculo`, `historico_cargo` | `letra_padrao` fora de A a J | Bloqueia |
| N12 | `vinculo` | `horas_semanais` fora de 20, 30 e 40 | Bloqueia |
| N13 | `vinculo` | Salário negativo | Bloqueia |
| N14 | `vinculo` | Salário zero | Avisa |
| N15 | `vinculo` | Idade na admissão fora de 16 a 75 anos (só depois de K8 e K9) | Avisa |
| N16 | `ferias`, `afastamento_licenca`, `historico_cargo` | Fim antes do início | Bloqueia |
| N17 | `ferias` | Fim do aquisitivo antes do início | Bloqueia |
| N18 | `comissao_desenvolvimento` | Fim do mandato antes do início | Bloqueia |
| N19 | `estagio_probatorio` | `data_fim_prevista` antes do início | Bloqueia |
| N20 | `ferias` | `qtd_dias` ≠ fim − início + 1 (só com as duas datas válidas e em ordem) | Avisa |
| N21 | `avaliacao` | Nota fora de 0 a 100 | Bloqueia |
| N22 | `avaliacao_fator` | Nota fora de 0 a 100 | Bloqueia |
| N23 | `avaliacao` | `divergencia_maior_20` diferente de \|auto − chefia\| / chefia > 0,20 | Avisa (a flag é recalculada, Q11) |
| N24 | `progressao` | Padrão fora de A a J | Bloqueia |
| N25 | `progressao` | Padrão novo pula mais de uma letra | Bloqueia |
| N26 | `progressao` | CONCEDIDA sem avanço de padrão | Avisa |
| N27 | `progressao` | CONCEDIDA com média abaixo de 70 | Bloqueia |
| N28 | `promocao` | CONCEDIDA com média abaixo de 70 | Bloqueia |
| N29 | `progressao`, `promocao` | Média fora de 0 a 100 | Bloqueia |
| N30 | `progressao`, `promocao` | Processamento antes de início do interstício + 3 anos civis | Bloqueia |
| N31 | `progressao`, `promocao` | CONCEDIDA sem data de efeito financeiro (vazia nos demais casos é o certo) | Bloqueia |
| N32 | `progressao`, `promocao` | Efeito financeiro antes do processamento | Avisa |
| N33 | tabelas com domínio fechado | `resultado`, `status`, `status_ocr`, `tipo`, `tipo_folha`, `classe` fora da lista do dicionário | Bloqueia |
| N34 | `lancamento_financeiro` | Mês fora de 1 a 12 | Bloqueia |
| N35 | `lancamento_financeiro` | Ano diferente do ano do arquivo | Bloqueia |
| N36 | `lancamento_financeiro` | Valor negativo (descontos vêm positivos) | Bloqueia |
| N37 | `lancamento_financeiro` | IPAM (evento 810) diferente de 14% da base, por matrícula e mês, só na folha Pagamento e só depois de todas as linhas do grupo passarem | Avisa (regra fictícia e não testada; no 13º e na Suplementar a base diverge, DIV-1 e DIV-2; ver Q5 e Q13) |
| N38 | `estagio_probatorio` | `dias_suspensos` negativo | Bloqueia |

**Fórmulas que a spec precisa fixar** (outras escolhas plausíveis geram
falso positivo na base limpa):

- divergência da avaliação: \|auto − chefia\| / chefia **maior que** 0,20,
  com a chefia como denominador (outras fórmulas geram de 4 a 17.030 falsos
  positivos);
- interstício: 3 anos **civis** (40.387 progressões têm exatamente 1.095
  dias);
- dias de férias: contagem **inclusiva** (fim − início + 1);
- `cod_pessoa`: inteiro ou texto (decide se zero à esquerda é erro, Q3);
- data de corte: parâmetro da carga.

**Critério de aceite proposto para a spec:** na base suja, 100% dos erros
injetados detectados por linha e pela regra do tipo, com zero marcação sem
causa identificada; na base limpa, zero marcações nas regras G e K e nas N
testadas, com as divergências DIV-1 a DIV-7 de
[BASE_FICTICIA.md](BASE_FICTICIA.md#5-divergências-na-própria-base) aceitas
como marcações esperadas até o gerador ser corrigido. O `validar.py` do
fornecedor serve como conferência rápida de contagem, mas não como critério
de aceite (defeitos em [BASE_FICTICIA.md](BASE_FICTICIA.md)).
