# SisDoc

Sistema local para agilizar a busca de dados funcionais e a preparação de
declarações: DOF, DTC IPAM, DTC Comissionado e DTC INSS.

Destinado ao setor de Cadastro (analista/coordenador), com dados de referência
completos para DOF/DTC. O administrador da Informática tem acesso funcional
para revisão e operação de documentos existentes, mas não os cria.
A tela Importação reúne importação e exportação CSV/XLSX, com seleção de
schema Núcleo/Legado; Sincronização é separada. O cadastro é editado no
núcleo local com auditoria
([decisão 027](docs/decisoes/027-administracao-documentos-cadastro-legado.md)).

O assistente de Legado permite conferir colunas/valores, validar a conversão e
aplicar dados aceitos ao Núcleo para DOF/DTC, preservando valores existentes e
edições manuais. Dados de trabalho são exibidos completos a todos os perfis
autenticados; permissões de alteração/exportação permanecem separadas.
Veja [decisão 028](docs/decisoes/028-legado-operacional-e-conferencia.md).

**Autorizado para uso operacional local em 31/10/2026** ([decisão 021](docs/decisoes/021-autorizacao-operacional.md)),
nas funções existentes: consulta de servidores, cálculo, rascunhos, prévia e
conferência da DOF. As versões anteriores de emissão foram aprovadas em
31/10/2026 ([decisão 022](docs/decisoes/022-aprovacao-formal-e-emissao.md)).
Os novos formulários DOF/DTC seguem as referências oficiais locais, mas
**emissões v2 aguardam aprovação formal própria por tipo**; aprovações
anteriores e PDFs históricos foram preservados. Prévias novas estão
disponíveis sem validade oficial
([decisão 029](docs/decisoes/029-modelos-oficiais-versionados.md)). A
importação de planilhas e da base legada está disponível ao administrador
([dados e importação](docs/DADOS_E_IMPORTACAO.md)); backup automático ainda
não está implementado.

## Estado atual

- PostgreSQL permanente em loopback, banco `sisdoc` e papéis separados.
- Roda em Linux e Windows: API HTTP somente em `127.0.0.1`, HTTPS terminado
  no proxy Caddy ([decisão 036](docs/decisoes/036-portabilidade-tls-proxy-esquema.md)).
- Administrador inicial com troca obrigatória de senha; dados são carregados
  apenas por usuário autorizado (a existência de dados depende da instalação).
- Autenticação, usuários, auditoria, busca e fluxo provisório de rascunhos DOF.
- Lista inicial de servidores por matrícula em ordem natural crescente,
  50 vínculos por página, com CPF completo e busca por nome/CPF/matrícula.
- Layout inspirado no [protótipo](Modelos%20e%20Documentação/prototipo_SistemaWEB.jpeg):
  menu lateral, busca global, abas, editor com prévia à direita e totais fixos.
- Banco criado de uma vez pelo esquema consolidado (sem migrações incrementais);
  modelos de saída v2 cadastrados sem aprovação automática; renderizadores v1 e
  PDFs antigos preservados.
- Sincronização opcional, configurada fora do Git;
  nenhuma fonte é alterada pela edição de rascunhos.

## Instalação e uso

- **Instalação nova (Linux ou Windows):** siga [Instalação](docs/INSTALACAO_LOCAL.md).
  `npm run setup` cria o banco pelo esquema e a configuração, mas não instala
  PostgreSQL, Caddy nem certificados e não registra aprovação formal.
- **Uso diário:** [Como ligar](docs/COMO_LIGAR.md). Serviços: systemd no Linux,
  WinSW no Windows; modelos em `ops/`.
- **Ambiente único:** [Produção editável](docs/AMBIENTE_PRODUCAO.md).
  Código e build servido são mantidos no checkout `C:\SisDoc`.

No diretório do código já compilado, com a conta do serviço:

```sh
npm run verificar-instalacao
npm start
```

A configuração é lida de `%ProgramData%\SisDoc\instalacao\config\aplicacao.json`
(Windows) ou `/var/lib/sisdoc/config/aplicacao.json` (Linux); defina
`SISDOC_CONFIG` apenas para outra raiz. Se usar cache Chromium compartilhado,
mantenha `PLAYWRIGHT_BROWSERS_PATH` igual no diagnóstico e no início. O
diagnóstico não exporta nem altera dados e não autoriza emissão. Não há
`npm run migrar`: mudanças de schema são scripts revisados aplicados com
backup e janela. A aprovação formal da regra e do template é registrada por
tipo com `npm run aprovar-modelo -- DOF|DTC_IPAM|DTC_COMISSIONADO|DTC_INSS`;
veja [operação](docs/OPERACAO.md). Configuração, senhas, certificados e chaves
ficam fora do Git; não publique nem cole seus conteúdos em logs.

## Desenvolvimento e testes

Node.js 24 e npm, em Linux ou Windows. Em um novo checkout:

```sh
npm ci
npx playwright install chromium   # no Linux: --with-deps
npm run typecheck
npm test
```

Os testes usam dados sintéticos e PostgreSQL descartável, nunca o banco
configurado da instalação. Checkout e temporários precisam de caminhos ASCII
(no Windows, o executor usa o nome 8.3 quando preciso); consulte
[operação](docs/OPERACAO.md). A CI roda em Linux e Windows
(`.github/workflows/ci.yml`).

## Documentação

- [Pontos de memória e recapitulação rápida para agentes](docs/ia/RECAPITULACAO.md).
- [Arquitetura, revisão estrutural e etapas de modularização](docs/ARQUITETURA.md).
- [Avaliação técnica de UI/UX e melhorias por tela](docs/AVALIACAO_UI_UX.md).

- [Manual resumido: como ligar a aplicação](docs/COMO_LIGAR.md).
- [Instalação em Linux e Windows](docs/INSTALACAO_LOCAL.md).
- [Operação, controles e uso da interface](docs/OPERACAO.md).
- [Ambiente único — Produção](docs/AMBIENTE_PRODUCAO.md).
- [Dados e importação](docs/DADOS_E_IMPORTACAO.md).
- [Progresso e evidências de verificação](docs/PROGRESSO.md).
- [Contexto e convenções de construção](docs/ia/CONTEXTO.md).
- [Guia descritivo das declarações](Modelos%20e%20Documentação/guia_descritivo_declaracoes_funcionais_e_tempo_contribuicao.md).

Monorepo TypeScript: API NestJS em `apps/api`, interface React/Vite em
`apps/web`, contratos Zod, motor de cálculo e templates em `packages`.
O backend serve o build da interface por HTTP somente em `127.0.0.1`, atrás
do proxy HTTPS.
