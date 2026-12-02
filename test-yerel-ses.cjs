// Paylaşan kişi paylaştığı pencerenin sesini duyuyor mu?
// TON penceresi sabit bir ton çalar; KAYIT bilgisayarın hoparlöre giden sesini ölçer.
// ErenMeet gerçek mikrofonla odaya girer, sonra TON penceresini sesli paylaşır.
// Kullanım: node test-yerel-ses.cjs <ton-klasoru> <kayit-klasoru>
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");

const [tonK, kayitK] = process.argv.slice(2);
const olaylar = [];
const olay = (ad) => olaylar.push({ t: Date.now(), ad });
const rms = [];

(async () => {
  const ton = await _electron.launch({ args: [tonK] });
  await ton.firstWindow();
  const kayit = await _electron.launch({ args: [kayitK] });
  kayit.process().stdout.on("data", (d) =>
    String(d)
      .split(/\r?\n/)
      .forEach((s) => {
        const m = /^RMS (\d+) ([\d.]+)/.exec(s);
        if (m) rms.push({ t: Number(m[1]), v: Number(m[2]) });
      }),
  );
  await new Promise((r) => setTimeout(r, 5000));
  olay("odaya giriliyor (gerçek mikrofon)");
  const A = await _electron.launch({
    args: ["."],
    env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-yerel") },
  });
  const p = await A.firstWindow();
  await p.fill("#ad", "Olcum");
  await p.fill("#oda", "yerel-" + Date.now().toString(36));
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  olay("odada, mikrofon açık");
  await p.waitForTimeout(6000);
  await p.click("#ekranDugme");
  await p.waitForSelector("#kaynaklar .kaynak", { timeout: 15000 });
  await p.locator("#kaynaklar .kaynak", { hasText: "TON" }).first().click();
  await p.waitForSelector("#sahne:not([hidden])", { timeout: 15000 });
  olay("TON penceresi sesli paylaşılıyor");
  await p.waitForTimeout(8000);
  await p.click("#ekranDugme");
  olay("paylaşım durdu");
  await p.waitForTimeout(5000);
  await p.click("#mikDugme");
  olay("mikrofon kapatıldı");
  await p.waitForTimeout(5000);
  await p.click("#ayrilDugme");
  await A.close();
  olay("uygulama kapandı");
  await new Promise((r) => setTimeout(r, 5000));
  await Promise.all([ton.close(), kayit.close()]);

  // Her aşamanın ortalama hoparlör sesi
  const asamalar = [{ t: rms[0]?.t ?? 0, ad: "başlangıç (yalnızca TON çalıyor)" }, ...olaylar];
  for (let i = 0; i < asamalar.length; i++) {
    const bas = asamalar[i].t + 1500;
    const son = asamalar[i + 1]?.t ?? Infinity;
    const v = rms.filter((r) => r.t >= bas && r.t < son).map((r) => r.v);
    const ort = v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(4) : "-";
    console.log(`${asamalar[i].ad.padEnd(40)} hoparlör RMS ort=${ort}  örnek=${v.map((x) => x.toFixed(3)).join(" ")}`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
