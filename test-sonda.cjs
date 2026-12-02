// TON uygulamasının ana işleminin sesini farklı kısıtlarla yakalamayı dener.
const { _electron } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const [tonK, sondaK] = process.argv.slice(2);
(async () => {
  const ton = await _electron.launch({ args: [tonK] });
  await ton.firstWindow();
  await new Promise((r) => setTimeout(r, 2000));
  const pid = await ton.evaluate(({ app }) => app.getAppMetrics().find((m) => m.type === "Browser").pid);
  const aygit = { id: "applicationLoopback:" + pid, name: "TON" };
  const lk = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 };
  const denemeler = [
    [aygit, { video: true, audio: lk }],
    [aygit, { video: true, audio: lk, pencere: true }],
  ];
  const cikti = execFileSync(require("electron"), [sondaK], { env: { ...process.env, SONDA_DENEMELER: JSON.stringify(denemeler) }, encoding: "utf8", timeout: 120000 });
  console.log(cikti.split(/\r?\n/).filter((s) => s.startsWith("SONUC") || s.includes("HATA")).join("\n"));
  await ton.close();
})().catch((e) => { console.error(e); process.exit(1); });
