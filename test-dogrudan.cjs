// ErenMeet içinde, LiveKit'e girmeden önce ve girdikten sonra, pencere sesini doğrudan yakalayıp ölçer.
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");
const olc = async (p, etiket) => {
  const r = await p.evaluate(async () => {
    const k = await window.birlikteMasaustu.kaynaklar();
    const ton = k.find((x) => x.ad === "TON");
    await window.birlikteMasaustu.sec(ton.id, true);
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const t = s.getAudioTracks()[0];
    const c = new AudioContext();
    const a = c.createAnalyser();
    c.createMediaStreamSource(new MediaStream([t])).connect(a);
    await new Promise((r) => setTimeout(r, 2500));
    const d = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(d);
    s.getTracks().forEach((x) => x.stop());
    c.close();
    return t.label + " " + Math.sqrt(d.reduce((x, y) => x + y * y, 0) / d.length).toFixed(4);
  });
  console.log(etiket.padEnd(30), r);
};
(async () => {
  const ton = await _electron.launch({ args: [process.argv[2]] });
  await ton.firstWindow();
  const A = await _electron.launch({ args: ["."], env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-dogrudan") } });
  A.process().stdout.on("data", (d) => String(d).includes("[paylasim]") && console.log("  " + String(d).trim()));
  const p = await A.firstWindow();
  await p.waitForSelector("#girisFormu");
  await olc(p, "odaya girmeden");
  await p.fill("#ad", "X");
  await p.fill("#oda", "dogrudan-" + Date.now().toString(36));
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  await p.waitForTimeout(3000);
  await olc(p, "odada, mikrofon açık");
  await p.click("#mikDugme");
  await p.waitForTimeout(1500);
  await olc(p, "odada, mikrofon kapalı");
  await p.click("#mikDugme");
  await p.click("#ekranDugme");
  await p.waitForSelector("#kaynaklar .kaynak", { timeout: 15000 });
  await p.locator("#kaynaklar .kaynak", { hasText: "TON" }).first().click();
  await p.waitForSelector("#sahne:not([hidden])", { timeout: 15000 });
  for (const sn of [1, 4, 8]) {
    await p.waitForTimeout(sn === 1 ? 1000 : 3500);
    const r = await p.evaluate(async () => {
      const t = window.__birlikte.oda().localParticipant.getTrackPublication("screen_share_audio")?.track?.mediaStreamTrack;
      if (!t) return "ses izi yok";
      const c = new AudioContext(); const a = c.createAnalyser();
      c.createMediaStreamSource(new MediaStream([t])).connect(a);
      await new Promise((r) => setTimeout(r, 800));
      const d = new Float32Array(a.fftSize); a.getFloatTimeDomainData(d); c.close();
      return t.label + " " + JSON.stringify(t.getSettings().deviceId).slice(0,12) + " " + Math.sqrt(d.reduce((x, y) => x + y * y, 0) / d.length).toFixed(4);
    });
    console.log(("LiveKit paylaşımı ~" + sn + "sn").padEnd(30), r);
  }
  await Promise.all([A.close(), ton.close()]);
})().catch((e) => { console.error(e); process.exit(1); });
