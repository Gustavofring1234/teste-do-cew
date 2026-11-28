// Pre-script do CEW para analyzeHeadless: desliga a descoberta automatica de funcoes "que nao retornam".
// Em binarios com instrucoes que o Ghidra nao decodifica (ex.: R5900/PS2), funcoes que terminam em
// halt_baddata sao marcadas como "no return" e a marca se propaga para quem as chama, cortando o
// pseudo-C depois de chamadas comuns (getters, wrappers). Uso: -preScript DesligarNoReturn.java
//@category CEW
import ghidra.app.script.GhidraScript;

public class DesligarNoReturn extends GhidraScript {
    @Override
    protected void run() throws Exception {
        setAnalysisOption(currentProgram, "Non-Returning Functions - Discovered", "false");
        println("CEW: 'Non-Returning Functions - Discovered' desligado");
    }
}
