// Masaüstü uygulamasını açıp ekran paylaşımının ses yolunu dener (LiveKit'siz).
const { _electron } = require("playwright-core");
(async () => {
  const app = await _electron.launch({ args: [".", "--use-fake-device-for-media-stream"] });
  const p = await app.firstWindow();
  const hatalar = [];
  p.on("console", (m) => m.type() === "error" && hatalar.push(m.text()));
  p.on("pageerror", (e) => hatalar.push(String(e)));
  await p.waitForSelector("#girisFormu");
  const sonuc = await p.evaluate(async () => {
    const k = await window.birlikteMasaustu.kaynaklar();
    const out = { kaynakSayisi: k.length, ornek: k.slice(0, 4).map((x) => x.ad) };
    const ekran = k.find((x) => x.ekran);
    await window.birlikteMasaustu.sec(ekran.id, true);
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    out.ekranIzleri = s.getTracks().map((t) => t.kind + ":" + t.label + ":" + t.readyState);
    s.getTracks().forEach((t) => t.stop());
    const pen = k.find((x) => !x.ekran);
    if (pen) {
      await window.birlikteMasaustu.sec(pen.id, true);
      const s2 = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      out.pencere = pen.ad;
      out.pencereIzleri = s2.getTracks().map((t) => t.kind + ":" + t.label + ":" + t.readyState);
      s2.getTracks().forEach((t) => t.stop());
    }
    const m = await navigator.mediaDevices.getUserMedia({ audio: true });
    out.mik = m.getAudioTracks().length;
    m.getTracks().forEach((t) => t.stop());
    // Gürültü bastırma dosyaları yükleniyor mu
    const wasm = [...performance.getEntriesByType("resource")].length;
    out.ac = typeof AudioWorkletNode;
    return out;
  });
  console.log(JSON.stringify(sonuc, null, 1));
  console.log("hatalar:", hatalar);
  await p.screenshot({ path: process.argv[2] || "giris.png" });
  await app.close();
})().catch((e) => { console.error(e); process.exit(1); });
