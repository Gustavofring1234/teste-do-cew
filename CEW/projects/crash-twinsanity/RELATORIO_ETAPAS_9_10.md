# Crash Twinsanity — onde paramos (skills 09 e 10) — 2026-11-21

## Resumo
- **Skill 09 (descompilar e traduzir):** pseudo-C do `SLUS_209.09` refeito com um Ghidra corrigido para o PS2;
  tradução em lotes com Haiku pausada. Plano: **941 traduzidas + 19 testadas, 5.328 pendentes, 471 descartadas**.
- **Skill 10 (jogável):** escopo definido (**Earth/Hub/Beach**, marcos `abre`, `navegacao`, `acao_principal`);
  fase abre em `app/jogo.html` com o Crash (skin real), andando/pulando/girando; **os 3 marcos passam**.

## Como retomar
```bash
cd /workspaces/codespaces-blank/CEW && source .venv/bin/activate
export PATH=$PWD/ferramentas/craft-anything/target/release:$PATH GHIDRA_INSTALL_DIR=$PWD/ferramentas/ghidra_12.1.4_PUBLIC
python scripts/traducao_lote.py status --projeto crash-twinsanity
cd projects/crash-twinsanity/app && npx vite --host 0.0.0.0     # jogo em /jogo.html, visualizador em /
node tests/nucleo_node.mjs                                       # 9 casos do nucleo
npx playwright test tests/marcos/                                # abre, navegacao, acao_principal
```

---

## Skill 09 — o que foi feito

### Ghidra corrigido para o PS2 (Emotion Engine / R5900)
Instalado em `CEW/ferramentas/ghidra_12.1.4_PUBLIC` (sha256 conferido). Originais em `CEW/ferramentas/ghidra_patch_r5900/orig/`.
Export atual: **6.762 funções, 80 com `halt_baddata`** (eram 4.477 no início).

| Correção | Onde | Efeito |
|---|---|---|
| processador `MIPS:LE:64:64-32addr` (a detecção escolhia R6) | `cew/ghidra.py` (`processador=`) | baddata 4477 → 750 |
| `mult/multu/madd/maddu` de 3 operandos (rd = LO), `mult1/multu1`; DSP desligado | `mips32Instructions.sinc`, `mips_dsp.sinc` | multiplicações voltaram (ex.: `rand` = `seed*0x41c64e6d+0x3039`) |
| convenção de chamada `n32` (a0–a3,t0–t3; f12–f19) | `cew/ghidra.py` (`cspec=`) | `in_t*` 783 → 30, `in_f*` 210 → 0 |
| sem descoberta de "no return" | `scripts/ghidra/DesligarNoReturn.java` (`sem_noreturn=`) | 1.547 cortes falsos → 0, +27k linhas |
| `lq/sq` 128 bits + registradores `*_q` (metade alta); 191 construtores 0x1f desligados | `mips.sinc`, `mips32Instructions.sinc`, `mips64_32_n32.cspec` | baddata 851 → 105 |
| FPU do R5900: `max.s`, `min.s`, `rsqrt.s` (fs/sqrt(ft)) | `mipsfloat.sinc` | baddata 105 → 80 |

Comando do export (usado em todos): `ghidra.exportar(..., max_pseudo=100000, processador="MIPS:LE:64:64-32addr", cspec="n32", sem_noreturn=True)`.
Recompilar o SLEIGH depois de mexer: `ferramentas/ghidra_12.1.4_PUBLIC/support/sleigh Ghidra/Processors/MIPS/data/languages/mips64le.slaspec`.

### Mudanças no CEW
- `cew/codigo.py`: o fallback para o Ghidra roda quando o Craft Anything recusa a arquitetura (MIPS).
- `cew/ghidra.py`: opções `processador`, `cspec`, `sem_noreturn`.
- `scripts/traducao_lote.py`: `preparar` (descarta SDK, fila das folhas para cima), `pacotes [--gemini]`, `registrar`, `status`.
- `scripts/verificar_traducoes.mjs`: nomes usados sem import + carga real do módulo (roda dentro do `registrar`).
- `scripts/ghidra/DesligarNoReturn.java`.

### Tradução
- Destino: `app/src/logica/slus_209-dc2fa7/` (um `FUN_xxxxxxxx.js` por função).
- Runtime comum `_runtime.js`: `mem` (RAM de 32 MB), `hw`, `sdk` (chama o que estiver registrado no endereço),
  `pilha.alocar/liberar`, `vu0`, `chamarPonteiro`, `registrarFuncao`, `GP = 0x003114f0`, `f32bits()`.
- Regras para o tradutor: `app/src/logica/slus_209-dc2fa7/CONVENCOES.md`. Instruções completas do Haiku estavam
  em `codigo/INSTRUCOES_TRADUTOR.md` (prompt dos lotes: "leia e siga este arquivo; lista de unidades: lote_N.txt").
- `_sdk_impl.js`: libc/libvu0 implementadas (memset, memcpy, strcpy, strlen, strcmp, sprintf, rand corrigido, Park-Miller
  `FUN_002c67e8`, vetor×matriz...). Hardware/SO (pad, cdvd, memcard, sif, mpeg) continuam stub.
- Limite jogo/SDK: **`0x2b7000`** (abaixo é jogo; 0x2b0000–0x2b6fff é motor/C++ do jogo, não SDK).
- Regras aprendidas: `gp` é a constante `GP`; float→int (`ROUND/FLOOR` com `in_fcsr`) = `Math.trunc(x)|0`
  (a FPU do EE sempre trunca); literais `0x3f800000` para parâmetro float = `f32bits(...)`.
- Gemini: chave salva em `CEW/.env` (ignorado pelo git), mas **a cota grátis (20/dia) acabou**; rotacione a chave.

### O que falta na skill 09
1. **Refazer a fila**: depois das duas últimas trocas de pseudo-C a `codigo/lotes.json` ficou velha. Rodar
   `python scripts/traducao_lote.py preparar --projeto crash-twinsanity --programa slus_209-dc2fa7 --limite-sdk 0x2b7000 --tamanho 40`
   e gerar as listas de lote.
2. **Mudar a ordem (pedido da skill 10)**: traduzir **da entrada para fora**, só o que a praia usa — não por endereço.
   O plano tem `chamada_por` vazio e `distancia_entrada` nula (bug do `cew codigo planejar` com binário sem símbolos);
   o jogo chama quase tudo por ponteiro (vtables), então o grafo estático não basta.
3. **80 funções ainda cortadas** (`halt_baddata`): VU0 macro (662 instruções), MMI (371), `lqc2/sqc2`, `qmfc2/ctc2`.
4. **Varredura de revisão** (lista completa em `codigo/revisar.txt`; principais):
   - literais de float em bits nas traduções antigas (78 arquivos de pseudo-C têm o padrão);
   - VU0 inferido como sen/cos (`FUN_0018b918`, `FUN_0018b968`, `FUN_001862a8`, `FUN_00186448`, `FUN_001865e0`, slerp `FUN_00187100`);
   - pilha fixa 0x70003fxx (`FUN_00190ce0`, `FUN_00190ff0`, `FUN_00191c80`, `FUN_00135960`);
   - `FUN_001b5cd8` (590 linhas de goto), `FUN_001a1fc0/FUN_001a2080` (`unaff_10000038`).
5. **Teste diferencial automático** (ideia comprovada): compilar o pseudo-C com gcc e comparar com o JS em
   milhares de entradas (feito à mão em `FUN_00205f10`: idêntico). Vale virar ferramenta para funções sem chamadas.
6. **Automatizar no CEW**: `cew engenharia` ainda usaria R6/o64 — detectar ELF do PS2 e usar processador/cspec/pré-script.

---

## Skill 10 — o que foi feito
- Escopo: `cew escopo definir` → **Earth/Hub/Beach**, marcos obrigatórios `abre, navegacao, acao_principal` (`escopo.json`).
- Evidência (em `web/dados/configuracoes.json`, schema válido): gravidade **-35 m/s²** (`FUN_00151758`), queda abaixo de
  **y = -120** (evento 0xb), ocioso após **0,35 s**, zona morta do analógico **0,25** (`FUN_002b2558`), botão > **0,05**
  (`FUN_002b2348`). **Provisórios** (fonte `manual`): velocidade de andar 7 m/s, acelerações, pulo 12 m/s, queda máx., giro 0,5 s, laço 60 Hz.
- Controles: `web/dados/controles.json` (setas/WASD, Espaço pula, X gira, gamepad e toque).
- Núcleo sem motor: `app/src/nucleo/jogador.js` + `tests/nucleo_node.mjs` (9 casos).
- Colisão: `app/src/adaptadores/colisao.js` (grade de triângulos da malha da fase).
- Página do jogo: `app/jogo.html` + `app/src/jogo.js` (o visualizador continua em `index.html`, com link "Jogar").
- **Vínculo objeto → modelo decodificado**: `conversores/tt/twinsanity_objetos_modelos.py` → `web/dados/objetos/beach.json`
  (objeto: lista `[u32 n][n×u16 OGI]` depois dos slots de script; OGI na seção 10/3 aponta para skin/rígido).
  Crash = objeto 0 → OGI 0 → skin `2fcaa8ac`. Na praia: 47 entidades com modelo, Crash com a skin.
- Marcos `abre`, `navegacao`, `acao_principal` reescritos como testes reais (entrada injetada) — **3/3 passam**.

## O que falta na skill 10
1. **Caixas e frutas** (144 itens + caixas): os OGIs do `Default.rm2` (632 bytes) não referenciam modelo — só caixa/colisão.
   Procurar o modelo em outra lista do objeto (depois da lista de OGIs) ou em outra seção. Hoje são marcadores amarelos.
2. **Animação**: skins estão na pose de ligação; falta esqueleto (OGI tem juntas) e animações (seção 10/1). Partes
   rígidas de OGIs com várias juntas saem sem a transformação da junta.
3. **Constantes reais do andar/pulo**: achar o controlador do Crash (o `FUN_00150da8`/`FUN_00151270` é física de corpo
   rígido, não o andar). Caminho: quem lê os analógicos do pad em `+0x520/+0x524` e a tabela de entradas `0x3069b0`.
4. **Laço principal / 60 Hz** com evidência (chamado por ponteiro).
5. **Ligar funções traduzidas ao jogo** (`src/main.js`/`jogo.js`) e exigir `cew codigo testar` nas que o jogo importar
   (critério `equivalencia` do `cew jogavel avaliar`).
6. Céu/skybox e câmera do original (hoje câmera fixa atrás do Crash); itens coletáveis contam por toque (sem regra do original).
7. `cew check --projeto crash-twinsanity --sessao-s 30` (sessão curta), `cew jogavel avaliar`, e **você** joga e confirma
   (`cew jogavel confirmar --nota "..."`) — o agente não confirma.

## Cuidados
- **Disco**: `/workspaces` com ~2 GB livres; cada `vite build` copia ~1 GB de assets para `app/dist/` (pode apagar `dist/`).
- Backups dos exports antigos e planos ficaram no scratchpad da sessão (`/tmp/...`, apagável num reboot).
- Nada foi commitado; os arquivos novos/alterados estão só no disco.

---

## Atualizacao 2026-11-22 — traducao com Haiku + Gemini (pausada a pedido)

**Plano agora:** 2.470 traduzidas + 28 testadas, **3.770 pendentes**, 491 descartadas (eram 941 + 19 / 5.328).
Lotes completos: **0–22** (Haiku, um agente por lote) + **618 funcoes dos lotes 60–132** (Gemini). 34 lotes completos ao todo.

### O que mudou
- Fila refeita (`preparar --limite-sdk 0x2b7000 --tamanho 40`): 5.308 funcoes do jogo em 133 lotes; 20 a mais descartadas (SDK).
- Listas por lote em `codigo/listas/lote_N.txt` (formato do INSTRUCOES_TRADUTOR.md).
- Esqueletos criados direto para as 4.453 funcoes sem arquivo (o `pacotes` do CEW levaria ~80 min); sem eles o verificador
  reprova imports de arquivos inexistentes.
- **`CEW/scripts/traducao_gemini.py`**: o Gemini traduz direto no destino com CONVENCOES + decisoes + assinaturas dos chamados;
  `node --check` + verificador; se falhar, devolve o erro ao modelo (ate 3 rodadas) e senao restaura o original.
  Gira as chaves de `GEMINI_API_KEYS` (4 chaves em `CEW/.env`) por 5 modelos; cota diaria por par (chave, modelo).
  Progresso: `codigo/gemini_feitos.txt`, falhas: `codigo/gemini_falhas.txt` (4), log `CEW/logs/traducao_gemini.log`.
  Retomar: `python scripts/traducao_gemini.py --projeto crash-twinsanity --lotes 60-132 --threads 12` (pula os ja feitos).
  **Registrar o Gemini so pelos ids de `gemini_feitos.txt`** (os lotes 60+ ainda tem traducoes antigas "retraduzir" que o
  `registrar --lotes` marcaria como traduzidas por engano).
- Regra nova no INSTRUCOES_TRADUTOR.md: teste so para funcao pura **que devolve valor** (testes de funcao vazia falhavam
  por null vs undefined; 3 removidos).

### Proximos passos
1. Haiku nos lotes **23–59**; Gemini continua os lotes 60–132 quando a cota renovar; as 4 falhas do Gemini vao para o Haiku.
2. 3 arquivos pendentes que nao carregam (provavelmente escritas do Gemini interrompidas): `FUN_002070a8`, `FUN_002aa3e8`
   (usam sdk sem importar), `FUN_0020c580` (token invalido). Serao refeitos com o lote deles.
3. Revisao (marcados com `CEW:` nos arquivos): `special2` (MMI) tratado como 0 em varios lotes (6, 8, 11, 22) — e chute;
   campo +0x10 convertido para inteiro mas que parece float (lote 19: FUN_00270360, FUN_00277d68...); argumentos
   faltando no pseudo-C completados por inferencia; `FUN_001b5cd8` reescrita estruturada (conferir caminho tipo 5).

### Atualizacao 2 (2026-11-22) — parado em 51,4% a pedido
Plano: 3.190 traduzidas + 29 testadas, 3.048 pendentes, 1 reprovada. Haiku fez os lotes 0–36; Gemini (6 chaves) ~800 funcoes dos lotes 60–132.
- Regra nova: codigo sem comentarios explicativos; so marcas `// CEW:`.
- `traducao_gemini.py` para com seguranca ao criar `codigo/gemini_parar` (apague o arquivo antes de retomar).
  Matar o Gemini pelo PID do python (`ps -eo pid,args | grep [t]raducao_gemini.py`), nao pelo `$!` do setsid (e o bash).
- Proximo: Haiku nos lotes 37–59; Gemini segue 60–132.
- Revisar: `FUN_0018b0f0` (chamada omitida, ver codigo/revisar.txt); laco infinito com stub do SDK em `FUN_002af3e0`/`FUN_002af6b0`.
