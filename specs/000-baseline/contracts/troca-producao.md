# Contrato: troca do banco da Produção (`npm run recriar-banco`)

Comando guiado, executado no servidor de Produção pelo administrador, **somente depois**
de o mesmo roteiro passar no ensaio em ambiente descartável (SC-005). Cada passo
destrutivo pede confirmação digitada. Alvo: indisponibilidade ≤ 30 min (SC-004).

## Pré-condições (verificadas pelo comando; qualquer falha encerra sem mudar nada)

1. Checkout em `main` limpo, no commit que contém esta feature, já compilado.
2. Serviços SisDoc, SisDocCaddy e PostgreSQL presentes.
3. Espaço em disco ≥ 3× o tamanho do banco atual.
4. Credencial do papel proprietário disponível (`provisionamento/banco.json` ou digitada).

## Passos

| # | Passo | Destrutivo | Verificação |
| --- | --- | --- | --- |
| 1 | Backup `pg_dump -Fc` do banco atual na pasta `backup` | Não | `pg_restore --list` + restauração completa em banco temporário, apagado em seguida |
| 2 | Cópia da configuração atual (`instalacao/config`) e do Caddyfile para a pasta do backup | Não | Hash de cada arquivo |
| 3 | `exportar-usuarios` | Não | SHA-256; contagem = usuários do banco |
| 4 | Parar SisDoc (Caddy pode seguir servindo página de manutenção) | Sim (indisponibilidade) | Serviço parado |
| 5 | Remover o banco do SisDoc e criar um vazio com o mesmo nome, dono e papel do aplicativo | **Sim** | Banco vazio; papéis intactos |
| 6 | Arquivar a pasta de instalação atual (renomear com data) | Sim | Pasta arquivada existe |
| 7 | `setup` com importação do arquivo de usuários | Não | Instalação concluída |
| 8 | Subir SisDoc e Caddy | Não | `/health` 200 em loopback e HTTPS |
| 9 | Verificação final | Não | Login de teste do operador; 0 servidores; estrutura = dicionário |

## Reversão (qualquer falha a partir do passo 4)

1. Parar SisDoc.
2. Remover o banco novo e restaurar o dump do passo 1 (`pg_restore` em banco recriado).
3. Restaurar a pasta de instalação arquivada no passo 6 (e o Caddyfile do passo 2).
4. Fazer checkout do commit anterior à feature e compilar.
5. Subir os serviços; verificar `/health` e login.

Tempo-alvo da reversão: ≤ 30 min. O backup do passo 1 é guardado também cifrado (DPAPI no
Windows), como os backups manuais atuais, e fica até decisão de descarte do responsável.

## Registro

O comando grava um log do roteiro (passos, horários, hashes, resultado) na pasta `logs`
da instalação, sem dados pessoais.
