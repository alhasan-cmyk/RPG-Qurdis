/**
 * =============================================================================
 * SERVER LEMBAH ILMU — SATU BERKAS, SIAP TEMPEL
 * =============================================================================
 *
 * CARA PAKAI (cukup sekali, sekitar 3 menit):
 *
 *   1. Buka spreadsheet guru:
 *      https://docs.google.com/spreadsheets/d/1PS2l3B1E24ysgCmeVUFMCEBndsTwd-eiLiijdn0688Q/edit
 *   2. Menu:  Extensions  ->  Apps Script
 *   3. Di kiri ada file bernama  Code.gs . Klik file itu.
 *   4. SELECT ALL isi kotak kanan (Ctrl+A), lalu HAPUS.
 *   5. Tempel SELURUH isi berkas ini (apps-script/Server-Lengkap.gs).
 *   6. Tekan ikon SIMPAN (disket) atau Ctrl+S.
 *   7. Kanan atas:  Deploy  ->  Manage deployments
 *      ->  ikon PENSIL (Edit)  ->  Version:  New version  ->  Deploy.
 *      (Kalau belum pernah deploy sama sekali: Deploy -> New deployment ->
 *       pilih "Web app", Execute as: Me, Who has access: Anyone.)
 *   8. Buka lagi permainan. Panel obrolan tidak lagi menulis
 *      "belum dipasang".
 *
 * CARA MEMASTIKAN TIDAK ADA YANG TERPOTONG
 *   Berkas ini 822 baris. Setelah menempel, tekan Ctrl+End di editor: kursor
 *   harus berhenti di fungsi TERAKHIR bernama obrolanGuru. Lalu Ctrl+F dan
 *   cari catatSistem — kalau tidak ketemu, bagian obrolan tidak ikut
 *   tersimpan, dan panel obrolan akan tetap berkata "belum dipasang"
 *   walaupun nilai dan rekap sudah jalan normal.
 *
 * PENTING: langkah 7 tidak boleh dilewati. Tanpa "New version", URL /exec
 * masih menjalankan kode LAMA, dan obrolan maupun nilai akan gagal.
 *
 * Berkas ini adalah GABUNGAN dari:
 *   - apps-script/Code.gs     (akun, nilai, remedial, rekap)
 *   - apps-script/Obrolan.gs  (obrolan kelas 30 baris)
 * Keduanya masih ada terpisah di repo; yang ini hanya versi sekali-tempel.
 * Kalau salah satu diubah, jalankan `node tools/gabung-server.mjs` untuk
 * membuat ulang berkas ini — jangan disunting tangan, isinya akan tertimpa.
 *
 * =============================================================================
 */

var TAB_AKUN = 'Akun';
var TAB_NILAI = 'Nilai';
var TAB_REMEDIAL = 'Remedial';
var TAB_REKAP = 'Rekap';
var BATAS_LULUS = 80;          // sama dengan BATAS_LULUS di src/core/nilai-api.js
var LEMBAR_REKAP = 'Rekap Nilai';   // lembar nilai berjejer (satu per kelas)

/* ------------------------------------------------------------------ masuk */

function doPost(e) {
  var out = { ok: false };
  try {
    var isi = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var aksi = String(isi.aksi || '');
    if (aksi === 'daftar') out = daftar(isi);
    else if (aksi === 'masuk') out = masuk(isi);
    else if (aksi === 'nilai') out = tulisNilai(isi);
    else if (aksi === 'jalur') out = tulisJalur(isi);
    else if (aksi === 'rekap') out = { ok: true, dibuat: rekapSemua() };
    else if (aksi === 'obrolan') out = typeof obrolanAmbil === 'function'
      ? obrolanAmbil(isi) : { ok: false, tanpaObrolan: true, error: 'Berkas Obrolan.gs belum dipasang di Apps Script.' };
    else if (aksi === 'obrolanTulis') out = typeof obrolanTulis === 'function'
      ? obrolanTulis(isi) : { ok: false, tanpaObrolan: true, error: 'Berkas Obrolan.gs belum dipasang di Apps Script.' };
    else out = { ok: false, error: 'Aksi tidak dikenal: ' + aksi };
  } catch (err) {
    out = { ok: false, error: 'Server gagal: ' + (err && err.message ? err.message : err) };
  }
  return ContentService
    .createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Jalan pintas untuk guru: buka URL /exec (atau /exec?aksi=rekap) di peramban. */
function doGet(e) {
  var aksi = String((e && e.parameter && e.parameter.aksi) || '');
  var out;
  if (aksi === 'rekap') {
    try { out = { ok: true, murid: rekapSemua(), waktu: now() }; }
    catch (err) { out = { ok: false, error: String(err && err.message ? err.message : err) }; }
  } else if (aksi === 'obrolan') {
    // Guru menengok obrolan satu kelas tanpa membuka spreadsheet. Hanya baca.
    try { out = typeof obrolanGuru === 'function'
      ? obrolanGuru(e && e.parameter && e.parameter.kelas)
      : { ok: false, error: 'Berkas Obrolan.gs belum dipasang.' }; }
    catch (err) { out = { ok: false, error: String(err && err.message ? err.message : err) }; }
  } else {
    out = { ok: true, pesan: 'Server Lembah Ilmu hidup. Tambahkan ?aksi=rekap untuk menyegarkan rekap, atau ?aksi=obrolan&kelas=X untuk membaca obrolan satu kelas.', waktu: now() };
  }
  return ContentService
    .createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

/* -------------------------------------------------------------- perkakas */

function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }

function now() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
}

/** Lembar dengan nama tertentu; dibuat (beserta judul kolomnya) kalau belum ada. */
function lembar(nama, judul) {
  var buku = ss();
  var s = buku.getSheetByName(nama);
  if (!s) {
    s = buku.insertSheet(nama);
    if (judul && judul.length) {
      s.getRange(1, 1, 1, judul.length).setValues([judul]).setFontWeight('bold');
      s.setFrozenRows(1);
    }
  }
  return s;
}

function sha256(teks) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, teks, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join('');
}

function garamBaru() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function samaPersis(a, b) { return String(a) === String(b); }

/** Baris pertama pada kolom A yang isinya `nama`, atau 0. */
function cariAkun(nama) {
  var s = lembar(TAB_AKUN, ['Nama', 'Kelas', 'PIN (hash)', 'Garam', 'Dibuat', 'Terakhir masuk', 'Catatan']);
  var isi = s.getRange(1, 1, Math.max(1, s.getLastRow()), 1).getValues();
  for (var i = 1; i < isi.length; i++) {
    if (samaPersis(isi[i][0], nama)) return i + 1;
  }
  return 0;
}

/* ------------------------------------------------------------------ akun */

function daftar(isi) {
  var nama = String(isi.nama || '').trim();
  var kelas = String(isi.kelas || '').trim();
  var pin = String(isi.pin || '').trim();
  if (!nama) return { ok: false, error: 'Nama kosong.' };
  if (!pin) return { ok: false, error: 'PIN kosong.' };

  var s = lembar(TAB_AKUN, ['Nama', 'Kelas', 'PIN (hash)', 'Garam', 'Dibuat', 'Terakhir masuk', 'Catatan']);
  var baris = cariAkun(nama);
  if (baris) {
    // Nama sudah terdaftar: jangan menimpa PIN murid lain. Permainan akan
    // mencoba masuk dengan PIN yang diketik, dan PIN yang salah ditolak.
    return { ok: false, sudahAda: true, error: 'Nama sudah terdaftar.' };
  }
  var garam = garamBaru();
  s.appendRow([nama, kelas, sha256(garam + pin), garam, now(), now(), '']);
  return { ok: true, nama: nama, kelas: kelas };
}

function masuk(isi) {
  var nama = String(isi.nama || '').trim();
  var pin = String(isi.pin || '').trim();
  var s = lembar(TAB_AKUN, ['Nama', 'Kelas', 'PIN (hash)', 'Garam', 'Dibuat', 'Terakhir masuk', 'Catatan']);
  var baris = cariAkun(nama);
  if (!baris) return { ok: false, error: 'Nama belum terdaftar.' };
  var isiBaris = s.getRange(baris, 1, 1, 6).getValues()[0];
  if (!samaPersis(isiBaris[2], sha256(isiBaris[3] + pin))) {
    return { ok: false, error: 'PIN tidak cocok.' };
  }
  s.getRange(baris, 6).setValue(now());
  return { ok: true, nama: nama, kelas: isiBaris[1] };
}

/* ------------------------------------------------------- nilai per bab */

/**
 * Satu baris = satu ujian bab. Baris baru DITAMBAH (bukan ditimpa) supaya
 * riwayat percobaan utuh; yang lebih rendah dari yang sudah tercatat ditandai
 * "diperbaiki (nilai lebih tinggi)" dan tidak menurunkan nilai murid.
 */
function tulisNilai(isi) {
  var nama = String(isi.nama || '').trim();
  var pin = String(isi.pin || '').trim();
  var akun = cekPin(nama, pin);
  if (!akun.ok) return akun;

  var nilai = Number(isi.nilai) || 0;
  // Aturan sekolah: nilai bab di bawah 80% tidak dicatat. Dijaga di sini juga,
  // bukan hanya di peramban, supaya tidak bisa dilangkahi dari konsol.
  if (nilai < BATAS_LULUS) return { ok: false, ditolak: true, error: 'Nilai di bawah ' + BATAS_LULUS + '%.' };

  var s = lembar(TAB_NILAI, ['Nama', 'Kelas', 'Bab', 'Judul bab', 'Nilai', 'Benar', 'Jumlah soal', 'Waktu kirim', 'Keterangan']);
  var bab = String(isi.bab || '');
  var ket = 'lulus';

  // Nilai terbaik dipertahankan: kalau sudah ada yang lebih tinggi, baris ini
  // tetap ditulis sebagai riwayat tetapi diberi keterangan.
  var terbaik = terbaikUntuk(s, nama, bab);
  if (terbaik !== null && nilai < terbaik) ket = 'diulang (nilai terbaik tetap ' + terbaik + ')';
  else if (terbaik !== null && nilai > terbaik) ket = 'diperbaiki (nilai lebih tinggi)';

  s.appendRow([nama, akun.kelas, bab, String(isi.judul || ''), nilai,
    Number(isi.benar) || 0, Number(isi.jumlah) || 0, now(), ket]);
  // Rekap disegarkan otomatis. Dibungkus try: rekap yang gagal tidak boleh
  // membuat nilai yang sudah tersimpan dilaporkan gagal ke murid.
  try { rekapSemua(); } catch (err) {}
  // Kabar baik ke ruang chat kelasnya sendiri. Hanya untuk nilai yang benar-benar
  // LULUS — nilai di bawah batas sudah ditolak lebih atas — dan hanya untuk bab,
  // bukan remedial (itu urusan `tulisJalur`). Kegagalan mengumumkan tidak boleh
  // menggagalkan nilai yang sudah tercatat, jadi dibungkus try.
  try { umumkanLulus(nama, akun.kelas, 'bab', String(isi.judul || ''), nilai); } catch (err) {}
  return { ok: true, nilai: nilai, keterangan: ket };
}

function cekPin(nama, pin) {
  if (!nama || !pin) return { ok: false, error: 'Nama/PIN kosong.' };
  var s = lembar(TAB_AKUN, ['Nama', 'Kelas', 'PIN (hash)', 'Garam', 'Dibuat', 'Terakhir masuk', 'Catatan']);
  var baris = cariAkun(nama);
  if (!baris) return { ok: false, error: 'Nama belum terdaftar.' };
  var isiBaris = s.getRange(baris, 1, 1, 6).getValues()[0];
  if (!samaPersis(isiBaris[2], sha256(isiBaris[3] + pin))) return { ok: false, error: 'PIN tidak cocok.' };
  return { ok: true, nama: nama, kelas: isiBaris[1] };
}

/** Nilai tertinggi yang sudah tercatat untuk (nama, bab), atau null. */
function terbaikUntuk(s, nama, bab) {
  var akhir = s.getLastRow();
  if (akhir < 2) return null;
  var isi = s.getRange(2, 1, akhir - 1, 5).getValues();
  var terbaik = null;
  for (var i = 0; i < isi.length; i++) {
    if (samaPersis(isi[i][0], nama) && samaPersis(isi[i][2], bab)) {
      var n = Number(isi[i][4]) || 0;
      if (terbaik === null || n > terbaik) terbaik = n;
    }
  }
  return terbaik;
}

/* ------------------------------------------- remedial & pengayaan Tasoro */

/**
 * Satu baris = satu percobaan remedial/pengayaan.
 *
 * Bedanya dengan `Nilai` sengaja dibuat jelas:
 *   - yang GAGAL pun ditulis (itulah gunanya remedial bagi guru);
 *   - tabnya sendiri, jadi tidak pernah tercampur nilai sekolah;
 *   - rincian per bab ikut ditulis sebagai teks di kolom terakhir, karena
 *     guru perlu tahu bab mana yang merah tanpa membuka permainan murid.
 */
function tulisJalur(isi) {
  var nama = String(isi.nama || '').trim();
  var pin = String(isi.pin || '').trim();
  var akun = cekPin(nama, pin);
  if (!akun.ok) return akun;

  var jalur = String(isi.jalur || '');
  if (jalur !== 'remedial' && jalur !== 'pengayaan') {
    return { ok: false, error: 'Jalur tidak dikenal: ' + jalur };
  }

  var s = lembar(TAB_REMEDIAL, ['Nama', 'Kelas', 'Jalur', 'Nilai', 'Benar', 'Jumlah soal',
    'Lulus', 'Rincian per bab', 'Waktu kirim']);
  var nilai = Number(isi.nilai) || 0;
  var benar = Number(isi.benar) || 0;
  var jumlah = Number(isi.jumlah) || 0;
  var lulus = nilai >= BATAS_LULUS;

  s.appendRow([nama, akun.kelas, jalur, nilai, benar, jumlah,
    lulus ? 'LULUS' : 'belum lulus', rincianTeks(isi.perBab), now()]);
  try { rekapSemua(); } catch (err) {}
  // Hanya yang LULUS yang diumumkan. Yang belum lulus tetap tercatat di tab
  // `Remedial` (guru perlu tahu), tetapi TIDAK disiarkan ke teman sekelas:
  // kegagalan remedial adalah hal yang paling tidak pantas dibuka di depan
  // kelas, dan murid yang belum lulus justru sedang butuh semangat, bukan
  // papan pengumuman.
  if (lulus) { try { umumkanLulus(nama, akun.kelas, jalur, '', nilai); } catch (err) {} }
  return { ok: true, jalur: jalur, nilai: nilai, lulus: lulus };
}

/**
 * Susun dan kirim kabar kelulusan ke ruang chat kelas murid itu sendiri.
 *
 * ATURAN YANG DIPEGANG DI SINI
 *   1. Hanya ke KELAS MURID ITU. Murid kelas X tidak perlu — dan tidak berhak —
 *      menerima kabar tentang murid kelas XII.
 *   2. Yang bicara SISTEM, bukan guru dan bukan murid lain. Nama penulisnya
 *      `NAMA_SISTEM` di Obrolan.gs, dan murid tidak bisa memakainya.
 *   3. Hanya kabar BAIK yang disiarkan. Pemanggil (`tulisNilai`, `tulisJalur`)
 *      sudah menyaring: nilai bab di bawah 80 tidak pernah sampai ke sini, dan
 *      remedial hanya diumumkan kalau lulus.
 *
 * KENAPA ADA TEKS PENYEMANGAT
 *   Guru memintanya. Murid yang belum lulus tidak diumumkan namanya, tetapi
 *   kelasnya tetap punya kesempatan mendapat satu kalimat penyemangat. Tanpa
 *   ini, chat hanya pernah berisi kabar baik, dan murid yang berjuang merasa
 *   satu-satunya yang tertinggal.
 */
function umumkanLulus(nama, kelasPanjang, jenis, judul, nilai) {
  var kelas = kelasRuang(kelasPanjang);
  if (!kelas) return { ok: false, error: 'Kelas tidak jelas.' };

  var angka = Number(nilai) || 0;
  var pelaku = String(nama || '').trim();
  var pesan;

  if (jenis === 'bab') {
    var judulBersih = String(judul || '').trim() || 'satu bab';
    pesan = pelaku + ' baru saja menuntaskan ' + judulBersih
      + ' dengan nilai ' + angka + '. Barakallahu fiik!';
  } else if (jenis === 'remedial') {
    pesan = pelaku + ' sudah menuntaskan REMEDIAL dengan nilai ' + angka
      + '. Alhamdulillah, terus ya!';
  } else {
    pesan = pelaku + ' sudah menuntaskan PENGAYAAN dengan nilai ' + angka
      + '. Masya Allah, hebat!';
  }

  return catatSistem(kelas, pesan);
}

/**
 * Satu kalimat penyemangat untuk murid yang BELUM lulus.
 *
 * Sengaja TIDAK menyebut nama dan TIDAK menyebut nilai. Kalimat ini ditujukan
 * ke kelas, bukan ke orangnya: yang butuh semangat boleh mengambilnya, dan yang
 * sudah lulus tidak perlu tahu siapa yang tertinggal.
 *
 * Belum dipanggil otomatis di mana pun. Guru memintanya "kalau tidak lulus
 * pengumumannya bagaimana" — jadi disiapkan sebagai perintah:
 * `umumkanSemangat('X')` dari editor Apps Script, atau tombol di menu
 * "Lembah Ilmu" untuk satu tingkat sekaligus.
 */
function umumkanSemangat(kelasPanjang) {
  var kelas = kelasRuang(kelasPanjang);
  if (!kelas) return { ok: false, error: 'Kelas tidak jelas.' };
  var pesan = 'Yang masih berjuang, jangan menyerah. Ulangi pelan-pelan — '
    + 'setiap kali mencoba, kamu sedang belajar. Semangat!';
  return catatSistem(kelas, pesan);
}

/** { 'x-wahyu': [9,10] } -> "x-wahyu 9/10 · x-nuzul 8/10". */
function rincianTeks(perBab) {
  if (!perBab) return '';
  var bagian = [];
  for (var id in perBab) {
    if (!Object.prototype.hasOwnProperty.call(perBab, id)) continue;
    var v = perBab[id] || [0, 0];
    bagian.push(id + ' ' + v[0] + '/' + v[1]);
  }
  return bagian.join(' · ');
}

/* ------------------------------------------------- rekap nilai berjejer */

/**
 * Lembar `Rekap Nilai`: SATU BARIS PER MURID, satu KOLOM PER UJIAN, sehingga
 * nilai berjejer ke samping seperti yang diminta guru ("ahmad 90 90 90 87 80").
 *
 * Sumbernya tiga tab lain, dibaca ulang setiap kali dipanggil — jadi rekap
 * tidak pernah basi. Baris pertama dibekukan (nama + kelas tetap terlihat saat
 * menggeser ke kanan), dan nilai yang lulus diwarnai hijau supaya yang belum
 * tuntas langsung terlihat.
 *
 * Dipanggil: (a) otomatis setiap kali ada nilai/jalur baru masuk, dan
 *            (b) manual lewat menu "Lembah Ilmu -> Segarkan Rekap"
 *                atau dengan membuka URL /exec?aksi=rekap.
 */
function rekapSemua() {
  var buku = ss();
  var s = buku.getSheetByName(LEMBAR_REKAP) || buku.insertSheet(LEMBAR_REKAP);

  var akun = bacaAkun();
  var ujian = bacaNilaiPerBab();          // [{ nama, bab, judul, nilai }]
  var jalur = bacaJalur();                // [{ nama, jalur, nilai }]
  if (!akun.length) return 0;

  // ---- kolom: satu per bab (urut kurikulum), lalu remedial & pengayaan
  var urutBab = kolomBab(ujian);
  var judulKolom = ['Nama', 'Kelas'];
  var nilaiTerbaik = {};                  // nama|kolom -> nilai tertinggi
  urutBab.forEach(function (b) {
    judulKolom.push(b.judul);
    ujian.forEach(function (u) {
      if (u.bab !== b.id) return;
      var k = u.nama + '|' + b.id;
      if (!(k in nilaiTerbaik) || u.nilai > nilaiTerbaik[k]) nilaiTerbaik[k] = u.nilai;
    });
  });
  var kolomJalur = [
    { id: 'remedial', judul: 'Remedial (dari 50)' },
    { id: 'pengayaan', judul: 'Pengayaan (dari 50)' },
  ];
  kolomJalur.forEach(function (j) {
    judulKolom.push(j.judul);
    jalur.forEach(function (x) {
      if (x.jalur !== j.id) return;
      var k = x.nama + '|' + j.id;
      if (!(k in nilaiTerbaik) || x.nilai > nilaiTerbaik[k]) nilaiTerbaik[k] = x.nilai;
    });
  });

  // ---- isi: satu baris per murid, nilai berjejer ke samping
  var baris = [judulKolom];
  akun.forEach(function (a) {
    var r = [a.nama, a.kelas];
    urutBab.forEach(function (b) {
      var k = a.nama + '|' + b.id;
      r.push(k in nilaiTerbaik ? nilaiTerbaik[k] : '');
    });
    kolomJalur.forEach(function (j) {
      var k = a.nama + '|' + j.id;
      r.push(k in nilaiTerbaik ? nilaiTerbaik[k] : '');
    });
    baris.push(r);
  });

  // Tulis ulang dari kiri atas. Lembar ini murni hasil hitungan, jadi aman
  // dikosongkan setiap kali; tidak ada yang diketik manual di sini.
  //
  // Rentangnya memakai lebar JUDUL, bukan lebar `baris[1]`. Baris murid tanpa
  // nilai bisa lebih pendek dari judul, dan setValues membuang SELURUH
  // penulisan kalau bentuknya tidak muat di rentang. Dulu hal itu bisa membuat
  // judul kolom bergeser satu kolom dan nilai remedial jatuh ke kolom pengayaan
  // — tanpa satu pun galat yang terlihat oleh murid.
  s.clear();
  var lebar = 0;
  for (var i2 = 0; i2 < baris.length; i2++) lebar = Math.max(lebar, baris[i2].length);
  var isiRekap = baris.map(function (r) {
    var salinan = r.slice();
    while (salinan.length < lebar) salinan.push('');
    return salinan;
  });
  s.getRange(1, 1, isiRekap.length, lebar).setValues(isiRekap);
  s.getRange(1, 1, 1, judulKolom.length).setFontWeight('bold').setBackground('#e8efe4');
  s.setFrozenRows(1);
  s.setFrozenColumns(2);

  // Warna: hijau = tuntas (>= 80), merah muda = belum.
  // `getRange` menolak jumlah baris 0, jadi lembar yang baru berisi judul
  // (mis. belum ada satu nilai pun) dilewati saja.
  if (baris.length > 1 && judulKolom.length > 2) {
    var data = s.getRange(2, 3, baris.length - 1, judulKolom.length - 2);
    var aturan = SpreadsheetApp.newConditionalFormatRule()
      .whenNumberGreaterThanOrEqualTo(BATAS_LULUS)
      .setBackground('#d9ead3')
      .setRanges([data])
      .build();
    var aturan2 = SpreadsheetApp.newConditionalFormatRule()
      .whenNumberLessThan(BATAS_LULUS)
      .setBackground('#fce5cd')
      .setRanges([data])
      .build();
    var lama = s.getConditionalFormatRules();
    s.setConditionalFormatRules([aturan, aturan2].concat(lama.filter(function (r) {
      // Buang aturan lama pada rentang yang sama supaya tidak menumpuk.
      var g = r.getRanges()[0];
      return !(g && g.getSheet().getName() === s.getName());
    })));
  }
  return baris.length - 1;
}

function bacaAkun() {
  var s = lembar(TAB_AKUN, ['Nama', 'Kelas']);
  var akhir = s.getLastRow();
  if (akhir < 2) return [];
  return s.getRange(2, 1, akhir - 1, 2).getValues()
    .filter(function (r) { return String(r[0]).trim() !== ''; })
    .map(function (r) { return { nama: String(r[0]).trim(), kelas: String(r[1] || '').trim() }; });
}

function bacaNilaiPerBab() {
  var s = ss().getSheetByName(TAB_NILAI);
  if (!s || s.getLastRow() < 2) return [];
  return s.getRange(2, 1, s.getLastRow() - 1, 5).getValues()
    .filter(function (r) { return String(r[0]).trim() !== ''; })
    .map(function (r) {
      return { nama: String(r[0]).trim(), bab: String(r[2] || '').trim(),
               judul: String(r[3] || '').trim(), nilai: Number(r[4]) || 0 };
    });
}

function bacaJalur() {
  var s = ss().getSheetByName(TAB_REMEDIAL);
  if (!s || s.getLastRow() < 2) return [];
  return s.getRange(2, 1, s.getLastRow() - 1, 4).getValues()
    .filter(function (r) { return String(r[0]).trim() !== ''; })
    .map(function (r) {
      return { nama: String(r[0]).trim(), jalur: String(r[2] || '').trim(), nilai: Number(r[3]) || 0 };
    });
}

/**
 * Urutan kolom bab: mengikuti urutan kemunculan pertama di tab `Nilai`, yang
 * ditulis game sesuai urutan kurikulum (bab I dulu, lalu II, dst).
 */
function kolomBab(ujian) {
  var keluar = [];
  var sudah = {};
  ujian.forEach(function (u) {
    if (sudah[u.bab]) return;
    sudah[u.bab] = true;
    keluar.push({ id: u.bab, judul: u.judul || u.bab });
  });
  return keluar;
}

/* ------------------------------------------------------------ menu guru */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Lembah Ilmu')
    .addItem('Segarkan Rekap', 'menuRekap')
    .addItem('Pasang judul kolom Remedial', 'siapkanRemedial')
    .addItem('Kirim penyemangat ke kelas X', 'menuSemangatX')
    .addItem('Kirim penyemangat ke kelas XI', 'menuSemangatXI')
    .addItem('Kirim penyemangat ke kelas XII', 'menuSemangatXII')
    .addToUi();
}

/* Menu penyemangat.
 *
 * Satu tingkat per baris, bukan satu jendela isian: menu Apps Script tidak
 * nyaman dipakai mengetik, dan guru hanya perlu tiga pilihan yang selalu sama.
 * Hasilnya ditampilkan lewat toast supaya jelas apakah pengumumannya terkirim.
 */
function kirimSemangat(kelas) {
  var r;
  try { r = umumkanSemangat(kelas); } catch (err) { r = { ok: false, error: String(err) }; }
  var pesan = r.ok
    ? 'Penyemangat terkirim ke ruang kelas ' + kelas + '.'
    : 'Gagal mengirim: ' + (r.error || 'sebab tidak diketahui');
  SpreadsheetApp.getActiveSpreadsheet().toast(pesan, 'Lembah Ilmu', 5);
}

function menuSemangatX() { kirimSemangat('X'); }
function menuSemangatXI() { kirimSemangat('XI'); }
function menuSemangatXII() { kirimSemangat('XII'); }

function menuRekap() {
  var n = rekapSemua();
  SpreadsheetApp.getActiveSpreadsheet().toast(n + ' murid ditulis ke lembar "' + LEMBAR_REKAP + '".', 'Rekap', 5);
}

function siapkanRemedial() {
  lembar(TAB_REMEDIAL, ['Nama', 'Kelas', 'Jalur', 'Nilai', 'Benar', 'Jumlah soal',
    'Lulus', 'Rincian per bab', 'Waktu kirim']);
  SpreadsheetApp.getActiveSpreadsheet().toast('Tab Remedial siap.', 'Lembah Ilmu', 5);
}


/* ============================================================================
 * BAGIAN 2 — OBROLAN KELAS  (dari apps-script/Obrolan.gs)
 * ==========================================================================*/

var TAB_OBROLAN = 'Obrolan';
var BARIS_OBROLAN = 30;            // maksimal 30 baris per kelas
var PANJANG_PESAN = 160;           // sama dengan MAX_LEN di src/ui/chat-ui.js
var JEDA_PESAN_MS = 1200;          // satu murid tidak bisa membanjiri ruang
var BATAS_TAHAN_MS = 9000;         // lama `obrolanAmbil` menunggu pesan baru
var JEDA_PANTAU_MS = 200;          // jarak antar-pemeriksaan saat menunggu

// Nama penulis untuk pesan yang BUKAN dari murid: pengumuman kelulusan.
//
// Ditulis sebagai konstanta karena dua tempat harus setuju: `catatSistem` yang
// menulisnya, dan `obrolanTulis` yang HARUS menolak nama ini. Tanpa penjagaan
// itu, murid bisa mendaftar dengan nama "Pengumuman" lalu menulis kabar palsu
// atas nama sekolah — dan teman-temannya tidak punya cara membedakannya.
var NAMA_SISTEM = 'Pengumuman';
var AVATAR_SISTEM = 'pengumuman';

// Kolom `Ms` adalah waktu epoch (Date.now()) dan HANYA dipakai untuk pembatas
// jeda. Jam yang bisa dibaca manusia ada di `Waktu`, tetapi membandingkannya
// dengan Date.now() tidak bisa dipercaya: `Waktu` ditulis dalam zona waktu
// skrip (Asia/Jakarta), sedangkan Date.now() tidak mengenal zona — selisihnya
// bisa berjam-jam, sehingga pembatas jeda menolak pesan yang sebenarnya wajar
// atau justru meloloskan banjir pesan. Epoch tidak punya masalah itu.
var KOLOM_OBROLAN = ['Kelas', 'Waktu', 'Nama', 'Avatar', 'Pesan', 'Nomor', 'Ms'];

/**
 * Kata yang disensor. Dijaga pendek dan jelas — ini penyaring kasar, bukan
 * pengganti guru. Yang penting: pesan tidak pernah tersimpan dalam bentuk asli.
 */
var KATA_TERLARANG = ['anjing', 'bangsat', 'kontol', 'memek', 'ngentot', 'bajingan', 'kampret'];

/* ------------------------------------------------------------------ baca */

/**
 * Ambil pesan baru untuk kelas si pemanggil.
 *
 * `sejak` adalah nomor urut pesan terakhir yang sudah dilihat peramban. Balasan
 * selalu memuat nomor terakhir ruangan itu, sehingga peramban yang baru dibuka
 * (sejak = 0) langsung mendapat 30 baris terakhir — itulah "riwayat" yang
 * dimaksud, dan tidak ada lagi yang lebih tua dari itu karena sudah dihapus.
 */
function obrolanAmbil(isi) {
  var akun = cekPin(String(isi.nama || '').trim(), String(isi.pin || '').trim());
  if (!akun.ok) return akun;

  var kelas = kelasRuang(akun.kelas);
  if (!kelas) return { ok: false, error: 'Kelas belum tercatat. Chat hanya untuk murid yang kelasnya jelas.' };

  var sejak = Number(isi.sejak) || 0;
  // Lama menunggu boleh dipendekkan pemanggil (dipakai uji, dan berguna kalau
  // suatu saat layar ingin menjawab cepat), tetapi tidak boleh MELEBIHI batas.
  var tahan = isi.tunggu == null ? BATAS_TAHAN_MS
    : Math.max(0, Math.min(BATAS_TAHAN_MS, Number(isi.tunggu) || 0));
  var s = lembar(TAB_OBROLAN, KOLOM_OBROLAN);

  // Tunggu sebentar kalau belum ada yang baru. Ini yang membuat pesan terasa
  // "masuk sendiri" tanpa peramban bertanya tiap detik.
  var mulai = Date.now();
  var baris = bacaObrolan(s, kelas);
  while (tahan > 0 && !baris.some(function (b) { return b.no > sejak; }) && Date.now() - mulai < tahan) {
    Utilities.sleep(JEDA_PANTAU_MS);
    baris = bacaObrolan(s, kelas);
  }

  var pesan = baris
    .filter(function (b) { return b.no > sejak; })
    .map(function (b) {
      return { id: b.no, no: b.no, name: b.nama, avatar: b.avatar, text: b.pesan, jam: b.jam };
    });

  return { ok: true, kelas: kelas, pesan: pesan, terakhir: nomorTerakhir(baris), jumlah: baris.length };
}

/** Nomor pesan terakhir di satu ruang (0 kalau belum ada). */
function nomorTerakhir(baris) {
  var n = 0;
  for (var i = 0; i < baris.length; i++) if (baris[i].no > n) n = baris[i].no;
  return n;
}

/** Semua baris milik satu kelas, sudah diurutkan dari yang paling lama. */
function bacaObrolan(s, kelas) {
  var akhir = s.getLastRow();
  if (akhir < 2) return [];
  var isi = s.getRange(2, 1, akhir - 1, KOLOM_OBROLAN.length).getValues();
  var keluar = [];
  for (var i = 0; i < isi.length; i++) {
    var r = isi[i];
    if (!samaPersis(r[0], kelas)) continue;
    keluar.push({
      no: Number(r[5]) || 0,
      jam: String(r[1] || ''),
      nama: String(r[2] || ''),
      avatar: String(r[3] || ''),
      pesan: String(r[4] || ''),
      ms: Number(r[6]) || 0,
    });
  }
  keluar.sort(function (a, b) { return a.no - b.no; });
  return keluar;
}

/* -------------------------------------------------------------- penulis sistem */

/**
 * Tulis satu baris obrolan ATAS NAMA SISTEM (pengumuman), bukan atas nama murid.
 *
 * Kenapa fungsi terpisah, bukan memakai `obrolanTulis`
 *   `obrolanTulis` memeriksa PIN dengan `cekPin`, karena ia melayani permintaan
 *   dari peramban dan tidak boleh percaya apa pun yang dikirim. Pengumuman
 *   datang dari server sendiri (sesudah nilai tersimpan), jadi tidak ada PIN
 *   yang bisa diperiksa — memanggil `obrolanTulis` akan selalu dijawab
 *   "Nama/PIN kosong" dan pengumumannya tidak pernah muncul.
 *
 * Kenapa TIDAK boleh dipanggil dari peramban
 *   Fungsi ini tidak diperiksa PIN-nya. `doPost` sengaja tidak meneruskannya,
 *   dan tidak boleh pernah meneruskannya: siapa pun yang bisa memanggilnya
 *   bisa menulis apa saja atas nama sekolah.
 *
 * `kelas` sudah berupa ruang ('X', 'XI', 'XII'), bukan kelas panjang dari tab
 * `Akun`. Pemanggil yang memotongnya lewat `kelasRuang`, karena hanya di sana
 * bentuk "X-M / X-13" diketahui.
 *
 * Dipanggil dari Code.gs: `tulisNilai` (lulus bab) dan `tulisJalur` (lulus
 * remedial/pengayaan). Kegagalan menulis pengumuman TIDAK BOLEH membatalkan
 * nilai yang sudah tersimpan, jadi pemanggilnya membungkus dengan try.
 */
function catatSistem(kelas, pesan) {
  var ruang = String(kelas || '');
  if (!ruang) return { ok: false, error: 'Ruang kosong.' };

  var teks = rapikanPesan(pesan);
  if (!teks) return { ok: false, error: 'Pesan kosong.' };
  if (teks.length > PANJANG_PESAN) teks = teks.slice(0, PANJANG_PESAN - 1) + '…';

  var s = lembar(TAB_OBROLAN, KOLOM_OBROLAN);
  var baris = bacaObrolan(s, ruang);
  var no = nomorTerakhir(baris) + 1;
  s.appendRow([ruang, now(), NAMA_SISTEM, AVATAR_SISTEM, teks, no, Date.now()]);

  pangkasObrolan(s, ruang);
  return { ok: true, no: no, kelas: ruang };
}

/* ------------------------------------------------------------------ tulis */

/**
 * Kirim satu pesan.
 *
 * Urutannya sengaja begini: periksa PIN, tentukan kelas dari tab `Akun`, baru
 * menulis. Tidak ada satu pun nilai dari peramban yang dipakai untuk memutuskan
 * SIAPA penulisnya atau DI RUANG MANA ia menulis.
 */
function obrolanTulis(isi) {
  var nama = String(isi.nama || '').trim();

  // Nama penulis sistem tidak boleh dipakai murid. Tanpa ini, murid yang
  // mendaftar dengan nama "Pengumuman" bisa menulis kabar kelulusan palsu dan
  // teman-temannya tidak punya cara membedakannya dari pengumuman sungguhan.
  if (samaPersis(nama.toLowerCase(), NAMA_SISTEM.toLowerCase())) {
    return { ok: false, error: 'Nama itu dipakai untuk pengumuman sekolah. Pakai namamu sendiri.' };
  }

  var akun = cekPin(nama, String(isi.pin || '').trim());
  if (!akun.ok) return akun;

  var kelas = kelasRuang(akun.kelas);
  if (!kelas) return { ok: false, error: 'Kelas belum tercatat. Chat hanya untuk murid yang kelasnya jelas.' };

  var pesan = rapikanPesan(isi.pesan);
  if (!pesan) return { ok: false, error: 'Pesan kosong.' };
  if (pesan.length > PANJANG_PESAN) return { ok: false, error: 'Pesan maksimal ' + PANJANG_PESAN + ' karakter.' };

  var s = lembar(TAB_OBROLAN, KOLOM_OBROLAN);

  // Satu murid, satu pesan per JEDA_PESAN_MS. Tanpa ini, menekan Enter
  // berulang-ulang bisa menghapus seluruh obrolan kelas dalam hitungan detik.
  var baris = bacaObrolan(s, kelas);
  var terakhir = baris.length ? baris[baris.length - 1] : null;
  // `ms` nol berarti baris lama yang belum punya kolom ini: jangan dihukum.
  if (terakhir && terakhir.nama === akun.nama && terakhir.ms
      && Date.now() - terakhir.ms < JEDA_PESAN_MS) {
    return { ok: false, lambat: true, error: 'Pelan sedikit — tunggu sebentar sebelum menulis lagi.' };
  }

  var no = nomorTerakhir(baris) + 1;
  var avatar = String(isi.avatar || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 24);
  s.appendRow([kelas, now(), akun.nama, avatar, pesan, no, Date.now()]);

  pangkasObrolan(s, kelas);
  return { ok: true, id: no, no: no, kelas: kelas, terakhir: no };
}

/**
 * Sisakan BARIS_OBROLAN baris terakhir untuk satu kelas.
 *
 * Dihapus dari ATAS (yang paling lama) satu per satu, bukan dengan menulis
 * ulang seluruh lembar: baris kelas lain tidak boleh terusik, dan urutan nomor
 * pesan tetap naik sehingga peramban tidak mengira ada pesan yang hilang.
 */
function pangkasObrolan(s, kelas) {
  var akhir = s.getLastRow();
  if (akhir < 2) return 0;
  var isi = s.getRange(2, 1, akhir - 1, KOLOM_OBROLAN.length).getValues();

  // Baris milik kelas ini, beserta nomor barisnya di lembar (1-based).
  var milik = [];
  for (var i = 0; i < isi.length; i++) {
    if (samaPersis(isi[i][0], kelas)) milik.push(i + 2);
  }
  var lebih = milik.length - BARIS_OBROLAN;
  if (lebih <= 0) return 0;

  // Dari yang PALING ATAS (paling lama). deleteRows menggeser baris di
  // bawahnya, jadi dihitung mundur supaya nomor baris yang belum dihapus tidak
  // bergeser di tengah jalan.
  for (var k = lebih - 1; k >= 0; k--) s.deleteRow(milik[k]);
  return lebih;
}

/* -------------------------------------------------------------- perkakas */

/**
 * "X-M / X-13" -> "X". Kelas disimpan di tab `Akun` dalam bentuk panjang
 * supaya guru bisa membedakan rombel; obrolan cukup tingkatannya, dan murid
 * satu tingkat boleh saling menyapa.
 */
function kelasRuang(kelas) {
  var teks = String(kelas || '').trim().toUpperCase();
  if (!teks) return '';
  var cocok = teks.match(/^(XII|XI|X)\b/);
  return cocok ? cocok[1] : teks.split(/[^A-Z0-9]+/)[0];
}

/** Spasi dirapikan, karakter kendali dibuang, kata terlarang disensor. */
function rapikanPesan(teks) {
  var t = String(teks == null ? '' : teks);
  t = t.replace(/[\u0000-\u001f\u007f]/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  for (var i = 0; i < KATA_TERLARANG.length; i++) {
    var kata = KATA_TERLARANG[i];
    // Huruf pertama dibiarkan supaya bentuk kalimatnya masih terbaca, sisanya
    // diganti bintang SEBANYAK panjang kata dikurangi satu — bukan
    // `new Array(len).join('*')`, yang menghasilkan satu bintang terlalu
    // sedikit sehingga huruf terakhir ikut terbuang.
    var sensor = kata.charAt(0) + bintang(kata.length - 1);
    t = t.replace(new RegExp(kata, 'gi'), sensor);
  }
  return t;
}

function bintang(n) {
  var out = '';
  for (var i = 0; i < n; i++) out += '*';
  return out;
}

/**
 * Jalan pintas untuk guru: buka /exec?aksi=obrolan&kelas=X di peramban untuk
 * membaca obrolan satu kelas tanpa membuka spreadsheet. Tidak menulis apa pun.
 */
function obrolanGuru(kelas) {
  var k = kelasRuang(kelas);
  if (!k) return { ok: false, error: 'Kelas kosong.' };
  var baris = bacaObrolan(lembar(TAB_OBROLAN, KOLOM_OBROLAN), k);
  return { ok: true, kelas: k, jumlah: baris.length, batas: BARIS_OBROLAN, pesan: baris };
}
