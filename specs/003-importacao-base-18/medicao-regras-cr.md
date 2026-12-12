# Medição das regras C e R na base suja (11/12/2026)

Medição exigida pela spec antes do `/speckit-plan` (Assumptions, "Regras C e R na base suja").
Os scripts e as saídas ficaram fora do repositório, porque trazem números de linha da base.
Este documento traz só contagens.

## Método

1. As etapas (a) a (c) da fonte detalhada (`docs/DADOS_E_IMPORTACAO.md`, "Cruzamento interno")
   foram implementadas para saber quais linhas são rejeitadas: formato, chaves e referências,
   com a cascata por pessoa, vínculo, avaliação e membro da comissão.
2. As regras C1 a C18, R1 a R7, N20, N23 e N30 rodaram sobre as linhas que passaram.
3. Cada marcação foi classificada:
   - **(a)** erro injetado na própria linha, de um tipo que explica a regra;
   - **(b)** cascata ou vítima, com caminho concreto até uma linha com erro injetado. A linha
     que falta foi reconstruída com o `valor_original` de `erros_injetados.csv` e precisou ser
     exatamente a linha esperada pela regra;
   - **(c)** divergência conhecida da base (DIV de `docs/BASE_FICTICIA.md`);
   - **(d)** sem causa.

Tempo total: 48 s, um processo por vez, pico de 1.050 MB de memória.

## Resultado

**38.625 marcações e nenhuma sem causa:** 1.590 da própria linha, 12.860 de cascata ou
vítima e 24.175 de DIV conhecido.

| Regra | Total | (a) | (b) | (c) | (d) |
|---|---:|---:|---:|---:|---:|
| C1 | 271 | 0 | 271 | 0 | 0 |
| C2, C6a, C16, C18 | 0 | | | | |
| C3 | 698 | 0 | 698 | 0 | 0 |
| C4 | 281 | 0 | 281 | 0 | 0 |
| C5 | 171 | 0 | 0 | 171 (DIV-16) | 0 |
| C6 | 36 | 0 | 11 | 25 (DIV-21) | 0 |
| C7 | 1.920 | 0 | 1.920 | 0 | 0 |
| C8 | 1.150 | 0 | 1.150 | 0 | 0 |
| C9 | 147 | 0 | 147 | 0 | 0 |
| C10 | 916 | 0 | 905 | 11 (DIV-23) | 0 |
| C11 | 139 | 0 | 0 | 139 (DIV-13) | 0 |
| C12 | 348 | 0 | 0 | 348 (DIV-14) | 0 |
| C13 | 146 | 0 | 146 | 0 | 0 |
| C14 | 74 | 0 | 0 | 74 (DIV-15) | 0 |
| C15 | 3.342 | 498 | 2.844 | 0 | 0 |
| C17 | 8.456 | 0 | 0 | 8.456 (DIV-3 a DIV-7, DIV-22, DIV-24) | 0 |
| R1 | 2.844 | 0 | 2.844 (não recalculado) | 0 | 0 |
| R2, R3, R5 | 0 | | | | |
| R4 | 52 | 0 | 50 | 2 (DIV-12) | 0 |
| R6 | 15.245 | 0 | 1.367 | 13.878 (DIV-8, DIV-10) | 0 |
| R7 | 1.297 | 0 | 226 | 1.071 (DIV-8, DIV-10) | 0 |
| N20 | 594 | 594 | 0 | 0 | 0 |
| N23 | 498 | 498 | 0 | 0 | 0 |
| N30 (rejeição) | 128 | 128 | 0 | 0 | 0 |

**Recuperação dos erros injetados que dependem destas regras:**
- `QTD_DIAS_INCOERENTE`: 594 pela N20.
- `FLAG_DIVERGENCIA_INCOERENTE`: 498 pela N23, e a C15 marca as mesmas linhas.
- Os 36 + 36 restantes de cada tipo estavam em linhas rejeitadas em cascata, e por isso não
  chegaram à etapa (e). A correção está na decisão 1, abaixo.
- `INTERSTICIO_MENOR_QUE_3_ANOS`: 128 pela N30, sem falso positivo. Com `dias < 1096`, seriam
  3.696 marcações.

**Ordem das etapas no financeiro.** Duas linhas originais diferentes podem ficar idênticas
depois da injeção, e aí a segunda é rejeitada como cópia (G4) antes da regra do seu tipo: foram
16 `MES_INVALIDO` e 11 `OBRIGATORIO_VAZIO`. Pelo mesmo motivo, 12 `EVENTO_INEXISTENTE` caíram
na chave repetida (K17), porque o código falso criou uma chave igual a outra. Em todos esses
casos, a linha é detectada e rejeitada.

## Decisões tomadas a partir da medição

Estas decisões entram na spec (FR-029, FR-030, SC-002 e Edge Cases) e na fonte detalhada. Elas
não afrouxam a exigência de nenhuma marcação sem causa.

1. **N20 e N23 usam só a própria linha.** Rodam em toda linha que passou na etapa (a), inclusive
   nas rejeitadas em cascata. A ocorrência entra junto com a rejeição, sem mudar o efeito.
2. **Obrigatórios condicionais.** Só N7, N10 e N31 rejeitam. A decisão da comissão sem
   divergência, ou o contrário, continua sendo aviso (C15 e N23), e não G5.
3. **"Linha que falta porque foi rejeitada".** O critério do importador é este: existe linha
   rejeitada da mesma matrícula (ou do mesmo `id_avaliacao`) na tabela da linha que falta.
   Nesse caso, a ocorrência aponta essa linha como causa raiz.
   - Na base suja, 7.979 das 12.860 marcações de cascata são visíveis assim.
   - As outras 4.881 são vítimas de chave alterada pelo injetor (`MATRICULA_INEXISTENTE`,
     matrícula vazia, `AVALIACAO_INEXISTENTE`). A linha que falta virou órfã sob outra chave, e
     o importador não tem como ligá-las.
   - O teste de aceite atribui essas 4.881 pelo `valor_original` do gabarito, e elas contam
     como cascata no SC-002.
4. **DIV-16** passa a valer também para a linha `PROGRESSÃO`/`PROMOÇÃO` do `historico_vinculo`
   e para o ato, como a DIV-7. Na base suja são 56 + 58 + 57.
5. **C11, "gozo depois do desligamento"**, usa o **fim** do gozo. É a leitura que reproduz a
   DIV-13 (4.508 na base limpa). Pelo início do gozo, seriam 139 marcações na base suja; pelo
   fim, 400.
6. **R6 e R7** comparam o recebido com o recalculado depois de arredondar os dois para 2
   casas, sem tolerância. As fórmulas continuam como proposta (P7). Na base fictícia, as duas
   regras dão quase só DIV-8 e DIV-10 e não servem de prova da fórmula. A contagem da DIV-8 na
   base limpa é refeita com esta comparação no teste de aceite.

## Leituras adotadas onde a fonte era ambígua

- **C3:** "lacuna" é quando o período seguinte não começa no dia seguinte ao fim do anterior.
- **C10:** o interstício da promoção depois de uma anterior NEGADA ou AGUARDANDO conta do
  efeito da anterior ou, sem ele, do início dela.
- **C15:** os conjuntos de fatores são {1 a 5} até 2019 e {2, 3, 4, 6, 7} a partir de 2020.
  `fator_avaliacao` só tem `vigencia_inicio`, e a leitura literal nunca marcaria fator antigo
  depois de 2020. Falta a vigência final na origem (pendência para a área).
- **C17:** a lista de campos é a da fonte detalhada. O nascimento é da N1 e a demissão é da N9.
- **Ativo:** `demitido = NÃO`.
- **R1:** recalcula só com exatamente 5 fatores aceitos e nenhum rejeitado com o mesmo id.
  Fora disso, o aviso é de "não recalculado".
- **R4:** sem limite inferior de data. Se houver afastamento rejeitado da matrícula com
  `suspende_estagio` SIM, ou com esse campo ilegível, o aviso é de "não recalculado".
- **R6 e R7:** se houver avaliação anual rejeitada na janela, ou com tipo ou período ilegível,
  o aviso é de "não recalculado".
