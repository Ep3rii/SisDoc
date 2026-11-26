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
