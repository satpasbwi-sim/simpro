/* =====================================================================
   SIMPRO — Sistem Penilaian Praktik SIM Online (R2 & R4)
   Satpas Polresta Banyuwangi - Pokja Praktik SIM
   Berbasis Perpol 5/2021 jo. Perpol 2/2023 & Kep Kakorlantas 105/VIII/2023
   ===================================================================== */

// SIMPRO Admin memakai penyimpanan sendiri supaya sesinya tidak tercampur dengan R2/R4 di HP yang sama
const IS_ADMIN_APP = Boolean(window.APP_PRESET && window.APP_PRESET.mode === 'admin');
const KEY_SUFFIX = IS_ADMIN_APP ? '_admin' : '';
const STORAGE_KEY = 'simpro_records_v1' + KEY_SUFFIX;
const SETTINGS_KEY = 'simpro_settings_v1';
const AUTH_TOKEN_KEY = 'simpro_session_token_v2' + KEY_SUFFIX;
const LEGACY_AUTH_KEY = 'simpro_penguji_auth_v1';
const LOCAL_CLEAR_AFTER_KEY = 'simpro_local_clear_after_v1' + KEY_SUFFIX;
const OUTBOX_KEY = 'simpro_outbox_v1' + KEY_SUFFIX;
const REQUEST_TIMEOUT_MS = 30000;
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

let records = [];
let lastLookupRecord = null;
let historySearchCache = [];
let settings = { ...DEFAULT_SETTINGS };
let authToken = '';
let pengujiUnlocked = false;
let activeRecordNo = null;
let activeKategoriFilter = 'ALL'; // 'ALL' | 'R2' | 'R4'
let activeAntreanStatusFilter = 'ALL'; // 'ALL' | 'MENUNGGU' | 'ASSESSED'
let activePengujiTahap = 1;       // 1 = Tahap I (Lapangan) | 2 = Tahap II (Ruas Jalan)
let activeFormTahap = 1;          // 1 | 2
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

// -------------------- UTILITIES --------------------
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 3600);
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
// Selisih jam perangkat dengan server; jam HP yang salah membuat antrean tampak kosong
let clockOffsetMs = 0;
function setClockFromServer(serverNow) {
  const diff = Number(serverNow) - Date.now();
  clockOffsetMs = Number.isFinite(diff) && serverNow && Math.abs(diff) > 60000 ? diff : 0;
}
function nowMs() {
  return Date.now() + clockOffsetMs;
}

/** Data sesi ini, atau peserta hari ini yang belum selesai dinilai (tidak hilang pukul 16.00). */
function isSesiAktif(r) {
  const refIso = r.waktuApproveTahap2 || r.waktuApprove || r.waktuDaftar;
  const ts = refIso ? new Date(refIso).getTime() : 0;
  const belumSelesai = r.status === 'MENUNGGU' || (getTahap2Status(r) === 'MENUNGGU' && !getLanjutanTahap2(r));
  const HARI = 24 * 60 * 60 * 1000;
  const WIB_OFFSET = 7 * 60 * 60 * 1000;
  const hariIni = Math.floor((nowMs() + WIB_OFFSET) / HARI) * HARI - WIB_OFFSET;
  return ts >= Math.max(belumSelesai ? hariIni : getSessionCutoffWibMs(), getManualClearMs());
}

function getSessionCutoffWibMs() {
  const WIB_OFFSET = 7 * 60 * 60 * 1000;
  const nowUtc = nowMs();
  const wibNow = new Date(nowUtc + WIB_OFFSET);
  const y = wibNow.getUTCFullYear();
  const m = wibNow.getUTCMonth();
  const d = wibNow.getUTCDate();
  const today00WibUtc = Date.UTC(y, m, d, 0, 0, 0, 0) - WIB_OFFSET;
  const today16WibUtc = Date.UTC(y, m, d, 16, 0, 0, 0) - WIB_OFFSET;
  return nowUtc >= today16WibUtc ? today16WibUtc : today00WibUtc;
}

function getManualClearMs() {
  try {
    return Number(localStorage.getItem(LOCAL_CLEAR_AFTER_KEY) || 0) || 0;
  } catch (e) {
    return 0;
  }
}

function purgeExpiredDailyRecords(notify = false) {
  const before = records.length;
  simpanKeArsip(records);
  records = records.filter((r) => {
    // Jangan buang nilai yang belum terkirim atau lembar yang sedang diisi penguji
    if (r.noUjian === activeRecordNo || isPendingAssessment(r.noUjian)) return true;
    return isSesiAktif(r);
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
      showToast('Peserta yang selesai dinilai dibersihkan dari layar. Seluruh riwayat tetap tersimpan di Google Sheets.');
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
      cekInp.placeholder = 'No. Ujian atau nama';
      cekSub.textContent = 'Cari peserta dari semua tanggal untuk verifikasi atau cetak ulang lembar A5.';
    } else {
      cekInp.placeholder = 'Masukkan No. Ujian (mis. UP-2027-001)';
      cekSub.textContent = 'Masukkan Nomor Ujian Anda atau scan QR Code pada lembar A5 untuk melihat status kelulusan, rincian evaluasi kesalahan, dan jadwal ujian ulang.';
    }
  }
}

function setLoginPopupOpen(open) {
  const popup = document.getElementById('pengujiPopup');
  if (popup) popup.classList.toggle('open', Boolean(open));
  document.body.classList.toggle('has-login-popup', Boolean(open));
  if (open) {
    const errEl = document.getElementById('popupPinError');
    if (errEl) {
      errEl.textContent = '';
      errEl.style.display = 'none';
    }
    setTimeout(() => document.getElementById('popupPinInput')?.focus(), 60);
  }
}

function showPinError(targetId, msg) {
  const el = document.getElementById(targetId);
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.style.display = 'block';
  } else {
    el.textContent = '';
    el.style.display = 'none';
  }
}

async function loginWithPin(pin) {
  if (!settings.gasUrl) {
    return { ok: false, error: 'URL Google Apps Script belum dikonfigurasi.' };
  }
  try {
    const json = await fetchWithTimeout(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', app: IS_ADMIN_APP ? 'admin' : 'penguji', pin, includeRecords: true })
    });
    if (json && json.ok && json.token) {
      saveAuthToken(json.token);
      setClockFromServer(json.serverNow);
      if (json.settings) applyServerSettings(json.settings);
      renderPinNotice(json.pinInfo);

      // Jika server langsung mengembalikan records sesi aktif (1 round-trip), pakai langsung!
      if (Array.isArray(json.records)) {
        applyServerRecords(json.records);
        tandaiSinkron(true);
        saveLocal();
        updateSyncIndicator('online', 'Terhubung Google Sheets');
        isInitialQueueLoading = false;
        unlockPengujiUI(true);
        flushOutbox();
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
  arsipDimuatAt = 0;
  bukaCetakPopup(false);
  saveLocal();

  const formCard = document.getElementById('formPenilaianCard');
  if (formCard) formCard.style.display = 'none';
  setFloatingLiveBarVisible(false);
  const cekOut = document.getElementById('cekHasilOutput');
  if (cekOut) cekOut.innerHTML = '';

  updateOfficerGatesUI();
  renderAll();
  renderOutboxBanner();

  if (oldToken && settings.gasUrl) {
    fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'logout', token: oldToken })
    }).catch(() => {});
  }

  renderPinNotice(null);
  sinkronTerakhir = 0;
  sinkronGagal = 0;
  document.getElementById('sinkronBanner')?.remove();
  if (IS_ADMIN_APP || isExaminerOnlyMode()) {
    setLoginPopupOpen(true);
  }
  if (!silent) showToast('Sesi petugas dikunci. Masukkan PIN untuk masuk kembali.');
}

/** Peringatan di SIMPRO Admin bila PIN Admin belum dibuat atau PIN penguji masih bawaan. */
function renderPinNotice(pinInfo) {
  if (!IS_ADMIN_APP) return;
  document.getElementById('pinNotice')?.remove();
  if (!pinInfo) return;
  const msgs = [];
  if (!pinInfo.adminPinSet) msgs.push('PIN Admin belum dibuat, sehingga PIN penguji masih bisa membuka aplikasi ini.');
  if (pinInfo.pengujiPinDefault) msgs.push('PIN penguji masih PIN bawaan dan mudah ditebak.');
  if (!msgs.length) return;
  const bar = document.createElement('div');
  bar.id = 'pinNotice';
  bar.className = 'alert alert-warn no-print';
  bar.innerHTML = `<strong>⚠️ Amankan PIN.</strong> ${msgs.join(' ')}
    <div class="btn-group" style="margin-top:8px;"><button type="button" class="btn btn-primary btn-sm" data-action="open-pin-settings">Atur PIN sekarang</button></div>`;
  document.querySelector('main')?.prepend(bar);
}

function unlockPengujiUI(navigateToPenguji = false) {
  pengujiUnlocked = true;
  updateOfficerGatesUI();
  setLoginPopupOpen(false);
  showPinError('inlinePinError', '');
  if (navigateToPenguji) {
    switchTab(IS_ADMIN_APP ? 'pemohon' : 'penguji');
  }
  renderAll();
}

// -------------------- ANTREAN KIRIM ULANG (NILAI SAAT SINYAL PUTUS) --------------------
let isFlushingOutbox = false;

function loadOutbox() {
  try {
    const list = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveOutbox(list) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    return false;
  }
}

function findOutboxEntry(noUjian, tahap) {
  const key = String(noUjian || '').toUpperCase();
  return loadOutbox().find((x) => x.no === key && x.tahap === tahap) || null;
}

function isPendingAssessment(noUjian, tahap = 0) {
  const key = String(noUjian || '').toUpperCase();
  return loadOutbox().some((x) => x.no === key && (!tahap || x.tahap === tahap));
}

function removeFromOutbox(id) {
  saveOutbox(loadOutbox().filter((x) => x.id !== id));
  renderOutboxBanner();
}

/** Status sebelum dinilai, agar server tahu bila data sudah diubah perangkat lain. */
function getAssessmentBase(rec, tahap) {
  return tahap === 2
    ? { status: getTahap2Status(rec), kesalahan: rec.kesalahanTahap2 || [] }
    : { status: rec.status, kesalahan: rec.kesalahan || [] };
}

function queueAssessment(rec, tahap, base) {
  const no = rec.noUjian.toUpperCase();
  const list = loadOutbox();
  const prev = list.find((x) => x.no === no && x.tahap === tahap);
  const entry = {
    id: `${no}|${tahap}|${Date.now()}`,
    no,
    tahap,
    rec,
    base: prev ? prev.base : base,
    error: ''
  };
  const ok = saveOutbox([...list.filter((x) => x !== prev), entry]);
  renderOutboxBanner();
  return ok;
}

/** Tempelkan nilai yang belum terkirim di atas data server supaya tidak kembali MENUNGGU. */
function overlayPending(list) {
  const out = [...list];
  for (const x of loadOutbox()) {
    const fieldsT2 = ['statusTahap2', 'kesalahanTahap2', 'catatanTahap2', 'pengujiTahap2Nama', 'pengujiTahap2Nrp', 'waktuApproveTahap2'];
    const fields =
      x.tahap === 2
        ? fieldsT2
        : ['status', 'kesalahan', 'sertakanRuasJalan', 'catatan', 'penguji1Nama', 'penguji1Nrp', 'waktuApprove', ...(x.rec.nilaiTahap2 ? fieldsT2 : ['statusTahap2'])];
    const patch = {};
    fields.forEach((f) => { patch[f] = x.rec[f]; });
    const i = out.findIndex((r) => String(r.noUjian || '').toUpperCase() === x.no);
    if (i === -1) out.push({ ...x.rec });
    else out[i] = { ...out[i], ...patch };
  }
  return out;
}

function applyServerRecords(serverRecords) {
  const localSigMap = new Map(records.map((r) => [r.noUjian.toUpperCase(), r.ttd1 || '']));
  // Google Sheets menjadi sumber kebenaran sesi aktif, tetap menghormati tombol Kosongkan Cache Lokal
  const fresh = serverRecords
    .filter(isSesiAktif)
    .map((srv) => ({
      ...srv,
      ttd1: localSigMap.get(String(srv.noUjian || '').toUpperCase()) || '',
      ttd2: ''
    }));
  const terbuka = activeRecordNo && records.find((r) => r.noUjian === activeRecordNo);
  if (terbuka && !fresh.some((r) => r.noUjian === activeRecordNo)) fresh.push(terbuka);
  simpanKeArsip(records);
  records = overlayPending(fresh)
    .sort((a, b) => String(b.waktuDaftar || '').localeCompare(String(a.waktuDaftar || '')));
}

function applyAssessResponse(rec, res, tahap) {
  const keys = tahap === 2
    ? ['waktuApproveTahap2', 'batasUjianUlangTahap2', 'statusTahap2']
    : ['waktuApprove', 'batasUjianUlang', 'kodeVerifikasi', 'status', 'statusTahap2', 'waktuApproveTahap2', 'batasUjianUlangTahap2'];
  keys.forEach((k) => {
    if (res[k] != null && (res[k] !== '' || k.startsWith('batas') || (k === 'statusTahap2' && tahap === 1))) rec[k] = res[k];
  });
  return rec;
}

/** Kirim semua nilai tertunda, berurutan. Aman diulang: server mengabaikan kiriman yang sama. */
async function flushOutbox() {
  if (isFlushingOutbox || !authToken || !settings.gasUrl) return;
  isFlushingOutbox = true;
  let sent = 0;
  try {
    const list = loadOutbox().filter((x) => !x.conflict);
    for (const x of list) {
      const res = x.tahap === 2
        ? await syncAssessTahap2Record(x.rec, false, x.base, true)
        : await syncAssessRecord(x.rec, false, x.base, true);
      if (!res || res.offline || res.authError) break;
      if (res.ok) {
        const idx = records.findIndex((r) => r.noUjian.toUpperCase() === x.no);
        if (idx !== -1 && findOutboxEntry(x.no, x.tahap)?.id === x.id) {
          records[idx] = applyAssessResponse({ ...records[idx] }, res, x.tahap);
        }
        removeFromOutbox(x.id);
        sent++;
        continue;
      }
      saveOutbox(loadOutbox().map((y) => (y.id === x.id
        ? { ...y, error: res.error || 'Ditolak server.', conflict: res.code === 'ASSESS_CONFLICT' }
        : y)));
    }
  } finally {
    isFlushingOutbox = false;
    renderOutboxBanner();
  }
  if (sent) {
    saveLocal();
    if (!activeRecordNo) renderAll();
    showToast(`${sent} penilaian tertunda berhasil terkirim ke Google Sheets.`);
  }
}

function renderOutboxBanner() {
  let bar = document.getElementById('outboxBanner');
  const list = activeMode === 'pemohon' ? [] : loadOutbox();
  if (list.length === 0) {
    bar?.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'outboxBanner';
    bar.className = 'alert alert-warn no-print';
    bar.setAttribute('role', 'status');
    document.querySelector('main')?.prepend(bar);
  }
  const failed = list.filter((x) => x.error);
  bar.innerHTML = `
    <strong>⏳ ${list.length} penilaian belum terkirim ke Google Sheets.</strong>
    ${authToken ? 'Akan dikirim otomatis saat sinyal kembali.' : 'Masukkan PIN Petugas agar dapat dikirim.'} Jangan hapus data aplikasi ini.
    ${failed.map((x) => `
      <div style="margin-top:6px;">• <strong>${escapeHtml(x.no)}</strong> Tahap ${x.tahap === 2 ? 'II' : 'I'}: ${escapeHtml(x.error)}
        <button type="button" class="btn btn-outline btn-sm" data-action="outbox-discard" data-no="${escapeHtml(x.id)}">Hapus dari antrean</button>
      </div>`).join('')}
    <div class="btn-group" style="margin-top:8px;">
      <button type="button" class="btn btn-primary btn-sm" data-action="outbox-send">Kirim sekarang</button>
    </div>`;
}

/** fetch dengan batas waktu, supaya sinyal lemah tidak membuat tombol menggantung. */
async function fetchWithTimeout(url, options = {}, ms = REQUEST_TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { ...options, signal: ctl.signal });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// -------------------- API SYNC --------------------
async function fetchPublicConfig() {
  if (!settings.gasUrl) return;
  try {
    const json = await fetchWithTimeout(`${settings.gasUrl}?action=publicConfig`);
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
    const json = await fetchWithTimeout(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'register', token: isAdminOfficerMode() ? authToken : '', record: rec })
    });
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

async function syncAssessRecord(rec, preparePrint = false, base = null, queued = false) {
  if (!settings.gasUrl || !authToken) {
    return { ok: false, authError: !authToken, error: 'Sesi petugas belum aktif.' };
  }
  try {
    const payload = {
      action: 'assess',
      token: authToken,
      preparePrint: !!preparePrint,
      base,
      assessedAt: queued ? rec.waktuApprove : '',
      record: { ...rec, ttd1: '', ttd2: '' }
    };
    const json = await fetchWithTimeout(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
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

async function syncAssessTahap2Record(rec, preparePrint = false, base = null, queued = false) {
  if (!settings.gasUrl || !authToken) {
    return { ok: false, authError: !authToken, error: 'Sesi petugas belum aktif.' };
  }
  try {
    const payload = {
      action: 'assessTahap2',
      token: authToken,
      preparePrint: !!preparePrint,
      base,
      assessedAt: queued ? rec.waktuApproveTahap2 : '',
      record: {
        noUjian: rec.noUjian,
        golongan: rec.golongan,
        waktuDaftar: rec.waktuDaftar,
        statusTahap2: rec.statusTahap2,
        kesalahanTahap2: rec.kesalahanTahap2 || [],
        catatanTahap2: rec.catatanTahap2 || '',
        pengujiTahap2Nama: rec.pengujiTahap2Nama || '',
        pengujiTahap2Nrp: rec.pengujiTahap2Nrp || ''
      }
    };
    const json = await fetchWithTimeout(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    if (json && json.authError) {
      await lockPengujiSession(true);
      showToast('Sesi petugas berakhir. Silakan masukkan PIN kembali.');
      return json;
    }
    if (json && json.ok) {
      updateSyncIndicator('online', 'Terhubung Google Sheets');
      return json;
    }
    return json || { ok: false, error: 'Gagal menyimpan Tahap II ke Google Sheets.' };
  } catch (err) {
    console.warn('Assess Tahap II gagal:', err);
    updateSyncIndicator('offline');
    return { ok: false, offline: true, error: 'Gagal menghubungi Google Sheets.' };
  }
}

async function syncLookupRecord(noUjian, tepat = false, pantau = false) {
  if (!settings.gasUrl) return null;
  try {
    const json = await fetchWithTimeout(`${settings.gasUrl}?action=lookup&noUjian=${encodeURIComponent(noUjian)}${tepat ? '&tepat=1' : ''}${pantau ? '&pantau=1' : ''}`);
    if (json && json.ok) {
      if (json.settings) applyServerSettings(json.settings);
      return json.record || null;
    }
  } catch (err) {
    console.warn('Lookup server gagal:', err);
  }
  return undefined; // undefined menandakan offline/network error
}

// Semua riwayat peserta (khusus Admin). null = tidak berhak/sesi habis, undefined = gagal
async function fetchHistoryAll() {
  if (!settings.gasUrl || !authToken || !isAdminOfficerMode()) return null;
  try {
    const json = await fetchWithTimeout(`${settings.gasUrl}?action=list&scope=all&token=${encodeURIComponent(authToken)}`, {}, 60000);
    if (json && json.authError) {
      await lockPengujiSession(true);
      showToast('Sesi petugas berakhir. Silakan login PIN kembali.');
      return null;
    }
    if (json && json.ok && Array.isArray(json.records)) {
      if (json.settings) applyServerSettings(json.settings);
      historySearchCache = json.records;
      return json.records;
    }
  } catch (err) {
    console.warn('Pengambilan riwayat penuh gagal:', err);
  }
  return undefined;
}

async function syncSearchHistoryAll(query) {
  const q = String(query || '').trim().toUpperCase();
  if (!q) return [];
  const list = await fetchHistoryAll();
  return list && list.filter(
    (r) =>
      String(r.noUjian || '').toUpperCase().includes(q) ||
      String(r.nama || '').toUpperCase().includes(q)
  );
}

// Antrean yang tertinggal harus terlihat di semua PWA petugas, termasuk R2/R4
let sinkronTerakhir = 0;
let sinkronGagal = 0;
function tandaiSinkron(berhasil, ditolak = false, manual = false) {
  if (berhasil) {
    sinkronTerakhir = Date.now();
    sinkronGagal = 0;
  } else {
    sinkronGagal += manual ? 2 : 1;
    updateSyncIndicator('offline');
  }
  const lama = document.getElementById('sinkronBanner');
  // Satu kegagalan sesaat belum perlu diributkan
  if (sinkronGagal < 2 || !pengujiUnlocked) {
    lama?.remove();
    return;
  }
  const bar = lama || document.createElement('div');
  bar.id = 'sinkronBanner';
  bar.className = 'alert alert-warn no-print';
  bar.setAttribute('role', 'status');
  const jam = sinkronTerakhir
    ? ` sejak pukul ${new Date(sinkronTerakhir).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
    : '';
  const isi = `
    <strong>⚠️ Antrean belum diperbarui${jam}.</strong>
    ${ditolak ? 'Server Google menolak permintaan.' : 'Server tidak terjangkau.'} Peserta baru mungkin belum terlihat. Bila pesan ini tidak hilang, catat nilai di lembar kertas dulu.
    <div class="btn-group" style="margin-top:8px;"><button type="button" class="btn btn-primary btn-sm" data-action="sinkron-ulang">Coba lagi</button></div>`;
  if (bar.innerHTML !== isi) bar.innerHTML = isi;
  if (!lama) document.querySelector('main')?.prepend(bar);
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
    const json = await fetchWithTimeout(`${settings.gasUrl}?action=list&token=${encodeURIComponent(authToken)}`);
    if (json && json.authError) {
      await lockPengujiSession(true);
      if (!silent) showToast('Sesi petugas tidak valid. Silakan masukkan PIN kembali.');
      return false;
    }
    if (json && json.ok && Array.isArray(json.records)) {
      if (json.settings) applyServerSettings(json.settings);
      renderPinNotice(json.pinInfo);
      setClockFromServer(json.serverNow);
      applyServerRecords(json.records);
      saveLocal();
      updateSyncIndicator('online', 'Terhubung Google Sheets');
      tandaiSinkron(true);
      renderAll();
      if (!silent) showToast('Sinkronisasi Google Sheets berhasil!');
      return true;
    }
    console.warn('Server menolak daftar peserta:', json && json.error);
    tandaiSinkron(false, true, !silent);
    if (!silent) showToast('Sinkronisasi gagal: server Google menolak permintaan.');
  } catch (err) {
    console.warn('Sync pull gagal:', err);
    tandaiSinkron(false, false, !silent);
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
    const isActive = b.dataset.tab === tabId;
    b.classList.toggle('active', isActive);
    if (isActive) {
      if (typeof b.scrollIntoView === 'function') {
        b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      } else if (b.parentElement) {
        b.parentElement.scrollLeft = b.offsetLeft - (b.parentElement.clientWidth - b.offsetWidth) / 2;
      }
    }
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabId}`);
  });
  updateOfficerGatesUI();
  const showFloat = tabId === 'penguji' && pengujiUnlocked && Boolean(activeRecordNo);
  setFloatingLiveBarVisible(showFloat);
  if (tabId === 'monitor' && pengujiUnlocked) {
    renderTvBoard();
    if (isAdminOfficerMode()) muatArsip();
  }
  if (tabId === 'rekap' && pengujiUnlocked) {
    renderRekap();
    if (isAdminOfficerMode()) muatArsip();
  }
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
      ['pengujiHeaderActions', 'syncStatusPill', 'btnTopQrPemohon', 'btnTopLock', 'btnClosePengujiPopup', 'cardBatchPrint', 'cardQuickLinks', 'cardSettings', 'btnExportCsv', 'a5Modal'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      const rekapTitleEl = document.getElementById('rekapTableTitle');
      if (rekapTitleEl) rekapTitleEl.textContent = 'Daftar Peserta Sesi Ini';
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
      document.getElementById('brandLogo').src = `${assetBase}icon-r2-192.png?ikon=2`;
      document.getElementById('headerAppTitle').textContent = 'SIMPRO R2';
      document.getElementById('navBtnPenguji').innerHTML = `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg><span>Penilaian R2</span><span class="nav-badge" id="badgeAntrean">0</span>`;
      document.getElementById('antreanTitle').textContent = `Antrean Uji Praktik R2 • ${namaPenguji}`;
      document.getElementById('pengujiLoginTitle').textContent = 'SIMPRO R2 — Penilaian Penguji';
      document.getElementById('pengujiPopupLogo').src = `${assetBase}icon-r2-192.png?ikon=2`;
      document.getElementById('pengujiPopupTitle').textContent = 'SIMPRO R2 • Penilaian Penguji';
    } else if (isR4) {
      document.body.classList.add('mode-r4');
      setKategoriFilter('R4');
      document.getElementById('brandLogo').src = `${assetBase}icon-r4-192.png?ikon=2`;
      document.getElementById('headerAppTitle').textContent = 'SIMPRO R4';
      document.getElementById('navBtnPenguji').innerHTML = `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg><span>Penilaian R4</span><span class="nav-badge" id="badgeAntrean">0</span>`;
      document.getElementById('antreanTitle').textContent = `Antrean Uji Praktik R4 • ${namaPenguji}`;
      document.getElementById('pengujiLoginTitle').textContent = 'SIMPRO R4 — Penilaian Penguji';
      document.getElementById('pengujiPopupLogo').src = `${assetBase}icon-r4-192.png?ikon=2`;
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
      setLoginPopupOpen(true);
    }
    return;
  }

  // SIMPRO Admin: seluruh menu berada di balik PIN Admin
  if (activeMode === 'admin') {
    document.body.classList.add('mode-admin');
    if (authToken) {
      unlockPengujiUI(!cekParam);
    } else {
      updateOfficerGatesUI();
      setLoginPopupOpen(true);
    }
    if (cekParam) openCekHasil(cekParam);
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

  const tahap2ListEl = document.getElementById('guideTahap2List');
  if (tahap2ListEl && RUBRIK_KESALAHAN.RUAS_JALAN && RUBRIK_KESALAHAN.RUAS_JALAN[0]) {
    const rjItems = RUBRIK_KESALAHAN.RUAS_JALAN[0].items || [];
    tahap2ListEl.innerHTML = rjItems
      .map((it) => `<li><strong>[${escapeHtml(it.kode)}]</strong> ${escapeHtml(it.teks)}</li>`)
      .join('');
    const t2Cnt = document.getElementById('guideTahap2Count');
    if (t2Cnt) t2Cnt.textContent = `${rjItems.length} Indikator`;
  }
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
  const isRegTahap2 = permohonan === 'Ujian Praktik Tahap II';
  const rec = {
    noUjian,
    nama,
    golongan,
    kategori: info.kategori,
    permohonan,
    hp,
    waktuDaftar: new Date().toISOString(),
    status: isRegTahap2 ? 'LULUS' : 'MENUNGGU',
    kesalahan: [],
    sertakanRuasJalan: false,
    catatan: isRegTahap2 ? 'Pendaftaran Ujian Praktik Tahap II (Ruas Jalan Tertentu)' : '',
    penguji1Nama: '',
    penguji1Nrp: '',
    penguji2Nama: '',
    penguji2Nrp: '',
    ttd1: '',
    ttd2: '',
    waktuApprove: '',
    kodeVerifikasi: '',
    statusTahap2: isRegTahap2 ? 'MENUNGGU' : '',
    kesalahanTahap2: [],
    catatanTahap2: '',
    pengujiTahap2Nama: '',
    pengujiTahap2Nrp: '',
    waktuApproveTahap2: '',
    batasUjianUlangTahap2: ''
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

  if (!srvRes.ok && srvRes.offline) {
    // Isian sengaja dibiarkan supaya pemohon tinggal menekan tombol lagi
    box.style.display = 'block';
    box.innerHTML = `
      <div class="alert alert-warn" style="margin:0;">
        <strong>⚠️ Pendaftaran BELUM terkirim.</strong><br/>
        Koneksi internet terputus atau terlalu lambat. Isian Anda masih ada; periksa sinyal lalu tekan <strong>Daftarkan Peserta Uji Praktik</strong> sekali lagi. Jika muncul keterangan nomor sudah terdaftar, periksa lewat menu Cek Hasil Peserta.
      </div>`;
    showToast('Pendaftaran belum terkirim. Periksa sinyal lalu coba lagi.');
    return;
  }

  if (!srvRes.ok) {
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

  // Peserta yang mengulang cukup memakai nomor aslinya; server yang memilih nomor ulangnya
  const noFinal = srvRes.noUjian || noUjian;
  const nomorUlang = noFinal !== noUjian;
  rec.noUjian = noFinal;
  if (srvRes.waktuDaftar) rec.waktuDaftar = srvRes.waktuDaftar;
  if (srvRes.peringatanUlang) rec.peringatanUlang = srvRes.peringatanUlang;
  if (srvRes.status) rec.status = srvRes.status;
  if (srvRes.statusTahap2 != null) rec.statusTahap2 = srvRes.statusTahap2;
  if (pengujiUnlocked) {
    records = [rec, ...records.filter((r) => r.noUjian.toUpperCase() !== noFinal)];
    saveLocal();
    renderAll();
  }
  lastLookupRecord = { ...rec, hp: '' };

  const cekUrl = buildCekUrl(noFinal);
  const isT2Success = isRegTahap2 || srvRes.isTahap2Queue;
  box.style.display = 'block';
  box.innerHTML = `
    <div class="reg-success-card">
      <div class="reg-success-info">
        <strong>✅ ${isT2Success ? 'Pendaftaran Ujian Tahap II Berhasil!' : 'Pendaftaran Berhasil!'}</strong><br/>
        <span class="reg-success-no">${escapeHtml(noFinal)}</span><br/>
        <strong>${escapeHtml(nama)}</strong> • ${escapeHtml(info.nama)} (${escapeHtml(info.kategori)})<br/>
        ${nomorUlang ? `<small>Tercatat sebagai ujian lanjutan dari nomor <strong>${escapeHtml(nomorAsal(noFinal))}</strong>. Untuk cek hasil atau mendaftar lagi, cukup ketik <strong>${escapeHtml(nomorAsal(noFinal))}</strong>.</small><br/>` : ''}
        <small>${isT2Success
          ? `Silakan menuju lokasi <strong>Ujian Praktik Tahap II (Ruas Jalan Tertentu) ${escapeHtml(info.kategori)}</strong>. Simpan / screenshot <strong>No. Ujian</strong> Anda untuk cek hasil atau scan QR di samping.`
          : `Silakan menuju lapangan uji praktik ${escapeHtml(info.kategori)}. Simpan / screenshot <strong>No. Ujian</strong> Anda untuk cek hasil atau scan QR di samping.`}</small>
        <div class="btn-group" style="margin-top:10px;">
          <button type="button" class="btn btn-primary btn-sm" data-action="cek-hasil" data-tepat="1" data-no="${escapeHtml(noFinal)}">Lihat Status Saya</button>
        </div>
      </div>
      <div class="reg-success-qr">
        ${generateQRSvg(cekUrl, 86)}
        <div class="reg-success-qr-label">QR Cek Hasil</div>
      </div>
    </div>
    ${srvRes.peringatanUlang ? `<div class="alert alert-warn" style="margin:10px 0 0;"><strong>Perhatian:</strong> ${escapeHtml(teksPeringatanUlang(srvRes.peringatanUlang))} Tanyakan kepada petugas sebelum menuju lapangan.</div>` : ''}
  `;

  document.getElementById('formDaftar').reset();
  if (activeMode !== 'pemohon') {
    document.getElementById('regNoUjian').value = generateAutoNoUjian();
  }
  syncPermohonanPickerUI('SIM Baru');
  updateGuidePreview();
  showToast(`Peserta ${noFinal} berhasil didaftarkan!`);
}

// -------------------- TAB 2: CEK HASIL PESERTA (24/7 SERVER LOOKUP) --------------------
function openCekHasil(noUjian, tepat = false) {
  switchTab('cek-hasil');
  const inp = document.getElementById('cekNoInput');
  if (inp) inp.value = noUjian;
  renderCekHasil(noUjian, null, tepat);
}

/** Riwayat semua ujian satu peserta; nomor asli selalu menampilkan ujian terakhirnya. */
function riwayatUjianHtml(rec) {
  const list = rec.riwayatUjian || [];
  if (list.length < 2) return '';
  const badge = (st) => `<span class="badge ${st === 'LULUS' ? 'badge-lulus' : st === 'TIDAK LULUS' ? 'badge-tidak' : st === 'TIDAK HADIR' ? 'badge-tidak-hadir' : 'badge-menunggu'}">${escapeHtml(st)}</span>`;
  return `
    <div class="riwayat-ujian">
      <h4>Riwayat ujian No. ${escapeHtml(nomorAsal(rec.noUjian))} (${list.length} pendaftaran)</h4>
      ${[...list].reverse().map((x) => `
        <div class="riwayat-baris">
          <div>
            <strong>${escapeHtml(x.noUjian)}</strong> <small>${escapeHtml(formatDateID(x.waktu))}</small>
            <div class="riwayat-status">${x.tahap2Saja ? '' : `Tahap I ${badge(x.status)}`}${x.status === 'LULUS' ? ` Tahap II ${badge(x.statusTahap2 || 'MENUNGGU')}` : ''}</div>
          </div>
          ${x.noUjian === rec.noUjian
            ? '<small>Ditampilkan</small>'
            : `<button type="button" class="btn btn-outline btn-sm" data-action="cek-hasil" data-tepat="1" data-no="${escapeHtml(x.noUjian)}">Lihat</button>`}
        </div>`).join('')}
    </div>`;
}

// Cek Hasil yang masih MENUNGGU diperiksa ulang tiap menit, paling lama 3 jam
const PANTAU_JEDA_MS = 60000;
const PANTAU_MAKS_MS = 3 * 60 * 60 * 1000;
let pantauCek = null;

function sidikHasil(rec) {
  const t2 = getHasilTahap2(rec);
  return [rec.noUjian, rec.status, t2.no, t2.status].join('|');
}

function aturPantauCek(rec, q, tepat) {
  const menunggu = rec.status === 'MENUNGGU' || (rec.status === 'LULUS' && getHasilTahap2(rec).status === 'MENUNGGU');
  if (!menunggu || isAdminOfficerMode() || isPreviousDayRecord(rec)) {
    pantauCek = null;
    return;
  }
  const no = q || rec.noUjian;
  const mulai = pantauCek && pantauCek.no === no ? pantauCek.mulai : Date.now();
  pantauCek = { no, tepat, mulai, terakhir: Date.now(), sidik: sidikHasil(rec) };
}

async function pantauCekHasil() {
  const p = pantauCek;
  if (!p || p.sibuk || document.hidden || Date.now() - p.terakhir < PANTAU_JEDA_MS) return;
  if (!document.getElementById('tab-cek-hasil')?.classList.contains('active')) return;
  if (Date.now() - p.mulai > PANTAU_MAKS_MS) {
    pantauCek = null;
    return;
  }
  p.sibuk = true;
  const rec = await syncLookupRecord(p.no, p.tepat, true);
  p.sibuk = false;
  p.terakhir = Date.now();
  // Pemohon bisa sudah membuka nomor lain selama menunggu server
  if (pantauCek !== p || !rec || sidikHasil(rec) === p.sidik) return;
  renderCekHasil(p.no, rec, p.tepat);
  showToast('Hasil ujian diperbarui.');
}

async function renderCekHasil(noQuery, preselectedRec = null, tepat = false) {
  const q = String(noQuery || '').trim().toUpperCase();
  const out = document.getElementById('cekHasilOutput');
  if (!q && !preselectedRec) {
    out.innerHTML = '';
    return;
  }

  const adminMode = isAdminOfficerMode();
  let rec = preselectedRec;
  let serverGagal = false;
  const pantauLama = pantauCek;
  pantauCek = null;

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
      const lookedUp = await syncLookupRecord(q, tepat);
      if (lookedUp === undefined) {
        rec = findRecordByNo(q);
        serverGagal = !rec;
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
      serverGagal = matches === undefined;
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
          ${serverGagal
            ? `<strong>Hasil belum bisa dibuka.</strong> Server tidak terjangkau, jadi ini bukan berarti nomor <strong>${escapeHtml(q)}</strong> tidak terdaftar. Periksa sinyal lalu tekan Cek Hasil lagi.`
            : adminMode
            ? `Data peserta dengan kata kunci <strong>${escapeHtml(q)}</strong> tidak ditemukan pada seluruh riwayat Google Sheets.`
            : `Nomor Ujian <strong>${escapeHtml(q)}</strong> tidak ditemukan. Pastikan penulisan benar lalu coba lagi.`}
        </div>
      </div>`;
    return;
  }

  pantauCek = pantauLama;
  aturPantauCek(rec, q, tepat);
  const catatanPantau = pantauCek ? ' Halaman ini memeriksa hasil setiap menit selama dibuka.' : '';
  const info = getGolonganInfo(rec.golongan);
  const isPrevDay = isPreviousDayRecord(rec);
  const t2 = getHasilTahap2(rec);
  const t2Status = t2.status;
  const t2DoneLulus = rec.status === 'LULUS' && t2Status === 'LULUS';
  const t2Failed = rec.status === 'LULUS' && t2Status === 'TIDAK LULUS';
  const t2Absent = rec.status === 'LULUS' && t2Status === 'TIDAK HADIR';

  let heroClass = 'menunggu';
  let heroLabel = 'MENUNGGU PENILAIAN TAHAP&nbsp;I';
  if (t2DoneLulus) {
    heroClass = 'lulus';
    heroLabel = 'LULUS TAHAP&nbsp;I &amp; TAHAP&nbsp;II';
  } else if (t2Failed) {
    heroClass = 'tidak';
    heroLabel = 'BELUM LULUS UJIAN TAHAP&nbsp;II';
  } else if (t2Absent) {
    heroClass = 'tidak-hadir';
    heroLabel = 'TIDAK HADIR UJIAN TAHAP&nbsp;II';
  } else if (rec.status === 'LULUS') {
    heroClass = 'lulus';
    heroLabel = 'LULUS UJIAN TAHAP&nbsp;I';
  } else if (rec.status === 'TIDAK LULUS') {
    heroClass = 'tidak';
    heroLabel = 'BELUM LULUS UJIAN TAHAP&nbsp;I';
  } else if (rec.status === 'TIDAK HADIR') {
    heroClass = 'tidak-hadir';
    heroLabel = 'PESERTA TIDAK HADIR';
  }

  const archiveNoticeHtml = adminMode && isPrevDay && (rec.status === 'LULUS' || rec.status === 'TIDAK LULUS')
    ? `<div class="alert alert-info">
         <strong>📅 Arsip Riwayat Lintas Hari (Terverifikasi Google Sheets):</strong><br/>
         Hasil ujian ini berasal dari tanggal <strong>${escapeHtml(formatDateID(rec.waktuApproveTahap2 || rec.waktuApprove || rec.waktuDaftar))}</strong>. Cocokkan identitas e-KTP pemohon sebelum melakukan cetak ulang lembar A5.
       </div>`
    : '';

  let detailHtml = '';
  if (t2.no) {
    detailHtml = `
      <div class="alert ${t2DoneLulus ? 'alert-ok' : t2Failed || t2Absent ? 'alert-warn' : 'alert-info'}">
        <strong>Tahap I: LULUS.</strong> Tahap II memakai <strong>No. ${escapeHtml(t2.no)}</strong> dengan status <strong>${escapeHtml(t2.status)}</strong>.
        <div style="margin-top:10px;"><button type="button" class="btn btn-primary btn-sm" data-action="cek-hasil" data-tepat="1" data-no="${escapeHtml(t2.no)}">Lihat hasil No. ${escapeHtml(t2.no)}</button></div>
      </div>`;
  } else if (rec.status === 'MENUNGGU') {
    detailHtml = `
      <div class="alert alert-info">
        Peserta sudah terdaftar pada antrean uji praktik Tahap I <strong>${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong>. Hasil tampil setelah penguji selesai menilai.${catatanPantau}
      </div>`;
  } else if (rec.status === 'TIDAK HADIR') {
    detailHtml = `
      <div class="alert alert-warn">
        Peserta tercatat <strong>TIDAK HADIR</strong> pada sesi uji praktik Tahap I <strong>${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong>. Silakan hubungi petugas Satpas untuk penjadwalan ulang.
      </div>`;
  } else if (t2DoneLulus) {
    detailHtml = `
      <div class="alert alert-ok">
        <strong>Selamat!</strong> Anda dinyatakan <strong>LULUS Ujian Praktik Tahap I (Lapangan) &amp; Tahap II (Ruas Jalan Tertentu)</strong> untuk <strong>${escapeHtml(info.nama)}</strong> (0 pelanggaran).<br/>
        Silakan tunjukkan kepada petugas uji praktik untuk dicetak bukti lulus ini dan selanjutnya menuju loket (Pencetakan &amp; Penyerahan SIM) untuk mengambil SIM.
      </div>`;
  } else if (t2Failed) {
    const batasUlangT2 = rec.batasUjianUlangTahap2 || hitungBatasUjianUlang(rec.waktuApproveTahap2 || rec.waktuApprove || rec.waktuDaftar);
    const batasKeyT2 = typeof batasUlangT2 === 'string' ? batasUlangT2.slice(0, 10) : getWibDateKeyFromIso(batasUlangT2.toISOString());
    const todayKey = getWibDateKeyFromIso(new Date().toISOString());
    const isExpiredT2 = Boolean(batasKeyT2 && todayKey && todayKey > batasKeyT2);
    const kesalahanT2Items = (rec.kesalahanTahap2 || []).map((kode) => findKesalahanByKode(kode)).filter(Boolean);
    detailHtml = `
      <div class="alert alert-ok" style="margin-bottom:8px;">
        <strong>✓ Ujian Tahap I (Lapangan): LULUS</strong> (0 pelanggaran)
      </div>
      <div class="alert alert-warn">
        <strong>Informasi Ujian Ulang Tahap II — Ruas Jalan Tertentu (Perpol 5/2021 Ps. 19 ayat 4 &amp; Kep/105/VIII/2023 Huruf M):</strong><br/>
        ${isExpiredT2
          ? `⚠️ Masa tenggang ujian ulang Tahap II <strong>14 hari kerja</strong> telah berakhir pada <strong>${escapeHtml(formatDateID(batasUlangT2))}</strong>. Pemohon wajib mendaftar ulang sesuai ketentuan.`
          : `Anda diberikan kesempatan ujian ulang Tahap II paling banyak <strong>2 (dua) kali</strong> dalam <strong>14 hari kerja</strong>, paling lambat sampai dengan: <strong>${escapeHtml(formatDateID(batasUlangT2))}</strong>.`}
      </div>
      <h4 style="color:var(--navy); margin:12px 0 8px;">Rincian Kesalahan Tahap II (Ruas Jalan) &amp; Saran Perbaikan (${kesalahanT2Items.length} poin):</h4>
      ${kesalahanT2Items
        .map(
          (k) => `
        <div class="advice-item">
          <div><span class="rubrik-code" style="background:var(--red); color:#fff;">${escapeHtml(k.kode)}</span> <strong>${escapeHtml(k.teks)}</strong></div>
          <div style="font-size:0.8rem; color:#7c2d12; margin-top:4px;">💡 <em>Saran Latihan:</em> ${escapeHtml(k.saran)}</div>
        </div>`
        )
        .join('')}
    `;
  } else if (t2Absent) {
    detailHtml = `
      <div class="alert alert-ok" style="margin-bottom:8px;">
        <strong>✓ Ujian Tahap I (Lapangan): LULUS</strong>
      </div>
      <div class="alert alert-warn">
        Peserta tercatat <strong>TIDAK HADIR</strong> pada sesi Ujian Praktik Tahap II (Ruas Jalan Tertentu). Silakan hubungi petugas Satpas untuk penjadwalan ulang.
      </div>`;
  } else if (rec.status === 'LULUS') {
    detailHtml = `
      <div class="alert alert-ok">
        <strong>Selamat!</strong> Anda tidak melakukan kesalahan pada seluruh materi uji praktik <strong>${escapeHtml(info.nama)}</strong> (0 pelanggaran).<br/>
        Silakan tunjukkan kepada petugas uji praktik untuk dicetak bukti lulus ujian tahap I.
      </div>
      <div class="alert alert-info" style="margin-top:8px;">
        <strong>Tahap Selanjutnya (Tahap II):</strong> Ujian Praktik pada <strong>Ruas Jalan Tertentu</strong> (11 Indikator Kep/105/VIII/2023 Huruf K &amp; L). Status saat ini: <strong>MENUNGGU PENILAIAN TAHAP II</strong>.${catatanPantau}
      </div>`;
  } else {
    const batasUlang = rec.batasUjianUlang || hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar);
    const batasKey = typeof batasUlang === 'string' ? batasUlang.slice(0, 10) : getWibDateKeyFromIso(batasUlang.toISOString());
    const todayKey = getWibDateKeyFromIso(new Date().toISOString());
    const isExpiredRetest = Boolean(batasKey && todayKey && todayKey > batasKey);
    const kesalahanItems = (rec.kesalahan || []).map((kode) => findKesalahanByKode(kode)).filter(Boolean);
    detailHtml = `
      <div class="alert alert-warn">
        <strong>Informasi Ujian Ulang Tahap I (Perpol 5/2021 Pasal 19 ayat 4 &amp; Kep/105/VIII/2023 Huruf M):</strong><br/>
        ${isExpiredRetest
          ? `⚠️ Masa tenggang ujian praktik ulang <strong>14 hari kerja</strong> telah berakhir pada <strong>${escapeHtml(formatDateID(batasUlang))}</strong>. Pemohon wajib mendaftar ulang dari awal sesuai ketentuan yang berlaku.`
          : `Anda diberikan kesempatan mengikuti ujian praktik ulang paling banyak <strong>2 (dua) kali</strong> dalam tenggang waktu <strong>14 hari kerja</strong>, paling lambat sampai dengan: <strong>${escapeHtml(formatDateID(batasUlang))}</strong>.`}
      </div>
      <h4 style="color:var(--navy); margin:12px 0 8px;">Rincian Kesalahan Tahap I yang Dilanggar &amp; Saran Perbaikan (${kesalahanItems.length} poin):</h4>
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
  const canAdminPrintT1 = adminMode && (rec.status === 'LULUS' || rec.status === 'TIDAK LULUS');
  const canAdminPrintT2 = adminMode && !t2.no && rec.status === 'LULUS' && (t2Status === 'LULUS' || t2Status === 'TIDAK LULUS');
  const belumDinilai = !rec.waktuApprove && !rec.waktuApproveTahap2 && rec.status !== 'TIDAK LULUS';
  const noAttr = `data-no="${escapeHtml(rec.noUjian)}"`;
  const printBtns = [
    canAdminPrintT1 ? `<button type="button" class="btn btn-primary btn-sm" data-action="cetak-a5" data-tahap="1" ${noAttr}>🖨️ ${isPrevDay ? 'Cetak Ulang T1' : 'Cetak A5 T1'}</button>` : '',
    canAdminPrintT2 ? `<button type="button" class="btn btn-success btn-sm" data-action="cetak-a5" data-tahap="2" ${noAttr}>🖨️ ${isPrevDay ? 'Cetak Ulang T2' : 'Cetak A5 T2'}</button>` : '',
    canAdminPrintT1 && canAdminPrintT2 ? `<button type="button" class="btn btn-gold btn-sm" data-action="cetak-a5" data-tahap="semua" ${noAttr}>🖨️ Cetak T1 &amp; T2</button>` : ''
  ].filter(Boolean);
  const editBtns = adminMode
    ? [
        rec.waktuApprove ? `<button type="button" class="btn btn-outline btn-sm" data-action="koreksi-nilai" data-tahap="1" ${noAttr}>Koreksi T1</button>` : '',
        rec.status === 'LULUS' && rec.waktuApproveTahap2 ? `<button type="button" class="btn btn-outline btn-sm" data-action="koreksi-nilai" data-tahap="2" ${noAttr}>Koreksi T2</button>` : '',
        `<button type="button" class="btn btn-outline btn-sm" data-action="ubah-data" ${noAttr}>Ubah Data</button>`,
        belumDinilai ? `<button type="button" class="btn btn-outline-danger btn-sm" data-action="batalkan-peserta" ${noAttr}>Batalkan</button>` : ''
      ].filter(Boolean)
    : [];
  const adminActionBarHtml = (printBtns.length || editBtns.length)
    ? `<div class="admin-result-actions">${printBtns.join('')}${printBtns.length && editBtns.length ? '<span class="admin-action-sep" aria-hidden="true"></span>' : ''}${editBtns.join('')}</div>`
    : '';

  // 4-Step Progress Stepper: Daftar -> Tahap I -> Tahap II -> Selesai / Uji Ulang
  const stepT1State =
    rec.status === 'LULUS'
      ? 'done'
      : rec.status === 'TIDAK LULUS'
      ? 'done-tidak'
      : rec.status === 'TIDAK HADIR'
      ? 'warn'
      : 'active';
  const stepT2State =
    rec.status !== 'LULUS'
      ? 'pending'
      : t2Status === 'LULUS'
      ? 'done'
      : t2Status === 'TIDAK LULUS'
      ? 'done-tidak'
      : t2Status === 'TIDAK HADIR'
      ? 'warn'
      : 'active';
  const perluUlang = rec.status === 'TIDAK LULUS' || t2Failed;
  const stepFinalState = t2DoneLulus
    ? 'done-lulus'
    : perluUlang
    ? 'retry'
    : (rec.status === 'TIDAK HADIR' || t2Absent)
    ? 'done-absent'
    : 'pending';
  const stepFinalLabel = t2DoneLulus ? 'Siap SIM' : perluUlang ? 'Uji Ulang' : 'Selesai';
  const stepFinalIcon = t2DoneLulus ? '✓' : perluUlang ? '↻' : (rec.status === 'TIDAK HADIR' || t2Absent) ? '–' : '★';

  const heroSvg =
    heroClass === 'lulus'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`
      : heroClass === 'tidak'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`
      : heroClass === 'tidak-hadir'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="8" y1="12" x2="16" y2="12"></line></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;

  out.innerHTML = `
    <div class="card result-pass">
      <div class="status-stepper status-stepper-4" aria-label="Tahapan Proses Uji Praktik">
        <div class="step-item done">
          <span class="step-dot">✓</span>
          <span class="step-label">Daftar</span>
        </div>
        <div class="step-line ${stepT1State === 'done' ? 'filled' : ''}"></div>
        <div class="step-item ${stepT1State}">
          <span class="step-dot">${stepT1State === 'done' ? '✓' : stepT1State === 'done-tidak' ? '!' : '1'}</span>
          <span class="step-label">Tahap I</span>
        </div>
        <div class="step-line ${stepT2State === 'done' ? 'filled' : ''}"></div>
        <div class="step-item ${stepT2State}">
          <span class="step-dot">${stepT2State === 'done' ? '✓' : stepT2State === 'done-tidak' ? '!' : '2'}</span>
          <span class="step-label">Tahap II</span>
        </div>
        <div class="step-line ${t2DoneLulus ? 'filled' : ''}"></div>
        <div class="step-item ${stepFinalState}">
          <span class="step-dot">${stepFinalIcon}</span>
          <span class="step-label">${stepFinalLabel}</span>
        </div>
      </div>

      <div class="result-hero ${heroClass}">
        <div class="result-hero-icon" aria-hidden="true">${heroSvg}</div>
        <div class="result-hero-org">HASIL UJIAN PRAKTIK SIM • ${escapeHtml(settings.namaSatpas)}</div>
        <h2>${heroLabel}</h2>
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
          <span class="pass-info-lbl">Status Tahap I</span>
          <strong class="pass-info-val">${escapeHtml(rec.status || 'MENUNGGU')}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Status Tahap II</span>
          <strong class="pass-info-val">${escapeHtml(t2Status || 'Belum Tahap II')}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Waktu Approve T1</span>
          <strong class="pass-info-val">${formatDateTimeID(rec.waktuApprove)}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Waktu Approve T2</span>
          <strong class="pass-info-val">${formatDateTimeID(t2.waktu)}</strong>
        </div>
        <div class="pass-info-cell">
          <span class="pass-info-lbl">Kode Verifikasi</span>
          <strong class="pass-info-val">${escapeHtml(rec.kodeVerifikasi || '-')}</strong>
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
          ${rec.catatan ? `<div class="alert alert-info" style="margin-top:10px;"><strong>Catatan Penguji Tahap I:</strong> ${escapeHtml(rec.catatan)}</div>` : ''}
          ${rec.catatanTahap2 ? `<div class="alert alert-info" style="margin-top:8px;"><strong>Catatan Penguji Tahap II:</strong> ${escapeHtml(rec.catatanTahap2)}</div>` : ''}
          ${riwayatUjianHtml(rec)}
          ${adminActionBarHtml}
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
        <span>🗂️ Hasil Pencarian "${escapeHtml(query)}"</span>
        <span class="badge badge-r2">${matches.length} data ditemukan</span>
      </div>
      <p class="card-sub">Dari semua tanggal. Pilih peserta untuk melihat detail atau mencetak ulang A5.</p>
      <div class="table-wrap tabel-lipat">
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
                    <td>${escapeHtml(formatDateTimeID(r.waktuApprove || r.waktuDaftar))}</td>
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
let approvalObserver = null;
function setFloatingLiveBarVisible(visible) {
  const bar = document.getElementById('floatingLiveBar');
  const shouldShow = Boolean(bar && visible && activeRecordNo);
  if (bar) {
    bar.classList.toggle('open', shouldShow);
    if (!shouldShow) bar.classList.remove('at-approval');
  }
  document.body.classList.toggle('has-floating-bar', shouldShow);

  if (approvalObserver) {
    approvalObserver.disconnect();
    approvalObserver = null;
  }
  if (shouldShow && typeof IntersectionObserver !== 'undefined') {
    const target = document.getElementById('btnApproveSimpan') || document.getElementById('approvalSectionCard');
    if (target) {
      approvalObserver = new IntersectionObserver(
        (entries) => {
          const isVisible = entries.some((en) => en.isIntersecting);
          bar?.classList.toggle('at-approval', isVisible);
        },
        { threshold: 0.15 }
      );
      approvalObserver.observe(target);
    }
  }
}

function renderAntrean() {
  const katRecords = records.filter(
    (r) => activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter
  );
  const waitingT1 = katRecords.filter((r) => r.status === 'MENUNGGU').length;
  const waitingT2 = katRecords.filter((r) => r.status === 'LULUS' && getTahap2Status(r) === 'MENUNGGU' && !getLanjutanTahap2(r)).length;

  const badgeEl = document.getElementById('badgeAntrean');
  if (badgeEl) badgeEl.textContent = waitingT1 + waitingT2;

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setTxt('tahapCnt1', waitingT1);
  setTxt('tahapCnt2', waitingT2);

  const tbody = document.getElementById('tabelAntreanBody');
  const cardList = document.getElementById('antreanCardList');
  if (!tbody) return;

  const isT2Mode = activePengujiTahap === 2;
  const query = (document.getElementById('pengujiCariNo')?.value || '').trim().toUpperCase();
  const baseList = katRecords.filter((r) => {
    if (isT2Mode && (r.status !== 'LULUS' || getLanjutanTahap2(r))) return false;
    const matchQuery =
      !query ||
      r.noUjian.toUpperCase().includes(query) ||
      r.nama.toUpperCase().includes(query);
    return matchQuery;
  });

  const getEffStatus = (r) => (isT2Mode ? getTahap2Status(r) : r.status);
  const cntAll = baseList.length;
  const cntWait = baseList.filter((r) => getEffStatus(r) === 'MENUNGGU').length;
  const cntDone = baseList.filter((r) => getEffStatus(r) !== 'MENUNGGU').length;
  setTxt('chipCntAll', cntAll);
  setTxt('chipCntWait', cntWait);
  setTxt('chipCntDone', cntDone);

  const list = baseList.filter((r) => {
    const st = getEffStatus(r);
    if (activeAntreanStatusFilter === 'MENUNGGU') return st === 'MENUNGGU';
    if (activeAntreanStatusFilter === 'ASSESSED') return st !== 'MENUNGGU';
    return true;
  });

  if (list.length === 0) {
    const emptyMsg = isInitialQueueLoading
      ? '🔄 Memuat data antrean terbaru dari Google Sheets...'
      : isT2Mode
      ? (activeAntreanStatusFilter === 'MENUNGGU'
          ? 'Tidak ada peserta Lulus Tahap I yang menunggu penilaian Tahap II.'
          : activeAntreanStatusFilter === 'ASSESSED'
          ? 'Belum ada peserta yang selesai dinilai Tahap II.'
          : 'Belum ada peserta yang Lulus Tahap I untuk mengikuti Ujian Tahap II (Ruas Jalan).')
      : activeAntreanStatusFilter === 'MENUNGGU'
      ? 'Tidak ada peserta yang menunggu penilaian Tahap I.'
      : activeAntreanStatusFilter === 'ASSESSED'
      ? 'Belum ada peserta yang selesai dinilai Tahap I.'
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
      const effStatus = getEffStatus(r);
      const errCount = isT2Mode ? (r.kesalahanTahap2 || []).length : (r.kesalahan || []).length;
      const stBadge =
        effStatus === 'LULUS'
          ? `<span class="badge badge-lulus">${isT2Mode ? 'LULUS T2' : 'LULUS'}</span>`
          : effStatus === 'TIDAK LULUS'
          ? `<span class="badge badge-tidak">${isT2Mode ? 'TIDAK LULUS T2' : 'TIDAK LULUS'} (${errCount})</span>`
          : effStatus === 'TIDAK HADIR'
          ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
          : `<span class="badge badge-menunggu">${isT2Mode ? 'MENUNGGU T2' : 'MENUNGGU'}</span>`;
      const canPrint = !examinerOnly && (effStatus === 'LULUS' || effStatus === 'TIDAK LULUS');
      const isLockedExaminer = examinerOnly && effStatus !== 'MENUNGGU';
      const nilaiAction = isT2Mode ? 'nilai-t2' : 'nilai';
      const lockAction = isT2Mode ? 'locked-info-t2' : 'locked-info';
      const primaryActionBtn = isLockedExaminer
        ? `<button type="button" class="btn btn-locked btn-sm" data-action="${lockAction}" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai</button>`
        : `<button type="button" class="btn btn-primary btn-sm" data-action="${nilaiAction}" data-no="${escapeHtml(r.noUjian)}">${effStatus === 'MENUNGGU' ? (isT2Mode ? '🛣️ Nilai T2' : '✏️ Nilai') : (isT2Mode ? '📝 Ubah T2' : '📝 Ubah')}</button>`;
      return `
        <tr>
          <td><strong>${escapeHtml(r.noUjian)}</strong></td>
          <td>${escapeHtml(r.nama)}${effStatus === 'MENUNGGU' && r.peringatanUlang ? `<div class="peringatan-ulang">⚠️ ${escapeHtml(teksPeringatanUlang(r.peringatanUlang))}</div>` : ''}</td>
          <td><span class="badge ${r.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}">${escapeHtml(info.nama)}</span></td>
          <td>${escapeHtml(isT2Mode ? 'Tahap II · Ruas Jalan' : r.permohonan)}</td>
          <td>${stBadge}</td>
          <td>
            <div class="btn-group">
              ${primaryActionBtn}
              ${canPrint ? `<button type="button" class="btn btn-outline btn-sm" data-action="cetak-a5" data-tahap="${isT2Mode ? '2' : '1'}" data-no="${escapeHtml(r.noUjian)}">🖨️ A5${isT2Mode ? ' T2' : ''}</button>` : ''}
            </div>
          </td>
        </tr>`;
    })
    .join('');

  if (cardList) {
    cardList.innerHTML = list
      .map((r) => {
        const info = getGolonganInfo(r.golongan);
        const effStatus = getEffStatus(r);
        const errCount = isT2Mode ? (r.kesalahanTahap2 || []).length : (r.kesalahan || []).length;
        const statusKey =
          effStatus === 'LULUS'
            ? 'is-lulus'
            : effStatus === 'TIDAK LULUS'
            ? 'is-tidak'
            : effStatus === 'TIDAK HADIR'
            ? 'is-tidak-hadir'
            : 'is-menunggu';
        const stBadge =
          effStatus === 'LULUS'
            ? `<span class="badge badge-lulus">${isT2Mode ? 'LULUS T2' : 'LULUS'}</span>`
            : effStatus === 'TIDAK LULUS'
            ? `<span class="badge badge-tidak">${isT2Mode ? 'TIDAK LULUS T2' : 'TIDAK LULUS'} (${errCount})</span>`
            : effStatus === 'TIDAK HADIR'
            ? '<span class="badge badge-tidak-hadir">TIDAK HADIR</span>'
            : `<span class="badge badge-menunggu">${isT2Mode ? 'MENUNGGU T2' : 'MENUNGGU'}</span>`;
        const isLockedExaminer = examinerOnly && effStatus !== 'MENUNGGU';
        const nilaiAction = isT2Mode ? 'nilai-t2' : 'nilai';
        const lockAction = isT2Mode ? 'locked-info-t2' : 'locked-info';
        const cardBtn = isLockedExaminer
          ? `<button type="button" class="btn btn-locked q-card-btn" data-action="${lockAction}" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai ${isT2Mode ? 'Tahap II ' : ''}• Lihat Status</button>`
          : `<button type="button" class="btn btn-primary q-card-btn" data-action="${nilaiAction}" data-no="${escapeHtml(r.noUjian)}">${effStatus === 'MENUNGGU' ? (isT2Mode ? '🛣️ Nilai Tahap II (Ruas Jalan)' : '✏️ Nilai Peserta') : (isT2Mode ? '📝 Ubah Nilai Tahap II' : '📝 Ubah Nilai')}</button>`;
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
            ${effStatus === 'MENUNGGU' && r.peringatanUlang ? `<div class="peringatan-ulang">⚠️ ${escapeHtml(teksPeringatanUlang(r.peringatanUlang))}</div>` : ''}
            <div class="q-card-meta">${escapeHtml(isT2Mode ? '✓ Lulus Tahap I • Uji Ruas Jalan (11 Indikator)' : r.permohonan)}</div>
            <div class="q-card-actions">${cardBtn}${!examinerOnly && (effStatus === 'LULUS' || effStatus === 'TIDAK LULUS') ? `<button type="button" class="btn btn-outline q-card-btn" data-action="cetak-a5" data-tahap="${isT2Mode ? '2' : '1'}" data-no="${escapeHtml(r.noUjian)}">🖨️ Cetak A5</button>` : ''}</div>
          </article>`;
      })
      .join('');
  }
}

function openLockedResultPopup(rec, justSaved = false, tahap = 1) {
  const popup = document.getElementById('lockedResultPopup');
  if (!popup || !rec) return;

  const isT2 = Number(tahap) === 2;
  const info = getGolonganInfo(rec.golongan);
  const katLabel = activeMode === 'penguji-r4' || rec.kategori === 'R4' ? 'SIMPRO R4' : 'SIMPRO R2';
  const effStatus = isT2 ? getTahap2Status(rec) : rec.status;
  const errCount = isT2 ? (rec.kesalahanTahap2 || []).length : (rec.kesalahan || []).length;
  const approveIso = isT2 ? rec.waktuApproveTahap2 : rec.waktuApprove;
  const pengujiName = isT2 ? (rec.pengujiTahap2Nama || rec.penguji1Nama || '-') : (rec.penguji1Nama || '-');

  const titleEl = document.getElementById('lockedPopupTitle');
  const subEl = document.getElementById('lockedPopupSub');
  const badgeEl = document.getElementById('lockedPopupStatusBadge');
  const summaryEl = document.getElementById('lockedPopupSummary');
  const noteEl = document.getElementById('lockedPopupNote');

  if (titleEl) {
    titleEl.textContent = isT2 ? 'Tahap II Terkunci & Sudah Dinilai' : 'Sudah Terkunci & Sudah Dinilai';
  }
  if (subEl) {
    subEl.textContent = isPendingAssessment(rec.noUjian, isT2 ? 2 : 1)
      ? 'Sinyal terputus: nilai tersimpan di perangkat ini, BELUM terkirim ke Google Sheets. Akan dikirim otomatis saat sinyal kembali.'
      : justSaved
      ? `Penilaian ${isT2 ? 'Tahap II (Ruas Jalan)' : 'Tahap I (Lapangan)'} berhasil di-approve, disimpan, dan terkunci.`
      : `Peserta ini sudah selesai dinilai ${isT2 ? 'Tahap II (Ruas Jalan)' : 'Tahap I (Lapangan)'} dan hasilnya telah terkunci.`;
  }

  if (badgeEl) {
    if (effStatus === 'LULUS') {
      badgeEl.className = 'locked-status-pill lulus';
      badgeEl.textContent = `✅ LULUS ${isT2 ? 'TAHAP II' : 'TAHAP I'} — 0 Kesalahan`;
    } else if (effStatus === 'TIDAK LULUS') {
      badgeEl.className = 'locked-status-pill tidak';
      badgeEl.textContent = `❌ TIDAK LULUS ${isT2 ? 'TAHAP II' : 'TAHAP I'} — ${errCount} Kesalahan`;
    } else {
      badgeEl.className = 'locked-status-pill tidak-hadir';
      badgeEl.textContent = `⚪ TIDAK HADIR ${isT2 ? 'TAHAP II' : 'TAHAP I'}`;
    }
  }

  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="locked-summary-row"><span>No. Ujian</span><strong>${escapeHtml(rec.noUjian)}</strong></div>
      <div class="locked-summary-row"><span>Nama Pemohon</span><strong>${escapeHtml(rec.nama)}</strong></div>
      <div class="locked-summary-row"><span>Golongan / Tahap</span><strong>${escapeHtml(info.nama)} • ${isT2 ? 'Tahap II (Ruas Jalan)' : 'Tahap I (Lapangan)'}</strong></div>
      ${!isT2 && rec.waktuApproveTahap2 ? `<div class="locked-summary-row"><span>Hasil Tahap II</span><strong>${escapeHtml(getTahap2Status(rec) || '-')}${(rec.kesalahanTahap2 || []).length ? ` (${rec.kesalahanTahap2.length} kesalahan)` : ''}</strong></div>` : ''}
      <div class="locked-summary-row"><span>Waktu Approve</span><strong>${escapeHtml(formatDateTimeID(approveIso))}</strong></div>
      <div class="locked-summary-row"><span>Penguji</span><strong>${escapeHtml(pengujiName)}</strong></div>
    `;
  }

  if (noteEl) {
    noteEl.textContent = `Penilaian ${isT2 ? 'Tahap II ' : ''}peserta ini sudah terkunci pada ${katLabel} dan tidak dapat diubah kembali dari perangkat penguji.`;
  }

  popup.classList.add('open');
}

/** Pop up tanya. Hasil: true bila tombol utama ditekan; validasi boleh menahan pop up tetap terbuka. */
let tutupTanya = null;
function tanya({ ikon = '📝', judul, sub = '', isi = '', tombol = 'Simpan', batal = 'Periksa lagi', variant = 'primary', validasi = null }) {
  tutupTanya?.(false);
  let popup = document.getElementById('tanyaPopup');
  if (!popup) {
    popup = document.createElement('div');
    popup.id = 'tanyaPopup';
    popup.className = 'popup-backdrop no-print';
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-modal', 'true');
    popup.setAttribute('aria-labelledby', 'tanyaJudul');
    document.body.appendChild(popup);
  }
  const btnCls = variant === 'danger' ? 'btn-danger' : variant === 'success' ? 'btn-success' : 'btn-primary';
  popup.innerHTML = `
    <div class="popup-card locked-popup-card">
      <div class="popup-head locked-popup-head">
        <div class="locked-popup-icon" aria-hidden="true">${ikon}</div>
        <h2 id="tanyaJudul">${escapeHtml(judul)}</h2>
        ${sub ? `<small>${escapeHtml(sub)}</small>` : ''}
      </div>
      <form class="popup-body locked-popup-body">
        ${isi}
        <div class="tanya-aksi">
          <button type="button" class="btn btn-outline" id="btnTanyaBatal">${escapeHtml(batal)}</button>
          <button type="submit" class="btn ${btnCls}" id="btnTanyaYa">${escapeHtml(tombol)}</button>
        </div>
      </form>
    </div>`;
  popup.classList.add('open');
  return new Promise((selesai) => {
    tutupTanya = (hasil) => {
      tutupTanya = null;
      popup.classList.remove('open');
      selesai(hasil);
    };
    popup.querySelector('#btnTanyaBatal').addEventListener('click', () => tutupTanya?.(false));
    popup.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ya = popup.querySelector('#btnTanyaYa');
      ya.disabled = true;
      const boleh = validasi ? await validasi(popup) : true;
      ya.disabled = false;
      if (boleh) tutupTanya?.(true);
    });
    popup.querySelector(isi.includes('<input') ? 'input' : '#btnTanyaYa').focus();
  });
}

function barisRingkas(label, nilai) {
  return `<div class="locked-summary-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(nilai)}</strong></div>`;
}

function konfirmasiNilai(rec, tahap, status, kesalahan, sekaligus = null) {
  const lama = tahap === 2 ? getTahap2Status(rec) : rec.status;
  const t2 = getHasilTahap2(rec);
  const kelas = status === 'LULUS' ? 'lulus' : status === 'TIDAK LULUS' ? 'tidak' : 'tidak-hadir';
  return tanya({
    judul: lama === 'MENUNGGU' ? 'Simpan nilai ini?' : 'Simpan koreksi ini?',
    sub: isExaminerOnlyMode() ? 'Setelah disimpan, nilai terkunci dan hanya Admin yang bisa mengoreksi.' : '',
    tombol: isExaminerOnlyMode() || status === 'TIDAK HADIR' ? 'Ya, Simpan' : 'Ya, Simpan & Cetak',
    variant: 'success',
    isi: `
      <div class="locked-status-stack">
        <div class="locked-status-pill ${kelas}">${status}${status === 'TIDAK LULUS' ? ` (${kesalahan.length} kesalahan)` : status === 'LULUS' ? ' (tanpa kesalahan)' : ''}${sekaligus ? ' • TAHAP I' : ''}</div>
        ${sekaligus && status === 'LULUS' ? `<div class="locked-status-pill ${sekaligus.status === 'LULUS' ? 'lulus' : 'tidak'}">${sekaligus.status}${sekaligus.kesalahan.length ? ` (${sekaligus.kesalahan.length} kesalahan)` : ' (tanpa kesalahan)'} • TAHAP II</div>` : ''}
      </div>
      ${sekaligus && status !== 'LULUS' ? '<div class="alert alert-warn">Tahap II tidak dicatat karena Tahap I tidak lulus.</div>' : ''}
      <div class="locked-summary-box">
        ${barisRingkas('Nama Pemohon', rec.nama)}
        ${barisRingkas('No. Ujian', rec.noUjian)}
        ${barisRingkas('Golongan / Tahap', `${getGolonganInfo(rec.golongan).nama} • Tahap ${tahap === 2 ? 'II' : sekaligus && status === 'LULUS' ? 'I & II' : 'I'}`)}
        ${kesalahan.length ? barisRingkas('Kode Kesalahan', kesalahan.join(', ')) : ''}
        ${sekaligus && status === 'LULUS' && sekaligus.kesalahan.length ? barisRingkas('Kode Tahap II', sekaligus.kesalahan.join(', ')) : ''}
        ${lama !== 'MENUNGGU' ? barisRingkas('Nilai Sebelumnya', lama) : ''}
      </div>
      ${tahap === 1 && rec.status === 'LULUS' && status !== 'LULUS' && t2.status && t2.status !== 'MENUNGGU'
        ? `<div class="alert alert-warn" style="margin-top:10px;">Tahap II peserta ini sudah tercatat ${escapeHtml(t2.status)}${t2.no ? ` di No. ${escapeHtml(t2.no)}` : ''}. Periksa juga hasil Tahap II setelah koreksi ini.</div>`
        : ''}`
  });
}

/** Kalimat peringatan ujian ulang; keputusan tetap di petugas. */
function teksPeringatanUlang(p) {
  if (!p) return '';
  const alasan = [];
  if (p.ke > 2) alasan.push(`ini ujian ulang ke-${p.ke}, sedangkan batasnya 2 kali`);
  if (p.lewat) alasan.push(`batas 14 hari kerja sudah lewat pada ${formatDateID(p.lewat)}`);
  const s = alasan.join(', dan ');
  return s ? `${s[0].toUpperCase()}${s.slice(1)}.` : '';
}

// -------------------- KHUSUS ADMIN: KOREKSI, UBAH DATA, BATALKAN --------------------
async function ambilPesertaLengkap(noUjian) {
  const no = String(noUjian).toUpperCase();
  const cari = (list) => (list || []).find((r) => r.noUjian.toUpperCase() === no);
  const lokal = cari(records);
  if (lokal) return lokal;
  const list = await fetchHistoryAll();
  if (list === undefined) showToast('Server tidak terjangkau. Periksa sinyal lalu coba lagi.');
  return cari(list) || null;
}

async function koreksiNilai(noUjian, tahap) {
  const rec = await ambilPesertaLengkap(noUjian);
  if (!rec) return;
  if (!records.some((r) => r.noUjian === rec.noUjian)) records.push({ ...rec, ttd1: '', ttd2: '' });
  bukaFormNilai(rec.noUjian, tahap);
}

async function kirimAksiAdmin(payload) {
  try {
    const json = await fetchWithTimeout(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, token: authToken })
    });
    if (json?.authError) await lockPengujiSession(true);
    if (!json?.ok) showToast(json?.error || 'Perubahan gagal disimpan.');
    return json;
  } catch (err) {
    showToast('Belum pasti tersimpan karena sinyal terputus. Periksa data peserta lalu coba lagi.');
    return null;
  }
}

async function segarkanSetelahUbah(noUjian) {
  const no = noUjian.toUpperCase();
  arsipDimuatAt = 0;
  lastLookupRecord = null;
  records = records.filter((r) => r.noUjian.toUpperCase() !== no);
  historySearchCache = historySearchCache.filter((r) => r.noUjian.toUpperCase() !== no);
  await Promise.all([syncPullAll(true), muatArsip()]);
}

async function ubahDataPeserta(noUjian) {
  const rec = await ambilPesertaLengkap(noUjian);
  if (!rec) return;
  const opsi = Array.from(document.getElementById('regGolongan').options)
    .map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === rec.golongan ? 'selected' : ''}>${escapeHtml(o.textContent)}</option>`)
    .join('');
  const kunciGol = Boolean(rec.waktuApprove || rec.waktuApproveTahap2 || rec.status === 'TIDAK LULUS');
  const ok = await tanya({
    ikon: '✏️',
    judul: 'Ubah Data Peserta',
    sub: `No. Ujian ${rec.noUjian}`,
    tombol: 'Simpan Perubahan',
    batal: 'Tutup',
    isi: `
      <div class="tanya-isian">
        <div class="form-group">
          <label for="ubahNama">Nama Pemohon</label>
          <input type="text" id="ubahNama" maxlength="120" required value="${escapeHtml(rec.nama)}" autocomplete="off" />
        </div>
        <div class="form-group">
          <label for="ubahGolongan">Golongan SIM</label>
          <select id="ubahGolongan" ${kunciGol ? 'disabled' : ''}>${opsi}</select>
        </div>
        <small>${kunciGol ? 'Golongan terkunci karena peserta sudah dinilai. ' : ''}Nomor ulang dan Tahap II milik peserta ini ikut diubah. Perubahan tercatat di Log Perubahan.</small>
      </div>`,
    validasi: async (popup) => {
      const nama = popup.querySelector('#ubahNama').value.trim();
      if (!nama) return false;
      const res = await kirimAksiAdmin({ action: 'ubahPeserta', noUjian: rec.noUjian, nama, golongan: popup.querySelector('#ubahGolongan').value });
      return Boolean(res?.ok || res?.authError);
    }
  });
  if (!ok || !authToken) return;
  await segarkanSetelahUbah(rec.noUjian);
  openCekHasil(rec.noUjian);
  showToast(`Data ${rec.noUjian} sudah diperbarui.`);
}

async function batalkanPeserta(noUjian) {
  const rec = await ambilPesertaLengkap(noUjian);
  if (!rec) return;
  const ok = await tanya({
    ikon: '🗑️',
    judul: 'Batalkan pendaftaran ini?',
    tombol: 'Ya, Batalkan',
    batal: 'Jangan',
    variant: 'danger',
    isi: `
      <div class="locked-summary-box">${barisRingkas('Nama Pemohon', rec.nama)}${barisRingkas('No. Ujian', rec.noUjian)}${barisRingkas('Golongan', getGolonganInfo(rec.golongan).nama)}</div>
      <p class="locked-note-text">Peserta hilang dari antrean dan rekap, dan nomornya bisa dipakai lagi. Barisnya tetap ada di Google Sheets dengan status DIBATALKAN.</p>`,
    validasi: async () => {
      const res = await kirimAksiAdmin({ action: 'batalkanPeserta', noUjian: rec.noUjian });
      return Boolean(res?.ok || res?.authError);
    }
  });
  if (!ok || !authToken) return;
  document.getElementById('cekHasilOutput').innerHTML = '';
  document.getElementById('cekNoInput').value = '';
  await segarkanSetelahUbah(rec.noUjian);
  showToast(`Pendaftaran ${rec.noUjian} dibatalkan.`);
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

const kodeRuasJalan = (kode) => String(kode).startsWith('RJ-');

/** Tahap II boleh dinilai sekaligus hanya bila belum pernah dinilai dan bukan arsip yang sudah selesai. */
function bolehNilaiSekaligus(rec) {
  if (findOutboxEntry(rec.noUjian, 1)?.rec.nilaiTahap2) return true;
  if (rec.waktuApproveTahap2 || !['', 'MENUNGGU'].includes(rec.statusTahap2 || '') || getLanjutanTahap2(rec)) return false;
  return rec.status === 'MENUNGGU' || !isPreviousDayRecord(rec) || (rec.kesalahan || []).some(kodeRuasJalan);
}

/** Lembar Tahap I yang terbuka sedang dipakai untuk menilai Tahap II juga. */
function sedangNilaiSekaligus() {
  return activeFormTahap !== 2 && Boolean(document.getElementById('chkRuasJalan')?.checked);
}

function bukaFormNilai(noUjian, tahap = 1) {
  const rec = records.find((r) => r.noUjian.toUpperCase() === String(noUjian).toUpperCase());
  if (!rec) {
    showToast('Peserta tidak ditemukan.');
    return;
  }
  const isT2 = Number(tahap) === 2;
  if (isT2 && rec.status !== 'LULUS') {
    showToast('Peserta harus LULUS Tahap I terlebih dahulu sebelum mengikuti Tahap II.');
    return;
  }
  const lanjutan = isT2 && getLanjutanTahap2(rec);
  if (lanjutan) {
    showToast(`Tahap II peserta ini memakai No. ${lanjutan.noUjian}. Nilai lewat nomor itu.`);
    return;
  }
  const effStatus = isT2 ? getTahap2Status(rec) : rec.status;
  if (isExaminerOnlyMode() && effStatus !== 'MENUNGGU') {
    openLockedResultPopup(rec, false, isT2 ? 2 : 1);
    return;
  }

  activeFormTahap = isT2 ? 2 : 1;
  switchTab('penguji');
  activeRecordNo = rec.noUjian;
  const info = getGolonganInfo(rec.golongan);
  const defExaminer = getDefaultExaminerForCategory(rec.kategori);

  document.getElementById('formPenilaianCard').style.display = 'block';
  const formTitleEl = document.getElementById('formNilaiTitle');
  if (formTitleEl) {
    formTitleEl.textContent = isT2
      ? '🛣️ Lembar Penilaian Tahap II (Ruas Jalan Tertentu)'
      : '📋 Lembar Penilaian Tahap I (Lapangan)';
  }
  const badge = document.getElementById('nilaiPesertaBadge');
  badge.textContent = isT2
    ? `TAHAP II · ${info.nama} (${rec.kategori})`
    : `${info.nama} • Kategori ${rec.kategori}`;
  badge.className = `badge ${rec.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}`;

  document.getElementById('nilaiPesertaHeader').innerHTML = `
    <div class="peserta-summary-item"><span>Nama Pemohon</span><strong>${escapeHtml(rec.nama)}</strong></div>
    <div class="peserta-summary-item"><span>No. Ujian</span><strong>${escapeHtml(rec.noUjian)}</strong></div>
    <div class="peserta-summary-item"><span>Golongan SIM</span><strong>${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</strong></div>
    <div class="peserta-summary-item"><span>${isT2 ? 'Ujian' : 'Jenis / Tahap'}</span><strong>${escapeHtml(isT2 ? 'Tahap II · Ruas Jalan' : rec.permohonan)}</strong></div>
    ${effStatus === 'MENUNGGU' && rec.peringatanUlang ? `<div class="peserta-summary-warn"><div class="peringatan-ulang" style="margin-top:0;">⚠️ ${escapeHtml(teksPeringatanUlang(rec.peringatanUlang))} Periksa berkas peserta sebelum menilai.</div></div>` : ''}
  `;

  const ruasRow = document.getElementById('ruasJalanToggleRow');
  const bisaSekaligus = !isT2 && bolehNilaiSekaligus(rec);
  const tertunda = !isT2 ? findOutboxEntry(rec.noUjian, 1)?.rec.nilaiTahap2 : null;
  const kodeAwal = [...(rec.kesalahan || []), ...(tertunda ? tertunda.kesalahan : [])];
  const sekaligusAwal = bisaSekaligus && (Boolean(tertunda) || kodeAwal.some(kodeRuasJalan));
  if (ruasRow) ruasRow.style.display = bisaSekaligus ? 'flex' : 'none';

  document.getElementById('chkRuasJalan').checked = sekaligusAwal;
  const chkAbsent = document.getElementById('chkTidakHadir');
  if (chkAbsent) chkAbsent.checked = effStatus === 'TIDAK HADIR';

  document.getElementById('nilaiCatatan').value = isT2 ? (rec.catatanTahap2 || '') : (rec.catatan || '');
  document.getElementById('penguji1Nama').value = isT2
    ? (rec.pengujiTahap2Nama || rec.penguji1Nama || defExaminer.nama)
    : (rec.penguji1Nama || defExaminer.nama);
  document.getElementById('penguji1Nrp').value = isT2
    ? (rec.pengujiTahap2Nrp || rec.penguji1Nrp || defExaminer.nrp)
    : (rec.penguji1Nrp || defExaminer.nrp);

  const titleEl = document.getElementById('approvalBlockTitle');
  if (titleEl) {
    titleEl.textContent = isT2
      ? `✍️ Approval & Pengesahan Penguji Tahap II (${rec.kategori})`
      : `✍️ Approval & Pengesahan Penguji Tahap I (${rec.kategori})`;
  }

  sigPad1.loadDataUrl(rec.ttd1 || '');

  let draf = effStatus === 'MENUNGGU' ? bacaDraf()[`${rec.noUjian.toUpperCase()}|${isT2 ? 2 : 1}`] : null;
  if (draf && draf.daftar !== rec.waktuDaftar) draf = null;
  if (draf) {
    document.getElementById('chkRuasJalan').checked = bisaSekaligus && draf.ruas;
    if (chkAbsent) chkAbsent.checked = draf.absen;
    document.getElementById('nilaiCatatan').value = draf.catatan;
    if (draf.kode.length || draf.absen || draf.catatan) showToast('Isian terakhir peserta ini dipulihkan. Periksa kembali sebelum menyimpan.');
  }
  if (isT2) {
    renderRubrikSections(RUBRIK_KESALAHAN.RUAS_JALAN || [], draf ? draf.kode : rec.kesalahanTahap2 || []);
  } else {
    renderRubrikChecklist(rec.golongan, draf ? bisaSekaligus && draf.ruas : sekaligusAwal, draf ? draf.kode : kodeAwal);
  }
  applyAbsentToggleUI();
  setFloatingLiveBarVisible(true);
  document.getElementById('formPenilaianCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Centang yang belum disimpan ikut pulih bila HP mati atau halaman tertutup di tengah ujian
const DRAF_KEY = 'simpro_draf_v1' + KEY_SUFFIX;
const DRAF_MAKS_MS = 12 * 60 * 60 * 1000;

function bacaDraf() {
  let semua = {};
  try { semua = JSON.parse(localStorage.getItem(DRAF_KEY) || '{}') || {}; } catch (e) {}
  return Object.fromEntries(Object.entries(semua).filter(([, d]) => Date.now() - d.t < DRAF_MAKS_MS));
}

function tulisDraf(noUjian, tahap, isi) {
  const semua = bacaDraf();
  const kunci = `${String(noUjian).toUpperCase()}|${tahap}`;
  if (isi) semua[kunci] = { ...isi, t: Date.now() };
  else delete semua[kunci];
  try { localStorage.setItem(DRAF_KEY, JSON.stringify(semua)); } catch (e) {}
}

function simpanDraf() {
  const rec = activeRecordNo && records.find((r) => r.noUjian === activeRecordNo);
  if (!rec || (activeFormTahap === 2 ? getTahap2Status(rec) : rec.status) !== 'MENUNGGU') return;
  tulisDraf(activeRecordNo, activeFormTahap, {
    daftar: rec.waktuDaftar,
    kode: getCheckedKesalahan(),
    absen: document.getElementById('chkTidakHadir').checked,
    ruas: document.getElementById('chkRuasJalan').checked,
    catatan: document.getElementById('nilaiCatatan').value
  });
}

function applyAbsentToggleUI() {
  const isAbsent = !!document.getElementById('chkTidakHadir')?.checked;
  const rubrik = document.getElementById('rubrikContainer');
  const saveBtn = document.getElementById('btnApproveSimpan');
  if (rubrik) {
    rubrik.style.opacity = isAbsent ? '0.4' : '1';
    rubrik.style.pointerEvents = isAbsent ? 'none' : 'auto';
  }
  if (saveBtn && !isExaminerOnlyMode()) {
    saveBtn.textContent = isAbsent ? 'Approve & Simpan Hasil' : 'Approve, Simpan & Cetak A5';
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
  const sections = getRubrikByGolongan(golongan, includeRuasJalan);
  renderRubrikSections(sections, selectedCodes);
}

function renderRubrikSections(sections, selectedCodes) {
  const selectedSet = new Set(selectedCodes);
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

  const ruasEl = document.querySelector('#rubrikContainer .chk-kesalahan[value^="RJ-"]')?.closest('.rubrik-section');
  if (sedangNilaiSekaligus()) {
    const salah1 = checked.filter((k) => !kodeRuasJalan(k));
    const salah2 = checked.filter(kodeRuasJalan);
    if (ruasEl) ruasEl.style.opacity = salah1.length ? '0.45' : '1';
    const teks = (n) => (n ? `TIDAK LULUS (${n} kesalahan)` : 'LULUS');
    box.className = `live-status-box ${checked.length ? 'tidak' : 'lulus'}`;
    txt.textContent = salah1.length
      ? `❌ Tahap I TIDAK LULUS — ${salah1.length} Kesalahan`
      : `${salah2.length ? '❌' : '✅'} Tahap I LULUS • Tahap II ${teks(salah2.length)}`;
    det.textContent = salah1.length
      ? `Kode: ${salah1.join(', ')} • Tahap II tidak dicatat karena Tahap I tidak lulus.`
      : salah2.length
      ? `Kode Tahap II: ${salah2.join(', ')}`
      : 'Kedua tahap dicatat terpisah, dan kedua lembar A5 bisa dicetak.';
    if (floatPill) {
      floatPill.className = `floating-live-pill ${checked.length ? 'tidak' : 'lulus'}`;
      floatPill.textContent = salah1.length ? `❌ Tahap I TIDAK LULUS • ${salah1.length} Salah` : `${salah2.length ? '❌' : '✅'} T1 LULUS • T2 ${teks(salah2.length)}`;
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

async function pushAssessment(rec, tahap, preparePrint, base) {
  const queued = findOutboxEntry(rec.noUjian, tahap);
  const effBase = queued ? queued.base : base;
  const res = tahap === 2
    ? await syncAssessTahap2Record(rec, preparePrint, effBase)
    : await syncAssessRecord(rec, preparePrint, effBase);
  if (res && res.ok && queued) removeFromOutbox(queued.id);
  return res;
}

const OFFLINE_SAVED_MSG = 'Sinyal putus: nilai disimpan di perangkat ini dan akan dikirim otomatis.';

/** Koreksi peserta hari lain: tutup lembar, tampilkan hasil barunya di Cek Hasil, lalu buka cetak A5. */
function selesaiKoreksiArsip(rec, offline, tahap, nilaiPertama, sekaligus = false) {
  document.getElementById('formPenilaianCard').style.display = 'none';
  activeRecordNo = null;
  setFloatingLiveBarVisible(false);
  if (!offline) historySearchCache = historySearchCache.map((r) => (r.noUjian === rec.noUjian ? { ...rec } : r));
  arsipDimuatAt = 0;
  purgeExpiredDailyRecords();
  switchTab('cek-hasil');
  document.getElementById('cekNoInput').value = rec.noUjian;
  renderCekHasil(rec.noUjian, rec);
  showToast(offline
    ? OFFLINE_SAVED_MSG
    : nilaiPertama
    ? `Nilai ${rec.noUjian} tersimpan dengan tanggal hari ini.`
    : `Koreksi ${rec.noUjian} tersimpan. Tanggal ujian tidak berubah.`);
  // Saat offline belum dicetak: server masih bisa menolak koreksinya
  const st = tahap === 2 ? rec.statusTahap2 : rec.status;
  if (!offline && st !== 'TIDAK HADIR') cetakA5(rec, tahap, sekaligus);
}

/** Admin: sekali approve = simpan lalu buka cetak A5. Penguji: simpan dan kunci saja. */
async function simpanApproval() {
  if (!activeRecordNo) return;
  let idx = records.findIndex((r) => r.noUjian === activeRecordNo);
  if (idx === -1) return;

  const isT2 = activeFormTahap === 2;
  const examinerOnly = isExaminerOnlyMode();
  const currentEffStatus = isT2 ? getTahap2Status(records[idx]) : records[idx].status;
  if (examinerOnly && currentEffStatus !== 'MENUNGGU') {
    const formCard = document.getElementById('formPenilaianCard');
    if (formCard) formCard.style.display = 'none';
    activeRecordNo = null;
    setFloatingLiveBarVisible(false);
    openLockedResultPopup(records[idx], false, isT2 ? 2 : 1);
    return;
  }
  const andPrint = !examinerOnly;

  const p1Nama = document.getElementById('penguji1Nama').value.trim();
  const p1Nrp = document.getElementById('penguji1Nrp').value.trim();

  if (!p1Nama) {
    showToast('Mohon isi nama Penguji terlebih dahulu.');
    return;
  }

  const isAbsent = !!document.getElementById('chkTidakHadir')?.checked;
  const centang = isAbsent ? [] : getCheckedKesalahan();
  const dicentangRuas = !isAbsent && sedangNilaiSekaligus();
  const kesalahan = dicentangRuas ? centang.filter((k) => !kodeRuasJalan(k)) : centang;
  const status = isAbsent ? 'TIDAK HADIR' : (kesalahan.length === 0 ? 'LULUS' : 'TIDAK LULUS');
  const kodeT2 = dicentangRuas ? centang.filter(kodeRuasJalan) : [];
  const pilihanT2 = dicentangRuas ? { status: kodeT2.length ? 'TIDAK LULUS' : 'LULUS', kesalahan: kodeT2 } : null;
  const nilaiT2 = status === 'LULUS' ? pilihanT2 : null;
  const noUjian = activeRecordNo;
  const isArsip = !isSesiAktif(records[idx]);
  if (!(await konfirmasiNilai(records[idx], isT2 ? 2 : 1, status, kesalahan, pilihanT2))) return;
  // Daftar bisa diperbarui selama pop up terbuka
  idx = records.findIndex((r) => r.noUjian === noUjian);
  if (idx === -1 || activeRecordNo !== noUjian) return;
  const nowIso = new Date(nowMs()).toISOString();

  const btnSave = document.getElementById('btnApproveSimpan');
  if (btnSave) btnSave.disabled = true;

  if (isT2) {
    const updatedT2 = {
      ...records[idx],
      statusTahap2: status,
      kesalahanTahap2: kesalahan,
      catatanTahap2: document.getElementById('nilaiCatatan').value.trim(),
      pengujiTahap2Nama: p1Nama,
      pengujiTahap2Nrp: p1Nrp,
      waktuApproveTahap2: nowIso
    };

    const base = getAssessmentBase(records[idx], 2);
    // Nilai Tahap I peserta ini harus sampai lebih dulu ke server
    if (isPendingAssessment(updatedT2.noUjian, 1)) await flushOutbox();
    const pushRes = isPendingAssessment(updatedT2.noUjian, 1)
      ? { ok: false, offline: true }
      : await pushAssessment(updatedT2, 2, andPrint && !isAbsent, base);
    if (btnSave) btnSave.disabled = false;

    if (!pushRes || (!pushRes.ok && !pushRes.offline)) {
      if (!pushRes?.authError) {
        showToast((pushRes && pushRes.error) || 'Gagal menyimpan penilaian Tahap II ke Google Sheets.');
      }
      return;
    }

    if (pushRes.offline && !queueAssessment({ ...updatedT2, ttd1: '', ttd2: '' }, 2, base)) {
      showToast('GAGAL: sinyal putus dan memori perangkat penuh. Nilai belum tersimpan, jangan tutup halaman ini.');
      return;
    }
    if (pushRes.ok) applyAssessResponse(updatedT2, pushRes, 2);
    tulisDraf(updatedT2.noUjian, 2, null);

    // Posisi peserta bisa bergeser bila daftar diperbarui selama menunggu server
    idx = records.findIndex((r) => r.noUjian === updatedT2.noUjian);
    if (idx === -1) { records.unshift(updatedT2); idx = 0; }
    records[idx] = updatedT2;
    saveLocal();
    renderAll();

    if (examinerOnly) {
      const formCard = document.getElementById('formPenilaianCard');
      if (formCard) formCard.style.display = 'none';
      activeRecordNo = null;
      setFloatingLiveBarVisible(false);
      showToast(pushRes.offline ? OFFLINE_SAVED_MSG : `Hasil Tahap II ${updatedT2.noUjian} (${updatedT2.statusTahap2}) tersimpan & terkunci!`);
      openLockedResultPopup(updatedT2, true, 2);
      return;
    }

    if (isArsip) return selesaiKoreksiArsip(updatedT2, pushRes.offline, 2, currentEffStatus === 'MENUNGGU');
    showToast(
      pushRes.offline
        ? OFFLINE_SAVED_MSG
        : `Hasil Tahap II ${updatedT2.noUjian} (${updatedT2.statusTahap2}) telah di-approve & disimpan!`
    );
    if (andPrint && !isAbsent) {
      cetakA5(updatedT2.noUjian, 2);
    }
    return;
  }

  const updated = {
    ...records[idx],
    kesalahan,
    status,
    sertakanRuasJalan: false,
    catatan: document.getElementById('nilaiCatatan').value.trim(),
    penguji1Nama: p1Nama,
    penguji1Nrp: p1Nrp,
    penguji2Nama: '',
    penguji2Nrp: '',
    ttd1: sigPad1.toDataUrl(),
    ttd2: '',
    waktuApprove: nowIso,
    kodeVerifikasi: records[idx].kodeVerifikasi || generateVerifyCode(records[idx].noUjian),
    statusTahap2: status === 'LULUS' ? (records[idx].statusTahap2 || 'MENUNGGU') : (records[idx].statusTahap2 || ''),
    nilaiTahap2: null
  };
  // Nilai Tahap II yang masih tertunda di perangkat ikut diganti oleh lembar ini
  if (nilaiT2 || findOutboxEntry(updated.noUjian, 1)?.rec.nilaiTahap2) {
    Object.assign(updated, {
      nilaiTahap2: nilaiT2 ? { kesalahan: nilaiT2.kesalahan } : null,
      statusTahap2: nilaiT2 ? nilaiT2.status : status === 'LULUS' ? 'MENUNGGU' : '',
      kesalahanTahap2: nilaiT2 ? nilaiT2.kesalahan : [],
      catatanTahap2: nilaiT2 ? updated.catatan : '',
      pengujiTahap2Nama: nilaiT2 ? p1Nama : '',
      pengujiTahap2Nrp: nilaiT2 ? p1Nrp : '',
      waktuApproveTahap2: nilaiT2 ? nowIso : '',
      batasUjianUlangTahap2: ''
    });
  }

  const base = getAssessmentBase(records[idx], 1);
  const pushRes = await pushAssessment(updated, 1, andPrint && !isAbsent, base);

  if (btnSave) btnSave.disabled = false;

  if (!pushRes || (!pushRes.ok && !pushRes.offline)) {
    if (!pushRes?.authError) {
      showToast((pushRes && pushRes.error) || 'Gagal menyimpan penilaian ke Google Sheets.');
    }
    return;
  }

  if (pushRes.offline && !queueAssessment({ ...updated, ttd1: '', ttd2: '' }, 1, base)) {
    showToast('GAGAL: sinyal putus dan memori perangkat penuh. Nilai belum tersimpan, jangan tutup halaman ini.');
    return;
  }
  if (pushRes.ok) applyAssessResponse(updated, pushRes, 1);
  tulisDraf(updated.noUjian, 1, null);

  // Posisi peserta bisa bergeser bila daftar diperbarui selama menunggu server
  idx = records.findIndex((r) => r.noUjian === updated.noUjian);
  if (idx === -1) { records.unshift(updated); idx = 0; }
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
  const ringkas = nilaiT2 ? `Tahap I ${updated.status}, Tahap II ${updated.statusTahap2}` : updated.status;

  if (examinerOnly) {
    const formCard = document.getElementById('formPenilaianCard');
    if (formCard) formCard.style.display = 'none';
    activeRecordNo = null;
    setFloatingLiveBarVisible(false);
    showToast(pushRes.offline ? OFFLINE_SAVED_MSG : `Hasil ${updated.noUjian} (${ringkas}) telah di-approve, disimpan, & terkunci!`);
    openLockedResultPopup(updated, true, 1);
    return;
  }

  if (isArsip) return selesaiKoreksiArsip(updated, pushRes.offline, 1, currentEffStatus === 'MENUNGGU', Boolean(nilaiT2));
  showToast(
    pushRes.offline
      ? OFFLINE_SAVED_MSG
      : `Hasil ${updated.noUjian} (${ringkas}) telah di-approve & disimpan!`
  );

  if (andPrint && !isAbsent) {
    cetakA5(updated.noUjian, 1, Boolean(nilaiT2));
  }
}

// -------------------- CETAK & PRATINJAU KERTAS A5 (TAHAP I R2/R4 & TAHAP II RUAS JALAN) --------------------
function cetakA5(noUjian, tahap = 1, duaTahap = false) {
  if (isExaminerOnlyMode()) return;
  const rec = typeof noUjian === 'object' ? noUjian : findRecordByNo(noUjian);
  if (!rec) return;
  const isT2 = Number(tahap) === 2;
  const kat = rec.kategori === 'R4' ? 'R4' : 'R2';
  const html = duaTahap ? buildA5SheetHtml(rec, 1) + buildA5SheetHtml(rec, 2) : buildA5SheetHtml(rec, isT2 ? 2 : 1);
  document.getElementById('printArea').innerHTML = html;
  document.getElementById('a5PreviewContent').innerHTML = html;
  document.getElementById('a5ModalTitle').textContent = duaTahap
    ? `📄 Pratinjau A5 • ${kat} Tahap I & II (2 lembar)`
    : isT2
    ? `📄 Pratinjau A5 • ${kat} Tahap II`
    : `📄 Pratinjau A5 • ${kat} Tahap I`;

  document.getElementById('a5Modal').classList.add('open');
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
const MAKS_BARIS_PAPAN = 100;

function renderTvBoard() {
  const tbody = document.getElementById('tvTableBody');
  if (!tbody) return;
  const nilaiTanggal = document.getElementById('papanTanggal')?.value || 'HARI INI';
  const pakaiTanggal = Boolean(document.getElementById('papanTanggal')) && typeof tanggalKalender === 'function';
  const tanggal = pakaiTanggal ? tanggalKalender(nilaiTanggal) : '';
  const semua = (pakaiTanggal ? getSemuaPeserta() : [...records])
    .filter((r) => !tanggal || getTanggalPeserta(r).includes(tanggal))
    .sort((a, b) => new Date(b.waktuDaftar || 0) - new Date(a.waktuDaftar || 0));
  const sorted = semua.slice(0, MAKS_BARIS_PAPAN);
  const lampau = pakaiTanggal && tanggal !== getWibDateKeyFromIso();
  const infoEl = document.getElementById('papanInfo');
  if (infoEl && pakaiTanggal) {
    const jumlahTxt = semua.length > sorted.length ? `${sorted.length} terbaru dari ${semua.length} peserta` : `${semua.length} peserta`;
    infoEl.textContent = `${jumlahTxt}${arsipDimuatAt ? '' : ' • Arsip belum termuat'}`;
  }
  if (sorted.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#94a3b8; padding:26px;">Belum ada peserta uji praktik ${lampau ? 'pada tanggal ini' : 'hari ini'}.</td></tr>`;
    return;
  }
  tbody.innerHTML = sorted
    .map((r) => {
      const info = getGolonganInfo(r.golongan);
      const t2 = getHasilTahap2(r);
      const t2St = t2.status;
      let st;
      let ket;
      if (r.status === 'LULUS' && t2St === 'LULUS') {
        st = '<span class="badge badge-lulus">✅ LULUS T1 &amp; T2</span>';
        ket = 'Lulus Tahap I & II • Silakan menuju loket pencetakan SIM';
      } else if (r.status === 'LULUS' && t2St === 'TIDAK LULUS') {
        st = '<span class="badge badge-tidak">❌ TIDAK LULUS T2</span>';
        ket = `T1 Lulus • T2 ${t2.jumlahSalah} kesalahan`;
      } else if (r.status === 'LULUS') {
        st = '<span class="badge badge-lulus">✅ LULUS TAHAP I</span>';
        ket = 'Lulus Tahap I • Menunggu Ujian Tahap II (Ruas Jalan)';
      } else if (r.status === 'TIDAK LULUS') {
        st = '<span class="badge badge-tidak">❌ TIDAK LULUS</span>';
        ket = `${(r.kesalahan || []).length} kesalahan • Ambil lembar A5 / cek QR`;
      } else if (r.status === 'TIDAK HADIR') {
        st = '<span class="badge badge-tidak-hadir">⚪ TIDAK HADIR</span>';
        ket = 'Tidak hadir pada pemanggilan uji praktik';
      } else {
        const basi = getWibDateKeyFromIso(r.waktuDaftar) !== getWibDateKeyFromIso();
        st = `<span class="badge badge-menunggu">⏳ ${basi ? 'BELUM DINILAI' : 'MENUNGGU UJI'}</span>`;
        ket = basi ? 'Terdaftar, belum dinilai' : 'Harap bersiap di ruang tunggu lapangan uji';
      }
      return `
        <tr>
          <td><strong style="color:#facc15;">${escapeHtml(r.noUjian)}</strong></td>
          <td><strong>${escapeHtml(r.nama)}</strong></td>
          <td>${escapeHtml(info.nama)} (${escapeHtml(r.kategori)})</td>
          <td>${st}</td>
          <td>${(r.waktuApproveTahap2 || r.waktuApprove) ? formatDateTimeID(r.waktuApproveTahap2 || r.waktuApprove) : '-'}</td>
          <td style="color:#cbd5e1; font-size:0.88rem;">${ket}</td>
        </tr>`;
    })
    .join('');
}

// -------------------- TAB 5: REKAP & EXPORT --------------------
// Arsip semua tanggal untuk kalender Admin (records hanya berisi sesi berjalan)
let arsipDimuatAt = 0;

async function muatArsip(umurMaks = 60000) {
  if (Date.now() - arsipDimuatAt < umurMaks) return true;
  const list = await fetchHistoryAll();
  if (!Array.isArray(list)) return false;
  arsipDimuatAt = Date.now();
  renderRekap();
  renderTvBoard();
  return true;
}

/** Peserta yang keluar dari sesi (mis. pukul 16.00) tetap ada di arsip layar Admin dengan nilai terakhirnya. */
function simpanKeArsip(list) {
  if (!arsipDimuatAt || !list.length) return;
  const arsip = new Map(historySearchCache.map((r) => [r.noUjian, r]));
  // Yang masih aktif tetapi hilang dari server berarti dibatalkan, jadi tidak disimpan
  list.filter((r) => !isSesiAktif(r)).forEach((r) => arsip.set(r.noUjian, r));
  historySearchCache = [...arsip.values()];
}

function getSemuaPeserta() {
  const terbaru = new Map(historySearchCache.map((r) => [r.noUjian, r]));
  records.forEach((r) => terbaru.set(r.noUjian, r));
  return [...terbaru.values()];
}

// Tanggal peserta: hari mendaftar, dinilai Tahap I, atau dinilai Tahap II
function getTanggalPeserta(r) {
  return [...new Set([r.waktuDaftar, r.waktuApprove, r.waktuApproveTahap2].filter(Boolean).map((w) => getWibDateKeyFromIso(w)))];
}

function getPesertaRekap() {
  if (!isAdminOfficerMode() || typeof tanggalKalender !== 'function') return records;
  const tanggal = tanggalKalender(document.getElementById('batchTanggal')?.value);
  return getSemuaPeserta().filter((r) => !tanggal || getTanggalPeserta(r).includes(tanggal));
}

function getBatchPrintJobs() {
  const val = (id, def) => document.getElementById(id)?.value || def;
  const kategori = val('batchKategori', 'ALL');
  const status = val('batchStatus', 'ASSESSED');
  if (typeof tanggalKalender !== 'function') return [];
  return getA5PrintJobs(getSemuaPeserta(), {
    tahap: val('batchTahap', '1'),
    kategori: kategori === 'ALL' ? '' : kategori,
    status: status === 'ASSESSED' ? '' : status,
    tanggal: tanggalKalender(val('batchTanggal', 'HARI INI'))
  });
}

function updateBatchCountBadge() {
  const badge = document.getElementById('batchCountBadge');
  if (!badge) return;
  const list = getBatchPrintJobs();
  badge.textContent = `${list.length} lembar A5 siap cetak`;
}

// Kartu "Cetak A5 (Per Peserta)": satu baris per lembar pada tanggal terpilih
const MAKS_BARIS_CETAK = 100;

function renderCetakPeserta() {
  const box = document.getElementById('cetakPesertaList');
  if (!box || typeof tanggalKalender !== 'function') return;
  const cari = document.getElementById('cetakPesertaCari').value.trim().toUpperCase();
  const jobs = getBatchPrintJobs()
    .filter(({ rec }) => !cari || `${rec.noUjian} ${rec.nama}`.toUpperCase().includes(cari))
    .sort((a, b) => new Date(b.waktu) - new Date(a.waktu));

  document.getElementById('cetakPesertaCount').textContent = `${jobs.length} lembar dari peserta yang sudah dinilai`;
  if (!jobs.length) {
    box.innerHTML = `<p class="card-sub" style="margin:0;">${cari ? 'Tidak ada yang cocok. Ubah pilihan di atas, atau pilih Semua Tanggal di kalender.' : 'Belum ada peserta yang cocok dengan pilihan di atas.'}</p>`;
    return;
  }
  box.innerHTML = jobs
    .slice(0, MAKS_BARIS_CETAK)
    .map(({ rec, tahap, status, waktu }) => `
      <div class="cetak-baris">
        <div>
          <strong>${escapeHtml(rec.nama)}</strong>
          <small>${escapeHtml(rec.noUjian)} • ${escapeHtml(getGolonganInfo(rec.golongan).nama)}<br />${escapeHtml(formatDateTimeID(waktu))}</small>
          <span class="badge ${status === 'LULUS' ? 'badge-lulus' : 'badge-tidak'}">Tahap ${tahap === 2 ? 'II' : 'I'}: ${escapeHtml(status)}</span>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-action="cetak-a5" data-tahap="${tahap}" data-no="${escapeHtml(rec.noUjian)}" aria-label="Cetak A5 ${escapeHtml(rec.nama)} Tahap ${tahap === 2 ? 'II' : 'I'}">🖨️ Cetak A5</button>
      </div>`)
    .join('') + (jobs.length > MAKS_BARIS_CETAK
      ? `<p class="card-sub" style="margin:10px 0 0;">Menampilkan ${MAKS_BARIS_CETAK} dari ${jobs.length} lembar. Ketik nama atau No. Ujian untuk mempersempit.</p>`
      : '');
}

function renderPilihanCetak() {
  updateBatchCountBadge();
  renderCetakPeserta();
}

function bukaCetakPopup(open) {
  const popup = document.getElementById('cetakPopup');
  if (!popup || popup.classList.contains('open') === open) return;
  popup.classList.toggle('open', open);
  if (open) {
    renderRekap();
    muatArsip();
    popup.querySelector('[data-cetak][aria-pressed="true"]').focus();
  } else {
    document.getElementById('btnBukaCetak').focus();
  }
}

const tahapCetak = { peserta: 'SEMUA', massal: '1' };

function pilihCetak(jenis) {
  const lama = document.querySelector('#cetakPopup [data-cetak][aria-pressed="true"]')?.dataset.cetak;
  const selTahap = document.getElementById('batchTahap');
  if (lama !== jenis) {
    tahapCetak[lama] = selTahap.value;
    selTahap.value = tahapCetak[jenis];
  }
  document.querySelectorAll('#cetakPopup [data-cetak]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cetak === jenis)));
  document.getElementById('panelCetakPeserta').hidden = jenis !== 'peserta';
  document.getElementById('panelCetakMassal').hidden = jenis !== 'massal';
  renderPilihanCetak();
}

// true = data tanggal terpilih siap; saat offline hanya sesi hari ini yang boleh dipakai
async function pastikanArsip() {
  if (!isAdminOfficerMode() || (await muatArsip())) return true;
  if (!pengujiUnlocked) return false;
  if (historySearchCache.length || document.getElementById('batchTanggal')?.value === 'HARI INI') {
    return confirm('Google Sheets tidak terjangkau, jadi data mungkin belum lengkap. Lanjutkan dengan data yang ada di perangkat ini?');
  }
  showToast('Data tanggal itu belum bisa diambil dari Google Sheets. Periksa internet lalu coba lagi.');
  return false;
}

async function cetakMassalA5() {
  if (!(await pastikanArsip())) return;
  const list = getBatchPrintJobs();
  if (list.length === 0) {
    showToast('Tidak ada peserta yang cocok dengan filter Cetak Massal A5.');
    return;
  }
  const allSheetsHtml = list.map((j) => buildA5SheetHtml(j.rec, j.tahap)).join('');
  document.getElementById('printArea').innerHTML = allSheetsHtml;
  showToast(`Menyiapkan ${list.length} halaman A5 (1 hasil per lembar)...`);
  setTimeout(() => window.print(), 150);
}

function badgeHasil(status, jumlahSalah) {
  const kelas = { LULUS: 'lulus', 'TIDAK LULUS': 'tidak', 'TIDAK HADIR': 'tidak-hadir' }[status] || 'menunggu';
  return `<span class="badge badge-${kelas}">${escapeHtml(status)}${status === 'TIDAK LULUS' ? ` (${jumlahSalah})` : ''}</span>`;
}

/** Nama dan golongan sama terdaftar hari ini dengan nomor asal yang berbeda. */
function getDaftarGanda() {
  const hariIni = getWibDateKeyFromIso(new Date(nowMs()).toISOString());
  const grup = new Map();
  getSemuaPeserta()
    .filter((r) => r.waktuDaftar && getWibDateKeyFromIso(r.waktuDaftar) === hariIni)
    .forEach((r) => {
      const kunci = `${r.nama.trim().toUpperCase().replace(/\s+/g, ' ')}|${r.golongan}`;
      grup.set(kunci, [...(grup.get(kunci) || []), r]);
    });
  return [...grup.values()].filter((g) => new Set(g.map((r) => nomorAsal(r.noUjian))).size > 1);
}

/** Terdaftar sebelum hari ini, belum dinilai, dan tidak mendaftar lagi sesudahnya. */
function getTerlewat() {
  const hariIni = getWibDateKeyFromIso(new Date(nowMs()).toISOString());
  const semua = getSemuaPeserta();
  const kunci = (r) => `${nomorAsal(r.noUjian)}|${r.nama}|${r.golongan}`;
  const terakhir = new Map();
  semua.forEach((r) => {
    if (String(r.waktuDaftar || '') > String(terakhir.get(kunci(r)) || '')) terakhir.set(kunci(r), r.waktuDaftar);
  });
  return semua
    .filter((r) => r.waktuDaftar && getWibDateKeyFromIso(r.waktuDaftar) < hariIni && terakhir.get(kunci(r)) === r.waktuDaftar)
    .map((r) => ({ r, tahap: r.status === 'MENUNGGU' ? 1 : /tahap ii/i.test(r.permohonan) && getHasilTahap2(r).status === 'MENUNGGU' ? 2 : 0 }))
    .filter((x) => x.tahap)
    .sort((x, y) => String(y.r.waktuDaftar).localeCompare(String(x.r.waktuDaftar)));
}

const MAKS_TERLEWAT = 20;
function renderPerluDiperiksa() {
  const card = document.getElementById('cardPeriksa');
  if (!card || !isAdminOfficerMode()) return;
  const ganda = getDaftarGanda();
  const terlewat = getTerlewat();
  const baris = (r, tombol) => `
    <div class="periksa-baris">
      <div><strong>${escapeHtml(r.noUjian)}</strong> ${escapeHtml(r.nama)}
        <small>${escapeHtml(getGolonganInfo(r.golongan).nama)} • ${escapeHtml(formatDateID(r.waktuDaftar))}</small></div>
      <div class="btn-group">
        <button type="button" class="btn btn-outline btn-sm" data-action="cek-hasil" data-tepat="1" data-no="${escapeHtml(r.noUjian)}">👁️ Detail</button>${tombol}
      </div>
    </div>`;
  card.style.display = ganda.length || terlewat.length ? 'block' : 'none';
  document.getElementById('periksaIsi').innerHTML = `
    ${ganda.length ? `
      <h4>Kemungkinan terdaftar dua kali hari ini (${ganda.length} nama)</h4>
      <p class="card-sub">Nama dan golongannya sama, nomornya berbeda. Cocokkan dengan KTP. Bila orangnya sama, buka Detail lalu Batalkan nomor yang salah.</p>
      ${ganda.map((g) => `<div class="periksa-grup">${g.map((r) => baris(r, '')).join('')}</div>`).join('')}` : ''}
    ${terlewat.length ? `
      <h4>Belum dinilai dari hari sebelumnya (${terlewat.length} peserta)</h4>
      <p class="card-sub">Isi nilainya, tandai tidak hadir, atau batalkan lewat Detail. Nilai yang diisi dari sini memakai tanggal hari ini.</p>
      ${terlewat.slice(0, MAKS_TERLEWAT).map(({ r, tahap }) => baris(r, `
        <button type="button" class="btn btn-primary btn-sm" data-action="koreksi-nilai" data-tahap="${tahap}" data-no="${escapeHtml(r.noUjian)}">✏️ Isi Nilai</button>`)).join('')}
      ${terlewat.length > MAKS_TERLEWAT ? `<p class="card-sub">${terlewat.length - MAKS_TERLEWAT} peserta lain tampil setelah daftar di atas selesai.</p>` : ''}` : ''}`;
  const ringkas = document.getElementById('periksaRingkas');
  if (ringkas) {
    ringkas.style.display = ganda.length ? 'flex' : 'none';
    ringkas.querySelector('span').textContent = `⚠️ ${ganda.length} nama kemungkinan terdaftar dua kali hari ini.`;
  }
}

function renderRekap() {
  renderPerluDiperiksa();
  const examinerOnly = isExaminerOnlyMode();
  const rekapSource = examinerOnly && activeKategoriFilter !== 'ALL'
    ? records.filter((r) => r.kategori === activeKategoriFilter)
    : getPesertaRekap();
  const kosong = examinerOnly ? 'Belum ada data sesi aktif.' : 'Tidak ada peserta pada tanggal ini.';
  const rekapInfo = document.getElementById('rekapInfo');
  if (rekapInfo) {
    rekapInfo.textContent = `${rekapSource.length} peserta • ${labelTanggalKalender(document.getElementById('batchTanggal').value)}${arsipDimuatAt ? '' : ' (hanya data sesi ini, arsip belum termuat)'}`;
  }

  const total = rekapSource.length;
  const lulus = rekapSource.filter((r) => r.status === 'LULUS').length;
  const tidak = rekapSource.filter((r) => r.status === 'TIDAK LULUS').length;
  const menunggu = rekapSource.filter((r) => r.status === 'MENUNGGU').length;

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statLulus').textContent = lulus;
  document.getElementById('statTidak').textContent = tidak;
  document.getElementById('statMenunggu').textContent = menunggu;
  updateBatchCountBadge();
  renderCetakPeserta();

  const freq = {};
  for (const r of rekapSource) {
    for (const k of r.kesalahan || []) {
      freq[k] = (freq[k] || 0) + 1;
    }
    for (const k of r.kesalahanTahap2 || []) {
      freq[k] = (freq[k] || 0) + 1;
    }
  }
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const topBox = document.getElementById('topMistakesList');
  if (top.length === 0) {
    topBox.innerHTML = `<p style="color:var(--muted); font-size:0.86rem;">Belum ada catatan kesalahan yang terekam.</p>`;
  } else {
    const maxCount = top[0][1] || 1;
    topBox.innerHTML = top
      .map(([kode, count]) => {
        const obj = findKesalahanByKode(kode);
        const pct = Math.max(8, Math.round((count / maxCount) * 100));
        return `
          <div class="mistake-row">
            <div class="mistake-top">
              <div>
                <span class="rubrik-code" style="background:var(--red); color:#fff;">${escapeHtml(kode)}</span>
                ${escapeHtml(obj ? obj.teks : kode)}
              </div>
              <span class="mistake-count">${count}×</span>
            </div>
            <div class="mistake-bar-track" aria-hidden="true"><div class="mistake-bar-fill" style="width:${pct}%;"></div></div>
          </div>`;
      })
      .join('');
  }

  const tbody = document.getElementById('tabelRekapBody');
  const rekapCards = document.getElementById('rekapCardList');
  if (rekapSource.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--muted); padding:20px;">${kosong}</td></tr>`;
    if (rekapCards) {
      rekapCards.innerHTML = `<div class="examiner-empty-card">${kosong}</div>`;
    }
    return;
  }

  tbody.innerHTML = rekapSource
    .map((r) => {
      const info = getGolonganInfo(r.golongan);
      const t2St = getTahap2Status(r);
      const stBadge = badgeHasil(r.status, (r.kesalahan || []).length);
      const t2 = getHasilTahap2(r);
      const t2Badge = t2St ? badgeHasil(t2.status, t2.jumlahSalah) + (t2.no ? `<small class="no-lanjutan">No. ${escapeHtml(t2.no)}</small>` : '') : '-';
      const canPrintT1 = !examinerOnly && (r.status === 'LULUS' || r.status === 'TIDAK LULUS');
      const canPrintT2 = !examinerOnly && r.status === 'LULUS' && (t2St === 'LULUS' || t2St === 'TIDAK LULUS');
      const actionBtn = examinerOnly
        ? (r.status === 'MENUNGGU'
            ? `<button type="button" class="btn btn-outline btn-sm" data-action="nilai" data-no="${escapeHtml(r.noUjian)}">✏️ Nilai T1</button>`
            : t2St === 'MENUNGGU' && !t2.no
            ? `<button type="button" class="btn btn-primary btn-sm" data-action="nilai-t2" data-no="${escapeHtml(r.noUjian)}">🛣️ Nilai T2</button>`
            : `<button type="button" class="btn btn-locked btn-sm" data-action="${t2St && !t2.no ? 'locked-info-t2' : 'locked-info'}" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai</button>`)
        : `<button type="button" class="btn btn-outline btn-sm" data-action="cek-hasil" data-no="${escapeHtml(r.noUjian)}">👁️ Detail</button>`;
      return `
        <tr>
          <td><strong>${escapeHtml(r.noUjian)}</strong></td>
          <td>${escapeHtml(r.nama)}</td>
          <td>${escapeHtml(info.nama)} (${escapeHtml(r.kategori)})</td>
          <td>${stBadge}</td>
          <td>${t2Badge}</td>
          <td>${escapeHtml(r.pengujiTahap2Nama || r.penguji1Nama || '-')}</td>
          <td>
            <div class="btn-group">
              ${actionBtn}
              ${canPrintT1 ? `<button type="button" class="btn btn-primary btn-sm" data-action="cetak-a5" data-tahap="1" data-no="${escapeHtml(r.noUjian)}">🖨️ T1</button>` : ''}
              ${canPrintT2 ? `<button type="button" class="btn btn-success btn-sm" data-action="cetak-a5" data-tahap="2" data-no="${escapeHtml(r.noUjian)}">🖨️ T2</button>` : ''}
            </div>
          </td>
        </tr>`;
    })
    .join('');

  if (rekapCards) {
    rekapCards.innerHTML = rekapSource
      .map((r) => {
        const info = getGolonganInfo(r.golongan);
        const t2St = getTahap2Status(r);
        const t2 = getHasilTahap2(r);
        const statusKey =
          (r.status === 'LULUS' && t2.status === 'LULUS')
            ? 'is-lulus'
            : (r.status === 'TIDAK LULUS' || t2.status === 'TIDAK LULUS')
            ? 'is-tidak'
            : (r.status === 'TIDAK HADIR' || t2.status === 'TIDAK HADIR')
            ? 'is-tidak-hadir'
            : r.status === 'LULUS'
            ? 'is-lulus'
            : 'is-menunggu';
        const stBadge =
          r.status === 'LULUS'
            ? '<span class="badge badge-lulus">T1: LULUS</span>'
            : r.status === 'TIDAK LULUS'
            ? `<span class="badge badge-tidak">T1: TIDAK (${(r.kesalahan || []).length})</span>`
            : r.status === 'TIDAK HADIR'
            ? '<span class="badge badge-tidak-hadir">T1: ABSEN</span>'
            : '<span class="badge badge-menunggu">T1: MENUNGGU</span>';
        const t2Line = t2St
          ? ` • Tahap II: <strong>${escapeHtml(t2.status)}${t2.status === 'TIDAK LULUS' ? ` (${t2.jumlahSalah})` : ''}</strong>${t2.no ? ` (No. ${escapeHtml(t2.no)})` : ''}`
          : '';
        const cetakBtn = (tahap) =>
          `<button type="button" class="btn btn-${tahap === 2 ? 'success' : 'primary'} q-card-btn" data-action="cetak-a5" data-tahap="${tahap}" data-no="${escapeHtml(r.noUjian)}">🖨️ T${tahap}</button>`;
        const cardBtn = !examinerOnly
          ? `<button type="button" class="btn btn-outline q-card-btn" data-action="cek-hasil" data-no="${escapeHtml(r.noUjian)}">👁️ Detail</button>` +
            (['LULUS', 'TIDAK LULUS'].includes(r.status) ? cetakBtn(1) : '') +
            (['LULUS', 'TIDAK LULUS'].includes(t2St) ? cetakBtn(2) : '')
          : r.status === 'MENUNGGU'
          ? `<button type="button" class="btn btn-primary q-card-btn" data-action="nilai" data-no="${escapeHtml(r.noUjian)}">✏️ Nilai Tahap I</button>`
          : t2St === 'MENUNGGU' && !t2.no
          ? `<button type="button" class="btn btn-primary q-card-btn" data-action="nilai-t2" data-no="${escapeHtml(r.noUjian)}">🛣️ Nilai Tahap II (Ruas Jalan)</button>`
          : `<button type="button" class="btn btn-locked q-card-btn" data-action="${t2St && !t2.no ? 'locked-info-t2' : 'locked-info'}" data-no="${escapeHtml(r.noUjian)}">🔒 Sudah Dinilai • Lihat Status</button>`;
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
            <div class="q-card-meta">Salah T1: <strong>${(r.kesalahan || []).length}</strong>${t2Line}</div>
            <div class="q-card-actions">${cardBtn}</div>
          </article>`;
      })
      .join('');
  }
}

async function exportCsv() {
  if (!pengujiUnlocked) {
    showToast('Login PIN petugas diperlukan untuk ekspor CSV.');
    return;
  }
  if (!(await pastikanArsip())) return;
  const headers = [
    'No_Ujian', 'Nama_Pemohon', 'Golongan_SIM', 'Kategori_R2_R4', 'Jenis_Permohonan',
    'No_WA', 'Waktu_Daftar', 'Status_Hasil_T1', 'Jumlah_Kesalahan_T1', 'Kode_Kesalahan_T1',
    'Rincian_Kesalahan_T1', 'Catatan_Penguji_T1', 'Penguji_I', 'NRP_Penguji_I',
    'Waktu_Approve_T1', 'Batas_Ujian_Ulang_14HK', 'Kode_Verifikasi',
    'Status_Tahap_II', 'Jumlah_Kesalahan_T2', 'Kode_Kesalahan_T2', 'Catatan_T2',
    'Penguji_T2', 'Waktu_Approve_T2', 'Batas_Ujian_Ulang_T2_14HK', 'No_Lanjutan_T2'
  ];

  const rows = getPesertaRekap().map((r) => {
    const rincian = (r.kesalahan || [])
      .map((k) => {
        const obj = findKesalahanByKode(k);
        return obj ? `[${k}] ${obj.teks}` : k;
      })
      .join('; ');
    const batas = r.status === 'TIDAK LULUS'
      ? (r.batasUjianUlang || formatDateID(hitungBatasUjianUlang(r.waktuApprove || r.waktuDaftar)))
      : '';
    const t2 = getHasilTahap2(r);
    return [
      r.noUjian, r.nama, r.golongan, r.kategori, r.permohonan,
      r.hp || '', r.waktuDaftar, r.status, (r.kesalahan || []).length,
      (r.kesalahan || []).join(', '), rincian, r.catatan || '',
      r.penguji1Nama || '', r.penguji1Nrp || '',
      r.waktuApprove || '', batas, r.kodeVerifikasi || '',
      t2.status, t2.jumlahSalah, (r.kesalahanTahap2 || []).join(', '),
      r.catatanTahap2 || '', r.pengujiTahap2Nama || '', t2.waktu || '',
      r.batasUjianUlangTahap2 || '', t2.no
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
  const tglFile = isAdminOfficerMode() ? tanggalKalender(document.getElementById('batchTanggal')?.value) || 'semua-tanggal' : getWibDateKeyFromIso();
  a.download = `Rekap_SIMPRO_Uji_Praktik_SIM_${tglFile}.csv`;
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

  if (action === 'sinkron-ulang') {
    syncPullAll(false);
  } else if (action === 'buka-periksa') {
    switchTab('rekap');
    document.getElementById('cardPeriksa')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (action === 'pick-golongan') {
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
    openCekHasil(no, btn.dataset.tepat === '1');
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
    bukaFormNilai(no, 1);
  } else if (action === 'nilai-t2') {
    bukaFormNilai(no, 2);
  } else if (action === 'locked-info') {
    const rec = findRecordByNo(no);
    if (rec) openLockedResultPopup(rec, false, 1);
  } else if (action === 'locked-info-t2') {
    const rec = findRecordByNo(no);
    if (rec) openLockedResultPopup(rec, false, 2);
  } else if (action === 'cetak-a5') {
    if (btn.dataset.tahap === 'semua') cetakA5(no, 1, true);
    else cetakA5(no, Number(btn.dataset.tahap) === 2 ? 2 : 1);
  } else if (action === 'koreksi-nilai') {
    koreksiNilai(no, Number(btn.dataset.tahap) === 2 ? 2 : 1);
  } else if (action === 'ubah-data') {
    ubahDataPeserta(no);
  } else if (action === 'batalkan-peserta') {
    batalkanPeserta(no);
  } else if (action === 'open-pin-settings') {
    switchTab('rekap');
    const inp = document.getElementById('setPinAdmin');
    inp?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    inp?.focus({ preventScroll: true });
  } else if (action === 'outbox-send') {
    if (!authToken) setLoginPopupOpen(true);
    else flushOutbox();
  } else if (action === 'outbox-discard') {
    if (confirm('Hapus nilai ini dari antrean? Nilai yang tercatat di Google Sheets akan dipakai.')) {
      removeFromOutbox(no);
      syncPullAll(true);
    }
  } else if (action === 'share-wa') {
    shareWhatsApp(no);
  } else if (action === 'open-login-popup') {
    setLoginPopupOpen(true);
  } else if (action === 'use-suggested-no') {
    const inp = document.getElementById('regNoUjian');
    if (inp) {
      inp.value = no;
      inp.focus();
      showToast(`Nomor ujian diisi ${no}. Silakan klik Daftarkan.`);
    }
  }
});

/** True bila muat ulang akan menghapus sesuatu yang sedang diisi atau dibaca pengguna. */
function hasUnsavedInput() {
  if (activeRecordNo) return true;
  const val = (id) => (document.getElementById(id)?.value || '').trim();
  if (val('regNama') || val('regHp') || val('pinInput') || val('popupPinInput') || val('setPin') || val('setPinAdmin')) return true;
  if (activeMode === 'pemohon' && (val('regNoUjian') || val('cekNoInput'))) return true;
  if (document.getElementById('regSuccessBox')?.style.display === 'block') return true;
  if (document.querySelector('#a5Modal.open, #cetakPopup.open, #tanyaPopup.open')) return true;
  return Boolean(document.activeElement?.closest?.('#formSettings'));
}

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
  document.getElementById('popupPinInput')?.addEventListener('input', () => showPinError('popupPinError', ''));
  document.getElementById('pinInput')?.addEventListener('input', () => showPinError('inlinePinError', ''));
  document.getElementById('formPopupPinPenguji')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('popupPinInput');
    const btn = e.target.querySelector('button[type="submit"]');
    const pin = inp.value.trim();
    if (!pin) return;
    showPinError('popupPinError', '');
    if (btn) { btn.disabled = true; btn.textContent = 'Memverifikasi PIN...'; }
    const res = await loginWithPin(pin);
    if (btn) { btn.disabled = false; btn.textContent = IS_ADMIN_APP ? 'Buka SIMPRO Admin' : 'Buka Penilaian Penguji'; }
    if (res.ok) {
      inp.value = '';
      showToast(IS_ADMIN_APP ? 'SIMPRO Admin terbuka.' : 'Mode Penilaian Penguji aktif.');
    } else {
      showPinError('popupPinError', res.error || 'PIN tidak sesuai. Periksa kembali.');
      inp.select();
    }
  });
  document.getElementById('btnClosePengujiPopup')?.addEventListener('click', () => {
    setLoginPopupOpen(false);
    switchTab('pemohon');
  });

  // Kategori filter pills
  document.querySelectorAll('#kategoriFilterPills .filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => setKategoriFilter(btn.dataset.kat));
  });

  // Tahap I / Tahap II Switcher (Penilaian Penguji)
  document.querySelectorAll('#pengujiTahapSwitcher .tahap-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePengujiTahap = Number(btn.dataset.tahap) === 2 ? 2 : 1;
      document.querySelectorAll('#pengujiTahapSwitcher .tahap-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderAntrean();
    });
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
      tutupTanya?.(false);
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
    showPinError('inlinePinError', '');
    if (btn) { btn.disabled = true; btn.textContent = 'Memverifikasi PIN...'; }
    const res = await loginWithPin(pin);
    if (btn) { btn.disabled = false; btn.textContent = IS_ADMIN_APP ? 'Buka SIMPRO Admin' : 'Masuk Penilaian Penguji'; }
    if (res.ok) {
      inp.value = '';
      showToast(IS_ADMIN_APP ? 'SIMPRO Admin terbuka.' : 'Mode Penilaian Penguji aktif.');
    } else {
      showPinError('inlinePinError', res.error || 'PIN tidak sesuai. Periksa kembali.');
      inp.select();
    }
  });

  // Lock / Logout buttons (baik di bar Penguji maupun tombol compact di topbar)
  document.getElementById('btnLockPenguji')?.addEventListener('click', () => lockPengujiSession(false));
  document.getElementById('btnTopLock')?.addEventListener('click', () => lockPengujiSession(false));

  document.getElementById('pengujiCariNo')?.addEventListener('input', renderAntrean);
  document.getElementById('btnCariPeserta')?.addEventListener('click', () => {
    const q = document.getElementById('pengujiCariNo').value.trim().toUpperCase();
    if (!q) return;
    const cocok = records.filter(
      (r) =>
        (activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter) &&
        (activePengujiTahap !== 2 || (r.status === 'LULUS' && !getLanjutanTahap2(r))) &&
        (r.noUjian.toUpperCase() === q || nomorAsal(r.noUjian) === q || r.nama.toUpperCase().includes(q))
    );
    // Nomor asli membuka ujian ulang yang masih menunggu lebih dulu
    const satuNomor = cocok.filter((r) => nomorAsal(r.noUjian) === q);
    const found = satuNomor.find((r) => (activePengujiTahap === 2 ? getTahap2Status(r) : r.status) === 'MENUNGGU') ||
      cocok.find((r) => r.noUjian.toUpperCase() === q) || (cocok.length === 1 ? cocok[0] : null);
    if (found) bukaFormNilai(found.noUjian, activePengujiTahap);
    else if (cocok.length) showToast(`Ada ${cocok.length} peserta bernama "${q}". Pilih langsung dari daftar antrean.`);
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

  document.getElementById('btnApproveSimpan')?.addEventListener('click', simpanApproval);
  ['change', 'input'].forEach((ev) => document.getElementById('formPenilaianCard')?.addEventListener(ev, simpanDraf));
  document.getElementById('btnBatalNilai')?.addEventListener('click', () => {
    if (activeRecordNo) tulisDraf(activeRecordNo, activeFormTahap, null);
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

  window.addEventListener('online', flushOutbox);

  const perbaruiBerkala = () => {
    if (!pengujiUnlocked || !authToken) return;
    if (loadOutbox().length) flushOutbox();
    // Layar yang tidak dilihat tidak perlu bertanya ke server
    if (document.hidden) return;
    const tvActive = document.getElementById('tab-monitor')?.classList.contains('active');
    const pengujiActive = document.getElementById('tab-penguji')?.classList.contains('active') && !activeRecordNo;
    if ((tvActive || pengujiActive) && settings.gasUrl) syncPullAll(true);
    if (tvActive && isAdminOfficerMode()) muatArsip(10 * 60 * 1000);
  };
  setInterval(perbaruiBerkala, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    perbaruiBerkala();
    pantauCekHasil();
  });
  setInterval(pantauCekHasil, 15000);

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
    // Kop dan judul A5 tidak ada di form; server mempertahankan nilai yang tersimpan
    const newSettings = {
      pengujiR2Default: document.getElementById('setPengujiR2Default').value.trim() || DEFAULT_SETTINGS.pengujiR2Default,
      pengujiR2Nrp: settings.pengujiR2Nrp || '',
      pengujiR4Default: document.getElementById('setPengujiR4Default').value.trim() || DEFAULT_SETTINGS.pengujiR4Default,
      pengujiR4Nrp: settings.pengujiR4Nrp || ''
    };
    const newPin = document.getElementById('setPin').value.trim();
    const newAdminPin = (document.getElementById('setPinAdmin')?.value || '').trim();
    if (newAdminPin && newAdminPin !== document.getElementById('setPinAdmin2').value.trim()) {
      showToast('PIN Admin dan ulangannya tidak sama. Periksa kembali.');
      return;
    }
    const newGasUrl = document.getElementById('setGasUrl').value.trim() || DEFAULT_SETTINGS.gasUrl;

    settings = { ...settings, ...newSettings, gasUrl: newGasUrl };
    saveLocal();

    try {
      const json = await fetchWithTimeout(settings.gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'saveSettings',
          token: authToken,
          settings: newSettings,
          newPin,
          newAdminPin
        })
      });
      if (json && json.authError) {
        await lockPengujiSession(true);
        showToast('Sesi petugas berakhir. Silakan login PIN kembali.');
        return;
      }
      if (json && json.ok) {
        if (json.settings) applyServerSettings(json.settings);
        ['setPin', 'setPinAdmin', 'setPinAdmin2'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.value = '';
        });
        renderPinNotice(json.pinInfo);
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
  ['batchTahap', 'batchKategori', 'batchStatus'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', renderPilihanCetak);
  });
  document.getElementById('cetakPesertaCari')?.addEventListener('input', renderCetakPeserta);
  const inputTanggal = document.getElementById('batchTanggal');
  if (inputTanggal && typeof pasangKalender === 'function') {
    const opsiKalender = {
      hitung: () => getSemuaPeserta().reduce((n, r) => {
        getTanggalPeserta(r).forEach((k) => { n[k] = (n[k] || 0) + 1; });
        return n;
      }, {}),
      onOpen: async () => {
        if (!(await muatArsip()) && pengujiUnlocked) showToast('Arsip tanggal lain belum bisa diambil. Periksa internet Anda.');
      }
    };
    pasangKalender(inputTanggal, opsiKalender);
    const wadah = document.getElementById('kalenderCetak');
    if (wadah) pasangKalender(inputTanggal, { ...opsiKalender, wadah });
    const inputPapan = document.getElementById('papanTanggal');
    if (inputPapan) {
      pasangKalender(inputPapan, opsiKalender);
      inputPapan.addEventListener('change', () => {
        renderTvBoard();
        muatArsip();
      });
    }
    inputTanggal.addEventListener('change', () => {
      renderRekap();
      muatArsip();
    });
  }
  document.getElementById('btnBukaCetak')?.addEventListener('click', () => bukaCetakPopup(true));
  document.getElementById('btnTutupCetak')?.addEventListener('click', () => bukaCetakPopup(false));
  document.getElementById('cetakPopup')?.addEventListener('click', (e) => {
    if (e.target.id === 'cetakPopup') bukaCetakPopup(false);
    const jenis = e.target.closest('[data-cetak]')?.dataset.cetak;
    if (jenis) pilihCetak(jenis);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const a5 = document.getElementById('a5Modal');
    if (a5?.classList.contains('open')) a5.classList.remove('open');
    else bukaCetakPopup(false);
  });
  document.getElementById('btnCetakMassalA5')?.addEventListener('click', cetakMassalA5);

  document.getElementById('btnExportCsv')?.addEventListener('click', exportCsv);
  document.getElementById('btnResetData')?.addEventListener('click', () => {
    if (confirm('Kosongkan tampilan data di perangkat ini? (Data riwayat di Google Sheets tetap aman, dan peserta baru setelah ini tetap muncul otomatis)')) {
      try {
        localStorage.setItem(LOCAL_CLEAR_AFTER_KEY, String(Date.now()));
      } catch (e) {}
      records = [];
      historySearchCache = [];
      arsipDimuatAt = 0;
      activeRecordNo = null;
      const formCard = document.getElementById('formPenilaianCard');
      if (formCard) formCard.style.display = 'none';
      setFloatingLiveBarVisible(false);
      saveLocal();
      renderAll();
      showToast('Tampilan data lokal dikosongkan. Rekap per tanggal tetap bisa dibuka dari kalender.');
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
    // Kunjungan pertama (belum ada controller) bukan pembaruan, jadi tidak perlu muat ulang.
    // Untuk pembaruan versi, tunggu sampai tidak ada isian yang bisa hilang.
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloadTimer = null;
    const reloadWhenIdle = () => {
      if (hasUnsavedInput()) return;
      clearInterval(reloadTimer);
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloadTimer) return;
      reloadTimer = setInterval(reloadWhenIdle, 5000);
      reloadWhenIdle();
    });
    const swUrl = (window.APP_PRESET && window.APP_PRESET.swUrl) || './sw.js?v=50';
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
  renderOutboxBanner();
  if (settings.gasUrl) {
    if (authToken) {
      syncPullAll(true);
      flushOutbox();
    } else if (!isExaminerOnlyMode()) {
      fetchPublicConfig();
    }
  }
});
