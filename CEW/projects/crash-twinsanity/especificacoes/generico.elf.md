# generico.elf

- Empresa/motor: Unix/System V
- Tipo: codigo
- Ordem de bytes: little
- Estado da hipotese: **hipotese**
- Conversor: `nenhum ainda`
- Exemplos no alvo: 9 (ex.: `SLUS_209.09`)

## Cabecalho

| Offset | Tipo | Tamanho | Campo | Evidencia |
|---|---|---|---|---|
| 0x0 | char[4] | 4 | magic `7f454c46` | assinatura no arquivo |
| ... | ... | ... | (preencher a partir do pseudo-C/documentacao) | ... |

## Exemplo em hex (primeiros 16 bytes)

```
7f454c46010101000000000000000000
```

## Evidencias

- arquivo: arquivo=SLUS_209.09, offset=0, nota=assinatura 7f454c46 encontrada; camada assinatura, confianca 0.9

## Duvidas

- (o que ainda precisa de evidencia)
