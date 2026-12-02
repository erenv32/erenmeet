// ErenMeet masaüstü uygulaması (Windows).
//
// Arayüz web/ klasöründe; telefonlar aynı sayfayı tarayıcıdan açıyor.
// Masaüstünün ek işi ekran paylaşımı: kendi seçicimizi gösteriyoruz ve
// paylaşılan pencerenin YALNIZCA kendi sesini gönderiyoruz. Böylece
// arkadaşların sohbetteki sesleri yayına karışmıyor (yankı olmuyor) ve
// paylaşan kişi dizinin sesini normal şekilde kendi hoparlöründen duyuyor.

const { app, BrowserWindow, desktopCapturer, ipcMain, net, protocol, session, shell } = require("electron");
const { execFile } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const GELISTIRME = process.env.BIRLIKTE_DEV_URL; // npm run dev sırasında Vite adresi
const WEB_KLASORU = path.join(__dirname, "..", "dist-web");

// Sayfa app://erenmeet/ adresinden açılıyor: file:// yerine güvenli bir köken
// olsun ki mikrofon, AudioWorklet ve wasm sorunsuz çalışsın.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Testlerde aynı bilgisayarda iki ayrı kişi açabilmek için ayrı profil klasörü.
if (process.env.BIRLIKTE_PROFIL) app.setPath("userData", process.env.BIRLIKTE_PROFIL);

if (!app.requestSingleInstanceLock()) app.quit();

let pencere = null;

function pencereAc() {
  pencere = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 420,
    minHeight: 500,
    backgroundColor: "#15161a",
    title: "ErenMeet",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      // Pencere arka plandayken ses/görüntü yavaşlamasın.
      backgroundThrottling: false,
    },
  });
  pencere.loadURL(GELISTIRME || "app://erenmeet/index.html");
  // Dış linkler tarayıcıda açılsın.
  pencere.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

app.on("second-instance", () => {
  if (pencere) {
    if (pencere.isMinimized()) pencere.restore();
    pencere.focus();
  }
});

// ---- Ekran paylaşımı ----

/** Seçicide seçilen kaynak; getDisplayMedia isteği gelince kullanılıyor. */
let secilen = null; // { id, sesli, islem: Promise<Map> }

ipcMain.handle("kaynaklar", async () => {
  const kaynaklar = await desktopCapturer.getSources({
    types: ["window", "screen"],
    thumbnailSize: { width: 384, height: 216 },
  });
  return kaynaklar
    .filter((k) => k.name !== "ErenMeet") // kendi penceremiz
    .map((k) => ({
      id: k.id,
      ad: k.name,
      ekran: k.id.startsWith("screen:"),
      resim: k.thumbnail.toDataURL(),
    }));
});

ipcMain.handle("sec", (_e, id, sesli) => {
  secilen = { id: String(id), sesli: !!sesli, islem: pencereSahibi(String(id)) };
});

/** İşlem bazlı ses yakalama Windows 10 2004 (yapı 19041) ile geldi. */
const islemSesiVar = process.platform === "win32" && Number(os.release().split(".")[2] ?? 0) >= 19041;

/** "window:<HWND>:0" kaynağının sahibi olan işlemin numarası (PID). */
function pencereSahibi(kaynakId) {
  const hwnd = /^window:(\d+):/.exec(kaynakId)?.[1];
  if (!hwnd || !islemSesiVar) return Promise.resolve(null);
  const betik =
    "Add-Type -Namespace Birlikte -Name W -MemberDefinition '[DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);';" +
    `$p=[uint32]0; [void][Birlikte.W]::GetWindowThreadProcessId([IntPtr][long]${hwnd}, [ref]$p);` +
    "$ad=(Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName; \"$p $ad\"";
  return new Promise((coz) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(betik, "utf16le").toString("base64")],
      { timeout: 8000, windowsHide: true },
      (hata, cikti) => {
        if (hata) {
          console.log("[paylasim] pid bulunamadi: " + hata.message);
          return coz(null);
        }
        console.log("[paylasim] pencere sahibi: " + String(cikti).trim());
        const [pid, ad = ""] = String(cikti).trim().split(/\s+/);
        coz(/^\d+$/.test(pid) && pid !== "0" ? { pid: Number(pid), ad } : null);
      },
    );
  });
}

/** Seçilen kaynak için Chromium'a verilecek ses aygıtı.
 *  - pencere: yalnızca o uygulamanın sesi ("applicationLoopback:<pid>")
 *  - ekran:   bilgisayarın sesi, bu uygulamanınki hariç ("loopbackWithoutChrome") */
async function sesAygiti(kaynak) {
  if (!secilen?.sesli || process.platform !== "win32") return undefined;
  if (!islemSesiVar) return "loopback";
  const sistem = { id: "loopbackWithoutChrome", name: "Sistem sesi" };
  if (kaynak.id.startsWith("screen:")) return sistem;
  const sahip = await Promise.race([secilen.islem, new Promise((c) => setTimeout(() => c(null), 3000))]);
  if (!sahip) return sistem;
  if (sahip.pid === process.pid || app.getAppMetrics().some((m) => m.pid === sahip.pid)) return undefined;
  // Mağaza (UWP) uygulamalarında pencere başka bir işleme ait; sistem sesine düş.
  if (sahip.ad.toLowerCase() === "applicationframehost") return sistem;
  return { id: `applicationLoopback:${sahip.pid}`, name: kaynak.name || "Uygulama sesi" };
}

// ---- Bas-Konuş: global tuş ----
// Electron'un globalShortcut'ı tuşun bırakıldığını bildirmiyor; uiohook tüm klavyeyi dinliyor.
// Yalnızca Bas-Konuş açıkken çalışıyor ve yalnızca seçilen tuşun bas/bırak bilgisini iletiyor.
let kanca = null;
let basTus = null; // { kod, ad }
let basili = false;
let tusBekleyen = null;

function kancaGerekli() {
  return !!basTus || !!tusBekleyen;
}
function kancayiAyarla() {
  try {
    if (!kanca) {
      const { uIOhook, UiohookKey } = require("uiohook-napi");
      const adlar = Object.fromEntries(Object.entries(UiohookKey).map(([ad, kod]) => [kod, ad]));
      kanca = { uIOhook, adlar, calisiyor: false };
      uIOhook.on("keydown", (e) => {
        if (tusBekleyen) {
          const t = { kod: e.keycode, ad: adlar[e.keycode] ?? "Tuş " + e.keycode };
          tusBekleyen(t);
          tusBekleyen = null;
          if (!basTus) kancayiAyarla();
          return;
        }
        if (basTus && e.keycode === basTus.kod && !basili) {
          basili = true;
          pencere?.webContents.send("bas:durum", true);
        }
      });
      uIOhook.on("keyup", (e) => {
        if (basTus && e.keycode === basTus.kod && basili) {
          basili = false;
          pencere?.webContents.send("bas:durum", false);
        }
      });
    }
    if (kancaGerekli() && !kanca.calisiyor) {
      kanca.uIOhook.start();
      kanca.calisiyor = true;
    } else if (!kancaGerekli() && kanca.calisiyor) {
      kanca.uIOhook.stop();
      kanca.calisiyor = false;
    }
  } catch (hata) {
    console.error("bas-konuş tuşu dinlenemedi", hata);
  }
}

ipcMain.handle("bas:ayarla", (_e, ayar) => {
  basTus = ayar?.acik && Number.isInteger(ayar?.tus?.kod) ? { kod: ayar.tus.kod, ad: String(ayar.tus.ad) } : null;
  if (!basTus && basili) {
    basili = false;
    pencere?.webContents.send("bas:durum", false);
  }
  kancayiAyarla();
});
ipcMain.handle(
  "bas:tusAta",
  () =>
    new Promise((coz) => {
      tusBekleyen = coz;
      kancayiAyarla();
    }),
);

app.on("will-quit", () => {
  try {
    if (kanca?.calisiyor) kanca.uIOhook.stop();
  } catch {}
});

app.whenReady().then(() => {
  protocol.handle("app", (istek) => {
    const yol = decodeURIComponent(new URL(istek.url).pathname);
    const dosya = path.normalize(path.join(WEB_KLASORU, yol));
    if (!dosya.startsWith(WEB_KLASORU)) return new Response("yok", { status: 404 });
    return net.fetch(pathToFileURL(dosya).toString());
  });

  const s = session.defaultSession;
  // Mikrofon ve ekran izni: yalnızca kendi sayfamız için.
  const bizden = (url) => url.startsWith("app://erenmeet/") || (GELISTIRME && url.startsWith(GELISTIRME));
  s.setPermissionRequestHandler((wc, izin, cevap) => {
    cevap(bizden(wc.getURL()) && ["media", "display-capture", "fullscreen", "speaker-selection"].includes(izin));
  });
  s.setPermissionCheckHandler((wc, izin) => !!wc && bizden(wc.getURL()) && ["media", "speaker-selection"].includes(izin));

  s.setDisplayMediaRequestHandler(async (_istek, cevap) => {
    try {
      if (!secilen) return cevap({});
      const kaynaklar = await desktopCapturer.getSources({ types: ["window", "screen"] });
      const kaynak = kaynaklar.find((k) => k.id === secilen.id);
      if (!kaynak) return cevap({});
      const audio = await sesAygiti(kaynak);
      console.log("[paylasim] kaynak=" + kaynak.id + " ses=" + JSON.stringify(audio));
      cevap(audio ? { video: kaynak, audio } : { video: kaynak });
    } catch (hata) {
      console.error("ekran paylaşımı", hata);
      cevap({});
    } finally {
      secilen = null;
    }
  });

  pencereAc();
});

app.on("window-all-closed", () => app.quit());
