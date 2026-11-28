"""PSS (PS2) -> WebM VP9 + Opus. Ferramenta chamada pelo conversor de comando ps2_pss_to_webm.json.

O video MPEG-2 o ffmpeg le direto do PSS. O audio fica em pacotes PES de stream privado (0xBD):
cada carga util comeca com bytes de preenchimento 0xFF, o id do subfluxo (0xA0..0xAF) e 2 bytes;
juntando o resto das cargas do primeiro subfluxo sai um ADS ("SShd"/"SSbd", PCM 16 bits ou
PS-ADPCM), que o ffmpeg le com o demuxer ads. Conferido em FMV/H02_N.PSS: 301 pacotes,
ADS PCM 48 kHz estereo, 6,368 s (video 6,333 s).
Uso: pss_to_webm.py <entrada.pss> <saida.webm>
"""
import os, struct, subprocess, sys, tempfile


def audio_ads(d: bytes) -> bytes:
    p, sub, out = 0, None, bytearray()
    while p + 6 <= len(d):
        if d[p:p + 3] != b"\0\0\1":
            p += 1
            continue
        sid = d[p + 3]
        if sid == 0xBA:  # pack header MPEG-2 (14 bytes + preenchimento)
            if p + 14 > len(d):
                break
            p += 14 + (d[p + 13] & 7)
            continue
        if sid == 0xB9:
            break
        if sid < 0xBB:
            p += 1
            continue
        ln = struct.unpack_from(">H", d, p + 4)[0]
        if sid == 0xBD and ln >= 3:
            corpo = d[p + 6:p + 6 + ln]
            carga = corpo[3 + corpo[2]:]
            k = 0
            while k < len(carga) and carga[k] == 0xFF:
                k += 1
            if k + 3 <= len(carga) and 0xA0 <= carga[k] <= 0xAF:
                if sub is None:
                    sub = carga[k]
                if carga[k] == sub:
                    out += carga[k + 3:]
        p += 6 + ln
    return bytes(out) if out[:4] == b"SShd" else b""


def main() -> int:
    if len(sys.argv) != 3 or sys.argv[1] in ("-h", "--help"):
        print(__doc__)
        return 0 if len(sys.argv) == 2 else 2
    ent, sai = sys.argv[1], sys.argv[2]
    with open(ent, "rb") as f:
        ads = audio_ads(f.read())
    video = ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "34", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4"]
    fim = ["-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1", sai]
    with tempfile.TemporaryDirectory() as tmp:
        if ads:
            a = os.path.join(tmp, "audio.ads")
            with open(a, "wb") as f:
                f.write(ads)
            cmd = ["ffmpeg", "-y", "-v", "error", "-i", ent, "-f", "ads", "-i", a, "-map", "0:v:0", "-map", "1:a:0", *video,
                   "-c:a", "libopus", "-b:a", "96k", "-shortest", *fim]
        else:
            cmd = ["ffmpeg", "-y", "-v", "error", "-i", ent, "-map", "0:v:0", *video, *fim]
        return subprocess.run(cmd).returncode


if __name__ == "__main__":
    raise SystemExit(main())
