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

## Skins (graficos/4) — confirmada, com esqueleto e pesos (v1.7, 2026-11-29)
- u32 n_sub; por sub: u32 id do material, u32 tamanho, u32 n_vertices, DMA tag + VIF.
- V2-32 em +2: (escala_pos, escala_uv) (Crash: 9,0019e-5 e 2^-11).
- **STMOD 1 + STROW antes do UNPACK da posicao**: o STROW e somado ao inteiro de 16 bits (Crash: STROW = (0, 5275, 0, 0),
  y + 5275 * 9,0019e-5 = +0,4749 m). Ate a v1.6 isso era ignorado e as skins saiam 0,47 m abaixo; conferido: com a
  soma a malha do Crash bate com a caixa do OGI (y de -0,004 a 1,950).
- +3 V4-16 posicao (+ STROW) * escala_pos; +4 V4-16 UV * escala_uv; +6 V4-8 RGBA;
  +5 V4-32: 3 pesos float (bits baixos: indice da junta * 4; o peso e o float com os 8 bits baixos zerados)
  e u32 (bit 15 = ADC, bits 0-7 = n de pesos usados). Os pesos usados somam 1 (2961/2961 vertices do Crash).
- O indice da junta e o indice no OGI que referencia a skin (Crash: 1..50; as 3 pontas 16, 18, 20 nao tem peso).

## OGI (codigo 10/3) — juntas confirmadas
- 16 bytes: [0] n juntas, [1] n pontos de saida, [2] n juntas de reacao, [6] tem skin; 2 vec4 (caixa min/max).
- n juntas x 100 bytes: u32 indice de reacao (255 = nenhum), u32 indice, u32 pai (255 = raiz), u32 n filhos, u32 ?,
  vec4 T1 (translacao local), vec4 T2 (posicao mundial na ligacao), quat Q1 (rotacao local na ligacao),
  quat Q2 (rotacao mundial na ligacao), quat Q3 (base das rotacoes aditivas); quaternions em (x, y, z, w).
- Conferido nas 51 juntas do Crash: T2 = T2(pai) + Q2(pai)*T1 (erro 0) e Q2 = Q2(pai)*Q1 (erro < 2e-6).
- Depois: pontos de saida (u32 junta, u32 id, matriz 4x4), matrizes por junta de reacao, ids de skin/modelos, colisao.

## Animacoes (codigo 10/2) — confirmada (v1.7)
- u32 bits (fps = bits >> 18 & 0x1f; 25 no Crash), u32 empacotado (juntas = & 0x7f, estaticos = (>> 10 & 0xffe) / 2,
  componentes por quadro = >> 22), u16 n quadros.
- Juntas x 8 bytes: u16 flags (0x1000 = rotacao aditiva), u16 mascara de 9 canais (Tx Ty Tz Rx Ry Rz Sx Sy Sz;
  bit 1 = valor estatico), u16 indice do primeiro estatico, s16 indice do primeiro animado no quadro.
- Estaticos s16, depois quadros x componentes s16. T e S: 4096 = 1,0; R: 4096 = volta; R = Rz * Ry * Rx.
- Rotacao aditiva: local = Q3 * R. Conferido: Q3^-1 * Q1 = R do quadro de ligacao (junta 5: Rx 2048 vs 2047).
- Ligacao com o objeto (10/0): a 1a lista sao OGIs por slot, a 2a lista sao animacoes por slot (mesmo tamanho).
- Evidencia: skinning do Crash/caranguejo/gaivota/macaco/minhoca com estiramento de aresta p99 mediano 1,6-2,0x
  (antes da correcao do STROW: 5,6x); imagens de conferencia do agente.
- Fonte cruzada: Twinsanity Editor (Smartkin, MIT), Animation.cs e GraphicsInfo.cs. Nao decodificado: bloco facial
  (depois dos quadros em algumas animacoes) e as graficos/5 (blend skins).

## Scripts de comportamento (codigo 10/1) — confirmada (2026-11-29)
- Item: u16 id, u8 mascara (prioridade), u8 flag (0 = principal, != 0 = cabecalho).
- Cabecalho (ids pares no Crash): u32 n, n x (i32 id do principal + 1, u32 atribuicao: objeto >> 16, tipo/localidade/estado/
  preferencia em nibbles). Ex.: cabecalho 0 -> principal 1 (COM_CRASH_IDLE).
- Principal: i32 n + nome, i32 n estados, i32 unidade inicial; estados em lista ligada (u16 bits: & 0x1f corpos,
  0x4000 movimento, 0x8000 proximo; i16 script/slot; movimento = u8 nb, u8 nf, u16 versao, u32 bits, nf f32, nb u8);
  depois os corpos de cada estado (i32 bits: & 0xff comandos, 0x200 condicao, 0x400 estado destino, 0x800 proximo;
  condicao = u32 id/nao/parametro + 3 f32; comando = u32 (id & 0xffff, 0x1000000 = proximo) + argumentos).
- Tamanho dos comandos: tabela do PS2 do Twinsanity Editor (ids 0-223 e 512-726; 224-511 sem argumentos).
  **Conferido: 37.208/37.208 scripts de todos os .rm2 lidos ate o ultimo byte** (com 13 linhas de zeros, como o
  agente leu de inicio, so 76% fechavam; a calibracao achou 9 linhas = o 2o bloco comeca no id 512).
- `DoAnim` (comando 9, 6 argumentos): [0] bits (0x3ff1 em ociosos/andar/queda, 0x2ff1 em aterrissagens, 0xaff1 em pulos:
  nao decodificado), [1] f32 tempo de mistura (s), [5] ate 4 bytes = slots da lista de animacoes do objeto (0xff = vazio).
- Objeto (10/0): u32 bits, u8[8] contagens, nome, u32 lista (n + u32), depois listas u16: OGIs, animacoes, scripts
  (cabecalhos), objetos, sons (layout do GameObject.cs). Os slots ligam script -> DoAnim -> slot -> id da animacao.
- Crash (praia): IDLE -> anim 0 (+ variacoes 363, 317/326/348...), WALK -> 1, RUN -> 2, SPIN -> 168 (so a raiz: gira em Y
  e achata a escala Y), STANDING/RUNNING/DOUBLE_JUMP -> 4/5/13, LONG/SHORT_FALL -> 7, SOFT_LAND -> 6, HARD_LAND -> 283.
- Saida: `web/dados/scripts/<fase>.json` (conversores/tt/twinsanity_scripts.py).

## Materiais (graficos/1) — confirmada (2026-11-29)
- u64 cabecalho, i32 ?, i32 n + nome (com NUL), i32 n shaders; shader: u32 tipo; parametros (23: u32+2 f32; 26: u32+4 f32;
  16/17: f32); 30 bytes de campos; u16 lodK, u16 lodL; 3 vec4; u32 id da textura; u32 tipo repetido
  (layout do TwinsShader.cs do Twinsanity Editor). **Conferido: 19.258/19.258 materiais lidos ate o ultimo byte.**
- Mistura: byte 0 liga; byte 1 = preset (0 normal: ceus, mar, arvores distantes; 1 aditiva: holofotes, volumetricos, sol,
  efeito do giro; 2 = ?, buraco de dobra/gosma). Os bytes "A-D" do editor trazem 3 (reservado no GS): nao usados.
- Teste de alfa: bytes 2-5 (liga, metodo GS: 5 GEQUAL..., ref com 0x80 = 1,0, acao na falha); folhagens: GEQUAL ref 50.
- Byte 27 = nao escreve Z; byte 13 = neblina (nenhum material da praia liga).
- Vetor 1 = cor do material (RGB) e intensidade A (0x80 = 1,0): CRATE_Outline ciano, ceus A 114-120.
- Vetor 2 = animacao de textura: (0, 0, u, v) = rolagem de UV por segundo (nuvens 0,04; cachoeira 0,2 e 1,0; mar 0,05/0,08;
  causticas 0,5/0,7); x != 0 nos materiais "blink" (piscar) = outro efeito, nao decodificado.
- Cenario (.sm2) nao tem cor de vertice (so posicao, UV e normal); NaN aparece em vetores do Default.rm2.
- Saida: `web/dados/materiais/<pedaco>.json` (conversores/tt/twinsanity_materiais.py), id = nome do material nos GLB.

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
