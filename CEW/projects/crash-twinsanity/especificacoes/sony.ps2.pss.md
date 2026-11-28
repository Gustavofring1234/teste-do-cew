# sony.ps2.pss - video de cutscene do PS2 (Crash Twinsanity)

## O formato
- Extensao: `.pss`. Assinatura: `00 00 01 ba` (pack header do MPEG-PS), ordem big-endian.
- Contem um programa MPEG-PS com video `mpeg2video` 512x288 (yuv420p, 30 fps, 6000 kb/s) e um stream privado 1 (PES id `0xBD`) com audio Sony ADPCM do PS2.
- Exemplo medido: `H02_N.PSS` (6.0 MB, 6.33 s). Pasta de origem: `/tmp/twinsanity/iso/FMV/`.

## O que o ffprobe mostra
- `ffprobe` detecta so o stream de video (`mpeg2video`, index 0). Nenhum stream de audio.
- Com `-probesize 50M -analyzeduration 20M` o resultado nao muda.
- Os pacotes `0xBD` existem no arquivo (cerca de 300 PES em H02_N). O primeiro pacote tem bytes de preenchimento (`0xFF`) e o byte de substream provavelmente e `0xA0` depois deles. O demuxer do ffmpeg nao o trata como audio.

## Audio
- Status: NAO decodificado. O conversor sai so com video.
- O ADPCM do PS2 provavelmente usa o mesmo bloco de 16 bytes do PS-ADPCM (`adpcm_psx` do ffmpeg), mas e preciso extrair o stream `0xBD` para testar isso. Trabalho futuro.
- O comando ja tem `-map 0:a?` e `-c:a libopus`, entao o audio entra sozinho se o ffmpeg passar a detectar o stream.

## Conversor
- Caminho: `projeto:conversores/sony/ps2_pss_to_webm.json` (tipo `comando`, ferramenta `ffmpeg`).
- Comando:
  ```
  ffmpeg -y -v error -i {entrada} -map 0:v:0 -map 0:a? -c:v libvpx-vp9 -b:v 0 -crf 34 \
    -row-mt 1 -deadline good -cpu-used 4 -c:a libopus -b:a 96k \
    -fflags +bitexact -flags:v +bitexact -flags:a +bitexact {saida_arquivo:video.webm}
  ```
- Saida: `video.webm` (tipo `video`, formato `webm`).

## Testes
- Harness (`cew conversor-testar`): APROVADO, com amostra sintetica de 1 s 64x64 (`conversores/sony/amostras/ps2_pss_to_webm/teste.pss`, gerada pelo ffmpeg, nao e arquivo comercial).
- Arquivo real `H02_N.PSS`: saida `video.webm` de 304 KB, VP9 512x288, duracao 6.333 s, sem audio.

## Audio (atualizado: resolvido)
O audio fica em pacotes PES de stream privado 1 (`0xBD`). Cada carga util comeca com `FF` (preenchimento),
o id do subfluxo `A0` e 2 bytes (`00 00`); o resto, concatenado, e um ADS da Sony:
`SShd` (0x18 bytes: codec 0x01 = PCM 16 bits LE, 48000 Hz, 2 canais, intercalacao 0x200) + `SSbd` + dados.
Em `H02_N.PSS`: 301 pacotes, 1 222 656 bytes de PCM = 6,368 s (video 6,333 s).
O conversor (`conversores/sony/ferramentas/pss_to_webm.py`) extrai esse ADS para um arquivo temporario e
chama o ffmpeg com as duas entradas (video do PSS + audio `-f ads`), saindo WebM VP9 + Opus 96 kb/s.
