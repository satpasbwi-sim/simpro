/**
 * Google Apps Script — Backend Sinkronisasi Real-Time PWA SIMPRO <-> Google Sheets
 * Dilengkapi Sheet Cetak A5 Terpisah:
 * - Cetak_A5_R2 (Penguji R2: AIPTU BAKHRUL ILMI, S.H.)
 * - Cetak_A5_R4 (Penguji R4: AIPDA SRI HADI UTOMO, S.H.)
 */

const TARGET_SPREADSHEET_ID = '13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE';
const SHEET_DATA = 'Data Uji Praktik';
const SHEET_DATA_ALT = 'Data_Uji_Praktik';
const SHEET_CETAK_R2 = 'Cetak A5 R2';
const SHEET_CETAK_R4 = 'Cetak A5 R4';

function getTargetSpreadsheet_() {
  return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
}

const HEADERS = [
  'No_Ujian',
  'Nama_Pemohon',
  'Golongan_SIM',
  'Kategori_R2_R4',
  'Jenis_Permohonan',
  'No_WA',
  'Waktu_Daftar',
  'Status_Hasil',
  'Jumlah_Kesalahan',
  'Kode_Kesalahan',
  'Sertakan_Ruas_Jalan',
  'Catatan_Penguji',
  'Penguji_I',
  'NRP_Penguji_I',
  'Penguji_II',
  'NRP_Penguji_II',
  'Waktu_Approve',
  'Batas_Ujian_Ulang_14HK',
  'Kode_Verifikasi'
];

const RUBRIK_MAP = {
  'R2-01': 'Menyentuh / menjatuhkan patok atau sensor elektronik pada lintasan pengereman',
  'R2-02': 'Mengangkat / menurunkan kaki dari footstep saat kendaraan berjalan',
  'R2-03': 'Kecepatan tidak mencapai 30 km/jam atau gagal pengereman kombinasi tepat di garis stop',
  'R2-04': 'Tidak menurunkan kaki kiri dan/atau tidak menengok kepala ke kanan belakang saat berhenti & akan jalan',
  'R2-05': 'Menyentuh / menjatuhkan patok atau keluar garis marka saat berbalik arah (U-Turn)',
  'R2-06': 'Mengangkat / menurunkan kaki dari footstep saat melakukan U-Turn',
  'R2-07': 'Menyentuh / menjatuhkan patok atau melampaui batas marka pada tikungan kombinasi (S)',
  'R2-08': 'Mengangkat / menurunkan kaki dari footstep saat melintasi tikungan kombinasi (S)',
  'R2-09': 'Menyentuh / menjatuhkan patok saat manuver rem menghindar',
  'R2-10': 'Salah memilih arah menghindar (tidak sesuai lampu isyarat / petunjuk arah)',
  'R2-11': 'Gagal berhenti tepat di garis stop atau tidak menurunkan kaki kiri & menengok kanan belakang',
  'R2-12': 'Tidak dapat menyelesaikan seluruh rangkaian materi ujian praktik sesuai ketentuan',
  'R2-13': 'Mesin mati mendadak / kehilangan kendali / tidak mengenakan perlengkapan keselamatan uji',
  'RD-01': 'Menyentuh / menjatuhkan patok pada uji pengereman/keseimbangan SIM D',
  'RD-02': 'Gagal pengereman tepat di garis stop atau tidak konfirmasi keselamatan SIM D',
  'RD-03': 'Menyentuh / menjatuhkan patok pada uji slalom / zig-zag SIM D',
  'RD-04': 'Salah arah menghindar atau menyentuh patok pada uji reaksi rem menghindar SIM D',
  'RD-05': 'Tidak menyelesaikan seluruh materi ujian praktik SIM D',
  'R4-01': 'Tidak menggunakan sabuk keselamatan (seatbelt) sebelum menjalankan kendaraan uji',
  'R4-02': 'Menyentuh / menjatuhkan patok / sensor elektronik pada jalur sempit (maju/mundur)',
  'R4-03': 'Kepala menengok ke belakang saat mundur di jalur sempit (wajib lewat kaca spion)',
  'R4-04': 'Posisi bumper tidak sejajar / melewati garis batas start atau finish',
  'R4-05': 'Menyentuh / menjatuhkan patok saat slalom / zig-zag maju atau mundur',
  'R4-06': 'Tidak berhenti di garis stop / garis start atau keluar dari alur zig-zag',
  'R4-07': 'Menyentuh / menjatuhkan patok pada area Parkir Seri atau Parkir Paralel',
  'R4-08': 'Parkir Seri melebihi batas gerakan (lebih dari 1x mundur masuk / 1x maju keluar)',
  'R4-09': 'Parkir Paralel melebihi batas gerakan (lebih dari 1x mundur + 1x maju masuk/keluar)',
  'R4-10': 'Kendaraan bergerak mundur atau mati mesin saat jalan kembali di tanjakan',
  'R4-11': 'Melewati / melanggar marka garis stop di tanjakan, jalan datar atas, atau turunan',
  'R4-12': 'Tidak melaksanakan prosedur berhenti (rem kaki, rem tangan, netralkan transmisi)',
  'R4-13': 'Tidak dapat menyelesaikan seluruh materi ujian praktik sesuai ketentuan',
  'RDI-01': 'Tidak menggunakan sabuk keselamatan sebelum menjalankan kendaraan uji SIM DI',
  'RDI-02': 'Menyentuh / menjatuhkan patok pada jalur sempit SIM DI',
  'RDI-03': 'Menengok kepala ke belakang saat mundur di jalur sempit SIM DI',
  'RDI-04': 'Menyentuh patok atau melebihi batas gerakan pada parkir seri/paralel SIM DI',
  'RDI-05': 'Kendaraan mundur / mati mesin di tanjakan atau melanggar prosedur garis stop SIM DI',
  'RDI-06': 'Tidak menyelesaikan seluruh materi ujian praktik SIM DI',
  'RJ-01': 'Kesalahan mengemudi di jalan ramai / berbelok / melewati persimpangan (mix traffic)',
  'RJ-02': 'Tidak menjaga posisi aman di belakang kendaraan lambat',
  'RJ-03': 'Mendahului kendaraan lain tidak dengan cara yang benar',
  'RJ-04': 'Gagal berhenti di tempat yang telah ditentukan',
  'RJ-05': 'Gagal memarkir sejajar trotoar atau menyentuh tepi trotoar',
  'RJ-06': 'Keluar dari jalur lalu lintas saat memutar di jalan sepi',
  'RJ-07': 'Melanggar peraturan, rambu lalu lintas, marka jalan, atau APILL',
  'RJ-08': 'Tidak menjaga jarak aman saat mengikuti kendaraan lain',
  'RJ-09': 'Salah menggunakan lajur saat mendahului atau tidak memberi kesempatan didahului',
  'RJ-10': 'Perpindahan lajur / perubahan arah tidak sesuai etika dan ketentuan',
  'RJ-11': 'Kurang pengamatan umum SIPDE saat menjalankan kendaraan'
};

function ensurePrintSheet_(ss, kategori) {
  const isR2 = kategori === 'R2';
  const name = isR2 ? SHEET_CETAK_R2 : SHEET_CETAK_R4;
  let sh = ss.getSheetByName(name);
  if (sh && sh.getLastRow() >= 20) return sh;

  if (!sh) {
    sh = ss.insertSheet(name);
  } else {
    sh.clear();
  }

  // Lebar kolom proporsional untuk kertas A5 Portrait (total ~560px)
  sh.setColumnWidth(1, 38);   // A: No / label pendek
  sh.setColumnWidth(2, 130);  // B: Label 1 / Materi
  sh.setColumnWidth(3, 135);  // C: Nilai 1 / Materi
  sh.setColumnWidth(4, 115);  // D: Label 2 / Status
  sh.setColumnWidth(5, 140);  // E: Nilai 2 / QR

  // Kop Instansi
  sh.getRange('A1:E1').merge().setValue('KEPOLISIAN NEGARA REPUBLIK INDONESIA')
    .setFontWeight('bold').setFontSize(10).setHorizontalAlignment('center');
  sh.getRange('A2:E2').merge().setValue('Satpas Polresta Banyuwangi - Pokja Praktik SIM')
    .setFontWeight('bold').setFontSize(12).setHorizontalAlignment('center').setBackground('#0B2545').setFontColor('#FFFFFF');
  sh.getRange('A3:E3').merge().setValue('Jl. Brawijaya No. 21 Banyuwangi • SIMPRO (Sistem Penilaian Praktik SIM Online)')
    .setFontSize(8.5).setHorizontalAlignment('center').setFontColor('#334155')
    .setBorder(null, null, true, null, null, null, '#0B2545', SpreadsheetApp.BorderStyle.DOUBLE);

  // Judul Dokumen
  sh.getRange('A5:E5').merge()
    .setValue(isR2 ? 'LEMBAR HASIL UJIAN PRAKTIK SIM — RODA 2 (R2)' : 'LEMBAR HASIL UJIAN PRAKTIK SIM — RODA 4 (R4)')
    .setFontWeight('bold').setFontSize(11).setHorizontalAlignment('center').setFontColor('#0B2545');
  sh.getRange('A6:E6').merge()
    .setValue('Dasar: Perpol No. 5/2021 jo. Perpol No. 2/2023 & Kep Kakorlantas Polri No. Kep/105/VIII/2023')
    .setFontSize(7.5).setHorizontalAlignment('center').setFontColor('#475569');

  // Identitas Peserta (Baris 8-10)
  const metaRows = [
    ['No. Ujian', '', '-', 'Golongan SIM', '-'],
    ['Nama Pemohon', '', '-', 'Tahap Ujian', '-'],
    ['Tanggal / Jam', '', '-', 'Kode Verifikasi', '-']
  ];
  for (let i = 0; i < 3; i++) {
    const r = 8 + i;
    sh.getRange(r, 1, 1, 2).merge().setValue(metaRows[i][0]).setFontWeight('bold').setFontSize(9);
    sh.getRange(r, 3).setValue(metaRows[i][2]).setFontSize(9);
    sh.getRange(r, 4).setValue(metaRows[i][3]).setFontWeight('bold').setFontSize(9);
    sh.getRange(r, 5).setValue(metaRows[i][4]).setFontSize(9);
  }
  sh.getRange('A8:E10').setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

  // Kotak Status Hasil (Baris 12)
  sh.getRange('A12:E12').merge()
    .setValue('HASIL UJIAN PRAKTIK: MENUNGGU PENILAIAN')
    .setFontWeight('bold').setFontSize(12).setHorizontalAlignment('center')
    .setBackground('#FEF3C7').setFontColor('#92400E')
    .setBorder(true, true, true, true, null, null, '#0B2545', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  sh.setRowHeight(12, 32);

  // Header Tabel Materi Uji (Baris 14)
  sh.getRange('A14').setValue('No').setHorizontalAlignment('center');
  sh.getRange('B14:D14').merge().setValue(isR2 ? 'Materi Uji Praktik Sirkuit Roda 2 (R2)' : 'Materi Uji Praktik Lapangan Roda 4 (R4)');
  sh.getRange('E14').setValue('Status Materi').setHorizontalAlignment('center');
  sh.getRange('A14:E14').setFontWeight('bold').setFontSize(8.5).setBackground('#E2E8F0').setFontColor('#0B2545')
    .setBorder(true, true, true, true, true, true, '#334155', SpreadsheetApp.BorderStyle.SOLID);

  const materiList = isR2
    ? [
        ['1', 'Uji Pengereman / Keseimbangan (Min. 30 km/jam, Kaki Kiri Turun & Tengok Kanan Belakang)'],
        ['2', 'Uji U-Turn Menghindari Hambatan (Kaki Tetap di Footstep, Tanpa Sentuh Patok)'],
        ['3', 'Uji Tikungan Kombinasi / Lintasan Huruf S (Kecepatan Stabil, Tanpa Sentuh Patok)'],
        ['4', 'Uji Rem Menghindar (Sesuai Isyarat Arah, Berhenti Garis Stop & Konfirmasi Keselamatan)'],
        ['5', 'Penyelesaian Seluruh Rangkaian & Keselamatan Berkendara R2']
      ]
    : [
        ['1', 'Keselamatan Wajib (Penggunaan Sabuk Keselamatan / Seatbelt Sebelum Jalan)'],
        ['2', 'Uji Maju & Mundur Jalur Sempit (Mundur Wajib Melihat Kaca Spion)'],
        ['3', 'Uji Slalom / Zig-Zag Maju & Mundur (9 Patok + Start & Finish)'],
        ['4', 'Uji Parkir Seri (1x Mundur, 1x Maju) & Parkir Paralel (1x Mundur + 1x Maju)'],
        ['5', 'Uji Berhenti di Tanjakan & Turunan 15° (Rem Kaki, Rem Tangan, Netral, Tanpa Mundur/Mati Mesin)']
      ];

  for (let i = 0; i < materiList.length; i++) {
    const r = 15 + i;
    sh.getRange(r, 1).setValue(materiList[i][0]).setHorizontalAlignment('center').setFontSize(8.5);
    sh.getRange(r, 2, 1, 3).merge().setValue(materiList[i][1]).setFontSize(8.5).setWrap(true);
    sh.getRange(r, 5).setValue('-').setHorizontalAlignment('center').setFontWeight('bold').setFontSize(8.5);
    sh.setRowHeight(r, 28);
  }
  sh.getRange('A15:E19').setBorder(true, true, true, true, true, true, '#94A3B8', SpreadsheetApp.BorderStyle.SOLID);

  // Rincian Kesalahan & Catatan Penguji (Baris 21-24)
  sh.getRange('A21:E21').merge().setValue('Rincian Kesalahan yang Dilanggar:').setFontWeight('bold').setFontSize(8.5).setBackground('#F8FAFC');
  sh.getRange('A22:E22').merge().setValue('-').setFontSize(8.5).setWrap(true).setVerticalAlignment('top');
  sh.setRowHeight(22, 54);
  sh.getRange('A21:E22').setBorder(true, true, true, true, true, true, '#94A3B8', SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange('A23:E23').merge().setValue('Catatan Penguji: -').setFontSize(8.5).setWrap(true);
  sh.setRowHeight(23, 28);
  sh.getRange('A24:E24').merge().setValue('Keterangan Tindak Lanjut: -').setFontSize(8.2).setWrap(true).setBackground('#F8FAFC');
  sh.setRowHeight(24, 34);
  sh.getRange('A23:E24').setBorder(true, true, true, true, true, true, '#94A3B8', SpreadsheetApp.BorderStyle.SOLID);

  // Blok Tanda Tangan Penguji I, Penguji II, & QR Code (Baris 26-30)
  sh.getRange('A26:B26').merge().setValue(isR2 ? 'Disetujui / Penguji Praktik R2,' : 'Disetujui / Penguji Praktik R4,')
    .setHorizontalAlignment('center').setFontSize(8.5);
  sh.getRange('C26:D26').merge().setValue('Mengetahui / Penguji II,')
    .setHorizontalAlignment('center').setFontSize(8.5);
  sh.getRange('E26').setValue('QR Cek Hasil').setHorizontalAlignment('center').setFontSize(8).setFontWeight('bold');

  sh.getRange('A27:B28').merge();
  sh.getRange('C27:D28').merge();
  sh.getRange('E27:E30').merge().setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(27, 30);
  sh.setRowHeight(28, 30);

  sh.getRange('A29:B29').merge().setValue(isR2 ? 'AIPTU BAKHRUL ILMI, S.H.' : 'AIPDA SRI HADI UTOMO, S.H.')
    .setHorizontalAlignment('center').setFontWeight('bold').setFontLine('underline').setFontSize(8.5);
  sh.getRange('C29:D29').merge().setValue('........................................')
    .setHorizontalAlignment('center').setFontWeight('bold').setFontLine('underline').setFontSize(8.5);
  sh.getRange('A30:B30').merge().setValue('').setHorizontalAlignment('center').setFontSize(8);
  sh.getRange('C30:D30').merge().setValue('').setHorizontalAlignment('center').setFontSize(8);

  sh.setHiddenGridlines(true);
  return sh;
}

function findRowByText_(values, colIdx, prefix) {
  const target = String(prefix).toLowerCase();
  for (let i = 0; i < values.length; i++) {
    const val = String(values[i][colIdx] || '').trim().toLowerCase();
    if (val === target || val.indexOf(target) === 0) return i + 1;
  }
  return -1;
}

function populatePrintSheet_(ss, rec, batasUlang) {
  const isR2 = String(rec.kategori || '').toUpperCase() === 'R2';
  const sh = ensurePrintSheet_(ss, isR2 ? 'R2' : 'R4');
  const codes = Array.isArray(rec.kesalahan) ? rec.kesalahan : [];
  const codeSet = new Set(codes);
  const isLulus = String(rec.status || '').toUpperCase() === 'LULUS';

  const tz = Session.getScriptTimeZone() || 'Asia/Jakarta';
  const tglStr = rec.waktuApprove || rec.waktuDaftar
    ? Utilities.formatDate(new Date(rec.waktuApprove || rec.waktuDaftar), tz, 'dd MMM yyyy, HH:mm')
    : '-';

  // Deteksi baris secara dinamis agar aman jika user menambah/menghapus baris kop atau logo
  const allVals = sh.getRange(1, 1, Math.max(sh.getLastRow(), 32), 5).getValues();
  const rNoUjian = findRowByText_(allVals, 0, 'No. Ujian');
  const rHasil = findRowByText_(allVals, 0, 'HASIL UJIAN PRAKTIK');
  const rMateriHdr = findRowByText_(allVals, 0, 'No');
  const rRincian = findRowByText_(allVals, 0, 'Rincian Kesalahan');
  let rSig = -1;
  for (let i = 0; i < allVals.length; i++) {
    if (String(allVals[i][2] || '').toLowerCase().indexOf('disetujui') >= 0 ||
        String(allVals[i][0] || '').toLowerCase().indexOf('disetujui') >= 0) {
      rSig = i + 1;
      break;
    }
  }

  const rowMeta = rNoUjian > 0 ? rNoUjian : 7;
  sh.getRange(rowMeta, 3).setValue(rec.noUjian || '-');
  sh.getRange(rowMeta, 5).setValue('SIM ' + String(rec.golongan || '').replace('_', ' ') + ' (' + (isR2 ? 'R2' : 'R4') + ')');
  sh.getRange(rowMeta + 1, 3).setValue(rec.nama || '-');
  sh.getRange(rowMeta + 1, 5).setValue(rec.permohonan || '-');
  sh.getRange(rowMeta + 2, 3).setValue(tglStr);
  sh.getRange(rowMeta + 2, 5).setValue(rec.kodeVerifikasi || '-');

  const rowStatus = rHasil > 0 ? rHasil : rowMeta + 4;
  const statusCell = sh.getRange(rowStatus, 1, 1, 5);
  statusCell.setValue('HASIL UJIAN PRAKTIK ' + (isR2 ? 'R2' : 'R4') + ': ' + (rec.status || 'MENUNGGU'));
  if (isLulus) {
    statusCell.setBackground('#DCFCE7').setFontColor('#14532D');
  } else if (rec.status === 'TIDAK LULUS') {
    statusCell.setBackground('#FEE2E2').setFontColor('#7F1D1D');
  } else {
    statusCell.setBackground('#FEF3C7').setFontColor('#92400E');
  }

  // Evaluasi status tiap materi
  const hasAny = (list) => list.some((c) => codeSet.has(c));
  const materiChecks = isR2
    ? [
        hasAny(['R2-01', 'R2-02', 'R2-03', 'R2-04', 'RD-01', 'RD-02']),
        hasAny(['R2-05', 'R2-06', 'RD-03']),
        hasAny(['R2-07', 'R2-08']),
        hasAny(['R2-09', 'R2-10', 'R2-11', 'RD-04']),
        hasAny(['R2-12', 'R2-13', 'RD-05'])
      ]
    : [
        hasAny(['R4-01', 'RDI-01']),
        hasAny(['R4-02', 'R4-03', 'R4-04', 'RDI-02', 'RDI-03']),
        hasAny(['R4-05', 'R4-06']),
        hasAny(['R4-07', 'R4-08', 'R4-09', 'RDI-04']),
        hasAny(['R4-10', 'R4-11', 'R4-12', 'R4-13', 'RDI-05', 'RDI-06'])
      ];

  const rowMateriStart = rMateriHdr > 0 ? rMateriHdr + 1 : rowStatus + 3;
  for (let i = 0; i < materiChecks.length; i++) {
    const cell = sh.getRange(rowMateriStart + i, 5);
    if (rec.status === 'MENUNGGU') {
      cell.setValue('-').setFontColor('#475569').setBackground('#FFFFFF');
    } else if (materiChecks[i]) {
      cell.setValue('TIDAK LULUS').setFontColor('#991B1B').setBackground('#FEE2E2');
    } else {
      cell.setValue('LULUS').setFontColor('#15803D').setBackground('#DCFCE7');
    }
  }

  // Rincian kesalahan, catatan, dan keterangan tindak lanjut
  const rowDetail = rRincian > 0 ? rRincian + 1 : rowMateriStart + 7;
  if (codes.length === 0) {
    sh.getRange(rowDetail, 1).setValue('Nihil — Peserta tidak melakukan kesalahan pada seluruh materi ujian praktik.');
  } else {
    const lines = codes.map((c, idx) => (idx + 1) + '. [' + c + '] ' + (RUBRIK_MAP[c] || c));
    sh.getRange(rowDetail, 1).setValue(lines.join('\n'));
  }

  sh.getRange(rowDetail + 1, 1).setValue('Catatan Penguji: ' + (rec.catatan || '-'));
  const tindak = isLulus
    ? 'Keterangan: Peserta dinyatakan LULUS Uji Praktik ' + (isR2 ? 'R2' : 'R4') + ' dan berhak melanjutkan ke tahapan pencetakan SIM di Satpas Polresta Banyuwangi.'
    : 'Kesempatan Ujian Ulang: Sesuai Perpol 5/2021 Ps. 19 ayat (4) & Kep/105/VIII/2023 Huruf M, ujian ulang maks. 2x dalam 14 hari kerja (batas s.d. ' + (batasUlang || '-') + ').';
  sh.getRange(rowDetail + 2, 1).setValue(tindak);

  // Blok 1 Penguji (sesuai layout terbaru di Cetak A5 R2 & R4: posisi tengah C:D + QR di E)
  const rowSigHdr = rSig > 0 ? rSig : rowDetail + 4;
  const defP1 = isR2 ? 'AIPTU BAKHRUL ILMI, S.H.' : 'AIPDA SRI HADI UTOMO, S.H.';
  sh.getRange(rowSigHdr, 1, 1, 2).clearContent();
  sh.getRange(rowSigHdr, 3).setValue(isR2 ? 'Disetujui / Penguji R2,' : 'Disetujui / Penguji R4,');
  sh.getRange(rowSigHdr + 3, 1, 1, 2).clearContent();
  sh.getRange(rowSigHdr + 4, 1, 1, 2).clearContent();
  sh.getRange(rowSigHdr + 3, 3).setValue(rec.penguji1Nama || defP1);
  sh.getRange(rowSigHdr + 4, 3).setValue(rec.penguji1Nrp ? 'NRP ' + rec.penguji1Nrp : '');

  // QR Code langsung di Sheet kolom E
  const cekUrl = 'https://satpasbwi-sim.github.io/simpro/index.html?mode=pemohon&cek=' + encodeURIComponent(rec.noUjian || '');
  sh.getRange(rowSigHdr + 1, 5).setFormula('=IMAGE("https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=" & ENCODEURL("' + cekUrl + '"))');

  SpreadsheetApp.flush();

  const ssId = ss.getId();
  const gid = sh.getSheetId();
  return {
    sheetName: sh.getName(),
    gid: gid,
    sheetTabUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/edit#gid=' + gid,
    pdfPrintUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/export?format=pdf&size=A5&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25&gid=' + gid
  };
}

function setupAllTabs() {
  const ss = getTargetSpreadsheet_();
  if (!ss) throw new Error('Spreadsheet tujuan tidak ditemukan.');

  let shData = ss.getSheetByName(SHEET_DATA) || ss.getSheetByName(SHEET_DATA_ALT);
  if (!shData) {
    const first = ss.getSheets()[0];
    if (first && first.getLastRow() === 0) {
      first.setName(SHEET_DATA);
      shData = first;
    } else {
      shData = ss.insertSheet(SHEET_DATA);
    }
  }
  if (shData.getLastRow() === 0) {
    shData.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    shData.getRange(1, 1, 1, HEADERS.length)
      .setBackground('#0B2545').setFontColor('#FFFFFF').setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
    shData.setFrozenRows(1);
    shData.setFrozenColumns(2);
  }

  ensurePrintSheet_(ss, 'R2');
  ensurePrintSheet_(ss, 'R4');
  return shData;
}

function getOrCreateDataSheet_() {
  const ss = getTargetSpreadsheet_();
  let sh = ss.getSheetByName(SHEET_DATA) || ss.getSheetByName(SHEET_DATA_ALT);
  if (!sh || sh.getLastRow() === 0) {
    sh = setupAllTabs();
  } else {
    ensurePrintSheet_(ss, 'R2');
    ensurePrintSheet_(ss, 'R4');
  }
  return sh;
}

function hitung14HariKerja_(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  let added = 0;
  while (added < 14) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return Utilities.formatDate(d, Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getPrintLinks_(ss) {
  const ssId = ss.getId();
  const shR2 = ensurePrintSheet_(ss, 'R2');
  const shR4 = ensurePrintSheet_(ss, 'R4');
  const mk = (gid) => ({
    gid: gid,
    sheetTabUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/edit#gid=' + gid,
    pdfPrintUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/export?format=pdf&size=A5&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25&gid=' + gid
  });
  return { R2: mk(shR2.getSheetId()), R4: mk(shR4.getSheetId()) };
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'list';
    const ss = getTargetSpreadsheet_();
    const sh = getOrCreateDataSheet_();
    const printLinks = getPrintLinks_(ss);
    const values = sh.getDataRange().getValues();
    if (values.length <= 1) {
      return jsonOut_({ ok: true, records: [], spreadsheetUrl: ss.getUrl(), printLinks: printLinks });
    }

    const records = [];
    for (let i = 1; i < values.length; i++) {
      const r = values[i];
      if (!r[0]) continue;
      records.push({
        noUjian: String(r[0]),
        nama: String(r[1] || ''),
        golongan: String(r[2] || 'C'),
        kategori: String(r[3] || 'R2'),
        permohonan: String(r[4] || 'SIM Baru'),
        hp: String(r[5] || ''),
        waktuDaftar: r[6] ? new Date(r[6]).toISOString() : '',
        status: String(r[7] || 'MENUNGGU'),
        kesalahan: String(r[9] || '').trim()
          ? String(r[9]).split(',').map((s) => s.trim()).filter(Boolean)
          : [],
        sertakanRuasJalan: String(r[10]).toUpperCase() === 'YA',
        catatan: String(r[11] || ''),
        penguji1Nama: String(r[12] || ''),
        penguji1Nrp: String(r[13] || ''),
        penguji2Nama: String(r[14] || ''),
        penguji2Nrp: String(r[15] || ''),
        waktuApprove: r[16] ? new Date(r[16]).toISOString() : '',
        kodeVerifikasi: String(r[18] || '')
      });
    }

    if (action === 'lookup' && e.parameter.noUjian) {
      const target = String(e.parameter.noUjian).trim().toUpperCase();
      const found = records.find((x) => x.noUjian.toUpperCase() === target) || null;
      return jsonOut_({ ok: true, record: found, printLinks: printLinks });
    }

    return jsonOut_({
      ok: true,
      records: records.reverse(),
      spreadsheetUrl: ss.getUrl(),
      printLinks: printLinks
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action !== 'upsert' || !body.record || !body.record.noUjian) {
      return jsonOut_({ ok: false, error: 'Payload tidak valid' });
    }

    const rec = body.record;
    const ss = getTargetSpreadsheet_();
    const sh = getOrCreateDataSheet_();
    const values = sh.getDataRange().getValues();
    const targetNo = String(rec.noUjian).trim().toUpperCase();
    let rowIdx = -1;

    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]).trim().toUpperCase() === targetNo) {
        rowIdx = i + 1;
        break;
      }
    }

    const kodeKesalahan = Array.isArray(rec.kesalahan) ? rec.kesalahan.join(', ') : '';
    const jmlKesalahan = Array.isArray(rec.kesalahan) ? rec.kesalahan.length : 0;
    const batasUlang = rec.status === 'TIDAK LULUS'
      ? hitung14HariKerja_(rec.waktuApprove || rec.waktuDaftar)
      : '';

    const rowData = [
      targetNo,
      rec.nama || '',
      rec.golongan || '',
      rec.kategori || '',
      rec.permohonan || '',
      rec.hp || '',
      rec.waktuDaftar || new Date().toISOString(),
      rec.status || 'MENUNGGU',
      jmlKesalahan,
      kodeKesalahan,
      rec.sertakanRuasJalan ? 'YA' : 'TIDAK',
      rec.catatan || '',
      rec.penguji1Nama || '',
      rec.penguji1Nrp || '',
      rec.penguji2Nama || '',
      rec.penguji2Nrp || '',
      rec.waktuApprove || '',
      batasUlang,
      rec.kodeVerifikasi || ''
    ];

    if (rowIdx > 0) {
      sh.getRange(rowIdx, 1, 1, rowData.length).setValues([rowData]);
    } else {
      sh.appendRow(rowData);
    }

    // Jika sudah dinilai (LULUS / TIDAK LULUS), otomatis isi tab Cetak_A5_R2 atau Cetak_A5_R4!
    let printInfo = null;
    if (rec.status === 'LULUS' || rec.status === 'TIDAK LULUS' || body.preparePrint) {
      printInfo = populatePrintSheet_(ss, { ...rec, noUjian: targetNo }, batasUlang);
    }

    return jsonOut_({
      ok: true,
      noUjian: targetNo,
      printInfo: printInfo
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}
