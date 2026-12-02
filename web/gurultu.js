// Mikrofon için RNNoise gürültü bastırma (cızırtı, fan, klavye sesi).
// LiveKit'in "işlemci" arayüzüyle mikrofon izine takılıyor: ham ses girer,
// temizlenmiş ses yayınlanır.

import { RnnoiseWorkletNode, loadRnnoise } from "@sapphi-red/web-noise-suppressor";
import isciAdresi from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import wasmAdresi from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import simdAdresi from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";

let wasmSozu = null;

export function gurultuBastirici() {
  let ctx = null;
  return {
    name: "rnnoise",
    processedTrack: undefined,
    async init({ track }) {
      // RNNoise 48 kHz bekliyor.
      ctx = new AudioContext({ sampleRate: 48000 });
      wasmSozu ??= loadRnnoise({ url: wasmAdresi, simdUrl: simdAdresi });
      const [wasm] = await Promise.all([wasmSozu, ctx.audioWorklet.addModule(isciAdresi)]);
      const kaynak = ctx.createMediaStreamSource(new MediaStream([track]));
      const rnnoise = new RnnoiseWorkletNode(ctx, { wasmBinary: wasm, maxChannels: 1 });
      const hedef = ctx.createMediaStreamDestination();
      kaynak.connect(rnnoise).connect(hedef);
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
      ctx = null;
    },
  };
}
