// İki kişilik uçtan uca deneme: A ve B aynı odaya girer, A ekranını sesli paylaşır,
// B'nin yayını ve sesleri aldığı kontrol edilir. LiveKit sunucusuna gerçekten bağlanır.
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");

const ODA = "test-" + Date.now().toString(36);
const cikti = process.argv[2] || ".";

async function ac(ad) {
  const app = await _electron.launch({
    args: [".", "--use-fake-device-for-media-stream"],
    env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-" + ad) },
  });
  const p = await app.firstWindow();
  p.hatalar = [];
  p.on("pageerror", (e) => p.hatalar.push(String(e)));
  p.on("console", (m) => m.type() === "error" && p.hatalar.push(m.text()));
  await p.fill("#ad", ad);
  await p.fill("#oda", ODA);
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  return { app, p };
}

(async () => {
  const A = await ac("Ali");
  const B = await ac("Bora");
  await B.p.waitForFunction(() => document.querySelectorAll("#kisiler .kisi").length === 2, null, { timeout: 20000 });

  // A: mikrofon ve gürültü bastırma
  const aMik = await A.p.evaluate(async () => {
    const lp = window.__birlikte.oda().localParticipant;
    for (let i = 0; i < 50 && !lp.getTrackPublication("microphone")?.track?.getProcessor?.(); i++)
      await new Promise((r) => setTimeout(r, 100));
    const t = lp.getTrackPublication("microphone")?.track;
    return { mikAcik: lp.isMicrophoneEnabled, islemci: t?.getProcessor?.()?.name ?? null };
  });

  // A: ekranı sesli paylaş (seçiciden ilk "ekran" kaynağı)
  await A.p.click("#ekranDugme");
  await A.p.waitForSelector("#kaynaklar .kaynak", { timeout: 15000 });
  const ekranlar = A.p.locator("#kaynaklar .kaynak", { hasText: "🖥️" });
  await ekranlar.first().click();
  await A.p.waitForSelector("#sahne:not([hidden])", { timeout: 15000 });

  // B: yayın ve sesler geldi mi
  await B.p.waitForSelector("#sahne:not([hidden])", { timeout: 20000 });
  await B.p.waitForTimeout(4000);
  const bDurum = await B.p.evaluate(() => {
    const oda = window.__birlikte.oda();
    const a = [...oda.remoteParticipants.values()][0];
    const izler = [...a.trackPublications.values()].map((p) => ({
      kaynak: p.source,
      abone: p.isSubscribed,
      kodek: p.mimeType,
    }));
    const v = document.getElementById("sahneVideo");
    return { izler, video: `${v.videoWidth}x${v.videoHeight}`, oynuyor: !v.paused, sahneKim: document.getElementById("sahneKim").textContent };
  });
  const aYayin = await A.p.evaluate(async () => {
    const pub = window.__birlikte.oda().localParticipant.getTrackPublication("screen_share");
    const st = await pub.track.sender.getStats();
    let out = {};
    st.forEach((r) => {
      if (r.type === "outbound-rtp") out = { gonderilenCozunurluk: `${r.frameWidth}x${r.frameHeight}`, fps: r.framesPerSecond, encoder: r.encoderImplementation };
    });
    return out;
  });

  console.log(JSON.stringify({ ODA, aMik, aYayin, bDurum, hatalarA: A.p.hatalar, hatalarB: B.p.hatalar }, null, 1));
  await A.p.screenshot({ path: path.join(cikti, "A.png") });
  await B.p.screenshot({ path: path.join(cikti, "B.png") });
  await A.p.click("#ayrilDugme");
  await B.p.click("#ayrilDugme");
  await A.app.close();
  await B.app.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
