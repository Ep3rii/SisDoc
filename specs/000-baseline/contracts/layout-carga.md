# Contrato: layout de carga por arquivo (canal `arquivo`)

Formato de entrada da importação única pelo administrador (FR-023). As colunas são os
nomes **lógicos** do [dicionário de dados](../data-model.md) — o CPF identifica a pessoa
nos arquivos; o SisDoc resolve para a chave física.

## Pacote

- Um pacote tem de 1 a 6 tabelas: `pessoa`, `matricula`, `vinculo`, `dependente`,
  `historico_funcional`, `historico_financeiro`. É enviado num único arquivo, de uma destas formas:
  - **XLSX com uma aba por tabela**, cada aba com o nome da tabela;
  - **ZIP com um arquivo por tabela**, nomeado pela tabela (`pessoa.csv`, `vinculo.xlsx`…);
  - **um CSV ou XLSX de uma única tabela**, informada no envio (no XLSX, a primeira aba ou a escolhida).
- Tabela repetida, aba ou arquivo com nome fora da lista, e XML: o pacote é recusado.
- CSV: UTF-8, separador `;` (ou `,`, detectado no cabeçalho), primeira linha = cabeçalho.
- A ordem de aplicação é sempre a da lista acima, independentemente da ordem de envio.
- O pacote é validado inteiro antes de gravar; a confirmação grava tudo ou nada.

## Valores

| Tipo | Formato no arquivo |
| --- | --- |
| DATA | `AAAA-MM-DD` (XLSX: célula de data também aceita) |
| HORA | `HH:MM` |
| INTEIRO | dígitos, sem separador |
| DECIMAL(15,2) | ponto decimal, até 2 casas (`1234.50`); XLSX: célula numérica |
| CPF | 11 dígitos, sem pontuação |
| Vazio | célula vazia (nunca `0`, `-` ou `NULL` como texto) |

## Colunas por arquivo

| Arquivo | Colunas (obrigatórias em **negrito**) | Chave |
| --- | --- | --- |
| pessoa | **cpf**, **nome**, **data_nascimento**, sexo, estado_civil, nacionalidade, naturalidade, nome_mae, nome_pai, rg_numero, rg_orgao_emissor, rg_data_expedicao, titulo_eleitor, titulo_zona, titulo_secao, ctps_numero, ctps_serie, pis_pasep, habilitacao, end_logradouro, end_numero, end_bairro, end_cidade, end_uf, end_cep, forma_pagamento, banco, agencia, conta_corrente, sindicato | cpf |
| matricula | **matricula**, **cpf**, matricula_2 | matricula |
| vinculo | **matricula**, **numero_vinculo**, **situacao**, categoria, **regime_juridico**, tipo_vinculo, motivo, data_nomeacao, data_posse, data_exercicio, **data_admissao**, data_desligamento, **cargo_codigo**, **cargo_descricao**, cargo_cbo, classe, nivel, referencia, codigo_orgao, orgao, orgao_vinculacao, setor_sigla, setor, unidade_exercicio, turno, jornada_semanal, horario_inicio, horario_fim, vinculo_anterior, vinculo_posterior | matricula + numero_vinculo |
| dependente | **cpf_titular**, **seq**, **nome**, cpf_dependente, **parentesco**, **data_nascimento** | cpf_titular + seq |
| historico_funcional | **id**, **matricula**, **numero_vinculo**, **tipo**, **data_inicio**, data_fim, dias, descricao, codigo_ocorrencia, portaria, aquisitivo_inicio, aquisitivo_fim, situacao, terco_constitucional, evento_setor, evento_cargo, evento_referencia, evento_jornada_semanal, observacao | id |
| historico_financeiro | **id**, **matricula**, **numero_vinculo**, **tipo**, **data_inicio**, data_fim, referencia, vigencia_tabela, codigo, simbolo, descricao, **valor**, observacao | id |

- Coluna desconhecida no cabeçalho: o pacote é rejeitado (evita mapeamento silencioso).
- Coluna opcional ausente do cabeçalho: tratada como vazia em todas as linhas.

## Resultado da validação (antes de gravar)

Por arquivo: total de linhas, a incluir, a alterar, inalteradas, rejeitadas (linha +
motivo), divergentes (linha + campos). O relatório nunca mostra CPF ou outro dado 🔒 em
claro: identifica pela linha do arquivo e pela chave não sensível (matrícula, id).

## Modos

- `incremental` (padrão): inclui e altera; registros ausentes no pacote não são tocados.
- `completa`: além disso, registros existentes ausentes do pacote viram ocorrência
  `removida` para conferência (nada é apagado).

## Desfazer

Uma carga gravada pode ser desfeita enquanto nenhuma carga posterior tiver alterado os
mesmos registros; caso contrário, o desfazer é recusado com a lista de conflitos.

## Modelos

Modelos sintéticos de cada arquivo (CSV e XLSX, só com dados fictícios) ficam em
`referencias/modelos-importacao/` e substituem os modelos atuais.
