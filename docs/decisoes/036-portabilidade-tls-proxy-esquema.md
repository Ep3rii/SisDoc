# Decisão 036 — Portabilidade Linux/Windows, TLS no proxy e esquema consolidado

## Escolha autorizada

Em 24/11/2026 o responsável pediu que o SisDoc rode em Linux e Windows
independentemente do sistema, com inicialização simplificada e sem migração.
Escolhas confirmadas:

- **Migração removida nos dois sentidos.** Sai o procedimento de migração de
  máquina (`MIGRACAO_WINDOWS_SERVER.md`) e sai o sistema de migrações de schema
  (001–025, `npm run migrar`, verificação de versão no início).
- **TLS somente no proxy.** A API escuta HTTP em `127.0.0.1`; o Caddy termina
  o HTTPS para os usuários nos dois sistemas.
- **Serviços:** systemd no Linux e WinSW no Windows, sem novas dependências.
- **Instalador portável** que continua aplicando permissões restritas.

## Esquema consolidado

`apps/api/src/esquema/esquema.sql` é o estado final do banco (estrutura,
funções, gatilhos, privilégios e dados iniciais), gerado do `pg_dump` de um
banco descartável criado pela fundação do instalador mais as migrações
001–025 (commit `67aa461b`). O instalador o aplica numa única transação do
papel proprietário; o papel do aplicativo é parametrizado.

A equivalência foi comprovada em cluster descartável comparando, entre o banco
antigo e o novo: `pg_dump` da estrutura (idêntico), catálogo (colunas, funções,
gatilhos, restrições, índices, ACLs de tabela/coluna/função, extensões),
dados iniciais por chave natural e 215 privilégios efetivos do aplicativo. Um
controle negativo (um GRANT removido) foi detectado por três verificações.
O arquivo é aplicado sempre com LF para que corpos de funções sejam idênticos
em qualquer sistema.

A instalação existente **não é alterada**: o banco de Produção já tem esse
estado; a tabela `seguranca.migracao` permanece nele sem uso. Daqui em diante,
mudanças de schema são scripts SQL revisados aplicados com backup e janela
(OP-03), e `esquema.sql` é atualizado no mesmo commit.

## Inicialização e configuração

- `npm start` procura a configuração na raiz padrão
  (`%ProgramData%\SisDoc\instalacao` ou `/var/lib/sisdoc`); `SISDOC_CONFIG`
  continua valendo para outras raízes.
- O bloco `tls` sai de `aplicacao.json`; `proxy.origemPublica` passa a ser
  obrigatório e é a única origem aceita para CSRF.
- Ao iniciar, a API só confirma o acesso ao esquema (`seguranca.usuario`).
- O executor de testes aponta `SISDOC_CONFIG` e `SISDOC_PROVISIONAMENTO` para
  arquivos inexistentes, para que o novo padrão nunca alcance a instalação real.

## Segurança

- O cookie `__Host-` seguro, HSTS e CSRF continuam válidos: o navegador fala
  HTTPS com o proxy.
- O IP do cliente passa a ser o último item de `X-Forwarded-For`, aceito só de
  conexões em loopback. Antes, atrás do proxy, todos os clientes apareciam como
  `127.0.0.1` e 20 falhas de qualquer pessoa bloqueavam o login de todos.
  Processos locais da própria máquina podem informar esse cabeçalho; o limite
  por matrícula continua independente.
- O instalador chama `whoami.exe`/`icacls.exe` por caminho absoluto em
  `%SystemRoot%\System32`: o homônimo do Git no PATH fazia a instalação falhar
  e representava execução de programa não pretendido.

## Consequências

- `ops/Caddyfile` único; `ops/linux/sisdoc.service`; XMLs WinSW atualizados.
- Diagnóstico aceita Linux e Windows x64 e confere tabelas essenciais em vez do
  histórico de migrações; o certificado deixa de ser verificado por ele.
- CI em `.github/workflows/ci.yml` (ubuntu e windows), sem a auditoria visual,
  cuja baseline é específica do Windows de Produção.
- A troca em Produção exige janela: remover `tls` de `aplicacao.json`, conferir
  `proxy.origemPublica`, apontar o Caddy para `127.0.0.1:<porta>` em HTTP,
  compilar e reiniciar API e Caddy. Nenhuma alteração no banco.
