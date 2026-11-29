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

### Atualizacao 3 (2026-11-28) — codespace caiu; trabalho recuperado e retomado
- Na queda, o Gemini estava rodando (lotes 60–132) e havia agentes Haiku nos lotes 37–46. **Nada se perdeu no disco**, mas
  163 traducoes do Gemini e 182 do Haiku (lote 39 inteiro + partes de 38/41/43/45/46) nao tinham sido registradas.
- `traducao_lote.py registrar` ganhou `--ids ARQ` (um id por linha): registrar so o que foi feito, sem tocar nas traducoes velhas.
  Registradas 345 (1 reprovada: `FUN_002afc00` importava funcoes do SDK como arquivo; foi para o Haiku).
- Plano apos recuperar: **3.695 traduzidas + 29 testadas, 2.543 pendentes**, 63 lotes completos.
- `/tmp/twinsanity` (ISO extraida) **foi apagado no reinicio** — reextrair se precisar reconverter assets.
- Retomado: Gemini nos lotes 60–132; Haiku com listas `codigo/listas/resto_0..14.txt` (578 unidades: o que faltava dos
  lotes 38–59 + falhas antigas do Gemini). As falhas do Gemini dos lotes 60+ ficaram com o proprio Gemini (evita conflito).
- Registrar os resto_*: `python scripts/traducao_lote.py registrar --projeto crash-twinsanity --lotes 38-59`; Gemini: `--ids codigo/gemini_feitos.txt`.

### Atualizacao 4 (2026-11-28 17h) — segunda queda; verificado e retomado
- Encontrado: Gemini parado (`gemini_parar` + cota esgotada), Haiku tinha terminado todos os `resto_*`. 14 traducoes soltas registradas.
- Plano: **4.454 traduzidas + 29 testadas, 1.785 pendentes** (todas nos lotes 60–132); lotes 0–59 completos.
- Retomado: Gemini nos lotes **60–110**; Haiku nas listas `codigo/listas/fim_0..21.txt` (859 unidades pendentes dos lotes **111–132**).
  `fim_20` e `fim_21` esperam vaga (limite de 20 agentes).
- Registrar depois: Haiku `--lotes 111-132` (seguro: so muda pendente/reprovada nao-esqueleto... **cuidado**: lotes 111+ podem ter
  traducoes velhas; usar `--ids codigo/listas/fim_ids.txt`); Gemini `--ids codigo/gemini_feitos.txt`.
- Zip/ISO do jogo **apagado** a pedido. Guardados em `projects/crash-twinsanity/original_iso/` (ignorado pelo git): `SLUS_209.09`
  (sha256 8d114879… = o analisado), `SYSTEM.CNF`, `CRASH.BH`. Conteudo do `CRASH.BD` ja extraido em `build/extraido/`, audio MB/MH
  extraido (ADS) e os 22 videos PSS ja convertidos em WebM. Nao guardados: IRX do IOP (drivers do PS2, sem uso no navegador).
- Ao terminar os agentes: corrigir arquivos que usam `registrarFuncao` sem importar de `_runtime.js` (~45, ex. FUN_0029e408,
  FUN_001ec830, FUN_00211d30) — quebram a carga dos que importam deles. Revisar: lacos `while` com stub do SDK em FUN_002af5d0/FUN_002ae860;
  strings literais passadas como string JS (FUN_002ad650, FUN_002ad8f0).

### Atualizacao 5 (2026-11-28 ~18h) — Haiku parado a pedido
- Haiku terminou `fim_0..21` + `fim_18b`/`fim_falhas` (Sonnet nas funcoes grandes). Registradas 857; ficaram 2 sem traducao
  (`FUN_0021f0a0`, `FUN_0024e9d0`) em `codigo/listas/fim_falhas2.txt` (usar Sonnet).
- Problema do `registrarFuncao` sem import: era transitorio (escrita concorrente); 0 arquivos com o problema.
- Plano: **5.437 traduzidas + 29 testadas, 802 pendentes** (todas nos lotes 60–110, com o Gemini). 109 lotes completos.
- Gemini segue em 60–110; registrar com `--ids codigo/gemini_feitos.txt` quando terminar.
- Gemini parado a pedido (`codigo/gemini_parar` criado — apagar antes de retomar). Retomar: `python scripts/traducao_gemini.py --projeto crash-twinsanity --lotes 60-110 --threads 12`.
- Final apos parar tudo: **5.463 traduzidas + 29 testadas, 776 pendentes** (lotes 60–110), 110 lotes completos.

### Atualizacao 6 (2026-11-29) — traducao da skill 09 concluida
- **Chaves do Gemini:** 4 das 6 chaves davam 401 ("bound service account is deleted or disabled"). Removidas do `CEW/.env`;
  `GEMINI_API_KEY` e `GEMINI_API_KEYS` agora usam so as 2 que funcionam (…z3Jw, …DNag).
- **Divisao Gemini + Haiku** (sem sobreposicao por lote): Gemini nos lotes 91–93; Haiku (um agente por lote) nos lotes 94–110
  com listas `codigo/listas/haiku_94..110.txt`; Sonnet nas 2 funcoes grandes de `fim_falhas2.txt` (`FUN_0021f0a0`, `FUN_0024e9d0`).
  Registrado com `--ids` (`codigo/listas/haiku_reg*.txt`, `fim_falhas2_ids.txt`, `codigo/gemini_feitos.txt`).
- **Plano final: 6.239 traduzidas + 29 testadas, 0 pendentes, 491 descartadas. 133/133 lotes completos.**
- Verificacao: `node --check` passa nos 6.272 arquivos `FUN_*.js`; `node scripts/verificar_traducoes.mjs <pasta>` retorna `{}`.
  Os 5 arquivos que ainda tem "ainda nao traduzida" sao do SDK descartado (`FUN_002c06c8`, `FUN_002c2428`, `FUN_002c26a8`,
  `FUN_002c27c0`, `FUN_002d6618`). Nenhuma traducao nova foi executada com dados reais — so carga e verificador.
- Corrigido: `FUN_0014f808` usava `0x3e800000` como inteiro numa multiplicacao (`lui`+`mtc1` copia bits: e 0,25) → `f32bits(0x3e800000)`.
  Varredura por esse padrao nas demais traducoes nao achou outro caso. Lote 110: 24 funcoes com corpo identico geradas de um molde —
  conferido, o pseudo-C delas e identico.

### Revisar (marcas `// CEW:` dos lotes 94–110)
- Variaveis lidas antes de escrita no pseudo-C (assumidas 0 ou lidas da pilha emulada): `FUN_00208420`, `FUN_00215d80`, `FUN_00216b70`,
  `FUN_00152468`, `FUN_00159278`, `FUN_0014c7d8`, `FUN_0028b7e8`, `FUN_0028be10`, `FUN_0028c358`, `FUN_0028cc38`, `FUN_0029bae8`,
  `FUN_002b43a0`, `FUN_001ccf80`.
- Layout de pilha/struct inferido dos nomes do Ghidra: `FUN_0028e218`, `FUN_0028fac8`, `FUN_00290170`, `FUN_00299810`, `FUN_0029b138`,
  `FUN_001095b0`, `FUN_001fdeb0`, `FUN_00216f58`, `FUN_00217a38` (derivada de `FUN_00216f58`), `FUN_00209bc8`, `FUN_001c9ff8`,
  `FUN_00123178`, `FUN_001ca8b8`, `FUN_001e94e8`, e os do lote 95 (`FUN_0022c330`, `FUN_0022c950`, `FUN_0022cd68`, `FUN_002335d8`,
  `FUN_00244538`, `FUN_00247ae0`, `FUN_002457f0`, `FUN_00248918`, `FUN_002498e8`, `FUN_0024ee10`, `FUN_00250550`, `FUN_00250a88`).
- `special2` (MMI) gravado como 0 nas funcoes de pacote DMA do lote 109 (`FUN_001ba3a8`, `FUN_001bab50`, `FUN_001bae58`, `FUN_001bb478`).
- Argumentos faltando no pseudo-C completados: `FUN_0016ad68` (4o arg = 0 para `FUN_0025a760`), `FUN_0022cd68`, chamadas a
  `FUN_001413a8(p1)` no lote 100, `FUN_001815f0()` sem argumentos no lote 96.
- Teste `bVar1 - 2 < 3` tratado como sem sinal em `FUN_0014c7d8`; ponteiro passado onde o prototipo pede float em `FUN_00232a30`.
- Gotos reestruturados: `FUN_001e9378`, `FUN_001edc00`; funcoes longas para conferir: `FUN_00205858`, `FUN_0019d248`.
- Lacos que giram para sempre se a memoria nao estiver consistente (igual ao original): desvinculacao em `FUN_001bca20`, `FUN_001bdc58`,
  `FUN_001c0b08`, `FUN_001c3f40`, `FUN_001c3fe8`, `FUN_001c46e0`, `FUN_001c48b0`; `FUN_00296a08` (p1[7] == 0).

### Proximos passos
- Skill 09: itens 2–6 de "O que falta na skill 09" (ordem a partir da entrada, 80 funcoes com `halt_baddata`, varredura de revisao,
  teste diferencial com gcc, automatizar no CEW) + a lista "Revisar" acima.
- Skill 10: lista "O que falta na skill 10" (caixas/frutas, animacao, constantes reais do andar/pulo, laco 60 Hz, ligar funcoes traduzidas ao jogo).
