# DTC

Escopo: declarações de tempo de contribuição DTC IPAM, DTC Comissionado e DTC INSS, do rascunho à emissão, no que difere da DOF.

<a id="fluxo-e-dados-dtc"></a>

## Fluxo e dados

**Decisão.**

- As três DTCs seguem o fluxo rascunho → edição → prévia → conferência → emissão → PDF → histórico/cópia/cancelamento, reaproveitando a infraestrutura da DOF.
- Dados em `documentos.documento` (tipos `DTC_IPAM`, `DTC_COMISSIONADO`, `DTC_INSS`), `documento_periodo` (ordem 1–4; colunas `categoria` — efetivo, comissionado, contratado, serviço prestado — e `cargo`, usadas só na DTC INSS) e `documento_cargo_comissionado` (ordem 1–3). O conteúdo completo fica cifrado em `entrada_cifrada`, o resultado em `resultado_calculo_cifrado` e o processo em `processo_cifrado`.
- Escopo por período (até 4 períodos); anos gerados automaticamente a partir das datas, preservando os lançamentos ao editar datas e regenerar anos. A DTC permite remover períodos (regravação na edição); a DOF não.
- Conferência e devolução de conferido usam tabelas próprias e imutáveis (`documentos.conferencia_dtc`, `documentos.devolucao_conferido_dtc`), validadas por gatilho contra tipo, status, revisão, revisões da fonte e perfil; o gatilho `exigir_evento_conferencia_dtc` exige o evento nas transições rascunho→conferido e conferido→rascunho.
- Cargo/função por período na DTC INSS é campo da declaração, não lido da fonte.
- Não há encaminhamento de DTC.

**Motivo.** Generalizar o fluxo sem alterar as garantias já verificadas da DOF.

Origem: decisões 023, 030

<a id="rotas-e-perfis-dtc"></a>

## Rotas e perfis

**Decisão.** Base `/api/v1/dtc`:

| Rota | Quem |
|---|---|
| `GET /dtc?estado=rascunho\|conferido&tipo=` | analista, coordenador, administrador (lista do analista restrita aos próprios rascunhos; ver [listas](calculo-e-dof.md#listas-e-contadores)) |
| `POST /dtc` (201) | analista e coordenador |
| `GET /dtc/:id`, `GET /dtc/:id/previa` | rascunho: analista, coordenador, administrador; conferido: autor, coordenador, administrador |
| `PATCH /dtc/:id` (revisão + motivo; ajustes auditados) | analista, coordenador, administrador, só em `rascunho` |
| `POST /dtc/:id/conferir` (revisão, prova de fonte, `confirmar`) | analista, coordenador, administrador com acesso ao documento |
| `POST /dtc/:id/devolver` (motivo cifrado) | coordenador e administrador |
| `POST /dtc/:id/emitir` (`Idempotency-Key`) | coordenador e administrador |
| `POST /dtc/:id/copia` (`confirmar`) | analista participante (autor/emitente) e coordenador |

Situação, download, histórico (`tipo=DTC`) e cancelamento usam as rotas genéricas da [emissão](emissao-pdf-e-modelos.md#consulta-copia-e-cancelamento).

**Motivo.** Mesmas regras de perfil da DOF, com o compartilhamento de rascunhos vigente.

Origem: decisões 023, 026, 027, 030

<a id="prova-de-fonte-dtc"></a>

## Prova de fonte DTC

**Decisão.** A prova específica da DTC inclui revisões de pessoa e vínculo e todos os períodos IPAM (inclusive removidos, versão MVCC e metadados), sem truncar a fonte. Mais de 50 períodos IPAM ativos tornam a fonte inválida, em vez de imprimir seleção silenciosa. A prova da revisão conferida fica cifrada em `ajuste_campo`, campo `dtc.provaFonte.<revisao>`, gravada na mesma transação da conferência. Prévia, conferência e emissão mantêm o [bloqueio da fonte](calculo-e-dof.md#bloqueio-da-fonte) e `LOCK TABLE nucleo.periodo_ipam IN SHARE MODE NOWAIT` até o commit (função `documentos.bloquear_periodos_ipam()`, `SECURITY DEFINER`, `search_path = pg_catalog`, `EXECUTE` só para o aplicativo). Fonte ocupada retorna conflito sem esperar. Fonte diferente após a conferência bloqueia a emissão, mesmo com prévia nova; conferência sem prova completa exige devolução e reconferência. Na emissão em lote, DTC com estado de fonte desconhecido (`null`) não é elegível.

**Motivo.** Alterações em períodos IPAM não incrementam a revisão da pessoa e precisam de proteção própria.

Origem: decisões 023, 034

<a id="incorporacoes-nas-dtc"></a>

## Incorporações nas DTCs

**Decisão.** O editor aceita PB, PV e licença-prêmio anuais; o cálculo soma essas incorporações ao tempo de contribuição, sem alterar o efetivo exercício, com aviso `incorporacao_dtc_provisoria`. As linhas de PB, PV, PB/PV e licença-prêmio saem sempre marcadas como provisórias. Conteúdo, demonstrativo e totais são preservados no snapshot cifrado.

**Motivo.** Não há regra aprovada; os valores vêm de lançamentos anuais documentados.

Origem: decisões 003, 023

<a id="emissao-e-numeracao-dtc"></a>

## Emissão e numeração

**Decisão.** A emissão exige [aprovação formal](emissao-pdf-e-modelos.md#aprovacao-formal) **por tipo** (aprovar DOF não libera DTC, nem um tipo libera outro). Numeração própria por tipo e ano, formato `N° {n}/{ano}` (sufixo vazio), reservada com `FOR UPDATE` na mesma transação do snapshot cifrado, de `emissao_aprovacao` e `job_pdf`. Nome do PDF: `NOME_DTC-IPAM|DTC-COMISSIONADO|DTC-INSS_AAAA-MM-DD.pdf`.

**Motivo.** Cada tipo tem modelo e aprovação independentes.

**Em aberto.** Formato oficial da numeração das DTCs (sufixo e independência por tipo).

Origem: decisão 023

<a id="pendencias-dos-modelos-dtc"></a>

## Pendências dos modelos DTC

**Decisão.** Layout e textos vigentes são os modelos v2 (ver [modelos oficiais versionados](emissao-pdf-e-modelos.md#modelos-oficiais-versionados)); os renderizadores v1 (`emissao-dtc-ipam-1`, `emissao-dtc-comissionado-1`, `emissao-dtc-inss-provisorio-1`) existem só para snapshots antigos. A marca "MODELO PROVISÓRIO" do INSS v1 é histórica.

**Em aberto.**

1. Textos oficiais do INSS não foram extraídos das referências; títulos, ordem de blocos, rótulos de licenças/documentação e assinaturas precisam ser validados antes da aprovação do tipo.
2. Totais de Comissionado e INSS seguem a estrutura do IPAM e são inferidos.
3. Regra das linhas de PB, PV, PB/PV e licença-prêmio.

Origem: decisões 023, 029
