// Ölçüm: A hareketli bir pencereyi sesli paylaşır, 40 sn boyunca A'nın gönderdiği
// ve B'nin aldığı görüntünün gerçek sayıları toplanır (bit hızı, fps, donma, kayıp, kısıt nedeni).
// Kullanım: node test-olcum.cjs <hareket-penceresi-klasoru>
const { _electron } = require("playwright-core");
const os = require("node:os");
const path = require("node:path");

const ODA = "olcum-" + Date.now().toString(36);
const hareketKlasoru = process.argv[2];
const DENEME = process.argv[3] ? JSON.parse(process.argv[3]) : null;
const TUR = Number(process.argv[4] || 9);

async function ac(ad) {
  const app = await _electron.launch({
    args: [".", "--use-fake-device-for-media-stream"],
    env: { ...process.env, BIRLIKTE_PROFIL: path.join(os.tmpdir(), "birlikte-test-" + ad) },
  });
  const p = await app.firstWindow();
  await p.evaluate((d) => (d ? localStorage.setItem("birlikte.deneme", JSON.stringify(d)) : localStorage.removeItem("birlikte.deneme")), DENEME);
  await p.fill("#ad", ad);
  await p.fill("#oda", ODA);
  await p.click("#katilDugmesi");
  await p.waitForSelector("#oda-ekrani:not([hidden])", { timeout: 30000 });
  return { app, p };
}

const aOlc = () =>
  window.__birlikte
    .oda()
    .localParticipant.getTrackPublication("screen_share")
    .track.sender.getStats()
    .then((st) => {
      const out = { katmanlar: [] };
      st.forEach((r) => {
        if (r.type === "outbound-rtp" && r.kind === "video")
          out.katmanlar.push({
            rid: r.rid,
            boyut: `${r.frameWidth}x${r.frameHeight}`,
            fps: r.framesPerSecond,
            bayt: r.bytesSent,
            kisit: r.qualityLimitationReason,
            kodlayici: r.encoderImplementation,
            aktif: r.active,
          });
        if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") {
          out.kullanilabilirGonderim = Math.round((r.availableOutgoingBitrate ?? 0) / 1000);
          out.rtt = r.currentRoundTripTime;
          out.yerelAday = r.localCandidateId;
        }
        if (r.type === "local-candidate") (out.adaylar ??= {})[r.id] = `${r.candidateType}/${r.protocol}`;
      });
      out.adayTuru = out.adaylar?.[out.yerelAday];
      delete out.adaylar;
      return out;
    });

const bOlc = () => {
  const oda = window.__birlikte.oda();
  const a = [...oda.remoteParticipants.values()][0];
  const pub = a.getTrackPublication("screen_share");
  return pub.track.receiver.getStats().then((st) => {
    let out = {};
    st.forEach((r) => {
      if (r.type === "inbound-rtp" && r.kind === "video")
        out = {
          boyut: `${r.frameWidth}x${r.frameHeight}`,
          fps: r.framesPerSecond,
          bayt: r.bytesReceived,
          donma: r.freezeCount,
          donmaSn: r.totalFreezesDuration,
          kayipPaket: r.packetsLost,
          alinanPaket: r.packetsReceived,
          dusenKare: r.framesDropped,
          cozucu: r.decoderImplementation,
          nack: r.nackCount,
          pli: r.pliCount,
        };
    });
    return out;
  });
};

(async () => {
  const H = await _electron.launch({ args: [hareketKlasoru] });
  await H.firstWindow();
  const A = await ac("Ali");
  const B = await ac("Bora");
  await A.p.click("#ekranDugme");
  await A.p.waitForSelector("#kaynaklar .kaynak", { timeout: 15000 });
  await A.p.locator("#kaynaklar .kaynak", { hasText: "HAREKET" }).first().click();
  await B.p.waitForSelector("#sahne:not([hidden])", { timeout: 20000 });

  let onceA = null,
    onceB = null;
  for (let i = 0; i < TUR; i++) {
    await A.p.waitForTimeout(5000);
    const a = await A.p.evaluate(aOlc);
    const b = await B.p.evaluate(bOlc);
    const kbps = (simdi, once) => (once == null ? null : Math.round(((simdi - once) * 8) / 5000));
    const aToplam = a.katmanlar.reduce((s, k) => s + (k.bayt ?? 0), 0);
    console.log(
      JSON.stringify({
        sn: (i + 1) * 5,
        A: {
          gonderilenKbps: kbps(aToplam, onceA),
          katmanlar: a.katmanlar.map((k) => `${k.rid ?? "-"}:${k.boyut}@${k.fps ?? 0}fps kisit=${k.kisit} aktif=${k.aktif}`),
          kodlayici: a.katmanlar[0]?.kodlayici,
          tahminiYukleme: a.kullanilabilirGonderim,
          rtt: a.rtt,
          aday: a.adayTuru,
        },
        B: { alinanKbps: kbps(b.bayt, onceB), ...b, bayt: undefined },
      }),
    );
    onceA = aToplam;
    onceB = b.bayt;
  }
  await A.p.click("#ayrilDugme");
  await B.p.click("#ayrilDugme");
  await Promise.all([A.app.close(), B.app.close(), H.close()]);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
