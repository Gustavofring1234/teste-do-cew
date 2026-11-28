# tt.twinsanity.mh / .mb — bancos de som do Crash Twinsanity (PS2)

- **Arquivos:** `CRASH6/MUSIC.MH/.MB` (musica, 212 MB) e `CRASH6/AMERICAN.MH/.MB` (falas em ingles, 12,5 MB)
- **Ordem de bytes:** little-endian no .MH; cabecalho MSVp big-endian
- **Estado:** confirmada
- **Conversores:** `projeto:conversores/tt/twinsanity_mh_to_ads.py` (extrator, MH+MB -> .ads) e
  `projeto:conversores/sony/ps2_ads_to_ogg.json` (ffmpeg, .ads -> .ogg Vorbis)

## .MH

| Offset | Tipo | Campo |
|---|---|---|
| 0 | u32 | quantidade de registros (143) |
| 4 | u32 | `0x00010000` |
| 8 | 20 x n | registros |

Registro:

| Offset | Tipo | Campo | Observacao |
|---|---|---|---|
| 0 | u32 | tipo | 0 mono (com cabecalho MSVp), 1 estereo, 2 vazio |
| 4 | u32 | tamanho no .MB | estereo: multiplo de 0x20000 |
| 8 | u32 | offset no .MB | alinhado em 0x8000 |
| 12 | u32 | taxa (Hz) | 32000 |
| 16 | u32 | bytes validos no ultimo bloco de cada canal | so estereo; o resto do bloco e zero |

Varios registros repetem o mesmo (offset, tamanho) — entradas sem uso apontando para um som padrao;
o extrator grava cada par uma vez so.

## .MB
- Mono: `"MSVp"`, u32 BE versao (0x20), u32 0, u32 BE tamanho dos dados, u32 BE taxa, 12 bytes 0,
  16 bytes de nome (ex.: `DRC356-03_07`; `undefined` nos sons padrao), quadros PS-ADPCM de 16 bytes.
- Estereo: blocos de 0x10000 bytes alternando canal esquerdo e direito, PS-ADPCM sem cabecalho.

## Evidencia
- `8 + 20 x 143 = 2868` = tamanho dos dois .MH.
- Intercalacao: decodificando 1 MB de musica com blocos de 0x100 a 0x40000, so 0x10000 dá correlacao
  alta entre os canais (0,44; as outras |r| < 0,2). A forma de onda E/D de `008_musica` tem as mesmas
  secoes e pausas nos dois canais.
- Fim dos blocos: o ultimo byte nao-zero do ultimo bloco de cada canal coincide com o campo 16.
- Resultado: AMERICAN = 69 falas mono; MUSIC = 62 faixas estereo (ex.: 107 s, 136 s) + 3 sons mono.
