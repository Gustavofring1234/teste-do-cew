# tt.twinsanity.psm — telas e imagens 2D do Crash Twinsanity (PS2)

- **Origem:** 334 `.psm` dentro de `CRASH.BD` (Extras: Storyboards, Unseen, Concept, Enemies, Bosses,
  Test; Language: Titles, GameOver, Credits, Loading, Legal; Startup\Icons.psm)
- **Estado:** confirmada (blocos e orientacao); posicao do bloco vazio nas telas de 7 blocos e heuristica
- **Conversor:** `projeto:conversores/tt/twinsanity_psm_to_png.py`

## Estrutura
- u32 id do arquivo; depois, para cada bloco: u32 id da textura, u32 id do material, **item de textura**
  (o mesmo do `.rm2`: u32 tamanho, `00 00 CC BB`, log2 largura/altura, mips, PSM `0x13`, pacote GIF)
  e um material (nome `bosscomp_01`, `bosscomp_02`, ... e parametros sem posicao de tela).

| Blocos | Tamanho | Arquivos | Saida |
|---|---|---|---|
| 8 | 128x256 | 270 | `tela.png` 512x512 |
| 7 | 128x256 | 43 | `tela.png` 512x512 com um bloco preto |
| 1 | 128x128 / 128x256 | 18 | `imagem_00.png` |
| 14 | 32..64 | 1 (Icons) | `imagem_00..13.png` |

## Montagem da tela
A imagem inteira fica guardada de cabeca para baixo (eixo V invertido, como nas texturas — nos modelos
o UV ja compensa). Monta-se a grade 4x2 com os blocos 5-8 em cima e 1-4 embaixo e vira-se o resultado
na vertical (o mesmo que blocos 1-4 em cima, cada um virado).

## Evidencia
- `Language\Legal\American.psm`: o texto de copyright so fica legivel, na ordem certa e com o logo acima,
  com essa montagem; `Extras\Bosses\Boss02.psm` fica de pe (robo apoiado no chao, cachoeira descendo).
- Telas de 7 blocos: o bloco que falta nao tem posicao nos dados lidos; o conversor testa as 8 posicoes
  e escolhe a de menor diferenca nas emendas entre blocos vizinhos (vai como aviso no resultado).
