# Ambiente único — Produção

O projeto possui uma única instalação editável, chamada Produção, no checkout
`C:\SisDoc`. Código, build servido e serviço SisDoc usam esse mesmo diretório.
Não há Homologação, staging, promoção entre instalações nem banco operacional
duplicado.

## Desenvolvimento direto

Altere o código em `C:\SisDoc`. Depois de um lote de mudanças coeso:

```powershell
Set-Location 'C:\SisDoc'
npm run typecheck
npm run build
```

O build atualiza os arquivos servidos pela instalação única. Faça uma
verificação de saúde pelo endereço do proxy e confira os fluxos diretamente na
aplicação, sem inserir exemplos fictícios ou dados de teste no banco real. Os
testes automatizados usam recursos descartáveis e não devem ser redirecionados
à base operacional. O mesmo código roda em Linux; esta VM é Windows.

O backend e o PostgreSQL permanecem em loopback; a API serve HTTP somente
em `127.0.0.1` e os usuários acessam o Caddy em HTTPS
(`proxy.origemPublica`). Configuração, segredos, certificados do Caddy, PDFs,
Chromium e logs ficam fora do checkout com ACLs restritas. Essa separação
protege arquivos sensíveis, não representa um segundo ambiente.

## Iniciar a instalação

Nesta máquina, use os serviços Windows existentes:

```powershell
Get-Service -Name 'SisDoc', 'SisDocCaddy'
Start-Service -Name 'SisDoc'
Start-Service -Name 'SisDocCaddy'
```

Se já estiverem ativos, não inicie outra cópia. Para execução manual, após
confirmar que os serviços não estão ativos:

```powershell
Set-Location 'C:\SisDoc'
npm run verificar-instalacao
if ($LASTEXITCODE -ne 0) { throw 'Corrija a etapa indicada antes de iniciar.' }
npm start
```

A configuração é lida de `C:\ProgramData\SisDoc\instalacao\config\aplicacao.json`
sem precisar de `SISDOC_CONFIG`. A API escuta a porta configurada (atualmente
`3443`) só em loopback; o acesso dos usuários continua no endereço Caddy
autorizado.

## Alterações de banco

Não há sistema de migrações: o banco foi criado pelo esquema e alterações de
estrutura são manuais. Antes de qualquer mudança em schema/dados reais:

1. Commit do estado atual do código (incluindo `esquema.sql` atualizado).
2. Backup verificado do banco ou das tabelas afetadas, armazenado fora do Git.

Só então aplique o script SQL revisado diretamente na instalação única, com
janela e serviços parados quando necessário. Não use `npm run setup` em uma
instalação existente. Confira health e `npm run verificar-instalacao` depois.

Não execute DROP, UPDATE/DELETE em massa, restauração ou alteração de colunas
existentes sem essas duas salvaguardas. Não aplique seeds ou importações
sintéticas no banco real.

## Histórico e Git

Use commits para registrar o histórico da única versão editável em `main`.
Não crie branches de staging, tags para promoção, cópias do projeto ou
procedimentos para promover mudanças entre ambientes. Tags/release antigos
permanecem apenas como histórico Git; não representam ambientes ativos.

Consulte [Operação](OPERACAO.md), [Progresso](PROGRESSO.md) e
[Invariantes](ia/INVARIANTES.md) para detalhes do sistema e do estado
operacional.
