# Instalação e operação do servidor

Guia único para instalar, ligar, atualizar, fazer backup, preservar usuários,
configurar o pull e trocar o banco do SisDoc em Linux ou Windows (x64,
Node.js 24). O formato de instalação está registrado na
decisão [036](decisoes/infraestrutura-e-implantacao.md#esquema-consolidado).

```text
navegador ──HTTPS──> Caddy (proxy.origemPublica) ──HTTP──> API 127.0.0.1:<porta> ──> PostgreSQL 16 em loopback
```

- O TLS termina no Caddy. A API não usa certificado: escuta HTTP somente em
  `127.0.0.1`, na porta do campo `porta` de `aplicacao.json` (3443 nos modelos
  de `ops/`).
- Os usuários acessam sempre o endereço do proxy (`proxy.origemPublica`, campo
  obrigatório), nunca a porta da API.
- O banco é criado de uma vez pelo esquema consolidado
  (`apps/api/src/esquema/esquema.sql`), no modelo de
  [DADOS_SISDOC.md](DADOS_SISDOC.md). Não há migrações nem `npm run migrar`;
  ao iniciar, a API apenas confirma que o banco contém o esquema do SisDoc.
- O cadastro de servidores só entra pela importação do arquivo no layout
  SisDoc e pelo pull da API externa (seção 11). Não há edição manual do
  cadastro nem planilha legada.

## 1. Pré-requisitos

| Item | Linux | Windows |
|---|---|---|
| Sistema | x64 com systemd | Windows / Windows Server x64, NTFS |
| Node.js | 24 x64 e npm | 24 x64 e npm |
| PostgreSQL | 16, escutando só em loopback, autenticação por senha (SCRAM-SHA-256) | idem (serviço `postgresql-x64-16`) |
| Proxy | Caddy 2 (pacote da distribuição) | Caddy 2 + WinSW |
| Chromium (PDF) | `npx playwright install --with-deps chromium` | `npx playwright install chromium` |
| Conta do serviço | usuário sem privilégios (ex.: `sisdoc`) | conta sem privilégios, informada por SID (ex.: LocalService) |

Prepare também:

- um banco **vazio** e dois papéis PostgreSQL distintos: o **proprietário** do
  banco e o login do **aplicativo**, sem superusuário, `CREATEDB`,
  `CREATEROLE`, replicação, `BYPASSRLS` nem associação a outros papéis. Senhas
  desses papéis têm no mínimo 12 caracteres;
- uma lista local, não vazia, de senhas comuns (arquivo de texto fora do
  repositório), legível pela conta do serviço;
- certificado e chave do servidor **somente para o Caddy**, válidos para o
  nome/IP de acesso e confiáveis nos navegadores;
- checkout e pasta temporária com caminhos ASCII se os testes forem rodados
  na máquina (no Windows, o executor usa o nome 8.3 quando preciso).

## 2. Caminhos padrão

| Recurso | Windows | Linux |
|---|---|---|
| Raiz da instalação | `%ProgramData%\SisDoc\instalacao` | `/var/lib/sisdoc` |
| Configuração e chaves | `%ProgramData%\SisDoc\instalacao\config\aplicacao.json` | `/var/lib/sisdoc/config/aplicacao.json` |
| Provisionamento (papel proprietário) | `%ProgramData%\SisDoc\provisionamento\banco.json` | `/etc/sisdoc/provisionamento/banco.json` |
| PDFs | `pdf.diretorio`; se ausente, `<raiz>\pdf` | idem, `<raiz>/pdf` |

- `SISDOC_CONFIG` (caminho absoluto) sobrepõe o arquivo de configuração;
  `SISDOC_PROVISIONAMENTO` sobrepõe o provisionamento. Com a raiz padrão,
  nenhuma variável é necessária.
- A configuração, a lista de senhas, a credencial de sincronização e a pasta
  de PDFs precisam ficar **fora do repositório**; a API recusa caminhos
  dentro do checkout.
- O provisionamento é usado só por `npm run aprovar-modelo` e por
  `npm run recriar-banco`. Formato: `host`, `porta`, `nome`,
  `proprietario{usuario,senha}` e `aplicativo{usuario,senha}` (a chave antiga
  `migracao` ainda é aceita no lugar de `proprietario`). O setup não cria esse
  arquivo; restrinja sua leitura ao administrador.
- O banco cifrado **depende das chaves** de `aplicacao.json`: sem elas, CPF e
  demais dados cifrados ficam ilegíveis. Guarde-as junto com o backup, nunca
  no Git.

O setup cria em `<raiz>` as pastas `config`, `pdf`, `logs`, `backup` e
`chromium`, com permissões restritas: o administrador controla a raiz; a conta
do serviço lê a configuração e só grava em `pdf` e `logs`; `backup` fica fora
do alcance do serviço. No Windows isso é feito por ACL (`icacls`); no Linux por
dono e modo (`chown`/`chmod`), exigindo `sudo` — sem root só é aceita a
instalação de usuário único, com o próprio usuário como conta de serviço.

## 3. Instalação nova

1. Prepare PostgreSQL, os dois papéis e o banco vazio do proprietário.
2. No checkout: `npm ci` e instale o Chromium. Para que o serviço encontre o
   navegador, instale-o com `PLAYWRIGHT_BROWSERS_PATH` apontando para a pasta
   usada pelo serviço (por exemplo `<raiz>/chromium`).
3. Execute `npm run setup` em terminal interativo (Linux: `sudo npm run setup`).
   O comando faz o build e pergunta: raiz (padrão sugerido), porta HTTP da API,
   porta do PostgreSQL, banco, papel proprietário e senha, papel do aplicativo
   e senha, **endereço HTTPS público do proxy** (ex.: `https://sisdoc.local`),
   conta do serviço (SID no Windows, usuário no Linux), lista de senhas e
   máscaras de processo opcionais. Em seguida pede o **arquivo de usuários**
   exportado de outra instalação (seção 10): com arquivo, pede o SHA-256
   impresso na exportação; com a resposta vazia, pede matrícula, nome e senha
   do administrador inicial. Por fim exige digitar `CRIAR`. Senhas não são
   aceitas por argumento e não aparecem no terminal.
4. O setup recusa raiz existente, raiz dentro do checkout ou do perfil pessoal,
   banco não vazio, PostgreSQL diferente do 16 ou fora de loopback,
   autenticação sem senha e papel do aplicativo com privilégios. Numa única
   transação ele aplica `esquema.sql`, grava os usuários do arquivo ou cria o
   administrador (troca de senha obrigatória no primeiro acesso) e grava
   `config/aplicacao.json` com chaves novas de cifra e HMAC. Não instala
   PostgreSQL, Caddy, certificados ou serviços, não importa servidores, não
   configura o pull e não registra aprovação de modelos. Se avisar que o
   estado do banco é incerto, preserve a raiz e verifique o banco antes de
   tentar de novo.
5. Configure o Caddy (seção 5) e registre os serviços (seção 4).
6. Rode `npm run verificar-instalacao` com a conta do serviço (seção 7).
7. Faça o primeiro login pelo endereço do proxy. O administrador criado no
   setup troca a senha nesse acesso; usuários preservados entram com as
   senhas que já tinham.
8. O banco começa **sem servidores**. Faça a primeira carga do arquivo no
   layout SisDoc (**Administração → Importação** ou `npm run importacao`;
   ver [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md)) e, se houver API
   externa, configure o pull (seção 11).
9. A emissão continua bloqueada até a aprovação formal por tipo
   (`npm run aprovar-modelo`; ver [Operação](OPERACAO.md)).

Nunca execute `npm run setup` sobre uma instalação existente. Para trocar o
banco de uma instalação em uso, use `npm run recriar-banco` (seção 12).

## 4. Serviços

### Linux (systemd)

[`ops/linux/sisdoc.service`](../ops/linux/sisdoc.service) supõe código em
`/opt/sisdoc`, usuário `sisdoc`, raiz padrão e Chromium em
`/var/lib/sisdoc/chromium`; o serviço só grava em `pdf` e `logs`.

```sh
sudo cp ops/linux/sisdoc.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now sisdoc caddy
```

Ajuste caminhos e conta na unidade se a instalação for diferente; com raiz fora
do padrão, acrescente `Environment=SISDOC_CONFIG=...`.

### Windows (WinSW)

[`ops/windows/SisDoc.xml`](../ops/windows/SisDoc.xml) (API, depende de
`postgresql-x64-16`) e [`SisDocCaddy.xml`](../ops/windows/SisDocCaddy.xml)
(Caddy, depende de `SisDoc`) rodam sob LocalService. Antes de registrar,
substitua os valores `REPLACE_WITH_*` e confira `workingdirectory`,
`PLAYWRIGHT_BROWSERS_PATH` e `logpath` contra os caminhos reais da
instalação. Registre cada serviço com o executável do WinSW renomeado ao lado
do XML (`SisDoc.exe install`, `SisDocCaddy.exe install`). Ordem de
dependência: PostgreSQL → SisDoc → SisDocCaddy.

## 5. Proxy Caddy

[`ops/Caddyfile`](../ops/Caddyfile) serve Linux e Windows e é configurado por
variáveis de ambiente do serviço do Caddy:

| Variável | Uso |
|---|---|
| `SISDOC_PROXY_HOST` | nome/IP do certificado; deve corresponder a `proxy.origemPublica` |
| `SISDOC_PROXY_BIND` | interface de escuta (`127.0.0.1` só local; IP da LAN para a rede) |
| `SISDOC_TLS_CERT` / `SISDOC_TLS_KEY` | certificado e chave, fora do repositório; a chave legível só pelo Caddy |
| `SISDOC_API_PORT` | porta HTTP da API (campo `porta` de `aplicacao.json`) |

No Windows, o XML espera o arquivo em `C:\ProgramData\SisDoc\proxy\Caddyfile`.
No Linux, use o arquivo como Caddyfile do serviço `caddy` do pacote e defina
as variáveis por `systemctl edit caddy`.

O Caddy acrescenta o IP real do cliente em `X-Forwarded-For`; a API usa só o
último item e só de conexões em loopback. Não reescreva `Origin`: a API
recusa escritas cuja origem não seja `proxy.origemPublica` nem uma das
`proxy.origensAdicionais`. Para acesso pela LAN, libere a porta 443 no
firewall apenas para o escopo de rede autorizado.

Para atender por mais de um endereço (por exemplo, o nome no DNS e o IP),
declare um bloco de site por endereço no Caddyfile, todos com o mesmo
`reverse_proxy`, e liste os endereços extras em `aplicacao.json`:

```json
"proxy": {
  "origemPublica": "https://sisdoc.exemplo",
  "origensAdicionais": ["https://192.0.2.10"]
}
```

O login vale para o endereço usado: quem entra pelo IP e depois abre pelo
nome entra de novo. Reinicie o serviço SisDoc depois de alterar o arquivo.

## 6. Ligar, desligar e reiniciar

Se o endereço do proxy já abre, não inicie outra cópia.

| Ação | Windows (PowerShell elevado) | Linux |
|---|---|---|
| Estado | `Get-Service -Name 'SisDoc','SisDocCaddy'` | `systemctl status sisdoc caddy` |
| Ligar | `Start-Service SisDoc; Start-Service SisDocCaddy` | `sudo systemctl start sisdoc caddy` |
| Desligar | `Stop-Service SisDocCaddy; Stop-Service SisDoc` | `sudo systemctl stop caddy sisdoc` |
| Reiniciar a API | `Stop-Service SisDocCaddy; try { Restart-Service SisDoc -ErrorAction Stop } finally { Start-Service SisDocCaddy }` | `sudo systemctl restart sisdoc && sudo systemctl reload caddy` |

Sem serviço (diagnóstico pontual), no diretório do código compilado e com a
mesma conta do serviço — nunca ao mesmo tempo que o serviço:

```sh
npm run verificar-instalacao
npm start          # Ctrl+C encerra
```

Se usar cache Chromium compartilhado, mantenha `PLAYWRIGHT_BROWSERS_PATH`
igual no diagnóstico e no início.

Depois de ligar ou reiniciar, confira `https://<proxy>/api/v1/health`
(200) e uma rota privada sem sessão, por exemplo `/api/v1/servidores` (401).

### Se não abrir

- **`Não foi possível escutar em 127.0.0.1:<porta>`:** porta ocupada,
  provavelmente por outra cópia. Não encerre processos desconhecidos.
- **Banco indisponível:** o PostgreSQL 16 deve iniciar com o sistema
  (`Get-Service postgresql-x64-16` / `systemctl status postgresql`).
- **`não contém o esquema do SisDoc`:** a configuração aponta para um banco
  não criado pelo instalador. Confira o banco; não rode setup sobre ele.
- **Erro de configuração:** a mensagem indica o caminho procurado. Não apague
  configurações; peça revisão à Informática.
- **Aviso de certificado no navegador:** o certificado é o do Caddy. Não
  ignore o aviso; corrija a confiança na CA ou o nome do certificado.
- **Chromium indisponível:** a interface abre, mas o worker de PDF falha. Use
  a mesma conta e o mesmo `PLAYWRIGHT_BROWSERS_PATH` da instalação.
- **Emissão bloqueada:** confira processo, conferência e aprovação do modelo
  do tipo. Ligar a aplicação não concede aprovação.

## 7. Verificação da instalação

`npm run verificar-instalacao` (sem argumentos, com a conta do serviço) exige
Linux/Windows x64 e Node 24 e confere, nesta ordem: build, configuração
externa e `proxy.origemPublica`, lista de senhas não vazia, pasta de PDF
acessível para leitura e escrita, abertura do Chromium, PostgreSQL 16 em
loopback, login do aplicativo sem privilégios e as tabelas essenciais do
esquema (numa transação `READ ONLY`). Informa ainda a situação
(`REGISTRADA`/`PENDENTE`) da aprovação de cada template vigente e se há
máscaras de processo configuradas.

O diagnóstico não exporta nem altera dados, não inicia a API e não autoriza
emissão. Não certifica permissões de pastas, o certificado do proxy,
integridade de PDFs/dados nem a confiança do navegador. Em falha, informa a
etapa sem imprimir segredos.

## 8. Atualizar uma instalação existente

1. Confirme que a versão nova está commitada e foi testada fora da Produção
   (worktree descartável; invariante OP-01).
2. Se a versão alterar a estrutura do banco, obtenha antes um backup
   verificado (seção 9) e siga a invariante OP-03: script SQL revisado,
   aplicado com os serviços parados, e `esquema.sql` atualizado no mesmo
   commit.
3. Pare o Caddy e depois a API.
4. Atualize o código no checkout da instalação (por exemplo `git pull`).
5. `npm ci`
6. `npm run build` — frontend, API e templates precisam ser publicados juntos,
   porque os hashes da CSP correspondem aos estilos das prévias.
7. Suba a API e depois o Caddy.
8. Confira o health (200), uma rota privada sem sessão (401) e
   `npm run verificar-instalacao`.

Windows (PowerShell elevado, no checkout da instalação):

```powershell
Stop-Service SisDocCaddy; Stop-Service SisDoc
git pull
npm ci
npm run build
Start-Service SisDoc; Start-Service SisDocCaddy
npm run verificar-instalacao
```

Linux:

```sh
sudo systemctl stop caddy sisdoc
cd /opt/sisdoc && git pull && npm ci && npm run build
sudo systemctl start sisdoc caddy
npm run verificar-instalacao
```

Alterações em `aplicacao.json` (máscaras de processo, bloco `sincronizacao`)
exigem reiniciar a API. Não use `npm run setup` para atualizar.

## 9. Backup e restauração (manual)

Não há backup automático. Uma captura completa tem três partes, que devem
ser da mesma ocasião:

1. **Banco:** com o papel proprietário,
   `pg_dump -Fc -h 127.0.0.1 -p <porta> -U <proprietario> -d <banco> -f <raiz>/backup/sisdoc-AAAAMMDD.dump`.
   Confira que o arquivo é legível com `pg_restore --list <arquivo>`.
2. **Configuração e chaves:** `config/aplicacao.json` (e o provisionamento).
3. **PDFs:** a pasta `pdf.diretorio`.

O dump contém dados pessoais e, junto com as chaves, permite decifrá-los:
guarde em local protegido, fora do Git e fora do alcance da conta do serviço.

Restauração (com os serviços parados):

1. Crie um banco vazio do mesmo proprietário, com os mesmos papéis existentes.
2. `pg_restore -h 127.0.0.1 -p <porta> -U <proprietario> -d <banco> --single-transaction --exit-on-error <arquivo>`.
3. Restaure `aplicacao.json` com as **mesmas chaves** da captura e a pasta de
   PDFs.
4. Suba a API e o Caddy e confira health e `npm run verificar-instalacao`.

Não rode setup sobre um banco restaurado, não reimporte o arquivo de carga
para reconstruí-lo (usuários, aprovações, numeração, documentos e auditoria
não estão nele) e não faça ensaios de restauração no banco de Produção
(invariante OP-02).

## 10. Usuários preservados (`npm run exportar-usuarios`)

Para levar os usuários de uma instalação para um banco novo sem redefinir
senhas (contrato
[usuarios-e-instalacao.md](../specs/000-baseline/contracts/usuarios-e-instalacao.md)):

1. Na instalação atual, com o código compilado e como administrador (Linux:
   `sudo`), rode `npm run exportar-usuarios`. O comando só lê o banco, com a
   configuração da instalação, e grava
   `<raiz>/backup/usuarios-AAAAMMDD-HHMMSS.json`.
2. Anote o **SHA-256** impresso no terminal: o setup o pede para aceitar o
   arquivo.
3. No `npm run setup` da instalação nova (seção 3), informe o caminho
   absoluto do arquivo e o SHA-256.

O arquivo (formato `sisdoc-usuarios/1`) traz, de cada usuário, matrícula,
nome, e-mail, papel, hash da senha, se está ativo e se a troca de senha é
obrigatória; não traz sessões, bloqueios de login nem auditoria. O setup
recusa o arquivo se o SHA-256 não conferir, se houver matrícula repetida ou
se não houver ao menos um administrador ativo; com o arquivo aceito, não cria
o administrador interativo. O arquivo contém os hashes das senhas: guarde-o
como o backup, fora do Git e fora do alcance da conta do serviço.

## 11. Pull da API externa (bloco `sincronizacao`)

O setup não configura o pull. Sem o bloco `sincronizacao` em
`config/aplicacao.json`, a tela **Administração → Sincronização** avisa que o
pull não está configurado, os botões de pull ficam desabilitados e não há
agenda. Para ligar, acrescente o bloco e reinicie a API (seção 6):

```json
"sincronizacao": {
  "url": "https://<api-externa>",
  "credencialArquivo": "<caminho absoluto do arquivo do token>"
}
```

| Campo | Padrão | Uso |
|---|---|---|
| `url` | — | endereço base da API (HTTP ou HTTPS), sem credenciais, parâmetros nem fragmento |
| `credencialArquivo` | — | opcional; caminho absoluto, fora do repositório, do arquivo com o token *Bearer* (8 a 4096 caracteres ASCII visíveis), legível pela conta do serviço; sem ele, as requisições saem sem `Authorization` |
| `intervaloMinutos` | 720 (12 h) | intervalo entre pulls incrementais (5 a 10080); ignorado quando há `horarios` |
| `horarios` | — | horários fixos do dia no relógio do servidor, ex.: `["06:00", "18:00"]` |
| `limitePagina` | 50 | itens por página pedidos à API (1 a 50) |
| `timeoutMs` | 10000 | tempo-limite de cada requisição (100 a 60000) |
| `pausaDisjuntorMinutos` | 15 | suspensão do pull depois de 5 falhas seguidas (1 a 1440) |
| `esperaRepeticaoMs` | 1000 | espera entre repetições de falhas temporárias (10 a 60000) |

- O primeiro pull, sem cursor guardado, é feito como completo: deixe-o cair
  fora do horário de uso ou peça-o manualmente nesse horário. Se o serviço
  estiver parado na hora prevista, a API faz um único pull de recuperação ao
  subir.
- Na mesma tela, o administrador pode pedir **Pull incremental agora** ou
  **Pull completo agora**. Pulls com mudanças ou ocorrências viram uma carga
  em **Administração → Importação**, com relatório e desfazer.
- O contrato esperado da API está em
  [api-pull.md](../specs/000-baseline/contracts/api-pull.md); o comportamento
  e as ocorrências, em [DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md).

## 12. Troca do banco de uma instalação em uso (`npm run recriar-banco`)

`npm run recriar-banco` substitui o banco de uma instalação existente por um
banco novo no modelo de [DADOS_SISDOC.md](DADOS_SISDOC.md), preservando só os
usuários e as senhas. Roda em terminal interativo, no checkout em `main` sem
alterações locais e já compilado. Além das confirmações, pergunta só a
conta do serviço (SID no Windows, usuário no Linux); o resto vem da
configuração atual e do provisionamento. Ele faz o backup (`pg_dump -Fc`) e o verifica por
restauração completa num PostgreSQL temporário, exporta os usuários no
formato da seção 10, pede confirmação antes de cada passo destrutivo,
esvazia o banco, arquiva a instalação atual como `<raiz>-anterior-<data>`
(na raiz padrão do Windows, `instalacao-anterior-<data>`), roda o setup com
o arquivo de usuários, sobe os serviços e confere health, usuários,
estrutura e o login de um operador. Se algo falhar depois da parada dos
serviços, oferece a reversão.

Requisitos verificados antes de qualquer mudança:

- serviços presentes (`SisDoc`, `SisDocCaddy` e `postgresql-x64-16` no
  Windows; `sisdoc`, `caddy` e `postgresql` no Linux);
- provisionamento (seção 2) legível e apontando para o mesmo banco e porta de
  `aplicacao.json`;
- `pg_dump`, `pg_restore`, `initdb` e `pg_ctl` do PostgreSQL 16, por padrão em
  `C:\Program Files\PostgreSQL\16\bin` (Windows) ou
  `/usr/lib/postgresql/16/bin` (Linux); `SISDOC_PG_BIN` sobrepõe;
- Caddyfile em `C:\ProgramData\SisDoc\proxy\Caddyfile` (Windows) ou
  `/etc/caddy/Caddyfile` (Linux); `SISDOC_CADDYFILE` sobrepõe;
- espaço livre em disco de pelo menos 3 vezes o tamanho do banco.

A configuração nova recebe chaves de cifra e HMAC novas e herda da anterior
só a porta, o banco, o papel do aplicativo, `proxy.origemPublica`, a lista de
senhas e as máscaras de processo. Depois da troca, reconfigure o pull (seção
11) e, se existia, `pdf.diretorio`; faça a primeira carga e registre a
aprovação de cada modelo (`npm run aprovar-modelo`).

O roteiro completo (antes, durante, depois e reversão) está em
[OPERACAO.md](OPERACAO.md#troca-do-banco-da-produção-npm-run-recriar-banco)
e o contrato em
[troca-producao.md](../specs/000-baseline/contracts/troca-producao.md). Use o
comando só com autorização explícita do responsável e depois de o roteiro
passar no ensaio em ambiente descartável
([ensaio-troca.md](../specs/000-baseline/ensaio-troca.md)). A troca do banco
da Produção ainda não foi executada.

## 13. Instalação de Produção

Há uma única instalação operacional, chamada Produção, em Windows: o checkout
`C:\SisDoc` (branch `main`) é o código servido, com a raiz padrão
`C:\ProgramData\SisDoc\instalacao`. API e Caddy são os serviços `SisDoc` e
`SisDocCaddy` sob LocalService; a API escuta `127.0.0.1:3443` e o Caddy atende
a LAN em HTTPS (porta 443), com regra de firewall em escopo restrito. O
endereço de acesso é o `proxy.origemPublica` da configuração.

Não há Homologação, staging nem promoção entre instalações. O checkout de
Produção não é usado para desenvolvimento, builds de verificação ou testes:
eles são feitos em worktree descartável, e em `C:\SisDoc` o build só ocorre
dentro do procedimento de atualização (seção 8), com os serviços parados.
Não insira dados fictícios no banco real. Ver
[Invariantes](ia/INVARIANTES.md) (OP-01 a OP-06).
