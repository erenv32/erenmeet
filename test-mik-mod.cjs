// Mikrofon modlarını uçtan uca dener: A sahte mikrofonla (sürekli bip) konuşur,
// B'de A'nın mikrofon sesi ölçülür. Gürültü bastırma kapalı (bip'i silmesin diye).
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");
const ODA = "mikmod-" + Date.now().toString(36);

async function ac(ad, ayar) {
  const app = await _electron.launch({ args: [".", "--use-fake-device-for-media-stream"], env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-" + ad) } });
  const p = await app.firstWindow();
  await p.evaluate((a) => { localStorage.clear(); for (const [k, v] of Object.entries(a)) localStorage.setItem("birlikte." + k, JSON.stringify(v)); }, ayar);
  await p.reload();
  await p.fill("#ad", ad);
  await p.fill("#oda", ODA);
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  return { app, p };
}
const ayarla = (p, a) => p.evaluate((a) => { for (const [k, v] of Object.entries(a)) localStorage.setItem("birlikte." + k, JSON.stringify(v)); }, a);
const degistir = async (A, a) => {
  await ayarla(A.p, a);
  await A.p.click("#ayarDugme");
  await A.p.selectOption("#mikMod", a.mikMod);
  if (a.esikDb !== undefined) await A.p.fill("#esik", String(a.esikDb)).catch(() => {});
  await A.p.evaluate((v) => { const e = document.getElementById("esik"); if (v !== undefined) { e.value = v; e.dispatchEvent(new Event("input")); } }, a.esikDb);
  await A.p.waitForTimeout(400);
  const olcu = await A.p.evaluate(() => ({ dolu: document.getElementById("olcuDolu").style.width, esik: document.getElementById("olcuEsik").style.left }));
  await A.p.click("#ayarKapat");
  return olcu;
};
const bOlc = (B) => B.p.evaluate(async () => {
  const oda = window.__birlikte.oda();
  const a = [...oda.remoteParticipants.values()][0];
  const t = a.getTrackPublication("microphone")?.track?.mediaStreamTrack;
  if (!t) return "iz yok";
  window.__c ??= new AudioContext();
  const an = window.__c.createAnalyser(); window.__c.createMediaStreamSource(new MediaStream([t])).connect(an);
  let tepe = 0;
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 50)); const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); tepe = Math.max(tepe, Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length)); }
  return tepe.toFixed(4);
});

(async () => {
  const A = await ac("Ali", { gurultu: false, mikMod: "acik" });
  const B = await ac("Bora", {});
  await B.p.waitForTimeout(3000);
  console.log("hep açık                 B'ye giden en yüksek ses:", await bOlc(B));
  console.log("  ölçü:", JSON.stringify(await degistir(A, { mikMod: "algila", esikDb: -3 })));
  await A.p.waitForTimeout(1500);
  console.log("algıla, eşik -3 dB       B'ye giden en yüksek ses:", await bOlc(B));
  await degistir(A, { mikMod: "algila", esikDb: -70 });
  await A.p.waitForTimeout(1500);
  console.log("algıla, eşik -70 dB      B'ye giden en yüksek ses:", await bOlc(B));
  await degistir(A, { mikMod: "bas" });
  await A.p.waitForTimeout(1500);
  console.log("bas-konuş, basılı değil  B'ye giden en yüksek ses:", await bOlc(B), "| düğme görünür:", await A.p.isVisible("#basKonus"));
  await A.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("bas:durum", true));
  await A.p.waitForTimeout(500);
  console.log("bas-konuş, basılı        B'ye giden en yüksek ses:", await bOlc(B));
  await A.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("bas:durum", false));
  await A.p.waitForTimeout(1200);
  console.log("bas-konuş, bırakıldı     B'ye giden en yüksek ses:", await bOlc(B));
  await Promise.all([A.app.close(), B.app.close()]);
})().catch((e) => { console.error(e); process.exit(1); });
