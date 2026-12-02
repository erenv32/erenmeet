// İzleyen tarafta ses gerçekten çalıyor mu? A sahte mikrofonla girer ve TON penceresini
// sesli paylaşır; B'de gelen her ses izinin seviyesi ve çalan öğenin durumu ölçülür.
// Kullanım: node test-alici-ses.cjs <ton-klasoru>
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");

const ODA = "alici-" + Date.now().toString(36);

async function ac(ad, ekArg = []) {
  const app = await _electron.launch({
    args: [".", ...ekArg],
    env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-" + ad) },
  });
  app.process().stdout.on("data", (d) => String(d).includes("[paylasim]") && console.log(ad + ": " + String(d).trim()));
  const p = await app.firstWindow();
  await p.fill("#ad", ad);
  await p.fill("#oda", ODA);
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  return { app, p };
}

(async () => {
  const ton = await _electron.launch({ args: [process.argv[2]] });
  await ton.firstWindow();
  const A = await ac("Ali");
  const B = await ac("Bora", ["--user-agent=Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"]);
  await A.p.click("#ekranDugme");
  await A.p.waitForSelector("#kaynaklar .kaynak", { timeout: 15000 });
  await A.p.locator("#kaynaklar .kaynak", { hasText: "TON" }).first().click();
  await B.p.waitForSelector("#sahne:not([hidden])", { timeout: 20000 });
  await B.p.waitForTimeout(4000);
  const sonuc = await B.p.evaluate(async () => {
    const oda = window.__birlikte.oda();
    const a = [...oda.remoteParticipants.values()][0];
    const ctx = new AudioContext();
    const out = { canPlaybackAudio: oda.canPlaybackAudio, izler: [] };
    for (const pub of a.audioTrackPublications.values()) {
      const t = pub.track;
      const an = ctx.createAnalyser();
      ctx.createMediaStreamSource(new MediaStream([t.mediaStreamTrack])).connect(an);
      await new Promise((r) => setTimeout(r, 1500));
      const d = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(d);
      const rms = Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
      out.izler.push({
        kaynak: pub.source,
        gelenSesSeviyesi: rms.toFixed(4),
        ogeler: t.attachedElements.map((e) => ({ duraklatilmis: e.paused, sessiz: e.muted, ses: e.volume, hazir: e.readyState })),
        izSesi: t.getVolume?.(),
      });
    }
    return out;
  });
  const aYerel = await A.p.evaluate(async () => {
    const lp = window.__birlikte.oda().localParticipant;
    const t = lp.getTrackPublication("screen_share_audio").track.mediaStreamTrack;
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    ctx.createMediaStreamSource(new MediaStream([t])).connect(an);
    await new Promise((r) => setTimeout(r, 1500));
    const d = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(d);
    const pub = lp.getTrackPublication("screen_share_audio");
    return { yakalananSeviye: Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length).toFixed(4), etiket: t.label, enabled: t.enabled, muted: t.muted, durum: t.readyState, pubSessiz: pub.isMuted, islemci: pub.track.getProcessor?.()?.name ?? null, ayniIz: pub.track.mediaStreamTrack === pub.track.sender?.track };
  });
  console.log(JSON.stringify({ aYerel, ...sonuc }, null, 1));
  await B.p.click("#ayarDugme");
  await B.p.waitForTimeout(2000);
  console.log("TESHIS:\n" + (await B.p.textContent("#teshis")));
  console.log("ekran paylaş görünür mü (telefon):", await B.p.isVisible("#ekranDugme"), "| hoparlör seçimi görünür mü:", await B.p.isVisible("#hoparlorSecim"), "| sesAc görünür mü:", await B.p.isVisible("#sesAc"));
  await B.p.click("#testSesi");
  await B.p.waitForTimeout(800);
  await B.p.screenshot({ path: process.env.EKRAN || "teshis.png" });
  await Promise.all([A.app.close(), B.app.close(), ton.close()]);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
