# Contrato: rotas da importação da base (`/admin/importacoes`)

Base: `/api/v1`. Todas exigem sessão, `Origin` e CSRF nas escritas, e a ação
`administrar_importacao` (só admin; FR-062). Analista e coordenador recebem 403 (US7 cena 6).
Schemas Zod em `packages/contratos/src/importacao-base/carga-base.ts` (novo). Decisões em
[research.md](../research.md) R1, R2, R11 a R14 e R22.

As rotas `/admin/cargas` (pacote de 6 tabelas) continuam até a fatia 9 e então saem (FR-055).

## 1. `POST /admin/importacoes` — enviar e conferir

- **Corpo**: `application/octet-stream` com o ZIP, lido em fluxo para o diretório de pacotes.
- **Consulta**: `dataCorte=AAAA-MM-DD` (obrigatória sem manifesto; FR-005).
- **Antes de responder**: confere a liberação (R22), a exclusividade (R14), a data de corte e o
  diretório central do ZIP (P1 a P3, senha, taxa, limites declarados).
- **Resposta 202**: `{ id: uuid, situacao: 'conferindo' }`. A leitura e o cruzamento seguem no
  processo filho; a tela acompanha pela rota da seção 3.
- **Erros**:
  - 403 com `motivo: 'nao_liberada'` quando `importacao.base18Liberada` é falsa;
  - 409 com a carga ativa (`{ id, situacao, fase }`) quando há outra conferindo, gravando ou
    desfazendo (FR-046);
  - 413 acima de 3 GB; 415 sem `application/octet-stream`;
  - 422 com a regra e o arquivo quando a recusa sai do diretório central. Recusas da leitura
    (P4, P5, G1, CRC, limites reais) chegam como situação `recusada` na seção 3.
- **Efeito colateral**: uma conferência `conferida` que ainda exista passa a `descartada`
  (`substituida`), e o preparo é esvaziado.
- **Auditoria**: `importacao_enviada` (carga, tamanho, SHA-256, `manifesto` sim/não; sem nome de
  arquivo do usuário).

## 2. `GET /admin/importacoes` — Importações realizadas

- **Consulta**: `limite` (1 a 50, padrão 20), `cursor` (data ISO), `situacao` (opcional).
- **Resposta 200**: `{ itens: CargaBaseResumo[], proximoCursor }`, com:

```text
CargaBaseResumo = {
  id, canal: 'arquivo' | 'api', formato: 'base18' | 'pacote6',
  situacao, fase, responsavel: string | null, iniciadaEm, concluidaEm, dataCorte,
  totais: { lidas, incluir, alterar, inalteradas, rejeitadas, comAviso, divergentes, removidas },
  problemas: { rejeitadas, divergentes, avisos },
  podeDesfazer: boolean, motivoNaoDesfaz: string | null,
  retomaCargaId: uuid | null, retomadaPorCargaId: uuid | null,
}
```

- `podeDesfazer` aplica as checagens 1 e 2 da seção 7 (a checagem de documentos roda só no
  pedido).
- **Auditoria**: `importacoes_consultadas` (sem filtros com dado pessoal).

## 3. `GET /admin/importacoes/{id}` — situação, progresso e detalhes

- **Resposta 200**:

```text
{
  ...CargaBaseResumo,
  arquivos: [{ nome, planilha, ano, linhas, bytes }],
  progresso: [{ planilha, fase, linhasTotal, linhasFeitas, lotesTotal, lotesFeitos, atualizadoEm }],
  contagens: [{ planilha, lidas, normalizadas, rejeitadasDiretas, rejeitadasCascata, comAviso,
                incluir, alterar, inalteradas, divergentes, removidas }],
  porRegra: [{ regra, efeito, linhas }],
  versoes: { depara, catalogo, correspondencias: { afastamento, ferias_status, cod_vinculo, tipo_mudanca } },
  resumoPacote: string (SHA-256), manifesto: boolean, modo: 'completa',
  canceladoPor, canceladoEm, motivoInterrupcao, motivoDescarte, motivoRecusa,
  desfeitaPor, desfeitaEm, desfazerMotivo,
  podeGravar: boolean, motivoNaoGrava: string | null,
}
```

- Lida pela tela a cada 5 s enquanto a carga está ativa (SC-009). **Sem auditoria** (só números
  e identificadores).
- 404 para id inexistente; 400 para id que não é UUID.

## 4. `POST /admin/importacoes/{id}/gravar`

- **Corpo**: `{ resumoPacote: string }` — o SHA-256 mostrado no diálogo de confirmação; precisa
  ser o da carga (FR-041).
- **Pré-condições** (409 com `motivoNaoGrava`): carga `conferida`; preparo ainda dela; nenhuma
  outra carga gravada, interrompida ou desfeita depois do início da conferência ("Confira o
  pacote de novo"); `podeGravar` verdadeiro (há o que incluir ou alterar).
- **Resposta 202**: `{ id, situacao: 'gravando' }`.
- **Auditoria**: `importacao_gravacao_iniciada` (totais) e, no fim, `importacao_gravada` ou
  `importacao_interrompida` (motivo).

## 5. `POST /admin/importacoes/{id}/cancelar`

- Vale para `conferindo` (a conferência é descartada, motivo `cancelada`) e `gravando` (para ao
  fim do lote em curso, situação `interrompida`, com quem e quando; FR-044).
- **Resposta 202**: `{ id, situacao }` atual; o efeito aparece na seção 3 em até 1 minuto
  (SC-006).
- 409 em outras situações.
- **Auditoria**: `importacao_cancelada`.

## 6. `POST /admin/importacoes/{id}/descartar`

- Só `conferida`: vira `descartada` (`cancelada`) e esvazia o preparo (FR-067).
- **Auditoria**: `importacao_descartada`.

## 7. `POST /admin/importacoes/{id}/desfazer`

- **Corpo**: `{ motivo: string (5 a 500) }`.
- **Pré-condições**, na ordem, com 409 e `conflitos` (FR-048):
  1. carga `gravada` ou `interrompida`;
  2. sem carga de retomada não desfeita (`{ tipo: 'retomada', cargaId }`; US4 cena 3);
  3. nenhum registro incluído ou alterado por ela com `carga_id` de outra carga ainda gravada ou
     interrompida (`{ tipo: 'carga_posterior', cargaId, planilha, registros }`);
  4. nenhuma DOF ou DTC, emitida ou em rascunho, ligada a pessoa ou vínculo incluídos por ela
     (`{ tipo: 'documento', documentoId, tipoDocumento, situacao }`; só identificadores).
- **Resposta 202**: `{ id, situacao: 'desfazendo' }`.
- **Auditoria**: `importacao_desfazer_pedido` (motivo não é gravado na auditoria, só na carga) e,
  no fim, `importacao_desfeita`.

## 8. `GET /admin/importacoes/modelos/{planilha}.csv`

- Modelo para baixar, com o cabeçalho do dicionário e linhas **fictícias** (FR-057), gerado no
  build. `planilha` validada contra a lista; também `modelos/{grupo}.zip` por cartão.
- Sem auditoria.

## 9. Aviso para os documentos

`GET /api/v1/importacao/situacao` (todos os perfis): `{ cargaEmAndamento: boolean, situacao:
'gravando' | 'interrompida' | null, desde }`. Usado pela pré-conferência da DOF e da DTC
([preconferencia-aviso-carga.md](preconferencia-aviso-carga.md)). Sem auditoria.

## 10. Rotas das ocorrências, das correspondências e da atualização automática

- Ocorrências, causas raiz e CSV: [relatorio-ocorrencias.md](relatorio-ocorrencias.md).
- Correspondências, marcações e pendências da área:
  [correspondencias-e-marcacoes.md](correspondencias-e-marcacoes.md).
- Atualização automática e canal `api`: [api-siarh.md](api-siarh.md).
