# Implantação da fatia 3 na Produção (T071–T074)

Registro da troca do banco da Produção pelo `npm run recriar-banco` com o esquema da fatia 3
(analista emite o próprio documento; DTC encaminhada). Sem dado pessoal.

## (a) Autorização (T071)

- **Quando**: 29/11/2026, logo antes das 12h43 (horário de Brasília).
- **Quem**: o responsável pelo SisDoc, explicitamente, na conversa de implantação.
- **Pré-condição conferida antes** (consulta somente leitura, transação `READ ONLY`): 0 servidores,
  0 vínculos, 0 documentos, 0 emissões, 0 cargas, 3 usuários, 0 aprovações de modelo. Ferramentas do
  PostgreSQL 16 presentes; 203 GB livres; provisionamento e Caddyfile presentes.

## (b) Troca (T072)

- **Commit implantado**: `9f9c6b49` (merge do PR #6). Ponto de retorno anotado: `4e9ab1a2`.
- **Preparação**: 12h43, serviços parados, `git pull --ff-only`, `npm ci`, `npm run build`.
- **Execução**: o `recriar-banco` exige terminal interativo (TTY) e não pôde rodar pelo terminal remoto
  do assistente; o responsável executou o comando num terminal do servidor às 13h22.
- **Resultado** (log `recriar-banco-20261129-132259.log`): os 9 passos concluídos. Backup verificado por
  restauração completa (36 tabelas, 84 linhas conferidas), cópia protegida com DPAPI, 3 usuários
  preservados, banco esvaziado, instalação anterior arquivada, instalação nova com chaves novas,
  serviços no ar, 0 servidores, estrutura igual ao esquema, **login confirmado**.
- **Indisponibilidade**: 161 s no passo da troca. Somando a preparação e a espera pela execução no
  terminal, os serviços ficaram parados de 12h43 a 13h23.
- **Correção posterior**: às 13h26 o checkout voltou por engano para `4e9ab1a2` e um `npm ci` ficou
  incompleto com o serviço no ar. Corrigido às 13h32–13h33: serviços parados, `git checkout main`,
  `npm ci`, `npm run build`, serviços religados (menos de 1 minuto de indisponibilidade).
- **Depois**: health 200; trigger `cargo_encaminhado` presente; `validar_emissao_aprovacao` com a regra
  do analista autor; 0 servidores, 0 documentos, 3 usuários.
- **Backup**: `C:\ProgramData\SisDoc\instalacao-anterior-20261129-132259` (guardar até o responsável
  decidir o descarte).

## (c) Aprovações de modelo (T073)

Pendente do responsável no banco recriado: `npm run aprovar-modelo -- DOF`, `DTC_IPAM`,
`DTC_COMISSIONADO` e `DTC_INSS`, citando a decisão de 25/11/2026
([emissao-pdf-e-modelos.md](../../docs/decisoes/emissao-pdf-e-modelos.md#aprovacao-formal)); depois,
`npm run verificar-instalacao` sem tipo pendente. Até lá, a emissão fica bloqueada com o aviso de
modelo sem aprovação.

## (d) Pronto quando

O analista emite o próprio documento com "Emitida sem conferência" (US3 cena 6) e a DTC vai à fila do
coordenador escolhido e pode ser retirada (US4 cena 3). Verificável depois das aprovações (c) e da
primeira carga real.
