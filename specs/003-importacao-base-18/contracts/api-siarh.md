# Contrato: canal `api` e atualização automática (US8, FR-052 a FR-055, FR-060)

Duas interfaces: (1) o que a **API do SIARH** precisa oferecer ao SisDoc; (2) as rotas da
atualização automática no SisDoc. Enquanto a API do SIARH não existir, a interface (1) é
definida pelo SisDoc e atendida pela API simulada dos testes (FR-053). Decisões em
[research.md](../research.md) R18. Substitui `specs/000-baseline/contracts/api-pull.md` na fatia 9.

## 1. O que a API do SIARH oferece (proposta do SisDoc)

Somente leitura, HTTPS, `Authorization: Bearer {token}`.

### `GET {url}/v1/base/manifesto`

```text
{
  "versao_layout": 1,
  "data_corte": "AAAA-MM-DD",
  "arquivos": [
    { "nome": "pessoa.csv", "linhas": 100000, "bytes": 123456789, "sha256": "<64 hex>" },
    { "nome": "lancamento_financeiro_2025.csv", "linhas": 4084700, "bytes": 170000000, "sha256": "<64 hex>" }
  ]
}
```

- Os nomes, as colunas e o formato de cada arquivo são os do ZIP
  ([pacote-zip.md](pacote-zip.md)): mesmas 18 planilhas, mesmos nomes de tabela e de campo.
- O manifesto é **obrigatório** neste canal.

### `GET {url}/v1/base/arquivos/{nome}`

- `text/csv; charset=utf-8`, o arquivo inteiro, no formato do ZIP.
- O SisDoc baixa em fluxo para o diretório de pacotes, conta linhas e calcula o SHA-256; diferença
  do manifesto recusa o pacote (P5).

### Comportamento esperado

- Pacote **completo** a cada execução, como o ZIP, até a origem definir outra forma (Assumptions).
- Variação aceita: `GET {url}/v1/base/pacote.zip` com o ZIP pronto, quando a origem preferir;
  o SisDoc trata como o envio pela tela, com o manifesto dentro.

## 2. Execução no SisDoc

1. A agenda (ou "Atualizar agora") verifica a exclusividade: se há carga conferindo, gravando ou
   desfazendo, não começa e registra "não começou: carga em andamento" na situação (US8 cena 3).
2. Busca o manifesto. Se os SHA-256 e as versões de de-para, catálogo e correspondências são os da
   última conferência concluída, e nenhuma carga mudou o banco depois dela, termina "sem
   mudanças" sem baixar nada (R18).
3. Baixa os arquivos, com repetições (até 3 por arquivo para falha de rede, tempo limite, 5xx e 429
   com `Retry-After` até 60 s; 401/403 e resposta fora do contrato não se repetem).
4. Confere como uma carga do canal `api` (mesma conferência, mesmo relatório; FR-052).
5. Sem nada a incluir ou alterar: não grava carga (FR-054; decisão aberta D5 para o caso de avisos
   repetidos). Com mudanças: **grava sem a confirmação da tela**, em lotes, como canal `api`,
   porque o envio automático é a decisão de gravar (como hoje no pull).
6. Disjuntor: 5 falhas seguidas suspendem por `pausaDisjuntorMinutos`; o pedido manual recebe 409
   com o horário de liberação.

## 3. Configuração (`aplicacao.json`, bloco `sincronizacao`)

| Campo                                        | Padrão      | Observação                                                                                                  |
| -------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `url`                                        | obrigatório | Como hoje                                                                                                   |
| `credencialArquivo`                          | —           | Como hoje                                                                                                   |
| `intervaloMinutos`                           | 720         | Como hoje; ignorado com `horarios`                                                                          |
| `horarios`                                   | —           | Recomendado um horário fora do expediente, porque uma conferência completa leva até 2 h (decisão aberta D9) |
| `timeoutMs`                                  | 60000       | Por requisição de manifesto; o download de arquivo usa tempo sem dados de 60 s                              |
| `pausaDisjuntorMinutos`, `esperaRepeticaoMs` | 15, 1000    | Como hoje                                                                                                   |
| `limitePagina`                               | —           | **Aceito e ignorado** por uma versão (configuração existente continua válida); sai depois                   |

## 4. Rotas no SisDoc

### `GET /sincronizacao/situacao` (todos os perfis)

Mesmo schema de hoje (`situacaoSincronizacaoSchema`), mais `motivoNaoIniciada: string | null`.
O aviso de dados possivelmente desatualizados continua nas telas (FR-054).

### `POST /admin/sincronizacoes` (`administrar_sincronizacao`)

- **Corpo**: `{}` (o campo `tipo` sai: a atualização é sempre completa).
- **Resposta 202** com a situação; 409 se outra carga está ativa ou se o disjuntor está aberto.
- **Auditoria**: `atualizacao_solicitada`, `atualizacao_concluida`, `atualizacao_falhou`, sem
  dado pessoal.

## 5. Retirada (fatia 9; FR-055)

Saem: `GET {url}/v1/pessoas` e o mapeamento por pessoa (`mapeamento-sincronizacao.ts`,
`item-pull.ts`), o pacote de 6 tabelas (`/admin/cargas`, `pacote.ts`, `planilhas.ts`,
`carga-nucleo.ts`), a CLI `npm run importacao` e o contrato
`specs/000-baseline/contracts/layout-carga.md` (marcado como substituído). Os dependentes, que a
base não traz, aguardam a P9.

## 6. API simulada dos testes

`tests/apoio/api-siarh-simulada.ts` (novo) serve o manifesto e os arquivos de uma pasta
temporária gerada pelo teste. O teste de SC-010 serve o mesmo conjunto que vira ZIP e compara
relatório e contagens das duas cargas.
