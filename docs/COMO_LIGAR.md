# Como ligar o SisDoc

Manual resumido para uma instalação já configurada, em Linux ou Windows.
A aplicação tem duas partes:

- **API** (`npm start`): escuta HTTP somente em `127.0.0.1`, na porta do campo
  `porta` de `aplicacao.json`;
- **proxy Caddy**: atende os usuários em HTTPS e encaminha para a API.

Os usuários sempre acessam o endereço do proxy (`proxy.origemPublica`), nunca
a porta da API. Não execute `npm run setup` para ligar uma instalação existente.
Para a instalação única desta VM, veja também
[Ambiente único — Produção](AMBIENTE_PRODUCAO.md).

## 1. Inicie os serviços

### Windows (WinSW)

Em PowerShell elevado; o proxy depende da API:

```powershell
Get-Service -Name 'SisDoc', 'SisDocCaddy'
Start-Service -Name 'SisDoc'
Start-Service -Name 'SisDocCaddy'
```

### Linux (systemd)

```sh
sudo systemctl start sisdoc caddy
systemctl status sisdoc caddy
```

Se já estiverem ativos, não inicie outra cópia.

### Sem serviço (manual)

No diretório do código já compilado, com a mesma conta do serviço:

```sh
npm run verificar-instalacao   # diagnóstico somente leitura
npm start                      # Ctrl+C encerra
```

A configuração é encontrada automaticamente na raiz padrão:

| Sistema | Arquivo |
|---|---|
| Windows | `%ProgramData%\SisDoc\instalacao\config\aplicacao.json` |
| Linux | `/var/lib/sisdoc/config/aplicacao.json` |

Defina `SISDOC_CONFIG` só se a instalação usar outra raiz. Não use o modo
manual ao mesmo tempo que o serviço. Se usar cache Chromium compartilhado,
mantenha `PLAYWRIGHT_BROWSERS_PATH` igual no diagnóstico e no início.

## 2. Acesse a aplicação

Abra o endereço HTTPS do proxy configurado em `proxy.origemPublica`
(nesta VM, **https://192.168.70.26/**). O navegador precisa confiar no
certificado usado pelo Caddy.

## 3. Se não abrir

- **Já está ligado:** se o endereço abrir, não execute outra cópia.
  `Não foi possível escutar em 127.0.0.1:<porta>` indica porta ocupada; não
  encerre processos desconhecidos.
- **Banco indisponível:** o PostgreSQL 16 deve iniciar com o sistema.
  - Windows: `Get-Service -Name 'postgresql-x64-16'` (e `Start-Service` elevado);
  - Linux: `systemctl status postgresql`.
- **`não contém o esquema do SisDoc`:** a configuração aponta para um banco que
  não foi criado pelo instalador. Confira o banco configurado; não rode setup
  sobre um banco existente.
- **Erro de configuração:** a mensagem indica o caminho procurado. Solicite
  revisão à Informática; não apague configurações.
- **Aviso de certificado no navegador:** o certificado é do Caddy
  (`SISDOC_TLS_CERT`). Não ignore o aviso; corrija a confiança na CA.
- **Chromium indisponível:** o worker de PDF precisa dele mesmo que a
  interface abra. Use a mesma conta/cache da instalação.
- **Emissão bloqueada:** confira processo, conferência e aprovação específica
  da regra/template v2. Ligar a aplicação não concede aprovação.

## Desligar e reiniciar

Windows (PowerShell elevado):

```powershell
Stop-Service -Name 'SisDocCaddy'
try { Restart-Service -Name 'SisDoc' -ErrorAction Stop } finally { Start-Service -Name 'SisDocCaddy' }
Get-Service -Name 'SisDoc', 'SisDocCaddy'
```

Linux:

```sh
sudo systemctl restart sisdoc && sudo systemctl reload caddy
```

Após reiniciar, confira `https://<endereço do proxy>/api/v1/health` (200) e
uma rota privada sem sessão (401). Depois de alterar o código, faça o build e
reinicie conforme o [guia da instalação única](AMBIENTE_PRODUCAO.md).
