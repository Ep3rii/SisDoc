# Base fictícia de teste (04/12/2026)

Base de teste em CSV, entregue pelo responsável em 04/12/2026 para orientar a
fatia 13 (importação). Segue a estrutura de 18 tabelas em 5 módulos descrita
em [DADOS_SISDOC.md](DADOS_SISDOC.md#5-dicionário-da-base-de-alimentação-18-tabelas)
e o formato de
[DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#formato-da-base-de-18-tabelas).

Todos os dados são fictícios: nomes, CPFs, PIS, matrículas, endereços e
valores foram sorteados, com dígitos verificadores válidos. Mesmo assim,
**trate a base como dado pessoal**: nada de nomes, CPFs, endereços ou linhas
de pessoas em documentos, issues, commits, mensagens ou memórias. Use só
nomes de campo, contagens e chaves numéricas.

## 1. O que é

| Base | Servidores | Conteúdo |
| --- | ---: | --- |
| **Limpa** | 100.000 | 18 tabelas, 1,5 GB descompactada. Deveria passar em todas as regras; ver as divergências na seção 5 |
| **Suja** | 10.000 | Mesma estrutura, outra semente, com 47.335 erros propositais (cerca de 5% das linhas de cada tabela; 1% no financeiro e em `avaliacao_fator`) listados em `erros_injetados.csv` |

**Arquivos entregues** (7 ZIPs): `SisDoc_base_limpa_cadastro.zip` (as 17
tabelas não financeiras), `SisDoc_base_limpa_financeiro_2021.zip` a
`_2025.zip` (um ano de lançamentos cada) e `SisDoc_base_suja_10mil.zip`.
Junto vêm o LEIA-ME da base e a pasta `scripts` do fornecedor, no ZIP do
cadastro: `gerar.py` (gerador da base:
`python gerar.py <n_pessoas> <semente> <pasta>`), `validar.py`
(conferência), `sujar.py` (injeção de erros), `ref.py` (tabelas de
referência fictícias) e `campos.csv` (dicionário, idêntico à planilha do
responsável).

**Linhas por tabela na base limpa** (todas conferem com o LEIA-ME):

| Módulo | Tabela | Linhas |
| --- | --- | ---: |
| Cadastro | `pessoa` | 100.000 |
| Vínculo funcional | `vinculo` | 108.000 |
| Histórico funcional | `historico_vinculo` | 442.823 |
| | `historico_cargo` | 382.253 |
| | `ferias` | 1.139.953 |
| | `afastamento_licenca` | 132.145 |
| | `ato_funcional` | 535.418 |
| | `documento_digitalizado` | 327.610 |
| Financeiro | `evento` | 28 |
| | `lancamento_financeiro` (2021 a 2025) | 19.768.885 |
| Avaliação e carreira | `estagio_probatorio` | 63.013 |
| | `avaliacao` | 944.589 |
| | `avaliacao_fator` | 4.722.945 |
| | `fator_avaliacao` | 7 |
| | `progressao` | 230.381 |
| | `promocao` | 19.144 |
| | `capacitacao_titulacao` | 63.239 |
| | `comissao_desenvolvimento` | 35 |

O financeiro por ano: 2021, 3.819.091; 2022, 3.823.612; 2023, 3.966.597;
2024, 4.074.885; 2025, 4.084.700.

**Para que serve:** testar chaves, formatos, volume, validação e o relatório
de ocorrências da importação. **Não serve:** como referência numérica das
divergências do total IPAM e da SOMA DEDUÇÕES (alíquota de 14%, tabelas de
INSS e IRRF de 2025 em todos os anos e eventos 116 e 117 são fictícios), como
gabarito das regras da Lei 4.616 sem as ressalvas da seção 5, nem como a
amostra real que a constituição exige antes de ativar uma regra de validação.

## 2. Onde fica

- **Fora do repositório.** A base fica no servidor, na pasta em que o
  responsável a entregou. Não versionar nenhum arquivo da base nem relatórios
  com linhas de dados. Se precisar dela dentro do worktree, use só
  `dados-reais/` (ignorada pelo Git).
- Descompacte numa pasta própria e vazia, e guarde os scripts de análise em
  outra pasta. Os arquivos da base são somente leitura: nunca altere os
  originais.
- Os scripts e relatórios da análise de 04/12/2026 ficaram numa pasta
  temporária, fora do repositório. As conclusões estão neste documento e nos
  dois documentos de dados.

## 3. Como validar

O servidor também roda a Produção. Cuide da memória:

- **Um processo pesado por vez.** Pico abaixo de 2 GB.
- **Financeiro em pedaços**: leia `lancamento_financeiro_*.csv` em blocos de
  500 mil linhas (pandas `chunksize=500000` ou módulo `csv`), um ano por
  vez. Nunca carregue os cinco anos juntos. A base suja cabe inteira na
  memória.
- Rode o Python isolado (`python -I`) e com o diretório atual fora da pasta
  da base.

**`validar.py` do fornecedor** (Python 3 com numpy, pandas e pyarrow):

```sh
python -I validar.py <pasta da base> [relatorio.csv]
```

Ele junta os cinco anos do financeiro num único DataFrame (cerca de 20
milhões de linhas na base limpa). No servidor, rode um ano por vez com a
variável `FIN_ANO` (não documentada no LEIA-ME), por exemplo `FIN_ANO=2025`.
Com ela, a conferência do IPAM fica restrita ao ano.

**Conferência com `erros_injetados.csv`** (base suja). Colunas: `arquivo`,
`linha_no_arquivo`, `chave_primeira_coluna`, `tipo_erro`, `campo`,
`valor_original` e `valor_injetado`. A `linha_no_arquivo` conta o
**cabeçalho como linha 1** (a linha de dados de índice *i*, começando em 0,
está em *i* + 2). As `LINHA_DUPLICADA` são cópias exatas anexadas ao fim do
arquivo. Nenhum campo tem quebra de linha. A coluna de valores contém dados
fictícios de pessoas: não copie.

## 4. Resultados dos testes (04/12/2026)

### 4.1 LEIA-ME e dicionário × base limpa

- **Todos os números do LEIA-ME conferem**: as 18 tabelas, os 19.768.885
  lançamentos e a quebra por tipo de folha (Pagamento 17.725.152; Férias
  636.246; Suplementar 68.339; Primeira Parcela 13: 337.190; Segunda Parcela
  13: 1.001.958), vínculos por tipo, desligamentos por motivo, estágio,
  progressões, promoções, afastamentos, OCR e atos por origem.
- Duas definições precisam ser escritas com precisão: os 26.371 "admitidos
  antes de 19/06/2006" são só efetivos e estabilizados (25.284 deles
  enquadrados; de todos os tipos são 40.322), e os 1.468 "efetivos em cargo
  comissionado" incluem 3 estabilizados.
- **Planilha e `campos.csv` são idênticos** (214 campos, 12 colunas). Os
  cabeçalhos dos 22 CSV das duas bases têm os mesmos campos, na mesma ordem.
  Resumo, documentos e planilha fecham entre si.
- **Chaves**: todas as chaves pedidas são únicas, inclusive a do financeiro
  (matrícula, ano, mês, tipo de folha, evento) nos 19,77 milhões de linhas.
  Exceções: `historico_vinculo` (matrícula + data do movimento) repete 8.244
  vezes e só fica única com `tipo_mudanca`; `afastamento_licenca` (matrícula e
  início) repete 18 vezes e precisa de `id`. `capacitacao_titulacao` não tem
  chave declarada; matrícula, tipo, título e data repetem 1 vez, e ela também
  precisa de `id`. Nenhuma chave estrangeira tem órfão.

### 4.2 `validar.py` na base limpa

Rodado ano a ano (`FIN_ANO` = 2021 a 2025): **"Nenhum problema encontrado"**
nos cinco blocos. A afirmação do LEIA-ME está confirmada. Mas o `validar.py`
não cobre a maior parte das regras de negócio (seção 5) e confere o IPAM só
na folha Pagamento.

### 4.3 Recall dos erros injetados na base suja

Um validador próprio, linha a linha e independente do `validar.py`,
detectou **100% dos 47.335 erros, nos 36 tipos**, cada um pela regra do seu
tipo e no campo certo (16.118 de 16.118 nos tipos que exigem campo). O
`validar.py` também marca 100% das linhas, mas conta errado (seção 6).

| Tipo de erro | Injetados | Detectados |
| --- | ---: | ---: |
| LINHA_DUPLICADA | 7.285 | 100% |
| OBRIGATORIO_VAZIO | 5.657 | 100% |
| MATRICULA_INEXISTENTE | 5.572 | 100% |
| EVENTO_INEXISTENTE | 2.921 | 100% |
| MES_INVALIDO | 2.894 | 100% |
| ESPACOS_EXTRAS | 2.874 | 100% |
| VALOR_COM_VIRGULA_DECIMAL | 2.828 | 100% |
| VALOR_NEGATIVO | 2.813 | 100% |
| DATA_IMPOSSIVEL | 2.610 | 100% |
| DATA_FORMATO_BRASILEIRO | 2.576 | 100% |
| ENCODING_QUEBRADO | 2.401 | 100% |
| NOTA_FORA_DE_0_A_100 | 2.131 | 100% |
| AVALIACAO_INEXISTENTE | 1.562 | 100% |
| FIM_ANTES_DO_INICIO | 871 | 100% |
| QTD_DIAS_INCOERENTE | 630 | 100% |
| FLAG_DIVERGENCIA_INCOERENTE | 534 | 100% |
| LETRA_PADRAO_INVALIDA | 262 | 100% |
| CONCEDIDA_COM_MEDIA_ABAIXO_DE_70 | 130 | 100% |
| INTERSTICIO_MENOR_QUE_3_ANOS | 128 | 100% |
| PADRAO_PULADO | 112 | 100% |
| CEP_INVALIDO | 54 | 100% |
| UF_INVALIDA | 48 | 100% |
| NASCIMENTO_NO_FUTURO | 46 | 100% |
| PESSOA_INEXISTENTE | 45 | 100% |
| CPF_DV_INVALIDO | 44 | 100% |
| SALARIO_NEGATIVO | 42 | 100% |
| COD_PESSOA_REPETIDO | 41 | 100% |
| CPF_COM_MASCARA | 40 | 100% |
| MATRICULA_DUPLICADA | 37 | 100% |
| CPF_DIVERGENTE_DA_PESSOA | 36 | 100% |
| SALARIO_COM_VIRGULA_DECIMAL | 34 | 100% |
| HORAS_SEMANAIS_INVALIDAS | 33 | 100% |
| DEMITIDO_SEM_DATA_DEMISSAO | 23 | 100% |
| DEMISSAO_ANTES_DA_ADMISSAO | 15 | 100% |
| CPF_SEM_ZEROS_A_ESQUERDA | 3 | 100% |
| COMISSIONADO_SEM_CARGO_CC | 3 | 100% |
| **Total** | **47.335** | **100%** |

**Tipos frágeis.** Chegam a 100% só com a regra bem fixada (as fórmulas
estão em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#validação-recomendada-para-a-base-de-18-tabelas)):

- **divergência de 20%**: só \|auto − chefia\| / chefia > 0,20 dá zero falso
  positivo na base limpa; outras fórmulas dão de 4 a 17.030;
- **interstício**: 3 anos civis; `dias < 1.096` marcaria 40.387 progressões
  corretas;
- **dias de férias**: contagem inclusiva (100% da base limpa);
- **`PESSOA_INEXISTENTE`** (`'0'` + `cod_pessoa`): só aparece comparando como
  texto;
- **CPF sem zeros, com máscara, espaços e vírgula decimal**: se o importador
  normalizar em silêncio, o erro some do relatório. A severidade proposta é
  "normaliza e avisa", pendente de decisão (Q17);
- **campos opcionais**: de 6% a 12% dos erros de data, codificação e espaço
  caíram em campos opcionais. A regra de formato vale para todo campo
  preenchido.

**Falsos positivos.** Na base suja, 10.805 linhas marcadas sem erro injetado,
**todas com causa identificada** (cascata ou vítima de um erro em outra
linha; nenhuma sem explicação). A maior parte vem de 40 erros na matrícula
do vínculo, que deixam 10.186 linhas filhas órfãs, 8.333 delas no
financeiro. Na base limpa, **zero marcações** em todas as tabelas, inclusive
o financeiro de 2025 (4,08 milhões de linhas) e `avaliacao_fator` (4,7
milhões).

**Sem prova na base suja** (o injetor não gera estes casos): fim antes do
início na comissão e no estágio; nota fora de 0 a 100 na autoavaliação e na
chefia; UF inválida em `rg_uf` e `endereco_uf`; letra inválida na
progressão; interstício na promoção; CPF inválido no vínculo; qualquer erro
em `evento` e `fator_avaliacao`.

### 4.4 Leitor de pacote atual do SisDoc

Ver [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#formato-da-base-de-18-tabelas):
os arquivos como vêm são recusados inteiros, 30% dos vínculos são rejeitados
por tamanho de campo com um mapeamento provisório, e as três tabelas sem `id`
são rejeitadas por inteiro. Dos 214 campos, 89 têm destino no esquema atual
e 125 não têm (em `progressao` e `promocao`, o valor anterior e o novo contam
como dois campos, ambos em `historico_funcional.descricao`).

## 5. Divergências na própria base

Os códigos DIV (divergências) e VAL (defeitos do `validar.py`, seção 6) são
só deste documento; não confundir com as pendências B da spec 002 nem com as
decisões D do responsável.

A base limpa **não é um gabarito sem erros** das regras de negócio. Antes de
usá-la como referência de "zero ocorrências" para regras além de formato e
chave, o gerador precisa ser corrigido ou estas exceções precisam ser
aceitas na spec:

| # | Divergência | Linhas | Efeito |
| --- | --- | ---: | --- |
| DIV-1 | IPAM da **Segunda Parcela 13** é 14% do evento 116, que está com `base_ipam = NÃO` | 259.350 grupos | A regra escrita ("eventos com `base_ipam = SIM` menos o 681") não descreve o 13º |
| DIV-2 | IPAM da **Suplementar** sem relação com o evento 301 | 30.997 de 31.095 grupos | Defeito do gerador |
| DIV-3 | `pessoa.rg_data_emissao` depois do corte (até 2046) | 5.924 | Defeito do gerador |
| DIV-4 | Férias com início depois do corte (2026 e 2027), 3.137 delas FECHADAS | 36.280 | Só as ABERTAS (programadas) são legítimas |
| DIV-5 | `avaliacao.data_ciencia` em 2026 | 12.230 | Exceção a registrar no LEIA-ME |
| DIV-6 | Cursos concluídos em 2026 | 201 | Defeito do gerador |
| DIV-7 | Efeitos de progressão e promoção em 01/01/2026 (no histórico e nos atos) | 1.084 | Exceção a registrar no LEIA-ME |
| DIV-8 | Média da progressão e da promoção não se reproduz pelas avaliações gravadas | 72.381 e 5.916 | Inverteria 272 e 24 resultados se recalculada |
| DIV-9 | A média usa avaliação anual com ciência depois do processamento | 213.288 e 17.748 | Viola a ordem temporal |
| DIV-10 | Progressões e promoções sem nenhuma avaliação anual | 15.748 e 1.332 | Média sem lastro (1ª progressão do servidor) |
| DIV-11 | Estágio: o art. 39 da Lei 4.615 (1 insatisfatório ou 2 regulares) não foi aplicado | 8.440 aprovados e 107 reprovados | Ou o gerador aplica, ou a documentação diz que o resultado não deriva dos conceitos |
| DIV-12 | `dias_suspensos` deixa de fora um afastamento suspensivo | 20 | Defeito do gerador |
| DIV-13 | Férias gozadas depois do desligamento | 4.508 | Deveriam ser indenizadas |
| DIV-14 | Afastamentos sobrepostos da mesma matrícula | 3.801 | Precisa de regra de tratamento na importação |
| DIV-15 | Avaliações com ciência depois do desligamento | 877 | — |
| DIV-16 | Progressões com efeito depois do desligamento | 652 | — |
| DIV-17 | NEGADA com média exatamente 70,0 (arredondada de 69,995 a 69,999) | 10 e 1 | A regra "média ≥ 70" precisa dizer se vale sobre o valor arredondado |
| DIV-18 | `historico_vinculo` e `afastamento_licenca` sem chave única; `capacitacao_titulacao` sem chave declarada nem natural | 8.244, 18 e 1 | Ver seção 4.1 |
| DIV-19 | `historico_cargo.observacao` e `capacitacao_titulacao.id_documento` sempre vazios | — | A importação de teste não exercita esses campos |

Também a registrar: a base preenche, em 100% dos casos aplicáveis, campos
que na origem estão vazios (`data_nomeacao` em todos os efetivos,
estabilizados e comissionados; `data_base_tempo` em todos os efetivos e
estabilizados; aposentadoria; vacância) e 100% dos obrigatórios da pessoa,
que na origem têm de 83% a 98%. A lacuna real só é testada pela base suja
(`OBRIGATORIO_VAZIO`). A semântica de campos que os nomes não deixam clara
(salário do vínculo reajustado, secretaria × lotação, cargo em comissão de
efetivos e estabilizados fora do `historico_cargo`) está em
[DADOS_SISDOC.md](DADOS_SISDOC.md#51-como-ler).

## 6. Defeitos do `validar.py` do fornecedor

O `validar.py` marca 100% das linhas com erro injetado, mas o relatório não
serve para medir nem para corrigir. Por isso ele **não é critério de aceite**
da fatia 13.

| # | Defeito | Efeito |
| --- | --- | --- |
| VAL-1 | Não informa número de linha; mostra só a contagem e 5 exemplos da primeira coluna | Ninguém corrige a origem a partir dele |
| VAL-2 | Compara sem tirar espaços (letra, padrão, UF, horas, domínios) | Espaço extra vira "letra inválida" ou "padrão pulado" e infla a contagem |
| VAL-3 | Trata o vazio como valor em chaves e chaves estrangeiras | Matrícula vazia vira "duplicada"; filho com matrícula vazia passa |
| VAL-4 | `QTD_DIAS_INCOERENTE` e `FLAG_DIVERGENCIA_INCOERENTE` não excluem dado faltante ou inválido | 2.072 marcações para 630 erros; 7 a mais na flag |
| VAL-5 | Junta tipos diferentes: data no formato brasileiro e data impossível; os 3 tipos de CPF; CPF divergente e pessoa inexistente; vírgula, negativo e vazio | Não dá para escolher entre normalizar e bloquear |
| VAL-6 | Valida o CPF só na pessoa, nunca no vínculo | CPF mascarado no vínculo aparece só como "pessoa inexistente" |
| VAL-7 | Faltam chaves estrangeiras: avaliador, membro da comissão, fator, documento do ato e da capacitação | 320 avaliadores órfãos e 15 atos sem documento passam sem aviso |
| VAL-8 | Codificação e espaços não são checados no financeiro; a expressão não pega `â€…` | Em dado real (Férias, siglas com travessão) vai fazer falta |
| VAL-9 | Regras que existem para uma tabela e faltam na irmã (interstício, letra, faixa da média, fim antes do início no estágio) | Os mesmos erros nas tabelas irmãs passam |
| VAL-10 | Data de corte fixa no código (31/12/2025) | Quebra na próxima carga |
| VAL-11 | Junta os cinco anos do financeiro na memória; o atalho `FIN_ANO` não está documentado | Risco de memória no servidor |
| VAL-12 | Idade na admissão usa o último nascimento quando `cod_pessoa` repete | 51 falsos positivos em cascata |
| VAL-13 | Coluna ausente só é registrada, e a execução continua; colunas a mais não são reportadas | Quebra sem mensagem útil em arquivo fora do layout |

Também conta duas vezes o campo vazio em `EVENTO_INEXISTENTE` e
`MES_INVALIDO`, e não confere: datas depois do corte (exceto nascimento e
demissão), art. 39 no estágio, médias recalculadas, ordem entre avaliação e
processamento, férias depois do desligamento, sobreposição de afastamentos,
`dias_suspensos`, coerência entre vínculo e histórico de cargo, unicidade
das chaves declaradas e IPAM fora da folha Pagamento.

## 7. Próximos passos

- Responsável: decidir as pendências Q1 a Q17 de
  [DADOS_SISDOC.md](DADOS_SISDOC.md#6-pendências) e levar ao fornecedor as
  correções da seção 5 (gerador e LEIA-ME) e da seção 6 (`validar.py`). As
  correções do gerador podem ser propostas sobre o `gerar.py` recebido.
- Spec da importação da base de 18 tabelas (fatia 13): partir do formato e
  das regras de
  [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md#validação-recomendada-para-a-base-de-18-tabelas),
  usar esta base como teste de estrutura, volume e recall, e testar cada
  regra contra amostra real antes de ativá-la (constituição).
