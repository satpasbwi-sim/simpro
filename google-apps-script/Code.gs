/**
 * Google Apps Script — Backend Sinkronisasi Real-Time PWA E-UPRAK SIM <-> Google Sheets
 * Terhubung otomatis dengan Google Sheet E-UPRAK SIM (4 Tab: Data, Rubrik, Golongan, Dashboard)
 */

const SHEET_DATA = 'Data_Uji_Praktik';
const SHEET_RUBRIK = 'Master_Rubrik_Kesalahan';
const SHEET_GOLONGAN = 'Master_Golongan_SIM';
const SHEET_DASHBOARD = 'Dashboard_Rekap';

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

function setupAllTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Spreadsheet aktif tidak ditemukan.');

  // 1. Tab Data_Uji_Praktik
  let shData = ss.getSheetByName(SHEET_DATA);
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
      .setBackground('#0B2545')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setWrap(true);
    shData.setFrozenRows(1);
    shData.setFrozenColumns(2);

    // Validasi dropdown & warna status otomatis
    const ruleGol = SpreadsheetApp.newDataValidation()
      .requireValueInList(['C', 'CI', 'CII', 'D', 'A', 'A_UMUM', 'BI', 'BI_UMUM', 'BII', 'BII_UMUM', 'DI'], true)
      .build();
    const ruleKat = SpreadsheetApp.newDataValidation()
      .requireValueInList(['R2', 'R4'], true)
      .build();
    const ruleStatus = SpreadsheetApp.newDataValidation()
      .requireValueInList(['MENUNGGU', 'LULUS', 'TIDAK LULUS'], true)
      .build();
    shData.getRange('C2:C1000').setDataValidation(ruleGol);
    shData.getRange('D2:D1000').setDataValidation(ruleKat);
    shData.getRange('H2:H1000').setDataValidation(ruleStatus);

    const statusRange = shData.getRange('H2:H1000');
    const rules = [
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('LULUS').setBackground('#DCFCE7').setFontColor('#15803D').setRanges([statusRange]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('TIDAK LULUS').setBackground('#FEE2E2').setFontColor('#B91C1C').setRanges([statusRange]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('MENUNGGU').setBackground('#FEF3C7').setFontColor('#B45309').setRanges([statusRange]).build()
    ];
    shData.setConditionalFormatRules(rules);
  }

  // 2. Tab Master_Rubrik_Kesalahan
  let shRubrik = ss.getSheetByName(SHEET_RUBRIK);
  if (!shRubrik) {
    shRubrik = ss.insertSheet(SHEET_RUBRIK);
    const rubrikRows = [
      ['Kode', 'Kategori', 'Materi_Uji', 'Deskripsi_Kesalahan', 'Dasar_Regulasi'],
      ['R2-01', 'R2 (C/CI/CII)', 'Uji Pengereman / Keseimbangan', 'Menyentuh / menjatuhkan 1 (satu) atau lebih patok / sensor elektronik pada lintasan pengereman', 'Kep/105/VIII/2023 Huruf D.3.a & J'],
      ['R2-02', 'R2 (C/CI/CII)', 'Uji Pengereman / Keseimbangan', 'Mengangkat / menurunkan kaki dari pijakan kaki (footstep) saat kendaraan berjalan', 'Kep/105/VIII/2023 Huruf J.2'],
      ['R2-03', 'R2 (C/CI/CII)', 'Uji Pengereman / Keseimbangan', 'Kecepatan tidak mencapai 30 km/jam atau gagal pengereman kombinasi tepat pada garis stop', 'Kep/105/VIII/2023 Huruf D.3.a'],
      ['R2-04', 'R2 (C/CI/CII)', 'Uji Pengereman / Keseimbangan', 'Tidak menurunkan kaki kiri dan/atau tidak menengok kepala ke kanan belakang saat berhenti & akan jalan', 'Kep/105/VIII/2023 Huruf D.3.a & J.3'],
      ['R2-05', 'R2 (C/CI/CII)', 'Uji U-Turn Menghindari Hambatan', 'Menyentuh / menjatuhkan patok atau keluar garis marka saat berbalik arah (U-Turn)', 'Kep/105/VIII/2023 Huruf D.3.b & J.1'],
      ['R2-06', 'R2 (C/CI/CII)', 'Uji U-Turn Menghindari Hambatan', 'Mengangkat / menurunkan kaki dari footstep saat melakukan U-Turn', 'Kep/105/VIII/2023 Huruf D.3.b & J.2'],
      ['R2-07', 'R2 (C/CI/CII)', 'Uji Tikungan Kombinasi (S)', 'Menyentuh / menjatuhkan patok atau melampaui batas marka pada tikungan kombinasi (S)', 'Kep/105/VIII/2023 Huruf D.3.c & J.1'],
      ['R2-08', 'R2 (C/CI/CII)', 'Uji Tikungan Kombinasi (S)', 'Mengangkat / menurunkan kaki dari footstep saat melintasi tikungan kombinasi (S)', 'Kep/105/VIII/2023 Huruf J.2'],
      ['R2-09', 'R2 (C/CI/CII)', 'Uji Rem Menghindar', 'Menyentuh / menjatuhkan patok saat manuver rem menghindar', 'Kep/105/VIII/2023 Huruf D.3.d & J.1'],
      ['R2-10', 'R2 (C/CI/CII)', 'Uji Rem Menghindar', 'Salah memilih arah menghindar (tidak sesuai lampu isyarat / petunjuk kanan atau kiri)', 'Kep/105/VIII/2023 Huruf D.3.d'],
      ['R2-11', 'R2 (C/CI/CII)', 'Uji Rem Menghindar', 'Gagal berhenti tepat di garis stop atau tidak menurunkan kaki kiri & menengok kanan belakang', 'Kep/105/VIII/2023 Huruf D.3.d & J.3'],
      ['R2-12', 'R2 (C/CI/CII)', 'Ketentuan Umum R2', 'Tidak dapat menyelesaikan seluruh rangkaian materi ujian praktik sesuai ketentuan', 'Kep/105/VIII/2023 Huruf J.4'],
      ['R2-13', 'R2 (C/CI/CII)', 'Ketentuan Umum R2', 'Mesin mati mendadak / kehilangan kendali / tidak mengenakan perlengkapan keselamatan uji', 'Kep/105/VIII/2023 Huruf D.2 & G.2'],
      ['R4-01', 'R4+ (A/BI/BII)', 'Persiapan & Keselamatan', 'Tidak menggunakan sabuk keselamatan (seatbelt) sebelum menjalankan kendaraan uji', 'Kep/105/VIII/2023 Huruf A.3, B.3, C.3'],
      ['R4-02', 'R4+ (A/BI/BII)', 'Uji Jalur Sempit Maju & Mundur', 'Menyentuh / menjatuhkan 1 (satu) atau lebih patok / sensor elektronik pada jalur sempit', 'Kep/105/VIII/2023 Huruf I.1'],
      ['R4-03', 'R4+ (A/BI/BII)', 'Uji Jalur Sempit Maju & Mundur', 'Kepala menengok ke belakang saat mundur di jalur sempit (wajib lewat kaca spion)', 'Kep/105/VIII/2023 Huruf I.2'],
      ['R4-04', 'R4+ (A/BI/BII)', 'Uji Jalur Sempit Maju & Mundur', 'Posisi bumper tidak sejajar / melewati garis batas start atau finish', 'Kep/105/VIII/2023 Huruf A.3.a.4'],
      ['R4-05', 'R4+ (A/BI/BII)', 'Uji Slalom / Zig-Zag Maju & Mundur', 'Menyentuh / menjatuhkan patok saat slalom / zig-zag maju atau mundur', 'Kep/105/VIII/2023 Huruf A.3.b & I.1'],
      ['R4-06', 'R4+ (A/BI/BII)', 'Uji Slalom / Zig-Zag Maju & Mundur', 'Tidak berhenti di garis stop / garis start atau keluar alur zig-zag', 'Kep/105/VIII/2023 Huruf A.3.b'],
      ['R4-07', 'R4+ (A/BI/BII)', 'Uji Parkir Seri & Paralel', 'Menyentuh / menjatuhkan patok pada area parkir seri atau parkir paralel', 'Kep/105/VIII/2023 Huruf A.3.c & I.1'],
      ['R4-08', 'R4+ (A/BI/BII)', 'Uji Parkir Seri & Paralel', 'Parkir Seri melebihi ketentuan gerakan (lebih dari 1x mundur masuk / 1x maju keluar)', 'Kep/105/VIII/2023 Huruf A.3.c.2'],
      ['R4-09', 'R4+ (A/BI/BII)', 'Uji Parkir Seri & Paralel', 'Parkir Paralel melebihi ketentuan gerakan (lebih dari 1x mundur + 1x maju masuk/keluar)', 'Kep/105/VIII/2023 Huruf A.3.c.5'],
      ['R4-10', 'R4+ (A/BI/BII)', 'Uji Tanjakan & Turunan', 'Kendaraan bergerak mundur atau mati mesin saat jalan kembali di tanjakan', 'Kep/105/VIII/2023 Huruf I.3'],
      ['R4-11', 'R4+ (A/BI/BII)', 'Uji Tanjakan & Turunan', 'Melewati / melanggar marka garis stop di tanjakan, jalan datar atas, atau turunan', 'Kep/105/VIII/2023 Huruf A.3.d'],
      ['R4-12', 'R4+ (A/BI/BII)', 'Uji Tanjakan & Turunan', 'Tidak melaksanakan prosedur berhenti (rem kaki, tarik rem tangan, netralkan transmisi)', 'Kep/105/VIII/2023 Huruf A.3.d.2-4'],
      ['R4-13', 'R4+ (A/BI/BII)', 'Ketentuan Umum R4', 'Tidak dapat menyelesaikan seluruh materi ujian praktik sesuai ketentuan', 'Kep/105/VIII/2023 Huruf I.4']
    ];
    shRubrik.getRange(1, 1, rubrikRows.length, 5).setValues(rubrikRows);
    shRubrik.getRange(1, 1, 1, 5).setBackground('#0B2545').setFontColor('#FFFFFF').setFontWeight('bold');
    shRubrik.setFrozenRows(1);
    shRubrik.autoResizeColumns(1, 5);
  }

  // 3. Tab Master_Golongan_SIM
  let shGol = ss.getSheetByName(SHEET_GOLONGAN);
  if (!shGol) {
    shGol = ss.insertSheet(SHEET_GOLONGAN);
    const golRows = [
      ['Kode', 'Golongan_SIM', 'Kategori', 'Usia_Min', 'Keterangan'],
      ['C', 'SIM C', 'R2', 17, 'Sepeda motor s.d. 250 cc / listrik'],
      ['CI', 'SIM CI', 'R2', 18, 'Sepeda motor > 250–500 cc / listrik'],
      ['CII', 'SIM CII', 'R2', 19, 'Sepeda motor > 500 cc / listrik'],
      ['D', 'SIM D', 'R2', 17, 'Kendaraan khusus Disabilitas setara SIM C'],
      ['A', 'SIM A', 'R4', 17, 'Mobil perseorangan <= 3.500 kg / listrik'],
      ['A_UMUM', 'SIM A Umum', 'R4', 20, 'Mobil umum <= 3.500 kg / listrik'],
      ['BI', 'SIM BI', 'R4', 20, 'Bus/barang perseorangan > 3.500 kg / listrik'],
      ['BI_UMUM', 'SIM BI Umum', 'R4', 22, 'Bus/barang umum > 3.500 kg / listrik'],
      ['BII', 'SIM BII', 'R4', 21, 'Alat berat/gandengan > 1.000 kg perseorangan'],
      ['BII_UMUM', 'SIM BII Umum', 'R4', 23, 'Alat berat/gandengan > 1.000 kg umum'],
      ['DI', 'SIM DI', 'R4', 17, 'Kendaraan khusus Disabilitas setara SIM A']
    ];
    shGol.getRange(1, 1, golRows.length, 5).setValues(golRows);
    shGol.getRange(1, 1, 1, 5).setBackground('#0B2545').setFontColor('#FFFFFF').setFontWeight('bold');
    shGol.setFrozenRows(1);
    shGol.autoResizeColumns(1, 5);
  }

  // 4. Tab Dashboard_Rekap
  let shDash = ss.getSheetByName(SHEET_DASHBOARD);
  if (!shDash) {
    shDash = ss.insertSheet(SHEET_DASHBOARD);
    const dashRows = [
      ['DASHBOARD REKAPITULASI UJIAN PRAKTIK SIM (E-UPRAK SIM)', '', '', '', ''],
      ['Dasar: Perpol No. 5/2021 jo. Perpol No. 2/2023 & Kep Kakorlantas Polri No. Kep/105/VIII/2023', '', '', '', ''],
      ['', '', '', '', ''],
      ['RINGKASAN KESELURUHAN', 'Jumlah', 'Persentase', '', ''],
      ['Total Peserta Terdaftar', '=COUNTA(Data_Uji_Praktik!A2:A)', '100%', '', ''],
      ['Lulus (0 Kesalahan)', '=COUNTIF(Data_Uji_Praktik!H2:H, "LULUS")', '=IFERROR(B6/(B6+B7), 0)', '', ''],
      ['Tidak Lulus (>= 1 Kesalahan)', '=COUNTIF(Data_Uji_Praktik!H2:H, "TIDAK LULUS")', '=IFERROR(B7/(B6+B7), 0)', '', ''],
      ['Menunggu Penilaian', '=COUNTIF(Data_Uji_Praktik!H2:H, "MENUNGGU")', '=IFERROR(B8/B5, 0)', '', ''],
      ['', '', '', '', ''],
      ['REKAP PER KATEGORI', 'Total', 'Lulus', 'Tidak Lulus', '% Kelulusan'],
      ['Roda 2 (R2)', '=COUNTIF(Data_Uji_Praktik!D2:D, "R2")', '=COUNTIFS(Data_Uji_Praktik!D2:D, "R2", Data_Uji_Praktik!H2:H, "LULUS")', '=COUNTIFS(Data_Uji_Praktik!D2:D, "R2", Data_Uji_Praktik!H2:H, "TIDAK LULUS")', '=IFERROR(C11/(C11+D11), 0)'],
      ['Roda 4+ (R4)', '=COUNTIF(Data_Uji_Praktik!D2:D, "R4")', '=COUNTIFS(Data_Uji_Praktik!D2:D, "R4", Data_Uji_Praktik!H2:H, "LULUS")', '=COUNTIFS(Data_Uji_Praktik!D2:D, "R4", Data_Uji_Praktik!H2:H, "TIDAK LULUS")', '=IFERROR(C12/(C12+D12), 0)']
    ];
    shDash.getRange(1, 1, dashRows.length, 5).setValues(dashRows);
    shDash.getRange('A1:E1').merge().setBackground('#0B2545').setFontColor('#FACC15').setFontWeight('bold');
    shDash.getRange('A2:E2').merge().setBackground('#134074').setFontColor('#FFFFFF');
    shDash.getRange('A4:C4').setBackground('#E2E8F0').setFontWeight('bold');
    shDash.getRange('A10:E10').setBackground('#E2E8F0').setFontWeight('bold');
    shDash.getRange('C6:C8').setNumberFormat('0%');
    shDash.getRange('E11:E12').setNumberFormat('0%');
    shDash.autoResizeColumns(1, 5);
  }

  return shData;
}

function getOrCreateDataSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_DATA);
  if (!sh || sh.getLastRow() === 0) {
    sh = setupAllTabs();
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

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'list';
    const sh = getOrCreateDataSheet_();
    const values = sh.getDataRange().getValues();
    if (values.length <= 1) {
      return jsonOut_({ ok: true, records: [], spreadsheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl() });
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
      return jsonOut_({ ok: true, record: found });
    }

    return jsonOut_({
      ok: true,
      records: records.reverse(),
      spreadsheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl()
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

    return jsonOut_({ ok: true, noUjian: targetNo });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}
