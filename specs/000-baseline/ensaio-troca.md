# Ensaio da troca do banco (T064)

Registro do ensaio do `npm run recriar-banco` em ambiente descartável, antes de qualquer
execução na Produção (SC-005). Sem dados pessoais: só dados sintéticos, tempos e hashes.

## Ambiente

- Data: 25/11/2026, worktree `C:\SisDocSpec` (branch `000-baseline`), Windows Server 2019.
- Banco "antigo": PostgreSQL 16.15 descartável (embedded-postgres) com o esquema da Produção
  anterior à spec (commit `7b55c93c`, fixture `tests/apoio/esquema-antigo-7b55c93c.sql`),
  3 usuários sintéticos (admin, coordenador, analista) e, para medir tempo, 160 MB de
  linhas sintéticas incompressíveis na tabela da planilha legada (banco com 205,5 MB; a
  Produção tem 158 MB).
- Papéis com os mesmos privilégios da Produção: proprietário sem `CREATEDB`/`CREATEROLE`,
  aplicativo sem privilégios.
- Ferramentas: `pg_dump`, `pg_restore`, `initdb` e `pg_ctl` do PostgreSQL 16 em
  `C:\Program Files\PostgreSQL\16\bin`.
- Serviços simulados: "parar" e "subir" a API real com a configuração da raiz; o health e o
  login são feitos por HTTP na API de verdade.
- Comando: `SISDOC_ENSAIO_VOLUME_MB=160 node scripts/executar-testes.cjs tests/troca-producao.test.ts`.

## Resultado

| Cenário | Situação | Tempo total | Indisponibilidade* |
| --- | --- | --- | --- |
| Roteiro completo (passos 1–9) | concluída | 47,1 s | 0,9 s |
| Falha forçada após o passo 5 | revertida | 37,6 s | 7,0 s |
| Falha forçada após o passo 7 (instalação nova já criada; Caddyfile alterado) | revertida | 38,3 s | 7,7 s |

\* Parte automática, do passo 4 ao passo 8 ou ao fim da reversão. Na Produção somam-se a
digitação das confirmações, a parada e a partida dos serviços Windows e o login de teste:
ainda bem abaixo do alvo de 30 minutos (SC-004).

Execução anterior com o mesmo volume (horários em UTC), mostrando o tempo de cada passo:

```text
22:24:32 Início da recriação do banco sisdoc_troca (205.5 MB).
22:25:02 Passo 1 concluído: backup 197174571 bytes, SHA-256 0095e44a…7007d, 43 tabelas e
         163862 linhas conferidas por restauração temporária; cópia protegida: sisdoc.dump.dpapi.
22:25:02 Passo 2 concluído: aplicacao.json=9e869669…eb564, Caddyfile=6ff6e880…e99c.
22:25:02 Passo 3 concluído: 3 usuário(s) exportado(s), SHA-256 af7c3326…a678.
22:25:02 Passo 4 concluído: serviços parados.
22:25:03 Passo 5 concluído: banco vazio; dono e papel do aplicativo preservados.
22:25:03 Passo 6 concluído: instalação anterior arquivada.
22:25:03 Passo 7 concluído: instalação nova criada com os usuários preservados e chaves novas.
22:25:03 Passo 8 concluído: serviços no ar; indisponibilidade de 1 s.
22:25:03 Passo 9 concluído: 0 servidores, 3 usuário(s), estrutura igual ao esquema, login confirmado.
```

O passo 1 (dump, restauração completa num cluster temporário e cópia DPAPI) leva quase todo o
tempo e acontece antes da parada.

## O que foi verificado

- Backup restaurável: restauração completa num cluster PostgreSQL 16 temporário, com a mesma
  contagem de linhas em todas as 43 tabelas; o cluster é apagado em seguida. Cópia cifrada
  `sisdoc.dump.dpapi` gravada.
- Banco novo: esquema novo (há `importacao.carga`, não há o esquema `legado`), 0 pessoas,
  3 usuários.
- Login dos 3 usuários com as senhas originais pela API nova (HTTP 200); senha errada recusada
  (401) (SC-003).
- Confirmações digitadas em `PARAR`, `APAGAR <banco>`, `ARQUIVAR` e no login de teste.
- Log sem matrícula, nome ou senha; cópia do log em `logs` da instalação nova.
- Reversão: banco restaurado com as mesmas contagens do esquema antigo; instalação anterior
  de volta no lugar e a nova separada como `-falha-`; Caddyfile alterado depois do backup foi
  restaurado; serviços continuam parados até o código voltar ao commit anterior.

## Limites do ensaio

- Os serviços Windows (WinSW), o Caddy e o HTTPS não foram exercitados: o comando real usa
  `Stop-Service`/`Start-Service` e confere o health no endereço HTTPS, com confirmação no
  navegador quando o Node não confia no certificado interno.
- No CI o ensaio roda no Linux (PostgreSQL 16 do repositório oficial, instalado pelo workflow;
  passou em 25/11/2026, run 45719496451) e é pulado no Windows, que não tem PostgreSQL 16 completo.

## Produção (T065)

Executada em 26/11/2026, com autorização do responsável, seguindo
[docs/OPERACAO.md](../../docs/OPERACAO.md#troca-do-banco-da-produção-npm-run-recriar-banco).
Código: main `199d68cd` (merge do PR #2). Ponto de retorno anotado: `7b55c93c`.

| Passo | Resultado (horário UTC) |
| --- | --- |
| 1 | 18:26:07 — backup de 37,7 MB, 44 tabelas e 255.727 linhas conferidas por restauração temporária; cópia protegida `sisdoc.dump.dpapi` |
| 2 | 18:26:07 — configuração e Caddyfile copiados, com SHA-256 |
| 3 | 18:26:07 — 3 usuários exportados |
| 4 | 18:26:12 — serviços parados |
| 5 | 18:26:19 — banco vazio; dono e papel do aplicativo preservados |
| 6 | 18:26:32 — instalação anterior arquivada em `instalacao-anterior-20261126-152554` |
| 7 | 18:26:33 — instalação nova com os usuários preservados e chaves novas |
| 8 | 18:27:47 — serviços no ar; indisponibilidade de 95 s |
| 9 | 18:28:05 — 0 servidores, 3 usuários, estrutura igual ao esquema, login confirmado |

Health em loopback: HTTP 200. Sem reversão. Pendentes do "Depois": registro da aprovação dos
modelos v3 (`npm run aprovar-modelo`), configuração do pull, primeira carga e
`npm run verificar-instalacao`.
