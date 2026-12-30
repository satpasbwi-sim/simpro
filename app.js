/* =====================================================================
   POKJA PRAKTIK SIM — Aplikasi PWA Uji Praktik SIM Digital (R2 & R4)
   Satpas Polresta Banyuwangi - Pokja Praktik SIM
   Berbasis Perpol 5/2021 jo. Perpol 2/2023 & Kep Kakorlantas 105/VIII/2023
   ===================================================================== */

const STORAGE_KEY = 'simpro_records_v1';
const SETTINGS_KEY = 'simpro_settings_v1';
const AUTH_KEY = 'simpro_penguji_auth_v1';

const DEFAULT_SETTINGS = {
  kopBaris1: '',
  namaSatpas: 'Satpas Polresta Banyuwangi - Pokja Praktik SIM',
  alamatSatpas: 'Jl. Brawijaya No. 21 Banyuwangi • SIMPRO (Sistem Penilaian Praktik SIM Online)',
  judulA5: 'LEMBAR HASIL UJIAN PRAKTIK SIM',
  pin: '1234',
  gasUrl: 'https://script.google.com/macros/s/AKfycbx1VIrTmG13f1SU8WO-uI4Dk5sPZ1xj6YdYzRE_aCsD3gilm4JrumzeIPuxY4mtyysWVA/exec',
  pengujiR2Default: 'AIPTU BAKHRUL ILMI, S.H.',
  pengujiR2Nrp: '',
  pengujiR4Default: 'AIPDA SRI HADI UTOMO, S.H.',
  pengujiR4Nrp: '',
  lastPenguji2Nama: '',
  lastPenguji2Nrp: ''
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
let settings = { ...DEFAULT_SETTINGS };
let pengujiUnlocked = false;
let activeRecordNo = null;
let activeKategoriFilter = 'ALL'; // 'ALL' | 'R2' | 'R4'
let activeMode = 'default';       // 'default' | 'pemohon' | 'penguji' | 'penguji-r2' | 'penguji-r4'
let deferredInstallPrompt = null;
let sigPad1 = null;
let sigPad2 = null;

// -------------------- UTILITIES --------------------
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 3200);
}

function formatDateTimeID(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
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
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
}

function generateAutoNoUjian() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `UP-${y}${m}${d}-`;
  const todayCount = records.filter((r) => r.noUjian.startsWith(prefix)).length;
  return `${prefix}${String(todayCount + 1).padStart(3, '0')}`;
}

function generateVerifyCode(noUjian) {
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  const clean = String(noUjian).replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
  return `VER-${clean}-${rand}`;
}

function buildCekUrl(noUjian) {
  const dir = window.location.origin && window.location.origin !== 'null'
    ? `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}`
    : 'https://satpasbwi-sim.github.io/simpro/';
  return `${dir}index.html?mode=pemohon&cek=${encodeURIComponent(noUjian)}`;
}

// -------------------- RESET OTOMATIS HARIAN PUKUL 16.00 WIB --------------------
function getSessionCutoffWibMs() {
  const WIB_OFFSET = 7 * 60 * 60 * 1000;
  const nowUtc = Date.now();
  const wibNow = new Date(nowUtc + WIB_OFFSET);
  const today16WibUtc = Date.UTC(
    wibNow.getUTCFullYear(),
    wibNow.getUTCMonth(),
    wibNow.getUTCDate(),
    16 - 7, 0, 0, 0
  );
  return nowUtc >= today16WibUtc ? today16WibUtc : (today16WibUtc - 24 * 60 * 60 * 1000);
}

function purgeExpiredDailyRecords(notify = false) {
  const cutoffMs = getSessionCutoffWibMs();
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
    }
    const cekOut = document.getElementById('cekHasilOutput');
    if (cekOut && records.length === 0) cekOut.innerHTML = '';
    renderAll();
    if (notify) {
      showToast('Data tampilan PWA direset otomatis (pukul 16.00 WIB). Seluruh data tetap tersimpan di Google Sheets.');
    }
    return true;
  }
  return false;
}

// -------------------- STORAGE & SYNC --------------------
function loadLocal() {
  try {
    const savedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (savedSettings) {
      settings = { ...DEFAULT_SETTINGS, ...savedSettings };
      if (!settings.gasUrl) settings.gasUrl = DEFAULT_SETTINGS.gasUrl;
    }
  } catch (e) {}

  try {
    const savedRecords = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    records = Array.isArray(savedRecords) ? savedRecords : [];
  } catch (e) {
    records = [];
  }
  purgeExpiredDailyRecords(false);
}

function saveLocal() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function createDemoRecords() {
  const now = new Date();
  const t1 = new Date(now.getTime() - 45 * 60000).toISOString();
  const t2 = new Date(now.getTime() - 20 * 60000).toISOString();
  const t3 = new Date(now.getTime() - 5 * 60000).toISOString();
  return [
    {
      noUjian: 'UP-DEMO-001',
      nama: 'AHMAD FAUZI',
      golongan: 'C',
      kategori: 'R2',
      permohonan: 'SIM Baru',
      hp: '081234567890',
      waktuDaftar: t1,
      status: 'LULUS',
      kesalahan: [],
      sertakanRuasJalan: false,
      catatan: 'Penguasaan keseimbangan, tikungan S, dan rem menghindar sangat baik.',
      penguji1Nama: 'AIPTU BAKHRUL ILMI, S.H.',
      penguji1Nrp: '',
      penguji2Nama: 'PETUGAS PENDAMPING',
      penguji2Nrp: '',
      ttd1: '',
      ttd2: '',
      waktuApprove: t2,
      kodeVerifikasi: 'VER-001-OK88'
    },
    {
      noUjian: 'UP-DEMO-002',
      nama: 'SITI RAHMAWATI',
      golongan: 'A',
      kategori: 'R4',
      permohonan: 'SIM Baru',
      hp: '085612345678',
      waktuDaftar: t1,
      status: 'TIDAK LULUS',
      kesalahan: ['R4-03', 'R4-10'],
      sertakanRuasJalan: false,
      catatan: 'Saat mundur jalur sempit menengok ke belakang dan kendaraan sempat mundur di tanjakan.',
      penguji1Nama: 'AIPDA SRI HADI UTOMO, S.H.',
      penguji1Nrp: '',
      penguji2Nama: 'PETUGAS PENDAMPING',
      penguji2Nrp: '',
      ttd1: '',
      ttd2: '',
      waktuApprove: t2,
      kodeVerifikasi: 'VER-002-UL14'
    },
    {
      noUjian: 'UP-DEMO-003',
      nama: 'DWI PRASETYO',
      golongan: 'C',
      kategori: 'R2',
      permohonan: 'Ujian Ulang ke-1',
      hp: '',
      waktuDaftar: t3,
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
    }
  ];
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

async function syncPushRecord(rec, preparePrint = false) {
  if (!settings.gasUrl) return null;
  try {
    const payload = {
      action: 'upsert',
      preparePrint: !!preparePrint,
      record: { ...rec, ttd1: '', ttd2: '' }
    };
    const res = await fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json && json.ok) {
      updateSyncIndicator('online', 'Terhubung Google Sheets');
      return json;
    }
  } catch (err) {
    console.warn('Sync push gagal:', err);
    updateSyncIndicator('offline');
  }
  return null;
}

async function syncPullAll(silent = false) {
  if (!settings.gasUrl) {
    updateSyncIndicator('offline');
    return false;
  }
  try {
    const res = await fetch(`${settings.gasUrl}?action=list`);
    const json = await res.json();
    if (json && json.ok && Array.isArray(json.records)) {
      const cutoffMs = getSessionCutoffWibMs();
      const localMap = new Map(records.map((r) => [r.noUjian.toUpperCase(), r]));
      const mergedMap = new Map();
      // Pertahankan data lokal yang masih dalam sesi aktif (belum lewat 16.00 WIB)
      for (const loc of records) {
        const refIso = loc.waktuApprove || loc.waktuDaftar;
        const ts = refIso ? new Date(refIso).getTime() : 0;
        if (ts >= cutoffMs) {
          mergedMap.set(loc.noUjian.toUpperCase(), loc);
        }
      }
      // Gabungkan data sesi aktif dari Google Sheets
      for (const srv of json.records) {
        const key = String(srv.noUjian || '').toUpperCase();
        if (!key) continue;
        const refIso = srv.waktuApprove || srv.waktuDaftar;
        const ts = refIso ? new Date(refIso).getTime() : 0;
        if (ts < cutoffMs) continue;
        const prev = localMap.get(key);
        mergedMap.set(key, {
          ...srv,
          ttd1: prev?.ttd1 || '',
          ttd2: prev?.ttd2 || ''
        });
      }
      records = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.waktuDaftar || '').localeCompare(String(a.waktuDaftar || ''))
      );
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
  if (tabId === 'monitor') renderTvBoard();
  if (tabId === 'rekap') renderRekap();
  if (tabId === 'penguji') renderAntrean();
}

function setKategoriFilter(kat) {
  activeKategoriFilter = kat;
  document.querySelectorAll('#kategoriFilterPills .filter-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kat === kat);
  });
  renderAntrean();
}

function isPengujiRemembered() {
  try {
    return localStorage.getItem(AUTH_KEY) === settings.pin;
  } catch (e) {
    return false;
  }
}

function unlockPengujiUI(remember = true) {
  pengujiUnlocked = true;
  if (remember) {
    try { localStorage.setItem(AUTH_KEY, settings.pin); } catch (e) {}
  }
  document.getElementById('pengujiLoginCard').style.display = 'none';
  document.getElementById('pengujiWorkspace').style.display = 'block';
  document.getElementById('pengujiPopup').classList.remove('open');
  switchTab('penguji');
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
    document.querySelectorAll('.officer-only').forEach((el) => {
      el.style.display = 'none';
    });
    const qrBtn = document.getElementById('btnTopQrPemohon');
    if (qrBtn) qrBtn.style.display = 'none';
    const syncPill = document.getElementById('syncStatusPill');
    if (syncPill) syncPill.style.display = 'none';
    const installBtn = document.getElementById('btnInstallPwa');
    if (installBtn) installBtn.style.display = 'none';
    const autoNoBtn = document.getElementById('btnAutoNo');
    if (autoNoBtn) autoNoBtn.style.display = 'none';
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
      ['pengujiHeaderActions', 'syncStatusPill', 'btnTopQrPemohon', 'btnClosePengujiPopup', 'cardBatchPrint', 'cardQuickLinks', 'cardSettings'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      const rekapGrid = document.getElementById('rekapGrid2');
      if (rekapGrid) rekapGrid.style.gridTemplateColumns = '1fr';
      const navRekap = document.getElementById('navBtnRekap');
      if (navRekap) navRekap.textContent = '📊 Rekap';
    }

    if (isR2) {
      setKategoriFilter('R2');
      document.getElementById('brandLogo').src = './icon-r2.svg';
      document.getElementById('headerAppTitle').textContent = 'SIMPRO R2';
      document.getElementById('navBtnPenguji').innerHTML = '🏍️ Penilaian Penguji R2 <span class="nav-badge" id="badgeAntrean">0</span>';
      document.getElementById('antreanTitle').textContent = `Antrean Uji Praktik R2 • ${namaPenguji}`;
      document.getElementById('pengujiLoginTitle').textContent = '🏍️ SIMPRO R2 — Penilaian Penguji';
      document.getElementById('pengujiPopupLogo').src = './icon-r2.svg';
      document.getElementById('pengujiPopupTitle').textContent = 'SIMPRO R2 • Penilaian Penguji';
    } else if (isR4) {
      setKategoriFilter('R4');
      document.getElementById('brandLogo').src = './icon-r4.svg';
      document.getElementById('headerAppTitle').textContent = 'SIMPRO R4';
      document.getElementById('navBtnPenguji').innerHTML = '🚗 Penilaian Penguji R4 <span class="nav-badge" id="badgeAntrean">0</span>';
      document.getElementById('antreanTitle').textContent = `Antrean Uji Praktik R4 • ${namaPenguji}`;
      document.getElementById('pengujiLoginTitle').textContent = '🚗 SIMPRO R4 — Penilaian Penguji';
      document.getElementById('pengujiPopupLogo').src = './icon-r4.svg';
      document.getElementById('pengujiPopupTitle').textContent = 'SIMPRO R4 • Penilaian Penguji';
    }

    if (namaPenguji) {
      const badgeEl = document.getElementById('pengujiPopupBadge');
      badgeEl.textContent = namaPenguji;
      badgeEl.style.display = 'inline-block';
    }

    if (isPengujiRemembered()) {
      unlockPengujiUI(false);
    } else {
      switchTab('penguji');
      document.getElementById('pengujiPopup').classList.add('open');
    }
    return;
  }

  // Jika sebelumnya sudah login PIN di perangkat ini, tetap terbuka di tab Penguji
  if (isPengujiRemembered()) {
    pengujiUnlocked = true;
    document.getElementById('pengujiLoginCard').style.display = 'none';
    document.getElementById('pengujiWorkspace').style.display = 'block';
  }

  // Default URL dengan ?cek=NO_UJIAN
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
    <optgroup label="🏍️ Roda 2 (R2)">
      ${r2.map((g) => `<option value="${g.kode}">${g.nama} — ${g.deskripsi}</option>`).join('')}
    </optgroup>
    <optgroup label="🚗 Roda 4 / Lebih (R4+)">
      ${r4.map((g) => `<option value="${g.kode}">${g.nama} — ${g.deskripsi}</option>`).join('')}
    </optgroup>
  `;
  updateGuidePreview();
}

function updateGuidePreview() {
  const kode = document.getElementById('regGolongan').value;
  const info = getGolonganInfo(kode);
  const badge = document.getElementById('guideBadge');
  badge.textContent = `${info.kategori} • ${info.nama}`;
  badge.className = `badge ${info.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}`;

  const rubrik = getRubrikByGolongan(kode, false);
  const container = document.getElementById('guideMateriContent');
  container.innerHTML = rubrik
    .filter((s) => !s.materi.startsWith('5.') && !s.materi.startsWith('0.'))
    .map(
      (s) => `
      <div style="border-left:3px solid var(--navy); padding:6px 10px; margin-bottom:8px; background:#f8fafc; border-radius:6px;">
        <div style="font-weight:800; font-size:0.86rem; color:var(--navy);">${escapeHtml(s.materi)}</div>
        <div style="font-size:0.8rem; color:var(--muted);">${escapeHtml(s.ringkasan)}</div>
      </div>`
    )
    .join('');

  const pencerahan = PANDUAN_PENCERAHAN[info.kategori] || PANDUAN_PENCERAHAN.R2;
  document.getElementById('guidePencerahanList').innerHTML = pencerahan
    .map((p) => `<li>${escapeHtml(p)}</li>`)
    .join('');
}

async function handleDaftarSubmit(e) {
  e.preventDefault();
  const noUjian = document.getElementById('regNoUjian').value.trim().toUpperCase();
  const nama = document.getElementById('regNama').value.trim().toUpperCase();
  const golongan = document.getElementById('regGolongan').value;
  const permohonan = document.getElementById('regPermohonan').value;
  const hp = document.getElementById('regHp').value.trim();

  if (!noUjian || !nama) return;

  const exists = records.find((r) => r.noUjian.toUpperCase() === noUjian);
  if (exists) {
    showToast(`Nomor Ujian ${noUjian} sudah terdaftar! Gunakan nomor lain.`);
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

  records.unshift(rec);
  saveLocal();
  renderAll();
  syncPushRecord(rec);

  const cekUrl = buildCekUrl(noUjian);
  const box = document.getElementById('regSuccessBox');
  box.style.display = 'block';
  box.innerHTML = `
    <div class="alert alert-ok" style="display:flex; gap:14px; align-items:center; justify-content:space-between; flex-wrap:wrap;">
      <div style="flex:1; min-width:200px;">
        <strong>✅ Pendaftaran Berhasil!</strong><br/>
        No. Ujian: <strong>${escapeHtml(noUjian)}</strong> • ${escapeHtml(nama)} (${escapeHtml(info.nama)} / ${info.kategori})<br/>
        <small>Silakan menuju lapangan uji praktik ${info.kategori}. Setelah dinilai penguji, cek hasil Anda di menu <strong>Cek Hasil Peserta</strong> atau scan QR di samping.</small>
        <div class="btn-group" style="margin-top:8px;">
          <button type="button" class="btn btn-primary btn-sm" onclick="openCekHasil('${escapeHtml(noUjian)}')">Lihat Status Saya</button>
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
  updateGuidePreview();
  showToast(`Peserta ${noUjian} berhasil didaftarkan!`);
}

// -------------------- TAB 2: CEK HASIL PESERTA --------------------
function openCekHasil(noUjian) {
  switchTab('cek-hasil');
  document.getElementById('cekNoInput').value = noUjian;
  renderCekHasil(noUjian);
}

function renderCekHasil(noQuery) {
  const q = String(noQuery || '').trim().toUpperCase();
  const out = document.getElementById('cekHasilOutput');
  if (!q) {
    out.innerHTML = '';
    return;
  }

  const rec = records.find((r) => r.noUjian.toUpperCase() === q);
  if (!rec) {
    out.innerHTML = `
      <div class="card">
        <div class="alert alert-warn" style="margin:0;">
          Nomor Ujian <strong>${escapeHtml(q)}</strong> tidak ditemukan. Pastikan penulisan benar lalu coba lagi.
        </div>
      </div>`;
    return;
  }

  const info = getGolonganInfo(rec.golongan);
  const heroClass = rec.status === 'LULUS' ? 'lulus' : rec.status === 'TIDAK LULUS' ? 'tidak' : 'menunggu';
  const heroLabel =
    rec.status === 'LULUS'
      ? '✅ DINYATAKAN LULUS'
      : rec.status === 'TIDAK LULUS'
      ? '❌ BELUM LULUS (TIDAK LULUS)'
      : '⏳ MENUNGGU PENILAIAN PENGUJI';

  let detailHtml = '';
  if (rec.status === 'MENUNGGU') {
    detailHtml = `
      <div class="alert alert-info">
        Peserta sudah terdaftar pada antrean uji praktik <strong>${escapeHtml(info.nama)} (${rec.kategori})</strong>. Hasil akan tampil otomatis segera setelah penguji praktik melakukan penilaian dan approval.
      </div>`;
  } else if (rec.status === 'LULUS') {
    detailHtml = `
      <div class="alert alert-ok">
        <strong>Selamat!</strong> Anda tidak melakukan kesalahan pada seluruh materi uji praktik <strong>${escapeHtml(info.nama)}</strong> (0 pelanggaran).<br/>
        Silakan menuju loket/tahapan selanjutnya (Pencetakan &amp; Penyerahan SIM) dengan menunjukkan lembar A5 atau kartu digital ini.
      </div>`;
  } else {
    const batasUlang = hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar);
    const kesalahanItems = (rec.kesalahan || []).map((kode) => findKesalahanByKode(kode)).filter(Boolean);
    detailHtml = `
      <div class="alert alert-warn">
        <strong>Informasi Ujian Ulang (Perpol 5/2021 Pasal 19 ayat 4 &amp; Kep/105/VIII/2023 Huruf M):</strong><br/>
        Anda diberikan kesempatan mengikuti ujian praktik ulang paling banyak <strong>2 (dua) kali</strong> dalam tenggang waktu <strong>14 hari kerja</strong>, paling lambat sampai dengan: <strong>${escapeHtml(formatDateID(batasUlang))}</strong>.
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
  const waBtn = rec.status !== 'MENUNGGU'
    ? `<button class="btn btn-success btn-sm" onclick="shareWhatsApp('${escapeHtml(rec.noUjian)}')">💬 Bagikan via WhatsApp</button>`
    : '';
  const printBtn = rec.status !== 'MENUNGGU'
    ? `<button class="btn btn-primary btn-sm" onclick="cetakA5('${escapeHtml(rec.noUjian)}')">🖨️ Cetak Hasil (A5)</button>`
    : '';

  out.innerHTML = `
    <div class="card">
      <div class="result-hero ${heroClass}">
        <div style="font-size:0.82rem; opacity:0.9; font-weight:700;">HASIL UJIAN PRAKTIK SIM • ${escapeHtml(settings.namaSatpas)}</div>
        <h2>${heroLabel}</h2>
        <div style="margin-top:4px; font-size:0.95rem;">No. Ujian: <strong>${escapeHtml(rec.noUjian)}</strong> • ${escapeHtml(rec.nama)}</div>
      </div>

      <div class="grid-2" style="margin-bottom:14px;">
        <div>
          <table style="font-size:0.85rem;">
            <tr><td style="width:42%; color:var(--muted);">Golongan SIM</td><td><strong>${escapeHtml(info.nama)} (${rec.kategori})</strong></td></tr>
            <tr><td style="color:var(--muted);">Tahap / Jenis</td><td>${escapeHtml(rec.permohonan)}</td></tr>
            <tr><td style="color:var(--muted);">Waktu Daftar</td><td>${formatDateTimeID(rec.waktuDaftar)}</td></tr>
            <tr><td style="color:var(--muted);">Waktu Approve</td><td>${formatDateTimeID(rec.waktuApprove)}</td></tr>
            <tr><td style="color:var(--muted);">Kode Verifikasi</td><td><strong>${escapeHtml(rec.kodeVerifikasi || '-')}</strong></td></tr>
            <tr><td style="color:var(--muted);">Penguji Praktik</td><td>${escapeHtml(rec.penguji1Nama || '-')}${rec.penguji2Nama ? ' &amp; ' + escapeHtml(rec.penguji2Nama) : ''}</td></tr>
          </table>
        </div>
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; background:#f8fafc; border-radius:12px; padding:14px; border:1px solid #e2e8f0;">
          ${generateQRSvg(cekUrl, 128)}
          <small style="color:var(--muted); text-align:center;">QR Verifikasi Hasil Digital<br/><strong>${escapeHtml(rec.noUjian)}</strong></small>
        </div>
      </div>

      ${detailHtml}

      ${rec.catatan ? `<div class="alert alert-info" style="margin-top:10px;"><strong>Catatan Penguji:</strong> ${escapeHtml(rec.catatan)}</div>` : ''}

      <div class="btn-group" style="margin-top:14px;">
        ${printBtn}
        ${waBtn}
      </div>
    </div>
  `;
}

// -------------------- TAB 3: PENGUJI --------------------
function renderAntrean() {
  const waitingCount = records.filter(
    (r) =>
      r.status === 'MENUNGGU' &&
      (activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter)
  ).length;
  const badgeEl = document.getElementById('badgeAntrean');
  if (badgeEl) badgeEl.textContent = waitingCount;

  const tbody = document.getElementById('tabelAntreanBody');
  const query = (document.getElementById('pengujiCariNo')?.value || '').trim().toUpperCase();
  const list = records.filter((r) => {
    const matchKat = activeKategoriFilter === 'ALL' || r.kategori === activeKategoriFilter;
    const matchQuery =
      !query ||
      r.noUjian.toUpperCase().includes(query) ||
      r.nama.toUpperCase().includes(query);
    return matchKat && matchQuery;
  });

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:20px;">Belum ada data peserta ${activeKategoriFilter === 'ALL' ? '' : activeKategoriFilter} yang cocok.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((r) => {
      const info = getGolonganInfo(r.golongan);
      const stBadge =
        r.status === 'LULUS'
          ? '<span class="badge badge-lulus">LULUS</span>'
          : r.status === 'TIDAK LULUS'
          ? `<span class="badge badge-tidak">TIDAK LULUS (${r.kesalahan.length})</span>`
          : '<span class="badge badge-menunggu">MENUNGGU</span>';
      return `
        <tr>
          <td><strong>${escapeHtml(r.noUjian)}</strong></td>
          <td>${escapeHtml(r.nama)}</td>
          <td><span class="badge ${r.kategori === 'R2' ? 'badge-r2' : 'badge-r4'}">${escapeHtml(info.nama)}</span></td>
          <td>${escapeHtml(r.permohonan)}</td>
          <td>${stBadge}</td>
          <td>
            <div class="btn-group">
              <button class="btn btn-primary btn-sm" onclick="bukaFormNilai('${escapeHtml(r.noUjian)}')">${r.status === 'MENUNGGU' ? '✏️ Nilai' : '📝 Ubah'}</button>
              ${r.status !== 'MENUNGGU' ? `<button class="btn btn-outline btn-sm" onclick="cetakA5('${escapeHtml(r.noUjian)}')">🖨️ A5</button>` : ''}
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

function getDefaultExaminerForCategory(kategori) {
  if (kategori === 'R4') {
    return { nama: settings.pengujiR4Default, nrp: settings.pengujiR4Nrp || '' };
  }
  return { nama: settings.pengujiR2Default, nrp: settings.pengujiR2Nrp || '' };
}

function bukaFormNilai(noUjian) {
  const rec = records.find((r) => r.noUjian.toUpperCase() === noUjian.toUpperCase());
  if (!rec) {
    showToast('Peserta tidak ditemukan.');
    return;
  }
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
  document.getElementById('nilaiCatatan').value = rec.catatan || '';
  document.getElementById('penguji1Nama').value = rec.penguji1Nama || defExaminer.nama;
  document.getElementById('penguji1Nrp').value = rec.penguji1Nrp || defExaminer.nrp;

  const titleEl = document.getElementById('approvalBlockTitle');
  if (titleEl) titleEl.textContent = `✍️ Approval & Pengesahan Penguji ${rec.kategori}`;

  sigPad1.loadDataUrl(rec.ttd1 || '');

  renderRubrikChecklist(rec.golongan, !!rec.sertakanRuasJalan, rec.kesalahan || []);
  document.getElementById('formPenilaianCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
          <h4>${escapeHtml(sec.materi)}</h4>
          <small>${escapeHtml(sec.acuan)} — ${escapeHtml(sec.ringkasan)}</small>
        </div>
        ${sec.items
          .map((item) => {
            const isChecked = selectedSet.has(item.kode);
            return `
              <label class="rubrik-item ${isChecked ? 'checked' : ''}">
                <input type="checkbox" class="chk-kesalahan" value="${escapeHtml(item.kode)}" ${isChecked ? 'checked' : ''} />
                <div>
                  <span class="rubrik-code">${escapeHtml(item.kode)}</span>
                  <span>${escapeHtml(item.teks)}</span>
                </div>
              </label>`;
          })
          .join('')}
      </div>`
    )
    .join('');

  container.querySelectorAll('.chk-kesalahan').forEach((chk) => {
    chk.addEventListener('change', () => {
      chk.closest('.rubrik-item').classList.toggle('checked', chk.checked);
      updateLiveStatusBanner();
    });
  });

  updateLiveStatusBanner();
}

function getCheckedKesalahan() {
  return Array.from(document.querySelectorAll('#rubrikContainer .chk-kesalahan:checked')).map((c) => c.value);
}

function updateLiveStatusBanner() {
  const checked = getCheckedKesalahan();
  const box = document.getElementById('liveStatusBox');
  const txt = document.getElementById('liveStatusText');
  const det = document.getElementById('liveStatusDetail');

  if (checked.length === 0) {
    box.className = 'live-status-box lulus';
    txt.textContent = '✅ LULUS — 0 Kesalahan';
    det.textContent = 'Memenuhi kriteria kelulusan (tanpa pelanggaran pada setiap materi).';
  } else {
    box.className = 'live-status-box tidak';
    txt.textContent = `❌ TIDAK LULUS — ${checked.length} Kesalahan`;
    const batas = hitungBatasUjianUlang(new Date().toISOString());
    det.textContent = `Kode: ${checked.join(', ')} • Batas Ujian Ulang (14 HK): ${formatDateID(batas)}`;
  }
}

async function simpanApproval(andPrint = false) {
  if (!activeRecordNo) return;
  const idx = records.findIndex((r) => r.noUjian === activeRecordNo);
  if (idx === -1) return;

  const p1Nama = document.getElementById('penguji1Nama').value.trim();
  const p1Nrp = document.getElementById('penguji1Nrp').value.trim();

  if (!p1Nama) {
    showToast('Mohon isi nama Penguji terlebih dahulu.');
    return;
  }

  const kesalahan = getCheckedKesalahan();
  const status = kesalahan.length === 0 ? 'LULUS' : 'TIDAK LULUS';
  const nowIso = new Date().toISOString();

  const updated = {
    ...records[idx],
    kesalahan,
    status,
    sertakanRuasJalan: document.getElementById('chkRuasJalan').checked,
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

  records[idx] = updated;
  if (updated.kategori === 'R2') {
    settings.pengujiR2Default = updated.penguji1Nama;
    settings.pengujiR2Nrp = updated.penguji1Nrp;
  } else {
    settings.pengujiR4Default = updated.penguji1Nama;
    settings.pengujiR4Nrp = updated.penguji1Nrp;
  }
  if (updated.penguji2Nama) {
    settings.lastPenguji2Nama = updated.penguji2Nama;
    settings.lastPenguji2Nrp = updated.penguji2Nrp;
  }

  saveLocal();
  renderAll();
  const pushRes = await syncPushRecord(updated, andPrint);
  showToast(
    pushRes && pushRes.printInfo
      ? `Hasil ${updated.noUjian} (${status}) tersimpan & siap dicetak di sheet ${pushRes.printInfo.sheetName}!`
      : `Hasil ${updated.noUjian} (${status}) telah di-approve & disimpan!`
  );

  if (andPrint) {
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
  const batasUlang = !isLulus ? hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar) : null;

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
        <td style="width:7%; text-align:center;">${i + 1}</td>
        <td>${escapeHtml(m.nama)}</td>
        <td style="width:22%; text-align:center; font-weight:700; color:${m.fail ? '#991b1b' : '#15803d'};">${m.fail ? 'TIDAK LULUS' : 'LULUS'}</td>
      </tr>`
    )
    .join('');

  const detailErrors = isLulus
    ? `<div class="a5-note" style="font-style:italic; text-align:center;">Nihil — Peserta tidak melakukan kesalahan pada seluruh materi ujian praktik ${isR2 ? 'R2' : 'R4'}.</div>`
    : `<table class="a5-table">
        <thead>
          <tr>
            <th style="width:14%; text-align:center;">Kode</th>
            <th>Rincian Kesalahan yang Dilanggar</th>
          </tr>
        </thead>
        <tbody>
          ${kesalahanObjs
            .map(
              (k) => `<tr><td style="text-align:center;"><strong>${escapeHtml(k.kode)}</strong></td><td>${escapeHtml(k.teks)}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>`;

  const tindakLanjut = isLulus
    ? `<strong>Keterangan:</strong> Peserta dinyatakan <strong>LULUS</strong> Uji Praktik ${escapeHtml(info.nama)} (${isR2 ? 'R2' : 'R4'}) dan berhak melanjutkan ke tahapan penerbitan/pencetakan SIM sesuai ketentuan Perpol No. 5/2021 jo. Perpol No. 2/2023.`
    : `<strong>Kesempatan Ujian Ulang:</strong> Sesuai Pasal 19 ayat (4) Perpol No. 5/2021 &amp; Kep/105/VIII/2023 Huruf M, peserta diberi kesempatan ujian ulang maks. <strong>2 (dua) kali</strong> dalam <strong>14 hari kerja</strong> (batas s.d. <strong>${escapeHtml(formatDateID(batasUlang))}</strong>).`;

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

        <table class="a5-meta">
          <tr>
            <td style="width:24%;"><strong>No. Ujian</strong></td>
            <td style="width:28%;">: ${escapeHtml(rec.noUjian)}</td>
            <td style="width:22%;"><strong>Golongan SIM</strong></td>
            <td>: ${escapeHtml(info.nama)} (${rec.kategori})</td>
          </tr>
          <tr>
            <td><strong>Nama Pemohon</strong></td>
            <td>: ${escapeHtml(rec.nama)}</td>
            <td><strong>Tahap Ujian</strong></td>
            <td>: ${escapeHtml(rec.permohonan)}</td>
          </tr>
          <tr>
            <td><strong>Tanggal / Jam</strong></td>
            <td>: ${formatDateTimeID(rec.waktuApprove || rec.waktuDaftar)}</td>
            <td><strong>Kode Verifikasi</strong></td>
            <td>: ${escapeHtml(rec.kodeVerifikasi || '-')}</td>
          </tr>
        </table>

        <div class="a5-status-box ${isLulus ? 'lulus' : 'tidak'}">
          HASIL UJIAN PRAKTIK ${isR2 ? 'R2' : 'R4'}: ${escapeHtml(rec.status)}
        </div>

        <table class="a5-table">
          <thead>
            <tr>
              <th style="text-align:center;">No</th>
              <th>${isR2 ? 'Materi Uji Sirkuit Roda 2 (R2)' : 'Materi Uji Lapangan Roda 4 (R4)'}</th>
              <th style="text-align:center;">Status</th>
            </tr>
          </thead>
          <tbody>${materiRows}</tbody>
        </table>

        ${detailErrors}

        ${rec.catatan ? `<div class="a5-note"><strong>Catatan Penguji:</strong> ${escapeHtml(rec.catatan)}</div>` : ''}

        <div class="a5-note" style="background:#f9fafb;">
          ${tindakLanjut}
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
  const rec = records.find((r) => r.noUjian.toUpperCase() === noUjian.toUpperCase());
  if (!rec) return;
  const kat = rec.kategori === 'R4' ? 'R4' : 'R2';
  const html = buildA5SheetHtml(rec);
  document.getElementById('printArea').innerHTML = html;
  document.getElementById('a5PreviewContent').innerHTML = html;
  document.getElementById('a5ModalTitle').textContent = `📄 Pratinjau Hasil ${kat} (Kertas A5 • 148 × 210 mm)`;

  const fallbackLinks = GSHEET_PRINT_URLS[kat];
  const pdfBtn = document.getElementById('btnPrintGsheetPdf');
  const tabBtn = document.getElementById('btnOpenGsheetTab');
  pdfBtn.href = (preloadedPrintInfo && preloadedPrintInfo.pdfPrintUrl) || fallbackLinks.pdfPrintUrl;
  tabBtn.href = (preloadedPrintInfo && preloadedPrintInfo.sheetTabUrl) || fallbackLinks.sheetTabUrl;
  tabBtn.textContent = `✏️ Buka Sheet Cetak_${kat}`;

  document.getElementById('a5Modal').classList.add('open');

  // Pastikan sheet Cetak_A5_R2 / Cetak_A5_R4 di Google Sheets terisi data peserta ini jika dipanggil dari tabel
  if (!preloadedPrintInfo && settings.gasUrl) {
    const res = await syncPushRecord(rec, true);
    if (res && res.printInfo) {
      pdfBtn.href = res.printInfo.pdfPrintUrl;
      tabBtn.href = res.printInfo.sheetTabUrl;
    }
  }
}

// -------------------- WHATSAPP SHARE --------------------
function shareWhatsApp(noUjian) {
  const rec = records.find((r) => r.noUjian.toUpperCase() === noUjian.toUpperCase());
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
    const batas = formatDateID(hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar));
    msg += `\n*Kesalahan yang dilanggar:*\n${kesalahanList}\n`;
    msg += `\nKesempatan ujian ulang maks. 2x dalam 14 hari kerja (batas s.d. ${batas}).\n`;
  } else if (rec.status === 'LULUS') {
    msg += `\nSelamat! Anda lulus tanpa kesalahan. Silakan menuju tahap pencetakan SIM.\n`;
  }
  if (rec.catatan) msg += `Catatan Penguji: ${rec.catatan}\n`;
  msg += `\nCek hasil digital: ${cekUrl}`;

  let phone = String(rec.hp || '').replace(/[^0-9]/g, '');
  if (phone.startsWith('0')) phone = '62' + phone.slice(1);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  window.open(waUrl, '_blank');
}

// -------------------- TAB 4: HASIL UJIAN PRAKTIK --------------------
function renderTvBoard() {
  const tbody = document.getElementById('tvTableBody');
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
          : '<span class="badge badge-menunggu" style="font-size:0.9rem; padding:6px 14px;">⏳ SEDANG / MENUNGGU UJI</span>';
      const ket =
        r.status === 'LULUS'
          ? 'Silakan menuju loket pencetakan SIM'
          : r.status === 'TIDAK LULUS'
          ? `${r.kesalahan.length} kesalahan • Ambil lembar A5 / cek QR`
          : 'Harap bersiap di ruang tunggu lapangan uji';
      return `
        <tr>
          <td><strong style="color:#facc15;">${escapeHtml(r.noUjian)}</strong></td>
          <td><strong>${escapeHtml(r.nama)}</strong></td>
          <td>${escapeHtml(info.nama)} (${r.kategori})</td>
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
  const todayStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD local

  return records.filter((r) => {
    if (r.status === 'MENUNGGU') return false;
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
  const total = records.length;
  const lulus = records.filter((r) => r.status === 'LULUS').length;
  const tidak = records.filter((r) => r.status === 'TIDAK LULUS').length;
  const menunggu = records.filter((r) => r.status === 'MENUNGGU').length;

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statLulus').textContent = lulus;
  document.getElementById('statTidak').textContent = tidak;
  document.getElementById('statMenunggu').textContent = menunggu;
  updateBatchCountBadge();

  const freq = {};
  for (const r of records) {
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
  tbody.innerHTML = records.length === 0
    ? `<tr><td colspan="7" style="text-align:center; color:var(--muted); padding:20px;">Belum ada data.</td></tr>`
    : records
        .map((r) => {
          const info = getGolonganInfo(r.golongan);
          const stBadge =
            r.status === 'LULUS'
              ? '<span class="badge badge-lulus">LULUS</span>'
              : r.status === 'TIDAK LULUS'
              ? '<span class="badge badge-tidak">TIDAK LULUS</span>'
              : '<span class="badge badge-menunggu">MENUNGGU</span>';
          return `
            <tr>
              <td><strong>${escapeHtml(r.noUjian)}</strong></td>
              <td>${escapeHtml(r.nama)}</td>
              <td>${escapeHtml(info.nama)} (${r.kategori})</td>
              <td>${stBadge}</td>
              <td>${(r.kesalahan || []).length}</td>
              <td style="font-size:0.8rem;">${escapeHtml(r.penguji1Nama || '-')}</td>
              <td>
                <div class="btn-group">
                  <button class="btn btn-outline btn-sm" onclick="openCekHasil('${escapeHtml(r.noUjian)}')">👁️ Detail</button>
                  ${r.status !== 'MENUNGGU' ? `<button class="btn btn-primary btn-sm" onclick="cetakA5('${escapeHtml(r.noUjian)}')">🖨️ A5</button>` : ''}
                </div>
              </td>
            </tr>`;
        })
        .join('');
}

function exportCsv() {
  const headers = [
    'No_Ujian', 'Nama_Pemohon', 'Golongan_SIM', 'Kategori_R2_R4', 'Jenis_Permohonan',
    'No_WA', 'Waktu_Daftar', 'Status_Hasil', 'Jumlah_Kesalahan', 'Kode_Kesalahan',
    'Rincian_Kesalahan', 'Catatan_Penguji', 'Penguji_I', 'NRP_Penguji_I',
    'Penguji_II', 'NRP_Penguji_II', 'Waktu_Approve', 'Batas_Ujian_Ulang_14HK', 'Kode_Verifikasi'
  ];

  const rows = records.map((r) => {
    const rincian = (r.kesalahan || [])
      .map((k) => {
        const obj = findKesalahanByKode(k);
        return obj ? `[${k}] ${obj.teks}` : k;
      })
      .join('; ');
    const batas = r.status === 'TIDAK LULUS'
      ? formatDateID(hitungBatasUjianUlang(r.waktuApprove || r.waktuDaftar))
      : '';
    return [
      r.noUjian, r.nama, r.golongan, r.kategori, r.permohonan,
      r.hp || '', r.waktuDaftar, r.status, (r.kesalahan || []).length,
      (r.kesalahan || []).join(', '), rincian, r.catatan || '',
      r.penguji1Nama || '', r.penguji1Nrp || '',
      r.penguji2Nama || '', r.penguji2Nrp || '',
      r.waktuApprove || '', batas, r.kodeVerifikasi || ''
    ];
  });

  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Rekap_SIMPRO_Uji_Praktik_SIM_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  showToast('File CSV berhasil diunduh!');
}

function renderAll() {
  document.getElementById('headerSatpasName').textContent = settings.namaSatpas;
  renderAntrean();
  renderTvBoard();
  renderRekap();
}

// -------------------- INIT --------------------
document.addEventListener('DOMContentLoaded', () => {
  loadLocal();
  populateGolonganSelect();
  document.getElementById('regNoUjian').value = generateAutoNoUjian();

  // Populate Settings form
  document.getElementById('setKop1').value = settings.kopBaris1;
  document.getElementById('setNamaSatpas').value = settings.namaSatpas;
  document.getElementById('setAlamatSatpas').value = settings.alamatSatpas;
  document.getElementById('setJudulA5').value = settings.judulA5;
  document.getElementById('setPengujiR2Default').value = settings.pengujiR2Default;
  document.getElementById('setPengujiR4Default').value = settings.pengujiR4Default;
  document.getElementById('setPin').value = settings.pin;
  document.getElementById('setGasUrl').value = settings.gasUrl;

  // Signature Pad
  sigPad1 = initSignaturePad('sigCanvas1');
  document.getElementById('btnClearSig1').addEventListener('click', () => sigPad1.clear());

  // Tab navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Pop-up Pemohon buttons
  document.getElementById('btnPopupDaftar').addEventListener('click', () => {
    document.getElementById('pemohonPopup').classList.remove('open');
    switchTab('pemohon');
  });
  document.getElementById('btnPopupCekHasil').addEventListener('click', () => {
    document.getElementById('pemohonPopup').classList.remove('open');
    switchTab('cek-hasil');
  });

  // Pop-up Penguji form
  document.getElementById('formPopupPinPenguji').addEventListener('submit', (e) => {
    e.preventDefault();
    const pin = document.getElementById('popupPinInput').value.trim();
    if (pin === settings.pin) {
      document.getElementById('popupPinInput').value = '';
      unlockPengujiUI();
      showToast('Mode Penilaian Penguji aktif.');
    } else {
      showToast('PIN salah! Cek PIN di menu Rekap & Pengaturan.');
    }
  });
  document.getElementById('btnClosePengujiPopup').addEventListener('click', () => {
    document.getElementById('pengujiPopup').classList.remove('open');
    switchTab('monitor');
  });

  // Kategori filter pills
  document.querySelectorAll('#kategoriFilterPills .filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => setKategoriFilter(btn.dataset.kat));
  });

  // Pemohon events
  document.getElementById('regGolongan').addEventListener('change', updateGuidePreview);
  document.getElementById('btnAutoNo').addEventListener('click', () => {
    document.getElementById('regNoUjian').value = generateAutoNoUjian();
  });
  document.getElementById('formDaftar').addEventListener('submit', handleDaftarSubmit);

  // Cek Hasil events
  document.getElementById('formCekHasil').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (settings.gasUrl) await syncPullAll(true);
    renderCekHasil(document.getElementById('cekNoInput').value);
  });

  // Penguji PIN & actions
  document.getElementById('formPinPenguji').addEventListener('submit', (e) => {
    e.preventDefault();
    const pin = document.getElementById('pinInput').value.trim();
    if (pin === settings.pin) {
      document.getElementById('pinInput').value = '';
      unlockPengujiUI();
      showToast('Mode Penilaian Penguji aktif.');
    } else {
      showToast('PIN salah! Cek PIN di menu Rekap & Pengaturan.');
    }
  });

  document.getElementById('btnLockPenguji').addEventListener('click', () => {
    pengujiUnlocked = false;
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
    document.getElementById('pengujiLoginCard').style.display = 'block';
    document.getElementById('pengujiWorkspace').style.display = 'none';
    document.getElementById('formPenilaianCard').style.display = 'none';
  });

  document.getElementById('pengujiCariNo').addEventListener('input', renderAntrean);
  document.getElementById('btnCariPeserta').addEventListener('click', () => {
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

  document.getElementById('chkRuasJalan').addEventListener('change', (e) => {
    if (!activeRecordNo) return;
    const rec = records.find((r) => r.noUjian === activeRecordNo);
    if (!rec) return;
    const currentChecked = getCheckedKesalahan();
    renderRubrikChecklist(rec.golongan, e.target.checked, currentChecked);
  });

  document.getElementById('btnApproveSimpan').addEventListener('click', () => simpanApproval(false));
  document.getElementById('btnApproveCetak').addEventListener('click', () => simpanApproval(true));
  document.getElementById('btnBatalNilai').addEventListener('click', () => {
    document.getElementById('formPenilaianCard').style.display = 'none';
    activeRecordNo = null;
  });
  document.getElementById('btnRefreshSync').addEventListener('click', () => syncPullAll(false));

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
    const tvActive = document.getElementById('tab-monitor').classList.contains('active');
    const pengujiActive = document.getElementById('tab-penguji').classList.contains('active') && !activeRecordNo;
    if ((tvActive || pengujiActive) && settings.gasUrl) syncPullAll(true);
  }, 15000);

  document.getElementById('btnFullscreenTv').addEventListener('click', () => {
    const board = document.querySelector('.tv-board');
    if (!document.fullscreenElement) board.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  // Settings & Rekap
  document.getElementById('formSettings').addEventListener('submit', (e) => {
    e.preventDefault();
    settings.kopBaris1 = document.getElementById('setKop1').value.trim();
    settings.namaSatpas = document.getElementById('setNamaSatpas').value.trim() || DEFAULT_SETTINGS.namaSatpas;
    settings.alamatSatpas = document.getElementById('setAlamatSatpas').value.trim() || DEFAULT_SETTINGS.alamatSatpas;
    settings.judulA5 = document.getElementById('setJudulA5').value.trim() || DEFAULT_SETTINGS.judulA5;
    settings.pengujiR2Default = document.getElementById('setPengujiR2Default').value.trim() || DEFAULT_SETTINGS.pengujiR2Default;
    settings.pengujiR4Default = document.getElementById('setPengujiR4Default').value.trim() || DEFAULT_SETTINGS.pengujiR4Default;
    settings.pin = document.getElementById('setPin').value.trim() || '1234';
    settings.gasUrl = document.getElementById('setGasUrl').value.trim();
    saveLocal();
    renderAll();
    if (settings.gasUrl) syncPullAll(false);
    else updateSyncIndicator('offline');
    showToast('Pengaturan & Template Cetak A5 berhasil disimpan!');
  });

  document.getElementById('btnTestGas').addEventListener('click', () => {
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

  document.getElementById('btnExportCsv').addEventListener('click', exportCsv);
  document.getElementById('btnSeedDemo').addEventListener('click', () => {
    records = createDemoRecords();
    saveLocal();
    renderAll();
    showToast('Data contoh dimuat.');
  });
  document.getElementById('btnResetData').addEventListener('click', () => {
    if (confirm('Kosongkan semua data ujian di penyimpanan lokal perangkat ini?')) {
      records = [];
      saveLocal();
      renderAll();
      showToast('Data lokal dikosongkan.');
    }
  });

  // A5 Preview Modal controls
  document.getElementById('btnCloseA5Modal').addEventListener('click', () => {
    document.getElementById('a5Modal').classList.remove('open');
  });
  document.getElementById('a5Modal').addEventListener('click', (e) => {
    if (e.target.id === 'a5Modal') document.getElementById('a5Modal').classList.remove('open');
  });
  document.getElementById('btnPrintFromModal').addEventListener('click', () => {
    window.print();
  });

  // PWA Service Worker & Install button
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (activeMode === 'pemohon') return;
    deferredInstallPrompt = e;
    const btn = document.getElementById('btnInstallPwa');
    btn.style.display = 'inline-flex';
    btn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      btn.style.display = 'none';
    });
  });

  renderAll();
  applyModeAndPopups();
  if (settings.gasUrl) syncPullAll(true);
});
