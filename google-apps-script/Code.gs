/**
 * Google Apps Script — Backend Sinkronisasi Real-Time PWA SIMPRO <-> Google Sheets
 * Satpas Polresta Banyuwangi - Pokja Praktik SIM
 * Hardened Version (v2.0):
 * - LockService concurrency protection (anti-race condition)
 * - Server-side PIN & revocable session token auth (ScriptProperties)
 * - Pemisahan aksi publik (register, lookup, publicConfig) vs petugas (assess, list, saveSettings, preparePrint)
 * - Anti-overwrite No_Ujian, anti formula-injection, preservasi angka nol depan (No WA/NRP/No Ujian)
 * - Timestamp standar WIB (+07:00), audit Log Perubahan, dukungan tab Hari Libur (14 hari kerja)
 * - Mapping kolom dinamis berbasis nama header & proteksi tab Cetak A5 (tanpa sh.clear())
 */

const TARGET_SPREADSHEET_ID = '13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE';
const SHEET_DATA = 'Data Uji Praktik';
const SHEET_DATA_ALT = 'Data_Uji_Praktik';
const SHEET_CETAK_R2 = 'Cetak A5 R2';
const SHEET_CETAK_R4 = 'Cetak A5 R4';
const SHEET_CETAK_T2_R2 = 'Cetak A5 Tahap II R2';
const SHEET_CETAK_T2_R4 = 'Cetak A5 Tahap II R4';
const SHEET_LOG = 'Log Perubahan';
const SHEET_LIBUR = 'Hari Libur';

// PROP_PIN = PIN penguji (nama propertinya warisan versi lama). PIN Admin disimpan terpisah.
// Lupa PIN Admin? Hapus properti SIMPRO_PIN_KHUSUS_ADMIN di Project Settings Apps Script.
const PROP_PIN = 'SIMPRO_ADMIN_PIN';
const PROP_PIN_ADMIN = 'SIMPRO_PIN_KHUSUS_ADMIN';
const PROP_SETTINGS = 'SIMPRO_SETTINGS_JSON';
const PROP_TOKENS = 'SIMPRO_TOKENS_JSON';
const PROP_LOGIN_FAIL = 'SIMPRO_LOGIN_FAIL_JSON';
const PROP_LAST_RESET = 'LAST_PRINT_RESET_KEY';

const DEFAULT_PIN = '1234';
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari (tetap aktif saat refresh, dicabut saat Kunci / ganti PIN)
const MAX_ACTIVE_TOKENS = 25;

const DEFAULT_SETTINGS = {
  kopBaris1: '',
  namaSatpas: 'Satpas Polresta Banyuwangi - Pokja Praktik SIM',
  alamatSatpas: 'Jl. Brawijaya No. 21 Banyuwangi • SIMPRO (Sistem Penilaian Praktik SIM Online)',
  judulA5: 'LEMBAR HASIL UJIAN PRAKTIK SIM',
  pengujiR2Default: 'AIPTU BAKHRUL ILMI, S.H.',
  pengujiR2Nrp: '',
  pengujiR4Default: 'AIPDA SRI HADI UTOMO, S.H.',
  pengujiR4Nrp: ''
};

const GOLONGAN_KATEGORI = {
  'C': 'R2',
  'CI': 'R2',
  'CII': 'R2',
  'D': 'R2',
  'A': 'R4',
  'A_UMUM': 'R4',
  'BI': 'R4',
  'BI_UMUM': 'R4',
  'BII': 'R4',
  'BII_UMUM': 'R4',
  'DI': 'R4'
};

const HEADERS = [
  'No_Ujian',
  'Nama Pemohon',
  'Golongan SIM',
  'Kategori R2/R4',
  'Jenis Permohonan',
  'No WA',
  'Waktu Daftar',
  'Status Hasil',
  'Jumlah Kesalahan',
  'Kode Kesalahan',
  'Sertakan Ruas Jalan',
  'Catatan Penguji',
  'Penguji I',
  'NRP Penguji I',
  'Penguji II',
  'NRP Penguji II',
  'Waktu Approve',
  'Batas Ujian Ulang 14 HK',
  'Kode Verifikasi',
  'Status Tahap II',
  'Jumlah Kesalahan Tahap II',
  'Kode Kesalahan Tahap II',
  'Catatan Tahap II',
  'Penguji Tahap II',
  'NRP Penguji Tahap II',
  'Waktu Approve Tahap II',
  'Batas Ujian Ulang Tahap II (14 HK)'
];

const CATATAN_T1_PETUGAS = 'Lulus Tahap I diverifikasi petugas';

const NO_UJIAN_REGEX = /^[A-Z0-9][A-Z0-9._-]{0,29}$/;

function getTargetSpreadsheet_() {
  return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==================== TIMESTAMP & SANITASI ====================

function formatWibIso_(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (isNaN(d.getTime())) {
    return Utilities.formatDate(new Date(), 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
  }
  return Utilities.formatDate(d, 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}

function getWibDateKey_(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  return Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd');
}

function getSessionCutoffWibMs_() {
  const WIB_OFFSET = 7 * 60 * 60 * 1000;
  const nowUtc = Date.now();
  const wibNow = new Date(nowUtc + WIB_OFFSET);
  const y = wibNow.getUTCFullYear();
  const m = wibNow.getUTCMonth();
  const d = wibNow.getUTCDate();
  const today00WibUtc = Date.UTC(y, m, d, 0, 0, 0, 0) - WIB_OFFSET;
  const today16WibUtc = Date.UTC(y, m, d, 16, 0, 0, 0) - WIB_OFFSET;
  // Sebelum 16.00 WIB: hanya tampilkan data tanggal hari ini (mulai 00.00 WIB)
  // Mulai 16.00 WIB ke atas: reset otomatis tampilkan hanya data pasca 16.00 WIB
  return nowUtc >= today16WibUtc ? today16WibUtc : today00WibUtc;
}

function getDayStartWibMs_() {
  return new Date(getWibDateKey_() + 'T00:00:00+07:00').getTime();
}

/** Tampil di antrean: data sesi ini, atau peserta hari ini yang belum selesai dinilai (tidak hilang pukul 16.00). */
function isSesiAktif_(rec) {
  const refIso = rec.waktuApproveTahap2 || rec.waktuApprove || rec.waktuDaftar;
  const ts = refIso ? new Date(refIso).getTime() : 0;
  const belumSelesai = rec.status === 'MENUNGGU' || (rec.status === 'LULUS' && rec.statusTahap2 === 'MENUNGGU' && !rec.lanjutanTahap2);
  return ts >= (belumSelesai ? getDayStartWibMs_() : getSessionCutoffWibMs_());
}

/**
 * Cegah Formula Injection (=, +, -, @) dan lindungi nol depan / angka panjang
 * dengan prefix apostrof (') agar Google Sheets menyimpannya sebagai Plain Text.
 */
function safeTextCell_(val, forcePlainText) {
  const s = String(val == null ? '' : val).trim();
  if (!s) return '';
  if (forcePlainText || /^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function normalizePhone_(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.indexOf('62') === 0) return '0' + digits.slice(2);
  if (digits.indexOf('8') === 0) return '0' + digits;
  return digits;
}

function normalizeHeaderKey_(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function buildColumnMap_(headerRow) {
  const map = {};
  for (let i = 0; i < headerRow.length; i++) {
    const k = normalizeHeaderKey_(headerRow[i]);
    if (k) map[k] = i;
  }
  const pick = (keys, fallback) => {
    for (let i = 0; i < keys.length; i++) {
      if (map[keys[i]] !== undefined) return map[keys[i]];
    }
    return fallback;
  };
  return {
    noUjian: pick(['no_ujian'], 0),
    nama: pick(['nama_pemohon', 'nama'], 1),
    golongan: pick(['golongan_sim', 'golongan'], 2),
    kategori: pick(['kategori_r2_r4', 'kategori'], 3),
    permohonan: pick(['jenis_permohonan', 'permohonan'], 4),
    hp: pick(['no_wa', 'hp', 'no_hp'], 5),
    waktuDaftar: pick(['waktu_daftar'], 6),
    status: pick(['status_hasil', 'status'], 7),
    jumlahKesalahan: pick(['jumlah_kesalahan'], 8),
    kodeKesalahan: pick(['kode_kesalahan'], 9),
    ruasJalan: pick(['sertakan_ruas_jalan'], 10),
    catatan: pick(['catatan_penguji', 'catatan'], 11),
    penguji1Nama: pick(['penguji_i', 'penguji_1'], 12),
    penguji1Nrp: pick(['nrp_penguji_i', 'nrp_penguji_1'], 13),
    penguji2Nama: pick(['penguji_ii', 'penguji_2'], 14),
    penguji2Nrp: pick(['nrp_penguji_ii', 'nrp_penguji_2'], 15),
    waktuApprove: pick(['waktu_approve'], 16),
    batasUlang: pick(['batas_ujian_ulang_14_hk', 'batas_ujian_ulang_14hk'], 17),
    kodeVerifikasi: pick(['kode_verifikasi'], 18),
    statusTahap2: pick(['status_tahap_ii', 'status_tahap_2'], 19),
    jumlahKesalahanTahap2: pick(['jumlah_kesalahan_tahap_ii', 'jumlah_kesalahan_tahap_2'], 20),
    kodeKesalahanTahap2: pick(['kode_kesalahan_tahap_ii', 'kode_kesalahan_tahap_2'], 21),
    catatanTahap2: pick(['catatan_tahap_ii', 'catatan_tahap_2'], 22),
    pengujiTahap2Nama: pick(['penguji_tahap_ii', 'penguji_tahap_2'], 23),
    pengujiTahap2Nrp: pick(['nrp_penguji_tahap_ii', 'nrp_penguji_tahap_2'], 24),
    waktuApproveTahap2: pick(['waktu_approve_tahap_ii', 'waktu_approve_tahap_2'], 25),
    batasUlangTahap2: pick(['batas_ujian_ulang_tahap_ii_14_hk', 'batas_ujian_ulang_tahap_2_14_hk'], 26),
    totalCols: Math.max(headerRow.length, 27)
  };
}

// ==================== AUTH & SETTINGS (ScriptProperties) ====================

// Semua properti dibaca sekali per permintaan: jatah Google untuk baca/tulis properti terbatas per hari
let PROPS_CACHE_ = null;
function props_() {
  const asli = PropertiesService.getScriptProperties();
  if (!PROPS_CACHE_) PROPS_CACHE_ = asli.getProperties();
  return {
    getProperty: (k) => (PROPS_CACHE_[k] == null ? null : PROPS_CACHE_[k]),
    setProperty: (k, v) => { asli.setProperty(k, v); PROPS_CACHE_[k] = String(v); },
    deleteProperty: (k) => {
      if (PROPS_CACHE_[k] == null) return;
      asli.deleteProperty(k);
      delete PROPS_CACHE_[k];
    }
  };
}

function getStoredPin_() {
  const props = props_();
  const pin = props.getProperty(PROP_PIN);
  if (!pin) {
    props.setProperty(PROP_PIN, DEFAULT_PIN);
    return DEFAULT_PIN;
  }
  return pin;
}

function getAdminPin_() {
  return props_().getProperty(PROP_PIN_ADMIN) || '';
}

function getStoredSettings_() {
  const props = props_();
  try {
    const raw = props.getProperty(PROP_SETTINGS);
    if (raw) {
      return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    }
  } catch (e) {}
  return Object.assign({}, DEFAULT_SETTINGS);
}

function getPublicSettings_() {
  const s = getStoredSettings_();
  return {
    kopBaris1: s.kopBaris1 || '',
    namaSatpas: s.namaSatpas || DEFAULT_SETTINGS.namaSatpas,
    alamatSatpas: s.alamatSatpas || DEFAULT_SETTINGS.alamatSatpas,
    judulA5: s.judulA5 || DEFAULT_SETTINGS.judulA5,
    pengujiR2Default: s.pengujiR2Default || DEFAULT_SETTINGS.pengujiR2Default,
    pengujiR4Default: s.pengujiR4Default || DEFAULT_SETTINGS.pengujiR4Default
  };
}

function loadTokens_() {
  const props = props_();
  const now = Date.now();
  let tokens = {};
  try {
    tokens = JSON.parse(props.getProperty(PROP_TOKENS) || '{}');
  } catch (e) {
    tokens = {};
  }
  const clean = {};
  const entries = Object.keys(tokens)
    .map((k) => ({ key: k, data: tokens[k] }))
    .filter((item) => item.data && item.data.expiresAt > now)
    .sort((a, b) => (b.data.createdAt || 0) - (a.data.createdAt || 0))
    .slice(0, MAX_ACTIVE_TOKENS);
  for (let i = 0; i < entries.length; i++) {
    clean[entries[i].key] = entries[i].data;
  }
  return clean;
}

function saveTokens_(tokens) {
  props_().setProperty(PROP_TOKENS, JSON.stringify(tokens));
}

function isValidToken_(token) {
  if (!token || typeof token !== 'string' || token.length < 16) return false;
  const tokens = loadTokens_();
  const entry = tokens[token];
  return !!(entry && entry.expiresAt > Date.now());
}

/**
 * Peran pemilik token: 'admin', 'penguji', atau '' bila tidak valid.
 * Token lama tanpa peran tetap berhak penuh hanya selama PIN Admin belum dibuat.
 */
function getTokenRole_(token) {
  if (!isValidToken_(token)) return '';
  const role = loadTokens_()[token].role;
  return role || (getAdminPin_() ? 'penguji' : 'admin');
}

/** Keadaan PIN untuk peringatan di SIMPRO Admin (tidak pernah memuat PIN-nya). */
function getPinInfo_() {
  return { adminPinSet: !!getAdminPin_(), pengujiPinDefault: getStoredPin_() === DEFAULT_PIN };
}

function adminOnlyError_() {
  return jsonOut_({ ok: false, code: 'ADMIN_ONLY', error: 'Tindakan ini hanya dapat dilakukan dari SIMPRO Admin dengan PIN Admin.' });
}

function createSessionToken_(role) {
  const tokens = loadTokens_();
  const token = Utilities.getUuid() + '-' + Utilities.getUuid().slice(0, 12);
  const now = Date.now();
  tokens[token] = {
    createdAt: now,
    expiresAt: now + TOKEN_TTL_MS
  };
  if (role) tokens[token].role = role;
  saveTokens_(tokens);
  return { token: token, expiresAt: now + TOKEN_TTL_MS };
}

function revokeToken_(token) {
  if (!token) return;
  const tokens = loadTokens_();
  if (tokens[token]) {
    delete tokens[token];
    saveTokens_(tokens);
  }
}

/** Cabut sesi satu peran setelah PIN-nya diganti; sesi Admin yang sedang dipakai dipertahankan. */
function revokeTokensByRole_(role, keepToken) {
  const tokens = loadTokens_();
  const kept = {};
  Object.keys(tokens).forEach((k) => {
    const r = tokens[k].role || 'penguji';
    if (k === keepToken) kept[k] = Object.assign({}, tokens[k], { role: 'admin' });
    else if (r !== role) kept[k] = tokens[k];
  });
  saveTokens_(kept);
}

function checkLoginThrottle_(asAdmin) {
  const props = props_();
  const now = Date.now();
  let state = { count: 0, lockedUntil: 0 };
  try {
    state = JSON.parse(props.getProperty(PROP_LOGIN_FAIL + (asAdmin ? '_ADMIN' : '')) || '{"count":0,"lockedUntil":0}');
  } catch (e) {}
  if (state.lockedUntil && now < state.lockedUntil) {
    const mins = Math.ceil((state.lockedUntil - now) / 60000);
    return { blocked: true, error: 'Terlalu banyak percobaan PIN salah. Silakan coba lagi dalam ' + mins + ' menit.' };
  }
  return { blocked: false, state: state };
}

function recordLoginFailure_(asAdmin) {
  const props = props_();
  const now = Date.now();
  let state = { count: 0, lockedUntil: 0 };
  try {
    state = JSON.parse(props.getProperty(PROP_LOGIN_FAIL + (asAdmin ? '_ADMIN' : '')) || '{"count":0,"lockedUntil":0}');
  } catch (e) {}
  if (state.lockedUntil && now >= state.lockedUntil) {
    state = { count: 0, lockedUntil: 0 };
  }
  state.count = (state.count || 0) + 1;
  if (state.count >= 5) {
    state.lockedUntil = now + 5 * 60 * 1000;
    state.count = 0;
  }
  props.setProperty(PROP_LOGIN_FAIL + (asAdmin ? '_ADMIN' : ''), JSON.stringify(state));
}

function clearLoginFailure_(asAdmin) {
  props_().deleteProperty(PROP_LOGIN_FAIL + (asAdmin ? '_ADMIN' : ''));
}

// ==================== HARI LIBUR & 14 HARI KERJA ====================

function getHolidaySet_(ss) {
  const set = {};
  const sh = ss.getSheetByName(SHEET_LIBUR);
  if (!sh || sh.getLastRow() <= 1) return set;
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i][0];
    if (!v) continue;
    if (v instanceof Date) {
      set[Utilities.formatDate(v, 'Asia/Jakarta', 'yyyy-MM-dd')] = true;
    } else {
      const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})/);
      if (m) set[m[1]] = true;
    }
  }
  return set;
}

function hitung14HariKerja_(ss, isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const holidays = getHolidaySet_(ss);
  let added = 0;
  let guard = 0;
  while (added < 14 && guard < 90) {
    guard++;
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    const key = Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd');
    if (day !== 0 && day !== 6 && !holidays[key]) {
      added++;
    }
  }
  return Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd');
}

// ==================== SHEET HELPERS ====================

/**
 * Jangan pernah memanggil sh.clear() agar format/rumus kustom Satpas tidak pernah terhapus!
 */
function ensurePrintSheet_(ss, kategori, tahap) {
  const isR2 = kategori === 'R2';
  let name;
  if (Number(tahap) === 2) {
    name = isR2 ? SHEET_CETAK_T2_R2 : SHEET_CETAK_T2_R4;
  } else {
    name = isR2 ? SHEET_CETAK_R2 : SHEET_CETAK_R4;
  }
  const sh = ss.getSheetByName(name);
  if (sh) return sh;
  return ss.insertSheet(name);
}

function findRowByText_(values, colIdx, prefix) {
  const target = String(prefix).toLowerCase();
  for (let i = 0; i < values.length; i++) {
    const val = String(values[i][colIdx] || '').trim().toLowerCase();
    if (val === target || val.indexOf(target) === 0) return i + 1;
  }
  return -1;
}

function populatePrintSheet_(ss, rec) {
  const isT2 = Number(rec.tahap) === 2;
  const isR2 = String(rec.kategori || '').toUpperCase() === 'R2';
  const sh = ensurePrintSheet_(ss, isR2 ? 'R2' : 'R4', isT2 ? 2 : 1);
  const maxRows = Math.max(Math.min(sh.getLastRow(), 20), 10);
  const allVals = sh.getRange(1, 1, maxRows, 5).getValues();
  const rNoUjian = findRowByText_(allVals, 0, 'No. Ujian');
  const rowMeta = rNoUjian > 0 ? rNoUjian : 7;

  sh.getRange(rowMeta, 3).setValue(safeTextCell_(rec.noUjian || '', true));
  SpreadsheetApp.flush();

  const ssId = ss.getId();
  const gid = sh.getSheetId();
  return {
    sheetName: sh.getName(),
    gid: gid,
    tahap: isT2 ? 2 : 1,
    sheetTabUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/edit#gid=' + gid,
    pdfPrintUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/export?format=pdf&size=A5&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25&gid=' + gid
  };
}

function getPrintLinks_(ss) {
  const ssId = ss.getId();
  const shR2 = ensurePrintSheet_(ss, 'R2', 1);
  const shR4 = ensurePrintSheet_(ss, 'R4', 1);
  const shT2R2 = ensurePrintSheet_(ss, 'R2', 2);
  const shT2R4 = ensurePrintSheet_(ss, 'R4', 2);
  const mk = (gid) => ({
    gid: gid,
    sheetTabUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/edit#gid=' + gid,
    pdfPrintUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/export?format=pdf&size=A5&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25&gid=' + gid
  });
  return {
    R2: mk(shR2.getSheetId()),
    R4: mk(shR4.getSheetId()),
    T2_R2: mk(shT2R2.getSheetId()),
    T2_R4: mk(shT2R4.getSheetId())
  };
}

function getOrCreateDataSheet_(ss) {
  let sh = ss.getSheetByName(SHEET_DATA) || ss.getSheetByName(SHEET_DATA_ALT);
  if (!sh) {
    sh = ss.insertSheet(SHEET_DATA);
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sh.getRange(1, 1, 1, HEADERS.length)
      .setBackground('#0B2545').setFontColor('#FFFFFF').setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
    sh.setFrozenRows(1);
    sh.setFrozenColumns(2);
  }
  return sh;
}

function appendAuditLog_(ss, entry) {
  let sh = ss.getSheetByName(SHEET_LOG);
  if (!sh) {
    sh = ss.insertSheet(SHEET_LOG);
    const logHeaders = [
      'Waktu Perubahan (WIB)',
      'No_Ujian',
      'Nama Pemohon',
      'Status Lama',
      'Status Baru',
      'Kesalahan Lama',
      'Kesalahan Baru',
      'Penguji',
      'Catatan'
    ];
    sh.getRange(1, 1, 1, logHeaders.length).setValues([logHeaders]);
    sh.getRange(1, 1, 1, logHeaders.length)
      .setBackground('#0B2545').setFontColor('#FFFFFF').setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  sh.appendRow([
    safeTextCell_(formatWibIso_(new Date()), true),
    safeTextCell_(entry.noUjian, true),
    safeTextCell_(entry.nama, false),
    safeTextCell_(entry.oldStatus, false),
    safeTextCell_(entry.newStatus, false),
    safeTextCell_(entry.oldKesalahan, false),
    safeTextCell_(entry.newKesalahan, false),
    safeTextCell_(entry.penguji, false),
    safeTextCell_(entry.catatan, false)
  ]);
}

function resetCetakHarian_(ss) {
  const sheets = [SHEET_CETAK_R2, SHEET_CETAK_R4, SHEET_CETAK_T2_R2, SHEET_CETAK_T2_R4];
  for (let i = 0; i < sheets.length; i++) {
    const sh = ss.getSheetByName(sheets[i]);
    if (!sh) continue;
    const maxRows = Math.max(Math.min(sh.getLastRow(), 20), 10);
    const vals = sh.getRange(1, 1, maxRows, 5).getValues();
    const rNo = findRowByText_(vals, 0, 'No. Ujian');
    const rowMeta = rNo > 0 ? rNo : 7;
    sh.getRange(rowMeta, 3).clearContent();
  }
}

function autoResetPrintSheetsIfNewDay_(ss) {
  const props = props_();
  const sessionKey = getWibDateKey_() + '_' + getSessionCutoffWibMs_();
  const lastKey = props.getProperty(PROP_LAST_RESET);
  if (lastKey !== sessionKey) {
    resetCetakHarian_(ss);
    props.setProperty(PROP_LAST_RESET, sessionKey);
  }
}

/** Waktu penilaian dari perangkat (nilai yang tertunda karena sinyal putus), maks. 7 hari ke belakang. */
function resolveAssessedAtWib_(assessedAt, waktuDaftar) {
  const now = Date.now();
  const t = assessedAt ? new Date(assessedAt).getTime() : NaN;
  const reg = waktuDaftar ? new Date(waktuDaftar).getTime() : NaN;
  const valid = !isNaN(t) && t < now && t > now - 7 * 24 * 60 * 60 * 1000 && (isNaN(reg) || t >= reg);
  return formatWibIso_(valid ? new Date(t) : new Date());
}

/**
 * Bandingkan kiriman dengan isi sheet: 'SAME' = sudah tersimpan (kiriman ulang),
 * 'CONFLICT' = sudah dinilai perangkat lain, '' = boleh disimpan.
 */
function checkAssessBase_(base, curStatus, curKode, newStatus, newKode) {
  if (!base) return '';
  const norm = (s) => String(s || 'MENUNGGU').trim().toUpperCase();
  const codes = (v) => (Array.isArray(v) ? v : String(v || '').split(','))
    .map((s) => String(s).trim().toUpperCase()).filter(Boolean).sort().join(',');
  const unchanged = norm(curStatus) === norm(base.status) && codes(curKode) === codes(base.kesalahan);
  if (unchanged) return '';
  return norm(curStatus) === norm(newStatus) && codes(curKode) === codes(newKode) ? 'SAME' : 'CONFLICT';
}

/**
 * Pendaftaran Tahap II dengan nomor baru hanya sah bila nomor asalnya (tanpa akhiran
 * -T2 / -T2U1) benar-benar LULUS Tahap I atas nama dan golongan yang sama.
 */
function findPassedTahap1_(values, colMap, targetNo, nama, golongan) {
  const clean = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');
  let baseNo = targetNo;
  while (/-T2(U\d+)?$/.test(baseNo)) {
    baseNo = baseNo.replace(/-T2(U\d+)?$/, '');
    for (let i = values.length - 1; i >= 1; i--) {
      const r = values[i];
      if (clean(r[colMap.noUjian]) !== baseNo) continue;
      const verified = r[colMap.waktuApprove] || String(r[colMap.catatan] || '').indexOf(CATATAN_T1_PETUGAS) !== -1;
      if (clean(r[colMap.status]) === 'LULUS' && verified && clean(r[colMap.nama]) === clean(nama) && clean(r[colMap.golongan]) === golongan) {
        return baseNo;
      }
    }
  }
  return '';
}

/**
 * Tahap II di hari lain didaftarkan dengan nomor baru (123 -> 123-T2, 123-T2U1).
 * Hasil: kunci peserta asal -> baris lanjutan terbaru. Hanya dibaca, Sheet tidak diubah.
 */
function buildLanjutanTahap2_(values, colMap) {
  const map = {};
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    let no = String(r[colMap.noUjian] || '').trim().toUpperCase();
    if (!/-T2(U\d+)?$/.test(no) || String(r[colMap.permohonan] || '').toLowerCase().indexOf('tahap ii') === -1) continue;
    const kode = String(r[colMap.kodeKesalahanTahap2] || '').split(',').filter((s) => s.trim());
    const lanjutan = {
      noUjian: no,
      status: String(r[colMap.statusTahap2] || 'MENUNGGU').trim(),
      jumlahKesalahan: kode.length,
      waktuApprove: r[colMap.waktuApproveTahap2] ? formatWibIso_(r[colMap.waktuApproveTahap2]) : ''
    };
    while (/-T2(U\d+)?$/.test(no)) {
      no = no.replace(/-T2(U\d+)?$/, '');
      map[kunciPeserta_(no, r[colMap.nama], r[colMap.golongan])] = lanjutan;
    }
  }
  return map;
}

/** Nomor UP-YYYYMMDD-nnn berikutnya yang belum dipakai pada tanggal yang sama. */
function nextAutoNo_(values, colMap, no) {
  const prefix = no.replace(/\d+$/, '');
  let max = 0;
  for (let i = 1; i < values.length; i++) {
    const v = String(values[i][colMap.noUjian] || '').trim().toUpperCase();
    if (v.indexOf(prefix) === 0) max = Math.max(max, parseInt(v.slice(prefix.length), 10) || 0);
  }
  return prefix + ('00' + (max + 1)).slice(max + 1 > 999 ? -String(max + 1).length : -3);
}

function kunciPeserta_(no, nama, golongan) {
  return [no, nama, golongan].map((s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ')).join('|');
}

/** Pasang lanjutan hanya bila nomor ini lulus Tahap I dan Tahap II-nya sendiri belum dinilai. */
function denganLanjutan_(rec, lanjutanMap) {
  if (rec.status === 'LULUS' && rec.statusTahap2 === 'MENUNGGU' && !rec.waktuApproveTahap2) {
    const l = lanjutanMap[kunciPeserta_(rec.noUjian, rec.nama, rec.golongan)];
    if (l) rec.lanjutanTahap2 = l;
  }
  return rec;
}

/** Nomor asal tanpa akhiran ujian ulang / Tahap II: 123-U1, 123-T2, 123-T2U1 -> 123. */
function nomorAsal_(no) {
  let s = String(no || '').trim().toUpperCase();
  while (/.-(T2(U\d+)?|U\d+)$/.test(s)) s = s.replace(/-(T2(U\d+)?|U\d+)$/, '');
  return s;
}

/** Nomor tanpa akhiran Tahap II: 123-U1-T2U1 -> 123-U1. */
function tanpaT2_(no) {
  return String(no || '').trim().toUpperCase().replace(/(-T2(U\d+)?)+$/, '');
}

function nomorBaris_(r, colMap) {
  return String(r[colMap.noUjian] || '').trim().toUpperCase();
}

/** Semua baris milik satu peserta (nomor asal, nama, dan golongan sama), urut dari yang terlama. */
function rantaiPeserta_(values, colMap, kunci) {
  const out = [];
  for (let i = 1; i < values.length; i++) {
    if (!isDibatalkan_(values[i], colMap) && kunciAsal_(values[i], colMap) === kunci) out.push(i);
  }
  return out;
}

/**
 * Peserta mendaftar lagi dengan nomor yang sudah ada. Server memilih sendiri nomor ulangnya,
 * sehingga riwayat lama tidak tertimpa dan tidak ada yang perlu mengetik akhiran.
 * Hasil: { tetap: baris } masih antre, { baru: nomor, asalT1: nomor } baris baru, atau { tolak: {...} }.
 */
function tentukanUjianUlang_(values, colMap, targetNo, rantai, tahap2) {
  const kol = (i, c) => String(values[i][c] || '').trim().toUpperCase();
  const gagal = (st) => st === 'TIDAK LULUS' || st === 'TIDAK HADIR';
  const hariIni = (v) => !!v && new Date(formatWibIso_(v)).getTime() >= getDayStartWibMs_();
  const dipakai = {};
  values.forEach((r) => { dipakai[nomorBaris_(r, colMap)] = true; });
  const kosong = (awalan) => {
    let n = 1;
    while (dipakai[awalan + n]) n++;
    return awalan + n;
  };
  const asal = nomorAsal_(targetNo);
  const tolak = (code, error) => ({ tolak: { ok: false, code: code, error: error } });

  if (rantai.some((i) => kol(i, colMap.status) === 'LULUS' && kol(i, colMap.statusTahap2) === 'LULUS')) {
    return tolak('ALREADY_PASSED_T2', 'Nomor Ujian ' + asal + ' sudah dinyatakan LULUS Tahap I & Tahap II.');
  }

  if (!tahap2) {
    const akhir = rantai[rantai.length - 1];
    const st = kol(akhir, colMap.status) || 'MENUNGGU';
    if (st === 'LULUS') {
      return tolak('PILIH_TAHAP2', 'Nomor Ujian ' + asal + ' sudah LULUS Tahap I. Untuk mengikuti atau mengulang Tahap II, ubah pilihan Jenis / Tahap Ujian menjadi Tahap II, lalu daftarkan lagi.');
    }
    if (!gagal(st) && hariIni(values[akhir][colMap.waktuDaftar])) return { tetap: akhir };
    return { baru: kosong(asal + '-U') };
  }

  const lulus = rantai.filter((i) => kol(i, colMap.status) === 'LULUS'
    && (values[i][colMap.waktuApprove] || String(values[i][colMap.catatan] || '').indexOf(CATATAN_T1_PETUGAS) !== -1));
  if (!lulus.length) {
    return tolak('T1_NOT_VERIFIED', 'Nomor Ujian ' + asal + ' belum tercatat LULUS Tahap I, jadi belum bisa mendaftar Tahap II.');
  }
  const t1 = lulus[lulus.length - 1];
  const dasar = tanpaT2_(values[t1][colMap.noUjian]);
  const baris = rantai.filter((i) => i === t1 || (i > t1 && /-T2(U\d+)?$/.test(nomorBaris_(values[i], colMap)) && kol(i, colMap.status) === 'LULUS'));
  const akhirT2 = baris[baris.length - 1];
  const st2 = kol(akhirT2, colMap.statusTahap2);
  if (!gagal(st2) && hariIni(values[akhirT2][colMap.waktuApprove] || values[akhirT2][colMap.waktuDaftar])) return { tetap: akhirT2 };
  return {
    baru: !gagal(st2) && !dipakai[dasar + '-T2'] ? dasar + '-T2' : kosong(dasar + '-T2U'),
    asalT1: nomorBaris_(values[t1], colMap)
  };
}

function kunciAsal_(r, colMap) {
  return kunciPeserta_(nomorAsal_(r[colMap.noUjian]), r[colMap.nama], r[colMap.golongan]);
}

/** Kegagalan tiap peserta (nomor asal, nama, dan golongan sama) untuk peringatan ujian ulang. */
function buildRiwayatGagal_(values, colMap) {
  const map = {};
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    const t1 = String(r[colMap.status] || '').trim() === 'TIDAK LULUS';
    const t2 = String(r[colMap.statusTahap2] || '').trim() === 'TIDAK LULUS';
    if (!t1 && !t2) continue;
    const k = kunciAsal_(r, colMap);
    (map[k] = map[k] || []).push({
      daftar: r[colMap.waktuDaftar] ? new Date(r[colMap.waktuDaftar]).getTime() : 0,
      batas1: t1 ? tanggalTeks_(r[colMap.batasUlang]) || '-' : '',
      batas2: t2 ? tanggalTeks_(r[colMap.batasUlangTahap2]) || '-' : ''
    });
  }
  return map;
}

function tanggalTeks_(v) {
  return v instanceof Date ? getWibDateKey_(v) : String(v || '').trim().slice(0, 10);
}

/** Hanya peringatan: ujian ulang lebih dari 2 kali, atau lewat batas 14 hari kerja dari kegagalan terakhir. */
function peringatanUlang_(riwayat, kunci, waktuDaftar, tahap2) {
  const daftar = waktuDaftar ? new Date(waktuDaftar).getTime() : Date.now();
  const gagal = (riwayat[kunci] || [])
    .filter((x) => (tahap2 ? x.batas2 : x.batas1) && x.daftar < daftar)
    .sort((a, b) => a.daftar - b.daftar);
  if (!gagal.length) return null;
  const batas = tahap2 ? gagal[gagal.length - 1].batas2 : gagal[gagal.length - 1].batas1;
  const lewat = batas !== '-' && getWibDateKey_(daftar) > batas ? batas : '';
  return gagal.length > 2 || lewat ? { ke: gagal.length, lewat: lewat } : null;
}

/** Record petugas lengkap dengan nomor lanjutan Tahap II dan peringatan ujian ulang. */
function recordPetugas_(r, colMap, lanjutanMap, riwayat) {
  const rec = denganLanjutan_(rowToRecord_(r, colMap, false), lanjutanMap);
  const tungguT2 = rec.status === 'LULUS' && rec.statusTahap2 === 'MENUNGGU' && !rec.lanjutanTahap2;
  if (rec.status === 'MENUNGGU' || tungguT2) {
    const p = peringatanUlang_(riwayat, kunciAsal_(r, colMap), r[colMap.waktuDaftar], tungguT2);
    if (p) rec.peringatanUlang = p;
  }
  return rec;
}

/** Pendaftaran yang dibatalkan Admin tetap ada di Sheet, tetapi tidak ikut daftar, rekap, maupun cetak. */
function isDibatalkan_(r, colMap) {
  return String(r[colMap.status] || '').trim() === 'DIBATALKAN';
}

/** Lembar penguji dibuka untuk peserta atau golongan yang sudah tidak sama dengan isi Sheet. */
function pesertaBerubah_(rec, prevRow, colMap) {
  if (!prevRow) return false;
  const gol = String(rec.golongan || '').trim().toUpperCase();
  if (gol && gol !== String(prevRow[colMap.golongan] || '').trim().toUpperCase()) return true;
  const a = rec.waktuDaftar ? new Date(rec.waktuDaftar).getTime() : NaN;
  const b = prevRow[colMap.waktuDaftar] ? new Date(prevRow[colMap.waktuDaftar]).getTime() : NaN;
  return !isNaN(a) && !isNaN(b) && Math.abs(a - b) >= 1000;
}

/** Tulis nilai Tahap II ke satu baris. Dipakai penilaian Tahap II dan penilaian dua tahap sekaligus. */
function isiTahap2_(rowData, colMap, t2) {
  rowData[colMap.statusTahap2] = t2.status;
  rowData[colMap.jumlahKesalahanTahap2] = t2.kesalahan.length;
  rowData[colMap.kodeKesalahanTahap2] = safeTextCell_(t2.kesalahan.join(', '), false);
  rowData[colMap.catatanTahap2] = safeTextCell_(t2.catatan, false);
  rowData[colMap.pengujiTahap2Nama] = safeTextCell_(t2.pengujiNama, false);
  rowData[colMap.pengujiTahap2Nrp] = safeTextCell_(t2.pengujiNrp, true);
  rowData[colMap.waktuApproveTahap2] = safeTextCell_(t2.waktu, true);
  rowData[colMap.batasUlangTahap2] = safeTextCell_(t2.batas, true);
}

function kodeTahap2_(list) {
  return (Array.isArray(list) ? list : []).map((c) => String(c || '').trim().toUpperCase()).filter((c) => /^RJ-\d{2}$/.test(c));
}

const PESAN_PESERTA_BERUBAH = 'Data peserta ini diubah Admin setelah lembar dibuka. Batalkan, lalu buka lagi dari antrean.';

function rowToRecord_(r, colMap, stripPii) {
  const rawWaktuDaftar = r[colMap.waktuDaftar];
  const rawWaktuApprove = r[colMap.waktuApprove];
  const rawWaktuApproveT2 = r[colMap.waktuApproveTahap2];
  const waktuDaftarIso = rawWaktuDaftar ? formatWibIso_(rawWaktuDaftar) : '';
  const waktuApproveIso = rawWaktuApprove ? formatWibIso_(rawWaktuApprove) : '';
  const waktuApproveT2Iso = rawWaktuApproveT2 ? formatWibIso_(rawWaktuApproveT2) : '';
  const rawKode = String(r[colMap.kodeKesalahan] || '').trim();
  const rawKodeT2 = String(r[colMap.kodeKesalahanTahap2] || '').trim();
  const statusT1 = String(r[colMap.status] || 'MENUNGGU').trim();
  const rawStatusT2 = String(r[colMap.statusTahap2] || '').trim();
  const rec = {
    noUjian: String(r[colMap.noUjian] || '').trim(),
    nama: String(r[colMap.nama] || '').trim(),
    golongan: String(r[colMap.golongan] || 'C').trim(),
    kategori: String(r[colMap.kategori] || 'R2').trim(),
    permohonan: String(r[colMap.permohonan] || 'SIM Baru').trim(),
    hp: stripPii ? '' : normalizePhone_(r[colMap.hp] || ''),
    waktuDaftar: waktuDaftarIso,
    status: statusT1,
    kesalahan: rawKode ? rawKode.split(',').map((s) => s.trim()).filter(Boolean) : [],
    sertakanRuasJalan: String(r[colMap.ruasJalan] || '').toUpperCase() === 'YA',
    catatan: String(r[colMap.catatan] || '').trim(),
    penguji1Nama: String(r[colMap.penguji1Nama] || '').trim(),
    penguji1Nrp: stripPii ? '' : String(r[colMap.penguji1Nrp] || '').trim(),
    penguji2Nama: '',
    penguji2Nrp: '',
    waktuApprove: waktuApproveIso,
    batasUjianUlang: String(r[colMap.batasUlang] || '').trim(),
    kodeVerifikasi: String(r[colMap.kodeVerifikasi] || '').trim(),
    statusTahap2: rawStatusT2 || (statusT1 === 'LULUS' ? 'MENUNGGU' : ''),
    kesalahanTahap2: rawKodeT2 ? rawKodeT2.split(',').map((s) => s.trim()).filter(Boolean) : [],
    catatanTahap2: String(r[colMap.catatanTahap2] || '').trim(),
    pengujiTahap2Nama: String(r[colMap.pengujiTahap2Nama] || '').trim(),
    pengujiTahap2Nrp: stripPii ? '' : String(r[colMap.pengujiTahap2Nrp] || '').trim(),
    waktuApproveTahap2: waktuApproveT2Iso,
    batasUjianUlangTahap2: String(r[colMap.batasUlangTahap2] || '').trim()
  };
  return rec;
}

// ==================== HTTP GET ====================

function doGet(e) {
  PROPS_CACHE_ = null;
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || 'list').trim();
    const token = String(params.token || '').trim();

    // 1. Konfigurasi publik non-sensitif
    if (action === 'publicConfig') {
      return jsonOut_({
        ok: true,
        settings: getPublicSettings_()
      });
    }

    // 2. Cek validitas sesi token petugas
    if (action === 'verifySession') {
      const valid = isValidToken_(token);
      return jsonOut_({
        ok: true,
        valid: valid,
        settings: valid ? getStoredSettings_() : getPublicSettings_()
      });
    }

    const ss = getTargetSpreadsheet_();
    const sh = getOrCreateDataSheet_(ss);

    // 3. Cek Hasil Mandiri Pemohon (PUBLIK, mencari SELURUH riwayat 24/7, PII dihapus!)
    if (action === 'lookup') {
      const target = String(params.noUjian || '').trim().toUpperCase();
      if (!target || !NO_UJIAN_REGEX.test(target)) {
        return jsonOut_({ ok: false, error: 'Format Nomor Ujian tidak valid.' });
      }
      const values = sh.getDataRange().getValues();
      if (values.length <= 1) {
        return jsonOut_({ ok: true, record: null });
      }
      const colMap = buildColumnMap_(values[0]);
      let idx = values.length - 1;
      while (idx >= 1 && nomorBaris_(values[idx], colMap) !== target) idx--;
      if (idx >= 1) {
        const rantai = rantaiPeserta_(values, colMap, kunciAsal_(values[idx], colMap));
        // Nomor asli menampilkan ujian terakhir peserta itu; tepat=1 membuka nomor itu sendiri
        if (rantai.length > 1 && target === nomorAsal_(target) && String(params.tepat || '') !== '1') {
          idx = rantai[rantai.length - 1];
          const induk = rantai.filter((i) => nomorBaris_(values[i], colMap) === tanpaT2_(values[idx][colMap.noUjian]))[0];
          if (induk && String(values[induk][colMap.status]).trim() === 'LULUS' && !values[induk][colMap.waktuApproveTahap2]) idx = induk;
        }
        const rec = denganLanjutan_(rowToRecord_(values[idx], colMap, true), buildLanjutanTahap2_(values, colMap));
        if (rantai.length > 1) {
          rec.riwayatUjian = rantai.map((i) => {
            const x = rowToRecord_(values[i], colMap, true);
            return { noUjian: x.noUjian, status: x.status, statusTahap2: x.statusTahap2, waktu: x.waktuApproveTahap2 || x.waktuApprove || x.waktuDaftar, tahap2Saja: !x.waktuApprove && /-T2(U\d+)?$/.test(x.noUjian) };
          });
        }
        // pantau=1: pemeriksaan berkala dari layar Cek Hasil, tanpa membaca pengaturan
        return jsonOut_(String(params.pantau || '') === '1' ? { ok: true, record: rec } : { ok: true, record: rec, settings: getPublicSettings_() });
      }
      return jsonOut_({ ok: true, record: null });
    }

    autoResetPrintSheetsIfNewDay_(ss);

    // 4. Daftar peserta (WAJIB token petugas agar tidak ada kebocoran data/PII publik!)
    if (action === 'list') {
      if (!isValidToken_(token)) {
        return jsonOut_({
          ok: false,
          authError: true,
          error: 'Akses daftar peserta memerlukan login PIN petugas.'
        });
      }

      const role = getTokenRole_(token);
      const scope = String(params.scope || 'session').trim();
      if (scope === 'all' && role !== 'admin') return adminOnlyError_();
      const printLinks = getPrintLinks_(ss);
      const values = sh.getDataRange().getValues();
      const cutoffMs = getSessionCutoffWibMs_();

      if (values.length <= 1) {
        return jsonOut_({
          ok: true,
          records: [],
          sessionCutoffWib: formatWibIso_(cutoffMs),
          serverNow: Date.now(),
          spreadsheetUrl: ss.getUrl(),
          printLinks: printLinks,
          pinInfo: role === 'admin' ? getPinInfo_() : undefined,
          settings: getStoredSettings_()
        });
      }

      const colMap = buildColumnMap_(values[0]);
      const lanjutanMap = buildLanjutanTahap2_(values, colMap);
      const riwayat = buildRiwayatGagal_(values, colMap);
      const allRecords = [];
      for (let i = 1; i < values.length; i++) {
        if (!String(values[i][colMap.noUjian] || '').trim() || isDibatalkan_(values[i], colMap)) continue;
        allRecords.push(recordPetugas_(values[i], colMap, lanjutanMap, riwayat));
      }

      const activeRecords = allRecords.filter(isSesiAktif_);

      const resultList = (scope === 'all' ? allRecords : activeRecords).reverse();
      return jsonOut_({
        ok: true,
        records: resultList,
        serverNow: Date.now(),
        sessionCutoffWib: formatWibIso_(cutoffMs),
        spreadsheetUrl: ss.getUrl(),
        printLinks: printLinks,
        pinInfo: role === 'admin' ? getPinInfo_() : undefined,
        settings: getStoredSettings_()
      });
    }

    return jsonOut_({ ok: false, error: 'Aksi tidak dikenal.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

// ==================== HTTP POST ====================

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (lockErr) {
    return jsonOut_({ ok: false, error: 'Server sedang sibuk memproses data lain. Silakan coba beberapa detik lagi.' });
  }

  // Dibaca setelah giliran didapat, supaya login bersamaan tidak saling menimpa
  PROPS_CACHE_ = null;
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = String(body.action || '').trim();

    // 1. LOGIN PETUGAS (Verifikasi PIN di server -> kembalikan token sesi + antrean aktif dalam 1 round-trip!)
    if (action === 'login') {
      const asAdmin = body.app === 'admin';
      const throttle = checkLoginThrottle_(asAdmin);
      if (throttle.blocked) {
        return jsonOut_({ ok: false, error: throttle.error });
      }
      const inputPin = String(body.pin || '').trim();
      const adminPin = getAdminPin_();
      // Selama PIN Admin belum dibuat, SIMPRO Admin dibuka dengan PIN penguji agar tidak terkunci
      const storedPin = asAdmin && adminPin ? adminPin : getStoredPin_();
      if (inputPin !== storedPin) {
        recordLoginFailure_(asAdmin);
        return jsonOut_({ ok: false, error: asAdmin && adminPin ? 'PIN Admin tidak sesuai.' : 'PIN petugas tidak sesuai.' });
      }
      clearLoginFailure_(asAdmin);
      const role = asAdmin ? 'admin' : (body.app === 'penguji' ? 'penguji' : '');
      const session = createSessionToken_(role);
      const resp = {
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        serverNow: Date.now(),
        settings: getStoredSettings_()
      };
      if (asAdmin) resp.pinInfo = getPinInfo_();
      if (body.includeRecords) {
        try {
          const ss = getTargetSpreadsheet_();
          const sh = getOrCreateDataSheet_(ss);
          autoResetPrintSheetsIfNewDay_(ss);
          const values = sh.getDataRange().getValues();
          const activeRecords = [];
          if (values.length > 1) {
            const colMap = buildColumnMap_(values[0]);
            const lanjutanMap = buildLanjutanTahap2_(values, colMap);
            const riwayat = buildRiwayatGagal_(values, colMap);
            for (let i = 1; i < values.length; i++) {
              if (!String(values[i][colMap.noUjian] || '').trim() || isDibatalkan_(values[i], colMap)) continue;
              const rec = recordPetugas_(values[i], colMap, lanjutanMap, riwayat);
              if (isSesiAktif_(rec)) activeRecords.push(rec);
            }
          }
          resp.records = activeRecords.reverse();
        } catch (recErr) {}
      }
      return jsonOut_(resp);
    }

    // 2. LOGOUT PETUGAS (Cabut token sesi)
    if (action === 'logout') {
      revokeToken_(String(body.token || '').trim());
      return jsonOut_({ ok: true });
    }

    // 3. SIMPAN PENGATURAN TERPUSAT (WAJIB token petugas)
    if (action === 'saveSettings') {
      const token = String(body.token || '').trim();
      if (!isValidToken_(token)) {
        return jsonOut_({ ok: false, authError: true, error: 'Sesi petugas tidak valid. Silakan login PIN kembali.' });
      }
      if (getTokenRole_(token) !== 'admin') return adminOnlyError_();

      // Periksa kedua PIN lebih dulu supaya tidak ada yang tersimpan sebagian
      const newPin = String(body.newPin || '').trim();
      const newAdminPin = String(body.newAdminPin || '').trim();
      if (newPin && (newPin.length < 4 || newPin.length > 20 || newPin === DEFAULT_PIN)) {
        return jsonOut_({ ok: false, error: 'PIN penguji baru harus 4 sampai 20 karakter dan bukan PIN bawaan.' });
      }
      if (newAdminPin && (newAdminPin.length < 6 || newAdminPin.length > 20)) {
        return jsonOut_({ ok: false, error: 'PIN Admin harus 6 sampai 20 karakter.' });
      }
      if ((newPin || newAdminPin) && (newPin || getStoredPin_()) === (newAdminPin || getAdminPin_())) {
        return jsonOut_({ ok: false, error: 'PIN Admin harus berbeda dari PIN penguji.' });
      }

      const incoming = body.settings || {};
      const current = getStoredSettings_();
      const updated = {
        kopBaris1: String(incoming.kopBaris1 != null ? incoming.kopBaris1 : current.kopBaris1).trim().slice(0, 120),
        namaSatpas: String(incoming.namaSatpas || current.namaSatpas).trim().slice(0, 120),
        alamatSatpas: String(incoming.alamatSatpas || current.alamatSatpas).trim().slice(0, 180),
        judulA5: String(incoming.judulA5 || current.judulA5).trim().slice(0, 120),
        pengujiR2Default: String(incoming.pengujiR2Default || current.pengujiR2Default).trim().slice(0, 100),
        pengujiR2Nrp: String(incoming.pengujiR2Nrp != null ? incoming.pengujiR2Nrp : current.pengujiR2Nrp).trim().slice(0, 30),
        pengujiR4Default: String(incoming.pengujiR4Default || current.pengujiR4Default).trim().slice(0, 100),
        pengujiR4Nrp: String(incoming.pengujiR4Nrp != null ? incoming.pengujiR4Nrp : current.pengujiR4Nrp).trim().slice(0, 30)
      };

      const props = props_();
      props.setProperty(PROP_SETTINGS, JSON.stringify(updated));

      if (newPin) {
        props.setProperty(PROP_PIN, newPin);
        revokeTokensByRole_('penguji', token);
      }
      if (newAdminPin) {
        props.setProperty(PROP_PIN_ADMIN, newAdminPin);
        revokeTokensByRole_('admin', token);
      }

      return jsonOut_({
        ok: true,
        pinChanged: !!(newPin || newAdminPin),
        pinInfo: getPinInfo_(),
        settings: updated
      });
    }

    const ss = getTargetSpreadsheet_();
    const sh = getOrCreateDataSheet_(ss);
    autoResetPrintSheetsIfNewDay_(ss);

    // 4. PENDAFTARAN PEMOHON (PUBLIK — hanya boleh MENAMBAH status MENUNGGU, tidak bisa menimpa data lama!)
    if (action === 'register') {
      const rec = body.record || {};
      let targetNo = String(rec.noUjian || '').trim().toUpperCase();
      if (!targetNo || !NO_UJIAN_REGEX.test(targetNo)) {
        return jsonOut_({ ok: false, error: 'Nomor Ujian hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung (maks. 30 karakter).' });
      }
      const nama = String(rec.nama || '').trim().toUpperCase().slice(0, 120);
      if (!nama) {
        return jsonOut_({ ok: false, error: 'Nama pemohon wajib diisi.' });
      }
      const golongan = String(rec.golongan || 'C').trim().toUpperCase();
      const kategori = GOLONGAN_KATEGORI[golongan];
      if (!kategori) {
        return jsonOut_({ ok: false, error: 'Golongan SIM tidak dikenali.' });
      }
      const permohonan = String(rec.permohonan || 'SIM Baru').trim().slice(0, 60);
      const isRegTahap2 = permohonan.toLowerCase().indexOf('tahap ii') !== -1;
      const hpNorm = normalizePhone_(rec.hp || '');

      const values = sh.getDataRange().getValues();
      const colMap = buildColumnMap_(values[0]);

      const dariAdmin = getTokenRole_(String(body.token || '').trim()) === 'admin';
      let asalNo = '';
      let sama = -1;
      for (let i = 1; i < values.length && sama < 0; i++) {
        if (nomorBaris_(values[i], colMap) === targetNo) sama = i;
      }

      // Nomor sudah ada: tidak pernah ditimpa. Peserta yang sama diberi nomor ulang otomatis.
      if (sama > 0) {
        const r = values[sama];
        const kunci = kunciPeserta_(nomorAsal_(targetNo), nama, golongan);
        const antre = (row, idx) => {
          const st2 = String(row[colMap.statusTahap2] || '').trim().toUpperCase();
          if (isRegTahap2 && st2 !== 'MENUNGGU') sh.getRange(idx + 1, colMap.statusTahap2 + 1).setValue('MENUNGGU');
          return jsonOut_({
            ok: true,
            isTahap2Queue: isRegTahap2,
            noUjian: nomorBaris_(row, colMap),
            waktuDaftar: formatWibIso_((isRegTahap2 && row[colMap.waktuApprove]) || row[colMap.waktuDaftar] || new Date()),
            kategori: String(row[colMap.kategori] || kategori),
            status: isRegTahap2 ? 'LULUS' : 'MENUNGGU',
            statusTahap2: isRegTahap2 ? 'MENUNGGU' : ''
          });
        };

        if (kunciAsal_(r, colMap) !== kunci) {
          // Nomor otomatis dibuat di perangkat, jadi bisa sama dengan milik peserta lain
          if (/^UP-\d{8}-\d+$/.test(targetNo)) {
            const nextNo = nextAutoNo_(values, colMap, targetNo);
            return jsonOut_({
              ok: false,
              code: 'DUPLICATE_AUTO',
              suggestedNo: nextNo,
              error: 'Nomor ' + targetNo + ' sudah dipakai peserta lain. Nomor berikutnya yang kosong: ' + nextNo + '.'
            });
          }
          return jsonOut_({
            ok: false,
            code: 'DUPLICATE_ACTIVE',
            error: 'Nomor Ujian ' + targetNo + ' sudah terdaftar dengan nama atau golongan SIM yang berbeda. Untuk ujian ulang atau Tahap II, tulis nama dan golongan persis seperti pendaftaran pertama. ' + (dariAdmin ? 'Ejaan nama bisa dilihat dan diperbaiki lewat Cek Hasil.' : 'Jika ragu, tanyakan kepada petugas.')
          });
        }

        const pilihan = tentukanUjianUlang_(values, colMap, targetNo, rantaiPeserta_(values, colMap, kunci), isRegTahap2);
        if (pilihan.tolak) return jsonOut_(pilihan.tolak);
        if (pilihan.tetap) return antre(values[pilihan.tetap], pilihan.tetap);
        if (!NO_UJIAN_REGEX.test(pilihan.baru)) {
          return jsonOut_({ ok: false, error: 'Nomor Ujian ' + targetNo + ' terlalu panjang untuk ujian ulang. Hubungi petugas Admin.' });
        }
        targetNo = pilihan.baru;
        asalNo = pilihan.asalT1 || '';
      }

      let catatanTahap2Reg = '';
      if (isRegTahap2) {
        asalNo = asalNo || findPassedTahap1_(values, colMap, targetNo, nama, golongan);
        if (asalNo) {
          catatanTahap2Reg = 'Pendaftaran Ujian Praktik Tahap II. Lulus Tahap I sesuai No. Ujian ' + asalNo;
        } else if (dariAdmin) {
          catatanTahap2Reg = 'Pendaftaran Ujian Praktik Tahap II. ' + CATATAN_T1_PETUGAS;
        } else {
          return jsonOut_({
            ok: false,
            code: 'T1_NOT_VERIFIED',
            error: 'Kelulusan Tahap I untuk nomor, nama, dan golongan SIM ini tidak ditemukan. Gunakan No. Ujian, nama, dan golongan yang sama seperti saat Tahap I, atau minta petugas Admin mendaftarkan Anda.'
          });
        }
      }

      const waktuDaftarWib = formatWibIso_(new Date());
      const newRow = new Array(colMap.totalCols).fill('');
      newRow[colMap.noUjian] = safeTextCell_(targetNo, true);
      newRow[colMap.nama] = safeTextCell_(nama, false);
      newRow[colMap.golongan] = safeTextCell_(golongan, false);
      newRow[colMap.kategori] = safeTextCell_(kategori, false);
      newRow[colMap.permohonan] = safeTextCell_(permohonan, false);
      newRow[colMap.hp] = safeTextCell_(hpNorm, true);
      newRow[colMap.waktuDaftar] = safeTextCell_(waktuDaftarWib, true);
      newRow[colMap.status] = isRegTahap2 ? 'LULUS' : 'MENUNGGU';
      newRow[colMap.jumlahKesalahan] = 0;
      newRow[colMap.kodeKesalahan] = '';
      newRow[colMap.ruasJalan] = 'TIDAK';
      newRow[colMap.catatan] = safeTextCell_(catatanTahap2Reg, false);
      newRow[colMap.penguji1Nama] = '';
      newRow[colMap.penguji1Nrp] = '';
      newRow[colMap.penguji2Nama] = '';
      newRow[colMap.penguji2Nrp] = '';
      newRow[colMap.waktuApprove] = '';
      newRow[colMap.batasUlang] = '';
      newRow[colMap.kodeVerifikasi] = '';
      newRow[colMap.statusTahap2] = isRegTahap2 ? 'MENUNGGU' : '';
      newRow[colMap.jumlahKesalahanTahap2] = 0;
      newRow[colMap.kodeKesalahanTahap2] = '';
      newRow[colMap.catatanTahap2] = '';
      newRow[colMap.pengujiTahap2Nama] = '';
      newRow[colMap.pengujiTahap2Nrp] = '';
      newRow[colMap.waktuApproveTahap2] = '';
      newRow[colMap.batasUlangTahap2] = '';

      sh.appendRow(newRow);
      return jsonOut_({
        ok: true,
        isTahap2Queue: isRegTahap2,
        noUjian: targetNo,
        nomorAsal: nomorAsal_(targetNo),
        waktuDaftar: waktuDaftarWib,
        kategori: kategori,
        status: isRegTahap2 ? 'LULUS' : 'MENUNGGU',
        statusTahap2: isRegTahap2 ? 'MENUNGGU' : '',
        peringatanUlang: peringatanUlang_(buildRiwayatGagal_(values, colMap), kunciPeserta_(nomorAsal_(targetNo), nama, golongan), waktuDaftarWib, isRegTahap2)
      });
    }

    // 4B. UBAH DATA / BATALKAN PENDAFTARAN (khusus SIMPRO Admin, selalu tercatat di Log Perubahan)
    if (action === 'ubahPeserta' || action === 'batalkanPeserta') {
      const token = String(body.token || '').trim();
      if (!isValidToken_(token)) {
        return jsonOut_({ ok: false, authError: true, error: 'Sesi petugas tidak valid. Silakan login PIN kembali.' });
      }
      if (getTokenRole_(token) !== 'admin') return adminOnlyError_();
      const targetNo = String(body.noUjian || '').trim().toUpperCase();
      const values = sh.getDataRange().getValues();
      const colMap = buildColumnMap_(values[0]);
      let idx = -1;
      for (let i = 1; i < values.length && idx < 0; i++) {
        if (targetNo && String(values[i][colMap.noUjian] || '').trim().toUpperCase() === targetNo) idx = i;
      }
      if (idx < 0) return jsonOut_({ ok: false, error: 'Data peserta ' + targetNo + ' tidak ditemukan di Google Sheets.' });
      const row = values[idx];
      const sudahDinilai = (r) => !!(r[colMap.waktuApprove] || r[colMap.waktuApproveTahap2] || String(r[colMap.status] || '').trim() === 'TIDAK LULUS');
      const kunci = kunciAsal_(row, colMap);
      const terkait = [];
      for (let i = 1; i < values.length; i++) {
        if (!isDibatalkan_(values[i], colMap) && kunciAsal_(values[i], colMap) === kunci) terkait.push(i);
      }
      const namaLama = String(row[colMap.nama] || '').trim();
      const golLama = String(row[colMap.golongan] || '').trim().toUpperCase();
      const setCell = (i, col, v) => sh.getRange(i + 1, col + 1).setValue(v);

      if (action === 'batalkanPeserta') {
        if (sudahDinilai(row)) {
          return jsonOut_({ ok: false, error: 'Peserta ini sudah dinilai, jadi tidak bisa dibatalkan. Gunakan Koreksi Nilai.' });
        }
        if (terkait.some((i) => i !== idx && String(values[i][colMap.noUjian]).trim().toUpperCase().indexOf(targetNo + '-') === 0)) {
          return jsonOut_({ ok: false, error: 'Nomor ini sudah punya nomor lanjutan. Batalkan nomor lanjutannya lebih dulu.' });
        }
        // Nomor dilepas supaya bisa dipakai lagi; tanda ~ tidak mungkin diketik sebagai nomor ujian
        const dipakai = {};
        values.forEach((r) => { dipakai[String(r[colMap.noUjian] || '').trim().toUpperCase()] = true; });
        let n = 1;
        while (dipakai[targetNo + '~BATAL' + n]) n++;
        const statusLama = String(row[colMap.status] || 'MENUNGGU').trim();
        setCell(idx, colMap.status, 'DIBATALKAN');
        setCell(idx, colMap.statusTahap2, '');
        setCell(idx, colMap.noUjian, safeTextCell_(targetNo + '~BATAL' + n, true));
        appendAuditLog_(ss, { noUjian: targetNo, nama: namaLama, oldStatus: statusLama, newStatus: 'DIBATALKAN', oldKesalahan: '', newKesalahan: '', penguji: 'SIMPRO Admin', catatan: 'Pendaftaran dibatalkan' });
        return jsonOut_({ ok: true, noUjian: targetNo });
      }

      const nama = String(body.nama || '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 120);
      const golongan = String(body.golongan || golLama).trim().toUpperCase();
      if (!nama) return jsonOut_({ ok: false, error: 'Nama pemohon wajib diisi.' });
      if (!GOLONGAN_KATEGORI[golongan]) return jsonOut_({ ok: false, error: 'Golongan SIM tidak dikenali.' });
      const gantiGol = golongan !== golLama;
      if (gantiGol && terkait.some((i) => sudahDinilai(values[i]))) {
        return jsonOut_({ ok: false, error: 'Golongan tidak bisa diubah karena peserta ini sudah dinilai dengan materi golongan lama.' });
      }
      if (nama === namaLama && !gantiGol) return jsonOut_({ ok: true, noUjian: targetNo, jumlah: 0 });
      // Nomor ulang dan Tahap II milik peserta yang sama ikut diubah supaya tetap terhubung
      terkait.forEach((i) => {
        setCell(i, colMap.nama, safeTextCell_(nama, false));
        if (gantiGol) {
          setCell(i, colMap.golongan, golongan);
          setCell(i, colMap.kategori, GOLONGAN_KATEGORI[golongan]);
        }
      });
      const ubah = [];
      if (nama !== namaLama) ubah.push('Nama: ' + namaLama + ' menjadi ' + nama);
      if (gantiGol) ubah.push('Golongan: ' + golLama + ' menjadi ' + golongan);
      const st = String(row[colMap.status] || 'MENUNGGU').trim();
      appendAuditLog_(ss, { noUjian: targetNo, nama: nama, oldStatus: st, newStatus: st, oldKesalahan: '', newKesalahan: '', penguji: 'SIMPRO Admin', catatan: 'Ubah Data (' + terkait.length + ' nomor). ' + ubah.join('; ') });
      return jsonOut_({ ok: true, noUjian: targetNo, jumlah: terkait.length });
    }

    // 5. PENILAIAN & APPROVAL PENGUJI (WAJIB token petugas!)
    if (action === 'assess') {
      const token = String(body.token || '').trim();
      if (!isValidToken_(token)) {
        return jsonOut_({ ok: false, authError: true, error: 'Sesi petugas tidak valid atau telah dikunci. Silakan masukkan PIN petugas.' });
      }
      const rec = body.record || {};
      const targetNo = String(rec.noUjian || '').trim().toUpperCase();
      if (!targetNo || !NO_UJIAN_REGEX.test(targetNo)) {
        return jsonOut_({ ok: false, error: 'Nomor Ujian tidak valid.' });
      }

      const values = sh.getDataRange().getValues();
      const colMap = buildColumnMap_(values[0]);
      let rowIdx = -1;
      let prevRow = null;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][colMap.noUjian] || '').trim().toUpperCase() === targetNo) {
          rowIdx = i + 1;
          prevRow = values[i];
          break;
        }
      }

      if (pesertaBerubah_(rec, prevRow, colMap)) {
        return jsonOut_({ ok: false, code: 'ASSESS_CONFLICT', error: PESAN_PESERTA_BERUBAH });
      }

      const rawKesalahan = Array.isArray(rec.kesalahan)
        ? rec.kesalahan.map((c) => String(c || '').trim().toUpperCase()).filter((c) => /^[A-Z0-9-]{2,12}$/.test(c))
        : [];
      const reqStatus = String(rec.status || '').trim().toUpperCase();
      let finalStatus;
      let finalKesalahan;
      if (reqStatus === 'TIDAK HADIR') {
        finalStatus = 'TIDAK HADIR';
        finalKesalahan = [];
      } else {
        finalKesalahan = rawKesalahan;
        finalStatus = finalKesalahan.length === 0 ? 'LULUS' : 'TIDAK LULUS';
      }

      const baseCheck = prevRow
        ? checkAssessBase_(body.base, prevRow[colMap.status], prevRow[colMap.kodeKesalahan], finalStatus, finalKesalahan)
        : '';
      if (baseCheck === 'CONFLICT') {
        return jsonOut_({
          ok: false,
          code: 'ASSESS_CONFLICT',
          error: 'Peserta ini sudah dinilai ' + prevRow[colMap.status] + ' dari perangkat lain. Nilai di Google Sheets tidak diubah.'
        });
      }

      // Centang Ruas Jalan: Tahap II ikut dinilai, hanya bila Tahap I LULUS dan Tahap II belum dinilai
      let t2 = null;
      if (prevRow && finalStatus === 'LULUS' && rec.nilaiTahap2) {
        const kodeT2 = kodeTahap2_(rec.nilaiTahap2.kesalahan);
        const statusT2 = kodeT2.length ? 'TIDAK LULUS' : 'LULUS';
        const cekT2 = checkAssessBase_({ status: 'MENUNGGU', kesalahan: [] }, prevRow[colMap.statusTahap2], prevRow[colMap.kodeKesalahanTahap2], statusT2, kodeT2);
        if (cekT2 === 'CONFLICT') {
          return jsonOut_({
            ok: false,
            code: 'ASSESS_CONFLICT',
            error: 'Tahap II peserta ini sudah dinilai ' + prevRow[colMap.statusTahap2] + ' dari perangkat lain. Nilai di Google Sheets tidak diubah.'
          });
        }
        if (!cekT2) {
          const t1Wib = prevRow[colMap.waktuApprove] ? formatWibIso_(prevRow[colMap.waktuApprove]) : '';
          // Koreksi peserta hari lain memakai tanggal ujian aslinya
          const waktuT2 = t1Wib && new Date(t1Wib).getTime() < getDayStartWibMs_()
            ? t1Wib
            : resolveAssessedAtWib_(body.assessedAt, prevRow[colMap.waktuApprove] || prevRow[colMap.waktuDaftar]);
          t2 = {
            status: statusT2,
            kesalahan: kodeT2,
            catatan: String(rec.catatan || '').trim().slice(0, 500),
            pengujiNama: String(rec.penguji1Nama || '').trim().slice(0, 100),
            pengujiNrp: String(rec.penguji1Nrp || '').trim().slice(0, 30),
            waktu: waktuT2,
            batas: statusT2 === 'TIDAK LULUS' ? hitung14HariKerja_(ss, waktuT2) : ''
          };
        }
      }

      if (baseCheck === 'SAME') {
        if (t2) {
          const baris = prevRow.slice();
          isiTahap2_(baris, colMap, t2);
          sh.getRange(rowIdx, 1, 1, baris.length).setValues([baris]);
          populatePrintSheet_(ss, { noUjian: targetNo, kategori: String(prevRow[colMap.kategori] || 'R2'), tahap: 2 });
        }
        const saved = rowToRecord_(prevRow, colMap, false);
        return jsonOut_({
          ok: true,
          noUjian: targetNo,
          status: saved.status,
          statusTahap2: t2 ? t2.status : saved.statusTahap2,
          waktuApproveTahap2: t2 ? t2.waktu : saved.waktuApproveTahap2,
          batasUjianUlangTahap2: t2 ? t2.batas : saved.batasUjianUlangTahap2,
          waktuApprove: saved.waktuApprove,
          batasUjianUlang: saved.batasUjianUlang,
          kodeVerifikasi: saved.kodeVerifikasi,
          printInfo: body.preparePrint ? populatePrintSheet_(ss, { noUjian: targetNo, kategori: saved.kategori, tahap: 1 }) : null
        });
      }

      if (getTokenRole_(token) !== 'admin') {
        if (!prevRow) {
          return jsonOut_({ ok: false, error: 'Data peserta ' + targetNo + ' tidak ditemukan di Google Sheets.' });
        }
        if (String(prevRow[colMap.status] || 'MENUNGGU').trim().toUpperCase() !== 'MENUNGGU') {
          return jsonOut_({ ok: false, code: 'ASSESS_CONFLICT', error: 'Nilai peserta ini sudah terkunci. Koreksi hanya dapat dilakukan dari SIMPRO Admin.' });
        }
      }

      // Koreksi mempertahankan tanggal ujian asli; waktu koreksinya ada di Log Perubahan
      const waktuApproveWib = prevRow && prevRow[colMap.waktuApprove]
        ? formatWibIso_(prevRow[colMap.waktuApprove])
        : resolveAssessedAtWib_(body.assessedAt, prevRow && prevRow[colMap.waktuDaftar]);
      const waktuDaftarWib = prevRow && prevRow[colMap.waktuDaftar]
        ? formatWibIso_(prevRow[colMap.waktuDaftar])
        : formatWibIso_(rec.waktuDaftar || new Date());

      const golongan = String((prevRow && prevRow[colMap.golongan]) || rec.golongan || 'C').trim().toUpperCase();
      const kategori = GOLONGAN_KATEGORI[golongan] || (String(rec.kategori || 'R2').toUpperCase() === 'R4' ? 'R4' : 'R2');
      const nama = String((prevRow && prevRow[colMap.nama]) || rec.nama || '').trim().toUpperCase();
      const permohonan = String((prevRow && prevRow[colMap.permohonan]) || rec.permohonan || 'SIM Baru').trim();
      const hpNorm = normalizePhone_((prevRow && prevRow[colMap.hp]) || rec.hp || '');
      const batasUlang = finalStatus === 'TIDAK LULUS' ? hitung14HariKerja_(ss, waktuApproveWib) : '';
      const kodeVerifikasi = String((prevRow && prevRow[colMap.kodeVerifikasi]) || rec.kodeVerifikasi || '').trim()
        || ('VER-' + targetNo.replace(/[^A-Z0-9]/g, '').slice(-4) + '-' + Utilities.getUuid().slice(0, 4).toUpperCase());

      const penguji1Nama = String(rec.penguji1Nama || '').trim().slice(0, 100);
      const penguji1Nrp = String(rec.penguji1Nrp || '').trim().slice(0, 30);
      const catatan = String(rec.catatan || '').trim().slice(0, 500);

      // Catat jejak audit jika penilaian yang sudah disetujui diubah kembali
      if (prevRow) {
        const oldStatus = String(prevRow[colMap.status] || 'MENUNGGU').trim();
        const oldKesalahan = String(prevRow[colMap.kodeKesalahan] || '').trim();
        if (oldStatus && oldStatus !== 'MENUNGGU') {
          appendAuditLog_(ss, {
            noUjian: targetNo,
            nama: nama,
            oldStatus: oldStatus,
            newStatus: finalStatus,
            oldKesalahan: oldKesalahan,
            newKesalahan: finalKesalahan.join(', '),
            penguji: penguji1Nama,
            catatan: catatan
          });
        }
      }

      const rowData = prevRow ? prevRow.slice() : new Array(colMap.totalCols).fill('');
      while (rowData.length < colMap.totalCols) rowData.push('');
      rowData[colMap.noUjian] = safeTextCell_(targetNo, true);
      rowData[colMap.nama] = safeTextCell_(nama, false);
      rowData[colMap.golongan] = safeTextCell_(golongan, false);
      rowData[colMap.kategori] = safeTextCell_(kategori, false);
      rowData[colMap.permohonan] = safeTextCell_(permohonan, false);
      rowData[colMap.hp] = safeTextCell_(hpNorm, true);
      rowData[colMap.waktuDaftar] = safeTextCell_(waktuDaftarWib, true);
      rowData[colMap.status] = finalStatus;
      rowData[colMap.jumlahKesalahan] = finalKesalahan.length;
      rowData[colMap.kodeKesalahan] = safeTextCell_(finalKesalahan.join(', '), false);
      rowData[colMap.ruasJalan] = rec.sertakanRuasJalan ? 'YA' : 'TIDAK';
      rowData[colMap.catatan] = safeTextCell_(catatan, false);
      rowData[colMap.penguji1Nama] = safeTextCell_(penguji1Nama, false);
      rowData[colMap.penguji1Nrp] = safeTextCell_(penguji1Nrp, true);
      rowData[colMap.penguji2Nama] = '';
      rowData[colMap.penguji2Nrp] = '';
      rowData[colMap.waktuApprove] = safeTextCell_(waktuApproveWib, true);
      rowData[colMap.batasUlang] = safeTextCell_(batasUlang, true);
      rowData[colMap.kodeVerifikasi] = safeTextCell_(kodeVerifikasi, true);
      if (finalStatus === 'LULUS' && !String(rowData[colMap.statusTahap2] || '').trim()) {
        rowData[colMap.statusTahap2] = 'MENUNGGU';
      }
      if (t2) isiTahap2_(rowData, colMap, t2);

      if (rowIdx > 0) {
        sh.getRange(rowIdx, 1, 1, rowData.length).setValues([rowData]);
      } else {
        sh.appendRow(rowData);
      }

      let printInfo = null;
      if (finalStatus === 'LULUS' || finalStatus === 'TIDAK LULUS' || body.preparePrint) {
        printInfo = populatePrintSheet_(ss, { noUjian: targetNo, kategori: kategori, tahap: 1 });
      }
      if (t2) populatePrintSheet_(ss, { noUjian: targetNo, kategori: kategori, tahap: 2 });

      return jsonOut_({
        ok: true,
        noUjian: targetNo,
        status: finalStatus,
        statusTahap2: String(rowData[colMap.statusTahap2] || ''),
        waktuApproveTahap2: t2 ? t2.waktu : undefined,
        batasUjianUlangTahap2: t2 ? t2.batas : undefined,
        waktuApprove: waktuApproveWib,
        batasUjianUlang: batasUlang,
        kodeVerifikasi: kodeVerifikasi,
        printInfo: printInfo
      });
    }

    // 5B. PENILAIAN & APPROVAL UJIAN TAHAP II — RUAS JALAN TERTENTU (WAJIB token petugas & LULUS Tahap I!)
    if (action === 'assessTahap2') {
      const token = String(body.token || '').trim();
      if (!isValidToken_(token)) {
        return jsonOut_({ ok: false, authError: true, error: 'Sesi petugas tidak valid atau telah dikunci. Silakan masukkan PIN petugas.' });
      }
      const rec = body.record || {};
      const targetNo = String(rec.noUjian || '').trim().toUpperCase();
      if (!targetNo || !NO_UJIAN_REGEX.test(targetNo)) {
        return jsonOut_({ ok: false, error: 'Nomor Ujian tidak valid.' });
      }

      const values = sh.getDataRange().getValues();
      const colMap = buildColumnMap_(values[0]);
      let rowIdx = -1;
      let prevRow = null;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][colMap.noUjian] || '').trim().toUpperCase() === targetNo) {
          rowIdx = i + 1;
          prevRow = values[i];
          break;
        }
      }
      if (!prevRow || rowIdx < 2) {
        return jsonOut_({ ok: false, error: 'Data peserta ' + targetNo + ' tidak ditemukan di Google Sheets.' });
      }
      if (pesertaBerubah_(rec, prevRow, colMap)) {
        return jsonOut_({ ok: false, code: 'ASSESS_CONFLICT', error: PESAN_PESERTA_BERUBAH });
      }
      const statusT1 = String(prevRow[colMap.status] || '').trim().toUpperCase();
      if (statusT1 !== 'LULUS') {
        return jsonOut_({ ok: false, error: 'Peserta ' + targetNo + ' belum LULUS Ujian Tahap I sehingga belum dapat dinilai pada Tahap II.' });
      }

      const rawKesalahanT2 = Array.isArray(rec.kesalahanTahap2)
        ? kodeTahap2_(rec.kesalahanTahap2)
        : [];
      const reqStatusT2 = String(rec.statusTahap2 || '').trim().toUpperCase();
      let finalStatusT2;
      let finalKesalahanT2;
      if (reqStatusT2 === 'TIDAK HADIR') {
        finalStatusT2 = 'TIDAK HADIR';
        finalKesalahanT2 = [];
      } else {
        finalKesalahanT2 = rawKesalahanT2;
        finalStatusT2 = finalKesalahanT2.length === 0 ? 'LULUS' : 'TIDAK LULUS';
      }

      const baseCheckT2 = checkAssessBase_(body.base, prevRow[colMap.statusTahap2], prevRow[colMap.kodeKesalahanTahap2], finalStatusT2, finalKesalahanT2);
      if (baseCheckT2 === 'CONFLICT') {
        return jsonOut_({
          ok: false,
          code: 'ASSESS_CONFLICT',
          error: 'Tahap II peserta ini sudah dinilai ' + prevRow[colMap.statusTahap2] + ' dari perangkat lain. Nilai di Google Sheets tidak diubah.'
        });
      }
      if (baseCheckT2 === 'SAME') {
        const saved = rowToRecord_(prevRow, colMap, false);
        return jsonOut_({
          ok: true,
          noUjian: targetNo,
          statusTahap2: saved.statusTahap2,
          waktuApproveTahap2: saved.waktuApproveTahap2,
          batasUjianUlangTahap2: saved.batasUjianUlangTahap2,
          printInfo: body.preparePrint ? populatePrintSheet_(ss, { noUjian: targetNo, kategori: saved.kategori, tahap: 2 }) : null
        });
      }

      const curT2 = String(prevRow[colMap.statusTahap2] || 'MENUNGGU').trim().toUpperCase();
      if (curT2 !== 'MENUNGGU' && getTokenRole_(token) !== 'admin') {
        return jsonOut_({ ok: false, code: 'ASSESS_CONFLICT', error: 'Nilai Tahap II peserta ini sudah terkunci. Koreksi hanya dapat dilakukan dari SIMPRO Admin.' });
      }

      const waktuApproveT2Wib = prevRow[colMap.waktuApproveTahap2]
        ? formatWibIso_(prevRow[colMap.waktuApproveTahap2])
        : resolveAssessedAtWib_(body.assessedAt, prevRow[colMap.waktuApprove] || prevRow[colMap.waktuDaftar]);
      const batasUlangT2 = finalStatusT2 === 'TIDAK LULUS' ? hitung14HariKerja_(ss, waktuApproveT2Wib) : '';
      const pengujiT2Nama = String(rec.pengujiTahap2Nama || '').trim().slice(0, 100);
      const pengujiT2Nrp = String(rec.pengujiTahap2Nrp || '').trim().slice(0, 30);
      const catatanT2 = String(rec.catatanTahap2 || '').trim().slice(0, 500);
      const nama = String(prevRow[colMap.nama] || '').trim().toUpperCase();
      const kategori = String(prevRow[colMap.kategori] || 'R2').trim().toUpperCase();

      const oldStatusT2 = String(prevRow[colMap.statusTahap2] || '').trim();
      const oldKesalahanT2 = String(prevRow[colMap.kodeKesalahanTahap2] || '').trim();
      if (oldStatusT2 && oldStatusT2 !== 'MENUNGGU') {
        appendAuditLog_(ss, {
          noUjian: targetNo,
          nama: nama,
          oldStatus: 'T2:' + oldStatusT2,
          newStatus: 'T2:' + finalStatusT2,
          oldKesalahan: oldKesalahanT2,
          newKesalahan: finalKesalahanT2.join(', '),
          penguji: pengujiT2Nama,
          catatan: '[Tahap II] ' + catatanT2
        });
      }

      const rowData = prevRow.slice();
      while (rowData.length < colMap.totalCols) rowData.push('');
      isiTahap2_(rowData, colMap, {
        status: finalStatusT2,
        kesalahan: finalKesalahanT2,
        catatan: catatanT2,
        pengujiNama: pengujiT2Nama,
        pengujiNrp: pengujiT2Nrp,
        waktu: waktuApproveT2Wib,
        batas: batasUlangT2
      });

      sh.getRange(rowIdx, 1, 1, rowData.length).setValues([rowData]);

      let printInfo = null;
      if (finalStatusT2 === 'LULUS' || finalStatusT2 === 'TIDAK LULUS' || body.preparePrint) {
        printInfo = populatePrintSheet_(ss, { noUjian: targetNo, kategori: kategori, tahap: 2 });
      }

      return jsonOut_({
        ok: true,
        noUjian: targetNo,
        statusTahap2: finalStatusT2,
        waktuApproveTahap2: waktuApproveT2Wib,
        batasUjianUlangTahap2: batasUlangT2,
        printInfo: printInfo
      });
    }

    // 6. PILIH DATA KE SHEET CETAK A5 TANPA MENIMPA DATA (WAJIB token petugas)
    if (action === 'preparePrint') {
      const token = String(body.token || '').trim();
      if (!isValidToken_(token)) {
        return jsonOut_({ ok: false, authError: true, error: 'Sesi petugas tidak valid.' });
      }
      if (getTokenRole_(token) !== 'admin') return adminOnlyError_();
      const targetNo = String(body.noUjian || '').trim().toUpperCase();
      const kategori = String(body.kategori || 'R2').trim().toUpperCase() === 'R4' ? 'R4' : 'R2';
      const tahap = Number(body.tahap) === 2 ? 2 : 1;
      if (!targetNo || !NO_UJIAN_REGEX.test(targetNo)) {
        return jsonOut_({ ok: false, error: 'Nomor Ujian tidak valid.' });
      }
      const printInfo = populatePrintSheet_(ss, { noUjian: targetNo, kategori: kategori, tahap: tahap });
      return jsonOut_({ ok: true, printInfo: printInfo });
    }

    return jsonOut_({ ok: false, error: 'Aksi tidak didukung.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
