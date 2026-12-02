// Mikrofon işleme zinciri (LiveKit "işlemci" arayüzüyle mikrofon izine takılıyor):
//
//   mikrofon ─┬─ RNNoise (gürültü bastırma) ─┐
//             └─ (gürültü bastırma kapalıysa) ┴─ kapı ─> yayınlanan ses
//
// Kapı üç modda çalışıyor:
//   "algila": ses eşiğin altındaysa mikrofonu kısar (Discord'daki giriş hassasiyeti).
//             600 ms bekleyip kapanır, cümle sonları kesilmesin.
//   "bas":    yalnızca Bas-Konuş tuşu basılıyken ses gider.
//   "acik":   ses hep gider.
//
// Ölçüm (2026-12-02, konuşma + koridor konuşması + klavye karışımı): RNNoise de GTCRN de
// uzaktaki konuşmayı silmiyor (o da konuşma), klavyeyi kısmen bırakıyor. GTCRN cümle
// sonlarını 2-4 dB kırptı, RNNoise ~1 dB. O yüzden RNNoise + eşik/Bas-Konuş.

import { RnnoiseWorkletNode, loadRnnoise } from "@sapphi-red/web-noise-suppressor";
import isciAdresi from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import wasmAdresi from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import simdAdresi from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import kapiAdresi from "./kapi-isci.js?url";

let wasmSozu = null;

/**
 * @param {() => {gurultu: boolean, mod: "algila"|"bas"|"acik", esikDb: number}} ayarlar
 * @param {(seviye: {db: number, acik: boolean}) => void} seviyeGeldi
 */
export function mikrofonIslemcisi(ayarlar, seviyeGeldi) {
  let ctx = null;
  let kapi = null;
  let rnKazanc = null;
  let duzKazanc = null;
  let basili = false;

  function uygula() {
    const a = ayarlar();
    if (rnKazanc) rnKazanc.gain.value = a.gurultu ? 1 : 0;
    if (duzKazanc) duzKazanc.gain.value = a.gurultu ? 0 : 1;
    kapi?.port.postMessage({
      esikDb: a.mod === "algila" ? a.esikDb : a.mod === "bas" && !basili ? 1000 : -1000,
      acik: true,
    });
  }

  return {
    name: "erenmeet-mik",
    processedTrack: undefined,
    async init({ track }) {
      // RNNoise 48 kHz bekliyor.
      ctx = new AudioContext({ sampleRate: 48000 });
      wasmSozu ??= loadRnnoise({ url: wasmAdresi, simdUrl: simdAdresi });
      const [wasm] = await Promise.all([
        wasmSozu,
        ctx.audioWorklet.addModule(isciAdresi),
        ctx.audioWorklet.addModule(kapiAdresi),
      ]);
      const kaynak = ctx.createMediaStreamSource(new MediaStream([track]));
      const rnnoise = new RnnoiseWorkletNode(ctx, { wasmBinary: wasm, maxChannels: 1 });
      rnKazanc = ctx.createGain();
      duzKazanc = ctx.createGain();
      kapi = new AudioWorkletNode(ctx, "erenmeet-kapi", {
        processorOptions: { esikDb: -1000, tutmaMs: 600 },
        outputChannelCount: [1],
      });
      kapi.port.onmessage = (e) => seviyeGeldi?.(e.data);
      const hedef = ctx.createMediaStreamDestination();
      kaynak.connect(rnnoise).connect(rnKazanc).connect(kapi);
      kaynak.connect(duzKazanc).connect(kapi);
      kapi.connect(hedef);
      uygula();
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      this.processedTrack = hedef.stream.getAudioTracks()[0];
    },
    async restart(secenekler) {
      await this.destroy();
      await this.init(secenekler);
    },
    async destroy() {
      this.processedTrack?.stop();
      this.processedTrack = undefined;
      await ctx?.close().catch(() => {});
      ctx = kapi = rnKazanc = duzKazanc = null;
    },
    /** Ayarlar değişince çağrılır. */
    guncelle: uygula,
    /** Bas-Konuş tuşu basıldı / bırakıldı. */
    basKonus(deger) {
      basili = deger;
      uygula();
    },
  };
}
