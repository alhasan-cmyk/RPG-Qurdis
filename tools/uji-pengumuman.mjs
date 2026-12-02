// Uji PENGUMUMAN OTOMATIS di obrolan kelas.
//
// Permintaan guru: "sekarang jika data baru masuk, misal si a lulus bab I, atau
// si a selesai remedial atau pengayaan. hal tersebut muncul ketika salah satu
// anak menyelesaikan soal." Lalu: "hanya untuk murid kelas itu dan hanya yang
// lulus saja... tulisan yang bicara adalah system."
//
// Jadi yang dijaga di sini BUKAN tampilan, melainkan janji-janji yang kalau
// rusak tidak memunculkan galat apa pun — pengumuman yang diam-diam menumpang
// ke kelas lain, atau nilai murid yang dibatalkan karena pengumumannya gagal:
//
//   1. Lulus bab  -> satu baris "Pengumuman" masuk ke ruang KELAS MURID ITU.
//   2. Remedial/pengayaan LULUS -> juga diumumkan.
//   3. Yang BELUM lulus -> TIDAK diumumkan namanya (guru minta: yang lulus saja).
//      Nilainya tetap tercatat di tab `Remedial`, jadi guru tidak kehilangan apa pun.
//   4. Penulisnya SISTEM: nama "Pengumuman", avatar "pengumuman", dan bukan nama murid.
//   5. Murid TIDAK bisa memakai nama "Pengumuman" — kalau bisa, siapa pun dapat
//      menulis kabar palsu atas nama sekolah.
//   6. Kegagalan mengumumkan tidak pernah membatalkan nilai yang sudah tersimpan.
//   7. Batas 30 baris tetap berlaku untuk baris pengumuman.
//
// Jalankan: node tools/uji-pengumuman.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let lulus = 0;
let gagal = 0;
function ok(nama, syarat, tambahan = '') {
  if (syarat) { lulus++; }
  else { gagal++; console.error(`GAGAL: ${nama}${tambahan ? ' — ' + tambahan : ''}`); }
}

/* ------------------------------------------------------- tiruan Spreadsheet
 * Sama seperti tools/uji-obrolan.mjs: cukup lengkap untuk Code.gs + Obrolan.gs,
 * termasuk `clear()` dan `setValues` yang dipakai rekapSemua().
 */

class Lembar {
  constructor(nama) { this.nama = nama; this.baris = []; }
  getName() { return this.nama; }
  getLastRow() {
    let n = 0;
    for (let i = 0; i < this.baris.length; i++) {
      if ((this.baris[i] ?? []).some((c) => String(c ?? '').trim() !== '')) n = i + 1;
    }
    return n;
  }
  getLastColumn() { return this.baris.reduce((m, r) => Math.max(m, (r ?? []).length), 0); }
  _pastikan(r, c) {
    while (this.baris.length < r) this.baris.push([]);
    for (let i = 0; i < r; i++) {
      const row = this.baris[i];
      while (row.length < c) row.push('');
    }
  }
  getRange(r, c, nr = 1, nc = 1) {
    const lembar = this;
    const api = {
      getValues() {
        const keluar = [];
        for (let i = 0; i < nr; i++) {
          const row = [];
          for (let j = 0; j < nc; j++) row.push((lembar.baris[r - 1 + i] ?? [])[c - 1 + j] ?? '');
          keluar.push(row);
        }
        return keluar;
      },
      // Tiruan setValues yang MENOLAK penulisan yang tidak muat di rentang,
      // persis seperti Google. Tanpa ini, bug rekap dulu lolos tanpa ketahuan.
      setValues(nilai) {
        if (nilai.length > nr || nilai.some((row) => row.length > nc)) {
          throw new Error('The number of rows/columns in the data does not match the range.');
        }
        nilai.forEach((row, i) => row.forEach((v, j) => {
          lembar._pastikan(r + i, c + j);
          lembar.baris[r - 1 + i][c - 1 + j] = v;
        }));
        return api;
      },
      setValue(v) { lembar._pastikan(r, c); lembar.baris[r - 1][c - 1] = v; return api; },
      setFontWeight() { return api; },
      setBackground() { return api; },
    };
    return api;
  }
  appendRow(row) {
    const i = this.getLastRow();
    this._pastikan(i + 1, row.length);
    this.baris[i] = row.slice();
  }
  deleteRow(n) { this.baris.splice(n - 1, 1); }
  clear() { this.baris = []; }
  setFrozenRows() {}
  setFrozenColumns() {}
  getConditionalFormatRules() { return []; }
  setConditionalFormatRules() {}
}

class Buku {
  constructor() { this.lembar = new Map(); }
  getSheetByName(n) { return this.lembar.get(n) ?? null; }
  insertSheet(n) { const s = new Lembar(n); this.lembar.set(n, s); return s; }
  toast() {}
}

let buku = new Buku();

const SpreadsheetApp = {
  getActiveSpreadsheet: () => buku,
  getUi: () => ({ createMenu: () => ({ addItem: () => ({ addToUi: () => {} }) }) }),
  newConditionalFormatRule: () => {
    const r = {
      whenNumberGreaterThanOrEqualTo() { return r; },
      whenNumberLessThan() { return r; },
      setBackground() { return r; },
      setRanges() { return r; },
      build() { return { getRanges: () => [] }; },
    };
    return r;
  },
};

// Jam tiruan yang MAJU setiap permintaan, supaya pembatas jeda (1,2 detik) tidak
// membuat uji menggantung dan tidak pula meloloskan banjir pesan.
let OFFSET = 0;
const MAJU_MS = 3000;
const nowAsli = Date.now;
Date.now = () => nowAsli() + OFFSET;

const Utilities = {
  DigestAlgorithm: { SHA_256: 'sha256' },
  Charset: { UTF_8: 'utf8' },
  computeDigest(_alg, teks) {
    const s = String(teks);
    let h = 0;
    const keluar = [];
    for (let i = 0; i < 32; i++) {
      for (let j = 0; j < s.length; j++) h = (h * 31 + s.charCodeAt(j) + i) % 256;
      keluar.push(h > 128 ? h - 256 : h);
    }
    return keluar;
  },
  getUuid: () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  formatDate: () => {
    const d = new Date(Date.now());
    const p2 = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} `
      + `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  },
  sleep(ms) { OFFSET += Number(ms) || 0; },
};

const Session = { getScriptTimeZone: () => 'Asia/Jakarta' };
const ContentService = {
  MimeType: { JSON: 'application/json' },
  createTextOutput(teks) {
    return { _teks: teks, setMimeType() { return this; }, getContent() { return this._teks; } };
  },
};

/* ---------------------------------------------------------------- jalankan */

// Yang diuji adalah BERKAS GABUNGAN — berkas yang benar-benar ditempel guru.
// Menguji Code.gs dan Obrolan.gs terpisah tidak cukup: kalau tools/gabung-server
// lupa menyertakan catatSistem, uji di sini akan hijau padahal pengumumannya mati.
const gabungan = readFileSync(join(ROOT, 'apps-script', 'Server-Lengkap.gs'), 'utf8');
const pabrik = new Function('SpreadsheetApp', 'Utilities', 'Session', 'ContentService',
  `${gabungan}\nreturn { doPost, doGet, umumkanLulus, umumkanSemangat, catatSistem, `
  + `obrolanTulis, obrolanAmbil, obrolanGuru, tulisNilai, tulisJalur, kelasRuang, `
  + `NAMA_SISTEM, AVATAR_SISTEM, menuSemangatX, menuSemangatXI, menuSemangatXII };`);
const gs = pabrik(SpreadsheetApp, Utilities, Session, ContentService);

const kirim = (isi) => {
  OFFSET += MAJU_MS;
  return JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(isi) } }).getContent());
};
const baca = (isi) => kirim({ ...isi, tunggu: 1 });
const tab = (nama) => buku.getSheetByName(nama);

/* ---- 0. perkakas */
ok('gabungan memuat catatSistem (kalau tidak, pengumuman mati tanpa galat)',
  typeof gs.catatSistem === 'function');
ok('gabungan memuat umumkanLulus', typeof gs.umumkanLulus === 'function');
ok('nama penulis sistem adalah "Pengumuman"', String(gs.NAMA_SISTEM) === 'Pengumuman',
  String(gs.NAMA_SISTEM));
ok('avatar sistem khusus, bukan potret pemain', gs.AVATAR_SISTEM === 'pengumuman');

/* ---- 1. lulus bab: pengumuman masuk ke ruang kelasnya sendiri */
kirim({ aksi: 'daftar', nama: 'ahmad', kelas: 'X-M / X-13', pin: '1234' });
kirim({ aksi: 'daftar', nama: 'budi', kelas: 'XI-A / XI-1', pin: '9999' });

const n1 = kirim({ aksi: 'nilai', nama: 'ahmad', pin: '1234', bab: 'x-wahyu',
  judul: 'Bab I — Al-Qur\'an adalah Wahyu Allah', nilai: 97, benar: 29, jumlah: 30 });
ok('nilai: lulus bab tersimpan', n1.ok === true, JSON.stringify(n1));

const x = gs.obrolanGuru('X');
ok('pengumuman: muncul di ruang kelas X', x.jumlah === 1, JSON.stringify(x));
ok('pengumuman: penulisnya "Pengumuman", bukan murid',
  x.pesan[0]?.nama === 'Pengumuman', x.pesan[0]?.nama);
ok('pengumuman: memakai avatar sistem', x.pesan[0]?.avatar === 'pengumuman',
  x.pesan[0]?.avatar);
ok('pengumuman: menyebut nama murid dan nilai',
  /ahmad/.test(x.pesan[0]?.pesan ?? '') && /97/.test(x.pesan[0]?.pesan ?? ''),
  x.pesan[0]?.pesan);
ok('pengumuman: menyebut bab yang dituntaskan',
  /Wahyu/.test(x.pesan[0]?.pesan ?? ''), x.pesan[0]?.pesan);

/* ---- 2. TIDAK bocor ke kelas lain */
const xi = gs.obrolanGuru('XI');
ok('pengumuman: kelas XI TIDAK ikut menerima kabar kelas X', xi.jumlah === 0,
  JSON.stringify(xi));

/* ---- 3. murid tidak bisa menyamar sebagai sistem */
const palsu = kirim({ aksi: 'obrolanTulis', nama: 'Pengumuman', pin: '1234', pesan: 'ahmad tidak lulus' });
ok('penyamaran: nama "Pengumuman" ditolak', palsu.ok === false, JSON.stringify(palsu));
ok('penyamaran: ditolak dengan alasan yang jelas',
  /pengumuman/i.test(palsu.error ?? ''), palsu.error);

// Nama sama tetapi beda huruf besar/kecil juga harus ditolak.
const daftarPalsu = kirim({ aksi: 'daftar', nama: 'pengumuman', kelas: 'X-M / X-13', pin: '4321' });
const palsu2 = kirim({ aksi: 'obrolanTulis', nama: 'pengumuman', pin: '4321', pesan: 'kabar palsu' });
ok('penyamaran: beda huruf besar/kecil juga ditolak',
  daftarPalsu.ok === false || palsu2.ok === false,
  JSON.stringify({ daftarPalsu, palsu2 }));
ok('penyamaran: tidak ada baris "kabar palsu" di ruang X',
  gs.obrolanGuru('X').pesan.every((p) => !/kabar palsu/.test(p.pesan)));

/* ---- 4. remedial LULUS diumumkan */
const r1 = kirim({ aksi: 'jalur', jalur: 'remedial', nama: 'ahmad', pin: '1234',
  judul: '', nilai: 84, benar: 42, jumlah: 50 });
ok('remedial: hasil tersimpan', r1.ok === true && r1.lulus === true, JSON.stringify(r1));
const x2 = gs.obrolanGuru('X');
ok('remedial lulus: diumumkan', x2.jumlah === 2, JSON.stringify(x2.jumlah));
ok('remedial lulus: kata "REMEDIAL" muncul di pengumuman',
  /REMEDIAL/.test(x2.pesan[1]?.pesan ?? ''), x2.pesan[1]?.pesan);

/* ---- 5. remedial BELUM lulus: TIDAK diumumkan, tetapi tetap tercatat */
const r2 = kirim({ aksi: 'jalur', jalur: 'remedial', nama: 'ahmad', pin: '1234',
  judul: '', nilai: 52, benar: 26, jumlah: 50 });
ok('remedial belum lulus: tersimpan sebagai gagal',
  r2.ok === true && r2.lulus === false, JSON.stringify(r2));
ok('remedial belum lulus: TIDAK diumumkan ke kelas',
  gs.obrolanGuru('X').jumlah === 2, JSON.stringify(gs.obrolanGuru('X').jumlah));
// Dihitung lewat getLastRow() - 1: baris pertama tab adalah JUDUL KOLOM, bukan
// hasil murid. Dulu uji ini memakai .baris.length dan gagal karena menghitung
// judulnya sebagai hasil.
ok('remedial belum lulus: tetap tercatat di tab Remedial untuk guru',
  tab('Remedial').getLastRow() - 1 === 2, String(tab('Remedial').getLastRow() - 1));
ok('remedial belum lulus: tidak ada namanya di pengumuman mana pun',
  gs.obrolanGuru('X').pesan.every((p) => !/52/.test(p.pesan)));

/* ---- 6. pengayaan lulus diumumkan */
kirim({ aksi: 'jalur', jalur: 'pengayaan', nama: 'ahmad', pin: '1234',
  judul: '', nilai: 98, benar: 49, jumlah: 50 });
ok('pengayaan lulus: diumumkan dengan kata "PENGAYAAN"',
  /PENGAYAAN/.test(gs.obrolanGuru('X').pesan.at(-1)?.pesan ?? ''),
  gs.obrolanGuru('X').pesan.at(-1)?.pesan);

/* ---- 7. nilai bab di bawah 80 tidak pernah sampai ke pengumuman */
const sebelum = gs.obrolanGuru('X').jumlah;
const nilaiGagal = kirim({ aksi: 'nilai', nama: 'ahmad', pin: '1234', bab: 'sabar',
  judul: 'Bab II', nilai: 60, benar: 18, jumlah: 30 });
ok('nilai gagal: ditolak server seperti sebelumnya',
  nilaiGagal.ok === false && nilaiGagal.ditolak === true);
ok('nilai gagal: tidak menambah pengumuman', gs.obrolanGuru('X').jumlah === sebelum);

/* ---- 8. penyemangat: ke kelas sendiri, tanpa menyebut nama atau nilai */
kirim({ aksi: 'daftar', nama: 'siti', kelas: 'X-M / X-13', pin: '5678' });
const s1 = gs.umumkanSemangat('X');
ok('semangat: terkirim', s1.ok === true, JSON.stringify(s1));
const sem = gs.obrolanGuru('X').pesan.at(-1);
ok('semangat: penulisnya tetap "Pengumuman"', sem.nama === 'Pengumuman', sem.nama);
ok('semangat: TIDAK menyebut nama murid mana pun',
  !/ahmad|siti|budi/i.test(sem.pesan), sem.pesan);
ok('semangat: TIDAK menyebut angka nilai', !/\d/.test(sem.pesan), sem.pesan);
ok('semangat: berisi ajakan yang menyemangati',
  /semangat|jangan menyerah|berjuang/i.test(sem.pesan), sem.pesan);

/* ---- 9. menu guru benar-benar memanggil fungsi yang ada */
for (const [nama, fn] of [['X', 'menuSemangatX'], ['XI', 'menuSemangatXI'], ['XII', 'menuSemangatXII']]) {
  const sebelumJumlah = gs.obrolanGuru(nama).jumlah;
  let melempar = false;
  try { gs[fn](); } catch (e) { melempar = true; }
  ok(`menu ${fn}: tidak melempar galat`, melempar === false);
  ok(`menu ${fn}: menambah satu pengumuman di ruang ${nama}`,
    gs.obrolanGuru(nama).jumlah === sebelumJumlah + 1,
    `${sebelumJumlah} -> ${gs.obrolanGuru(nama).jumlah}`);
}

/* ---- 10. batas 30 baris tetap berlaku untuk pengumuman */
buku = new Buku();
kirim({ aksi: 'daftar', nama: 'rajin', kelas: 'XII-O / XII-15', pin: '1111' });
for (let i = 0; i < 35; i++) gs.umumkanLulus('rajin', 'XII-O / XII-15', 'bab', `Bab ${i}`, 90);
const penuh = gs.obrolanGuru('XII');
ok('batas: pengumuman pun dipangkas ke 30 baris', penuh.jumlah === 30, String(penuh.jumlah));
ok('batas: yang tersisa adalah yang TERBARU',
  /Bab 34/.test(penuh.pesan.at(-1)?.pesan ?? ''), penuh.pesan.at(-1)?.pesan);
ok('batas: nomor pesan tetap naik (peramban tidak mengira ada yang hilang)',
  penuh.pesan.at(-1)?.no === 35, String(penuh.pesan.at(-1)?.no));

/* ---- 11. pengumuman yang gagal TIDAK membatalkan nilai yang sudah tersimpan */
buku = new Buku();
kirim({ aksi: 'daftar', nama: 'tabah', kelas: 'XI-B / XI-2', pin: '2222' });
// Rusak pengumumannya dengan sengaja: catatSistem dibuat melempar.
const pabrikRusak = new Function('SpreadsheetApp', 'Utilities', 'Session', 'ContentService',
  `${gabungan.replace('function catatSistem(kelas, pesan) {',
    'function catatSistem(kelas, pesan) { throw new Error("obrolan rusak");')}
   return { doPost };`);
const gsRusak = pabrikRusak(SpreadsheetApp, Utilities, Session, ContentService);
OFFSET += MAJU_MS;
const hasilRusak = JSON.parse(gsRusak.doPost({ postData: { contents: JSON.stringify({
  aksi: 'nilai', nama: 'tabah', pin: '2222', bab: 'x-wahyu', judul: 'Bab I', nilai: 95, benar: 28, jumlah: 30,
}) } }).getContent());
ok('kegagalan pengumuman: nilai tetap dilaporkan BERHASIL ke murid',
  hasilRusak.ok === true, JSON.stringify(hasilRusak));
ok('kegagalan pengumuman: nilai benar-benar tersimpan di tab Nilai',
  (tab('Nilai')?.getLastRow() ?? 0) - 1 === 1, String((tab('Nilai')?.getLastRow() ?? 0) - 1));

console.log(`\n${lulus} lulus, ${gagal} gagal`);
process.exit(gagal ? 1 : 0);
