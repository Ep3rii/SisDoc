# Contrato: área Dados na web (US1, US2, US3, US7, US8; FR-056 a FR-061)

Completa o contrato de rotas da spec 002
([specs/002-telas-operador/contracts/rotas-web.md](../../002-telas-operador/contracts/rotas-web.md)),
que já reserva `#/dados/importar`, `#/dados/importacoes` e `#/dados/atualizacao` para o admin.
Código em `apps/web/src/dados/` (substitui `apps/web/src/transferencia/`). Decisão em
[research.md](../research.md) R19.

## 1. Rotas

| Rota                            | Parâmetros                                                                        | Tela                            | Título                            |
| ------------------------------- | --------------------------------------------------------------------------------- | ------------------------------- | --------------------------------- |
| `#/dados/importar`              | `carga={uuid}`? `passo=arquivo\|conferir\|gravar`?                                | Importar planilhas (assistente) | "Importar planilhas · SisDoc"     |
| `#/dados/importacoes`           | `aba=cargas\|pendencias`, `situacao`?                                             | Importações realizadas          | "Importações realizadas · SisDoc" |
| `#/dados/importacoes/{cargaId}` | `aba=resumo\|problemas\|causas\|versoes`, `planilha`, `regra`, `efeito`, `causa`? | Detalhe da carga e relatório    | "Importação · SisDoc"             |
| `#/dados/atualizacao`           | —                                                                                 | Atualização automática          | "Atualização automática · SisDoc" |

- Só identificadores e enums na URL: UUID da carga, planilha, código de regra, efeito, aba. Nunca
  matrícula, CPF, nome ou data de corte.
- Analista e coordenador: tela "Sem acesso" (US7 cena 6).
- Sem a liberação (R22), Importar planilhas mostra "A importação da base ainda não foi liberada"
  e o resto da área continua acessível.

## 2. Importar planilhas (FR-056, FR-057)

| Passo      | Conteúdo                                                                                                                                                                                                                                                                                                                    | Ações                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1 Arquivo  | Quatro cartões por grupo (cadastro e vínculo; histórico funcional e referências de dossiê; ficha financeira; avaliação e carreira), cada um com os arquivos, as colunas obrigatórias e "Baixar modelo"; campo "Data de corte" (some quando o manifesto é detectado depois do envio); explicação de que o pacote é um só ZIP | "Escolher arquivo", "Enviar e conferir"                 |
| 2 Conferir | Arquivos reconhecidos e progresso por planilha; ao fim, resumo em frases, totais por planilha e atalho para os problemas                                                                                                                                                                                                    | "Cancelar conferência"; ao fim, "Gravar" ou "Descartar" |
| 3 Gravar   | Diálogo com os totais a incluir, alterar, rejeitadas e removidas (FR-041; FR-031 da spec 002); progresso por planilha e por lote                                                                                                                                                                                            | "Confirmar gravação", "Cancelar gravação"               |

- Importar em no máximo 5 cliques: escolher arquivo, enviar, gravar, confirmar (SC-008).
- Fechar a tela e voltar: a rota com `carga` reabre o passo certo (US1 cena 4).
- Atualização da tela a cada 5 s só com a carga ativa e a aba visível.

## 3. Importações realizadas (FR-058, FR-059)

- **Cargas**: canal, situação (rótulos do glossário, no feminino), responsável, data, totais e
  problemas na linha; "Desfazer" só onde `podeDesfazer`, com diálogo próprio pedindo o motivo.
  Recusa do desfazer mostra os conflitos (carga a desfazer antes, documentos).
- **Detalhe**: abas Resumo (frases, totais, por regra), Problemas (lista filtrável, CSV), Causas
  (uma vez cada, cascata por planilha) e Versões (canal, modo, responsável, data de corte, resumo
  do pacote, versões do de-para, do catálogo e das correspondências).
- Chegar à planilha e à linha de qualquer problema em no máximo 2 cliques a partir da lista
  (SC-008): "N problemas" na linha da carga abre Problemas, que já mostra planilha e linha.
- **Pendências para a área**: códigos sem correspondência e eventos sem marcação, com a contagem;
  "Registrar nova versão" (correspondência) e "Marcar" (evento), com a referência da aprovação.

## 4. Atualização automática (FR-060)

- Situação em frases (última atualização, próxima, falhas, suspensão, "não começou: carga em
  andamento").
- "Atualizar agora".
- Sem configuração: frase explicativa e link "Importar planilhas"; a instrução técnica fica
  recolhida em "Para a equipe de TI".

## 5. Textos

Glossário da spec 002 (FR-033; FR-061): planilha, arquivo, problema, aviso, "importação",
"atualização automática", situações no feminino (conferindo, conferida, gravando, gravada,
interrompida, desfazendo, desfeita, descartada, recusada).

## 6. Testes

- `tests/interface-dados-importar.test.ts`, `tests/interface-dados-importacoes.test.ts` e
  `tests/interface-dados-atualizacao.test.ts` (novos; Playwright com API simulada e dados
  fictícios), com a contagem de cliques;
- cenários visuais novos em `tests/visual/cenarios.ts` (1366x768, 1024x768, zoom de 150% e 200%):
  a linha de base visual recebe só as telas novas, e as existentes não mudam;
- `tests/lgpd-navegador.test.ts` estendido às rotas da área: nenhum CPF ou nome em URL, título ou
  armazenamento do navegador.
