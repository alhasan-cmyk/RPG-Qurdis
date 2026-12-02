// Uji MENGETIK di panel obrolan — tanpa peramban sungguhan.
//
// Kenapa perlu: keluhan pemilik repo berbunyi "saya coba ketik di chat, gagal".
// Tiga uji lain (`uji-obrolan.mjs`, `uji-obrolan-klien.mjs`,
// `uji-obrolan-tata-letak.mjs`) semuanya hijau saat itu juga — karena yang
// rusak bukan logika pengiriman, bukan tata letak, melainkan FOKUS dan
// TAMPILAN huruf. Dua hal itu hanya terlihat kalau ada tiruan DOM dan tiruan
// kanvas yang dijalankan bersamaan.
//
// Yang dijaga di sini:
//   1. Membuka panel saat belum masuk langsung membuka formulir, dan yang
//      memegang fokus adalah bidang NAMA — bukan kotak pesan yang terkunci.
//   2. Huruf yang diketik benar-benar sampai ke `this.nama` / `this.pin`.
//   3. Huruf yang diketik TETAP TERGAMBAR walau pengiriman belum diizinkan.
//      Dulu isinya disembunyikan, jadi murid melihat layar kosong dan
//      menyimpulkan obrolannya rusak.
//   4. Menekan Enter saat belum bisa mengirim menjelaskan sebabnya dan TIDAK
//      menghapus ketikan.
//   5. Klik gelembung obrolan saat formulir terbuka tidak menghapus isian.
//   6. Setelah masuk, kotak pesan yang memegang fokus, dan Enter mengirim.
//
// Jalankan: node tools/uji-obrolan-ketik.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const AKAR = join(dirname(fileURLToPath(import.meta.url)), '..');
let lulus = 0;
let gagal = 0;
function ok(nama, syarat, tambahan = '') {
  if (syarat) lulus++;
  else { gagal++; console.error(`GAGAL: ${nama}${tambahan ? ' — ' + tambahan : ''}`); }
}

/* --------------------------------------------------------- tiruan DOM */

const elemen = [];
const doc = {
  activeElement: null,
  createElement() {
    const el = {
      tagName: 'INPUT', value: '', style: { cssText: '' },
      type: '', maxLength: 0, autocomplete: '', atribut: {},
      pendengar: {},
      addEventListener(n, f) { (this.pendengar[n] ??= []).push(f); },
      setAttribute(n, v) { this.atribut[n] = v; },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = null; },
      /** Meniru peramban: keydown, lalu nilai berubah, lalu input. */
      ketik(teks) {
        for (const h of teks) {
          this.dispatch('keydown', { key: h, preventDefault() {}, stopPropagation() {} });
          this.value += h;
          this.dispatch('input', {});
        }
      },
      tekan(key) {
        let dicegah = false;
        this.dispatch('keydown', {
          key, preventDefault() { dicegah = true; }, stopPropagation() {},
        });
        return dicegah;
      },
      dispatch(n, e) { (this.pendengar[n] ?? []).forEach((f) => f(e)); },
    };
    elemen.push(el);
    return el;
  },
  addEventListener() {},
  body: { appendChild() {} },
};
globalThis.document = doc;
globalThis.window ??= { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1, addEventListener() {} };
globalThis.performance ??= { now: () => 0 };

// setTimeout dijalankan segera, berurutan — sama seperti yang terjadi di
// peramban sesudah satu putaran gambar, tanpa perlu menunggu.
const antreWaktu = [];
globalThis.setTimeout = (f) => { antreWaktu.push(f); return antreWaktu.length; };
const jalankanWaktu = () => { while (antreWaktu.length) antreWaktu.shift()(); };

const AKAR_DATA = JSON.parse(readFileSync(join(AKAR, 'src/data/ilmu.json'), 'utf8'));
void AKAR_DATA;

const { view } = await import(join(AKAR, 'src/render/renderer.js'));
const { ChatUI } = await import(join(AKAR, 'src/ui/chat-ui.js'));
const { Chat, ALASAN } = await import(join(AKAR, 'src/systems/chat.js'));
const { assets } = await import(join(AKAR, 'src/render/assets.js'));
assets.manifest = assets.manifest ?? { sprites: {} };
assets.manifest.sprites = new Proxy(assets.manifest.sprites ?? {}, {
  get: (t, k) => (k in t ? t[k] : { frame: [32, 32], cols: 3 }),
});
assets.images.set('ui_chat_icons', { width: 32, height: 32 });
assets.images.set('portrait_player_m', { width: 96, height: 96 });

const gudang = {};
globalThis.localStorage = {
  getItem: (k) => (k in gudang ? gudang[k] : null),
  setItem: (k, v) => { gudang[k] = String(v); },
  removeItem: (k) => { delete gudang[k]; },
};

/** Kanvas tiruan yang mencatat setiap tulisan. */
function kanvas() {
  const tulisan = [];
  const ctx = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    textAlign: 'left', textBaseline: 'alphabetic', font: '16px monospace',
    canvas: { width: 844, height: 390 },
    measureText(s) {
      const px = Number(/(\d+)px/.exec(this.font)?.[1] ?? 16);
      return { width: String(s).length * (/Press Start/.test(this.font) ? px : px * 0.6) };
    },
    fillText(s, x, y) { tulisan.push({ s: String(s), x, y }); },
    fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {}, save() {}, restore() {},
    translate() {}, scale() {}, rotate() {}, beginPath() {}, closePath() {}, moveTo() {},
    lineTo() {}, stroke() {}, fill() {}, arc() {}, ellipse() {}, quadraticCurveTo() {},
    bezierCurveTo() {}, clip() {}, setTransform() {}, strokeText() {},
    createPattern() { return null; }, rect() {}, roundRect() {}, resetTransform() {},
  };
  return { ctx, tulisan };
}

const adaTulisan = (tulisan, pola) =>
  tulisan.some((t) => (typeof pola === 'string' ? t.s.includes(pola) : pola.test(t.s)));

/** Chat + UI dalam keadaan "belum masuk". */
function buat() {
  const chat = new Chat({ name: '', avatar: 'player_m' });
  chat.alasan = ALASAN.belumMasuk;
  chat.status = 'tanpaakun';
  chat.kelas = 'XII';
  const ui = new ChatUI(chat);
  return { chat, ui };
}

/* ---- 1. membuka panel saat belum masuk: formulir, dan NAMA yang fokus */
{
  const { ui } = buat();
  view.w = 844; view.h = 390;
  ui.openPanel();
  jalankanWaktu();

  ok('buka panel: formulir masuk langsung terbuka', ui.masuk === true);
  ok('buka panel: yang memegang fokus adalah bidang NAMA',
    doc.activeElement === ui.masukan,
    doc.activeElement === ui.input ? 'kotak pesan yang terkunci' : 'tidak ada');

  // Satu putaran `update` tidak boleh merebutnya kembali.
  ui.update(0.016);
  ok('update: fokus tidak direbut walau formulir terbuka', doc.activeElement === ui.masukan);

  doc.activeElement.ketik('ahmad');
  ok('ketik: huruf masuk ke nama', ui.nama === 'ahmad', JSON.stringify(ui.nama));
  ok('ketik: kotak pesan tetap kosong', ui.input.value === '');

  // Tab pindah ke PIN, lalu angka masuk ke sana.
  const dicegah = doc.activeElement.tekan('Tab');
  ok('Tab: perpindahan bidang dicegah agar tidak keluar panel', dicegah === true);
  jalankanWaktu();
  doc.activeElement.ketik('1234');
  ok('Tab: angka masuk ke PIN', ui.pin === '1234', JSON.stringify(ui.pin));
  ok('Tab: nama tidak ikut berubah', ui.nama === 'ahmad', JSON.stringify(ui.nama));
}

/* ---- 2. klik gelembung saat formulir terbuka tidak menghapus isian */
{
  const { ui } = buat();
  ui.openPanel();
  jalankanWaktu();
  ui.masukan.ketik('siti');
  const b = ui.buttonRect();
  ui.click(b.x + 5, b.y + 5);
  jalankanWaktu();
  ok('klik gelembung: panel tetap terbuka', ui.open === true);
  ok('klik gelembung: formulir tetap terbuka', ui.masuk === true);
  ok('klik gelembung: nama yang sudah diketik tidak hilang', ui.nama === 'siti', JSON.stringify(ui.nama));
}

/* ---- 3. huruf yang diketik tetap TERGAMBAR walau belum bisa mengirim */
{
  const { ui } = builtTerbuka();
  function builtTerbuka() {
    const { ui } = buat();
    ui.openPanel();
    jalankanWaktu();
    ui.tutupMasuk();          // kembali ke panel obrolan biasa, masih belum masuk
    jalankanWaktu();
    return { ui };
  }
  ui.input.value = 'halo semua';
  const { ctx, tulisan } = kanvas();
  ui.draw(ctx);
  ok('gambar: ketikan tampil di kotak pesan walau pengiriman terkunci',
    adaTulisan(tulisan, 'halo semua'),
    'yang tergambar: ' + tulisan.filter((t) => /halo|Ketik|Masuk|Belum/.test(t.s)).map((t) => t.s).join(' | '));
  ok('gambar: alasannya tetap terlihat', adaTulisan(tulisan, /Masuk|Belum bisa/));
}

/* ---- 4. Enter saat belum bisa mengirim: menjelaskan, ketikan tetap utuh */
{
  const { ui } = buat();
  ui.openPanel();
  jalankanWaktu();
  ui.tutupMasuk();
  jalankanWaktu();
  ui.input.value = 'assalamualaikum';
  ui.input.tekan('Enter');
  ok('Enter terkunci: ketikan TIDAK dihapus', ui.input.value === 'assalamualaikum', JSON.stringify(ui.input.value));
  ok('Enter terkunci: alasannya dijelaskan di layar',
    /Masuk|akun/i.test(ui.notice), JSON.stringify(ui.notice));
  ok('Enter terkunci: tidak ada pesan yang dikirim', ui.chat.messages.length === 0);
}

/* ---- 5. sesudah masuk: kotak pesan yang fokus, Enter mengirim */
{
  gudang.lk_murid = JSON.stringify({
    nama: 'ara', kelas: 'XII-H / XII-8', pin: '1234', terdaftar: true,
  });
  const { chat, ui } = buat();
  chat.alasan = '';
  chat.status = 'online';
  const terkirim = [];
  chat.send = async (teks) => { terkirim.push(teks); return null; };

  ui.openPanel();
  jalankanWaktu();
  ok('sesudah masuk: formulir TIDAK dibuka', ui.masuk === false);
  ok('sesudah masuk: yang fokus adalah kotak pesan', doc.activeElement === ui.input,
    doc.activeElement === ui.masukan ? 'formulir' : 'tidak ada');

  ui.input.value = 'siang pak';
  ui.input.tekan('Enter');
  await new Promise((r) => process.nextTick(r));
  ok('sesudah masuk: Enter mengirim pesan', terkirim.join('|') === 'siang pak', JSON.stringify(terkirim));
  ok('sesudah masuk: kotak pesan dikosongkan sesudah terkirim', ui.input.value === '');
}

if (gagal) {
  console.error(`\n${gagal} gagal, ${lulus} lulus.`);
  process.exit(1);
}
console.log(`Ketik di panel obrolan aman: ${lulus} pemeriksaan lulus.`);
