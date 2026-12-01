# Infraestrutura e implantação

Escopo: arquitetura de execução, serviços, proxy e TLS, esquema do banco, configuração e inicialização, ambiente único de Produção, testes com recursos descartáveis e capacidade.

<a id="servicos-e-processos"></a>

## Monólito e serviços

**Decisão.** O SisDoc é um monólito local: PostgreSQL 16 e API NestJS (que também serve o build web) em loopback, atrás do proxy Caddy. Roda em Linux e Windows x64. Serviços: systemd no Linux (`ops/linux/sisdoc.service`, usuário dedicado, endurecimento como `NoNewPrivileges` e `ProtectSystem=strict`) e WinSW no Windows (`ops/windows/SisDoc.xml`, `SisDocCaddy.xml`, conta `LocalService`). A API inicia após o PostgreSQL; o Caddy após a API. IIS não é usado. Configurações, certificados, logs e PDFs ficam fora do checkout, com permissões restritas aplicadas pelo instalador.

**Motivo.** Instalação simples e portável, sem novas dependências, com privilégio mínimo.

**Consequências/limites.** O instalador chama `whoami.exe` e `icacls.exe` por caminho absoluto em `%SystemRoot%\System32`, para não executar homônimos do PATH.

Origem: decisões 031, 036

<a id="proxy-e-tls"></a>

## Proxy e TLS

**Decisão.**

- O TLS termina somente no Caddy (`ops/Caddyfile` único para os dois sistemas). A API escuta HTTP apenas em `127.0.0.1` e não tem bloco `tls` em `aplicacao.json`.
- O Caddy escuta na interface configurada: loopback para uso local, ou interface da LAN com regra de firewall restrita ao escopo de rede autorizado. Certificado e chave ficam fora do repositório, chave legível só pelo Caddy.
- `proxy.origemPublica` é obrigatório e é a `Origin` aceita (CSRF), junto com as listadas no opcional `proxy.origensAdicionais` (até 10, todas HTTPS e sem caminho; ex.: o nome no DNS e o IP do servidor). A comparação é exata. O proxy não reescreve `Origin` e cabeçalhos encaminhados não contornam CSRF. A sessão é por endereço: quem entra pelo IP e depois abre pelo nome entra de novo.
- O Caddy acrescenta o IP real em `X-Forwarded-For`; a API usa só o último item e só de conexões de loopback (ver [autenticação](fundacao-dados-e-seguranca.md#autenticacao-e-sessoes)).
- Cookie `__Host-` seguro e HSTS continuam válidos, pois o navegador fala HTTPS com o proxy.
- Banco e API nunca ficam expostos na rede; DNS público não é configurado.

**Motivo.** Um único ponto de TLS nos dois sistemas simplifica certificados e inicialização sem enfraquecer as proteções do navegador.

Origem: decisões 031, 032, 036

<a id="esquema-consolidado"></a>

## Esquema consolidado

**Decisão.** `apps/api/src/esquema/esquema.sql` é o estado final do banco (estrutura, funções, gatilhos, privilégios e dados iniciais) e a fonte da verdade. O instalador o aplica numa única transação do papel proprietário, em banco novo e vazio, com o papel do aplicativo parametrizado e o arquivo sempre com fim de linha LF. Não existe sistema de migrações nem `npm run migrar`; a API, ao iniciar, apenas confirma o acesso ao esquema. Mudanças de schema numa instalação existente são scripts SQL revisados, aplicados com backup verificado e janela, e `esquema.sql` é atualizado no mesmo commit. O instalador recusa banco não vazio.

**Motivo.** Eliminar a cadeia de migrações históricas e permitir instalar do zero em qualquer sistema com estado idêntico ao de Produção.

**Consequências/limites.** A tabela `seguranca.migracao` permanece no banco de Produção sem uso. Operações destrutivas ou irreversíveis no banco exigem commit prévio e backup verificado.

Origem: decisões 002, 035, 036

<a id="configuracao-e-inicializacao"></a>

## Configuração e inicialização

**Decisão.** `npm run setup` instala; `npm start` procura a configuração na raiz padrão (`%ProgramData%\SisDoc\instalacao` no Windows, `/var/lib/sisdoc` no Linux) ou em `SISDOC_CONFIG`. O provisionamento do banco fica em `%ProgramData%\SisDoc\provisionamento\banco.json` ou `/etc/sisdoc/provisionamento/banco.json`, ou em `SISDOC_PROVISIONAMENTO`. Segredos, chaves, tokens e senhas nunca entram no Git nem são impressos. `npm run verificar-instalacao` aceita Linux e Windows x64 e confere tabelas essenciais (não verifica certificado).

**Motivo.** Inicialização simplificada e portável.

Origem: decisões 022, 036

<a id="ambiente-unico-de-producao"></a>

## Ambiente único de Produção

**Decisão.** Há uma única instalação editável, Produção, com uma única base operacional. Não se criam homologação, staging, bancos operacionais paralelos nem fluxos de promoção entre instalações; releases Git são histórico, não instalações. Segredos, configuração, TLS, PDFs e logs ficam fora do Git por proteção, não como ambientes separados. Verificações de saúde somente leitura podem ser feitas em Produção; seeds e dados fictícios nunca são aplicados à base real.

**Motivo.** Simplicidade operacional para uma equipe pequena e uma única base de dados.

**Exceção.** Worktrees Git descartáveis são permitidos para desenvolvimento, build de verificação e testes: não executam serviço, não usam o banco nem a configuração real e são removidos ao fim do trabalho. O checkout de Produção só recebe código já testado, e o build nele acontece apenas no procedimento de atualização (invariante OP-01).

Origem: decisões 035, 036

<a id="testes-e-recursos-descartaveis"></a>

## Testes e recursos descartáveis

**Decisão.** Testes que precisam de banco ou arquivos usam PostgreSQL embarcado e diretórios descartáveis, nunca dados ou serviços operacionais. O executor aponta `SISDOC_CONFIG` e `SISDOC_PROVISIONAMENTO` para arquivos inexistentes, para nunca alcançar a instalação real. O PostgreSQL temporário exige caminhos ASCII: no Windows o executor troca caminhos com Unicode pelo nome curto 8.3; nos demais sistemas o caminho já precisa ser ASCII. O executor não move arquivos nem altera ferramentas globais. APIs externas são simuladas em loopback com dados fictícios. CI roda em Ubuntu e Windows (`.github/workflows/ci.yml`), exceto a auditoria visual, cuja baseline é do Windows de Produção.

**Motivo.** Isolar totalmente testes de Produção e manter portabilidade.

Origem: decisões 001, 025, 035, 036

<a id="capacidade"></a>

## Capacidade

**Decisão.** O limite de 50 é de itens por página, não de usuários ou sessões. Pool de 10 conexões com timeout de aquisição de 5 s. Critério de aceite da carga de consulta (64 sessões concorrentes por perfil e misto, autenticação, busca e referências com 20 mil vínculos fictícios): zero erros, p95 abaixo de 5 s, máximo abaixo de 10 s e fila do pool drenada.

**Motivo.** Ter um critério verificável de desempenho para a carga de consulta típica.

**Consequências/limites.** Não cobre emissão simultânea de PDFs, sessões prolongadas, dados reais nem acesso por rede, que exigem aferição própria.

**Em aberto.** Gate de cinco segundos da solicitação de emissão até o PDF disponível não foi aferido ponta a ponta.

Origem: decisões 018, 020, 026
