/* =====================================================================
   SIMPRO — Sistem Penilaian Praktik SIM Online (R2 & R4)
   Satpas Polresta Banyuwangi - Pokja Praktik SIM
   Berbasis Perpol 5/2021 jo. Perpol 2/2023 & Kep Kakorlantas 105/VIII/2023
   ===================================================================== */

const STORAGE_KEY = 'simpro_records_v1';
const SETTINGS_KEY = 'simpro_settings_v1';
const AUTH_TOKEN_KEY = 'simpro_session_token_v2';
const LEGACY_AUTH_KEY = 'simpro_penguji_auth_v1';
const LOCAL_CLEAR_AFTER_KEY = 'simpro_local_clear_after_v1';
const NO_UJIAN_REGEX = /^[A-Z0-9][A-Z0-9._-]{0,29}$/;

const DEFAULT_SETTINGS = {
  kopBaris1: '',
  namaSatpas: 'Satpas Polresta Banyuwangi - Pokja Praktik SIM',
  alamatSatpas: 'Jl. Brawijaya No. 21 Banyuwangi • SIMPRO (Sistem Penilaian Praktik SIM Online)',
  judulA5: 'LEMBAR HASIL UJIAN PRAKTIK SIM',
  gasUrl: 'https://script.google.com/macros/s/AKfycbx1VIrTmG13f1SU8WO-uI4Dk5sPZ1xj6YdYzRE_aCsD3gilm4JrumzeIPuxY4mtyysWVA/exec',
  pengujiR2Default: 'AIPTU BAKHRUL ILMI, S.H.',
  pengujiR2Nrp: '',
  pengujiR4Default: 'AIPDA SRI HADI UTOMO, S.H.',
  pengujiR4Nrp: ''
};

const GSHEET_PRINT_URLS = {
  R2: {
    sheetTabUrl: 'https://docs.google.com/spreadsheets/d/13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE/edit#gid=83680773',
    pdfPrintUrl: 'https://docs.google.com/spreadsheets/d/13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE/export?format=pdf&size=A5&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25&gid=83680773'
  },
  R4: {
    sheetTabUrl: 'https://docs.google.com/spreadsheets/d/13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE/edit#gid=385669909',
    pdfPrintUrl: 'https://docs.google.com/spreadsheets/d/13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE/export?format=pdf&size=A5&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25&gid=385669909'
  }
};

let records = [];
let lastLookupRecord = null;
let historySearchCache = [];
let settings = { ...DEFAULT_SETTINGS };
let authToken = '';
let pengujiUnlocked = false;
let activeRecordNo = null;
let activeKategoriFilter = 'ALL'; // 'ALL' | 'R2' | 'R4'
let activeAntreanStatusFilter = 'ALL'; // 'ALL' | 'MENUNGGU' | 'ASSESSED'
let activeMode = 'default';       // 'default' | 'pemohon' | 'penguji' | 'penguji-r2' | 'penguji-r4'
let isInitialQueueLoading = false;
let deferredInstallPrompt = null;
let sigPad1 = null;

function getAssetBase() {
  return (window.APP_PRESET && window.APP_PRESET.assetBase) || './';
}

function isExaminerOnlyMode() {
  return activeMode === 'penguji-r2' || activeMode === 'penguji-r4';
}

function isAdminOfficerMode() {
  return pengujiUnlocked && activeMode !== 'pemohon' && !isExaminerOnlyMode();
}

function getWibDateKeyFromIso(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) return '';
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isPreviousDayRecord(rec) {
  const refIso = rec && (rec.waktuApprove || rec.waktuDaftar);
  if (!refIso) return false;
  const recDay = getWibDateKeyFromIso(refIso);
  const todayDay = getWibDateKeyFromIso(new Date().toISOString());
  return Boolean(recDay && todayDay && recDay < todayDay);
}

// -------------------- UTILITIES --------------------
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 3600);
}

function formatDateTimeID(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatDateID(dateObj) {
  if (!dateObj) return '-';
  const d = typeof dateObj === 'string' ? new Date(dateObj) : dateObj;
  if (isNaN(d.getTime())) return String(dateObj);
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
}

function normalizePhoneForWa(raw) {
  let phone = String(raw || '').replace(/[^0-9]/g, '');
  if (!phone) return '';
  if (phone.startsWith('0')) return '62' + phone.slice(1);
  if (phone.startsWith('8')) return '62' + phone;
  return phone;
}

function generateAutoNoUjian() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `UP-${y}${m}${d}-`;
  const existing = new Set(records.map((r) => r.noUjian.toUpperCase()));
  let seq = records.filter((r) => r.noUjian.toUpperCase().startsWith(prefix)).length + 1;
  while (existing.has(`${prefix}${String(seq).padStart(3, '0')}`)) {
    seq++;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

function generateVerifyCode(noUjian) {
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  const clean = String(noUjian).replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
  return `VER-${clean}-${rand}`;
}

function buildCekUrl(noUjian) {
  let dir = 'https://satpasbwi-sim.github.io/simpro/';
  if (window.location.origin && window.location.origin !== 'null') {
    const cleanPath = window.location.pathname
      .replace(/[^/]*$/, '')
      .replace(/\/(r2|r4)\/$/, '/');
    dir = `${window.location.origin}${cleanPath}`;
  }
  return `${dir}index.html?mode=pemohon&cek=${encodeURIComponent(noUjian)}`;
}

function findRecordByNo(noUjian) {
  const key = String(noUjian || '').trim().toUpperCase();
  if (!key) return null;
  const inList = records.find((r) => r.noUjian.toUpperCase() === key);
  if (inList) return inList;
  const inHistory = historySearchCache.find((r) => r.noUjian.toUpperCase() === key);
  if (inHistory) return inHistory;
  if (lastLookupRecord && lastLookupRecord.noUjian.toUpperCase() === key) {
    return lastLookupRecord;
  }
  return null;
}

// -------------------- RESET OTOMATIS HARIAN (00.00 WIB & 16.00 WIB) --------------------
function getSessionCutoffWibMs() {
  const WIB_OFFSET = 7 * 60 * 60 * 1000;
  const nowUtc = Date.now();
  const wibNow = new Date(nowUtc + WIB_OFFSET);
  const y = wibNow.getUTCFullYear();
  const m = wibNow.getUTCMonth();
  const d = wibNow.getUTCDate();
  const today00WibUtc = Date.UTC(y, m, d, 0, 0, 0, 0) - WIB_OFFSET;
  const today16WibUtc = Date.UTC(y, m, d, 16, 0, 0, 0) - WIB_OFFSET;
  return nowUtc >= today16WibUtc ? today16WibUtc : today00WibUtc;
}

function getEffectiveCutoffMs() {
  let manualClearMs = 0;
  try {
    manualClearMs = Number(localStorage.getItem(LOCAL_CLEAR_AFTER_KEY) || 0) || 0;
  } catch (e) {}
  return Math.max(getSessionCutoffWibMs(), manualClearMs);
}

function purgeExpiredDailyRecords(notify = false) {
  const cutoffMs = getEffectiveCutoffMs();
  const before = records.length;
  records = records.filter((r) => {
    const refIso = r.waktuApprove || r.waktuDaftar;
    const ts = refIso ? new Date(refIso).getTime() : 0;
    return ts >= cutoffMs;
  });
  if (records.length !== before) {
    saveLocal();
    if (activeRecordNo && !records.some((r) => r.noUjian === activeRecordNo)) {
      activeRecordNo = null;
      const formCard = document.getElementById('formPenilaianCard');
      if (formCard) formCard.style.display = 'none';
      setFloatingLiveBarVisible(false);
    }
    renderAll();
    if (notify) {
      showToast('Data tampilan harian PWA direset otomatis (16.00 WIB). Seluruh riwayat tetap tersimpan di Google Sheets.');
    }
    return true;
  }
  return false;
}

// -------------------- STORAGE & AUTH --------------------
function loadLocal() {
  // Bersihkan penyimpanan PIN plaintext versi lama jika masih ada
  try { localStorage.removeItem(LEGACY_AUTH_KEY); } catch (e) {}

  try {
    const savedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (savedSettings && typeof savedSettings === 'object') {
      delete savedSettings.pin; // Jangan pernah simpan PIN di localStorage
      settings = { ...DEFAULT_SETTINGS, ...savedSettings };
      if (!settings.gasUrl) settings.gasUrl = DEFAULT_SETTINGS.gasUrl;
    }
  } catch (e) {}

  try {
    authToken = localStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch (e) {
    authToken = '';
  }

  try {
    const savedRecords = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    records = Array.isArray(savedRecords) ? savedRecords : [];
  } catch (e) {
    records = [];
  }
  purgeExpiredDailyRecords(false);
}

function saveLocal() {
  const safeSettings = { ...settings };
  delete safeSettings.pin;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(safeSettings));
  } catch (e) {}
}

function saveAuthToken(token) {
  authToken = token || '';
  try {
    if (authToken) localStorage.setItem(AUTH_TOKEN_KEY, authToken);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch (e) {}
}

function applyServerSettings(srvSettings) {
  if (!srvSettings || typeof srvSettings !== 'object') return;
  settings = {
    ...settings,
    kopBaris1: srvSettings.kopBaris1 != null ? srvSettings.kopBaris1 : settings.kopBaris1,
    namaSatpas: srvSettings.namaSatpas || settings.namaSatpas,
    alamatSatpas: srvSettings.alamatSatpas || settings.alamatSatpas,
    judulA5: srvSettings.judulA5 || settings.judulA5,
    pengujiR2Default: srvSettings.pengujiR2Default || settings.pengujiR2Default,
    pengujiR2Nrp: srvSettings.pengujiR2Nrp != null ? srvSettings.pengujiR2Nrp : settings.pengujiR2Nrp,
    pengujiR4Default: srvSettings.pengujiR4Default || settings.pengujiR4Default,
    pengujiR4Nrp: srvSettings.pengujiR4Nrp != null ? srvSettings.pengujiR4Nrp : settings.pengujiR4Nrp
  };
  saveLocal();
  populateSettingsForm();
  const titleName = document.getElementById('headerSatpasName');
  if (titleName) titleName.textContent = settings.namaSatpas;
}

function populateSettingsForm() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
  };
  setVal('setKop1', settings.kopBaris1);
  setVal('setNamaSatpas', settings.namaSatpas);
  setVal('setAlamatSatpas', settings.alamatSatpas);
  setVal('setJudulA5', settings.judulA5);
  setVal('setPengujiR2Default', settings.pengujiR2Default);
  setVal('setPengujiR4Default', settings.pengujiR4Default);
  setVal('setPin', '');
  setVal('setGasUrl', settings.gasUrl);
}

function updateSyncIndicator(state, label) {
  const pill = document.getElementById('syncStatusPill');
  const dot = document.getElementById('syncDot');
  const txt = document.getElementById('syncText');
  if (!pill) return;
  if (activeMode === 'pemohon' || activeMode === 'penguji-r2' || activeMode === 'penguji-r4') {
    pill.style.display = 'none';
    return;
  }
  if (state === 'online') {
    pill.style.display = 'inline-flex';
    dot.classList.remove('offline');
    txt.textContent = label || 'Terhubung Google Sheets';
  } else {
    pill.style.display = 'none';
  }
}

function updateOfficerGatesUI() {
  const show = (id, visible, displayVal = 'block') => {
    const el = document.getElementById(id);
    if (el) el.style.display = visible ? displayVal : 'none';
  };
  show('pengujiLoginCard', !pengujiUnlocked);
  show('pengujiWorkspace', pengujiUnlocked);
  show('monitorLockedCard', !pengujiUnlocked);
  show('monitorContent', pengujiUnlocked);
  show('rekapLockedCard', !pengujiUnlocked);
  show('rekapContent', pengujiUnlocked);

  // Tombol kunci hanya tampil di mode admin/default (disembunyikan di Mode Pemohon serta SIMPRO R2 & R4)
  const showTopLock = isAdminOfficerMode();
  show('btnTopLock', showTopLock, 'inline-flex');

  // Sesuaikan petunjuk pencarian Tab Cek Hasil Peserta untuk Petugas Admin vs Pemohon
  const cekInp = document.getElementById('cekNoInput');
  const cekSub = document.getElementById('cekHasilSub');
  if (cekInp && cekSub) {
    if (isAdminOfficerMode()) {
      cekInp.placeholder = 'Cari No. Ujian atau Nama Pemohon (semua tanggal)...';
      cekSub.textContent = 'Mode Petugas Admin: Masukkan No. Ujian atau Nama Pemohon (termasuk riwayat hari/tanggal sebelumnya) untuk verifikasi dan cetak ulang lembar hasil A5.';
    } else {
      cekInp.placeholder = 'Masukkan No. Ujian (mis. UP-2026-001)';
      cekSub.textContent = 'Masukkan Nomor Ujian Anda atau scan QR Code pada lembar A5 untuk melihat status kelulusan, rincian evaluasi kesalahan, dan jadwal ujian ulang.';
    }
  }
}

async function loginWithPin(pin) {
  if (!settings.gasUrl) {
    return { ok: false, error: 'URL Google Apps Script belum dikonfigurasi.' };
  }
  try {
    const res = await fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', pin, includeRecords: true })
    });
    const json = await res.json();
    if (json && json.ok && json.token) {
      saveAuthToken(json.token);
      if (json.settings) applyServerSettings(json.settings);

      // Jika server langsung mengembalikan records sesi aktif (1 round-trip), pakai langsung!
      if (Array.isArray(json.records)) {
        const localSigMap = new Map(records.map((r) => [r.noUjian.toUpperCase(), r.ttd1 || '']));
        const effectiveCutoff = getEffectiveCutoffMs();
        records = json.records
          .filter((srv) => {
            const refIso = srv.waktuApprove || srv.waktuDaftar;
            const ts = refIso ? new Date(refIso).getTime() : 0;
            return ts >= effectiveCutoff;
          })
          .map((srv) => ({
            ...srv,
            ttd1: localSigMap.get(String(srv.noUjian || '').toUpperCase()) || '',
            ttd2: ''
          }))
          .sort((a, b) => String(b.waktuDaftar || '').localeCompare(String(a.waktuDaftar || '')));
        saveLocal();
        updateSyncIndicator('online', 'Terhubung Google Sheets');
        isInitialQueueLoading = false;
        unlockPengujiUI(true);
        return { ok: true };
      }

      // Buka tampilan penguji SEGERA tanpa memblokir tombol login, lalu tarik antrean di latar belakang
      isInitialQueueLoading = records.length === 0;
      unlockPengujiUI(true);
      syncPullAll(true).finally(() => {
        if (isInitialQueueLoading) {
          isInitialQueueLoading = false;
          renderAntrean();
        }
      });
      return { ok: true };
    }
    return { ok: false, error: (json && json.error) || 'PIN petugas tidak sesuai.' };
  } catch (err) {
    return { ok: false, error: 'Gagal menghubungi server verifikasi PIN. Periksa koneksi internet.' };
  }
}

async function lockPengujiSession(silent = false) {
  const oldToken = authToken;
  pengujiUnlocked = false;
  activeRecordNo = null;
  saveAuthToken('');
  records = [];
  historySearchCache = [];
  saveLocal();

  const formCard = document.getElementById('formPenilaianCard');
  if (formCard) formCard.style.display = 'none';
  setFloatingLiveBarVisible(false);
  const cekOut = document.getElementById('cekHasilOutput');
  if (cekOut) cekOut.innerHTML = '';

  updateOfficerGatesUI();
  renderAll();

  if (oldToken && settings.gasUrl) {
    fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'logout', token: oldToken })
    }).catch(() => {});
  }

  if (activeMode === 'penguji-r2' || activeMode === 'penguji-r4') {
    document.getElementById('pengujiPopup')?.classList.add('open');
  }
  if (!silent) showToast('Sesi petugas dikunci. Masukkan PIN untuk masuk kembali.');
}

function unlockPengujiUI(navigateToPenguji = false) {
  pengujiUnlocked = true;
  updateOfficerGatesUI();
  document.getElementById('pengujiPopup')?.classList.remove('open');
  if (navigateToPenguji) {
    switchTab('penguji');
  }
  renderAll();
}

// -------------------- API SYNC --------------------
async function fetchPublicConfig() {
  if (!settings.gasUrl) return;
  try {
    const res = await fetch(`${settings.gasUrl}?action=publicConfig`);
    const json = await res.json();
    if (json && json.ok && json.settings) {
      applyServerSettings(json.settings);
      updateSyncIndicator('online', 'Terhubung Google Sheets');
    }
  } catch (err) {
    updateSyncIndicator('offline');
  }
}

async function syncRegisterRecord(rec) {
  if (!settings.gasUrl) {
    return { ok: false, offline: true, error: 'URL backend belum diatur.' };
  }
  try {
    const res = await fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'register', record: rec })
    });
    const json = await res.json();
    if (json && json.ok) {
      updateSyncIndicator('online', 'Terhubung Google Sheets');
    }
    return json || { ok: false, error: 'Respon server tidak valid.' };
  } catch (err) {
    console.warn('Register gagal:', err);
    updateSyncIndicator('offline');
    return { ok: false, offline: true, error: 'Tidak dapat terhubung ke Google Sheets.' };
  }
}

async function syncAssessRecord(rec, preparePrint = false) {
  if (!settings.gasUrl || !authToken) {
    return { ok: false, authError: !authToken, error: 'Sesi petugas belum aktif.' };
  }
  try {
    const payload = {
      action: 'assess',
      token: authToken,
      preparePrint: !!preparePrint,
      record: { ...rec, ttd1: '', ttd2: '' }
    };
    const res = await fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json && json.authError) {
      await lockPengujiSession(true);
      showToast('Sesi petugas berakhir. Silakan masukkan PIN kembali.');
      return json;
    }
    if (json && json.ok) {
      updateSyncIndicator('online', 'Terhubung Google Sheets');
      return json;
    }
    return json || { ok: false, error: 'Gagal menyimpan ke Google Sheets.' };
  } catch (err) {
    console.warn('Assess gagal:', err);
    updateSyncIndicator('offline');
    return { ok: false, offline: true, error: 'Gagal menghubungi Google Sheets.' };
  }
}

async function syncPreparePrint(noUjian, kategori) {
  if (!settings.gasUrl || !authToken) return null;
  try {
    const res = await fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'preparePrint',
        token: authToken,
        noUjian,
        kategori
      })
    });
    const json = await res.json();
    if (json && json.ok) return json;
  } catch (err) {
    console.warn('Prepare print gagal:', err);
  }
  return null;
}

async function syncLookupRecord(noUjian) {
  if (!settings.gasUrl) return null;
  try {
    const res = await fetch(`${settings.gasUrl}?action=lookup&noUjian=${encodeURIComponent(noUjian)}`);
    const json = await res.json();
    if (json && json.ok) {
      if (json.settings) applyServerSettings(json.settings);
      return json.record || null;
    }
  } catch (err) {
    console.warn('Lookup server gagal:', err);
  }
  return undefined; // undefined menandakan offline/network error
}

async function syncSearchHistoryAll(query) {
  if (!settings.gasUrl || !authToken || !isAdminOfficerMode()) return null;
  const q = String(query || '').trim().toUpperCase();
  if (!q) return [];
  try {
    const res = await fetch(`${settings.gasUrl}?action=list&scope=all&token=${encodeURIComponent(authToken)}`);
    const json = await res.json();
    if (json && json.authError) {
      await lockPengujiSession(true);
      showToast('Sesi petugas berakhir. Silakan login PIN kembali.');
      return null;
    }
    if (json && json.ok && Array.isArray(json.records)) {
      if (json.settings) applyServerSettings(json.settings);
      historySearchCache = json.records;
      return json.records.filter(
        (r) =>
          String(r.noUjian || '').toUpperCase().includes(q) ||
          String(r.nama || '').toUpperCase().includes(q)
      );
    }
  } catch (err) {
    console.warn('Pencarian riwayat penuh gagal:', err);
  }
  return undefined;
}

async function syncPullAll(silent = false) {
  if (!settings.gasUrl) {
    updateSyncIndicator('offline');
    return false;
  }
  // Tanpa login petugas, hanya ambil konfigurasi publik (tanpa data peserta)
  if (!authToken) {
    await fetchPublicConfig();
    return false;
  }
  try {
    const res = await fetch(`${settings.gasUrl}?action=list&token=${encodeURIComponent(authToken)}`);
    const json = await res.json();
    if (json && json.authError) {
      await lockPengujiSession(true);
      if (!silent) showToast('Sesi petugas tidak valid. Silakan masukkan PIN kembali.');
      return false;
    }
    if (json && json.ok && Array.isArray(json.records)) {
      if (json.settings) applyServerSettings(json.settings);
      const localSigMap = new Map(records.map((r) => [r.noUjian.toUpperCase(), r.ttd1 || '']));
      const effectiveCutoff = getEffectiveCutoffMs();
      // Google Sheets menjadi sumber kebenaran sesi aktif, tetap menghormati tombol Kosongkan Cache Lokal
      records = json.records
        .filter((srv) => {
          const refIso = srv.waktuApprove || srv.waktuDaftar;
          const ts = refIso ? new Date(refIso).getTime() : 0;
          return ts >= effectiveCutoff;
        })
        .map((srv) => ({
          ...srv,
          ttd1: localSigMap.get(String(srv.noUjian || '').toUpperCase()) || '',
          ttd2: ''
        }))
        .sort((a, b) => String(b.waktuDaftar || '').localeCompare(String(a.waktuDaftar || '')));
      saveLocal();
      updateSyncIndicator('online', 'Terhubung Google Sheets');
      renderAll();
      if (!silent) showToast('Sinkronisasi Google Sheets berhasil!');
      return true;
    }
  } catch (err) {
    console.warn('Sync pull gagal:', err);
    updateSyncIndicator('offline');
    if (!silent) showToast('Gagal menghubungi Google Sheets. Periksa koneksi internet.');
  }
  return false;
}

// -------------------- SIGNATURE PAD --------------------
function initSignaturePad(canvasId) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || !canvas.getContext) {
    return {
      clear() {},
      toDataUrl() { return ''; },
      loadDataUrl() {}
    };
  }
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#0f172a';
  let drawing = false;
  let hasDrawn = false;

  function getPos(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  function start(evt) {
    evt.preventDefault();
    drawing = true;
    hasDrawn = true;
    const pos = getPos(evt);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  }

  function move(evt) {
    if (!drawing) return;
    evt.preventDefault();
    const pos = getPos(evt);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  }

  function end() {
    drawing = false;
  }

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', end);

  return {
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      hasDrawn = false;
    },
    toDataUrl() {
      return hasDrawn ? canvas.toDataURL('image/png') : '';
    },
    loadDataUrl(dataUrl) {
      this.clear();
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        hasDrawn = true;
      };
      img.src = dataUrl;
    }
  };
}

// -------------------- NAVIGATION & MODES --------------------
function switchTab(tabId) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabId}`);
  });
  updateOfficerGatesUI();
  const showFloat = tabId === 'penguji' && pengujiUnlocked && Boolean(activeRecordNo);
  setFloatingLiveBarVisible(showFloat);
  if (tabId === 'monitor' && pengujiUnlocked) renderTvBoard();
  if (tabId === 'rekap' && pengujiUnlocked) renderRekap();
  if (tabId === 'penguji' && pengujiUnlocked) renderAntrean();
}

function setKategoriFilter(kat) {
  activeKategoriFilter = kat;
  document.querySelectorAll('#kategoriFilterPills .filter-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kat === kat);
  });
  renderAntrean();
}

function applyModeAndPopups() {
  const params = new URLSearchParams(window.location.search);
  const preset = window.APP_PRESET || null;
  const urlMode = (params.get('mode') || '').toLowerCase();
  const cekParam = params.get('cek');

  activeMode = preset?.mode || urlMode || 'default';

  // Mode Pemohon (Hasil scan QR Pemohon)
  if (activeMode === 'pemohon') {
    document.body.classList.add('mode-pemohon');
    document.querySelectorAll('.officer-only').forEach((el) => {
      el.style.display = 'none';
    });
    ['btnTopQrPemohon', 'syncStatusPill', 'btnInstallPwa', 'btnAutoNo', 'btnTopLock'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const noUjianInput = document.getElementById('regNoUjian');
    if (noUjianInput) {
      noUjianInput.value = '';
      noUjianInput.placeholder = 'Masukkan Nomor Ujian Anda';
    }

    if (cekParam) {
      openCekHasil(cekParam);
    } else {
      document.getElementById('pemohonPopup').classList.add('open');
    }
    return;
  }

  // Mode Penguji R2 / R4 / Umum
  if (activeMode === 'penguji-r2' || activeMode === 'penguji-r4' || activeMode === 'penguji') {
    const isR2 = activeMode === 'penguji-r2';
    const isR4 = activeMode === 'penguji-r4';
    const namaPenguji = isR2
      ? settings.pengujiR2Default
      : isR4
      ? settings.pengujiR4Default
      : '';

    if (isR2 || isR4) {
      document.body.classList.add('mode-examiner');
      ['pengujiHeaderActions', 'syncStatusPill', 'btnTopQrPemohon', 'btnTopLock', 'btnClosePengujiPopup', 'cardBatchPrint', 'cardQuickLinks', 'cardSettings', 'rekapTableTitle', 'btnExportCsv', 'btnApproveCetak', 'a5Modal'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      const loginSub = document.getElementById('pengujiLoginSub');
      if (loginSub) {
        loginSub.textContent = 'Masukkan PIN Petugas Penguji untuk membuka lembar penilaian dan approval hasil uji praktik.';
      }
      // Hapus tab Daftar Pemohon, Cek Hasil Peserta, dan Hasil Ujian Praktik pada SIMPRO R2 & R4
      ['pemohon', 'cek-hasil', 'monitor'].forEach((tabKey) => {
        const btn = document.querySelector(`.nav-btn[data-tab="${tabKey}"]`);
        if (btn) btn.style.display = 'none';
      });
      const rekapGrid = document.getElementById('rekapGrid2');
      if (rekapGrid) rekapGrid.style.gridTemplateColumns = '1fr';
      const navRekap = document.getElementById('navBtnRekap');
      if (navRekap) {
        navRekap.innerHTML = `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg><span>Rekap</span>`;
      }
    }

    const assetBase = getAssetBase();
    if (isR2) {
      document.body.classList.add('mode-r2');
      setKategoriFilter('R2');
      document.getElementById('brandLogo').src = `${assetBase}icon-r2.svg`;
      document.getElementById('headerAppTitle').textContent = 'SIMPRO R2';
      document.getElementById('navBtnPenguji').innerHTML = `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg><span>Penilaian R2</span><span class="nav-badge" id="badgeAntrean">0</span>`;
      document.getElementById('antreanTitle').textContent = `Antrean Uji Praktik R2 • ${namaPenguji}`;
      document.getElementById('pengujiLoginTitle').textContent = 'SIMPRO R2 — Penilaian Penguji';
      document.getElementById('pengujiPopupLogo').src = `${assetBase}icon-r2.svg`;
      document.getElementById('pengujiPopupTitle').textContent = 'SIMPRO R2 • Penilaian Penguji';
    } else if (isR4) {
      document.body.classList.add('mode-r4');
      setKategoriFilter('R4');
      document.getElementById('brandLogo').src = `${assetBase}icon-r4.svg`;
      document.getElementById('headerAppTitle').textContent = 'SIMPRO R4';
      document.getElementById('navBtnPenguji').innerHTML = `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg><span>Penilaian R4</span><span class="nav-badge" id="badgeAntrean">0</span>`;
      document.getElementById('antreanTitle').textContent = `Antrean Uji Praktik R4 • ${namaPenguji}`;
      document.getElementById('pengujiLoginTitle').textContent = 'SIMPRO R4 — Penilaian Penguji';
      document.getElementById('pengujiPopupLogo').src = `${assetBase}icon-r4.svg`;
      document.getElementById('pengujiPopupTitle').textContent = 'SIMPRO R4 • Penilaian Penguji';
    }

    if (namaPenguji) {
      const badgeEl = document.getElementById('pengujiPopupBadge');
      badgeEl.textContent = namaPenguji;
      badgeEl.style.display = 'inline-block';
    }

    if (authToken) {
      unlockPengujiUI(true);
    } else {
      switchTab('penguji');
      document.getElementById('pengujiPopup').classList.add('open');
    }
    return;
  }

  // Mode Default: jika sudah punya token sesi, aktifkan akses petugas; jika belum, kunci tab petugas
  if (authToken) {
    pengujiUnlocked = true;
  }
  updateOfficerGatesUI();

  if (cekParam) {
    openCekHasil(cekParam);
  }
}

// -------------------- TAB 1: PEMOHON --------------------
function populateGolonganSelect() {
  const sel = document.getElementById('regGolongan');
  const r2 = GOLONGAN_SIM.filter((g) => g.kategori === 'R2');
  const r4 = GOLONGAN_SIM.filter((g) => g.kategori === 'R4');
  sel.innerHTML = `
    <optgroup label="Roda 2 (R2)">
      ${r2.map((g) => `<option value="${g.kode}">${g.nama} · ${g.labelSingkat || g.deskripsi}</option>`).join('')}
    </optgroup>
    <optgroup label="Roda 4 / Lebih (R4+)">
      ${r4.map((g) => `<option value="${g.kode}">${g.nama} · ${g.labelSingkat || g.deskripsi}</option>`).join('')}
    </optgroup>
  `;

  const menu = document.getElementById('regGolonganMenu');
  if (menu) {
    const mkOpts = (arr) =>
      arr
        .map(
          (g) => `
          <button type="button" class="gol-option" role="option" data-action="pick-golongan" data-kode="${escapeHtml(g.kode)}">
            <span class="gol-opt-main">
              <span class="gol-opt-name">${escapeHtml(g.nama)}</span>
              <span class="gol-opt-sub">· ${escapeHtml(g.labelSingkat || g.deskripsi)}</span>
            </span>
            <span class="gol-opt-tag ${g.kategori === 'R2' ? 'r2' : 'r4'}">${escapeHtml(g.kategori)}</span>
          </button>`
        )
        .join('');
    menu.innerHTML = `
      <div class="gol-group-title">Roda 2 (R2)</div>
      ${mkOpts(r2)}
      <div class="gol-group-title">Roda 4 / Lebih (R4+)</div>
      ${mkOpts(r4)}
    `;
  }

  updateGuidePreview();
}

function closeGolonganMenu() {
  const wrap = document.getElementById('golPickerWrap');
  const btn = document.getElementById('regGolonganBtn');
  if (wrap) wrap.classList.remove('open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function closePermohonanMenu() {
  const wrap = document.getElementById('permohonanPickerWrap');
  const btn = document.getElementById('regPermohonanBtn');
  if (wrap) wrap.classList.remove('open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function syncPermohonanPickerUI(val) {
  const targetVal = val || 'SIM Baru';
  const sel = document.getElementById('regPermohonan');
  if (sel) sel.value = targetVal;
  const menu = document.getElementById('regPermohonanMenu');
  let activeLabel = targetVal;
  if (menu) {
    menu.querySelectorAll('.gol-option').forEach((opt) => {
      const isSel = opt.dataset.val === targetVal;
      opt.classList.toggle('selected', isSel);
      opt.setAttribute('aria-selected', isSel ? 'true' : 'false');
      if (isSel && opt.dataset.label) activeLabel = opt.dataset.label;
    });
  }
  const lbl = document.getElementById('regPermohonanLabel');
  if (lbl) lbl.textContent = activeLabel;
}

function syncGolonganPickerUI(kode) {
  const info = getGolonganInfo(kode);
  const lbl = document.getElementById('regGolonganLabel');
  if (lbl) {
    lbl.textContent = `${info.nama} · ${info.labelSingkat || info.deskripsi}`;
  }
  const menu = document.getElementById('regGolonganMenu');
  if (menu) {
    menu.querySelectorAll('.gol-option').forEach((opt) => {
      const isSel = opt.dataset.kode === info.kode;
      opt.classList.toggle('selected', isSel);
      opt.setAttribute('aria-selected', isSel ? 'true' : 'false');
    });
  }
}

function updateGuidePreview() {
  const kode = document.getElementById('regGolongan').value;
  const info = getGolonganInfo(kode);
  syncGolonganPickerUI(info.kode);
  const descEl = document.getElementById('regGolonganDesc');
  if (descEl) {
    descEl.textContent = `${info.kategori} • ${info.deskripsi}`;
  }
  const badge = document.getElementById('guideBadge');
  badge.textContent = `${info.kategori} • ${info.nama}`;
  badge.className = `badge ${info.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}`;

  const rubrik = getRubrikByGolongan(kode, false);
  const materiList = rubrik.filter((s) => !s.materi.startsWith('5.') && !s.materi.startsWith('0.'));
  const container = document.getElementById('guideMateriContent');
  container.innerHTML = materiList
    .map(
      (s) => `
      <div class="guide-materi-item">
        <div class="guide-materi-title">${escapeHtml(s.materi)}</div>
        <div class="guide-materi-desc">${escapeHtml(s.ringkasan)}</div>
      </div>`
    )
    .join('');

  const pencerahan = PANDUAN_PENCERAHAN[info.kategori] || PANDUAN_PENCERAHAN.R2;
  document.getElementById('guidePencerahanList').innerHTML = pencerahan
    .map((p) => `<li>${escapeHtml(p)}</li>`)
    .join('');

  const materiCountEl = document.getElementById('guideMateriCount');
  if (materiCountEl) materiCountEl.textContent = `${materiList.length} Materi`;
  const pencerahanCountEl = document.getElementById('guidePencerahanCount');
  if (pencerahanCountEl) pencerahanCountEl.textContent = `${pencerahan.length} Poin`;
}

async function handleDaftarSubmit(e) {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]');
  const noUjian = document.getElementById('regNoUjian').value.trim().toUpperCase();
  const nama = document.getElementById('regNama').value.trim().toUpperCase();
  const golongan = document.getElementById('regGolongan').value;
  const permohonan = document.getElementById('regPermohonan').value;
  const hp = document.getElementById('regHp').value.trim();

  if (!noUjian || !nama) return;
  if (!NO_UJIAN_REGEX.test(noUjian)) {
    showToast('Nomor Ujian hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung (maks. 30 karakter).');
    return;
  }

  const info = getGolonganInfo(golongan);
  const rec = {
    noUjian,
    nama,
    golongan,
    kategori: info.kategori,
    permohonan,
    hp,
    waktuDaftar: new Date().toISOString(),
    status: 'MENUNGGU',
    kesalahan: [],
    sertakanRuasJalan: false,
    catatan: '',
    penguji1Nama: '',
    penguji1Nrp: '',
    penguji2Nama: '',
    penguji2Nrp: '',
    ttd1: '',
    ttd2: '',
    waktuApprove: '',
    kodeVerifikasi: ''
  };

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Mendaftarkan...';
  }

  const box = document.getElementById('regSuccessBox');
  const srvRes = await syncRegisterRecord(rec);

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Daftarkan Peserta Uji Praktik';
  }

  if (!srvRes.ok && !srvRes.offline) {
    box.style.display = 'block';
    const suggestHtml = srvRes.suggestedNo
      ? `<div class="btn-group" style="margin-top:8px;">
           <button type="button" class="btn btn-primary btn-sm" data-action="use-suggested-no" data-no="${escapeHtml(srvRes.suggestedNo)}">Gunakan Nomor ${escapeHtml(srvRes.suggestedNo)}</button>
         </div>`
      : '';
    box.innerHTML = `
      <div class="alert alert-warn" style="margin:0;">
        <strong>⚠️ Pendaftaran Ditolak:</strong><br/>
        ${escapeHtml(srvRes.error || 'Nomor Ujian sudah digunakan.')}
        ${suggestHtml}
      </div>`;
    showToast(srvRes.error || 'Nomor Ujian sudah terdaftar!');
    return;
  }

  if (srvRes.waktuDaftar) rec.waktuDaftar = srvRes.waktuDaftar;
  if (pengujiUnlocked) {
    records = [rec, ...records.filter((r) => r.noUjian.toUpperCase() !== noUjian)];
    saveLocal();
    renderAll();
  }
  lastLookupRecord = { ...rec, hp: '' };

  const cekUrl = buildCekUrl(noUjian);
  box.style.display = 'block';
  box.innerHTML = `
    <div class="alert alert-ok" style="display:flex; gap:14px; align-items:center; justify-content:space-between; flex-wrap:wrap;">
      <div style="flex:1; min-width:200px;">
        <strong>✅ Pendaftaran Berhasil!</strong><br/>
        No. Ujian: <strong>${escapeHtml(noUjian)}</strong> • ${escapeHtml(nama)} (${escapeHtml(info.nama)} / ${escapeHtml(info.kategori)})<br/>
        <small>Silakan menuju lapangan uji praktik ${escapeHtml(info.kategori)}. Simpan / screenshot <strong>No. Ujian</strong> Anda — setelah dinilai penguji, cek hasil di menu <strong>Cek Hasil Peserta</strong> atau scan QR di samping.</small>
        <div class="btn-group" style="margin-top:8px;">
          <button type="button" class="btn btn-primary btn-sm" data-action="cek-hasil" data-no="${escapeHtml(noUjian)}">Lihat Status Saya</button>
        </div>
      </div>
      <div style="text-align:center; background:#fff; padding:6px; border-radius:8px; border:1px solid #bbf7d0;">
        ${generateQRSvg(cekUrl, 86)}
        <div style="font-size:0.68rem; font-weight:700; color:#166534;">QR Cek Hasil</div>
      </div>
    </div>
  `;

  document.getElementById('formDaftar').reset();
  if (activeMode !== 'pemohon') {
    document.getElementById('regNoUjian').value = generateAutoNoUjian();
  }
  syncPermohonanPickerUI('SIM Baru');
  updateGuidePreview();
  showToast(`Peserta ${noUjian} berhasil didaftarkan!`);
}

// -------------------- TAB 2: CEK HASIL PESERTA (24/7 SERVER LOOKUP) --------------------
function openCekHasil(noUjian) {
  switchTab('cek-hasil');
  const inp = document.getElementById('cekNoInput');
  if (inp) inp.value = noUjian;
  renderCekHasil(noUjian);
}

async function renderCekHasil(noQuery, preselectedRec = null) {
  const q = String(noQuery || '').trim().toUpperCase();
  const out = document.getElementById('cekHasilOutput');
  if (!q && !preselectedRec) {
    out.innerHTML = '';
    return;
  }

  const adminMode = isAdminOfficerMode();
  let rec = preselectedRec;

  if (!rec) {
    if (!adminMode && !NO_UJIAN_REGEX.test(q)) {
      out.innerHTML = `
        <div class="card">
          <div class="alert alert-warn" style="margin:0;">
            Format Nomor Ujian tidak valid. Pastikan hanya berisi huruf, angka, atau tanda hubung.
          </div>
        </div>`;
      return;
    }

    if (adminMode && q.length < 2) {
      out.innerHTML = `
        <div class="card">
          <div class="alert alert-warn" style="margin:0;">
            Ketik minimal 2 karakter No. Ujian atau Nama Pemohon untuk mencari di arsip Google Sheets.
          </div>
        </div>`;
      return;
    }

    out.innerHTML = `
      <div class="card">
        <div class="alert alert-info" style="margin:0;">🔎 Mencari hasil ujian <strong>${escapeHtml(q)}</strong> dari server Satpas...</div>
      </div>`;

    // 1. Jika format cocok No. Ujian, cek lookup cepat 24/7 terlebih dahulu
    if (NO_UJIAN_REGEX.test(q)) {
      const lookedUp = await syncLookupRecord(q);
      if (lookedUp === undefined) {
        rec = findRecordByNo(q);
      } else if (lookedUp) {
        // Perkaya dengan data lokal/arsip petugas bila ada (mis. NRP penguji)
        const cached = findRecordByNo(lookedUp.noUjian);
        rec = cached ? { ...lookedUp, penguji1Nrp: cached.penguji1Nrp || lookedUp.penguji1Nrp || '' } : lookedUp;
        lastLookupRecord = rec;
      }
    }

    // 2. Khusus Petugas Admin: jika tidak ditemukan lewat exact No. Ujian (mis. mencari berdasarkan NAMA atau sebagian No. Ujian lintas tanggal), cari ke seluruh riwayat Google Sheets
    if (!rec && adminMode) {
      const matches = await syncSearchHistoryAll(q);
      if (matches && matches.length === 1) {
        rec = matches[0];
        lastLookupRecord = rec;
      } else if (matches && matches.length > 1) {
        renderAdminHistoryMatches(q, matches);
        return;
      }
    }
  } else {
    lastLookupRecord = rec;
  }

  if (!rec) {
    out.innerHTML = `
      <div class="card">
        <div class="alert alert-warn" style="margin:0;">
          ${adminMode
            ? `Data peserta dengan kata kunci <strong>${escapeHtml(q)}</strong> tidak ditemukan pada seluruh riwayat Google Sheets.`
            : `Nomor Ujian <strong>${escapeHtml(q)}</strong> tidak ditemukan. Pastikan penulisan benar lalu coba lagi.`}
        </div>
      </div>`;
    return;
  }

  const info = getGolonganInfo(rec.golongan);
  const isPrevDay = isPreviousDayRecord(rec);
  const heroClass =
    rec.status === 'LULUS'
      ? 'lulus'
      : rec.status === 'TIDAK LULUS'
      ? 'tidak'
      : rec.status === 'TIDAK HADIR'
      ? 'tidak-hadir'
      : 'menunggu';
  const heroLabel =
    rec.status === 'LULUS'
      ? '✅ DINYATAKAN LULUS'
      : rec.status === 'TIDAK LULUS'
      ? '❌ BELUM LULUS (TIDAK LULUS)'
      : rec.status === 'TIDAK HADIR'
      ? '⚪ PESERTA TIDAK HADIR'
      : '⏳ MENUNGGU PENILAIAN PENGUJI';

  const archiveNoticeHtml = adminMode && isPrevDay && (rec.status === 'LULUS' || rec.status === 'TIDAK LULUS')
    ? `<div class="alert alert-info">
         <strong>📅 Arsip Riwayat Lintas Hari (Terverifikasi Google Sheets):</strong><br/>
         Hasil ujian ini berasal dari tanggal <strong>${escapeHtml(formatDateID(rec.waktuApprove || rec.waktuDaftar))}</strong>. Cocokkan identitas e-KTP pemohon sebelum melakukan cetak ulang lembar A5.
       </div>`
    : '';

  let detailHtml = '';
  if (rec.status === 'MENUNGGU') {
    detailHtml = `
      <div class="alert alert-info">
        Peserta sudah terdaftar pada antrean uji praktik <strong>${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong>. Hasil akan tampil otomatis segera setelah penguji praktik melakukan penilaian dan approval.
      </div>`;
  } else if (rec.status === 'TIDAK HADIR') {
    detailHtml = `
      <div class="alert alert-warn">
        Peserta tercatat <strong>TIDAK HADIR</strong> pada sesi uji praktik <strong>${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong>. Silakan hubungi petugas Satpas untuk penjadwalan ulang.
      </div>`;
  } else if (rec.status === 'LULUS') {
    detailHtml = `
      <div class="alert alert-ok">
        <strong>Selamat!</strong> Anda tidak melakukan kesalahan pada seluruh materi uji praktik <strong>${escapeHtml(info.nama)}</strong> (0 pelanggaran).<br/>
        Silakan tunjukkan kepada petugas uji praktik untuk dicetak bukti lulus ini dan selanjutnya menuju loket (Pencetakan &amp; Penyerahan SIM) untuk mengambil SIM.
      </div>`;
  } else {
    const batasUlang = rec.batasUjianUlang || hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar);
    const batasKey = typeof batasUlang === 'string' ? batasUlang.slice(0, 10) : getWibDateKeyFromIso(batasUlang.toISOString());
    const todayKey = getWibDateKeyFromIso(new Date().toISOString());
    const isExpiredRetest = Boolean(batasKey && todayKey && todayKey > batasKey);
    const kesalahanItems = (rec.kesalahan || []).map((kode) => findKesalahanByKode(kode)).filter(Boolean);
    detailHtml = `
      <div class="alert alert-warn">
        <strong>Informasi Ujian Ulang (Perpol 5/2021 Pasal 19 ayat 4 &amp; Kep/105/VIII/2023 Huruf M):</strong><br/>
        ${isExpiredRetest
          ? `⚠️ Masa tenggang ujian praktik ulang <strong>14 hari kerja</strong> telah berakhir pada <strong>${escapeHtml(formatDateID(batasUlang))}</strong>. Pemohon wajib mendaftar ulang dari awal sesuai ketentuan yang berlaku.`
          : `Anda diberikan kesempatan mengikuti ujian praktik ulang paling banyak <strong>2 (dua) kali</strong> dalam tenggang waktu <strong>14 hari kerja</strong>, paling lambat sampai dengan: <strong>${escapeHtml(formatDateID(batasUlang))}</strong>.`}
      </div>
      <h4 style="color:var(--navy); margin:12px 0 8px;">Rincian Kesalahan yang Dilanggar &amp; Saran Perbaikan (${kesalahanItems.length} poin):</h4>
      ${kesalahanItems
        .map(
          (k) => `
        <div class="advice-item">
          <div><span class="rubrik-code" style="background:var(--red); color:#fff;">${escapeHtml(k.kode)}</span> <strong>${escapeHtml(k.teks)}</strong></div>
          <div style="font-size:0.8rem; color:#7c2d12; margin-top:4px;">💡 <em>Saran Latihan:</em> ${escapeHtml(k.saran)}</div>
        </div>`
        )
        .join('')}
    `;
  }

  const cekUrl = buildCekUrl(rec.noUjian);
  const canAdminPrint = adminMode && (rec.status === 'LULUS' || rec.status === 'TIDAK LULUS');
  const adminPrintBarHtml = canAdminPrint
    ? `<div class="btn-group" style="margin-top:14px;">
         <button type="button" class="btn btn-primary btn-sm" data-action="cetak-a5" data-no="${escapeHtml(rec.noUjian)}">🖨️ ${isPrevDay ? 'Cetak Ulang Hasil (A5)' : 'Cetak Hasil (A5)'}</button>
       </div>`
    : '';

  const step2State = rec.status === 'MENUNGGU' ? 'active' : rec.status === 'TIDAK HADIR' ? 'warn' : 'done';
  const step3State =
    rec.status === 'LULUS'
      ? 'done-lulus'
      : rec.status === 'TIDAK LULUS'
      ? 'done-tidak'
      : rec.status === 'TIDAK HADIR'
      ? 'done-absent'
      : 'pending';
  const step3Label =
    rec.status === 'LULUS'
      ? 'Lulus'
      : rec.status === 'TIDAK LULUS'
      ? 'Belum Lulus'
      : rec.status === 'TIDAK HADIR'
      ? 'Tidak Hadir'
      : 'Hasil Akhir';

  const heroSvg =
    rec.status === 'LULUS'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`
      : rec.status === 'TIDAK LULUS'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`
      : rec.status === 'TIDAK HADIR'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="8" y1="12" x2="16" y2="12"></line></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;

  out.innerHTML = `
    <div class="card result-pass">
      <div class="status-stepper" aria-label="Tahapan Proses Uji Praktik">
        <div class="step-item done">
          <span class="step-dot">✓</span>
          <span class="step-label">Terdaftar</span>
        </div>
        <div class="step-line ${step2State === 'done' ? 'filled' : ''}"></div>
        <div class="step-item ${step2State}">
          <span class="step-dot">${step2State === 'done' ? '✓' : '2'}</span>
          <span class="step-label">Uji Lapangan</span>
        </div>
        <div class="step-line ${step3State !== 'pending' ? 'filled' : ''}"></div>
        <div class="step-item ${step3State}">
          <span class="step-dot">${rec.status === 'LULUS' ? '✓' : rec.status === 'TIDAK LULUS' ? '!' : '3'}</span>
          <span class="step-label">${step3Label}</span>
        </div>
      </div>

      <div class="result-hero ${heroClass}">
        <div class="result-hero-icon" aria-hidden="true">${heroSvg}</div>
        <div class="result-hero-org">HASIL UJIAN PRAKTIK SIM • ${escapeHtml(settings.namaSatpas)}</div>
        <h2>${heroLabel.replace(/^[✅❌⚪⏳]\s*/, '')}</h2>
        <div class="result-hero-meta">
          <span class="result-no-pill">No. ${escapeHtml(rec.noUjian)}</span>
          <span class="result-name-txt">${escapeHtml(rec.nama)}</span>
        </div>
      </div>

      ${archiveNoticeHtml}

      <div class="pass-info-grid">
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Golongan SIM</span>
          <strong class="pass-info-val">${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Tahap / Jenis</span>
          <strong class="pass-info-val">${escapeHtml(rec.permohonan)}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Waktu Daftar</span>
          <strong class="pass-info-val">${formatDateTimeID(rec.waktuDaftar)}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Waktu Approve</span>
          <strong class="pass-info-val">${formatDateTimeID(rec.waktuApprove)}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Kode Verifikasi</span>
          <strong class="pass-info-val">${escapeHtml(rec.kodeVerifikasi || '-')}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Penguji Praktik</span>
          <strong class="pass-info-val">${escapeHtml(rec.penguji1Nama || '-')}</strong>
        </div>
      </div>

      <div class="pass-divider" aria-hidden="true"></div>

      <div class="pass-qr-section">
        <div class="pass-qr-box">
          ${generateQRSvg(cekUrl, 124)}
          <div class="pass-qr-caption">
            <span class="pass-qr-tag">QR VERIFIKASI RESMI</span>
            <strong>${escapeHtml(rec.noUjian)}</strong>
          </div>
        </div>
        <div class="pass-detail-col">
          ${detailHtml}
          ${rec.catatan ? `<div class="alert alert-info" style="margin-top:10px;"><strong>Catatan Penguji:</strong> ${escapeHtml(rec.catatan)}</div>` : ''}
          ${adminPrintBarHtml}
        </div>
      </div>
    </div>
  `;
}

function renderAdminHistoryMatches(query, matches) {
  const out = document.getElementById('cekHasilOutput');
  if (!out) return;
  const shown = matches.slice(0, 30);
  out.innerHTML = `
    <div class="card">
      <div class="card-title">
        <span>🗂️ Arsip Riwayat Google Sheets ("${escapeHtml(query)}")</span>
        <span class="badge badge-r2">${matches.length} data ditemukan</span>
      </div>
      <p class="card-sub">Menampilkan data lintas tanggal dari arsip Google Sheets. Pilih peserta untuk melihat detail atau langsung cetak ulang A5:</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>No. Ujian</th>
              <th>Nama Pemohon</th>
              <th>Gol. SIM</th>
              <th>Tanggal Ujian</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${shown
              .map((r) => {
                const info = getGolonganInfo(r.golongan);
                const stBadge =
                  r.status === 'LULUS'
                    ? '<span class="badge badge-lulus">LULUS</span>'
                    : r.status === 'TIDAK LULUS'
                    ? '<span class="badge badge-tidak">TIDAK LULUS</span>'
                    : r.status === 'TIDAK HADIR'
                    ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
                    : '<span class="badge badge-menunggu">MENUNGGU</span>';
                const canPrint = r.status === 'LULUS' || r.status === 'TIDAK LULUS';
                return `
                  <tr>
                    <td><strong>${escapeHtml(r.noUjian)}</strong></td>
                    <td>${escapeHtml(r.nama)}</td>
                    <td><span class="badge ${r.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}">${escapeHtml(info.nama)}</span></td>
                    <td style="font-size:0.8rem;">${escapeHtml(formatDateTimeID(r.waktuApprove || r.waktuDaftar))}</td>
                    <td>${stBadge}</td>
                    <td>
                      <div class="btn-group">
                        <button type="button" class="btn btn-outline btn-sm" data-action="cek-hasil-history" data-no="${escapeHtml(r.noUjian)}">👁️ Detail</button>
                        ${canPrint ? `<button type="button" class="btn btn-primary btn-sm" data-action="cetak-a5" data-no="${escapeHtml(r.noUjian)}">🖨️ A5</button>` : ''}
                      </div>
                    </td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// -------------------- TAB 3: PENGUJI --------------------
function setFloatingLiveBarVisible(visible) {
  const bar = document.getElementById('floatingLiveBar');
  const shouldShow = Boolean(visible && activeRecordNo);
  if (bar) bar.classList.toggle('open', shouldShow);
  document.body.classList.toggle('has-floating-bar', shouldShow);
}

function renderAntrean() {
  const waitingCount = records.filter(
    (r) =>
      r.status === 'MENUNGGU' &&
      (activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter)
  ).length;
  const badgeEl = document.getElementById('badgeAntrean');
  if (badgeEl) badgeEl.textContent = waitingCount;

  const tbody = document.getElementById('tabelAntreanBody');
  const cardList = document.getElementById('antreanCardList');
  if (!tbody) return;

  const query = (document.getElementById('pengujiCariNo')?.value || '').trim().toUpperCase();
  const baseList = records.filter((r) => {
    const matchKat = activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter;
    const matchQuery =
      !query ||
      r.noUjian.toUpperCase().includes(query) ||
      r.nama.toUpperCase().includes(query);
    return matchKat && matchQuery;
  });

  const cntAll = baseList.length;
  const cntWait = baseList.filter((r) => r.status === 'MENUNGGU').length;
  const cntDone = baseList.filter((r) => r.status !== 'MENUNGGU').length;
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setTxt('chipCntAll', cntAll);
  setTxt('chipCntWait', cntWait);
  setTxt('chipCntDone', cntDone);

  const list = baseList.filter((r) => {
    if (activeAntreanStatusFilter === 'MENUNGGU') return r.status === 'MENUNGGU';
    if (activeAntreanStatusFilter === 'ASSESSED') return r.status !== 'MENUNGGU';
    return true;
  });

  if (list.length === 0) {
    const emptyMsg = isInitialQueueLoading
      ? '🔄 Memuat data antrean terbaru dari Google Sheets...'
      : activeAntreanStatusFilter === 'MENUNGGU'
      ? 'Tidak ada peserta yang menunggu penilaian.'
      : activeAntreanStatusFilter === 'ASSESSED'
      ? 'Belum ada peserta yang selesai dinilai.'
      : `Belum ada data peserta ${activeKategoriFilter === 'ALL' ? '' : escapeHtml(activeKategoriFilter)} yang cocok.`;
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:20px;">${emptyMsg}</td></tr>`;
    if (cardList) {
      cardList.innerHTML = `<div class="examiner-empty-card">${emptyMsg}</div>`;
    }
    return;
  }

  const examinerOnly = isExaminerOnlyMode();
  tbody.innerHTML = list
    .map((r) => {
      const info = getGolonganInfo(r.golongan);
      const stBadge =
        r.status === 'LULUS'
          ? '<span class="badge badge-lulus">LULUS</span>'
          : r.status === 'TIDAK LULUS'
          ? `<span class="badge badge-tidak">TIDAK LULUS (${(r.kesalahan || []).length})</span>`
          : r.status === 'TIDAK HADIR'
          ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
          : '<span class="badge badge-menunggu">MENUNGGU</span>';
      const canPrint = !examinerOnly && (r.status === 'LULUS' || r.status === 'TIDAK LULUS');
      const isLockedExaminer = examinerOnly && r.status !== 'MENUNGGU';
      const primaryActionBtn = isLockedExaminer
        ? `<button type="button" class="btn btn-locked btn-sm" data-action="locked-info" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai</button>`
        : `<button type="button" class="btn btn-primary btn-sm" data-action="nilai" data-no="${escapeHtml(r.noUjian)}">${r.status === 'MENUNGGU' ? '✏️ Nilai' : '📝 Ubah'}</button>`;
      return `
        <tr>
          <td><strong>${escapeHtml(r.noUjian)}</strong></td>
          <td>${escapeHtml(r.nama)}</td>
          <td><span class="badge ${r.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}">${escapeHtml(info.nama)}</span></td>
          <td>${escapeHtml(r.permohonan)}</td>
          <td>${stBadge}</td>
          <td>
            <div class="btn-group">
              ${primaryActionBtn}
              ${canPrint ? `<button type="button" class="btn btn-outline btn-sm" data-action="cetak-a5" data-no="${escapeHtml(r.noUjian)}">🖨️ A5</button>` : ''}
            </div>
          </td>
        </tr>`;
    })
    .join('');

  if (cardList) {
    cardList.innerHTML = list
      .map((r) => {
        const info = getGolonganInfo(r.golongan);
        const statusKey =
          r.status === 'LULUS'
            ? 'is-lulus'
            : r.status === 'TIDAK LULUS'
            ? 'is-tidak'
            : r.status === 'TIDAK HADIR'
            ? 'is-tidak-hadir'
            : 'is-menunggu';
        const stBadge =
          r.status === 'LULUS'
            ? '<span class="badge badge-lulus">LULUS</span>'
            : r.status === 'TIDAK LULUS'
            ? `<span class="badge badge-tidak">TIDAK LULUS (${(r.kesalahan || []).length})</span>`
            : r.status === 'TIDAK HADIR'
            ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
            : '<span class="badge badge-menunggu">MENUNGGU</span>';
        const isLockedExaminer = examinerOnly && r.status !== 'MENUNGGU';
        const cardBtn = isLockedExaminer
          ? `<button type="button" class="btn btn-locked q-card-btn" data-action="locked-info" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai • Lihat Status</button>`
          : `<button type="button" class="btn btn-primary q-card-btn" data-action="nilai" data-no="${escapeHtml(r.noUjian)}">${r.status === 'MENUNGGU' ? '✏️ Nilai Peserta' : '📝 Ubah Nilai'}</button>`;
        return `
          <article class="q-card ${statusKey}">
            <div class="q-card-top">
              <div class="q-card-ids">
                <span class="q-card-no">${escapeHtml(r.noUjian)}</span>
                <span class="badge ${r.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}">${escapeHtml(info.nama)}</span>
              </div>
              ${stBadge}
            </div>
            <div class="q-card-name">${escapeHtml(r.nama)}</div>
            <div class="q-card-meta">${escapeHtml(r.permohonan)}</div>
            <div class="q-card-actions">${cardBtn}</div>
          </article>`;
      })
      .join('');
  }
}

function openLockedResultPopup(rec, justSaved = false) {
  const popup = document.getElementById('lockedResultPopup');
  if (!popup || !rec) return;

  const info = getGolonganInfo(rec.golongan);
  const katLabel = activeMode === 'penguji-r4' || rec.kategori === 'R4' ? 'SIMPRO R4' : 'SIMPRO R2';

  const titleEl = document.getElementById('lockedPopupTitle');
  const subEl = document.getElementById('lockedPopupSub');
  const badgeEl = document.getElementById('lockedPopupStatusBadge');
  const summaryEl = document.getElementById('lockedPopupSummary');
  const noteEl = document.getElementById('lockedPopupNote');

  if (titleEl) titleEl.textContent = 'Sudah Terkunci & Sudah Dinilai';
  if (subEl) {
    subEl.textContent = justSaved
      ? 'Hasil penilaian berhasil di-approve, disimpan, dan terkunci.'
      : 'Peserta ini sudah selesai dinilai dan hasilnya telah terkunci.';
  }

  if (badgeEl) {
    if (rec.status === 'LULUS') {
      badgeEl.className = 'locked-status-pill lulus';
      badgeEl.textContent = '✅ LULUS — 0 Kesalahan';
    } else if (rec.status === 'TIDAK LULUS') {
      badgeEl.className = 'locked-status-pill tidak';
      badgeEl.textContent = `❌ TIDAK LULUS — ${(rec.kesalahan || []).length} Kesalahan`;
    } else {
      badgeEl.className = 'locked-status-pill tidak-hadir';
      badgeEl.textContent = '⚪ TIDAK HADIR';
    }
  }

  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="locked-summary-row"><span>No. Ujian</span><strong>${escapeHtml(rec.noUjian)}</strong></div>
      <div class="locked-summary-row"><span>Nama Pemohon</span><strong>${escapeHtml(rec.nama)}</strong></div>
      <div class="locked-summary-row"><span>Golongan SIM</span><strong>${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong></div>
      <div class="locked-summary-row"><span>Waktu Approve</span><strong>${escapeHtml(formatDateTimeID(rec.waktuApprove))}</strong></div>
      <div class="locked-summary-row"><span>Penguji</span><strong>${escapeHtml(rec.penguji1Nama || '-')}</strong></div>
    `;
  }

  if (noteEl) {
    noteEl.textContent = `Penilaian peserta ini sudah terkunci pada ${katLabel} dan tidak dapat diubah kembali dari perangkat penguji.`;
  }

  popup.classList.add('open');
}

function closeLockedResultPopup() {
  document.getElementById('lockedResultPopup')?.classList.remove('open');
}

function getDefaultExaminerForCategory(kategori) {
  if (kategori === 'R4') {
    return { nama: settings.pengujiR4Default, nrp: settings.pengujiR4Nrp || '' };
  }
  return { nama: settings.pengujiR2Default, nrp: settings.pengujiR2Nrp || '' };
}

function bukaFormNilai(noUjian) {
  const rec = records.find((r) => r.noUjian.toUpperCase() === String(noUjian).toUpperCase());
  if (!rec) {
    showToast('Peserta tidak ditemukan.');
    return;
  }
  if (isExaminerOnlyMode() && rec.status !== 'MENUNGGU') {
    openLockedResultPopup(rec, false);
    return;
  }
  switchTab('penguji');
  activeRecordNo = rec.noUjian;
  const info = getGolonganInfo(rec.golongan);
  const defExaminer = getDefaultExaminerForCategory(rec.kategori);

  document.getElementById('formPenilaianCard').style.display = 'block';
  const badge = document.getElementById('nilaiPesertaBadge');
  badge.textContent = `${info.nama} • Kategori ${rec.kategori}`;
  badge.className = `badge ${rec.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}`;

  document.getElementById('nilaiPesertaHeader').innerHTML = `
    <strong>Peserta:</strong> ${escapeHtml(rec.nama)} &nbsp;|&nbsp;
    <strong>No. Ujian:</strong> ${escapeHtml(rec.noUjian)} &nbsp;|&nbsp;
    <strong>Golongan:</strong> ${escapeHtml(info.nama)} (${escapeHtml(info.deskripsi)}) &nbsp;|&nbsp;
    <strong>Tahap:</strong> ${escapeHtml(rec.permohonan)}
  `;

  document.getElementById('chkRuasJalan').checked = !!rec.sertakanRuasJalan;
  const chkAbsent = document.getElementById('chkTidakHadir');
  if (chkAbsent) chkAbsent.checked = rec.status === 'TIDAK HADIR';

  document.getElementById('nilaiCatatan').value = rec.catatan || '';
  document.getElementById('penguji1Nama').value = rec.penguji1Nama || defExaminer.nama;
  document.getElementById('penguji1Nrp').value = rec.penguji1Nrp || defExaminer.nrp;

  const titleEl = document.getElementById('approvalBlockTitle');
  if (titleEl) titleEl.textContent = `✍️ Approval & Pengesahan Penguji ${rec.kategori}`;

  sigPad1.loadDataUrl(rec.ttd1 || '');

  renderRubrikChecklist(rec.golongan, !!rec.sertakanRuasJalan, rec.kesalahan || []);
  applyAbsentToggleUI();
  setFloatingLiveBarVisible(true);
  document.getElementById('formPenilaianCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function applyAbsentToggleUI() {
  const isAbsent = !!document.getElementById('chkTidakHadir')?.checked;
  const rubrik = document.getElementById('rubrikContainer');
  const printBtn = document.getElementById('btnApproveCetak');
  if (rubrik) {
    rubrik.style.opacity = isAbsent ? '0.4' : '1';
    rubrik.style.pointerEvents = isAbsent ? 'none' : 'auto';
  }
  if (printBtn) {
    printBtn.style.display = (isAbsent || isExaminerOnlyMode()) ? 'none' : 'inline-flex';
  }
  updateLiveStatusBanner();
}

function updateSectionCounters() {
  document.querySelectorAll('#rubrikContainer .rubrik-section').forEach((secEl) => {
    const cnt = secEl.querySelectorAll('.chk-kesalahan:checked').length;
    const pill = secEl.querySelector('.rubrik-sec-counter');
    if (!pill) return;
    if (cnt === 0) {
      pill.className = 'rubrik-sec-counter ok';
      pill.textContent = '✓ 0 salah';
    } else {
      pill.className = 'rubrik-sec-counter fail';
      pill.textContent = `⚠ ${cnt} salah`;
    }
  });
}

function renderRubrikChecklist(golongan, includeRuasJalan, selectedCodes) {
  const selectedSet = new Set(selectedCodes);
  const sections = getRubrikByGolongan(golongan, includeRuasJalan);
  const container = document.getElementById('rubrikContainer');

  container.innerHTML = sections
    .map(
      (sec) => `
      <div class="rubrik-section">
        <div class="rubrik-header">
          <div class="rubrik-header-row">
            <h4>${escapeHtml(sec.materi)}</h4>
            <span class="rubrik-sec-counter ok">✓ 0 salah</span>
          </div>
          <small>${escapeHtml(sec.acuan)} — ${escapeHtml(sec.ringkasan)}</small>
        </div>
        <div class="rubrik-items-wrap">
          ${sec.items
            .map((item) => {
              const isChecked = selectedSet.has(item.kode);
              return `
                <label class="rubrik-item ${isChecked ? 'checked' : ''}">
                  <input type="checkbox" class="chk-kesalahan" value="${escapeHtml(item.kode)}" ${isChecked ? 'checked' : ''} />
                  <div class="rubrik-item-text">
                    <span class="rubrik-code">${escapeHtml(item.kode)}</span>
                    <span>${escapeHtml(item.teks)}</span>
                  </div>
                </label>`;
            })
            .join('')}
        </div>
      </div>`
    )
    .join('');

  container.querySelectorAll('.chk-kesalahan').forEach((chk) => {
    chk.addEventListener('change', () => {
      chk.closest('.rubrik-item').classList.toggle('checked', chk.checked);
      updateSectionCounters();
      updateLiveStatusBanner();
    });
  });

  updateSectionCounters();
  updateLiveStatusBanner();
}

function getCheckedKesalahan() {
  return Array.from(document.querySelectorAll('#rubrikContainer .chk-kesalahan:checked')).map((c) => c.value);
}

function updateLiveStatusBanner() {
  const isAbsent = !!document.getElementById('chkTidakHadir')?.checked;
  const checked = getCheckedKesalahan();
  const box = document.getElementById('liveStatusBox');
  const txt = document.getElementById('liveStatusText');
  const det = document.getElementById('liveStatusDetail');
  const floatPill = document.getElementById('floatingLiveStatus');
  const floatSub = document.getElementById('floatingLiveSub');
  const activeRec = activeRecordNo ? records.find((r) => r.noUjian === activeRecordNo) : null;

  if (floatSub) {
    floatSub.textContent = activeRec ? `${activeRec.noUjian} • ${activeRec.nama}` : '-';
  }

  if (isAbsent) {
    box.className = 'live-status-box tidak-hadir';
    txt.textContent = '⚪ TIDAK HADIR — Mengundurkan Diri / Tidak Memenuhi Panggilan';
    det.textContent = 'Status peserta akan dicatat TIDAK HADIR pada database Google Sheets.';
    if (floatPill) {
      floatPill.className = 'floating-live-pill tidak-hadir';
      floatPill.textContent = '⚪ TIDAK HADIR';
    }
    return;
  }

  if (checked.length === 0) {
    box.className = 'live-status-box lulus';
    txt.textContent = '✅ LULUS — 0 Kesalahan';
    det.textContent = 'Memenuhi kriteria kelulusan (tanpa pelanggaran pada setiap materi).';
    if (floatPill) {
      floatPill.className = 'floating-live-pill lulus';
      floatPill.textContent = '✅ LULUS • 0 Salah';
    }
  } else {
    box.className = 'live-status-box tidak';
    txt.textContent = `❌ TIDAK LULUS — ${checked.length} Kesalahan`;
    const batas = hitungBatasUjianUlang(new Date().toISOString());
    det.textContent = `Kode: ${checked.join(', ')} • Estimasi Batas Ujian Ulang (14 HK): ${formatDateID(batas)}`;
    if (floatPill) {
      floatPill.className = 'floating-live-pill tidak';
      floatPill.textContent = `❌ TIDAK LULUS • ${checked.length} Salah`;
    }
  }
}

async function simpanApproval(andPrint = false) {
  if (!activeRecordNo) return;
  const idx = records.findIndex((r) => r.noUjian === activeRecordNo);
  if (idx === -1) return;

  const examinerOnly = isExaminerOnlyMode();
  if (examinerOnly && records[idx].status !== 'MENUNGGU') {
    const formCard = document.getElementById('formPenilaianCard');
    if (formCard) formCard.style.display = 'none';
    activeRecordNo = null;
    openLockedResultPopup(records[idx], false);
    return;
  }
  if (examinerOnly) {
    andPrint = false;
  }

  const p1Nama = document.getElementById('penguji1Nama').value.trim();
  const p1Nrp = document.getElementById('penguji1Nrp').value.trim();

  if (!p1Nama) {
    showToast('Mohon isi nama Penguji terlebih dahulu.');
    return;
  }

  const isAbsent = !!document.getElementById('chkTidakHadir')?.checked;
  const kesalahan = isAbsent ? [] : getCheckedKesalahan();
  const status = isAbsent ? 'TIDAK HADIR' : (kesalahan.length === 0 ? 'LULUS' : 'TIDAK LULUS');
  const nowIso = new Date().toISOString();

  const updated = {
    ...records[idx],
    kesalahan,
    status,
    sertakanRuasJalan: isAbsent ? false : document.getElementById('chkRuasJalan').checked,
    catatan: document.getElementById('nilaiCatatan').value.trim(),
    penguji1Nama: p1Nama,
    penguji1Nrp: p1Nrp,
    penguji2Nama: '',
    penguji2Nrp: '',
    ttd1: sigPad1.toDataUrl(),
    ttd2: '',
    waktuApprove: nowIso,
    kodeVerifikasi: records[idx].kodeVerifikasi || generateVerifyCode(records[idx].noUjian)
  };

  const btnSave = document.getElementById('btnApproveSimpan');
  const btnPrint = document.getElementById('btnApproveCetak');
  if (btnSave) btnSave.disabled = true;
  if (btnPrint) btnPrint.disabled = true;

  const pushRes = await syncAssessRecord(updated, andPrint && !isAbsent);

  if (btnSave) btnSave.disabled = false;
  if (btnPrint) btnPrint.disabled = false;

  if (!pushRes || (!pushRes.ok && !pushRes.offline)) {
    if (!pushRes?.authError) {
      showToast((pushRes && pushRes.error) || 'Gagal menyimpan penilaian ke Google Sheets.');
    }
    return;
  }

  if (pushRes.waktuApprove) updated.waktuApprove = pushRes.waktuApprove;
  if (pushRes.batasUjianUlang != null) updated.batasUjianUlang = pushRes.batasUjianUlang;
  if (pushRes.kodeVerifikasi) updated.kodeVerifikasi = pushRes.kodeVerifikasi;
  if (pushRes.status) updated.status = pushRes.status;

  records[idx] = updated;
  if (updated.kategori === 'R2') {
    settings.pengujiR2Default = updated.penguji1Nama;
    settings.pengujiR2Nrp = updated.penguji1Nrp;
  } else {
    settings.pengujiR4Default = updated.penguji1Nama;
    settings.pengujiR4Nrp = updated.penguji1Nrp;
  }

  saveLocal();
  renderAll();

  if (examinerOnly) {
    const formCard = document.getElementById('formPenilaianCard');
    if (formCard) formCard.style.display = 'none';
    activeRecordNo = null;
    setFloatingLiveBarVisible(false);
    showToast(`Hasil ${updated.noUjian} (${updated.status}) telah di-approve, disimpan, & terkunci!`);
    openLockedResultPopup(updated, true);
    return;
  }

  showToast(
    pushRes && pushRes.printInfo
      ? `Hasil ${updated.noUjian} (${updated.status}) tersimpan & siap dicetak di sheet ${pushRes.printInfo.sheetName}!`
      : `Hasil ${updated.noUjian} (${updated.status}) telah di-approve & disimpan!`
  );

  if (andPrint && !isAbsent) {
    cetakA5(updated.noUjian, pushRes && pushRes.printInfo ? pushRes.printInfo : null);
  }
}

// -------------------- CETAK & PRATINJAU KERTAS A5 (TERPISAH R2 & R4) --------------------
function buildA5SheetHtml(rec) {
  const info = getGolonganInfo(rec.golongan);
  const isR2 = rec.kategori === 'R2';
  const cekUrl = buildCekUrl(rec.noUjian);
  const isLulus = rec.status === 'LULUS';
  const codeSet = new Set(rec.kesalahan || []);
  const kesalahanObjs = (rec.kesalahan || []).map((k) => findKesalahanByKode(k)).filter(Boolean);
  const batasUlang = !isLulus
    ? (rec.batasUjianUlang || hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar))
    : null;

  const hasAny = (arr) => arr.some((c) => codeSet.has(c));
  const materiChecks = isR2
    ? [
        { nama: 'Uji Pengereman / Keseimbangan (30 km/jam, Kaki Kiri & Tengok Kanan Belakang)', fail: hasAny(['R2-01', 'R2-02', 'R2-03', 'R2-04', 'RD-01', 'RD-02']) },
        { nama: 'Uji U-Turn Menghindari Hambatan (Kaki Tetap di Footstep)', fail: hasAny(['R2-05', 'R2-06', 'RD-03']) },
        { nama: 'Uji Tikungan Kombinasi / Lintasan Huruf S', fail: hasAny(['R2-07', 'R2-08']) },
        { nama: 'Uji Rem Menghindar (Sesuai Isyarat Arah & Konfirmasi Keselamatan)', fail: hasAny(['R2-09', 'R2-10', 'R2-11', 'RD-04']) }
      ]
    : [
        { nama: 'Keselamatan Wajib (Sabuk Keselamatan / Seatbelt)', fail: hasAny(['R4-01', 'RDI-01']) },
        { nama: 'Uji Maju & Mundur Jalur Sempit (Mundur Wajib Lewat Kaca Spion)', fail: hasAny(['R4-02', 'R4-03', 'R4-04', 'RDI-02', 'RDI-03']) },
        { nama: 'Uji Slalom / Zig-Zag Maju & Mundur', fail: hasAny(['R4-05', 'R4-06']) },
        { nama: 'Uji Parkir Seri & Parkir Paralel', fail: hasAny(['R4-07', 'R4-08', 'R4-09', 'RDI-04']) },
        { nama: 'Uji Berhenti di Tanjakan & Turunan 15° (Tanpa Mundur / Mati Mesin)', fail: hasAny(['R4-10', 'R4-11', 'R4-12', 'R4-13', 'RDI-05', 'RDI-06']) }
      ];

  const materiRows = materiChecks
    .map(
      (m, i) => `
      <tr>
        <td class="col-no">${i + 1}</td>
        <td>${escapeHtml(m.nama)}</td>
        <td class="col-status" style="color:${m.fail ? '#991b1b' : '#15803d'};">${m.fail ? 'TIDAK LULUS' : 'LULUS'}</td>
      </tr>`
    )
    .join('');

  const detailErrors = isLulus
    ? `<div class="a5-note" style="font-style:italic; text-align:center;">Nihil — Peserta tidak melakukan kesalahan pada seluruh materi ujian praktik ${isR2 ? 'R2' : 'R4'}.</div>`
    : `<table class="a5-table">
        <thead>
          <tr>
            <th class="col-kode">Kode</th>
            <th>Rincian Kesalahan yang Dilanggar</th>
          </tr>
        </thead>
        <tbody>
          ${kesalahanObjs
            .map(
              (k) => `<tr><td class="col-kode">${escapeHtml(k.kode)}</td><td>${escapeHtml(k.teks)}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>`;

  const tindakLanjut = isLulus
    ? `<strong>Keterangan:</strong> Peserta dinyatakan <strong>LULUS</strong> Uji Praktik ${escapeHtml(info.nama)} (${isR2 ? 'R2' : 'R4'}) dan berhak melanjutkan ke tahapan penerbitan/pencetakan SIM sesuai ketentuan Perpol No. 5/2021 jo. Perpol No. 2/2023.`
    : `<strong>Kesempatan Ujian Ulang:</strong> Sesuai Pasal 19 ayat (4) Perpol No. 5/2021 &amp; Kep/105/VIII/2023 Huruf M, peserta diberi kesempatan ujian ulang maks. <strong>2 (dua) kali</strong> dalam <strong>14 hari kerja</strong> (batas s.d. <strong>${escapeHtml(formatDateID(batasUlang))}</strong>).`;

  const reprintFootnote = isPreviousDayRecord(rec)
    ? `<div style="margin-top:1.5mm; font-size:7.2pt; color:#333;"><em>* Dicetak ulang pada ${escapeHtml(formatDateTimeID(new Date().toISOString()))} sesuai arsip hasil uji praktik sah tanggal ${escapeHtml(formatDateID(rec.waktuApprove || rec.waktuDaftar))}.</em></div>`
    : '';

  return `
    <div class="a5-sheet">
      <div>
        <div class="a5-kop">
          ${settings.kopBaris1 ? `<div class="kop-line1">${escapeHtml(settings.kopBaris1)}</div>` : ''}
          <div class="kop-line2">${escapeHtml(settings.namaSatpas)}</div>
          <div class="kop-line3">${escapeHtml(settings.alamatSatpas)}</div>
        </div>

        <div class="a5-title">
          <h2>${escapeHtml(settings.judulA5 || DEFAULT_SETTINGS.judulA5)} — ${isR2 ? 'RODA 2 (R2)' : 'RODA 4 (R4)'}</h2>
          <small>Dasar: Perpol No. 5/2021 jo. Perpol No. 2/2023 &amp; Kep Kakorlantas Polri No. Kep/105/VIII/2023</small>
        </div>

        <div class="a5-meta-grid">
          <div class="a5-meta-item"><span class="a5-meta-lbl">No. Ujian</span><span class="a5-meta-val">: ${escapeHtml(rec.noUjian)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Golongan SIM</span><span class="a5-meta-val">: ${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Nama Pemohon</span><span class="a5-meta-val">: ${escapeHtml(rec.nama)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Tahap Ujian</span><span class="a5-meta-val">: ${escapeHtml(rec.permohonan)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Tanggal / Jam</span><span class="a5-meta-val">: ${formatDateTimeID(rec.waktuApprove || rec.waktuDaftar)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Kode Verifikasi</span><span class="a5-meta-val">: ${escapeHtml(rec.kodeVerifikasi || '-')}</span></div>
        </div>

        <div class="a5-status-box ${isLulus ? 'lulus' : 'tidak'}">
          HASIL UJIAN PRAKTIK ${isR2 ? 'R2' : 'R4'}: ${escapeHtml(rec.status)}
        </div>

        <table class="a5-table">
          <thead>
            <tr>
              <th class="col-no">No</th>
              <th>${isR2 ? 'Materi Uji Sirkuit Roda 2 (R2)' : 'Materi Uji Lapangan Roda 4 (R4)'}</th>
              <th class="col-status">Status</th>
            </tr>
          </thead>
          <tbody>${materiRows}</tbody>
        </table>

        ${detailErrors}

        ${rec.catatan ? `<div class="a5-note"><strong>Catatan Penguji:</strong> ${escapeHtml(rec.catatan)}</div>` : ''}

        <div class="a5-note" style="background:#f9fafb;">
          ${tindakLanjut}
          ${reprintFootnote}
        </div>
      </div>

      <div class="a5-footer-grid">
        <div class="a5-sig-col" style="flex:1.4;">
          <div>Disetujui / Penguji ${isR2 ? 'R2' : 'R4'},</div>
          ${rec.ttd1 ? `<img class="a5-sig-img" src="${rec.ttd1}" alt="TTD Penguji" />` : '<div class="a5-sig-space"></div>'}
          <div style="font-weight:700; text-decoration:underline;">${escapeHtml(rec.penguji1Nama || (isR2 ? settings.pengujiR2Default : settings.pengujiR4Default))}</div>
          <div>${rec.penguji1Nrp ? 'NRP ' + escapeHtml(rec.penguji1Nrp) : ''}</div>
        </div>

        <div class="a5-qr-col">
          ${generateQRSvg(cekUrl, 96)}
          <div><strong>QR Cek Hasil</strong><br/>${escapeHtml(rec.noUjian)}</div>
        </div>
      </div>
    </div>
  `;
}

async function cetakA5(noUjian, preloadedPrintInfo = null) {
  if (isExaminerOnlyMode()) return;
  const rec = findRecordByNo(noUjian);
  if (!rec) return;
  const kat = rec.kategori === 'R4' ? 'R4' : 'R2';
  const html = buildA5SheetHtml(rec);
  document.getElementById('printArea').innerHTML = html;
  document.getElementById('a5PreviewContent').innerHTML = html;
  document.getElementById('a5ModalTitle').textContent = `📄 Pratinjau Hasil ${kat} (Kertas A5 • 148 × 210 mm)`;

  const fallbackLinks = GSHEET_PRINT_URLS[kat];
  const pdfBtn = document.getElementById('btnPrintGsheetPdf');
  const tabBtn = document.getElementById('btnOpenGsheetTab');

  // Tombol GSheet hanya tampil untuk petugas terotentikasi (bukan di mode pemohon)
  const showGsheetBtns = pengujiUnlocked && activeMode !== 'pemohon';
  pdfBtn.style.display = showGsheetBtns ? 'inline-flex' : 'none';
  tabBtn.style.display = showGsheetBtns ? 'inline-flex' : 'none';

  if (showGsheetBtns) {
    pdfBtn.href = (preloadedPrintInfo && preloadedPrintInfo.pdfPrintUrl) || fallbackLinks.pdfPrintUrl;
    tabBtn.href = (preloadedPrintInfo && preloadedPrintInfo.sheetTabUrl) || fallbackLinks.sheetTabUrl;
    tabBtn.textContent = `✏️ Buka Sheet Cetak_${kat}`;
  }

  document.getElementById('a5Modal').classList.add('open');

  if (showGsheetBtns && !preloadedPrintInfo && settings.gasUrl && authToken) {
    const res = await syncPreparePrint(rec.noUjian, kat);
    if (res && res.printInfo) {
      pdfBtn.href = res.printInfo.pdfPrintUrl;
      tabBtn.href = res.printInfo.sheetTabUrl;
    }
  }
}

// -------------------- WHATSAPP SHARE --------------------
function shareWhatsApp(noUjian) {
  const rec = findRecordByNo(noUjian);
  if (!rec) return;
  const info = getGolonganInfo(rec.golongan);
  const cekUrl = buildCekUrl(rec.noUjian);
  const kesalahanList = (rec.kesalahan || [])
    .map((k) => {
      const obj = findKesalahanByKode(k);
      return obj ? `- [${obj.kode}] ${obj.teks}` : `- ${k}`;
    })
    .join('\n');

  let msg = `*SIMPRO — HASIL UJIAN PRAKTIK SIM*\n_${settings.namaSatpas}_\n`;
  msg += `No. Ujian: *${rec.noUjian}*\n`;
  msg += `Nama: *${rec.nama}*\n`;
  msg += `Golongan: *${info.nama} (${rec.kategori})*\n`;
  msg += `Hasil: *${rec.status}*\n`;
  if (rec.status === 'TIDAK LULUS') {
    const batas = formatDateID(rec.batasUjianUlang || hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar));
    msg += `\n*Kesalahan yang dilanggar:*\n${kesalahanList}\n`;
    msg += `\nKesempatan ujian ulang maks. 2x dalam 14 hari kerja (batas s.d. ${batas}).\n`;
  } else if (rec.status === 'LULUS') {
    msg += `\nSelamat! Anda lulus tanpa kesalahan. Silakan menuju tahap pencetakan SIM.\n`;
  }
  if (rec.catatan) msg += `Catatan Penguji: ${rec.catatan}\n`;
  msg += `\nCek hasil digital: ${cekUrl}`;

  const phone = normalizePhoneForWa(rec.hp);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  window.open(waUrl, '_blank', 'noopener');
}

// -------------------- TAB 4: HASIL UJIAN PRAKTIK --------------------
function renderTvBoard() {
  const tbody = document.getElementById('tvTableBody');
  if (!tbody) return;
  const sorted = [...records].slice(0, 25);
  if (sorted.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#94a3b8; padding:26px;">Belum ada peserta uji praktik hari ini.</td></tr>`;
    return;
  }
  tbody.innerHTML = sorted
    .map((r) => {
      const info = getGolonganInfo(r.golongan);
      const st =
        r.status === 'LULUS'
          ? '<span class="badge badge-lulus" style="font-size:0.9rem; padding:6px 14px;">✅ LULUS</span>'
          : r.status === 'TIDAK LULUS'
          ? '<span class="badge badge-tidak" style="font-size:0.9rem; padding:6px 14px;">❌ TIDAK LULUS</span>'
          : r.status === 'TIDAK HADIR'
          ? '<span class="badge badge-tidak-hadir" style="font-size:0.9rem; padding:6px 14px;">⚪ TIDAK HADIR</span>'
          : '<span class="badge badge-menunggu" style="font-size:0.9rem; padding:6px 14px;">⏳ SEDANG / MENUNGGU UJI</span>';
      const ket =
        r.status === 'LULUS'
          ? 'Silakan menuju loket pencetakan SIM'
          : r.status === 'TIDAK LULUS'
          ? `${(r.kesalahan || []).length} kesalahan • Ambil lembar A5 / cek QR`
          : r.status === 'TIDAK HADIR'
          ? 'Tidak hadir pada pemanggilan uji praktik'
          : 'Harap bersiap di ruang tunggu lapangan uji';
      return `
        <tr>
          <td><strong style="color:#facc15;">${escapeHtml(r.noUjian)}</strong></td>
          <td><strong>${escapeHtml(r.nama)}</strong></td>
          <td>${escapeHtml(info.nama)} (${escapeHtml(r.kategori)})</td>
          <td>${st}</td>
          <td>${r.waktuApprove ? formatDateTimeID(r.waktuApprove) : '-'}</td>
          <td style="color:#cbd5e1; font-size:0.88rem;">${ket}</td>
        </tr>`;
    })
    .join('');
}

// -------------------- TAB 5: REKAP & EXPORT --------------------
function getBatchPrintRecords() {
  const tglMode = document.getElementById('batchTanggal')?.value || 'TODAY';
  const katMode = document.getElementById('batchKategori')?.value || 'ALL';
  const stMode = document.getElementById('batchStatus')?.value || 'ASSESSED';
  const todayStr = new Date().toLocaleDateString('en-CA');

  return records.filter((r) => {
    if (r.status === 'MENUNGGU' || r.status === 'TIDAK HADIR') return false;
    if (katMode !== 'ALL' && r.kategori !== katMode) return false;
    if (stMode === 'LULUS' && r.status !== 'LULUS') return false;
    if (stMode === 'TIDAK LULUS' && r.status !== 'TIDAK LULUS') return false;
    if (tglMode === 'TODAY') {
      const refIso = r.waktuApprove || r.waktuDaftar;
      const recDate = refIso ? new Date(refIso).toLocaleDateString('en-CA') : '';
      if (recDate !== todayStr) return false;
    }
    return true;
  });
}

function updateBatchCountBadge() {
  const badge = document.getElementById('batchCountBadge');
  if (!badge) return;
  const list = getBatchPrintRecords();
  badge.textContent = `${list.length} lembar A5 siap cetak`;
}

function cetakMassalA5() {
  const list = getBatchPrintRecords();
  if (list.length === 0) {
    showToast('Tidak ada peserta yang cocok dengan filter Cetak Massal A5.');
    return;
  }
  const allSheetsHtml = list.map((rec) => buildA5SheetHtml(rec)).join('');
  document.getElementById('printArea').innerHTML = allSheetsHtml;
  showToast(`Menyiapkan ${list.length} halaman A5 (1 peserta per lembar)...`);
  setTimeout(() => window.print(), 150);
}

function renderRekap() {
  const examinerOnly = isExaminerOnlyMode();
  const rekapSource = examinerOnly && activeKategoriFilter !== 'ALL'
    ? records.filter((r) => r.kategori === activeKategoriFilter)
    : records;

  const total = rekapSource.length;
  const lulus = rekapSource.filter((r) => r.status === 'LULUS').length;
  const tidak = rekapSource.filter((r) => r.status === 'TIDAK LULUS').length;
  const menunggu = rekapSource.filter((r) => r.status === 'MENUNGGU').length;

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statLulus').textContent = lulus;
  document.getElementById('statTidak').textContent = tidak;
  document.getElementById('statMenunggu').textContent = menunggu;
  updateBatchCountBadge();

  const freq = {};
  for (const r of rekapSource) {
    for (const k of r.kesalahan || []) {
      freq[k] = (freq[k] || 0) + 1;
    }
  }
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const topBox = document.getElementById('topMistakesList');
  if (top.length === 0) {
    topBox.innerHTML = `<p style="color:var(--muted); font-size:0.88rem;">Belum ada catatan kesalahan yang terekam.</p>`;
  } else {
    topBox.innerHTML = top
      .map(([kode, count]) => {
        const obj = findKesalahanByKode(kode);
        return `
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding:8px 0; border-bottom:1px solid #f1f5f9;">
            <div style="font-size:0.84rem;">
              <span class="rubrik-code" style="background:var(--red); color:#fff;">${escapeHtml(kode)}</span>
              ${escapeHtml(obj ? obj.teks : kode)}
            </div>
            <strong style="color:var(--red); white-space:nowrap;">${count}x</strong>
          </div>`;
      })
      .join('');
  }

  const tbody = document.getElementById('tabelRekapBody');
  const rekapCards = document.getElementById('rekapCardList');
  if (rekapSource.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--muted); padding:20px;">Belum ada data sesi aktif.</td></tr>`;
    if (rekapCards) {
      rekapCards.innerHTML = `<div class="examiner-empty-card">Belum ada data sesi aktif.</div>`;
    }
    return;
  }

  tbody.innerHTML = rekapSource
    .map((r) => {
      const info = getGolonganInfo(r.golongan);
      const stBadge =
        r.status === 'LULUS'
          ? '<span class="badge badge-lulus">LULUS</span>'
          : r.status === 'TIDAK LULUS'
          ? '<span class="badge badge-tidak">TIDAK LULUS</span>'
          : r.status === 'TIDAK HADIR'
          ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
          : '<span class="badge badge-menunggu">MENUNGGU</span>';
      const canPrint = !examinerOnly && (r.status === 'LULUS' || r.status === 'TIDAK LULUS');
      const actionBtn = examinerOnly
        ? (r.status === 'MENUNGGU'
            ? `<button type="button" class="btn btn-outline btn-sm" data-action="nilai" data-no="${escapeHtml(r.noUjian)}">✏️ Nilai</button>`
            : `<button type="button" class="btn btn-locked btn-sm" data-action="locked-info" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai</button>`)
        : `<button type="button" class="btn btn-outline btn-sm" data-action="cek-hasil" data-no="${escapeHtml(r.noUjian)}">👁️ Detail</button>`;
      return `
        <tr>
          <td><strong>${escapeHtml(r.noUjian)}</strong></td>
          <td>${escapeHtml(r.nama)}</td>
          <td>${escapeHtml(info.nama)} (${escapeHtml(r.kategori)})</td>
          <td>${stBadge}</td>
          <td>${(r.kesalahan || []).length}</td>
          <td style="font-size:0.8rem;">${escapeHtml(r.penguji1Nama || '-')}</td>
          <td>
            <div class="btn-group">
              ${actionBtn}
              ${canPrint ? `<button type="button" class="btn btn-primary btn-sm" data-action="cetak-a5" data-no="${escapeHtml(r.noUjian)}">🖨️ A5</button>` : ''}
            </div>
          </td>
        </tr>`;
    })
    .join('');

  if (rekapCards) {
    rekapCards.innerHTML = rekapSource
      .map((r) => {
        const info = getGolonganInfo(r.golongan);
        const statusKey =
          r.status === 'LULUS'
            ? 'is-lulus'
            : r.status === 'TIDAK LULUS'
            ? 'is-tidak'
            : r.status === 'TIDAK HADIR'
            ? 'is-tidak-hadir'
            : 'is-menunggu';
        const stBadge =
          r.status === 'LULUS'
            ? '<span class="badge badge-lulus">LULUS</span>'
            : r.status === 'TIDAK LULUS'
            ? `<span class="badge badge-tidak">TIDAK LULUS (${(r.kesalahan || []).length})</span>`
            : r.status === 'TIDAK HADIR'
            ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
            : '<span class="badge badge-menunggu">MENUNGGU</span>';
        const cardBtn = r.status === 'MENUNGGU'
          ? `<button type="button" class="btn btn-primary q-card-btn" data-action="nilai" data-no="${escapeHtml(r.noUjian)}">✏️ Nilai Peserta</button>`
          : `<button type="button" class="btn btn-locked q-card-btn" data-action="locked-info" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai • Lihat Status</button>`;
        return `
          <article class="q-card ${statusKey}">
            <div class="q-card-top">
              <div class="q-card-ids">
                <span class="q-card-no">${escapeHtml(r.noUjian)}</span>
                <span class="badge ${r.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}">${escapeHtml(info.nama)}</span>
              </div>
              ${stBadge}
            </div>
            <div class="q-card-name">${escapeHtml(r.nama)}</div>
            <div class="q-card-meta">Kesalahan: <strong>${(r.kesalahan || []).length}</strong> • Penguji: ${escapeHtml(r.penguji1Nama || '-')}</div>
            <div class="q-card-actions">${cardBtn}</div>
          </article>`;
      })
      .join('');
  }
}

function exportCsv() {
  if (!pengujiUnlocked) {
    showToast('Login PIN petugas diperlukan untuk ekspor CSV.');
    return;
  }
  const headers = [
    'No_Ujian', 'Nama_Pemohon', 'Golongan_SIM', 'Kategori_R2_R4', 'Jenis_Permohonan',
    'No_WA', 'Waktu_Daftar', 'Status_Hasil', 'Jumlah_Kesalahan', 'Kode_Kesalahan',
    'Rincian_Kesalahan', 'Catatan_Penguji', 'Penguji_I', 'NRP_Penguji_I',
    'Waktu_Approve', 'Batas_Ujian_Ulang_14HK', 'Kode_Verifikasi'
  ];

  const rows = records.map((r) => {
    const rincian = (r.kesalahan || [])
      .map((k) => {
        const obj = findKesalahanByKode(k);
        return obj ? `[${k}] ${obj.teks}` : k;
      })
      .join('; ');
    const batas = r.status === 'TIDAK LULUS'
      ? (r.batasUjianUlang || formatDateID(hitungBatasUjianUlang(r.waktuApprove || r.waktuDaftar)))
      : '';
    return [
      r.noUjian, r.nama, r.golongan, r.kategori, r.permohonan,
      r.hp || '', r.waktuDaftar, r.status, (r.kesalahan || []).length,
      (r.kesalahan || []).join(', '), rincian, r.catatan || '',
      r.penguji1Nama || '', r.penguji1Nrp || '',
      r.waktuApprove || '', batas, r.kodeVerifikasi || ''
    ];
  });

  const csvCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Rekap_SIMPRO_Uji_Praktik_SIM_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  showToast('File CSV berhasil diunduh!');
}

function renderAll() {
  const satpasEl = document.getElementById('headerSatpasName');
  if (satpasEl) satpasEl.textContent = settings.namaSatpas;
  if (pengujiUnlocked) {
    renderAntrean();
    renderTvBoard();
    renderRekap();
  }
}

// -------------------- DELEGATED CLICK HANDLER (ZERO INLINE ONCLICK / ANTI-XSS) --------------------
document.addEventListener('click', (e) => {
  // Tutup custom dropdown jika klik di luar
  if (!e.target.closest('#golPickerWrap')) {
    closeGolonganMenu();
  }
  if (!e.target.closest('#permohonanPickerWrap')) {
    closePermohonanMenu();
  }

  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const no = btn.dataset.no || '';

  if (action === 'pick-golongan') {
    const kode = btn.dataset.kode || 'C';
    const sel = document.getElementById('regGolongan');
    if (sel) sel.value = kode;
    updateGuidePreview();
    closeGolonganMenu();
  } else if (action === 'pick-permohonan') {
    const val = btn.dataset.val || 'SIM Baru';
    syncPermohonanPickerUI(val);
    closePermohonanMenu();
  } else if (action === 'cek-hasil') {
    openCekHasil(no);
  } else if (action === 'cek-hasil-history') {
    const rec = findRecordByNo(no);
    if (rec) {
      const inp = document.getElementById('cekNoInput');
      if (inp) inp.value = rec.noUjian;
      renderCekHasil(rec.noUjian, rec);
    } else {
      openCekHasil(no);
    }
  } else if (action === 'nilai') {
    bukaFormNilai(no);
  } else if (action === 'locked-info') {
    const rec = findRecordByNo(no);
    if (rec) openLockedResultPopup(rec, false);
  } else if (action === 'cetak-a5') {
    cetakA5(no);
  } else if (action === 'share-wa') {
    shareWhatsApp(no);
  } else if (action === 'open-login-popup') {
    document.getElementById('pengujiPopup')?.classList.add('open');
  } else if (action === 'use-suggested-no') {
    const inp = document.getElementById('regNoUjian');
    if (inp) {
      inp.value = no;
      inp.focus();
      showToast(`Nomor ujian diisi ${no}. Silakan klik Daftarkan.`);
    }
  }
});

// -------------------- INIT --------------------
document.addEventListener('DOMContentLoaded', () => {
  loadLocal();
  populateGolonganSelect();
  document.getElementById('regNoUjian').value = generateAutoNoUjian();
  populateSettingsForm();

  // Signature Pad (null-safe)
  sigPad1 = initSignaturePad('sigCanvas1');
  document.getElementById('btnClearSig1')?.addEventListener('click', () => sigPad1.clear());

  // Tab navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Pop-up Pemohon buttons
  document.getElementById('btnPopupDaftar')?.addEventListener('click', () => {
    document.getElementById('pemohonPopup').classList.remove('open');
    switchTab('pemohon');
  });
  document.getElementById('btnPopupCekHasil')?.addEventListener('click', () => {
    document.getElementById('pemohonPopup').classList.remove('open');
    switchTab('cek-hasil');
  });

  // Pop-up Penguji PIN submit (Server-side Auth)
  document.getElementById('formPopupPinPenguji')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('popupPinInput');
    const btn = e.target.querySelector('button[type="submit"]');
    const pin = inp.value.trim();
    if (!pin) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Memverifikasi PIN...'; }
    const res = await loginWithPin(pin);
    if (btn) { btn.disabled = false; btn.textContent = '👮 Buka Penilaian Penguji'; }
    if (res.ok) {
      inp.value = '';
      showToast('Mode Penilaian Penguji aktif.');
    } else {
      showToast(res.error || 'PIN salah!');
    }
  });
  document.getElementById('btnClosePengujiPopup')?.addEventListener('click', () => {
    document.getElementById('pengujiPopup').classList.remove('open');
    switchTab('pemohon');
  });

  // Kategori filter pills
  document.querySelectorAll('#kategoriFilterPills .filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => setKategoriFilter(btn.dataset.kat));
  });

  // Status filter chips (Semua / Menunggu / Sudah Dinilai)
  document.querySelectorAll('#antreanStatusChips .status-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeAntreanStatusFilter = btn.dataset.st || 'ALL';
      document.querySelectorAll('#antreanStatusChips .status-chip').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderAntrean();
    });
  });

  // Floating live bar jump to approval
  document.getElementById('btnJumpApproval')?.addEventListener('click', () => {
    const target = document.getElementById('approvalSectionCard') || document.getElementById('liveStatusBox');
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // Pemohon events
  document.getElementById('regGolongan')?.addEventListener('change', updateGuidePreview);
  document.getElementById('regGolonganBtn')?.addEventListener('click', () => {
    closePermohonanMenu();
    const wrap = document.getElementById('golPickerWrap');
    const btn = document.getElementById('regGolonganBtn');
    if (!wrap) return;
    const willOpen = !wrap.classList.contains('open');
    wrap.classList.toggle('open', willOpen);
    if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  });
  document.getElementById('regPermohonanBtn')?.addEventListener('click', () => {
    closeGolonganMenu();
    const wrap = document.getElementById('permohonanPickerWrap');
    const btn = document.getElementById('regPermohonanBtn');
    if (!wrap) return;
    const willOpen = !wrap.classList.contains('open');
    wrap.classList.toggle('open', willOpen);
    if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeGolonganMenu();
      closePermohonanMenu();
      closeLockedResultPopup();
    }
  });
  document.getElementById('btnAutoNo')?.addEventListener('click', () => {
    document.getElementById('regNoUjian').value = generateAutoNoUjian();
  });
  document.getElementById('formDaftar')?.addEventListener('submit', handleDaftarSubmit);

  // Cek Hasil events (24/7 server lookup)
  document.getElementById('formCekHasil')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await renderCekHasil(document.getElementById('cekNoInput').value);
  });

  // Penguji inline login form (Server-side Auth)
  document.getElementById('formPinPenguji')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('pinInput');
    const btn = e.target.querySelector('button[type="submit"]');
    const pin = inp.value.trim();
    if (!pin) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Memverifikasi PIN...'; }
    const res = await loginWithPin(pin);
    if (btn) { btn.disabled = false; btn.textContent = 'Masuk Penilaian Penguji'; }
    if (res.ok) {
      inp.value = '';
      showToast('Mode Penilaian Penguji aktif.');
    } else {
      showToast(res.error || 'PIN salah!');
    }
  });

  // Lock / Logout buttons (baik di bar Penguji maupun tombol compact di topbar)
  document.getElementById('btnLockPenguji')?.addEventListener('click', () => lockPengujiSession(false));
  document.getElementById('btnTopLock')?.addEventListener('click', () => lockPengujiSession(false));

  document.getElementById('pengujiCariNo')?.addEventListener('input', renderAntrean);
  document.getElementById('btnCariPeserta')?.addEventListener('click', () => {
    const q = document.getElementById('pengujiCariNo').value.trim().toUpperCase();
    if (!q) return;
    const found = records.find(
      (r) =>
        (activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter) &&
        (r.noUjian.toUpperCase() === q || r.nama.toUpperCase().includes(q))
    );
    if (found) bukaFormNilai(found.noUjian);
    else showToast(`Peserta "${q}" tidak ditemukan.`);
  });

  document.getElementById('chkRuasJalan')?.addEventListener('change', (e) => {
    if (!activeRecordNo) return;
    const rec = records.find((r) => r.noUjian === activeRecordNo);
    if (!rec) return;
    const currentChecked = getCheckedKesalahan();
    renderRubrikChecklist(rec.golongan, e.target.checked, currentChecked);
  });

  document.getElementById('chkTidakHadir')?.addEventListener('change', applyAbsentToggleUI);

  document.getElementById('btnApproveSimpan')?.addEventListener('click', () => simpanApproval(false));
  document.getElementById('btnApproveCetak')?.addEventListener('click', () => simpanApproval(true));
  document.getElementById('btnBatalNilai')?.addEventListener('click', () => {
    document.getElementById('formPenilaianCard').style.display = 'none';
    activeRecordNo = null;
    setFloatingLiveBarVisible(false);
  });
  document.getElementById('btnRefreshSync')?.addEventListener('click', () => syncPullAll(false));

  // Hasil Ujian Praktik clock & fullscreen
  setInterval(() => {
    const el = document.getElementById('tvClock');
    if (el) el.textContent = new Date().toLocaleTimeString('id-ID');
  }, 1000);

  // Cek auto-reset harian tepat pukul 16.00 WIB setiap 30 detik
  setInterval(() => {
    purgeExpiredDailyRecords(true);
  }, 30000);

  setInterval(() => {
    if (!pengujiUnlocked || !authToken) return;
    const tvActive = document.getElementById('tab-monitor')?.classList.contains('active');
    const pengujiActive = document.getElementById('tab-penguji')?.classList.contains('active') && !activeRecordNo;
    if ((tvActive || pengujiActive) && settings.gasUrl) syncPullAll(true);
  }, 15000);

  document.getElementById('btnFullscreenTv')?.addEventListener('click', () => {
    const board = document.querySelector('.tv-board');
    if (!document.fullscreenElement) board?.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  // Settings & Rekap (disimpan terpusat di server!)
  document.getElementById('formSettings')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pengujiUnlocked || !authToken) {
      showToast('Login PIN petugas diperlukan untuk mengubah pengaturan.');
      return;
    }
    const newSettings = {
      kopBaris1: document.getElementById('setKop1').value.trim(),
      namaSatpas: document.getElementById('setNamaSatpas').value.trim() || DEFAULT_SETTINGS.namaSatpas,
      alamatSatpas: document.getElementById('setAlamatSatpas').value.trim() || DEFAULT_SETTINGS.alamatSatpas,
      judulA5: document.getElementById('setJudulA5').value.trim() || DEFAULT_SETTINGS.judulA5,
      pengujiR2Default: document.getElementById('setPengujiR2Default').value.trim() || DEFAULT_SETTINGS.pengujiR2Default,
      pengujiR2Nrp: settings.pengujiR2Nrp || '',
      pengujiR4Default: document.getElementById('setPengujiR4Default').value.trim() || DEFAULT_SETTINGS.pengujiR4Default,
      pengujiR4Nrp: settings.pengujiR4Nrp || ''
    };
    const newPin = document.getElementById('setPin').value.trim();
    const newGasUrl = document.getElementById('setGasUrl').value.trim() || DEFAULT_SETTINGS.gasUrl;

    settings = { ...settings, ...newSettings, gasUrl: newGasUrl };
    saveLocal();

    try {
      const res = await fetch(settings.gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'saveSettings',
          token: authToken,
          settings: newSettings,
          newPin
        })
      });
      const json = await res.json();
      if (json && json.authError) {
        await lockPengujiSession(true);
        showToast('Sesi petugas berakhir. Silakan login PIN kembali.');
        return;
      }
      if (json && json.ok) {
        if (json.settings) applyServerSettings(json.settings);
        document.getElementById('setPin').value = '';
        renderAll();
        showToast(json.pinChanged ? 'Pengaturan & PIN baru tersimpan terpusat di server!' : 'Pengaturan tersimpan terpusat ke seluruh perangkat!');
      } else {
        showToast((json && json.error) || 'Gagal menyimpan pengaturan ke server.');
      }
    } catch (err) {
      showToast('Gagal menghubungi server. Pengaturan sementara disimpan lokal.');
    }
  });

  document.getElementById('btnTestGas')?.addEventListener('click', () => {
    settings.gasUrl = document.getElementById('setGasUrl').value.trim();
    if (!settings.gasUrl) {
      showToast('Masukkan URL Web App Google Sheets terlebih dahulu.');
      return;
    }
    saveLocal();
    syncPullAll(false);
  });

  // Batch A5 print controls
  ['batchTanggal', 'batchKategori', 'batchStatus'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', updateBatchCountBadge);
  });
  document.getElementById('btnCetakMassalA5')?.addEventListener('click', cetakMassalA5);

  document.getElementById('btnExportCsv')?.addEventListener('click', exportCsv);
  document.getElementById('btnResetData')?.addEventListener('click', () => {
    if (confirm('Kosongkan tampilan data di perangkat ini? (Data riwayat di Google Sheets tetap aman, dan peserta baru setelah ini tetap muncul otomatis)')) {
      try {
        localStorage.setItem(LOCAL_CLEAR_AFTER_KEY, String(Date.now()));
      } catch (e) {}
      records = [];
      activeRecordNo = null;
      const formCard = document.getElementById('formPenilaianCard');
      if (formCard) formCard.style.display = 'none';
      setFloatingLiveBarVisible(false);
      saveLocal();
      renderAll();
      showToast('Tampilan data lokal dikosongkan. Data lama tidak akan muncul kembali.');
    }
  });

  // Locked Result Popup controls (SIMPRO R2 & R4)
  document.getElementById('btnCloseLockedPopup')?.addEventListener('click', closeLockedResultPopup);
  document.getElementById('lockedResultPopup')?.addEventListener('click', (e) => {
    if (e.target.id === 'lockedResultPopup') closeLockedResultPopup();
  });

  // A5 Preview Modal controls
  document.getElementById('btnCloseA5Modal')?.addEventListener('click', () => {
    document.getElementById('a5Modal').classList.remove('open');
  });
  document.getElementById('a5Modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'a5Modal') document.getElementById('a5Modal').classList.remove('open');
  });
  document.getElementById('btnPrintFromModal')?.addEventListener('click', () => {
    window.print();
  });

  // PWA Service Worker (scope terisolasi per aplikasi: root / r2 / r4)
  if ('serviceWorker' in navigator) {
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
    const swUrl = (window.APP_PRESET && window.APP_PRESET.swUrl) || './sw.js?v=29';
    navigator.serviceWorker.register(swUrl).catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (activeMode === 'pemohon') return;
    deferredInstallPrompt = e;
    const btn = document.getElementById('btnInstallPwa');
    if (!btn) return;
    btn.style.display = 'inline-flex';
    btn.onclick = async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      btn.style.display = 'none';
    };
  });

  applyModeAndPopups();
  renderAll();
  if (settings.gasUrl) {
    if (authToken) {
      syncPullAll(true);
    } else if (!isExaminerOnlyMode()) {
      fetchPublicConfig();
    }
  }
});
