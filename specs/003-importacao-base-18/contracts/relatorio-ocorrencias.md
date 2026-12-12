# Contrato: relatório, ocorrências, causas raiz e CSV (US2, FR-036 a FR-040, FR-065)

Base: `/api/v1`, ação `administrar_importacao` (só admin). Decisões em
[research.md](../research.md) R8, R9 e R17.

## 1. `GET /admin/importacoes/{id}/ocorrencias`

- **Consulta**: `planilha`, `regra`, `efeito`, `causa` (id de ocorrência raiz), `cursor` (id) e
  `limite` (1 a 100, padrão 50). Todos opcionais; valores validados contra as listas do catálogo.
  O `efeito` é um de `normalizada`, `rejeitada`, `aviso`, `divergente` e `removida`.
- **Resposta 200**:

```text
{
  itens: [{
    id, planilha, arquivo, linha: number | null, regra, campo: string | null,
    efeito, oQueFazer: string,                // do catálogo, pela regra
    causaRaiz: { id, planilha, linha, regra } | null,
    valorOriginal: string | null,             // "valor omitido" em campo sensível
    valorNormalizado: string | null,          // idem (normalização)
    esperado: string | null, recebido: string | null,   // recálculo; idem
    naoRecalculado: boolean,
    cascata: [{ planilha, total }] | null,    // só na ocorrência raiz
  }],
  proximoCursor: string | null,
}
```

- Nenhum valor de campo sensível sai em claro: CPF, RG, título, PIS/PASEP, dados bancários,
  endereço, e-mail, telefone, nome, nomes da mãe e do pai, data de nascimento, salário e valor de
  lançamento. A lista é a constante `CAMPOS_SENSIVEIS` de
  `packages/contratos/src/importacao-base/planilhas.ts`.
- A linha é identificada pela planilha, pela posição no arquivo e por chave não sensível
  (matrícula do SIARH, código), nunca por CPF ou nome.
- **Auditoria**: `importacao_ocorrencias_consultadas` (carga e filtros, que não têm dado pessoal).

## 2. `GET /admin/importacoes/{id}/causas`

- **Consulta**: `planilha`, `regra`, `cursor`, `limite`.
- **Resposta 200**: causas raiz, **uma vez cada**, com a cascata por planilha (FR-037, SC-008):

```text
{ itens: [{ ocorrenciaId, planilha, arquivo, linha, regra, campo, efeito, oQueFazer,
            cascata: [{ planilha, arquivo, total }], totalCascata }], proximoCursor }
```

- Ordem: maior `totalCascata` primeiro.
- `GET /admin/importacoes/{id}/causas/{ocorrenciaId}/linhas?planilha=&cursor=` devolve as linhas da
  cascata daquela causa, por página (números de linha e chave não sensível).
- **Auditoria**: a mesma da seção 1.

## 3. `GET /admin/importacoes/{id}/ocorrencias.csv`

- CSV `;`, UTF-8 com BOM, gerado em fluxo a partir de um cursor do banco (sem arquivo no
  servidor).
- Colunas: `planilha;arquivo;linha;regra;campo;efeito;o_que_fazer;causa_planilha;causa_linha;causa_regra;valor_original;valor_normalizado;esperado;recebido;nao_recalculado`.
- Uma linha por ocorrência e uma por linha de cascata (o vetor de `carga_cascata` é expandido),
  com a causa raiz preenchida.
- Campos sensíveis com "valor omitido", como na tela (SC-011).
- Aceita os mesmos filtros da seção 1.
- Nome do arquivo: `ocorrencias-<id da carga>.csv` (sem data de corte nem nome de pessoa).
- **Auditoria**: `importacao_ocorrencias_baixadas` (carga, filtros, número de linhas).

## 4. Contagens e resumo em frases

As contagens por planilha e por regra vêm no detalhe da carga
([importacoes-api.md](importacoes-api.md), seção 3). A web monta o resumo em frases (spec 002,
US7), por exemplo: "17 planilhas e 5 anos do financeiro conferidos. 1.234 linhas com problema,
de 12 causas. 98.765 avisos." Os números vêm da API; as frases, de
`apps/web/src/dados/importacoes/resumo-carga.ts`.

## 5. Garantias

- Cada causa raiz aparece uma vez (SC-008).
- Toda linha da cascata aponta a causa raiz original (FR-027).
- Aviso de recálculo traz esperado e recebido, ou "não recalculado" com a causa raiz (FR-030).
- O relatório fica guardado na carga e pode ser reaberto (FR-040); só as ocorrências de carga
  `descartada` são apagadas depois de 30 dias (padrão, a confirmar; R24).
- Teste automatizado com as duas bases fictícias varre a resposta da API, o CSV, os logs e a
  auditoria procurando os valores sensíveis da base usada (SC-011).
