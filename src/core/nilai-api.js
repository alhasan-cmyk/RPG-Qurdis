// Jembatan antara game dan spreadsheet guru.
//
// Game tidak pernah berbicara langsung ke Google Sheets — tidak ada kredensial
// di peramban, dan tidak perlu. Semua permintaan lewat satu Web App Apps Script
// (`apps-script/Code.gs`) yang menulis ke tab `Akun` dan `Nilai`.
//
// Empat hal yang dijaga di sini:
//   1. Daftar/masuk hanya sekali per murid; identitas disimpan di peramban
//      supaya murid yang kembali tidak mengetik ulang nama, kelas, dan PIN.
//   2. Nilai ujian bab dikirim HANYA untuk bab yang lulus (aturan sekolah).
//   3. Kalau jaringan sekolah putus, nilai tidak hilang: ia masuk antrean di
//      peramban dan dikirim ulang saat game dibuka lagi.
//   4. Hasil remedial & pengayaan Ustadz Tasoro DIKIRIM, tetapi dengan penanda
//      `jalur` supaya Apps Script menuliskannya di tab `Remedial`, terpisah
//      dari `Nilai`. Hasil gagal pun ikut terkirim — justru itu gunanya
//      remedial bagi guru — sedangkan ujian bab tetap hanya yang lulus.

/**
 * URL Web App Apps Script (berakhiran /exec).
 *
 * Cara mengisinya ada di `apps-script/Code.gs` bagian atas dan di JALANKAN.md.
 * Selama masih kosong, game tetap bisa dimainkan: pendaftaran dan nilai
 * disimpan di peramban saja, dan nilai masuk antrean sampai URL ini diisi.
 */
export const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby_ZLO-5u7SdL6H6S_y3Zt3BYMFE3UtZe-TWvwAy2ivo9_ZUxo_Sdf7w-AePT_rHGfhmQ/exec';

/**
 * Alamat pengganti saat menguji, supaya berkas ini tidak perlu disunting lalu
 * dikembalikan. Kosong di permainan; hanya dipakai skrip uji dan halaman
 * percobaan guru yang ingin mencoba Web App sebelum mengisi URL tetap.
 */
let urlUji = '';
export function pasangUrlUji(url) { urlUji = String(url || ''); }
function urlAktif() { return urlUji || APPS_SCRIPT_URL; }

const KEY_MURID = 'lk_murid';
const KEY_ANTRE = 'lk_nilai_antre';
const PIN_MIN = 4;
const PIN_MAKS = 8;
const BATAS_LULUS = 80;

/* ------------------------------------------------------------------ keadaan */

/** Apakah spreadsheet sudah disambungkan. */
export function tersambung() {
  return !!urlAktif();
}

/** Identitas murid yang tersimpan di peramban ini, atau null. */
export function muridAktif() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY_MURID) || 'null');
    return d && d.nama ? d : null;
  } catch { return null; }
}

/**
 * Simpan identitas murid di peramban ini.
 *
 * Diekspor karena `src/systems/chat.js` perlu menaikkan penanda `terdaftar`
 * setelah ia berhasil mendaftarkan akun yang tertunda. Tanpa itu, penanda
 * `false` menempel selamanya dan obrolan menolak terus walau pendaftarannya
 * sudah berhasil.
 */
export function simpanMurid(d) {
  try { localStorage.setItem(KEY_MURID, JSON.stringify(d)); } catch {}
}

export function lupakanMurid() {
  try { localStorage.removeItem(KEY_MURID); } catch {}
}

/**
 * Label kelas untuk spreadsheet: "X-G / X-7".
 *
 * Ditulis di sini, bukan diimpor dari save.js, supaya berkas ini tetap bisa
 * dipakai halaman pendaftaran (index.html) tanpa menarik seluruh modul game.
 */
const HURUF = 'ABCDEFGHIJKLMNO';
export function labelKelasMurid(tingkat, rombel) {
  if (!tingkat) return '';
  const huruf = HURUF[(rombel ?? 1) - 1] ?? 'A';
  return `${tingkat}-${huruf} / ${tingkat}-${rombel ?? 1}`;
}

/* ------------------------------------------------------------ pendaftaran */

/** Pesan kesalahan PIN, atau null kalau sah. */
export function periksaPin(pin) {
  const p = String(pin ?? '').trim();
  if (!p) return 'PIN belum diisi.';
  if (!/^[0-9]+$/.test(p)) return 'PIN hanya angka.';
  if (p.length < PIN_MIN) return `PIN minimal ${PIN_MIN} angka.`;
  if (p.length > PIN_MAKS) return `PIN maksimal ${PIN_MAKS} angka.`;
  return null;
}

/**
 * Kirim satu permintaan ke Web App.
 *
 * `Content-Type: text/plain` dipakai dengan sengaja: aplikasi Apps Script tidak
 * menjawab preflight OPTIONS, jadi `application/json` akan gagal di peramban
 * sebelum permintaan pertama pun terkirim. Isinya tetap JSON.
 */
async function panggil(payload) {
  if (!tersambung()) return { ok: false, offline: true, error: 'Spreadsheet belum disambungkan.' };
  try {
    const res = await fetch(urlAktif(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });
    const teks = await res.text();
    try { return JSON.parse(teks); }
    catch { return { ok: false, error: 'Jawaban server tidak terbaca.' }; }
  } catch {
    return { ok: false, offline: true, error: 'Spreadsheet belum terjangkau dari perangkat ini. Periksa jaringan, lalu coba lagi.' };
  }
}

/**
 * Pintu yang sama, dibuka untuk modul lain.
 *
 * Obrolan (`src/systems/chat.js`) memakai Web App yang sama dengan nilai. Ia
 * tidak boleh menyalin sendiri cara memanggilnya: `Content-Type: text/plain`
 * di atas bukan pilihan gaya, melainkan syarat supaya permintaannya tidak
 * gugur di preflight OPTIONS yang tidak dijawab Apps Script. Kalau disalin,
 * salinan itu akan lupa alasannya dan suatu hari "dirapikan" jadi JSON.
 */
export { panggil as panggilServer };

/**
 * Daftarkan murid ke tab `Akun`.
 *
 * Kalau nama ternyata sudah terdaftar (mis. murid pindah peramban), permintaan
 * dilanjutkan sebagai "masuk" dengan PIN yang sama — murid tidak disuruh
 * mengarang nama lain hanya karena ia pernah mendaftar dari HP teman.
 */
export async function daftarMurid(nama, kelas, pin) {
  const salahPin = periksaPin(pin);
  if (salahPin) return { ok: false, error: salahPin };

  const murid = { nama: String(nama).trim(), kelas: String(kelas ?? '').trim(), pin: String(pin).trim() };

  if (!tersambung()) {
    // Tanpa sambungan: tetap boleh main, identitas disimpan supaya nanti
    // bisa didaftarkan otomatis saat nilai pertama dikirim.
    simpanMurid({ ...murid, terdaftar: false });
    return { ok: true, lokal: true, pesan: 'Belum tersambung ke spreadsheet — data disimpan di peramban.' };
  }

  let r = await panggil({ aksi: 'daftar', ...murid });
  if (!r.ok && r.sudahAda) {
    const m = await panggil({ aksi: 'masuk', nama: murid.nama, pin: murid.pin });
    if (m.ok) { simpanMurid({ ...murid, kelas: m.kelas || murid.kelas, terdaftar: true }); return { ok: true, masuk: true }; }
    return { ok: false, error: m.error ?? 'Nama sudah terdaftar dan PIN tidak cocok.' };
  }

  if (r.ok) simpanMurid({ ...murid, terdaftar: true });
  else if (r.offline) simpanMurid({ ...murid, terdaftar: false });
  return r;
}

/** Masuk dengan nama + PIN yang sudah pernah didaftarkan. */
export async function masukMurid(nama, pin) {
  const salahPin = periksaPin(pin);
  if (salahPin) return { ok: false, error: salahPin };
  const r = await panggil({ aksi: 'masuk', nama: String(nama).trim(), pin: String(pin).trim() });
  if (r.ok) simpanMurid({ nama: String(nama).trim(), kelas: r.kelas ?? '', pin: String(pin).trim(), terdaftar: true });
  return r;
}

/* ------------------------------------------------------------------- nilai */

function antre() {
  try { return JSON.parse(localStorage.getItem(KEY_ANTRE) || '[]'); } catch { return []; }
}

function tulisAntre(a) {
  try { localStorage.setItem(KEY_ANTRE, JSON.stringify(a.slice(-50))); } catch {}
}

/** Berapa nilai yang masih menunggu terkirim. */
export function jumlahAntre() { return antre().length; }

/**
 * Kirim hasil ujian ke tab `Nilai`.
 *
 * Nilai di bawah 80% TIDAK dikirim — bukan karena game malas, tetapi karena
 * sekolah hanya mencatat bab yang benar-benar tuntas. Hasil gagal tetap tampil
 * di layar murid dan boleh diulang kapan saja.
 */
export async function kirimNilai({ kitab, judul, benar, jumlah, nilai, kelas }) {
  const murid = muridAktif();
  // Nilai bab TIDAK disimpan tanpa nama, karena nilainya harus tercatat atas
  // nama murid. Tetapi kalimatnya harus memberi tahu apa yang bisa dilakukan,
  // bukan sekadar menyebut keadaan.
  if (!murid) {
    return { ok: false, belumMasuk: true, error: 'Masuk dulu (nama + PIN) supaya nilai bab ini tercatat atas namamu.' };
  }
  if (!(Number(nilai) >= BATAS_LULUS)) {
    return { ok: false, ditolak: true, error: `Nilai ${nilai}% belum mencapai ${BATAS_LULUS}%.` };
  }

  const isi = {
    aksi: 'nilai',
    nama: murid.nama,
    pin: murid.pin,
    kelas: kelas ?? murid.kelas,
    bab: kitab,
    judul,
    nilai: Number(nilai),
    benar: Number(benar),
    jumlah: Number(jumlah),
  };

  if (!tersambung()) { tulisAntre([...antre(), isi]); return { ok: false, offline: true, antre: true }; }

  // Pendaftaran yang tertunda (mis. saat mendaftar jaringan mati) dikirim dulu;
  // tanpa baris di tab Akun, server akan menolak nilainya.
  if (murid.terdaftar === false) {
    const d = await panggil({ aksi: 'daftar', nama: murid.nama, kelas: murid.kelas, pin: murid.pin });
    if (d.ok || d.sudahAda) {
      const m = d.ok ? d : await panggil({ aksi: 'masuk', nama: murid.nama, pin: murid.pin });
      if (!m.ok) return { ok: false, error: m.error ?? 'Pendaftaran tertunda gagal.' };
      simpanMurid({ ...murid, terdaftar: true });
    }
  }

  const r = await panggil(isi);
  if (!r.ok && r.offline) { tulisAntre([...antre(), isi]); return { ...r, antre: true }; }
  // Nilai yang lebih rendah dari yang sudah tercatat bukan kegagalan: server
  // mempertahankan yang terbaik.
  return r;
}

/**
 * Catatan hasil jalur yang belum bisa dikirim karena peramban belum punya
 * nama+PIN. Bentuknya sama dengan isi permintaan biasa, hanya `nama` dan
 * `pin` masih kosong.
 *
 * `butuhAkun: true` adalah penandanya. Tanpa penanda ini, `kirimAntre` akan
 * mengirim catatan tanpa nama dan server menolaknya sebagai "Nama/PIN kosong"
 * — yang menurut aturan di sana berarti penolakan tetap, sehingga catatannya
 * dibuang. Murid akan melihat "ditahan" lalu kehilangan hasilnya.
 */
function catatanTanpaAkun({ jalur, judul, benar, jumlah, nilai, kelas, hari, perBab }) {
  const rincian = {};
  for (const [id, v] of Object.entries(perBab ?? {})) {
    if (!v) continue;
    rincian[id] = [Number(v.benar) || 0, Number(v.jumlah) || 0];
  }
  return {
    aksi: 'jalur',
    butuhAkun: true,
    jalur,
    nama: '',
    pin: '',
    kelas: kelas ?? '',
    bab: jalur,
    judul,
    nilai: Number(nilai),
    benar: Number(benar),
    jumlah: Number(jumlah),
    hari: hari ?? null,
    perBab: rincian,
  };
}

/**
 * Kirim hasil ujian REMEDIAL atau PENGAYAAN ke tab `Remedial`.
 *
 * Sengaja dipisah dari `kirimNilai`, bukan ditambah satu parameter di sana.
 * `kirimNilai` punya aturan mati: yang di bawah 80% tidak dikirim. Aturan itu
 * milik ujian bab dan tidak boleh ikut longgar hanya karena ada fitur baru.
 * Di sini aturannya justru sebaliknya — SEMUA hasil dikirim, lulus maupun
 * tidak, karena guru perlu tahu bab mana yang belum dikuasai murid sebelum
 * remedial. Yang membedakan keduanya adalah medan `jalur`: server menulisnya
 * ke tab lain, jadi baris remedial tidak pernah tercampur nilai sekolah.
 *
 * `perBab` ikut dikirim (bukan hanya nilai akhir) supaya guru bisa melihat
 * bab mana yang merah tanpa harus membuka layar permainan murid.
 */
export async function kirimJalur({ jalur, judul, benar, jumlah, nilai, kelas, hari, perBab }) {
  const murid = muridAktif();
  // BELUM MASUK, tetapi hasil ujiannya sudah ada di tangan.
  //
  // Dulu jalur ini langsung berhenti di sini: tidak dikirim, tidak disimpan,
  // dan hilang begitu layar ditutup. Itu bukan kemungkinan teoretis — murid
  // yang membuka tautan lalu menekan "Lanjutkan" (atau baru mengisi nama
  // sesudah selesai ujian) memang belum punya nama+PIN di perambannya, dan
  // justru merekalah yang paling sering memakai remedial.
  //
  // Jadi hasilnya DICATAT lebih dulu. Begitu murid masuk, `kirimAntre` akan
  // mengisi nama+PIN pada catatan ini lalu mengirimkannya.
  if (!murid) {
    tulisAntre([...antre(), catatanTanpaAkun({ jalur, judul, benar, jumlah, nilai, kelas, hari, perBab })]);
    return { ok: false, belumMasuk: true, antre: true, error: 'Masuk dulu supaya hasil ini tercatat atas namamu.' };
  }

  // Rincian per bab dirampingkan ke bentuk pendek: { 'x-wahyu': [9, 10] }.
  // Tanpa ini isi permintaan membengkak oleh nama bab yang panjang dan tidak
  // ada gunanya bagi server.
  const rincian = {};
  for (const [id, v] of Object.entries(perBab ?? {})) {
    if (!v) continue;
    rincian[id] = [Number(v.benar) || 0, Number(v.jumlah) || 0];
  }

  const isi = {
    aksi: 'jalur',
    jalur,
    nama: murid.nama,
    pin: murid.pin,
    kelas: kelas ?? murid.kelas,
    bab: jalur,
    judul,
    nilai: Number(nilai),
    benar: Number(benar),
    jumlah: Number(jumlah),
    hari: hari ?? null,
    perBab: rincian,
  };

  if (!tersambung()) { tulisAntre([...antre(), isi]); return { ok: false, offline: true, antre: true }; }

  // Sama seperti kirimNilai: pendaftaran yang tertunda dikirim lebih dulu,
  // karena tanpa baris di tab Akun server akan menolak hasilnya.
  if (murid.terdaftar === false) {
    const d = await panggil({ aksi: 'daftar', nama: murid.nama, kelas: murid.kelas, pin: murid.pin });
    if (d.ok || d.sudahAda) {
      const m = d.ok ? d : await panggil({ aksi: 'masuk', nama: murid.nama, pin: murid.pin });
      if (!m.ok) return { ok: false, error: m.error ?? 'Pendaftaran tertunda gagal.' };
      simpanMurid({ ...murid, terdaftar: true });
    }
  }

  const r = await panggil(isi);
  // Untuk jalur ini TIDAK ADA penolakan yang sah: semua hasil boleh dicatat,
  // termasuk yang di bawah 80%. Jadi setiap kegagalan — jaringan putus MAUPUN
  // server yang belum mengenal aksi `jalur` (Apps Script belum diperbarui) —
  // disimpan ke antrean dan dicoba lagi nanti. Tanpa ini, hasil remedial murid
  // hilang begitu saja saat gurunya belum sempat deploy ulang.
  if (!r.ok) { tulisAntre([...antre(), isi]); return { ...r, antre: true }; }
  return r;
}

/**
 * Kirim ulang nilai yang tertinggal di antrean. Dipanggil saat game dibuka dan
 * saat murid membuka Rekap Belajar — tidak ada tombol khusus yang harus dicari.
 */
export async function kirimAntre() {
  const a = antre();
  if (!a.length || !tersambung()) return { terkirim: 0, sisa: a.length };

  const murid = muridAktif();
  const sisa = [];
  let terkirim = 0;
  for (let isi of a) {
    // Catatan yang dibuat sebelum murid masuk belum punya nama+PIN. Begitu ia
    // masuk, nama itu ditempelkan di sini lalu dikirim — inilah yang membuat
    // hasil remedial tidak hilang walau ujiannya selesai sebelum mendaftar.
    if (isi.butuhAkun) {
      if (!murid) { sisa.push(isi); continue; }
      const { butuhAkun, ...siap } = isi;
      isi = { ...siap, nama: murid.nama, pin: murid.pin, kelas: siap.kelas || murid.kelas };
    }
    const r = await panggil(isi);
    if (r.ok) { terkirim++; continue; }
    sisa.push(isi);
    if (ditolakTetap(r)) {
      // Penolakan RESMI: nilai di bawah batas, PIN salah, jalur tidak dikenal.
      // Ini tidak akan pernah diterima, jadi tidak diulang — kalau diulang tiap
      // kali game dibuka, antrean penuh oleh kiriman yang memang ditolak.
      sisa.pop();
    }
  }
  tulisAntre(sisa);
  return { terkirim, sisa: sisa.length };
}

/**
 * Apakah server MENOLAK isi ini dengan alasan yang tidak akan berubah.
 *
 * Perbedaan ini pernah salah: dulu semua jawaban `ok:false` dibuang dari
 * antrean. Apps Script yang BELUM di-deploy ulang menjawab
 * "Aksi tidak dikenal: jalur" — dan hasil remedial murid ikut terhapus dari
 * antrean, padahal server belum pernah menerimanya. Murid melihat "ditahan",
 * lalu hasilnya hilang tanpa jejak begitu ia membuka Rekap Belajar.
 *
 * Jadi yang dibuang HANYA penolakan yang datang dari aturan: batas 80%,
 * PIN salah, atau isi yang tidak sah. Jawaban lain — termasuk "aksi tidak
 * dikenal" — berarti "belum diterima", dan disimpan untuk dicoba lagi.
 */
function ditolakTetap(r) {
  if (r.ditolak === true) return true;
  return /PIN tidak cocok|Nama belum terdaftar|Nama\/PIN kosong|Jalur tidak dikenal/i.test(r.error ?? '');
}
