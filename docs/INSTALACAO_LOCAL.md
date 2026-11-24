# Instalação (Linux e Windows)

Guia para criar uma **instalação nova**. Para ligar uma instalação existente,
use [Como ligar](COMO_LIGAR.md); nunca execute o setup sobre um banco ou raiz
existentes. A decisão que definiu este formato é a
[036](decisoes/036-portabilidade-tls-proxy-esquema.md).

## Arquitetura da instalação

```text
navegador ──HTTPS──> Caddy (proxy.origemPublica) ──HTTP──> API 127.0.0.1:<porta> ──> PostgreSQL 16 127.0.0.1
```

- O TLS termina no Caddy; a API só escuta em loopback e valida `Origin`
  contra `proxy.origemPublica`, com cookie `__Host-` seguro e CSRF.
- O IP do cliente (limites de login e auditoria) vem do último item de
  `X-Forwarded-For`, aceito somente de conexões em loopback.
- O banco é criado de uma vez pelo esquema consolidado
  (`apps/api/src/esquema/esquema.sql`); não há migrações incrementais.

## Requisitos

| Item | Linux | Windows |
|---|---|---|
| Sistema | x64 com systemd | Windows / Windows Server x64, NTFS |
| Node.js | 24 x64 e npm | 24 x64 e npm |
| PostgreSQL | 16, escuta somente em loopback, SCRAM-SHA-256 | idem (`postgresql-x64-16`) |
| Proxy | Caddy 2 (pacote da distribuição) | Caddy 2 + WinSW |
| Chromium (PDF) | `npx playwright install --with-deps chromium` | `npx playwright install chromium` |
| Conta do serviço | usuário sem privilégios (ex.: `sisdoc`) | conta sem privilégios (ex.: LocalService, por SID) |

Também são necessários:
- dois papéis PostgreSQL: um **proprietário** do banco vazio e um do
  **aplicativo** sem privilégios administrativos;
- uma lista local de senhas comuns (arquivo de texto, fora do repositório);
- certificado e chave do servidor para o **Caddy**, confiáveis nos navegadores.

## Raiz da instalação

| Sistema | Raiz padrão | Configuração |
|---|---|---|
| Windows | `%ProgramData%\SisDoc\instalacao` | `…\config\aplicacao.json` |
| Linux | `/var/lib/sisdoc` | `/var/lib/sisdoc/config/aplicacao.json` |

O setup cria `config`, `pdf`, `logs`, `backup` e `chromium` com permissões
restritas: o administrador controla a raiz, a conta do serviço só lê a
configuração e só grava em `pdf` e `logs`; `backup` fica fora do alcance do
serviço. No Windows isso é feito por ACL (`icacls`); no Linux por dono e modo
(`chown`/`chmod`, exigindo `sudo` — sem root, só é aceita instalação de
usuário único, com o próprio usuário como conta de serviço).

Usando a raiz padrão, `npm start` encontra a configuração sozinho; com outra
raiz, defina `SISDOC_CONFIG` no serviço.

## Passo a passo

1. Prepare PostgreSQL, os dois papéis e o banco vazio do proprietário.
2. No código: `npm ci`, instale o Chromium e rode `npm run build`.
3. Execute `npm run setup` em terminal interativo (Linux: `sudo npm run setup`).
   O instalador pergunta raiz, porta da API, banco e papéis, **endereço HTTPS
   público do proxy**, conta do serviço (SID no Windows, usuário no Linux),
   lista de senhas, máscaras de processo e o administrador inicial. Senhas não
   são aceitas por argumento e não aparecem no terminal. Ao final ele:
   - cria o banco pelo esquema consolidado, numa única transação;
   - cria o administrador com troca de senha obrigatória;
   - gera chaves novas de cifra/HMAC em `config/aplicacao.json`.
4. Configure o proxy com [`ops/Caddyfile`](../ops/Caddyfile)
   (`SISDOC_PROXY_HOST`, `SISDOC_PROXY_BIND`, `SISDOC_TLS_CERT`,
   `SISDOC_TLS_KEY`, `SISDOC_API_PORT`).
5. Registre os serviços:
   - Linux: copie [`ops/linux/sisdoc.service`](../ops/linux/sisdoc.service)
     para `/etc/systemd/system/`, ajuste caminhos se necessário e
     `systemctl enable --now sisdoc caddy`;
   - Windows: use [`ops/windows/SisDoc.xml`](../ops/windows/SisDoc.xml) e
     [`SisDocCaddy.xml`](../ops/windows/SisDocCaddy.xml) com WinSW.
6. Rode `npm run verificar-instalacao` com a conta do serviço.
7. Primeiro login do administrador (troca de senha) pelo endereço do proxy.

O setup não instala PostgreSQL, Caddy, certificados ou serviços, e não registra
aprovação de modelos: a emissão continua bloqueada até a aprovação formal por
tipo (`npm run aprovar-modelo -- DOF|DTC_IPAM|DTC_COMISSIONADO|DTC_INSS`).

## Arquivos fora do repositório

| Recurso | Onde |
|---|---|
| Configuração e chaves cifra/HMAC | `<raiz>/config/aplicacao.json` |
| Provisionamento (papel proprietário, usado por `aprovar-modelo` e pela CLI de importação) | Windows `%ProgramData%\SisDoc\provisionamento\banco.json`; Linux `/etc/sisdoc/provisionamento/banco.json`; ou `SISDOC_PROVISIONAMENTO` |
| PDFs | `pdf.diretorio`; se ausente, `<raiz>/pdf` |
| Certificado e chave TLS | só na configuração do Caddy |
| Lista de senhas comuns | `seguranca.listaSenhas` |
| Credencial opcional de sincronização | `sincronizacao.credencialArquivo` |

O provisionamento aceita a chave `proprietario` (ou `migracao`, de arquivos
anteriores). O banco cifrado **depende das chaves da configuração**: guarde-as
junto com o backup do banco e dos PDFs, nunca no Git.

## Mudanças de schema

Não há mais `npm run migrar`. Alterações de estrutura em uma instalação
existente são feitas por script SQL revisado, com o serviço parado, commit do
código e backup verificado (invariante OP-03). Atualize também `esquema.sql`
para que instalações novas nasçam iguais.
