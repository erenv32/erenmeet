// Mikrofon kapısı (noise gate), AudioWorklet içinde çalışır.
//
// Ses belli bir seviyenin (eşik) altındaysa mikrofonu kısar. Discord'daki
// "giriş hassasiyeti" ile aynı fikir. İki farkı var:
//  - Kapanmadan önce bekliyor (tutma süresi): cümle sonundaki kısık heceler kesilmesin.
//  - Açılıp kapanırken sesi yumuşak geçiriyor: "tık" sesi olmasın.
// Seviye ana sayfaya düzenli gönderiliyor (ayarlardaki ölçü çubuğu için).

class Kapi extends AudioWorkletProcessor {
  constructor(secenekler) {
    super();
    const o = secenekler.processorOptions ?? {};
    this.esikDb = o.esikDb ?? -50;
    this.acik = o.acik ?? true; // false: kapı devre dışı, ses olduğu gibi geçer
    this.tutmaOrnek = Math.round(((o.tutmaMs ?? 600) / 1000) * sampleRate);
    this.acilma = 1 - Math.exp(-1 / (0.003 * sampleRate)); // ~3 ms
    this.kapanma = 1 - Math.exp(-1 / (0.15 * sampleRate)); // ~150 ms
    this.kazanc = 0;
    this.sessizlik = Infinity;
    this.bildirimSayaci = 0;
    this.enYuksekDb = -100;
    this.port.onmessage = (e) => {
      if (typeof e.data?.esikDb === "number") this.esikDb = e.data.esikDb;
      if (typeof e.data?.acik === "boolean") this.acik = e.data.acik;
    };
  }

  process(girisler, cikislar) {
    const giris = girisler[0];
    const cikis = cikislar[0];
    if (!giris || giris.length === 0 || !giris[0]) return true;
    const n = giris[0].length;

    let toplam = 0;
    for (const kanal of giris) for (let i = 0; i < n; i++) toplam += kanal[i] * kanal[i];
    const db = 10 * Math.log10(toplam / (n * giris.length) + 1e-12);

    if (db >= this.esikDb) this.sessizlik = 0;
    else this.sessizlik += n;
    const hedef = !this.acik || this.sessizlik <= this.tutmaOrnek ? 1 : 0;

    for (let i = 0; i < n; i++) {
      this.kazanc += (hedef - this.kazanc) * (hedef > this.kazanc ? this.acilma : this.kapanma);
      for (let k = 0; k < cikis.length; k++) cikis[k][i] = (giris[k] ?? giris[0])[i] * this.kazanc;
    }

    this.enYuksekDb = Math.max(this.enYuksekDb, db);
    if (++this.bildirimSayaci >= 8) {
      this.port.postMessage({ db: this.enYuksekDb, acik: this.kazanc > 0.5 });
      this.bildirimSayaci = 0;
      this.enYuksekDb = -100;
    }
    return true;
  }
}

registerProcessor("erenmeet-kapi", Kapi);
