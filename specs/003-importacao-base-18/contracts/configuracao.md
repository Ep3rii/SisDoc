# Contrato: configuração da instalação (`aplicacao.json`)

Bloco novo `importacao`, validado por Zod em `packages/contratos/src/configuracao.ts` como os
demais. Campo fora do schema continua impedindo o serviço de subir. Decisões em
[research.md](../research.md) R1, R2, R18 e R22.

## 1. Bloco `importacao` (opcional)

| Campo                     | Padrão                            | Faixa e observação                                                                                                         |
| ------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `diretorioPacotes`        | obrigatório quando o bloco existe | Caminho absoluto, fora do repositório e fora de `pdf.diretorio`; o pacote recebido fica aqui só durante a leitura (FR-067) |
| `base18Liberada`          | `false`                           | Liga o envio e a gravação da base (R22). Na Produção, só o responsável liga, depois do SC-012                              |
| `ambiente`                | `"producao"`                      | `"producao"` ou `"teste"`; com `"teste"`, a CLI roda sem a liberação (medição e aceite no servidor de teste)               |
| `memoriaProcessoMb`       | 512                               | 256 a 2048; `--max-old-space-size` do processo filho                                                                       |
| `pausaEntreLotesMs`       | 0                                 | 0 a 5000; folga entre lotes, se a medição do SC-005 pedir                                                                  |
| `retencaoDescartadasDias` | 30                                | 1 a 365 (R24; padrão, a confirmar)                                                                                         |

Sem o bloco: a área Importar planilhas mostra que a importação não está configurada; o resto do
SisDoc funciona.

## 2. Bloco `sincronizacao`

Mudanças em [api-siarh.md](api-siarh.md), seção 3: `limitePagina` aceito e ignorado por uma
versão; `tipo` sai do pedido manual; padrão de `timeoutMs` maior.

## 3. Instalação e troca

`npm run setup` e `npm run recriar-banco` copiam o bloco como copiam os demais. O instalador cria
`diretorioPacotes` com permissão só do usuário do serviço, como faz com `pdf.diretorio`.
