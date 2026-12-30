/* =====================================================================
   E-UPRAK SIM — Aplikasi PWA Uji Praktik SIM Digital (R2 & R4)
   Berbasis Perpol 5/2021 jo. Perpol 2/2023 & Kep Kakorlantas 105/VIII/2023
   ===================================================================== */

const STORAGE_KEY = 'e_uprak_records_v1';
const SETTINGS_KEY = 'e_uprak_settings_v1';

const DEFAULT_SETTINGS = {
  namaSatpas: 'SATPAS POLRESTA BANYUWANGI — UNIT UJI PRAKTIK SIM',
  alamatSatpas: 'Pelayanan Penerbitan SIM • Kep Kakorlantas Polri No. Kep/105/VIII/2023',
  pin: '1234',
  gasUrl: 'https://script.google.com/macros/s/AKfycbx1VIrTmG13f1SU8WO-uI4Dk5sPZ1xj6YdYzRE_aCsD3gilm4JrumzeIPuxY4mtyysWVA/exec',
  lastPenguji1Nama: 'AIPDA BUDI SANTOSO',
  lastPenguji1Nrp: '85010123',
  lastPenguji2Nama: 'BRIPKA ANDI PRATAMA',
  lastPenguji2Nrp: '89040456'
};

let records = [];
let settings = { ...DEFAULT_SETTINGS };
let pengujiUnlocked = false;
let activeRecordNo = null;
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
  const base = window.location.origin && window.location.origin !== 'null'
    ? `${window.location.origin}${window.location.pathname}`
    : window.location.href.split('?')[0].split('#')[0];
  return `${base}?cek=${encodeURIComponent(noUjian)}`;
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
    if (Array.isArray(savedRecords)) {
      records = savedRecords;
    } else {
      records = createDemoRecords();
      saveLocal();
    }
  } catch (e) {
    records = [];
  }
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
      penguji1Nama: 'AIPDA BUDI SANTOSO',
      penguji1Nrp: '85010123',
      penguji2Nama: 'BRIPKA ANDI PRATAMA',
      penguji2Nrp: '89040456',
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
      penguji1Nama: 'AIPDA BUDI SANTOSO',
      penguji1Nrp: '85010123',
      penguji2Nama: 'BRIPKA ANDI PRATAMA',
      penguji2Nrp: '89040456',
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
  const dot = document.getElementById('syncDot');
  const txt = document.getElementById('syncText');
  if (state === 'online') {
    dot.classList.remove('offline');
    txt.textContent = label || 'Terhubung Google Sheets';
  } else {
    dot.classList.add('offline');
    txt.textContent = label || 'Mode Lokal (Offline Ready)';
  }
}

async function syncPushRecord(rec) {
  if (!settings.gasUrl) return false;
  try {
    const payload = {
      action: 'upsert',
      record: { ...rec, ttd1: '', ttd2: '' } // TTD base64 disimpan lokal agar ringan di Sheet
    };
    const res = await fetch(settings.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json && json.ok) {
      updateSyncIndicator('online', 'Tersinkron Google Sheets');
      return true;
    }
  } catch (err) {
    console.warn('Sync push gagal, tersimpan lokal:', err);
    updateSyncIndicator('offline', 'Offline (Tersimpan Lokal)');
  }
  return false;
}

async function syncPullAll(silent = false) {
  if (!settings.gasUrl) {
    updateSyncIndicator('offline', 'Mode Lokal (Offline Ready)');
    return false;
  }
  try {
    const res = await fetch(`${settings.gasUrl}?action=list`);
    const json = await res.json();
    if (json && json.ok && Array.isArray(json.records)) {
      // Merge server records with local (keep local TTD images if same noUjian)
      const localMap = new Map(records.map((r) => [r.noUjian.toUpperCase(), r]));
      const mergedMap = new Map(localMap);
      for (const srv of json.records) {
        const key = String(srv.noUjian || '').toUpperCase();
        if (!key) continue;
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
    updateSyncIndicator('offline', 'Gagal Konek Sheets (Mode Lokal)');
    if (!silent) showToast('Tidak dapat menghubungi Google Sheets. Menggunakan data lokal.');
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

// -------------------- NAVIGATION --------------------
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
  document.getElementById('regNoUjian').value = generateAutoNoUjian();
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
          Nomor Ujian <strong>${escapeHtml(q)}</strong> tidak ditemukan. Pastikan penulisan benar atau klik sinkronisasi jika terhubung Google Sheets.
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
  const waitingCount = records.filter((r) => r.status === 'MENUNGGU').length;
  document.getElementById('badgeAntrean').textContent = waitingCount;

  const tbody = document.getElementById('tabelAntreanBody');
  const query = (document.getElementById('pengujiCariNo')?.value || '').trim().toUpperCase();
  const list = records.filter(
    (r) =>
      !query ||
      r.noUjian.toUpperCase().includes(query) ||
      r.nama.toUpperCase().includes(query)
  );

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:20px;">Belum ada data peserta yang cocok.</td></tr>`;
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

function bukaFormNilai(noUjian) {
  const rec = records.find((r) => r.noUjian.toUpperCase() === noUjian.toUpperCase());
  if (!rec) {
    showToast('Peserta tidak ditemukan.');
    return;
  }
  activeRecordNo = rec.noUjian;
  const info = getGolonganInfo(rec.golongan);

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
  document.getElementById('penguji1Nama').value = rec.penguji1Nama || settings.lastPenguji1Nama;
  document.getElementById('penguji1Nrp').value = rec.penguji1Nrp || settings.lastPenguji1Nrp;
  document.getElementById('penguji2Nama').value = rec.penguji2Nama || settings.lastPenguji2Nama;
  document.getElementById('penguji2Nrp').value = rec.penguji2Nrp || settings.lastPenguji2Nrp;

  sigPad1.loadDataUrl(rec.ttd1 || '');
  sigPad2.loadDataUrl(rec.ttd2 || '');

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
  const p2Nama = document.getElementById('penguji2Nama').value.trim();
  const p2Nrp = document.getElementById('penguji2Nrp').value.trim();

  if (!p1Nama || !p2Nama) {
    showToast('Sesuai Kep/105/VIII/2023 Huruf H, wajib mengisi nama Penguji I dan Penguji II (minimal 2 personel).');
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
    penguji1Nama: p1Nama.toUpperCase(),
    penguji1Nrp: p1Nrp,
    penguji2Nama: p2Nama.toUpperCase(),
    penguji2Nrp: p2Nrp,
    ttd1: sigPad1.toDataUrl(),
    ttd2: sigPad2.toDataUrl(),
    waktuApprove: nowIso,
    kodeVerifikasi: records[idx].kodeVerifikasi || generateVerifyCode(records[idx].noUjian)
  };

  records[idx] = updated;
  settings.lastPenguji1Nama = updated.penguji1Nama;
  settings.lastPenguji1Nrp = updated.penguji1Nrp;
  settings.lastPenguji2Nama = updated.penguji2Nama;
  settings.lastPenguji2Nrp = updated.penguji2Nrp;

  saveLocal();
  renderAll();
  syncPushRecord(updated);
  showToast(`Hasil ${updated.noUjian} (${status}) telah di-approve & disimpan!`);

  if (andPrint) {
    cetakA5(updated.noUjian);
  }
}

// -------------------- CETAK & PRATINJAU KERTAS A5 --------------------
function buildA5SheetHtml(rec) {
  const info = getGolonganInfo(rec.golongan);
  const cekUrl = buildCekUrl(rec.noUjian);
  const isLulus = rec.status === 'LULUS';
  const kesalahanObjs = (rec.kesalahan || []).map((k) => findKesalahanByKode(k)).filter(Boolean);
  const batasUlang = !isLulus ? hitungBatasUjianUlang(rec.waktuApprove || rec.waktuDaftar) : null;

  const tableRows = isLulus
    ? `<tr><td colspan="3" style="text-align:center; font-style:italic;">Nihil — Peserta tidak melakukan kesalahan pada seluruh materi ujian praktik.</td></tr>`
    : kesalahanObjs
        .map(
          (k) => `
          <tr>
            <td style="width:14%; text-align:center;"><strong>${escapeHtml(k.kode)}</strong></td>
            <td style="width:30%;">${escapeHtml(k.materi.replace(/^\d+\.\s*/, ''))}</td>
            <td>${escapeHtml(k.teks)}</td>
          </tr>`
        )
        .join('');

  const tindakLanjut = isLulus
    ? `<strong>Keterangan:</strong> Peserta dinyatakan <strong>LULUS</strong> Uji Praktik ${escapeHtml(info.nama)} dan berhak melanjutkan ke tahapan penerbitan/pencetakan SIM sesuai ketentuan Perpol No. 5 Tahun 2021 jo. Perpol No. 2 Tahun 2023.`
    : `<strong>Kesempatan Ujian Ulang:</strong> Sesuai Pasal 19 ayat (4) Perpol No. 5/2021 &amp; Kep/105/VIII/2023 Huruf M, peserta diberi kesempatan ujian ulang maks. <strong>2 (dua) kali</strong> dalam <strong>14 hari kerja</strong> (batas s.d. <strong>${escapeHtml(formatDateID(batasUlang))}</strong>).`;

  return `
    <div class="a5-sheet">
      <div>
        <div class="a5-kop">
          <div class="kop-line1">KEPOLISIAN NEGARA REPUBLIK INDONESIA</div>
          <div class="kop-line2">${escapeHtml(settings.namaSatpas)}</div>
          <div class="kop-line3">${escapeHtml(settings.alamatSatpas)}</div>
        </div>

        <div class="a5-title">
          <h2>LEMBAR HASIL PENILAIAN UJIAN PRAKTIK SIM</h2>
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
          HASIL UJIAN PRAKTIK: ${escapeHtml(rec.status)}
        </div>

        <table class="a5-table">
          <thead>
            <tr>
              <th style="text-align:center;">Kode</th>
              <th>Materi Uji</th>
              <th>Rincian Kesalahan yang Dilanggar</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>

        ${rec.catatan ? `<div class="a5-note"><strong>Catatan Penguji:</strong> ${escapeHtml(rec.catatan)}</div>` : ''}

        <div class="a5-note" style="background:#f9fafb;">
          ${tindakLanjut}
        </div>
      </div>

      <div class="a5-footer-grid">
        <div class="a5-sig-col">
          <div>Disetujui / Penguji I,</div>
          ${rec.ttd1 ? `<img class="a5-sig-img" src="${rec.ttd1}" alt="TTD Penguji 1" />` : '<div class="a5-sig-space"></div>'}
          <div style="font-weight:700; text-decoration:underline;">${escapeHtml(rec.penguji1Nama || '..........................')}</div>
          <div>${rec.penguji1Nrp ? 'NRP ' + escapeHtml(rec.penguji1Nrp) : ''}</div>
        </div>

        <div class="a5-sig-col">
          <div>Mengetahui / Penguji II,</div>
          ${rec.ttd2 ? `<img class="a5-sig-img" src="${rec.ttd2}" alt="TTD Penguji 2" />` : '<div class="a5-sig-space"></div>'}
          <div style="font-weight:700; text-decoration:underline;">${escapeHtml(rec.penguji2Nama || '..........................')}</div>
          <div>${rec.penguji2Nrp ? 'NRP ' + escapeHtml(rec.penguji2Nrp) : ''}</div>
        </div>

        <div class="a5-qr-col">
          ${generateQRSvg(cekUrl, 96)}
          <div><strong>Scan Cek Digital</strong><br/>${escapeHtml(rec.noUjian)}</div>
        </div>
      </div>
    </div>
  `;
}

function cetakA5(noUjian) {
  const rec = records.find((r) => r.noUjian.toUpperCase() === noUjian.toUpperCase());
  if (!rec) return;
  const html = buildA5SheetHtml(rec);
  document.getElementById('printArea').innerHTML = html;
  document.getElementById('a5PreviewContent').innerHTML = html;
  document.getElementById('a5Modal').classList.add('open');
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

  let msg = `*HASIL UJIAN PRAKTIK SIM — ${settings.namaSatpas}*\n`;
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

// -------------------- TAB 4: TV MONITOR --------------------
function renderTvBoard() {
  const tbody = document.getElementById('tvTableBody');
  const sorted = [...records].slice(0, 20);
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
function renderRekap() {
  const total = records.length;
  const lulus = records.filter((r) => r.status === 'LULUS').length;
  const tidak = records.filter((r) => r.status === 'TIDAK LULUS').length;
  const menunggu = records.filter((r) => r.status === 'MENUNGGU').length;

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statLulus').textContent = lulus;
  document.getElementById('statTidak').textContent = tidak;
  document.getElementById('statMenunggu').textContent = menunggu;

  // Hitung kesalahan terbanyak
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

  // Tabel lengkap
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
  a.download = `Rekap_Uji_Praktik_SIM_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  showToast('File CSV berhasil diunduh!');
}

function renderAll() {
  document.getElementById('headerSatpasName').textContent = `${settings.namaSatpas} • Kep/105/VIII/2023`;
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
  document.getElementById('setNamaSatpas').value = settings.namaSatpas;
  document.getElementById('setAlamatSatpas').value = settings.alamatSatpas;
  document.getElementById('setPin').value = settings.pin;
  document.getElementById('setGasUrl').value = settings.gasUrl;

  // Signature Pads
  sigPad1 = initSignaturePad('sigCanvas1');
  sigPad2 = initSignaturePad('sigCanvas2');
  document.getElementById('btnClearSig1').addEventListener('click', () => sigPad1.clear());
  document.getElementById('btnClearSig2').addEventListener('click', () => sigPad2.clear());

  // Tab navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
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
      pengujiUnlocked = true;
      document.getElementById('pengujiLoginCard').style.display = 'none';
      document.getElementById('pengujiWorkspace').style.display = 'block';
      document.getElementById('pinInput').value = '';
      renderAntrean();
      showToast('Mode Penguji Praktik aktif.');
    } else {
      showToast('PIN salah! Cek PIN di menu Rekap & Pengaturan.');
    }
  });

  document.getElementById('btnLockPenguji').addEventListener('click', () => {
    pengujiUnlocked = false;
    document.getElementById('pengujiLoginCard').style.display = 'block';
    document.getElementById('pengujiWorkspace').style.display = 'none';
    document.getElementById('formPenilaianCard').style.display = 'none';
  });

  document.getElementById('pengujiCariNo').addEventListener('input', renderAntrean);
  document.getElementById('btnCariPeserta').addEventListener('click', () => {
    const q = document.getElementById('pengujiCariNo').value.trim().toUpperCase();
    if (!q) return;
    const found = records.find(
      (r) => r.noUjian.toUpperCase() === q || r.nama.toUpperCase().includes(q)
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

  // TV Monitor clock & fullscreen
  setInterval(() => {
    const el = document.getElementById('tvClock');
    if (el) el.textContent = new Date().toLocaleTimeString('id-ID');
  }, 1000);

  setInterval(() => {
    const tvActive = document.getElementById('tab-monitor').classList.contains('active');
    if (tvActive && settings.gasUrl) syncPullAll(true);
  }, 15000);

  document.getElementById('btnFullscreenTv').addEventListener('click', () => {
    const board = document.querySelector('.tv-board');
    if (!document.fullscreenElement) board.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  // Settings & Rekap
  document.getElementById('formSettings').addEventListener('submit', (e) => {
    e.preventDefault();
    settings.namaSatpas = document.getElementById('setNamaSatpas').value.trim() || DEFAULT_SETTINGS.namaSatpas;
    settings.alamatSatpas = document.getElementById('setAlamatSatpas').value.trim() || DEFAULT_SETTINGS.alamatSatpas;
    settings.pin = document.getElementById('setPin').value.trim() || '1234';
    settings.gasUrl = document.getElementById('setGasUrl').value.trim();
    saveLocal();
    renderAll();
    if (settings.gasUrl) syncPullAll(false);
    else updateSyncIndicator('offline', 'Mode Lokal (Offline Ready)');
    showToast('Pengaturan berhasil disimpan!');
  });

  document.getElementById('btnTestGas').addEventListener('click', () => {
    settings.gasUrl = document.getElementById('setGasUrl').value.trim();
    if (!settings.gasUrl) {
      showToast('Masukkan URL Web App Google Apps Script terlebih dahulu.');
      return;
    }
    saveLocal();
    syncPullAll(false);
  });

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
  if (settings.gasUrl) syncPullAll(true);

  // Auto-open Cek Hasil jika datang dari QR Code (?cek=NO_UJIAN)
  const params = new URLSearchParams(window.location.search);
  const cekParam = params.get('cek');
  if (cekParam) {
    openCekHasil(cekParam);
  }
});
