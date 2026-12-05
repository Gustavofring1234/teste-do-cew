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

---

## Skill 10 — Atualizacao 7 (2026-11-29) — mapa montado por pedacos e colisao do jogo (parado a pedido)

### Feito
- **Mapa em pedacos (quebra-cabeca)**: a secao 5 do `.sm2` liga os pedacos com matrizes. Novo
  `conversores/tt/twinsanity_ligacoes_chunks.py` -> `web/dados/mapas/ligacoes.json` (134 `.sm2`, 338 ligacoes,
  montagem por pedaco raiz). A praia agora carrega 11 pedacos do Earth/Hub (beach, huba, hubb, hubc, hubd, bossarea,
  highpath, pier, totemex, docent + fundo alwayson). O barco `hubboat1` sai (posicao depende do caminho: transicao).
- **Cenario incompleto corrigido** (`twinsanity_rm2_to_web.py` v1.6): instancias que apontam para modelos especiais
  (graficos/7, LOD) eram perdidas. 132 cenarios republicados no manifesto (13.651 -> 25.803 instancias); manifesto valido;
  `cew conversor-testar` APROVADO. Backup do manifesto antigo no scratchpad da sessao (apagavel num reboot).
- **Entidades de todos os pedacos** (867 no total), cada uma com a matriz do seu pedaco; objetos por pedaco em `web/dados/objetos/<pedaco>.json`.
- **Colisao do jogo** (nao a malha desenhada): novo `conversores/tt/twinsanity_colisao.py` -> `web/dados/colisao/*.bin`
  (rm2 secao 9, 134 pedacos) + `superficies.json` (tabela de 28 superficies do `Default.rm2`, camada 7/5).
  Regra do original (FUN_0024a028): solido para o Crash = flags & 0x40. Plantas/folhas nao colidem; agua (12) e
  os tipos 5, 20, 24, 26 passam. Tipo 27 = barreira invisivel: as que ficam na fronteira com um vizinho montado
  (barreiras de carregamento, 289 de 330 em Earth/Hub) sao abertas; as demais continuam bloqueando.
- Formatos documentados em `especificacoes/tt.twinsanity.rm2.md`; passos em `log_conversores.jsonl`.
- Depuracao: `jogo.html?pecas=beach,huba`, `?vista_cima_m=300`, `?colisao=ver` (colisao em arame por superficie).
- Testes: nucleo 9/9; Playwright 5 aprovados (abre agora exige a montagem), 2 marcos opcionais ainda `fixme`.

### Para conferir / proximo
- A superficie da agua (12) e passavel: o Crash anda no fundo (23, 1,8 m abaixo). Os bits 0x300 do fundo do mar e
  de 3/4/5/26 podem ser "perigo/afogar" — nao decodificado.
- Desempenho real numa GPU (SwiftShader nao mede): 4.347 malhas, ~111 mil triangulos de colisao, carga ~2 s.
- Itens da skill 10 que continuam: caixas/frutas com modelo, animacao, constantes do andar/pulo, laco 60 Hz, ceu.
- Nada commitado desta etapa (os arquivos do projeto estao no .gitignore, exceto este relatorio e alguns de app/).

---

## Skill 10 — o que falta, desenvolvido (plano de trabalho, 2026-11-29)

Mapa dos dados ja localizados (beach.rm2 / Default.rm2), usado nos itens abaixo:

| Onde | O que e | Situacao |
|---|---|---|
| rm2 graficos/4 | skins (malha com pesos e indice de osso por vertice) | decodificado, sai na pose de ligacao |
| rm2 graficos/5 | "blend skins" (173 KB na praia; provavel deformacao de rosto/boca) | hipotese, nao decodificado |
| rm2 10/3 (OGI) | objeto grafico: juntas, caixas, malhas de colisao, refs a skin/modelo | so as refs de modelo decodificadas |
| rm2 10/2 | animacoes (175 itens na praia) | nao decodificado |
| rm2 10/1 | scripts de comportamento (403 na praia: `COM_CRASH_IDLE`, `COM_GENERIC_CHARACTER_WALK/SPIN/DOUBLE_JUMP`, `COM_CRASH_FALLING_DEATH`...) | nao decodificado |
| rm2 10/0 | objetos (nome, slots de script, lista de OGIs) | parcial |
| rm2 10/6 | sons (cabecalhos de 22 bytes + dados) | audio ja convertido (MH/MB -> OGG), vinculo nao |
| rm2 graficos/1 | 142 materiais com nome (`CRATE_TNT_Top`, `lambert`...) e parametros de desenho | so o id da textura e lido |
| rm2 secao 8 | sistemas de particulas (`WATERFALL_MIST1`, `WATER_SPLASH_1A`...) | nao decodificado |
| camadas sub 3 / 4 | posicoes (vec4) / caminhos | nao usados |
| camadas sub 7 | gatilhos com matriz (11 na praia) | nao decodificado |
| camadas sub 8 | cameras (13 na praia, 187 bytes cada) | nao decodificado |
| sm2 secao 5 | ligacoes entre pedacos + paredes de carregamento | **decodificado** (Atualizacao 7) |
| sm2 graficos/7 | niveis de detalhe (distancias + ate 4 modelos) | so o nivel 0 usado |
| rm2 secao 9 + Default camada 7/5 | colisao + 28 tipos de superficie | **decodificado** |
| Startup/LevelSelect.txt | fases do jogo -> pedaco de entrada (`"nsanity isle and jungle bungle" -> levels\earth\hub\beach`) | lido, nao usado |
| 22 videos PSS | cutscenes pre-renderizadas | **convertidos** para WebM |
| Startup/Frontend.bin, Fonts/, Icons.psm | menus, fontes, icones | PSM convertido; resto nao |

Regra para todos os itens (skills 03/09/10): cada constante ou regra vem com evidencia (endereco da funcao no
SLUS_209.09 ou formato conferido nos dados), entra em `dados/configuracoes.json` / `especificacoes/`, e ganha teste.
As funcoes ja traduzidas (`app/src/logica/slus_209-dc2fa7/`) servem para achar a logica pelo endereco.

### 1. Animacao do Crash e dos inimigos
**Objetivo:** personagens em `THREE.SkinnedMesh` com esqueleto e clipes de animacao; troca de clipe pelo estado.
1. **Esqueleto (OGI, 10/3):** decodificar as juntas (hierarquia pai/filho, matriz de ligacao/inversa) - o OGI do Crash
   (OGI 0) e o mais facil de conferir. Validacao: desenhar os ossos sobre a skin na pose de ligacao; cada osso deve cair
   dentro da malha. Isso tambem resolve "partes rigidas de OGIs com varias juntas saem sem a transformacao da junta".
2. **Pesos:** ja saem da skin (3 pesos + indice do osso nos bits baixos); mapear o indice local do sub-modelo para a junta do OGI.
3. **Animacoes (10/2):** achar o formato (cabecalho com n de juntas/quadros, chaves de rotacao/translacao, provavel
   compressao em inteiros de 16 bits) - comecar pela funcao do jogo que avalia a animacao por quadro (procurar no
   pseudo-C quem le a secao 10/2 e escreve matrizes de junta; a traducao em JS ajuda a comparar). Converter para
   `AnimationClip` (glTF com `animations` no proprio GLB da skin, ou JSON por objeto).
4. **Ligar estado -> animacao:** os scripts (10/1) tem nomes de estado (`COM_CRASH_IDLE`, `..._WALK`, `..._SPIN`,
   `..._STANDING_JUMP`, `..._DOUBLE_JUMP`, `..._RUNNING_JUMP`, `COM_CRASH_FALLING_DEATH`); o vinculo estado -> id de
   animacao deve estar no script ou no objeto. No nucleo (`jogador.js`) os estados ja existem (ocioso, andando, pulando,
   girando, caindo): mapear 1 para 1 e misturar com `AnimationMixer.crossFadeTo`.
5. **Rosto (graficos/5, blend skins):** decodificar como morph targets (`morphAttributes`) - baixa prioridade.
6. **Inimigos:** mesmo caminho (objeto -> OGI -> skin + animacoes). Comecar pelos da praia que ja tem modelo
   (caranguejo `act_GLOBAL_CRAB`, minhoca `act_EARTH_WORM9`, gaivota).
**Pronto quando:** o Crash anda/pula/gira com a animacao certa; teste Playwright confere o clipe ativo por estado em
`__CEW_ESTADO.animacao`; inimigos da praia animados em ocioso.

### 2. Shaders e materiais (o visual do PS2)
Hoje tudo e `MeshBasicMaterial` com textura + cor do vertice + `alphaTest`. Falta:
1. **Decodificar os materiais (graficos/1):** cada um tem nome, n de passadas e blocos com registradores do GS do PS2
   (ALPHA = mistura, TEST = corte de alfa, CLAMP/repeticao, TEX1 = filtro). Traduzir: ALPHA -> `blending`
   (normal, aditivo, subtrativo, multiplicativo), TEST -> `alphaTest`/`alphaFunc`, CLAMP -> `wrapS/T`, dupla face, `depthWrite`.
2. **Cor do vertice do PS2:** no GS, 0x80 = 1,0 (a cor pode passar de 1, "dobro de brilho"). Conferir se o conversor
   divide por 128 ou 255 e, se preciso, um `ShaderMaterial` com `cor * 2` - diferenca visivel de brilho.
3. **Efeitos que provavelmente estao nos materiais/codigo:** rolagem de UV (agua, cachoeira, lava), mapa de ambiente
   (brilho do metal/agua), materiais em varias passadas (detalhe + sombra), piscar/pulsar de cristais. Cada um com
   evidencia no material ou na funcao que o anima.
4. **Neblina e ceu por fase:** a cor/distancia da neblina e o skydome (sm2 secao 0 comeca com o id do ceu;
   o `alwayson` traz montanha/nuvens) - hoje a neblina e fixa e o fundo e preto.
5. **Niveis de detalhe:** usar as distancias do graficos/7 com `THREE.LOD` (hoje so o nivel 0) - tambem ajuda o desempenho.
6. **Particulas (secao 8):** respingo da agua (a superficie 12 ja aponta as particulas 209/210/211), nevoa da
   cachoeira, poeira dos passos (u16 da tabela de superficies). `THREE.Points`/instancias com textura.
**Pronto quando:** comparacao visual (SSIM, skill 06) contra capturas do jogo em `referencias/` na praia, na selva e na agua.

### 3. IA e comportamento dos personagens
1. **Formato dos scripts (10/1):** estados nomeados, cada um com condicoes e comandos (mover, tocar animacao, som,
   mudar de estado, dano). Achar o interpretador no SLUS (a funcao que percorre o script por quadro; procurar quem le
   10/1 a partir do objeto) e usar a traducao JS dele como referencia.
2. **Interpretador no nucleo** (`src/nucleo/comportamentos.js`, sem motor, testavel em Node): executa os estados do script
   com passo fixo; os comandos chamam adaptadores (animacao, som, fisica).
3. **Dados de navegacao:** posicoes (camada sub 3) e caminhos (sub 4) para patrulhas; gatilhos (sub 7) para "ver o jogador".
4. **Ordem:** inimigos simples da praia (caranguejo anda de lado, minhoca sai do chao, gaivota voa) -> NPCs -> chefes
   (bossarea: Mechabandicoot). Dano ao Crash, morte do inimigo pelo giro/pulo, contagem de vidas.
5. **Caixas e frutas:** comportamento vem do mesmo sistema (caixa de fruta, TNT, Nitro, ponto de controle); o modelo
   visivel vem de outra tabela do OGI de 632 bytes (ainda nao achada).
**Pronto quando:** teste do nucleo em Node com um script real (ex.: caranguejo) e marco Playwright "inimigo reage ao giro".

### 4. Cutscenes e telas de carregamento
1. **Videos (22 WebM ja convertidos):** descobrir quando cada um toca (abertura, fim de mundo, transicoes). Fonte:
   nomes em `Extras\Storyboards\...` no SLUS e as chamadas de video no codigo (`_sceMpeg...`). Tocador em tela cheia
   com "pular" (botao), musica/sons pausados, retomando o jogo no ponto certo.
2. **Cutscenes no motor:** cameras da camada sub 8 (posicao, alvo, trilho) + animacoes + scripts. Depende dos itens 1 e 3;
   comecar pela camera (que tambem resolve a camera do jogo, hoje fixa atras do Crash).
3. **Tela de carregamento:** entre fases (item 5), com imagem PSM e dica/texto (Fonts/, Frontend.bin); barra de
   progresso real do carregamento dos GLBs.
4. **Menus:** `Frontend.bin` (titulo, pausa, opcoes) - decodificar depois; hoje ha so a pausa simples.
**Pronto quando:** abrir o jogo toca a abertura (com pular), e trocar de fase mostra a tela de carregamento.

### 5. Parametros de carregamento do mapa ("a partir de um ponto carrega a fase")
O que ja se sabe: cada `.sm2` lista vizinhos com **parede de carregamento** (quadrilatero na fronteira) e o jogo fecha a
passagem com barreiras invisiveis (superficie 27) enquanto o vizinho carrega; `LevelSelect.txt` da a fase e o
pedaco de entrada; ligacoes de tipo 1/3 trazem um bloco de oclusao (o que esconder atras de paredes).
1. **Carregamento por streaming:** em vez de montar o hub inteiro de uma vez, carregar o pedaco atual + vizinhos diretos;
   ao atravessar uma parede de carregamento, carregar os vizinhos do novo pedaco e descarregar os distantes. A barreira 27
   daquela fronteira fica fechada ate o vizinho terminar de carregar (comportamento do original).
2. **Troca de fase:** ligacao para outra pasta (ex.: `hubd -> levels\earth\docamok\docamok1` = "totem hokum",
   `pier -> hubboat1` = transicao para o gelo) = mudanca de fase: tela de carregamento, nova raiz, video se houver.
   Confirmar com os gatilhos (camada sub 7) e com os tipos de ligacao (0/1/2/3) - o tipo 2 so aparece em beach->bossarea.
3. **Oclusao:** decodificar o bloco dos tipos 1/3 (vertices, planos e tabela de faces) para nao desenhar o que esta atras.
4. **Ponto de entrada:** de onde o Crash nasce ao entrar por cada ligacao (provavel gatilho/posicao perto da parede).
**Pronto quando:** andar da praia ate a selva carrega os pedacos sob demanda (teste: quantidade de pedacos ativos muda
ao cruzar a parede) e entrar na area do Totem troca de fase com tela de carregamento.

### 6. Outros itens
- **Camera do original:** cameras/trilhos da camada sub 8 por regiao (hoje camera fixa).
- **Constantes reais de andar/pular/girar:** achar o controlador do Crash (leitura dos analogicos em `+0x520/+0x524`,
  tabela 0x3069b0); os valores provisorios estao em `dados/configuracoes.json` com fonte `manual`.
- **Laco principal 60 Hz** com evidencia.
- **Perigos de superficie:** bits 0x300 da tabela (fundo do mar 23, tipos 3/4/5/26) - provavel afogar/morrer/escorregar;
  confirmar no codigo que trata o contato (FUN_0024a028 e vizinhas) e ligar ao ponto de controle.
- **Sons:** passos pela superficie (u16 da tabela), sons dos objetos (10/6) e musica por area.
- **Desempenho:** juntar as malhas por pedaco/material (hoje 4.347 malhas), LOD, testar numa GPU real e no celular.
- **HUD e progresso:** vidas, frutas, caixas por fase, salvamento (`adaptadores/salvamento.js`).
- **Confirmacao final:** `cew check --sessao-s 30`, `cew jogavel avaliar` e voce joga e confirma (`cew jogavel confirmar`).

### Ordem sugerida
1. Camera + streaming de mapa (itens 5 e 6) - base para todo o resto e corrige o desempenho.
2. Esqueleto + animacao do Crash (item 1).
3. Materiais/shaders basicos e ceu (item 2) - maior ganho visual.
4. Scripts/IA dos inimigos da praia + caixas e frutas (item 3).
5. Cutscenes e telas de carregamento (item 4).
6. Perigos, sons, HUD, constantes reais; depois os outros mundos.

---

## Skill 10 — Atualizacao 8 (2026-11-29) — esqueleto e animacoes (item 1 do plano)

### Feito
- **Esqueleto do OGI (10/3) decodificado**: juntas de 100 bytes (pai, T1 local, T2 mundial, Q1 local, Q2 mundial, Q3 base
  aditiva). Conferido no Crash (51 juntas): T2 = T2(pai) + Q2(pai)*T1 e Q2 = Q2(pai)*Q1, erro < 2e-6.
- **Animacoes (10/2) decodificadas**: cabecalho empacotado (juntas/estaticos/componentes), mascara de 9 canais
  (T, R, S), ponto fixo 4.12, rotacao 4096 = volta com R = Rz*Ry*Rx, flag 0x1000 = aditiva (local = Q3*R).
  Prova: Q3^-1*Q1 = R do quadro de ligacao (junta 5: 2048 vs 2047). Slots do objeto (10/0): lista 1 = OGI por slot,
  lista 2 = animacao por slot.
- **Bug antigo das skins corrigido**: o VIF usa STMOD 1 + STROW (Crash: y + 5275) antes do UNPACK da posicao; o conversor
  ignorava e todas as skins saiam deslocadas (Crash 0,47 m abaixo). Agora a malha bate com a caixa do OGI.
- **Conversor** `twinsanity_rm2_to_web.py` v1.7 + modulo novo `conversores/tt/twinsanity_esqueleto.py`: GLB da skin com
  `skin` glTF (juntas, matrizes inversas de ligacao, JOINTS_0/WEIGHTS_0) e um clipe por animacao do objeto
  (`anim_<id>`, extras: objeto, slot, quadros, fps). 721 skins republicadas no manifesto (hash/tamanho/metadados):
  **294 com esqueleto, 7.629 clipes**; 427 ficam estaticas (nenhum OGI do proprio .rm2 aponta para elas).
  glTF Validator: 0 erros / 0 avisos nos 721. Tamanho: 96 MB -> 618 MB. Backup do manifesto anterior no scratchpad.
- **Validacao do skinning**: estiramento de aresta (posada/ligacao) p99 mediano 1,6x (Crash), 1,6-2,0x (macaco, gaivota,
  caranguejo, minhoca); antes da correcao do STROW, 5,6x. Fora da curva: `anim_1059` (Crash) e `anim_300` (minhoca)
  - provavel escala/efeito especial; conferir.
- **Visualizador**: seletor de animacoes nos modelos com esqueleto (`#animacoes`, `__CEW_ESTADO.animacao`).
- **Jogo**: modelos clonados com `SkeletonUtils.clone` (sem isso as skins com esqueleto quebrariam); continuam na pose de ligacao.
- Testes: nucleo 9/9; Playwright 5 aprovados (2 `fixme`). **Atencao**: o Playwright usa `vite preview` (pasta `dist/`);
  o `dist/` antigo (21/11) fazia os testes rodarem a versao velha e foi apagado. Rodar com `npx vite --port 4173` aberto
  (o config reaproveita o servidor) ou fazer `vite build` (copia ~1 GB).

### Falta (item 1)
- **Estado -> animacao**: nao se sabe qual slot e ocioso/andar/pular. Pela inspecao: `anim_499`/`anim_0` parecem ocioso,
  `anim_2` corrida, `anim_14` cambalhota - so chute; a ligacao certa vem dos scripts (10/1, `COM_CRASH_IDLE`...).
- Bloco facial depois dos quadros e graficos/5 (blend skins); partes rigidas presas a juntas (OGI com modelos rigidos).

---

## Skill 10 — Atualizacao 9 (2026-11-29) — scripts de comportamento (10/1) e animacao por estado

### Feito
- **Formato dos scripts decodificado** (`conversores/tt/twinsanity_scripts.py`): cabecalhos (ligam ao script principal) e
  principais (estados -> corpos -> condicao + cadeia de comandos). Tabela de tamanho dos comandos do PS2 do Twinsanity
  Editor, calibrada nos dados (2o bloco comeca no id 512). **37.208/37.208 scripts de todos os .rm2 lidos ate o ultimo byte.**
- **DoAnim (comando 9)**: o 6o argumento traz ate 4 slots da lista de animacoes do objeto; o 2o e o tempo de mistura.
  Isso fecha a cadeia objeto -> slot de script -> DoAnim -> slot -> animacao (10/2) -> clipe `anim_<id>` do GLB.
  Crash: IDLE -> anim 0, WALK -> 1, RUN -> 2, SPIN -> 168, pulos -> 4/5/13, quedas -> 7, aterrissagens -> 6/60/283.
- `web/dados/scripts/<pedaco>.json` para os 13 .rm2 de Earth/Hub (scripts por objeto e animacoes de cada DoAnim).
- **Giro do original**: a anim 168 tem 1 junta (so a raiz: gira em Y ~2 voltas em 9 quadros e achata a escala Y).
  O conversor passou a aceitar animacoes so da raiz: 721 skins republicadas, 7.861 clipes (antes 7.629).
- **Jogo**: o Crash troca de clipe pelo estado do nucleo, com o script escolhido pelo nome (parado/ocioso -> COM_CRASH_IDLE,
  andando -> COM_CRASH_RUN, caindo -> LONG_FALL, pulando -> STANDING/RUNNING_JUMP, girando -> COM_CRASH_SPIN), mistura
  do proprio DoAnim. Pulo e giro sao eventos (valem mesmo com quadros lentos) e o clipe de uma vez termina antes do
  proximo; com o clipe do giro, o giro sintetico do corpo sai. `__CEW_ESTADO.animacao` traz estado, script, clipe e historico.
- Testes: marcos `navegacao` (IDLE -> anim 0, RUN -> anim 2) e `acao_principal` (pulo -> anim 4/5, giro -> anim 168) conferem
  a animacao; nucleo 9/9; Playwright 5 aprovados (2 `fixme`).

### Escolhas e pendencias
- O vinculo estado do nucleo -> script e por nome (o original troca de script por condicoes/mensagens que ainda nao
  interpretamos). WALK (anim 1) nao e usado: o nucleo tem uma so velocidade (7 m/s provisoria) e usa RUN.
- Bits do DoAnim (0x3ff1/0x2ff1/0xaff1) e argumentos 2-4 nao decodificados; varios slots = escolha (aleatoria?) do jogo,
  hoje usa o primeiro. Variacoes de ocio (363, 317...) nao tocam.
- Proximo: interpretar condicoes/comandos para os inimigos da praia (caranguejo, minhoca, gaivota) e animar as criaturas
  em ocioso pelo script COM_*_DEFAULT/IDLE delas; aterrissagem (SOFT/HARD_LAND) quando o nucleo expuser o evento.

### Atualizacao 9b — criaturas animadas
- Cada criatura com esqueleto toca em loop o 1o DoAnim do script do slot 0 (script inicial do objeto; fase fora de
  sincronia entre iguais). Na montagem da praia: **45 criaturas animadas** (minhoca 298, gaivota 882, macaco 640,
  peixes 1197/1198). Caranguejo: o script inicial (COM_GLOBAL_CRAB_START) nao tem DoAnim -> segue na pose de ligacao.
- `__CEW_ESTADO.criaturas_animadas`; o marco `abre` exige > 0. Playwright 5 aprovados (2 `fixme`).
- Para testar: `cd app && npx vite --host 0.0.0.0 --port 5173` -> `/jogo.html` (no Codespace, porta 5173 encaminhada).

### Atualizacao 9c — sub-scripts e aterrissagem
- Estados de script chamam sub-scripts (campo script >= 0). `dados/scripts/*.json` agora lista, por script, os
  sub-scripts alcancaveis com nome e DoAnims (ex.: COM_GLOBAL_CRAB_START -> COM_GLOBAL_CRAB_IDLE -> slot 7 -> anim 32).
- Criaturas: ocio = 1o DoAnim de sub-script *_IDLE, senao o do script inicial, senao outro sub-script (com clipe existente).
  Animadas na montagem da praia: 45 -> **81** (caranguejo, minhoca IDLE 100, gaivota IDLE 885...).
- Crash: aterrissagem como evento (ar -> chao): parado SOFT_LAND (anim 6), correndo MOVING_LAND (anim 60);
  o marco acao_principal confere. Playwright 5 aprovados (2 `fixme`).

### Atualizacao 9d — caixas e frutas com modelo
- O OGI guarda os modelos rigidos logo depois das juntas (100 B) e pontos de saida (72 B): n bytes de junta + n u32 de
  modelo (n = byte 5 do cabecalho), em offset desalinhado - a varredura de 4 em 4 nao achava. Conferido: 62/62 OGIs da
  praia e 56/56 do Default. Depois vem uma matriz 4x4 por junta e o id da skin (Crash: 0x23f4, confere).
- `dados/objetos/*.json` regenerados: caixas (basica, Nitro, TNT, ferro, mola, checkpoint, Aku Aku...) e Wumpa com modelo.
  Montagem da praia: 867 entidades, **3 marcadores** restantes (antes: caixas/frutas todas marcadores). So a fruta gira.
- Camera do original (camadas sub 8, 187 B): sao gatilhos (quat, posicao, meia-dimensao) com poucos bytes de parametro
  e preenchimento 0xcdcd; parametros devem apontar para posicoes/caminhos (sub 3/4) - nao decodificado.

### Atualizacao 9e — criaturas reagem ao Crash
- Tres modos por criatura, com scripts escolhidos pelo nome nos dados: ocio (longe), reacao (Crash a menos de
  `raio_reacao_criatura_m`: SCARED/TAKEOFF/DEFEND/ANGRY_CHARGE/ATTACK/SHOOT/FLUTTER/LOOKAROUND) e golpe (Crash girando a
  menos de `raio_golpe_giro_m`: DAMAGED_SPIN/*_SPUN/*_HIT, uma vez). Ex.: caranguejo ocio 32 -> CRAB_ATTACK 35 -> golpe 627.
- Raios provisorios em configuracoes.json (fonte manual): a distancia real esta nas condicoes 47/91/92 dos scripts.
- Teste novo `tests/criaturas.spec.js` (reacao ao se aproximar + golpe com o giro); 6 aprovados, 2 `fixme`.

### Atualizacao 9f — HUD, titulo e menus
- `app/src/interface.js` (novo) + `jogo.html`: HUD com os icones do jogo (Startup/Icons.psm: 05 Wumpa, 00 rosto do Crash):
  frutas, caixas quebradas/total (sem as de ferro, que nao quebram) e vidas; o numero "pula" ao aumentar.
- Tela de titulo (fundo Language/Loading/Loading2.psm, cartao Titles/American/Hub01.psm "N. Sanity Island") com
  Jogar / Controles / Visualizador; pausa (Esc/P/Start) com Continuar / Voltar ao checkpoint / Controles / Sair para o titulo;
  tela de controles gerada de dados/controles.json; cartao da fase ao comecar. `?direto=1` pula o titulo.
- Regras provisorias (configuracoes.json, fonte manual): vidas_iniciais 4, frutas_por_vida 100; caixa de vida +1;
  cair do mapa -1 (sem fim de jogo ainda). `__CEW_ESTADO.hud` e `tela` ('titulo' | 'jogo' | 'pausa').
- Testes: `cew_helpers.abrir` escolhe "Jogar" no titulo; nucleo 9/9; Playwright 6 aprovados (2 `fixme`).
- Nao usados: Frontend.bin (menus do original, nao decodificado), fontes Crash.psf/Arial.psf (nao decodificadas),
  logo Titles/American/Crash.psm (sai cortado do conversor PSM), Loading1.psm (bloco preto: falha do conversor PSM).

### Atualizacao 10 — materiais/shaders do PS2 (item 2 do plano)
- `conversores/tt/twinsanity_materiais.py` (novo): 19.258/19.258 materiais lidos; tabela por pedaco em
  `web/dados/materiais/*.json` (id do material = nome do material nos GLB: nao precisou reconverter modelos).
- Jogo (`semLuz`): mistura do preset (normal -> transparente; aditiva -> AdditiveBlending sem escrita de Z), teste de alfa
  com a referencia do PS2 (1.553 malhas recortadas: folhagens/rochas), escrita de Z, neblina por material, intensidade e
  tom de cor do material, rolagem de UV (315 malhas: ceu, mar, cachoeiras, causticas). 5.168/5.168 malhas com dados.
- Corrigido: vetores com NaN no Default.rm2 geravam JSON invalido (a tabela global se perdia em silencio).
- Para conferir: espuma aditiva do mar (lambert168) satura para branco em angulo rasante - a placa do mar tem 2 camadas
  identicas e o three.js mistura em espaco linear (o GS mistura em gama); preset 2 e "blink" nao decodificados;
  comparar com capturas do jogo (SSIM, skill 06) quando houver referencias.
- Depuracao: `__CEW_TESTE.oQueHa(nx, ny)`, `esconderMaterial(id)`, `ajustarMaterial(id, props)`, `amostrarPixel(x, y)`.

### Atualizacao 11 — rosto do Crash, luz do cenario, ceu e camera do original
- **Rosto (blend skins, graficos/5)**: decodificado (layout do BlendSkin.cs): base igual a skin (mesmo VIF, juntas e pesos)
  + formas em V4-8 com sinal desde o byte 0 x escala por eixo. Entra no GLB da skin, com o mesmo esqueleto, e as formas
  viram morph targets. Id da blend skin no OGI logo apos o da skin (depois de uma matriz 4x4 por junta). 94 skins com
  rosto (Crash em todas as fases + outros). O Crash da praia: 47 submodelos, 15 formas, 173.128 bytes ate o fim.
- **Luz do cenario** (`conversores/tt/twinsanity_cenario.py` -> `dados/cenario/*.json`): cabecalho do .sm2 (SceneryData.cs)
  com ambiente (0,333), 2 direcionais (quente de cima, fria lateral) e pontuais. No jogo: luz por vertice =
  ambiente + soma(cor * max(0, n.L)) x255/128 sobre a textura, em espaco gama como o GS (renderer sem sRGB). Areia: antes
  (119,112,60), agora (189,158,42), referencia do usuario (191,152,85): R e G batem, B fica na metade (a conferir).
  Luzes pontuais ainda nao aplicadas; personagens (skins) seguem sem luz.
- **Ceu**: skydome do .sm2 (graficos/8 -> 8 modelos rigidos), desenhado antes de tudo e centrado na camera.
- **Camera** (`--cameras` -> `dados/cameras/*.json`, Camera.cs): 28 zonas no hub (13 na praia) com pitch/yaw/distancia/
  mistura (65536 = volta; 0xCDCDCDCD = padrao). No jogo: padrao 10 m / 30 graus (o mais comum nas zonas, provisorio);
  dentro de uma zona, mistura para o pitch/distancia dela. Yaw da zona desligado ate confirmar a convencao
  (`?cam_yaw=1`, `?cam_yaw_ajuste=graus`). Sub-cameras (trilho, spline, ponto...) nao usadas.
- Playwright 6 aprovados (2 `fixme`); 721 skins validadas (glTF Validator 0 erros).

### Atualizacao 12 — controle do Crash (parado aqui a pedido)
- Scripts do Crash nao tem movimento (NO_MOTION): andar/pular sao codigo nativo. Comandos de criacao do objeto
  act_CRASH (187-189) = SetShadow/SetShadowCircle/SetShadowMesh (sombra; nao aplicada ainda).
- Caminhar 2,6 m/s medido na animacao WALK (pe de apoio + passada) -> `velocidade_caminhar_m_s` (analogico < 0,6, toca WALK).
  Corrida: faixa 5,6-9,5 m/s pelo ciclo RUN; 7 m/s mantido (provisorio).
- Proximo: as constantes do controle sao lidas de tabelas via gp (.sdata do SLUS), nao literais no pseudo-C; mapear a
  .sdata e quem le cada endereco (pulo, aceleracao, gravidade do personagem). Depois: IA dos inimigos, tipos de caixa, som.

### Atualizacao 13 — constantes do controle do Crash (item 1 da ordem combinada)
- A hipotese da Atualizacao 12 (constantes na .sdata via gp) estava errada: gp = 0x3114f0 (entry) e a .sdata so tem
  7 floats plausiveis. **As constantes estao na instancia `act_CRASH` da fase** (beach.rm2, camada 0, instancia 14):
  depois do id do objeto (u16) vem 3 u32 e 3 listas [u32 n][n x] = 9 inteiros 16.16, **56 floats**, 3 inteiros.
  O codigo nativo le cada um com `FUN_002618b8(inst, i)` (floats) e `FUN_00261778(saida, inst, i)` (inteiros);
  quem chama com indices 0..0x35 esta em 0x143xxx-0x14fxxx (controle do Crash).
- Decodificado e aplicado (configuracoes.json, fonte "dados", com funcao e indice):
  | indice | valor | uso (funcao) |
  |---|---|---|
  | 6 | 2,5 | caminhar (FUN_0014fe88 caso 4; a animacao WALK media 2,6) |
  | 7 | 9,0 | correr (FUN_0014fe88 caso 5; antes 7 provisorio) |
  | 15 / 16 | 8,0 / 13,0 | pulo tipo 2: velocidade no ar / vertical (FUN_001489d0) |
  | 17 / 18 | 37,556 / 57,874 | gravidade do pulo ate o topo / depois (FUN_00148648 / FUN_001488a8) -> altura 2,25 m |
  | 19 / 20 | 8,0 / 16,0 | pulo duplo (tipo 4, apertar no ar): ar / vertical |
  | 21 / 22 | 64,0 / 72,951 | gravidade do pulo duplo subida / descida -> +2,0 m |
  | 23 / 24 / 25 / 26 | 11 / 5 / 10 / 14,938 | pulo tipo 5/8 (ar / vertical / g sobe / g desce) - nao usado ainda |
  | 29 | 0,05 | janela (s) usada em FUN_00149270 - a confirmar |
  | 38 / 39 | 0 / 0 | tipo 10 (desligado no Crash da praia) |
- Nucleo: gravidade por fase do pulo (simples/duplo), pulo duplo 1x por salto (anim 13 via
  COM_GENERIC_CHARACTER_DOUBLE_JUMP), velocidade no ar 8 m/s; queda de borda segue com -35 (FUN_00151758).
  `__CEW_ESTADO` traz pulosDuplos e tipoPulo. Nucleo 9/9; Playwright 6 aprovados (2 `fixme`).
- Pendente: se FUN_0015dec8 (teste em FUN_00149270) tambem olha o botao solto (pulo de altura variavel); tipos de
  pulo 3/5/6/8/9 (provavel: pulo baixo, mola, deslizar...); significado dos outros floats (1 50, 2 5,2, 3 15, 4 50,
  9 10, 10-14, 27-33, 40-49) e dos inteiros 16.16 (6/7 = 4,0 lidos junto com o pulo). Proximo: IA dos inimigos.

### Atualizacao 14 — condicoes dos scripts no executavel e raio de reacao do original (item 2: inimigos)
- **Tabela de condicoes** do SLUS: 0x2ecc40 (646 construtores; cada um aloca 0x14 B e grava id em a1 e vtable em a0;
  metodo 5 da vtable = avaliacao). Mapa id -> vtable de 282 condicoes. (0x2ec1e0 = construtores de comandos.)
- Decodificadas: **517 = distancia^2 do objeto ao Crash** (FUN_001284c0; 1e30 em outro pedaco); 47 = inteiro 0 da
  instancia == parametro (variante de comportamento escolhida na fase, FUN_00229918); 91 = variavel byte[p] do objeto
  (0x229540); 92 = byte[p] == limiar (0x229568). As condicoes valem "resultado > limiar" (bit "nao" inverte).
- Caranguejo (COM_GLOBAL_CRAB_ROAM): Crash a menos de 5 m -> Random 0,75 -> HIDE (25%) ou ATTACK (75%); HIDE volta
  quando o Crash passa de 6 m; INIT ativa a 13,4/20 m.
- `twinsanity_scripts.py`: scripts/sub-scripts ganham `distancia_crash` [{estado, raio_m, perto, estado_destino}]
  (13 pedacos regenerados). Jogo: raio de reacao por criatura = menor raio "perto" dos scripts; volta ao ocio acima do
  menor raio "longe" maior (histerese); distancia 3D como no original; caranguejo pode esconder. Raio fixo de
  configuracoes.json so para quem nao tem 517. Playwright 6 aprovados (2 `fixme`).
- Proximo: movimento das criaturas (estados com bloco "movimento": floats como 0,25/3,675 = velocidade/raio de passeio?),
  dano no Crash (ATTACK), comandos 549/122/60/62 (pathfind/alvo).

### Atualizacao 15 — criaturas andam, perseguem e ferem o Crash
- Bloco de movimento dos estados (bit 0x4000): tipo = bits & 0xff. Tipo 0x48/0x68 = ir ate um alvo; 1o float guarda o
  alvo como inteiro (251 = alvo atual, definido por cmd 549 antes; 248 = investida; 252 = ponto de caminho) e o 2o e a
  velocidade: caranguejo PATHFIND 2,8 / PATHFIND_RUN 4,0 / ATTACK 2,8 m/s; macaco ANGRY_CHARGE 10 m/s. Hipotese pelos
  dados (nao conferida no executavel); demais tipos (0x28 0x2a 0x2f 0x50...) listados, nao interpretados.
- `twinsanity_scripts.py` exporta `movimentos` [{estado, tipo, bits, alvo, floats}] por script/sub-script.
- Jogo: na reacao a criatura vai ate o Crash na velocidade do script de reacao (para a 0,8 m, segue o chao da colisao);
  no ocio volta para onde nasceu; escondida ou levando golpe fica parada. Encostar atacando sem o giro = dano
  (`ferirJogador` no nucleo: -1 vida, volta ao checkpoint, intervalo de 1,5 s) - PROVISORIO: Aku Aku/invencibilidade e a
  animacao de morte do original nao lidos. `__CEW_ESTADO.jogador.danos`.
- Teste `criaturas.spec.js` reescrito (segue a criatura pelo indice): raio 5 m e velocidade 2,8 do caranguejo, reacao,
  dano (se atacou), golpe com o giro. 3/3 repeticoes; suite 6 aprovados (2 `fixme`).
- Proximo: tipos de caixa e regras (item 3), depois som (item 4).

### Atualizacao 16 — tipos de caixa e regras (item 3)
- Slots de script das caixas = tipo de toque (pelo padrao entre tipos): 6 giro, 5 pular em cima, 4 bater por baixo,
  2 golpe forte (bundada?). Comandos lidos: **523 = quique** (gravidade 50 + altura, floats com tag 4 nos bits baixos):
  basica 2,5 m, molas 5 m (ferro: 6 m com a condicao 46 p=74), TNT 1,6 m; **512 = cria objetos** (FUN_0010d3e8):
  objeto 1 = REDWUMPA x sorteio entre os nibbles de um byte - basica 0x51 = 1..5, surpresa 0xa5 = 5..10; **8 = dar item**
  (vida, Aku Aku); TNT: COM_TNT_CRATE_COUNTDOWN = 1+0,5+0,5+4x0,25 = 3,0 s (anims 8/9/10 = 3,2,1); nitro: todo toque explode.
- `src/nucleo/caixas.js` (novo, testado em Node): basica/surpresa/vida/Aku (giro ou pulo quebram; pulo quica), mola de
  madeira (quica, giro quebra), mola de ferro (quica), ferro e reforcada (nao quebram), TNT (pulo = contagem 3 s; giro
  explode), nitro (encostar explode). Explosao fere o Crash e quebra/explode as vizinhas (cadeia).
- Nucleo do jogador: `quicarJogador` (gravidade propria do quique) e Aku Aku (cada mascara absorve um dano, ate 3;
  1,5 s sem dano depois de ferido). Encostar numa caixa nao a quebra mais (como no original).
- HUD: total so de caixas que contam; `__CEW_ESTADO.hud.aku/explosoes`, `jogador.quiques`; `__CEW_TESTE.caixas()`.
- Testes: nucleo 14/14; `tests/caixas.spec.js` (pulo em cima quica e quebra, giro quebra, nitro explode); suite 7 aprovados (2 `fixme`).
- PROVISORIO: raio da explosao 2,5 m, alcance do giro 1,3 m, caixas multiplas (MULTIPLEHIT = basica), interruptores,
  detonador, caixas sem colisao solida (andar atravessa), maximo de 3 mascaras. Proximo: som (item 4).

### Atualizacao 17 — sons (item 4)
- **Secao 10/6 do rm2 = amostras**: container comum; cada subsecao (id = id global do som) e um cabecalho de 22 B
  (u32 3, u16 passo, 0x20, 0x10, 0x2000, 0x2000, u32 tamanho, u32 deslocamento); os dados ficam depois dos cabecalhos em
  PS-ADPCM mono (VAG sem cabecalho). Taxa = passo x 48000 / 4096 (0x0eb3 = 44,1 kHz, 0x0759 = 22,05 kHz, 0x0555 = 16 kHz).
  Decodificador de VAG + OGG (ffmpeg) em `conversores/tt/twinsanity_sons.py` -> `web/assets/sons/<pedaco>_<id>.ogg` e
  `web/dados/sons/<pedaco>.json` (id global -> arquivo, taxa, duracao). A fase sobrescreve o Default.rm2. 13 pedacos, 481 OGGs.
- **DoSound (cmd 11)**: construtor 0x102b5c (objeto de 0x48 B, vtable 0x2fd898), executor FUN_0021dd58 (via thunk 0x224898).
  args[0] = flags: bits 0-3 = quantos ids (sorteia um, FUN_0018c018), 0x780000 todos ligados = id direto, 0x4000 variacao
  (args[8]), 0x10000 volume (args[7]), 0x20000 atenuacao por distancia (args[5]), bits 8-10 canal; args[1..] = ids u16 que sao
  **slots do objeto**. Slot -> id global pela **5a lista do objeto 10/0** (depois de OGIs, animacoes, scripts e uma 4a lista;
  FUN_0021e260 -> FUN_002615f8, `& 0x7fff`). Conferido: TNT_COUNTDOWN slot 0 -> id 14 (bipe 0,24 s); BASIC_CRATE_BREAK slot 1 -> 21
  (0,8 s); mola de madeira LANDED_ON slot 3 -> 20; Crash: pulo parado/correndo slot 0 -> 137, pulo duplo slot 1 -> 138, giro
  slots 2/3 -> 133/134.
- `twinsanity_scripts.py`: scripts e sub-scripts ganham `sons` [{estado, slots, grupo, variacao?, volume?}] e o objeto
  `sons_slots`; os 13 JSON de scripts foram regenerados.
- Jogo: `nucleo/sons.js` (indexar/escolher, testado em Node), `adaptadores/som.js` (Web Audio; so toca depois do 1o gesto; a
  pausa/menu suspende o contexto). Tocam: pulo, pulo duplo, giro (scripts do Crash), caixa quebrada (*_CRATE_BREAK), pisar na
  caixa (*_LANDED_ON), 7 bipes do TNT, explosao TNT/nitro (*_EXPLODE), fruta, criatura golpeada e reacao (script de reacao).
  `__CEW_ESTADO.som` = {tocados, descartados, erros, ultimos, ativo}. Nucleo 16/16; Playwright 8 aprovados (2 `fixme`),
  novo `tests/sons.spec.js`.
- PROVISORIO / nao feito: instantes dos bipes do TNT (0, 1, 1,5, 2, 2,25, 2,5, 2,75 s; so se sabe que sao 7 em 3 s); som da
  fruta da fase (usa MOBILEWUMPA_PICKUP, a fruta solta nao tem script); atenuacao por distancia linear de 25 m e variacao de
  tom = +-20% x valor (formula de FUN_001e5770 nao lida); aterrissagem, dano do Crash e passos nao tem DoSound nos scripts
  (provavel codigo nativo): sem som; SetSound (86), sons "por superficie" (flags sem 0x780000) e o fallback para o objeto pai
  (FUN_0023cc18) ignorados. **Musica de fundo nao ligada**: o vinculo fase -> faixa do MUSIC.MH nao esta nos scripts achados
  (act_AMBIENCE_MANAGER/act_GLOBAL_AMBIENT_SOUND_Beach nao tem DoSound nem slots); precisa decodificar o comando que
  inicia musica (provavelmente nativo, via LevelSelect/AMBIENCE_MANAGER). Os OGGs das faixas ja estao no manifesto.

### Atualizacao 18 — areas que matam (superficies mortais)
- **Evidencia**: nos flags da tabela de superficies (Default.rm2 7/5, FUN_0027e5d0) o **bit 9** liga o "efeito de contato":
  FUN_00135af8 e FUN_00135c58 so chamam `FUN_00140958(corpo, superficie + 0x40)` (metodo 0x4c do corpo) quando `(flags >> 9) & 1`.
  O bloco +0x40 (32 B) = vec4 + u32 (mascara do efeito, disco 98) + u8 (**dano, disco 102**). Os unicos 5 tipos com bit 9 sao
  os unicos com dano 100: **3, 4, 5, 23, 26** (a agua 12, com respingo, tem bit 2 de mascara e dano 0). 23 = fundo do mar (55 mil
  triangulos, todas as fases com mar), 3 = caldeiras/nucleo, 4 e 5 = abismos/gelo/caverna, 26 = so l05roids.
  `superficies.json` ganhou `efeito_contato`, `efeito_mascara`, `dano`, `mortal` (twinsanity_colisao.py).
- **Nao lido**: o que o metodo 0x4c do Crash faz com o dano (assumido: 100 = morte, sem Aku Aku) e o que cada bit da mascara significa
  (3: 0x00800008, 4: 0x400, 5: 0x04000000, 23: 0x02008000, 26: 0x80). Tipos 5 e 26 sao passaveis (o Crash cai) e 3, 4, 23 solidos.
- **Jogo**: triangulos mortais em 2 grades (23 = 'afogar', demais = 'superficie'); `mundo.perigo(x,y,z)` -> causa; pes a <= 0,35 m
  da superficie (ou ate 0,6 m abaixo) = morte. `?perigo=0` desliga. `__CEW_ESTADO.colisao_fonte.mortais/triangulos_mortais`,
  `__CEW_TESTE.pontoMortal(tipo)`/`perigo`.

### Atualizacao 19 — cenas de morte por causa
- Scripts do Crash com morte: so **COM_CRASH_FALLING_DEATH** (id 21: sem animacao nem timer) e **COM_CRASH_DEFAULT_DEATH** (id 4895)
  + sub-script COM_GENERIC_CHARACTER_DEFAULT_DEATH (id 25). Nao ha script/objeto/string ANGEL, ghost, halo, cinzas ou bolhas no jogo
  (grep nos .rm2/.sm2/Default): o "anjo" e o proprio Crash na anim 1206 (slot 83). DEFAULT_DEATH tem 4 ramos escolhidos por bits do
  estado do personagem (obj+0x84 -> +0x30; condicoes 593/594/596/610/611/625/626/638 decodificadas em 0x12cxxx-0x12dxxx):
  | ramo | conteudo | causa assumida (PROVISORIO) |
  |---|---|---|
  | estados 2->3->6->7->8->10 | anim 653/654 (slots 81/82), timers 0,5 + 2,82 + 1,2 s, movimento tipo 42 (floats -20 e 40), cmd 517 | afogar/superficie (com a 1206 do estado 16) |
  | estado 1 (sub-script 25) | anims por bits: cond 611 (bit 1) slot 5, 625 (bit 25) slot 4, 638 (bits 3|22) slot 3, senao anim 14 (1,28 s) | criatura |
  | estado 16 (cond 626 = bit 2) | anim 1206 (3 s) + mensagem | anjo |
  | estado 11 (cond 610 = bit 7) | cria objetos (cmd 8/1/94), slots 6/7/3 sem anim | nao reproduzido (eletricidade/queimar?) |
  O que seta cada bit nao foi lido; eletricidade, queimar e afogar com bolhas nao tem script proprio achado.
- Nucleo (`jogador.js`): `matarJogador(j, causa)`; `ferirJogador(j, causa='criatura')`; cena por causa (`MORTE`/`CENA_DA_CAUSA`):
  queda (FALLING_DEATH, 0,8 s) / afogar+superficie = anjo (queda 654 0,5 s -> anjo 1206 2,82 s -> sobe 1,2 s) / criatura = generico
  (anim 14, 1,28 s + 0,5 s) / explosao (TNT/nitro) = lancado (anim 654 + arremesso) + 1,2 s. Sem controle durante a cena; depois
  volta ao checkpoint; cada morte custa 1 vida. Halo sintetico no anjo (PROVISORIO); sobe 2 m/s e some.
- Testes: nucleo 18/18; `tests/morte.spec.js` 3 aprovados (fundo do mar = afogar com anjo 1206, criatura = anim 14, explosao = 654).

### Atualizacao 20 — camera nao atravessa a geometria
- `adaptadores/colisao.js`: novo `raio(ox,oy,oz,dx,dy,dz,max)` (primeiro triangulo de qualquer inclinacao; varre as celulas do raio).
- `jogo.js`: grade de colisao propria da camera (a colisao do jogo sem as barreiras invisiveis, tipo 27); raio do alvo (Crash + 1,2 m)
  ate a posicao desejada; se bater, aproxima com folga de 0,35 m (minimo 1,2 m). Suavizacao: encurta rapido (18/s) e volta devagar
  (2/s). `?cam_colisao=0` desliga. `__CEW_ESTADO.camera.distancia_efetiva/distancia_pedida`, `__CEW_TESTE.camera()/raioCamera`.
- Original: nao verificado (o SLUS esta sem nomes e nao achei a funcao da camera); a folga e os tempos sao PROVISORIOS.
- Teste `tests/camera.spec.js`: acha um ponto com parede atras da camera, a distancia efetiva encurta e nao ha nada entre o alvo e a camera.

### Atualizacao 21 — rotacao automatica da camera por zona (yaw)
- **Convencao** (dados, 4 de 4 transicoes): na sequencia de zonas do caminho da praia 6 -> 5 -> 9 -> 7 -> 8 (centros em
  dados/cameras/beach.json) a direcao do percurso entre centros e 116, 187, 130 e 142 graus e os yaw das zonas -59, 6,8, -49,8 e -31,9:
  **yaw da zona = percurso + 180**, i.e. a direcao do alvo para a camera. No jogo (camera olha para (sin yaw, cos yaw)) vale
  yaw_jogo = yaw_zona + 180 + rotacao Y da matriz do pedaco. As zonas alongadas em z (hubb#1 0 graus, beach#1 4, beach#4 180) ficam
  alinhadas ao eixo, coerente. Codigo da camera no SLUS nao lido.
- Ligado por padrao: ao entrar numa zona a camera gira pelo caminho mais curto no tempo de mistura dela (zona sem yaw = mantem).
  `?cam_yaw=0` desliga, `?cam_yaw_ajuste=graus` soma ajuste. Teste `tests/camera_yaw.spec.js` (zonas beach#9 e #7).
- Sub-cameras (trilho/spline/ponto): nao feitas — a camada de dados so traz as zonas retangulares (tipo/tipo2 sempre null); formato dos trilhos nao decodificado.

### Atualizacao 21b — correcao: Crash preso na pose da morte depois de reaparecer
- Causa: a acao da morte (LoopOnce + clampWhenFinished) continuava com peso 1 no mixer depois do checkpoint e vencia o ocioso.
  Correcao: ao reaparecer `mixer.stopAllAction()`, zera script/clipe atuais, restaura opacidade/halo e os contadores de eventos
  (aterrissagem/pulo/giro) e forca o ocioso no quadro seguinte (historico registra `reaparecer`). `__CEW_TESTE.acoesAtivas()`.
- Teste (`morte.spec.js`): dano de criatura -> morte -> reaparece -> `animacao.script` volta a COM_CRASH_IDLE/RUN, so clipes
  de ocio/corrida ativos no mixer (nenhum anim_14/654/1206) e o Crash anda com a tecla W.
- Nota: pelo modelo "1o corpo cujo teste vale" (ver Atualizacao 22), o estado 0 de COM_CRASH_DEFAULT_DEATH (primeiro corpo = Else)
  sempre cairia no ramo generico (sub-script 25); os outros ramos (653/654, 1206, estado 11) podem ser codigo morto.

### Atualizacao 22 — maquina de estados real das criaturas (interpretador dos scripts) e inimigos que morrem/recuam
- **Interpretador** `app/src/nucleo/maquina.js` (testado em Node, dados reais de `dados/scripts/beach.json` campo `maquina`):
  execucao = script + estado + tempo; o estado roda o sub-script do campo `s` como filho e o pai segue quando ele termina;
  corpos testados em ordem (o Else, cond 2, so se nenhum outro valer); o 1o que vale executa os comandos e vai ao destino.
  Bloco de movimento tipo 0 = temporizador do estado (1 float = s, 2 = sorteio min..max); "Next" (0) espera o temporizador,
  o filho terminar e, em estado com movimento, chegar ao alvo. Estado terminal = sem corpos, sem sub-script e sem movimento;
  estado so com movimento termina ao chegar; estado so com sub-script termina com ele.
- **Descoberta**: nos scripts da familia CREATURE_BASIC (macaco) o campo `s` do estado e um **SLOT do objeto**, nao o id
  (ECOLOGY_IDLE estado 12 -> slot 21 = IDLE_WANDER; o id global 21 e COM_CRASH_FALLING_DEATH, o que deixava o macaco "morrendo").
  Slot tem prioridade (< 256). Cmd **124 RunScriptSlot** (args[0] & 0xFF = slot) troca o script em execucao.
- **DoAnim** (cmd 9): toca 1x (LoopOnce + clamp) quando o estado destino espera AnimationFinished (7) ou tempo restante (58);
  senao em loop. Os bits de args[0] (0x1ff1/0x2ff2/0x3ff1...) nao separaram loop/1x nos 13 pedacos (contagem no relatorio de
  trabalho): fica a regra pelo destino (PROVISORIO). SetCounter 68 / ModifyCounter 69 = byte[p] do objeto (conds 91/92).
- **Condicoes conferidas no executavel** (metodo 5 da vtable, tabela 0x2ecc40): 51 = ultima mensagem recebida (obj+0x8e) == p
  ha <= intervalo s (FUN_0023cbb0, tempo em obj+0x94); 67 = bit p das **flags da instancia** (*(obj+0x80); 3o u32 depois do id do
  objeto na instancia: minhoca 0x389b26 bits 19-21, macaco 0x98832e bit 20 = IDLE_PATROL); 14 = byte +0x41 da navegacao
  (obj+0x124) != 0 -> ha rota; 21 = navegacao tem no de destino; 8 = bit 3 do estado da navegacao (caminho falhou); 52 = byte
  +0x44 + 1 == p; 56 = bit 0 de obj+0x88; 133 = obj+0x154 != -1 (criado por outro objeto); 138 = distancia^2 ao alvo (gaivota).
  Modeladas por contexto (PROVISORIO): 13 = alvo nao alcancado, 547/66 = chegou, 9 = distancia^2 a casa, 77 = sempre ha alvo,
  521/523/522/535 = tipo do toque (giro/deslizar/golpe forte/pulo em cima), 524 falsa (=> ramo da morte), 53/37/147 verdadeiras;
  55/86/89/46/106 falsas. Com isso nenhuma condicao desconhecida nas 7 criaturas da praia (caranguejo, minhoca, gaivota, macaco,
  galinha, borboleta, revoada).
- `twinsanity_scripts.py`: `rotas.instancias` ("camada:id" -> flags, inteiros 16.16, floats e inteiros da instancia); 13 JSON
  regenerados. O jogo passa flags/int0 da instancia ao contexto (conds 67/47).
- **Toques por slot (como nas caixas)**: giro encostado -> slot 6, pular em cima (caindo, ate 0,9 m na horizontal) -> slot 5.
  Caranguejo: HIT_NONRADIUS -> DAMAGED_SPIN (ou JUMPEDON -> KNEEDROP) -> DROP_TOOL -> DEAD_BODYPOP (DoParticle ENEMY_POP1/2)
  -> DESTROY -> **DestroyMe (cmd 85)**: a criatura some e deixa de ferir/reagir (`criaturas_mortas` no estado). Minhoca: SPUN
  (recua e volta ao START) e SQUASHLAUNCH (**cmd 523 modo 2 = 10 m**: lanca o Crash), nunca morre. Cmd 523 nas criaturas:
  modo (args[7] & 0xF) 2 = altura em args[5], 1 = velocidade vertical em args[2] (JUMPEDON 15 m/s -> 2,25 m).
- Jogo: modo da criatura derivado do script ativo (reacao = ATTACK/CHARGE/SCARED...; golpe = script de toque; morta);
  dano no Crash so em script de ataque mirando o Crash (cmd 549), encostando sem giro. `__CEW_TESTE.criaturas()` traz script,
  historico, toque, morta, flags, andou, pontos.
- Testes: nucleo 22 -> com 4 casos de maquina (caranguejo acorda/ataca 0x48 2,8 m/s; giro mata; minhoca nao morre e lanca 10 m;
  sub-script por slot do macaco; DoAnim 1x/loop); Playwright `inimigos.spec.js` (caranguejo morre e nao fere; minhoca recua,
  volta e lanca o Crash) e `criaturas.spec.js`.
- Corrigido: `sons.spec.js` esperava `beach_21.ogg`; o som da quebra vem da tabela do Default (`default_21.ogg`) quando a caixa
  esta noutro pedaco. Testes de navegador em paralelo (2 workers) falham por carga: rodar com `--workers=1`.

### Atualizacao 23 — rotas das criaturas no cenario
- Subsecoes 3 (posicoes, vec4) e 4 (caminhos: u32 n + n x vec4) das camadas do .rm2 -> `rotas.posicoes/caminhos` dos JSON de
  scripts; a instancia aponta pelos ids de `ligacoes.posicoes/caminhos` (cena: `id_original` "camada:id"). Na praia so a
  revoada (BIRDCLUMP, caminho 0 com 33 pontos) e a cutscene tem caminho; as 6 minhocas tem 1 posicao (= onde nascem). O
  CREATURE_SPAWNER aponta 6 posicoes (pontos de surgimento). Caranguejo, galinha, gaivota e macaco nao tem rota ligada: o alvo
  252 ("ponto de caminho") deles vem da navegacao nativa (obj+0x124, grafo nao achado) -> passeiam ate 4 m de onde nasceram (PROVISORIO).
- Movimentos (bloco do estado): alvo 248/251 = Crash quando o script mirou nele (cmd 549 em ATTACK/CHARGE/DO_TREE), 252/254/
  250/1 = proximo ponto da rota (avanca ao chegar), 246 = onde nasceu. Velocidade (PROVISORIO, pelos valores): 0x48/0x68 com
  2 floats = 1o (caranguejo 2,8/4), com 3+ = 2o (galinha 1,5 passeio / 6 fuga, macaco 10/5/16, gaivota 2); voo 0x50/0x53/0x56 =
  1o (gaivota 5, borboleta 4, revoada 4), limite 12 m/s; voo sobe/desce ate a altura do ponto. Bloqueado no chao -> cond 8 e
  proximo ponto. Saltos 0x2a (vertical, gravidade: minhoca 2,5/10 sai do chao, caranguejo BURROW -3/2 afunda) e 0x2f (frente,
  vertical, gravidade: recuo -2/5 do DAMAGED_SPIN, decolagem da gaivota 8/4/5) aplicados a altura/posicao do modelo.
- Teste `inimigos.spec.js`: >= 3 criaturas andam sozinhas e a revoada tem os 33 pontos do caminho.
- Correcao (SetCounter/ModifyCounter): o valor vem **etiquetado** como os floats (FUN_002092d8 decodifica pelos 3 bits baixos):
  0x8 = 1, 0x40 = 8, 0xfffffff8 = -1 (confere com os limiares 1-4 da cond 92 nos mesmos indices); executor do cmd 68 =
  metodo 7 da vtable 0x2fed98 (0x2121f8), indice = u16 em cmd+0xc, flag 0x2000000 = sorteio, 0x1000000 = grava nos objetos
  ligados. Consequencia: o caranguejo da praia (int0 0) passa do INIT (SetCounter 0 = 1) ao **IDLE** (START estado 1: cond 92
  vem antes da 47) e nao ao ROAM/ATTACK; pelo modelo "1o corpo que vale" ele so passeia/gira. Quem reage ao Crash na praia: galinha
  (SCARED), gaivota (TAKEOFF), macaco (ECOLOGY_IDLE -> 517). A ordem de avaliacao dos corpos (1o vs ultimo verdadeiro) segue sem
  prova no executavel (PROVISORIO).

### Atualizacao 24 — colisao do Crash: cilindro contra as paredes, subpassos e quinas
- `adaptadores/colisao.js` `empurrar(x, yPes, z, r, altura, degrau)`: cilindro do jogador (raio 0,35, de yPes + degrau a yPes +
  1,1) contra os triangulos de parede (|normal.y| < 0,6) das celulas proximas; 4 alturas de amostra; ponto mais proximo do
  triangulo (faces, **arestas e quinas**, Ericson 5.1.5) e empurrao no plano XZ ate a distancia r; ate 4 iteracoes (cantos).
  Paredes mais baixas que o degrau (0,45 m) nao contam (o chao sobe o degrau).
- `nucleo/jogador.js`: com `mundo.empurrar`, o passo horizontal e dividido em subpassos de no maximo r/2 (9 m/s a 60 Hz = 0,15 m;
  empurroes/quiques maiores viram varios) e a velocidade contra a normal media do empurrao e cortada (desliza na parede). Sem
  ele, o raio unico antigo. A grade do jogo ja so tem superficies solidas (flags & 0x40) e as barreiras de carregamento (tipo 27)
  fechadas; `jogador.colisoes` conta os contatos.
- Testes: nucleo (9 m/s contra parede fina para a ~r dela; diagonal desliza; 20 m/s com passo 0,33 m nao atravessa; 4 entradas
  contra a quina de uma coluna 1x1 nao entram; canto em L para a r de cada parede; degrau de 0,3 m sobe). Playwright
  `colisao.spec.js`: acha uma parede real perto do inicio da praia (`__CEW_TESTE.acharParede`), corre contra ela de frente e a
  +-35 graus por 2,5 s (`__CEW_TESTE.entrada({x, z})`): nao passa e o segmento partida -> parada nao cruza parede.

### Atualizacao 25 — efeitos de particulas (DoParticle, cmd 10)
- **Secao 8 do .rm2 = sistemas de particulas**: Default.rm2 = 24 B de cabecalho, u32 versao 0x1e, u32 quantidade (255) e
  registros de 828 B com nome (16 B); nas fases a secao comeca direto na versao (praia: 4 WATERFALL_MIST). **DoParticle args[0] &
  0xFF = indice do sistema global**: caixa CRATE_BREAK (0), TNT_BREAK (1), NITRO_BREAK (2), giro do Crash CRASH_SPIN1 (3),
  WUMPA_PICKUP (5), golpe nas criaturas gen_IMPACT1 (127) + IMPACT_RADIAL1A (37), minhoca WORM1 (183), morte da criatura
  ENEMY_POP1/2 (210/211), morte generica do Crash DEATH_POOF, nitro EXPLODE_NITRO1A-C. Bits altos (0xfe81....) nao decodificados.
- `conversores/tt/twinsanity_particulas.py` -> `web/dados/particulas.json`. Campos lidos (hipotese pelos valores, PROVISORIO):
  u16 @18 = quantidade (caixa 10, TNT 32, ENEMY_POP 20), u16 @26 = vida em quadros (caixa 120 = 2 s), floats @170-200 = 2 cores
  RGBA (inicio/fim; RGB 0-255, 128 = 1,0 no PS2), floats @812-820 = velocidade por eixo. Forma do emissor, textura, tamanho e
  gravidade nao decodificados (esfera de velocidades, ponto aditivo de 0,18 m, gravidade -9,8 nos "pedacos").
- `nucleo/particulas.js` (testado em Node) + `jogo.js` (um THREE.Points de ate 3.000 particulas): caixas (DoParticle do script de
  quebra; TNT sem script na praia = TNT_BREAK + EXPLODE_1A, PROVISORIO), giro do Crash (COM_CRASH_SPIN), fruta (WUMPA_PICKUP, a
  fruta da fase nao tem script: PROVISORIO), scripts das criaturas (golpe, morte, minhoca), morte do Crash por criatura
  (DEATH_POOF) e por explosao (EXPLODE_1A, PROVISORIO). `__CEW_ESTADO.particulas` = {emissoes, vivas, ultimas}.
- Testes: nucleo (indices/nomes, DoParticle das caixas e da morte, emissao/vida); Playwright `particulas.spec.js` (giro =
  CRASH_SPIN1, caixa = CRATE_BREAK).

### Atualizacao 26 — sombras e luzes (pedido do usuario)
- **Comandos de criacao do objeto** (10/0): bloco `[u32 n] + comandos` no FIM do objeto, no formato dos scripts (u32 id |
  0x1000000 = ha proximo). `twinsanity_scripts.py` `comandos_criacao` acha o bloco (1o deslocamento, byte a byte, cujo
  encadeamento fecha no fim do objeto - um sufixo tambem fecha, por isso do inicio) e `sombra_do_objeto` exporta
  `objetos[].sombra` = {parametros, circulos, segmentos} (13 JSON regenerados). Na praia tem sombra: act_CRASH, caixas (16 tipos),
  caranguejo, galinha, pedra do macaco, castanha de Wumpa.
  | cmd | args (floats com etiqueta 4) | Crash |
  |---|---|---|
  | 187 SetShadow | [?, alcance, intensidade, ?] | 30 / 20 / 20 (caixas 30/10/10, nitro 30/2/2, fruta 30/10/0) |
  | 188 SetShadowCircle | args[0] >> 16 = junta; raio x, raio z | juntas 0 (0,25), 2 (0,175), 3 (0,15), 4 (0,125), 28 (0,1 x 0,2) |
  | 189 SetShadowMesh | bytes 2/3 de args[0] = juntas A, B; raio | 12 segmentos dos membros (13-14, 14-15, 15-23, 17-18...; 0,05-0,1) |
- Jogo: cada circulo/segmento vira uma forma solida (disco / capsula) presa a junta (ossos `*_j<k>` do GLB), projetada na
  vertical no chao da colisao (+3 cm, polygonOffset); as formas de todas as sombras se unem pelo stencil (cada pixel escurece
  uma vez, como uma unica sombra). Objeto so com SetShadow = 1 disco do tamanho da caixa do modelo. Opacidade = intensidade/32 x
  (1 - altura/alcance), minimo 15% (PROVISORIO: o codigo nativo que desenha a sombra nao foi lido; o 1o e o 4o argumento do 187
  nao foram identificados). `?sombra=0` desliga. `__CEW_TESTE.sombras()`.
- **Luzes**: pontuais do .sm2 (huba 4, hubb 2, docent 5, totemex 7; praia 0) entram no shader da luz por vertice (ate 8, posicao
  transformada pela matriz da montagem; queda linear ate o raio x n.L - PROVISORIO). **Personagens** (skins) agora recebem a mesma
  luz da fase (ambiente + 2 direcionais + pontuais) com a normal deformada pelo esqueleto (objectNormal), x255/128 como o cenario
  (PROVISORIO: o VU do PS2 iluminava as skins pela luz do cenario, mas ganho/luzes por personagem nao foram lidos). `?luz_personagem=0`
  desliga. `estado.luzes`, `__CEW_TESTE.luzes()`.
- Teste `sombra.spec.js`: Crash com 17 partes de sombra no chao sob ele, >20 sombras na fase, opacidade cai no pulo, skins
  iluminadas.

### Atualizacao 27 — caixas solidas (pendencia da Atualizacao 16)
- `nucleo/caixas.js` `mundoComCaixas(mundo, caixas)`: as caixas inteiras viram blocos (lado = largura da caixa do modelo, entre
  0,6 e 1,2 m): o topo e chao (fica de pe na de ferro/mola de ferro/reforcada) e o cilindro do Crash sai dos lados (ponto mais
  proximo do quadrado). Quebrada = some da colisao. `?caixas_solidas=0` desliga.
- `jogo.js`: `passoCaixas` roda ANTES de `passoJogador` - o pulo em cima (caindo, pes perto do topo) e visto antes de o Crash
  pousar no topo solido, entao a basica/TNT/mola quicam e quebram como antes.
- Testes: nucleo (9 m/s contra a caixa de ferro para a meia-largura + raio; cai e fica de pe em y = 1; na basica quica e quebra
  antes de pousar); `caixas.spec.js` gira ao lado da caixa testando os 4 lados (paredes e a propria caixa empurram).
- Testes de caixa (`caixas`, `sons`, `particulas`) escolhem uma basica sem outra empilhada em cima (`semCaixaEmCima` em
  cew_helpers.js): com caixas solidas, cair "dentro" da de cima empurra o Crash para o lado.
- Proximas pendencias (nao feitas nesta rodada): musica de fundo (vinculo fase -> faixa: so a string "Crash6\Music" e "%s.mb" no
  SLUS, sem referencia direta achada), interruptores/detonador, golpe forte (slots 2/7), ordem de avaliacao dos corpos (1o vs
  ultimo verdadeiro) e o grafo de navegacao das criaturas (alvo 252 sem rota).

### Atualizacao 28 — Aku Aku (mascara que segue o Crash)
- **Correcao no conversor de scripts**: um objeto da fase que aponta scripts que so existem no Default.rm2 (act_CHECKPOINTCRATE,
  act_AKUAKUCRATE da praia) sobrescrevia o objeto global com lista vazia; agora os scripts da fase completam os globais (13 JSON
  regenerados: a caixa de Aku Aku tem COM_AKUAKU_CRATE_BREAK/LANDEDON, a de checkpoint COM_CHECKPOINT_CRATE_*).
- **Dados do original**: caixa AKUAKU = cmd 8 (dar item, 0,75) + DoSound slot 1 (id 21) ao quebrar; pulo em cima tambem da o item e
  quica (523). Objeto **AKUMASK (348)**: modelo rigido 98330d7f (o mesmo nos 3 niveis: nao ha outro objeto/modelo de Aku na praia,
  pier ou hubs), script COM_AKUMASK_DEFAULT so chama os comandos nativos 645 e 655 (seguir o Crash / aparencia = codigo nativo,
  nao lido), sons do objeto: slots 0/2/4 = id 59 (1,8 s - a fala, "ooga booga") e 1/3/6 = id 200 (0,86 s).
- Nucleo (`jogador.js`): `darAku(j, n)` ate 3; a 3a da **invencibilidade de 20 s** (`j.invencivel`; ferir nao tem efeito) e ao
  acabar volta a 2 mascaras; cada mascara absorve um dano (`akuAbsorvidos`) com 1,5 s sem dano.
- Jogo: a mascara flutua atras e a direita do Crash com balanco (segue com suavizacao); 2 mascaras = maior e com brilho
  (CRYSSPARKLE); 3 = na frente do rosto, dourada, brilho continuo; pegar = som 59 + brilho; absorver = som 200, particula de impacto
  e pisca (some quando chega a 0). `__CEW_TESTE.aku()/darAku()`.
- PROVISORIO: posicao/balanco, efeitos por nivel, duracao da invencibilidade (sem musica: a faixa do Aku nao foi ligada), a
  escolha 59 = pegar / 200 = proteger.

### Atualizacao 29 — caixa de checkpoint e cena
- A caixa de checkpoint vem como categoria 'spawn' na cena; agora e uma caixa (`tipoDaCaixa` -> 'checkpoint'): os slots 1-10 sao
  todos COM_CHECKPOINT_CRATE_OPEN (qualquer toque: giro, pulo em cima...), sem quique nem frutas; conta no total de caixas.
- COM_CHECKPOINT_CRATE_OPEN: DoSound slot 1 (id 23, 1,1 s), DoAnim slot 5 = anim 15 do objeto, cmd 117 [10,0; 0,8] (nao
  decodificado), sem DoParticle. No jogo: salva o checkpoint na caixa, toca o som 23, a caixa "abre" (sobe, gira e some em 0,8 s) e
  o texto CHECKPOINT aparece 2 s (PROVISORIO: a anim 15 e o icone "C" nao estao no modelo rigido convertido; o texto do original
  nao foi achado). `estado.checkpoint`, `__CEW_TESTE.checkpoint()`.
- **Ao reaparecer**, as caixas quebradas depois do ultimo checkpoint voltam (inteiras, sem contagem, descontadas do HUD) e as de
  antes continuam quebradas (`marcarOrdem`/`restaurarDepoisDe` em `nucleo/caixas.js`; PROVISORIO: regra dos Crash anteriores).
  O checkpoint por proximidade fica so para objetos CHECKPOINT que nao sao caixa.
- Testes: nucleo 28 (Aku e checkpoint); Playwright `aku_checkpoint.spec.js` (caixa de Aku -> mascara visivel seguindo o Crash e
  absorvendo um dano; abrir o checkpoint salva, toca a cena, e apos morrer a basica quebrada depois volta e o Crash reaparece na caixa).
- Suite (--workers=1): 20 aprovados, 2 fixme, 1 falha em sons.spec (espera do som da quebra; nao investigada, interrompido a pedido do usuario).

### Atualizacao — cutscenes (videos e transicoes do trecho praia -> bossarea)
- **Modulo novo** `app/src/adaptadores/cutscenes.js` (carregado por `jogo.html`; no `jogo.js` so o gancho
  `window.__CEW_JOGO = { definirPausa, pausado }`). Toca os WebM do manifesto em tela cheia, com botao "Pular (Espaco)" e teclas
  Espaco/Enter/Esc/Z (as teclas nao chegam ao jogo; o original usa "Press (JUMP) to skip movie"), pausa o jogo e o som durante o
  video e devolve ao estado anterior. Fluxo: Jogar -> abertura (H01_a) -> praia; luta com o Cortex comeca -> cartao de intro;
  Cortex derrotado -> H01_f -> tela "CONTINUA..." (PROVISORIO; qualquer tecla recarrega).
- **Evidencia dos videos**: o SLUS guarda 22 caminhos `FMV\...` (0x2f56c0..0x2f5820) na ordem TTIdent, H01_a, H01_f, B01_a, B01_b,
  H02_a, H02_b, H02_ka, H03_f, H02_n, B04_a, H04_da, H04_db, Attract, Bonus1-4, Complete, Spyro, Vivendi (H = hub, B = chefe,
  numero = mundo). Quadros extraidos dos WebM: **H01_a** (37 s) = praia, Crash e o robo do Cortex (abertura); **H01_f** (64 s) =
  Cortex e Crash lado a lado na areia, os Gemeos Malvados aparecem e fogem pelo portal; **B01_a/B01_b** = Gemeos + Totem Tiki e
  termina na torre do gelo (chefe do Totem, hubd - fora do trecho). Nao ha video do Mecha-Bandicoot/Cortex: a intro e vitoria
  dele sao em motor (`act_CORTEX_TRAINING_CUTSCENE_ASSISTANT`, `E3/CLOTHES_CS`, camadas sub 8 nao ligadas). `act_GENERIC_FMV_PLAYER`
  (objeto 905) existe so em hubd, airship, labint e schship e nao tem scripts exportados (codigo nativo): o gatilho/indice exato
  nao foi decodificado.
- **PROVISORIO**: H01_f como video da vitoria (so a posicao na ordem + conteudo apoiam); intro do chefe = cartao "CORTEX" com
  barras de cinema por 3 s (sem video no original); "CONTINUA..."; abertura toca so na 1a vez de "Jogar" por carregamento da pagina.
  TTIdent/Vivendi/Spyro/Attract (boot do jogo) nao ligados.
- **API para o agente do chefe**: `window.__CEW_CENAS.vitoria()` (H01_f + "CONTINUA...", idempotente), `.introChefe()`,
  `.tocar(nome)` (Promise 'fim' | 'pulado' | 'erro' | 'ocupado'; nomes em `.videos`), `.pular()`, `.tocando()`, `.fimDeTrecho()`,
  `.historico`; evento `window` `cew:cena` (`detail: {nome, fase: 'inicio'|'fim', motivo}`); estado `__CEW_ESTADO.cena_ativa` e
  `.ultima_cena`. Sem chamada manual o proprio modulo detecta `__CEW_ESTADO.chefe` (estado != 'espera' -> intro; `derrotado` ->
  vitoria apos 4 s). Ajustes em `__CEW_CENAS.fluxo`.
- **Automacao**: sob `navigator.webdriver` as cutscenes ficam DESLIGADAS (para nao travar os testes que apertam Enter em "Jogar");
  `?cenas=1` liga, `?cenas=0` desliga.
- Testes: `tests/cutscenes.spec.js` (abertura com pular e jogo despausado; fim natural/botao; intro do chefe + vitoria + CONTINUA;
  desligado por padrao). Rodar com `CEW_DEV=1 CEW_PORTA=4183 npx playwright test tests/cutscenes.spec.js --workers=1`; o jogo leva
  ~1 min para carregar com a maquina ocupada.
- Nao feito: cenas no motor (camera scriptada/sub 8), tela de carregamento entre fases.

### Atualizacao — mecanicas do hub (praia/pier/huba..hubd/highpath)
- Ja implementado e testado (nucleo `mecanismos.js`, `coletaveis.js`, `caixas.js`, `jogador.js`): golpe forte (agachar no ar: paira
  0,2 s, cai e o impacto vale como toque slot 7; quebra a caixa reforcada/multipla), deslize (slot 9), detonador -> nitro ligado
  (`ligacoes.instancias`) -> tora que cai vira ponte (hubb), plataforma que sobe com o Crash (highpath), pendulo, planta piranha
  com bola cuspida, gemas (6 cores)/cristal/vida/saude por nome do objeto, checkpoint com restauracao das caixas.
- Revisao do trecho: nao ha portoes, portas ou interruptores com script nas fases beach, pier, huba..hubd, highpath e bossarea
  (contagem de instancias); o unico bloqueio de passagem por mecanismo e a tora do hubb (detonador) e a plataforma da highpath.
  `TRAINING_CAVE_BLOCKER` (hubb, objeto 833, [-83,8,-25]) nao tem scripts exportados e leva a caverna lateral: PROVISORIO, fica
  como cenario solido, fora do caminho principal. `LEVELCRATE`/`GENERIC_FMV_PLAYER`/`BOSSTRIGGER` ficam com rota/chefe/cutscenes.
- Pontos de reaparecimento = caixas CHECKPOINTCRATE (+ INVISIBLE_CHECKPOINT_CRATE na bossarea) e o inicio de cada fase (`CRASH`).
- Testes: `tests/hub_node.mjs` 14 casos; `tests/hub.spec.js` 4 casos: com o carregamento corrigido (porta 4188, sem GPU) 3 passam; o "golpe forte (Shift no ar) quebra a caixa reforcada" estoura os 15 s de espera (a ~1 fps em WebGL por software; nao investigado, e da mecanica do hub).
- Golpe forte que falhava (causa encontrada): **bug do jogo**: `jogo.js` passa o `controles.json` cru para `new Entrada`, e ele nao tem a acao `agachar`, entao Shift/C nunca faziam nada (o merge com o PADRAO so existia em `carregarControles`, que ninguem chama). Correcao: o construtor de `Entrada` junta `{...PADRAO, ...mapa.acoes}`. O teste tambem tinha erros: as reforcadas do huba vem empilhadas (reforcada, reforcada, surpresa) e ele mirava a de baixo, a 1 m da pilha; e o `press('KeyX')` rapido se perdia entre dois passos a ~1 fps (o giro nem acontecia). Agora o teste segura as teclas ate o contador mudar, escolhe a reforcada mais alta da pilha e repete o golpe ate quebra-la (passa em ~57 s).
- Plataforma da highpath que estourava 5 s esperando 'subindo': **o teste e que falha, o jogo esta certo** (medido: a plataforma sobe assim que o Crash pousa). A ~0,5 fps cada quadro leva 2-3 s (um `evaluate` sozinho leva 3 s), e o laco fixo faz no maximo 5 passos de 1/60 s por quadro, entao cair 0,3 m e pousar levou ~8 s reais, e subir 4 m leva mais de 30 s. Correcao: as esperas viraram 60 s / 120 s e o limite do teste 300 s (passa em 2,2 min). O teste novo do percurso.spec ("plataforma da highpath leva o Crash para cima...") passa (1,0 min).

### Atualizacao — chefe Cortex (bossarea)
- Revisado `nucleo/chefe.js` (ondas de bombas 5/8, carga 1,25 s + tiro devolvido com o giro, laser/strafe, 3 fases, 4 golpes vencem,
  arena = 28 pontos de voo; dados dos scripts act_CORTEX_TRAINING_MINIBOSS/BOMB/CHARGED_SHOT): ja estava completo e foi mantido.
- Novo: **a morte do Crash reinicia a luta** (`reiniciarChefe`: golpes/fase/ataques zerados, volta a 'espera' e recomeca ao
  re-entrar na arena; `estado.chefe.reinicios`); HUD mostra a barra de vida (quadrados) e a fase. Vitoria: `estado.chefe.derrotado`
  dispara `__CEW_CENAS.vitoria()` (H01_f + CONTINUA...), intro pelo mesmo gancho (`?cenas=1` em automacao).
- Testes: nucleo 36 (novo caso de reinicio); `tests/chefe.spec.js` 3 casos (4 golpes com giro no tiro = vitoria; bombas ferem e
  voltam ao checkpoint; morrer reinicia). Os 2 primeiros passaram antes da mudanca; o 3o (reinicio) NAO foi confirmado no navegador
  (maquina com load ~16, o mapa nao carregou a tempo); o reinicio esta coberto no teste de nucleo. A vitoria dispara a cena pelo
  gancho ja testado em cutscenes.spec (derrotado -> vitoria).
- PROVISORIO: o corpo do Cortex continua uma figura de primitivas (o objeto 594 so tem 2 pecas rigidas convertidas; a prancha 396 e
  o modelo real), animacoes do Cortex/Mecha-Bandicoot (objeto 626) nao ligadas, tempos/raios/velocidades dos ataques, reinicio
  (regra do original nao lida).
- Confirmado no navegador (porta 4185): `tests/chefe.spec.js` 4/4 — o teste usava o centro da arena em coordenadas da praia (quebrou com a raiz em huba); agora le `estado.chefe.centro` e roda os lacos num so evaluate; novo caso com `?cenas=1`: intro ao comecar, 4 golpes -> vigia chama a vitoria (H01_f) -> CONTINUA...; morte reinicia (golpes/fase 0, 'espera'). Depois: `tocar()` das cutscenes reserva a cena antes do `await` do manifesto (abertura e vitoria podiam tocar juntas no mesmo <video> e a vitoria nunca terminava); esperas pelo H01_f com `polling` por tempo (por rAF nao reavaliavam com o video por cima); chefe + chefe_modelo + cutscenes 9/9.

### Atualizacao — rota (praia -> hub -> bossarea)
- Dados: ligacoes.json monta 10 pedacos a partir da praia (huba -70,0,42; hubb via huba; bossarea +41,+42,+72; highpath via bossarea;
  hubc/hubd; pier via hubd a y 215; as barreiras tipo 27 perto das paredes de ligacao ficam abertas porque todos os vizinhos ja
  estao montados). A bossarea nao e vizinha do hubb a pe: o caminho de subida e a highpath (plataformas moveis).
- Busca a pe (`tests/percurso_node.mjs`, sem navegador, ~2 min): beach->huba e huba->hubb TEM caminho (5 pulos / 0); hubb->highpath
  chega ao pe da highpath (46,31,249), a 23 m do CRASH dela, e para ai; highpath->bossarea sem caminho estatico. Causa provavel:
  TRAINING_PATH_PLATFORM sao moveis (colisao estatica so no ponto de repouso). `CEW_TRECHOS="a>b,c>d"` escolhe os trechos.
- `tests/percurso.spec.js` novo teste: rota por etapas (teleporte: beach, huba, hubb, pe da highpath, highpath, bossarea), cada uma pousa
  no chao sem morrer, barreiras abertas > 0, chefe montado na chegada. Passa (35 s).
- PROVISORIO: etapas highpath/bossarea por teleporte; o pier (hubd, y 215) esta fora da rota ate o chefe (so liga hubd/hubboat1).
  Nao ha troca de fase/tela de carregamento: o mundo e montado inteiro de uma vez. Falta: mover as plataformas da highpath e testar
  a subida real a pe.

### Atualizacao — carregamento e desempenho
- **Tela de carregamento** (`#telaCarga` em `jogo.html`, objeto `carga` em `jogo.js`): fundo Loading2.psm (o do titulo), barra e texto
  ("Carregando a fase / o cenario / a colisao / objetos"), progresso monotonico (pedacos GLB 10-35%, colisao 37%, GLBs de objetos
  45-90%); some antes do titulo. API para trocas de fase: `window.__CEW_CARGA.mostrar(texto)/.progresso(0..1, texto)/.esconder()`;
  `__CEW_ESTADO.carga`. Erro de carga aparece na propria tela. (Hoje so ha uma fase carregada: a montagem da praia traz pier/hubs/bossarea
  como pedacos, entao a tela cobre o carregamento inicial.)
- **Medicao** (Chromium headless, `jogo.html` ate `__CEW_PRONTO`): 250 requisicoes, 86,5 MB sem compressao; o `asset_manifest.json` tem
  23,5 MB e os `dados/scripts/*.json` ~35 MB (a maior parte da transferencia nao-GLB; o Codespace encaminha a porta sem comprimir). Fases
  (maquina com load 16, 13 s): manifesto 0,8 s, GLBs do cenario 2,5 s, colisao 0,9 s, entidades/objetos 5 s, resto 1,5 s; CPU em GLTFLoader/GC/
  compilacao de shaders; nao ha gargalo isolado na colisao.
- **Correcoes**: (1) `vite.config.js` comprime os `.json` com gzip (manifesto 23,5 MB -> 2,7 MB; scripts da praia 4,1 MB -> 0,25 MB; vale
  para dev e preview, **so apos reiniciar o servidor**; JS fica de fora porque o gzip dele quebrou o Vite); (2) `modeloDoObjeto` calcula o y
  minimo do modelo uma vez por objeto (antes Box3 de skin por entidade). Medicao localhost, mesma carga: 6,9 s (5174, sem gzip) -> 6,4 s
  (4188, gzip); o ganho real esta na rede do Codespace (~85 MB -> ~15 MB de JSON+manifesto... transferencia de texto -90%).
- **Desempenho**: marco `desempenho.spec.js` passa (desktop e celular); sem GPU o quadro leva ~1 s (SwiftShader), 1488 chamadas de desenho e
  142 mil triangulos na praia (desktop): FPS real nao medivel aqui; candidato futuro = fundir o cenario estatico (15 mil objetos) por material.
- **Console**: sessao normal sem erros; so o aviso do Chromium "GPU stall due to ReadPixels" (renderizador por software, nao e do jogo).
- **Subida da highpath (verificada no navegador)**: ha UMA plataforma (64,36,8,191,9) no fundo de um poco (piso y 24, borda y 38-42);
  ao pisar ela sobe (4 m/s, 20 m, leva o Crash, hub.spec.js) ate y 56,8, e dali a busca acha caminho ate o CRASH da bossarea (2 pulos,
  89 pontos) e ate o piso da arena (2 pulos). Novo gancho `__CEW_TESTE.plataformaEmCima()` (jogo.js) e teste "a plataforma da highpath
  leva o Crash para cima..." em percurso.spec.js. Nao foi preciso corrigir mecanismos.js/rota.js. O que a busca NAO prova: a borda do
  poco (72,42,189) -> plataforma (salto de ~6 m, queda de 5 m), 8,5 m do centro; o pe da highpath -> borda foi achado a pe.

### Atualizacao — musica de fundo e ambiente
- **Vinculo achado** (`conversores/tt/twinsanity_musica.py` -> `web/dados/musica.json`): cada pedaco .rm2 traz uma instancia `act_DJ`
  (COM_DJ_DEFAULT, cmd 88) cujo inteiro 0 e o INDICE da faixa em `CRASH6/MUSIC.MH` (os OGG `NNN_musica` = indice NNN). Praia, pier,
  hub (huba-hubd), highpath e bossarea = faixa **27**; caverna = 28; totem = 31. Chefe: cmd 88 de `COM_CORTEX_TRAINING_MINIBOSS_START`,
  arg0 = 240 = (30 << 3) -> faixa **30**. O SLUS monta `Crash6\Music` + `%s.mb` (FUN_002ab160).
- Codigo: `nucleo/musica.js` (pedaco do ponto, prioridade invencivel > chefe > pedaco), `adaptadores/musica.js` (troca por quadro,
  teclas M mudo e -/+ volume guardado em localStorage), `som.js` (`musica()` em laco com fade de 1,6 s, barramento proprio
  `volumeMusica`, separado dos efeitos; `pausar()` suspende o audio nas cutscenes/menus). `?musica=0` desliga; estado em `__CEW_ESTADO.musica`.
- **PROVISORIO**: faixa 77 (28,7 s) na invencibilidade do Aku Aku (nenhum vinculo achado), fade de 1,6 s, volume 0,35, faixa 30
  mantida durante toda a luta, pedaco sem DJ mantem a faixa atual. Como praia/pier/hub/bossarea usam a mesma faixa 27, a "troca de
  fase" so soa na entrada do chefe (27 -> 30) e na invencibilidade.
- Teste `tests/musica.spec.js` (logica, praia/invencivel/volume, chefe); gancho `__CEW_TESTE.encurtarInvencivel()`. Carregamento passa de
  30 s com a maquina ocupada (spec usa prazo maior); uma porta com vite orfao serve `ERR_CONTENT_DECODING_FAILED` - mate-o antes.

### Atualizacao — inicio em huba
- O jogo ("Jogar") agora comeca em **huba.rm2** (Levels/Earth/Hub): `jogo.js` deriva `FASE`/`ID_CENA`/`CHUNK_RAIZ` de `?fase=` (padrao `huba`; `?fase=beach` volta a praia). A montagem de huba (`ligacoes.json`) traz os mesmos 10 pedacos (beach, hubb, highpath, bossarea...), so com outra origem: o Crash nasce no CRASH de huba (-78, 0, 114 no mundo de huba; guinada da cena), com checkpoint inicial = esse ponto. Tabelas de objetos/scripts/sons da raiz caem na praia onde faltam (ex.: MOBILEWUMPA 358). Musica/camera/zonas continuam por pedaco; a abertura H01_a segue ao "Jogar".
- Testes que usam coordenadas do mundo da praia passam a abrir `?fase=beach` (camera, camera_yaw, caixas, colisao, criaturas, inimigos, morte, particulas, sombra, sons, aku_checkpoint, musica, rota/plataforma de percurso); novo teste em percurso.spec.js confere o inicio em huba.

## Atualizacao — visual proprio (luz e sombra)

Camada opcional, NAO do jogo original, por cima do visual original (que segue o padrao). Modulo `app/src/adaptadores/visual_proprio.js`; ganchos em `jogo.js` (criacao, `visual.atualizar()` antes do render, op `visual` dos menus, `userData.sombraOriginal` nas malhas da sombra stencil) e botao "Visual próprio" nos menus de titulo e pausa (`jogo.html`). Liga/desliga ao vivo, salvo em `localStorage` (`cew_visual_proprio`); `?visual=proprio` liga e `?visual=original` desliga.
- Luz: sol (DirectionalLight: intensidade, cor, direcao/altura, segue o Crash) + hemisferica; "iluminacao por pixel" troca os MeshBasicMaterial (cenario e skins) por MeshLambertMaterial mantendo textura, cor de vertice, recorte e mistura (ceu e materiais aditivos ficam como estavam).
- Sombra: shadow map real (PCFShadowMap; no three r187 o PCFSoft foi removido e o PCF ja e suave) de Crash, criaturas, caixas e cenario; qualidade desligado/baixa/media/alta (512/1024/2048) e alcance; padrao media, 40 m; sombras stencil originais escondidas opcionalmente.
- Pos: so correcao de cor + vinheta (CSS); bloom nao implementado (custo em maquina fraca).
- Desligar restaura materiais, flags cast/receive, shadowMap, filtro do canvas e remove as luzes. Teste: `tests/visual_proprio.spec.js` (passa).
- 2026-12-05, correcao "luz e sombra nao carregam": (1) o servidor 5174 (`CEW_SEM_HMR=1` => `watch: null`) servia o jogo.js antigo, de antes do visual proprio, com o jogo.html novo: o botao nao fazia nada ate reiniciar o servidor; (2) com o modulo ativo o chao ficava escuro: as tiras do PS2 tem frente/verso arbitrarios e o three inverte a normal nas faces de verso (DoubleSide) - agora a normal do modelo vale dos dois lados; (3) a hemisferica 2,0 da cena somava com a nossa e estourava o ambiente, a sombra quase nao aparecia - ela e apagada enquanto ligado, novos padroes (v2; salvos antigos descartados), sol relativo a camera (sombra do Crash a vista), varredura de malhas novas por tempo; teste agora mede pixels (`amostrar`) e skins com sombra.

### Atualizacao — modelo do Cortex (e do Mecha-Bandicoot)
- **Causa** de o Cortex (objeto 594) sair so com 2 pecas rigidas: o OGI 84 tem skin (byte 6 = 1), mas com modelos rigidos o id
  da skin fica DESALINHADO (n bytes de indice de junta antes dos n ids: skin 0x90395822 no byte 9050). `twinsanity_objetos_modelos.py`
  e `esqueletos_das_skins` (rm2_to_web) so faziam varredura alinhada: o vinculo nao tinha a skin e o GLB da skin saia sem
  esqueleto/clipes. Mesmo problema no Mecha (626, OGI 465: skin 0xea5514b2 + 22 pecas rigidas). Agora os dois leem a skin pelo
  cabecalho (`esqueleto.ids_skin_blend`), com a varredura como reserva - rm2_to_web v1.8. Afeta 439 OGIs em 110 .rm2.
- **Regenerado so a bossarea**: as 12 skins do bossarea.rm2 (mesmo caminho_web; hash/tamanho/metadados no manifesto; backup do
  manifesto no scratchpad) e `web/dados/objetos/bossarea.json` (24 objetos ganharam skin e/ou junta das pecas). Cortex: skin
  50 juntas + rosto (blend skin 0xba6b109a, 39 submodelos/13 formas) + 24 clipes (19 do 594); Mecha: 26 juntas, 18 clipes.
  As outras fases NAO foram reconvertidas (rodar o mesmo passo por .rm2 quando houver disco).
- **Validacao** (estiramento de aresta p99 por clipe, metrica simetrica, que da 2,1x mediana no Crash): Cortex 1,55-2,6x
  (mediana ~2,0, igual ao Crash), Mecha 1,1-1,4x.
- **Jogo**: `modeloDoObjeto` prende cada peca rigida ao osso da sua junta quando o OGI tem skin (acompanha a animacao; sem skin
  continua na pose de ligacao). Chefe: as primitivas sairam; Cortex animado pelo estado da luta com os DoAnim dos scripts
  (INIT/SPUN 116 ocioso, JUMP_ON_HOVERBOARD 951 intro, LAUNCH_BOMB 952, LAUNCH_PROJECTILE 934 carga + 122 tiro, DAMAGED 357,
  455 na derrota). Mecha: o bossarea.rm2 so tem a definicao (nenhuma instancia, nenhum script cria o 626) - PROVISORIO de pe
  fora do anel de voo, de frente para o centro (`?mecha=0` esconde), clipes DEFAULT 601, ROCKETS 955, CHARGESHOT 1004/1005,
  CHAINSAW 961, JUMP 676. `__CEW_TESTE.chefe()` traz `modelo_real`, `anim`, `mecha.anim`.
- Teste novo `tests/chefe_modelo.spec.js` (aprovado na porta 4190).

### Atualizacao 30 — trecho praia -> pier -> hub -> bossarea -> Cortex (revisao e consolidacao, 2026-12-05)
Seis agentes (rota, chefe, mecanicas, musica, cutscenes, QA) trabalharam em paralelo e foram interrompidos; esta etapa revisou,
testou e comitou o resultado. Obs.: outros agentes continuaram editando `jogo.js`/testes durante a revisao (e o padrao de `FASE`
em `jogo.js` passou a ser `huba`; os testes antigos agora abrem `?fase=beach`).

**Modulos novos** (so em `app/src`, gitignored -> `git add -f`):
- `nucleo/chefe.js`: Cortex/Mecha-Bandicoot (miniboss da bossarea): 3 fases + 4o golpe vence, ondas de bombas (5/8), tiro carregado
  devolvido com o giro, laser (zonas armadas), reinicio ao morrer. `nucleo/rota.js`: Dijkstra andar/cair/pular so para conferir o percurso.
- `nucleo/navegacao.js`: grafo de posicoes para criaturas sem rota ligada. `nucleo/mecanismos.js`: plataforma de highpath, pendulo, tora que
  cai, piranha. `nucleo/coletaveis.js`: gemas (6 cores), cristal, vida extra, saude. `caixas.js`/`jogador.js`: caixas reforcada, multipla,
  detonador (liga ao nitro), golpe forte (Shift/C no ar) e deslize.
- `nucleo/musica.js` + `adaptadores/musica.js`: faixa por pedaco (27 praia/pier/hub), 30 no chefe, 77 na invencibilidade (PROVISORIO), fade,
  volume M/-/+. `adaptadores/cutscenes.js`: WebM H01_a (abertura), cartao do chefe, H01_f + "CONTINUA..." (ver secao cutscenes).
  `adaptadores/visual_proprio.js`: visual alternativo opcional (sol + hemisferica, sombras PCF), desligado por padrao. `vite.config.js`: gzip dos JSON.

**Testes (maquina com carga ~17 por varios agentes ao mesmo tempo)**: node `nucleo_node` 36 casos, `hub_node` 14 casos, `percurso_node`
(busca sem navegador) acha caminho em beach->huba e huba->hubb, SEM caminho em hubb->highpath e highpath->bossarea (a busca e conservadora;
o `percurso.spec` com teleporte para a plataforma de highpath passa). `vite build`: modulos transformam sem erro (o build completo copia
~2 GB de `web/`, nao rodado por falta de disco). Playwright --workers=1 (timeouts de carga subidos: helpers 150 s, teste 240 s): 30 aprovados,
15 falhas, 1 skip (persistencia, ja era fixme). As falhas observadas: especs de morte/aku/sons/inimigos/hub (timeouts de espera sob carga
e testes reescritos no meio da rodada para `?fase=beach`), musica (usava `encurtarInvencivel`, incluido depois no gancho de teste),
chefe/cutscenes (cartao `#cenaCartao` nao visivel; reinicio do chefe), sessao (143 quadros < 150 sob carga), `zz_sonda.spec.js` (arquivo
temporario de outro agente, ja removido). Nao foram classificadas como bug de logica sem repeticao isolada; ver Atualizacao 31 se existir.

**PROVISORIO**: tudo que nao tem evidencia de dados (alturas/velocidades dos mecanismos, golpe forte/deslize, janela da caixa multipla,
faixa 77, H01_f como vitoria, cartao do chefe, gzip/visual proprio). **Falta para jogar de ponta a ponta**: ligar pier e as portas entre
beach -> huba -> hubb (montagem unica ou troca de pedaco com carregamento), travessia hubb -> highpath -> bossarea (hoje so por teleporte
`?inicio=`; a plataforma da highpath ja sobe com o Crash), cena de vitoria no motor (E3/CLOTHES_CS), tela de carregamento ENTRE fases (a
inicial existe; hoje o mundo e montado inteiro de uma vez), reconverter as outras fases com o conversor v1.8, e estabilizar a suite sob carga.

**Estado atual (conferido apos o commit c5ec59c)**: "Jogar" comeca em huba (`?fase=beach` volta a praia; `?inicio=<pedaco>` nasce no
CRASH do pedaco); o chefe usa o modelo real do Cortex (594, skin de 50 juntas animada pelos DoAnim) e o Mecha-Bandicoot (626, PROVISORIO
de pe fora do anel) - a nota de "primitivas" na secao do chefe ficou superada pela secao do modelo; visual proprio desligado por padrao;
musica 27/30/77; tela de carregamento com barra (0-100%) so no carregamento inicial. Ganchos de teste novos: `__CEW_TESTE.avancar(seg, ate,
{girar})` (passo fixo + quadro sem depender do FPS) e reserva da cutscene antes do `await` (duas cenas nao dividem mais o `<video>`).

**Bugs corrigidos na revisao** (edicoes pequenas): (1) detonador usado depois do checkpoint nunca voltava (`usada` nao resetava em
`restaurarDepoisDe`, enquanto os nitros ligados voltavam) -> o trecho do hubb travava apos morrer; agora o detonador guarda a ordem do
uso (`marcarOrdem`), volta com as caixas e a escala "apertada" e desfeita; (2) a plataforma da highpath ficava la em cima para sempre:
morrer e reaparecer abaixo dela impedia subir de novo -> ao reaparecer ela volta para baixo se o checkpoint fica abaixo da metade da
subida, e as bolas cuspidas somem; (3) a colisao da tora deitada usava a altura fixa (16,45 m) e nao a do modelo (`m.altura`).

### Atualizacao — estabilizacao dos testes (2026-12-05)
**Causa comum**: sem GPU (SwiftShader, carga ~14 em 4 nucleos) o jogo roda a ~0,5-1 fps; o laco fixo anda no maximo 5 passos de
1/60 s por quadro e o que roda por quadro (criaturas, chefe, Aku Aku...) usa dt limitado a 0,1 s. Esperas de RELOGIO (20 s, 2,5 s,
40 s) avancavam so ~0,1-2 s de JOGO: a cena da morte (varios s de jogo) nao terminava, o Crash nem chegava a parede, o caranguejo nao
completava DAMAGED_SPIN -> DESTROY. Nao era bug de logica.
- **Jogo** (`jogo.js`): o passo fixo virou `passoLogico` e o bloco por quadro virou `atualizarQuadro(dt)` (mesmo comportamento);
  gancho novo `__CEW_TESTE.avancar(seg, ate?, { girar })` avanca tempo de JOGO na hora (passo fixo + bloco por quadro a 1/60 s),
  com parada opcional por condicao e giro apertado/solto (via `entrada.toque`).
- **Testes**: aku_checkpoint, morte, inimigos, colisao e hub passaram a usar `avancar` (condicao num so evaluate) no lugar de
  `waitForTimeout`/`setTimeout`. colisao: na diagonal o Crash desliza e contorna a quina, entao a checagem "reta partida->fim nao
  cruza parede" era falsa; agora confere cada trecho de um passo. sessao: exigia 5 fps (150 quadros/30 s); agora fps minimo
  `CEW_FPS_MIN` (padrao 0,25) e "travou" = mais de `CEW_TRAVA_S` (8 s) sem quadro. cutscenes (chefe): se o H01_f ja tinha acabado, o
  Escape caia na tela "CONTINUA..." e RECARREGAVA a pagina (#cenaFim sumia); agora so pula (`__CEW_CENAS.pular()`) se o video ainda toca.
  percurso:28 (highpath -> bossarea): 3 pulos de forma deterministica com `?fase=beach` (os 12 vinham das coordenadas da praia lidas no
  mundo de huba, antes de o teste abrir `?fase=beach`); sem mudanca.

| Verificacao | Resultado |
|---|---|
| Playwright (porta 4189, --workers=1, tudo menos chefe.spec.js) | **40/40 aprovados** (11,8 min) |
| aku_checkpoint 2, morte 4, inimigos 2, colisao 1, hub 4, percurso 9 | aprovados (isolados e na suite) |
| musica 3, cutscenes 4, sessao 1, visual_proprio 1, chefe_modelo 1 | aprovados |
| `node tests/nucleo_node.mjs` / `hub_node.mjs` | 36 / 14 casos aprovados |
| `node tests/percurso_node.mjs` | 2/2 trechos com caminho (beach->huba 5 pulos, huba->hubb 0) |
| `vite build` (sem copiar `web/`: publicDir desligado, saida no scratchpad, apagada) | OK, 808 KB |
