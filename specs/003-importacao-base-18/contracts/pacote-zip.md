# Contrato: pacote da base de 18 tabelas (canal arquivo)

Interface com a origem: o que o ZIP enviado pela tela (ou montado pelo canal `api`) precisa ter.
Fonte: spec FR-001 a FR-007 e a fonte detalhada (`docs/DADOS_E_IMPORTACAO.md`, "Formato da base
de 18 tabelas"). Decisões em [research.md](../research.md) R2 a R4.

## 1. Arquivos

- Um ZIP com **um CSV por planilha**, reconhecido pelo nome, mesmo dentro de pasta:
  - as 17 não financeiras: `pessoa.csv`, `vinculo.csv`, `historico_vinculo.csv`,
    `historico_cargo.csv`, `ferias.csv`, `afastamento_licenca.csv`, `ato_funcional.csv`,
    `documento_digitalizado.csv`, `evento.csv`, `estagio_probatorio.csv`, `avaliacao.csv`,
    `avaliacao_fator.csv`, `fator_avaliacao.csv`, `progressao.csv`, `promocao.csv`,
    `capacitacao_titulacao.csv`, `comissao_desenvolvimento.csv`;
  - o financeiro, um arquivo por ano: `lancamento_financeiro_<aaaa>.csv`;
  - opcional: `manifesto.csv` (seção 4).
- Ignorados: nomes que começam com ponto e tudo sob `__MACOSX/`.
- A lista de nomes, as colunas e os grupos da tela ficam em
  `packages/contratos/src/importacao-base/planilhas.ts` (fonte única da API, da web e dos
  modelos para baixar).

## 2. Formato do CSV

| Item         | Regra                                                                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Codificação  | UTF-8, com ou sem BOM; fora de UTF-8 recusa o pacote (P4)                                                                                                                            |
| Separador    | `;`                                                                                                                                                                                  |
| Fim de linha | LF ou CRLF                                                                                                                                                                           |
| Cabeçalho    | Primeira linha, com os nomes do dicionário; campos lidos pelo nome. Coluna do dicionário ausente recusa o pacote (G1); coluna a mais é aviso e é ignorada (G2) (padrão, a confirmar) |
| Aspas        | Opcionais, RFC 4180                                                                                                                                                                  |
| Datas        | `aaaa-mm-dd` (`dd/mm/aaaa` válida é normalizada com aviso, G6)                                                                                                                       |
| Decimais     | Ponto, sem milhar (vírgula nos padrões da G8 é normalizada com aviso)                                                                                                                |
| Sim/não      | `SIM` e `NÃO`                                                                                                                                                                        |
| Vazio        | Sem informação                                                                                                                                                                       |
| Linha        | Cabeçalho = linha 1; linha com número de campos diferente do cabeçalho é rejeitada (G3)                                                                                              |

## 3. Regras do pacote (recusa inteira, nada gravado)

| Regra          | Condição                                                                                                                                                                                                                                              | Quando é avaliada                        |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| P1             | Arquivo com nome fora da lista                                                                                                                                                                                                                        | Diretório central, antes de ler linhas   |
| P2             | Falta planilha não financeira; nenhum ano do financeiro; ou, até a P16, falta ano do financeiro que já existe no banco                                                                                                                                | Diretório central                        |
| P3             | Mesma planilha ou mesmo ano duas vezes, inclusive em pastas diferentes                                                                                                                                                                                | Diretório central                        |
| P4             | Arquivo vazio, sem cabeçalho ou fora de UTF-8                                                                                                                                                                                                         | Leitura                                  |
| P5             | Linhas ou SHA-256 diferentes do manifesto                                                                                                                                                                                                             | Leitura (SHA-256 calculado no fluxo)     |
| G1             | Coluna do dicionário ausente do cabeçalho                                                                                                                                                                                                             | Leitura do cabeçalho                     |
| ZIP            | Corrompido, CRC-32 errado, protegido por senha, método de compactação diferente de armazenado ou deflate, disco múltiplo, taxa de compressão acima de 100:1 (padrão, a confirmar)                                                                     | Diretório central e leitura              |
| Limites        | ZIP recebido acima de 3 GB; soma dos tamanhos descompactados declarados acima de 3 GB (conferida antes de ler); bytes reais acima do declarado; arquivo com mais de 10 milhões de linhas (recusa assim que excede) (padrão, a confirmar; FR-007, P11) | Recebimento, diretório central e leitura |
| Data de corte  | Ausente, inválida ou posterior à data do envio (FR-005)                                                                                                                                                                                               | Antes da leitura                         |
| Formato antigo | Núcleo com registros gravados pelo pacote de 6 tabelas (R15; decisão aberta D11)                                                                                                                                                                      | Antes da leitura                         |

A recusa guarda em `importacao.carga.motivo_recusa` a regra e o nome do arquivo, sem dado
pessoal.

## 4. Manifesto (opcional enquanto a origem não fornecer; P11)

`manifesto.csv`, mesmo formato dos demais, uma linha por arquivo:

```text
versao_layout;data_corte;arquivo;linhas;sha256
1;2025-12-31;pessoa.csv;100000;<64 hexadecimais>
1;2025-12-31;lancamento_financeiro_2021.csv;3819091;<64 hexadecimais>
```

- `versao_layout` e `data_corte` iguais em todas as linhas;
- `linhas` sem contar o cabeçalho; `sha256` do arquivo descompactado;
- presente, ele é conferido contra todos os arquivos (P5), e a data de corte vem dele (o campo
  do envio é ignorado). Ausente, a data de corte é obrigatória no envio.

O formato é proposta do SisDoc (P11): quando a origem fixar o dela, muda por revisão desta spec.

## 5. Pacote em vários ZIPs

Não é aceito como uma carga (Edge Cases). Para a base fictícia, entregue em 7 ZIPs, o pacote
único é montado fora do repositório por `scripts/montar-pacote-base-ficticia.cjs` (quickstart,
seção 9).
