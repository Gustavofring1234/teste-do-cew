// Liga o nucleo/musica.js ao audio (adaptadores/som.js): decide a faixa por quadro e troca com fade. Volume do jogador:
// teclas M (muda/volta), - e + (passos de 10%), guardado no localStorage (leitura/escrita sempre em try/catch).
import { MUSICA, pedacoDoPonto, faixaDesejada } from '../nucleo/musica.js';

const CHAVE = 'cew_tt_musica_volume';
const ler = () => { try { const v = parseFloat(localStorage.getItem(CHAVE)); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1; } catch { return 1; } };
const gravar = (v) => { try { localStorage.setItem(CHAVE, String(v)); } catch { /* sem armazenamento */ } };

export function criarMusica({ som, dados, caixas }) {
  const st = { pedaco: null, faixa: null, motivo: 'nenhuma', volume: ler(), mudo: false, trocas: 0, historico: [] };
  const aplicarVolume = () => som.volumeMusica?.(st.mudo ? 0 : st.volume);
  aplicarVolume();
  const teclas = (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyM') st.mudo = !st.mudo;
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { st.volume = Math.max(0, +(st.volume - 0.1).toFixed(2)); st.mudo = false; gravar(st.volume); }
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') { st.volume = Math.min(1, +(st.volume + 0.1).toFixed(2)); st.mudo = false; gravar(st.volume); }
    else return;
    aplicarVolume();
  };
  window.addEventListener('keydown', teclas);
  return {
    // p = posicao do Crash no mundo; ev = { chefe, invencivel }
    atualizar(p, ev = {}) {
      st.pedaco = pedacoDoPonto(caixas, p) ?? st.pedaco;
      const r = faixaDesejada(dados, { pedaco: st.pedaco, chefe: !!ev.chefe, invencivel: !!ev.invencivel, atual: st.faixa });
      if (r.faixa != null && r.faixa !== st.faixa) {
        const f = dados.faixas[String(r.faixa)];
        if (f) {
          st.faixa = r.faixa; st.trocas++; st.historico.push(r.faixa); if (st.historico.length > 20) st.historico.shift();
          som.musica(f.arquivo, { volume: MUSICA.volume, fade: MUSICA.fade_s });
        }
      }
      st.motivo = r.motivo;
    },
    resumo: () => ({ faixa: st.faixa, motivo: st.motivo, pedaco: st.pedaco, volume: st.mudo ? 0 : st.volume, trocas: st.trocas, historico: [...st.historico], invencivelProvisoria: MUSICA.invencivel }),
    destruir: () => window.removeEventListener('keydown', teclas),
  };
}
