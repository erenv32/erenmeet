// ErenMeet: sesli sohbet + sesli ekran paylaşımı.
// Ses ve görüntüyü LiveKit taşıyor; bu dosya yalnızca arayüz.
// Aynı sayfa hem masaüstü uygulamasında (Electron) hem telefonda tarayıcıda çalışıyor.

import {
  Room,
  RoomEvent,
  Track,
  TokenSource,
  ConnectionState,
  AudioPresets,
} from "livekit-client";
import { mikrofonIslemcisi } from "./gurultu.js";

const $ = (id) => document.getElementById(id);
const masaustu = window.birlikteMasaustu ?? null; // Electron preload'ı veriyor
const TELEFON = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// ---- Ayarlar (bu cihazda saklanır) ----
const kayit = {
  oku(ad, varsayilan) {
    try {
      const v = localStorage.getItem("birlikte." + ad);
      return v === null ? varsayilan : JSON.parse(v);
    } catch {
      return varsayilan;
    }
  },
  yaz(ad, deger) {
    try {
      localStorage.setItem("birlikte." + ad, JSON.stringify(deger));
    } catch {}
  },
};

const GOMULU_SUNUCU = import.meta.env.VITE_LIVEKIT_SANDBOX_ID || "";
const sunucuKodu = () => GOMULU_SUNUCU || kayit.oku("sunucu", "");

const KALITE = {
  720: { cozunurluk: { width: 1280, height: 720, frameRate: 30 }, bitHizi: 3_000_000 },
  1080: { cozunurluk: { width: 1920, height: 1080, frameRate: 30 }, bitHizi: 5_000_000 },
  1440: { cozunurluk: { width: 2560, height: 1440, frameRate: 30 }, bitHizi: 8_000_000 },
};

// ---- Durum ----
let oda = null;
let sagir = false;
let odaktaki = null; // sahnede gösterilen yayının sahibi (identity)
const kisiSesi = new Map(); // identity -> 0..1
let sahneSesi = kayit.oku("sahneSesi", 1);

// ---- Giriş ----
$("ad").value = kayit.oku("ad", "");
$("oda").value = kayit.oku("oda", "salon");
if (!GOMULU_SUNUCU) {
  $("sunucuSatiri").hidden = false;
  $("sunucu").value = kayit.oku("sunucu", "");
}
const odaParam = new URLSearchParams(location.search).get("oda");
if (odaParam) $("oda").value = odaParam;

$("girisFormu").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ad = $("ad").value.trim();
  const odaAdi = $("oda").value.trim().toLowerCase();
  if (!GOMULU_SUNUCU) kayit.yaz("sunucu", $("sunucu").value.trim());
  kayit.yaz("ad", ad);
  kayit.yaz("oda", odaAdi);
  $("girisHata").hidden = true;
  $("katilDugmesi").disabled = true;
  $("katilDugmesi").textContent = "Bağlanıyor…";
  try {
    await katil(ad, odaAdi);
  } catch (hata) {
    console.error(hata);
    $("girisHata").textContent = "Bağlanılamadı: " + (hata?.message ?? hata);
    $("girisHata").hidden = false;
    oda?.disconnect();
    oda = null;
  } finally {
    $("katilDugmesi").disabled = false;
    $("katilDugmesi").textContent = "Katıl";
  }
});

async function katil(ad, odaAdi) {
  const kod = sunucuKodu();
  if (!kod) throw new Error("Sunucu kodu girilmemiş.");
  // Aynı ad iki kez girerse çakışmasın diye kimliğin sonuna kısa bir ek.
  const kimlik = `${ad}#${Math.random().toString(36).slice(2, 6)}`;
  const bilet = await TokenSource.sandboxTokenServer(kod).fetch({
    roomName: odaAdi,
    participantIdentity: kimlik,
    participantName: ad,
  });

  oda = new Room({
    adaptiveStream: true,
    dynacast: true,
    audioCaptureDefaults: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      deviceId: kayit.oku("mik", undefined),
    },
    // Telefonda ses çıkışını telefonun kendisi seçsin (kulaklık takılınca oraya geçer).
    // Sayfadan çıkış aygıtı seçmek (setSinkId) Android'de güvenilir değil.
    audioOutput: TELEFON ? undefined : { deviceId: kayit.oku("hoparlor", undefined) },
    // Sesler doğrudan <audio> öğelerinden çalsın; Web Audio karıştırması telefonlarda
    // askıda kalıp hiç ses vermeyebiliyor.
    webAudioMix: false,
    // DTX kapalı: sessizlikte gönderimi kesmek cümle sonlarını kırpabiliyor.
    publishDefaults: { dtx: false, red: true },
  });
  odaOlaylari(oda);

  await oda.connect(bilet.serverUrl, bilet.participantToken);
  // Katıl düğmesine basıldı: tarayıcı sesi çalmaya izin veriyor (telefonlar için şart).
  await oda.startAudio().catch(() => {});
  sesAcDugmesi();

  $("giris").hidden = true;
  $("oda-ekrani").hidden = false;
  $("odaAdi").textContent = "Oda: " + odaAdi;
  $("ekranDugme").hidden = !ekranPaylasilabilir();

  try {
    await mikrofonAc(true);
    mikAyarDegisti();
  } catch (hata) {
    console.error(hata);
    alertBanner("Mikrofon açılamadı. Tarayıcının mikrofon iznini kontrol et.");
  }
  ciz();
}

function ekranPaylasilabilir() {
  if (masaustu) return true;
  return !TELEFON && !!navigator.mediaDevices?.getDisplayMedia;
}

/** Tarayıcı ses çalmayı engellediyse kalıcı bir "dokun" düğmesi göster. */
function sesAcDugmesi() {
  $("sesAc").hidden = !oda || oda.canPlaybackAudio;
}
async function sesleriBaslat() {
  await oda?.startAudio().catch(() => {});
  for (const el of $("sesler").querySelectorAll("audio")) await el.play().catch(() => {});
  sesAcDugmesi();
}
$("sesAc").onclick = sesleriBaslat;

// ---- Oda olayları ----
function odaOlaylari(r) {
  r.on(RoomEvent.ParticipantConnected, ciz)
    .on(RoomEvent.ParticipantDisconnected, ciz)
    .on(RoomEvent.TrackSubscribed, (track, pub, kisi) => {
      if (track.kind === Track.Kind.Audio) {
        const el = track.attach();
        el.dataset.kisi = kisi.identity;
        $("sesler").appendChild(el);
      }
      sesleriAyarla();
      ciz();
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach().forEach((el) => el.remove());
      ciz();
    })
    .on(RoomEvent.TrackMuted, ciz)
    .on(RoomEvent.TrackUnmuted, ciz)
    .on(RoomEvent.LocalTrackPublished, ciz)
    .on(RoomEvent.LocalTrackUnpublished, ciz)
    .on(RoomEvent.ActiveSpeakersChanged, konusanlariGoster)
    .on(RoomEvent.ConnectionStateChanged, (durum) => {
      const yazi = {
        [ConnectionState.Connected]: "Bağlı",
        [ConnectionState.Connecting]: "Bağlanıyor…",
        [ConnectionState.Reconnecting]: "Bağlantı koptu, yeniden bağlanıyor…",
        [ConnectionState.SignalReconnecting]: "Bağlantı koptu, yeniden bağlanıyor…",
        [ConnectionState.Disconnected]: "Bağlantı yok",
      }[durum];
      $("baglanti").textContent = yazi ?? "";
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, sesAcDugmesi)
    .on(RoomEvent.MediaDevicesError, (hata) => alertBanner("Cihaz hatası: " + hata.message))
    .on(RoomEvent.Disconnected, () => {
      $("sesler").replaceChildren();
      $("sesAc").hidden = true;
      $("basKonus").hidden = true;
      masaustu?.basKonusAyarla?.({ acik: false });
      $("oda-ekrani").hidden = true;
      $("giris").hidden = false;
      oda = null;
      odaktaki = null;
    });
}

// ---- Mikrofon ----
const mikAyarlari = () => ({
  gurultu: kayit.oku("gurultu", true),
  mod: kayit.oku("mikMod", "algila"),
  esikDb: kayit.oku("esikDb", -50),
});
let sonSeviye = { db: -100, acik: false };
const mikIslemci = mikrofonIslemcisi(mikAyarlari, (s) => {
  sonSeviye = s;
  seviyeCiz();
});

async function mikrofonAc(ac) {
  await oda.localParticipant.setMicrophoneEnabled(ac);
  if (ac) await islemciTak();
  ciz();
}

async function islemciTak() {
  const track = oda?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
  if (!track || track.getProcessor?.() === mikIslemci) return;
  try {
    await track.setProcessor(mikIslemci);
  } catch (hata) {
    // İşleme çalışmazsa ses yine gitsin (tarayıcının kendi bastırması açık).
    console.warn("mikrofon işleme açılamadı", hata);
  }
}

function mikAyarDegisti() {
  mikIslemci.guncelle();
  basKonusGoster();
  masaustu?.basKonusAyarla?.({ acik: mikAyarlari().mod === "bas", tus: kayit.oku("basTus", null) });
}

// Bas-Konuş: masaüstünde global tuş (uygulama arka plandayken de), telefonda ekrandaki düğme.
masaustu?.basKonusDinle?.((basili) => {
  mikIslemci.basKonus(basili);
  $("basKonus").classList.toggle("basili", basili);
});
function basKonusGoster() {
  $("basKonus").hidden = !oda || mikAyarlari().mod !== "bas";
}
const basKonusDugme = $("basKonus");
const bas = (d) => (e) => {
  e.preventDefault();
  mikIslemci.basKonus(d);
  basKonusDugme.classList.toggle("basili", d);
};
basKonusDugme.addEventListener("pointerdown", bas(true));
basKonusDugme.addEventListener("pointerup", bas(false));
basKonusDugme.addEventListener("pointercancel", bas(false));
basKonusDugme.addEventListener("pointerleave", bas(false));

// Ayarlardaki ses ölçüsü: canlı seviye ve eşik çizgisi.
const OLCU_MIN = -80;
const OLCU_MAX = -3;
const yuzde = (db) => Math.max(0, Math.min(100, ((db - OLCU_MIN) / (OLCU_MAX - OLCU_MIN)) * 100));
function seviyeCiz() {
  if (!$("ayarlar").open) return;
  $("olcuDolu").style.width = yuzde(sonSeviye.db) + "%";
  $("olcuDolu").classList.toggle("acik", sonSeviye.acik);
  $("olcuEsik").style.left = yuzde(mikAyarlari().esikDb) + "%";
}

$("mikDugme").onclick = async () => {
  if (!oda) return;
  const acik = oda.localParticipant.isMicrophoneEnabled;
  if (!acik && sagir) sagirAyarla(false);
  await mikrofonAc(!acik).catch((h) => alertBanner("Mikrofon: " + h.message));
};

// ---- Kulaklık (kimseyi duymama) ----
function sagirAyarla(deger) {
  sagir = deger;
  sesleriAyarla();
  ciz();
}
$("sagirDugme").onclick = async () => {
  const yeni = !sagir;
  sagirAyarla(yeni);
  // Discord'daki gibi: kulaklığı kapatınca mikrofon da kapanır.
  if (yeni && oda?.localParticipant.isMicrophoneEnabled) await mikrofonAc(false);
};

function sesleriAyarla() {
  if (!oda) return;
  for (const kisi of oda.remoteParticipants.values()) {
    const ses = sagir ? 0 : (kisiSesi.get(kisi.identity) ?? 1);
    kisi.setVolume(ses, Track.Source.Microphone);
    const yayin = sagir || kisi.identity !== odaktaki ? 0 : sahneSesi;
    kisi.setVolume(yayin, Track.Source.ScreenShareAudio);
  }
}

// ---- Ekran paylaşımı ----
$("ekranDugme").onclick = async () => {
  if (!oda) return;
  if (oda.localParticipant.isScreenShareEnabled) {
    await oda.localParticipant.setScreenShareEnabled(false);
    ciz();
    return;
  }
  if (masaustu) {
    await seciciAc();
  } else {
    // Tarayıcıda sekme paylaşınca bazı tarayıcılar (Brave dahil) sekmenin sesini
    // paylaşan kişiye çalmıyor. Masaüstü uygulamasında bu sorun yok.
    alertBanner("İpucu: Tarayıcıdan paylaşınca dizinin sesini sen duymayabilirsin. Paylaşım için ErenMeet uygulamasını kullan.");
    await paylasimiBaslat(true);
  }
};

/** Yalnızca ölçüm testleri için: farklı kodek/katman ayarlarını denemek. */
function kodlayiciDenemesi() {
  const d = kayit.oku("deneme", null);
  if (!d) return {};
  const o = { ...d };
  if (o.katmansiz) {
    o.screenShareSimulcastLayers = [];
    delete o.katmansiz;
  }
  return o;
}

async function paylasimiBaslat(sesli) {
  const k = KALITE[kayit.oku("kalite", "1080")] ?? KALITE[1080];
  try {
    await oda.localParticipant.setScreenShareEnabled(
      true,
      {
        audio: sesli
          ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 }
          : false,
        resolution: k.cozunurluk,
        contentHint: "motion", // dizi/film: akıcılık metinden önemli
        systemAudio: "include",
        suppressLocalAudioPlayback: false, // paylaşan kişi sesi kendisi de duysun
        selfBrowserSurface: "exclude",
      },
      {
        // Ölçümle seçildi (2026-12-02, test-olcum.cjs): VP9 + düşük katmanla yayın
        // 720p / 12-15 fps'de takılı kalıyordu (yüksek katman hiç açılmadı) ve
        // izleyenlerde yazılımla çözülüyordu. Tek katmanlı VP8: 30 fps, donma yok denecek kadar az,
        // telefonlarda da sorunsuz çözülüyor. H264 (OpenH264) bant tahmininde çok yavaş açıldı.
        videoCodec: "vp8",
        backupCodec: false,
        screenShareEncoding: { maxBitrate: k.bitHizi, maxFramerate: 30 },
        screenShareSimulcastLayers: [],
        degradationPreference: "balanced",
        audioPreset: AudioPresets.musicHighQualityStereo,
        dtx: false,
        red: false,
        forceStereo: true,
        ...kodlayiciDenemesi(),
      },
    );
    odaktaki = oda.localParticipant.identity;
  } catch (hata) {
    if (hata?.name !== "NotAllowedError") alertBanner("Ekran paylaşılamadı: " + hata.message);
  }
  ciz();
}

async function seciciAc() {
  const kutu = $("kaynaklar");
  kutu.replaceChildren("Yükleniyor…");
  $("secici").showModal();
  const kaynaklar = await masaustu.kaynaklar();
  kutu.replaceChildren(
    ...kaynaklar.map((k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "kaynak";
      const img = document.createElement("img");
      img.src = k.resim;
      img.alt = "";
      const ad = document.createElement("span");
      ad.textContent = k.ekran ? "🖥️ " + k.ad : k.ad;
      b.append(img, ad);
      b.onclick = async () => {
        const sesli = $("sesliPaylas").checked;
        $("secici").close();
        await masaustu.sec(k.id, sesli);
        await paylasimiBaslat(sesli);
      };
      return b;
    }),
  );
}
$("seciciKapat").onclick = () => $("secici").close();

// ---- Sahne ----
function yayinlar() {
  if (!oda) return [];
  const liste = [];
  for (const kisi of [oda.localParticipant, ...oda.remoteParticipants.values()]) {
    const pub = kisi.getTrackPublication(Track.Source.ScreenShare);
    if (pub?.track && !pub.isMuted) liste.push({ kisi, track: pub.track });
  }
  return liste;
}

let sahnedekiTrack = null;
function sahneyiCiz() {
  const liste = yayinlar();
  if (!liste.find((y) => y.kisi.identity === odaktaki)) {
    // Başkasının yayını varsa onu öne al, yoksa kendininkini.
    odaktaki = (liste.find((y) => y.kisi !== oda.localParticipant) ?? liste[0])?.kisi.identity ?? null;
  }
  const secili = liste.find((y) => y.kisi.identity === odaktaki);
  $("sahne").hidden = !secili;
  const video = $("sahneVideo");
  if (sahnedekiTrack && sahnedekiTrack !== secili?.track) sahnedekiTrack.detach(video);
  if (secili && sahnedekiTrack !== secili.track) secili.track.attach(video);
  sahnedekiTrack = secili?.track ?? null;
  if (secili) {
    const ben = secili.kisi === oda.localParticipant;
    $("sahneKim").textContent = ben ? "Senin paylaşımın" : `${secili.kisi.name || "?"} paylaşıyor`;
  }
  $("digerYayinlar").replaceChildren(
    ...(liste.length > 1
      ? liste.map((y) => {
          const b = document.createElement("button");
          b.textContent = (y.kisi === oda.localParticipant ? "Sen" : y.kisi.name) + (y.kisi.identity === odaktaki ? " ●" : "");
          b.onclick = () => {
            odaktaki = y.kisi.identity;
            sesleriAyarla();
            ciz();
          };
          return b;
        })
      : []),
  );
  sesleriAyarla();
}

$("sahneSes").value = sahneSesi;
$("sahneSes").oninput = (e) => {
  sahneSesi = Number(e.target.value);
  kayit.yaz("sahneSesi", sahneSesi);
  sesleriAyarla();
};
$("tamEkran").onclick = () => {
  const el = $("sahne").querySelector(".sahne-ici");
  if (document.fullscreenElement) document.exitFullscreen();
  else if (el.requestFullscreen) el.requestFullscreen();
  else $("sahneVideo").webkitEnterFullscreen?.(); // iPhone
};

// ---- Kişiler ----
function ciz() {
  if (!oda) return;
  const lp = oda.localParticipant;
  const kutu = $("kisiler");
  const kisiler = [lp, ...oda.remoteParticipants.values()];
  kutu.replaceChildren(
    ...kisiler.map((kisi) => {
      const ben = kisi === lp;
      const d = document.createElement("div");
      d.className = "kisi" + (kisi.isSpeaking ? " konusuyor" : "");
      d.dataset.kimlik = kisi.identity;
      const yuz = document.createElement("div");
      yuz.className = "yuz";
      yuz.textContent = (kisi.name || "?").slice(0, 1).toLocaleUpperCase("tr");
      const ad = document.createElement("div");
      ad.className = "ad";
      ad.textContent = (kisi.name || "?") + (ben ? " (sen)" : "");
      const durum = document.createElement("div");
      durum.className = "durum";
      const mik = kisi.getTrackPublication(Track.Source.Microphone);
      const parcalar = [];
      if (!mik || mik.isMuted) parcalar.push("🔇");
      if (ben && sagir) parcalar.push("🎧✕");
      if (kisi.getTrackPublication(Track.Source.ScreenShare)) parcalar.push("🖥️");
      durum.textContent = parcalar.join(" ");
      d.append(yuz, ad, durum);
      if (!ben) {
        const ses = document.createElement("input");
        ses.type = "range";
        ses.min = "0";
        ses.max = "1";
        ses.step = "0.05";
        ses.value = kisiSesi.get(kisi.identity) ?? 1;
        ses.title = "Ses düzeyi";
        ses.oninput = () => {
          kisiSesi.set(kisi.identity, Number(ses.value));
          sesleriAyarla();
        };
        d.append(ses);
      }
      return d;
    }),
  );

  const mikAcik = lp.isMicrophoneEnabled;
  $("mikDugme").className = "dugme " + (mikAcik ? "acik" : "kapali");
  $("mikDugme").querySelector("span").textContent = mikAcik ? "Mikrofon açık" : "Mikrofon kapalı";
  $("sagirDugme").className = "dugme " + (sagir ? "kapali" : "");
  $("sagirDugme").querySelector("span").textContent = sagir ? "Kulaklık kapalı" : "Kulaklık";
  const paylasiyor = lp.isScreenShareEnabled;
  $("ekranDugme").className = "dugme " + (paylasiyor ? "acik" : "");
  $("ekranDugme").querySelector("span").textContent = paylasiyor ? "Paylaşımı durdur" : "Ekran paylaş";
  sahneyiCiz();
}

function konusanlariGoster(konusanlar) {
  const set = new Set(konusanlar.map((k) => k.identity));
  for (const el of $("kisiler").children) el.classList.toggle("konusuyor", set.has(el.dataset.kimlik));
}

// ---- Ayarlar ----
$("ayarDugme").onclick = async () => {
  await cihazlariDoldur();
  $("gurultuBastir").checked = kayit.oku("gurultu", true);
  $("kalite").value = kayit.oku("kalite", "1080");
  $("mikMod").value = mikAyarlari().mod;
  $("esik").value = mikAyarlari().esikDb;
  mikModGoster();
  $("ayarlar").showModal();
  teshisBaslat();
};
$("ayarKapat").onclick = () => $("ayarlar").close();

// ---- Ses testi / teşhis ----
// Telefonda ses gelmiyorsa nedenini görmek için: sayfa ses çalabiliyor mu, kimden ses
// izi geliyor, içinde gerçekten ses var mı, çalan öğe çalıyor mu.
let teshisZamanlayici = null;
let olcumCtx = null;
const olcerler = new Map(); // MediaStreamTrack -> AnalyserNode

function sesSeviyesi(msTrack) {
  try {
    olcumCtx ??= new AudioContext();
    if (olcumCtx.state === "suspended") olcumCtx.resume().catch(() => {});
    let an = olcerler.get(msTrack);
    if (!an) {
      an = olcumCtx.createAnalyser();
      olcumCtx.createMediaStreamSource(new MediaStream([msTrack])).connect(an);
      olcerler.set(msTrack, an);
    }
    const d = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(d);
    return Math.sqrt(d.reduce((t, x) => t + x * x, 0) / d.length);
  } catch {
    return -1;
  }
}

function teshisYaz() {
  if (!$("ayarlar").open) {
    clearInterval(teshisZamanlayici);
    teshisZamanlayici = null;
    return;
  }
  const satirlar = [];
  satirlar.push("Cihaz: " + (masaustu ? "ErenMeet uygulaması" : TELEFON ? "telefon tarayıcısı" : "bilgisayar tarayıcısı"));
  satirlar.push("Bağlantı: " + ($("baglanti").textContent || "-"));
  satirlar.push("Ses çalma izni: " + (oda ? (oda.canPlaybackAudio ? "var" : "YOK (Sesleri yeniden başlat'a bas)") : "-"));
  satirlar.push("Kulaklık düğmesi: " + (sagir ? "KAPALI (kimseyi duymuyorsun)" : "açık"));
  if (oda) {
    if (oda.remoteParticipants.size === 0) satirlar.push("Odada senden başka kimse yok.");
    for (const kisi of oda.remoteParticipants.values()) {
      for (const pub of kisi.audioTrackPublications.values()) {
        const ad = pub.source === Track.Source.ScreenShareAudio ? "yayın sesi" : "mikrofon";
        let satir = `${kisi.name} / ${ad}: `;
        if (!pub.isSubscribed || !pub.track) {
          satir += "ALINMIYOR";
        } else {
          const sv = sesSeviyesi(pub.track.mediaStreamTrack);
          const cubuk =
            sv < 0 ? "ölçülemedi" : "▮".repeat(Math.min(10, Math.round(sv * 60))).padEnd(10, "▯") + " " + sv.toFixed(3);
          const el = pub.track.attachedElements[0];
          const oge = el
            ? (el.paused ? "DURAKLATILMIŞ" : "çalıyor") + `, ses %${Math.round(el.volume * 100)}` + (el.muted ? ", SESSİZDE" : "")
            : "ÇALAN ÖĞE YOK";
          satir += `gelen ses ${cubuk} | ${oge}` + (pub.isMuted ? " | karşı taraf kapattı" : "");
        }
        satirlar.push(satir);
      }
    }
  }
  $("teshis").textContent = satirlar.join("\n");
}
function teshisBaslat() {
  teshisYaz();
  teshisZamanlayici ??= setInterval(teshisYaz, 500);
}

/** 0,6 sn'lik 660 Hz bip: sayfanın kendisi ses çıkarabiliyor mu? */
function bipAdresi() {
  const hz = 44100;
  const n = Math.round(hz * 0.6);
  const b = new DataView(new ArrayBuffer(44 + n * 2));
  const yaz = (o, m) => [...m].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  yaz(0, "RIFF");
  b.setUint32(4, 36 + n * 2, true);
  yaz(8, "WAVEfmt ");
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, hz, true);
  b.setUint32(28, hz * 2, true);
  b.setUint16(32, 2, true);
  b.setUint16(34, 16, true);
  yaz(36, "data");
  b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++)
    b.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 660 * i) / hz) * 12000 * Math.min(1, (n - i) / 2000), true);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
let bip = null;
$("testSesi").onclick = async () => {
  bip ??= new Audio(bipAdresi());
  bip.currentTime = 0;
  try {
    await bip.play();
  } catch (h) {
    alertBanner("Test sesi çalınamadı: " + h.message);
  }
};
$("sesYenile").onclick = sesleriBaslat;

async function cihazlariDoldur() {
  const doldur = async (tur, secim, anahtar) => {
    const cihazlar = await Room.getLocalDevices(tur).catch(() => []);
    const mevcut = oda?.getActiveDevice(tur) ?? kayit.oku(anahtar, "default");
    secim.replaceChildren(
      ...cihazlar.map((c) => {
        const o = document.createElement("option");
        o.value = c.deviceId;
        o.textContent = c.label || "Cihaz";
        o.selected = c.deviceId === mevcut;
        return o;
      }),
    );
    secim.closest("label").hidden = cihazlar.length === 0;
  };
  await doldur("audioinput", $("mikSecim"), "mik");
  if (TELEFON) $("hoparlorSecim").closest("label").hidden = true;
  else await doldur("audiooutput", $("hoparlorSecim"), "hoparlor");
}
$("mikSecim").onchange = async (e) => {
  kayit.yaz("mik", e.target.value);
  await oda?.switchActiveDevice("audioinput", e.target.value);
  await islemciTak();
};
$("hoparlorSecim").onchange = async (e) => {
  kayit.yaz("hoparlor", e.target.value);
  await oda?.switchActiveDevice("audiooutput", e.target.value);
};
$("gurultuBastir").onchange = (e) => {
  kayit.yaz("gurultu", e.target.checked);
  mikAyarDegisti();
};
$("mikMod").onchange = (e) => {
  kayit.yaz("mikMod", e.target.value);
  mikModGoster();
  mikAyarDegisti();
};
$("esik").oninput = (e) => {
  kayit.yaz("esikDb", Number(e.target.value));
  mikAyarDegisti();
  seviyeCiz();
};
$("tusAta").onclick = async () => {
  $("tusAta").textContent = "Bir tuşa bas…";
  const t = await masaustu.basKonusTusAta();
  kayit.yaz("basTus", t);
  $("tusAta").textContent = "Değiştir";
  $("basTusAdi").textContent = t?.ad ?? "-";
  mikAyarDegisti();
};
function mikModGoster() {
  const mod = mikAyarlari().mod;
  $("esikSatiri").hidden = mod !== "algila";
  $("basSatiri").hidden = mod !== "bas";
  $("basMasaustu").hidden = !masaustu;
  $("basTelefon").hidden = !!masaustu;
  $("basTusAdi").textContent = kayit.oku("basTus", null)?.ad ?? "atanmadı";
}
$("kalite").onchange = (e) => kayit.yaz("kalite", e.target.value);

$("ayrilDugme").onclick = () => oda?.disconnect();

// ---- Küçük uyarı şeridi ----
function alertBanner(metin, tiklaninca) {
  let s = $("serit");
  if (!s) {
    s = document.createElement("div");
    s.id = "serit";
    s.style.cssText =
      "position:fixed;left:50%;top:calc(12px + env(safe-area-inset-top,0px));transform:translateX(-50%);" +
      "background:#3b2a12;color:#ffd9a0;padding:10px 16px;border-radius:10px;z-index:10;max-width:90vw;cursor:pointer";
    document.body.append(s);
  }
  s.textContent = metin;
  s.hidden = false;
  s.onclick = () => {
    s.hidden = true;
    tiklaninca?.();
  };
  clearTimeout(s._t);
  s._t = setTimeout(() => (s.hidden = true), 8000);
}

// Hata ayıklama ve otomatik testler için.
window.__birlikte = { oda: () => oda };

// Uzak seslerin çalındığı gizli kutu.
const sesler = document.createElement("div");
sesler.id = "sesler";
// display:none yerine görünmez ama sayfada duran bir kutu: bazı telefon tarayıcıları
// gizli öğelerdeki sesi çalmayabiliyor.
sesler.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:0;bottom:0";
document.body.append(sesler);
