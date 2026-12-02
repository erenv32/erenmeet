// Belirli bir odada TON penceresini sesli paylaşan bir yayıncı açar ve süre boyunca bekler.
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");
const [tonK, oda, sure = "90"] = process.argv.slice(2);
(async () => {
  const ton = await _electron.launch({ args: [tonK] });
  await ton.firstWindow();
  const A = await _electron.launch({ args: ["."], env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-yayinci") } });
  const p = await A.firstWindow();
  await p.fill("#ad", "Yayinci");
  await p.fill("#oda", oda);
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  await p.click("#mikDugme");
  await p.click("#ekranDugme");
  await p.waitForSelector("#kaynaklar .kaynak", { timeout: 15000 });
  await p.locator("#kaynaklar .kaynak", { hasText: "TON" }).first().click();
  await p.waitForSelector("#sahne:not([hidden])", { timeout: 15000 });
  console.log("YAYINDA");
  await p.waitForTimeout(Number(sure) * 1000);
  await Promise.all([A.close(), ton.close()]);
})().catch((e) => { console.error(e); process.exit(1); });
