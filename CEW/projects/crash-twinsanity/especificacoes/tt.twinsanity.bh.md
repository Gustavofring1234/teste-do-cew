# tt.twinsanity.bh / tt.twinsanity.bd — arquivo de dados do Crash Twinsanity (PS2)

- **Empresa/motor:** Traveller's Tales (Oxford)
- **Arquivos:** `CRASH6/CRASH.BH` (indice, 27 376 bytes) e `CRASH6/CRASH.BD` (dados, 890 851 747 bytes)
- **Ordem de bytes:** little-endian
- **Estado:** confirmada (evidencia nos proprios arquivos)
- **Conversor:** `projeto:conversores/tt/twinsanity_bh_to_dir.py` (papel extrator)

## Estrutura do .BH

| Offset | Tipo | Campo | Observacao |
|---|---|---|---|
| 0 | u32 | versao | sempre `0x00000501` (bytes `01 05 00 00`) |
| 4 | ... | entradas | repetidas ate o fim do arquivo |

Entrada:

| Offset rel. | Tipo | Campo | Observacao |
|---|---|---|---|
| 0 | u32 | tamanho_nome | 1..260 |
| 4 | char[n] | nome | sem terminador; separador `\` (ex.: `Levels\Earth\Cavern\cavent.sm2`) |
| 4+n | u32 | offset | posicao no .BD |
| 8+n | u32 | tamanho | bytes |

O .BD e a concatenacao dos dados, na ordem do indice, sem alinhamento nem lacunas.

## Evidencia
- 612 entradas; `offset[i] + tamanho[i] == offset[i+1]` para todas; a ultima termina exatamente em
  890 851 747 = tamanho do CRASH.BD.
- Primeira entrada: `Startup\Fonts\Crash.psf`, offset 0, tamanho 0x1ED23.

## Conteudo (por extensao)
| Extensao | Qtde | Pastas | Hipotese |
|---|---|---|---|
| `.psm` | 334 | Language, Extras | imagens/telas (titulos, galeria de extras) |
| `.rm2` | 135 | Levels, Startup | recursos da fase (texturas, materiais, modelos, objetos) |
| `.sm2` | 134 | Levels | cenario/geometria da fase |
| `.txt` | 4 | Language | textos (CRLF) |
| `.psf` | 2 | Startup\Fonts | fontes |
| `.ico`, `.ptc`, `.bin` | 1 cada | Startup | icone do cartao de memoria, particulas, frontend |

`.rm2`/`.sm2` comecam com `01 00 01 00` + u32 contagem + tabela de secoes (id, offset, tamanho) — proxima etapa.
