# tt.twinsanity.rm2 — recursos de fase do Crash Twinsanity (PS2)

- **Empresa/motor:** Traveller's Tales
- **Origem:** 135 arquivos `.rm2` dentro de `CRASH.BD` (ver `tt.twinsanity.bh.md`)
- **Ordem de bytes:** little-endian
- **Estado:** confirmada para a arvore de secoes e as texturas; modelos ainda em hipotese
- **Conversor (texturas):** `projeto:conversores/tt/twinsanity_rm2_texturas_to_png.py`

## Secao (formato recursivo)

| Offset | Tipo | Campo |
|---|---|---|
| 0 | u32 | flags: `0x00010001` (secao comum) ou `0x00010003` (subsecoes de graficos) |
| 4 | u32 | n (quantidade de registros) |
| 8 | u32 | tamanho dos dados |
| 12 | n x 12 | registro: u32 offset (a partir do inicio da secao), u32 tamanho, u32 id |

`12 + 12*n + tamanho_dados == tamanho da secao` em todos os 269 `.rm2`/`.sm2`.

## Secoes de topo do .rm2 (ex.: `Levels\Earth\Cavern\cavent.rm2`)

| id | Tamanho (cavent) | Hipotese |
|---|---|---|
| 11 | 3,6 MB | graficos: [0] texturas, [1] materiais, [2] modelos, [3] modelos rigidos, [4] skins, [5] blend skins, [6..8] vazias |
| 10 | 2,1 MB | codigo/objetos do jogo (13 subsecoes) |
| 9 | 48 KB | sons da fase (comeca com u32 contagem) |
| 8 | 12 B | — |
| 0..7 | pequenas | instancias/camadas (9 subsecoes cada) |

## Textura (item da secao 11/0; id = hash u32)

| Offset | Tipo | Campo | Observacao |
|---|---|---|---|
| 0x00 | u32 | tamanho do item - 4 | |
| 0x08 | u8 | log2 largura | |
| 0x0A | u8 | log2 altura | |
| 0x0C | u8 | quantidade de mips | |
| 0x0D | u8 | PSM do GS | `0x13` PSMT8 (6290 texturas), `0x00` PSMCT32 (23) |
| 0x14 | u32[7] | TBP de cada mip | em blocos de 256 bytes; mip0 = 0 |
| 0x30 | u32[7] | TBW de cada mip | em unidades de 64 px |
| 0x4C | u32 | CBP | bloco da CLUT (256 cores CT32, CSM1) |
| ~0x94 | GIF | tag A+D (NLOOP 3): TRXPOS, TRXREG (largura/altura), TRXDIR | `0xCDCDCDCD` = memoria nao inicializada |
| ~0xD4 | GIF | tag IMAGE (FLG=2), NLOOP quadwords de dados | |

Decodificacao: os dados vao para a memoria local do GS como PSMCT32 (bloco 0, DBW = largura/64) e a
textura e lida no PSM indicado em TBP/TBW; a CLUT tem os indices 8-15/16-23 trocados (CSM1) e o
alfa vai de 0..0x80 para 0..255.

## Evidencia
- Conferencia visual: `cavent.rm2` (rocha, maquina com raio) e `l03beach.rm2` (caixas, barril, agua,
  areia, retrato na caixa) — imagens limpas, sem blocos embaralhados, cores corretas.
- Tamanhos coerentes: textura 128x128 PSMT8 tem mip1 em TBP 64 (2 paginas = 16 KB = 128*128 bytes).
- Levantamento: 6313 texturas na secao 11 dos 135 `.rm2`; os `.sm2` tem as suas na secao de graficos 6
  (mesmo formato), que o primeiro levantamento nao olhou.

## Modelos rigidos (graficos/2 + graficos/3) — confirmada
- Modelo: u32 n_sub; por sub: u32 n_vertices, u32 tamanho, DMA tag + VIF, u32 extra.
- VIF em lotes ate MSCAL, STCYCL 4/1: +3 V3-32 posicao, +4 V4-32 (s, t, q, u32 com bit 15 = ADC),
  +5 V3-32 normal, +6 V4-8 RGBA (0..0x80). Tiras: vertice i >= 2 sem ADC fecha (i-2, i-1, i), ordem alternada.
- Modelo rigido: u32 0x101 (0x104 no .sm2, graficos/6), u32 n, n ids de material, u32 id do modelo;
  n == n_sub do modelo em 3217/3217 casos. Material: id da textura em (tamanho - 8) (3036/3072).
- Evidencia: glTF Validator 0 erros nos 19 737 GLB; render com textura (Crash girando, nave, rochas).

## Skins (graficos/4) — confirmada para geometria, pesos lidos mas ainda nao exportados
- u32 n_sub; por sub: u32 id do material, u32 tamanho, u32 n_vertices, DMA tag + VIF.
- V2-32 em +2: (escala_pos, escala_uv) = (2^-14, 2^-11). STMOD 1 com STROW zerado.
- +3 V4-16 posicao * escala_pos; +4 V4-16 UV * escala_uv; +6 V4-8 RGBA;
  +5 V4-32: 3 pesos float (indice do osso * 4 nos 8 bits baixos de cada float) e u32 (bit 15 = ADC, bits baixos = n pesos).
- Exportadas como GLB estatico na pose de ligacao: Crash, gaivota, javali, etc. (169/169 skins com tamanho coerente).
- Falta: esqueleto (ossos/pose) e animacoes; blend skins (graficos/5).

## Posicionamento do cenario (.sm2 secao 0) — confirmada
- Grupos: n caixas (vec4 min + raio, vec4 max + 0), n ids de modelo rigido consecutivos, n matrizes 4x4 float
  (linha a linha, translacao em [12..14], [15] = 1). O layout em memoria ja e o coluna-maior do glTF.
- 13 665 instancias com matriz valida em 134 .sm2 (das 18 999 referencias a ids; o resto sao listas de outro tipo).
- Saida: `cena/cena.json` (modelo, glb, matriz) e `cena/cena.glb` (um no por instancia). Conferido: docamok1
  montado com textura (terreno, grama, arvores, rochas nas posicoes certas); cavbridg (pilares e ponte).

## Objetos da fase (.rm2 secoes 0..7, subsecao 6) — confirmada para posicao/rotacao/objeto
- Instancia: vec4 posicao; 6 u16 (rot x, -, rot y, -, rot z, -; 65536 = 2 pi); 3 listas (u32 n, u32, u32 0x0a,
  n x u16: instancias ligadas, posicoes, caminhos); u16 id do objeto; depois parametros (nao decodificados).
- Objetos: secao 10/0 (u32, u32, u32, u32 tamanho do nome, nome) do .rm2 e de `Startup/Default.rm2` (globais:
  REDWUMPA, BASICCRATE, NITROCRATE, TNTCRATE, ...). 9 787/9 787 instancias com objeto identificado.
- Mesmo espaco de coordenadas do cena.json (l03beach: objetos dentro dos limites do cenario).
- Saida: `instancias/instancias.json`. Falta: vinculo objeto -> modelo 3D (scripts/graficos da secao 10/1..3).

## .sm2: pedacos de mapa e niveis de detalhe (2026-11-29, skill 10)

### Secao 5 — ligacoes entre pedacos (o mapa e um quebra-cabeca)
Cada `.sm2` tem coordenadas proprias; um lugar do jogo e a uniao de varios. A secao 5 lista os vizinhos:
`u32 n`; por ligacao: `u32 tipo` (0; 1 e 3 com bloco de oclusao; 2), `u32 n_nome`, nome (`levels\earth\hub\huba`,
sem extensao), `u32 flags`, 16 f32 matriz A, 16 f32 matriz B (linha a linha, translacao em [12..14]; B = A^-1),
se `flags & 0x80000` 4 x vec4 da parede de carregamento, se tipo 1/3 bloco de oclusao (pulado ate a proxima ligacao).
- Encaixe: `p_atual = B * p_vizinho`; compondo `M_filho = M_pai * B`.
- Evidencia: parede beach->hubc em x = 121,6 e hubc encaixado comeca em x = 122; beach->bossarea: parede z = 51,2,
  bossarea comeca em z = 51; em Earth/Hub 19 de 23 arestas redundantes fecham com 0,00 m; ida*volta = identidade
  em todos os pares conferidos. Nao fecham: `alwayson` (fundo, cada pedaco o posiciona) e `hubboat1` (barco, transicao).
- Leitor: `conversores/tt/twinsanity_ligacoes_chunks.py` -> `web/dados/mapas/ligacoes.json` (134 .sm2, 338 ligacoes,
  todas as secoes consumidas ate o ultimo byte).

### Graficos/7 — modelos especiais (niveis de detalhe)
A secao 0 posiciona tanto modelos rigidos (graficos/6) quanto modelos especiais (graficos/7), no mesmo formato
(caixa, id, matriz 4x4). Item especial: cabecalho com o numero de niveis e as distancias, `0x61d950c9` nas vagas
sem uso, e de 1 a 4 ids rigidos a partir do byte 25 (o primeiro e o mais detalhado). Conferido nos 304 itens de Earth/Hub.
Ate a v1.5 o conversor so aceitava ids rigidos e perdia essas instancias (na praia: 175 de 448; no jogo todo,
13.651 de 25.803), justamente a maior parte do cenario (selva, chao do interior da ilha).
