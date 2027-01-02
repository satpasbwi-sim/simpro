/* =====================================================================
   Pembuat lembar hasil A5 — dipakai bersama oleh app.js dan cetak-massal.html
   agar isi lembar cetak satuan dan massal selalu sama.
   Membutuhkan rubrik.js, qr.js, dan variabel `settings` milik halaman pemanggil.
   ===================================================================== */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

function getTahap2Status(rec) {
  if (!rec || rec.status !== 'LULUS') return '';
  return rec.statusTahap2 || 'MENUNGGU';
}

/** Nomor asal tanpa akhiran ujian ulang / Tahap II, sama dengan nomorAsal_ di server. */
function nomorAsal(no) {
  let s = String(no || '').trim().toUpperCase();
  while (/.-(T2(U\d+)?|U\d+)$/.test(s)) s = s.replace(/-(T2(U\d+)?|U\d+)$/, '');
  return s;
}

/** Tahap II peserta ini memakai nomor lain (mis. 123-T2). Diisi server; null bila tidak ada. */
function getLanjutanTahap2(rec) {
  return getTahap2Status(rec) === 'MENUNGGU' && !rec.waktuApproveTahap2 ? rec.lanjutanTahap2 || null : null;
}

/** Hasil Tahap II untuk ditampilkan, termasuk dari nomor lanjutan. Penilaian tetap memakai getTahap2Status. */
function getHasilTahap2(rec) {
  const l = getLanjutanTahap2(rec);
  return l
    ? { status: l.status, jumlahSalah: l.jumlahKesalahan, waktu: l.waktuApprove, no: l.noUjian }
    : { status: getTahap2Status(rec), jumlahSalah: (rec.kesalahanTahap2 || []).length, waktu: rec.waktuApproveTahap2, no: '' };
}

function buildCekUrl(noUjian) {
  let dir = 'https://satpasbwi-sim.github.io/simpro/';
  if (window.location.origin && window.location.origin !== 'null') {
    const cleanPath = window.location.pathname
      .replace(/[^/]*$/, '')
      .replace(/\/(r2|r4|admin)\/$/, '/');
    dir = `${window.location.origin}${cleanPath}`;
  }
  return `${dir}index.html?mode=pemohon&cek=${encodeURIComponent(noUjian)}`;
}

/**
 * Status per materi Tahap I, disusun langsung dari rubrik golongan SIM peserta,
 * sehingga setiap kode kesalahan pasti tercermin pada salah satu baris materi.
 */
function getMateriChecksTahap1(rec) {
  const codes = new Set(rec.kesalahan || []);
  const denganRuasJalan = !!rec.sertakanRuasJalan || [...codes].some((c) => c.startsWith('RJ-'));
  return getRubrikByGolongan(rec.golongan, denganRuasJalan).map((sec) => ({
    nama: sec.labelA5 || sec.materi.replace(/^\d+\.\s*/, ''),
    fail: sec.items.some((it) => codes.has(it.kode))
  }));
}

/**
 * Daftar lembar yang siap dicetak massal: [{ rec, tahap, status, waktu }].
 * tahap: '1' | '2' | 'SEMUA'. Peserta yang mendaftar langsung Tahap II tidak punya
 * penilaian Tahap I (waktuApprove kosong), jadi lembar Tahap I-nya tidak dibuat.
 */
function getA5PrintJobs(list, { tahap = '1', kategori = '', status = '', tanggal = '' } = {}) {
  const jobs = [];
  for (const rec of list) {
    if (kategori && rec.kategori !== kategori) continue;
    if (tahap !== '2' && rec.waktuApprove) {
      jobs.push({ rec, tahap: 1, status: rec.status, waktu: rec.waktuApprove });
    }
    if (tahap !== '1' && rec.waktuApproveTahap2) {
      jobs.push({ rec, tahap: 2, status: getTahap2Status(rec), waktu: rec.waktuApproveTahap2 });
    }
  }
  return jobs.filter(
    (j) =>
      (j.status === 'LULUS' || j.status === 'TIDAK LULUS') &&
      (!status || j.status === status) &&
      (!tanggal || getWibDateKeyFromIso(j.waktu) === tanggal)
  );
}

function buildA5SheetHtml(rec, tahap = 1) {
  const isT2 = Number(tahap) === 2;
  const info = getGolonganInfo(rec.golongan);
  const isR2 = rec.kategori === 'R2';
  const cekUrl = buildCekUrl(rec.noUjian);
  const effStatus = isT2 ? getTahap2Status(rec) : rec.status;
  const isLulus = effStatus === 'LULUS';
  const errCodes = isT2 ? (rec.kesalahanTahap2 || []) : (rec.kesalahan || []);
  const codeSet = new Set(errCodes);
  const kesalahanObjs = errCodes.map((k) => findKesalahanByKode(k)).filter(Boolean);
  const approveIso = isT2 ? (rec.waktuApproveTahap2 || rec.waktuApprove || rec.waktuDaftar) : (rec.waktuApprove || rec.waktuDaftar);
  const batasUlang = !isLulus
    ? (isT2
        ? (rec.batasUjianUlangTahap2 || hitungBatasUjianUlang(approveIso))
        : (rec.batasUjianUlang || hitungBatasUjianUlang(approveIso)))
    : null;

  const materiChecks = isT2
    ? (RUBRIK_KESALAHAN.RUAS_JALAN[0]?.items || []).map((it) => ({
        nama: it.teks,
        fail: codeSet.has(it.kode)
      }))
    : getMateriChecksTahap1(rec);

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
    ? `<div class="a5-note" style="font-style:italic; text-align:center;">Nihil — Peserta tidak melakukan kesalahan pada seluruh materi ${isT2 ? 'Ujian Praktik Tahap II (Ruas Jalan Tertentu)' : `ujian praktik Tahap I ${isR2 ? 'R2' : 'R4'}`}.</div>`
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

  const tindakLanjut = isT2
    ? (isLulus
        ? `<strong>Keterangan:</strong> Peserta dinyatakan <strong>LULUS Uji Praktik Tahap I &amp; Tahap II (Ruas Jalan Tertentu)</strong> ${escapeHtml(info.nama)} (${isR2 ? 'R2' : 'R4'}) dan berhak melanjutkan ke loket Pencetakan &amp; Penyerahan SIM sesuai Perpol No. 5/2021 jo. Perpol No. 2/2023.`
        : `<strong>Kesempatan Ujian Ulang Tahap II:</strong> Sesuai Pasal 19 ayat (4) Perpol No. 5/2021 &amp; Kep/105/VIII/2023 Huruf M, peserta diberi kesempatan ujian ulang maks. <strong>2 (dua) kali</strong> dalam <strong>14 hari kerja</strong> (batas s.d. <strong>${escapeHtml(formatDateID(batasUlang))}</strong>).`)
    : (isLulus
        ? `<strong>Keterangan:</strong> Peserta dinyatakan <strong>LULUS Uji Praktik Tahap I (Lapangan)</strong> ${escapeHtml(info.nama)} (${isR2 ? 'R2' : 'R4'}) dan berhak mengikuti <strong>Ujian Praktik Tahap II (Ruas Jalan Tertentu)</strong> sesuai Kep/105/VIII/2023.`
        : `<strong>Kesempatan Ujian Ulang:</strong> Sesuai Pasal 19 ayat (4) Perpol No. 5/2021 &amp; Kep/105/VIII/2023 Huruf M, peserta diberi kesempatan ujian ulang maks. <strong>2 (dua) kali</strong> dalam <strong>14 hari kerja</strong> (batas s.d. <strong>${escapeHtml(formatDateID(batasUlang))}</strong>).`);

  const reprintFootnote = isPreviousDayRecord({ waktuApprove: approveIso })
    ? `<div style="margin-top:1.5mm; font-size:7.2pt; color:#333;"><em>* Dicetak ulang pada ${escapeHtml(formatDateTimeID(new Date().toISOString()))} sesuai arsip hasil uji praktik sah tanggal ${escapeHtml(formatDateID(approveIso))}.</em></div>`
    : '';

  const noteText = isT2 ? rec.catatanTahap2 : rec.catatan;
  const sigName = isT2
    ? (rec.pengujiTahap2Nama || rec.penguji1Nama || (isR2 ? settings.pengujiR2Default : settings.pengujiR4Default))
    : (rec.penguji1Nama || (isR2 ? settings.pengujiR2Default : settings.pengujiR4Default));
  const sigNrp = isT2 ? (rec.pengujiTahap2Nrp || '') : (rec.penguji1Nrp || '');

  return `
    <div class="a5-sheet${isT2 || errCodes.length > 3 ? ' a5-compact' : ''}">
      <div>
        <div class="a5-kop">
          ${settings.kopBaris1 ? `<div class="kop-line1">${escapeHtml(settings.kopBaris1)}</div>` : ''}
          <div class="kop-line2">${escapeHtml(settings.namaSatpas)}</div>
          <div class="kop-line3">${escapeHtml(settings.alamatSatpas)}</div>
        </div>

        <div class="a5-title">
          <h2>${escapeHtml(settings.judulA5 || 'LEMBAR HASIL UJIAN PRAKTIK SIM')} — ${isT2 ? 'TAHAP II (RUAS JALAN TERTENTU)' : (isR2 ? 'TAHAP I RODA 2 (R2)' : 'TAHAP I RODA 4 (R4)')}</h2>
          <small>Dasar: Perpol No. 5/2021 jo. Perpol No. 2/2023 &amp; Kep Kakorlantas Polri No. Kep/105/VIII/2023${isT2 ? ' Huruf K &amp; L' : ''}</small>
        </div>

        <div class="a5-meta-grid">
          <div class="a5-meta-item"><span class="a5-meta-lbl">No. Ujian</span><span class="a5-meta-val">: ${escapeHtml(rec.noUjian)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Golongan SIM</span><span class="a5-meta-val">: ${escapeHtml(info.nama)} (${escapeHtml(rec.kategori)})</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Nama Pemohon</span><span class="a5-meta-val">: ${escapeHtml(rec.nama)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">${isT2 ? 'Hasil Tahap I' : 'Tahap Ujian'}</span><span class="a5-meta-val">: ${escapeHtml(isT2 ? rec.status : rec.permohonan)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Tanggal / Jam</span><span class="a5-meta-val">: ${formatDateTimeID(approveIso)}</span></div>
          <div class="a5-meta-item"><span class="a5-meta-lbl">Kode Verifikasi</span><span class="a5-meta-val">: ${escapeHtml(rec.kodeVerifikasi || '-')}</span></div>
        </div>

        <div class="a5-status-box ${isLulus ? 'lulus' : 'tidak'}">
          ${isT2 ? `HASIL UJIAN PRAKTIK TAHAP&nbsp;II (RUAS JALAN): ${escapeHtml(effStatus).replace(/ /g, '&nbsp;')}` : `HASIL UJIAN PRAKTIK ${isR2 ? 'R2' : 'R4'}: ${escapeHtml(effStatus).replace(/ /g, '&nbsp;')}`}
        </div>

        <table class="a5-table">
          <thead>
            <tr>
              <th class="col-no">No</th>
              <th>${isT2 ? 'Materi Uji Tahap II — Ruas Jalan Tertentu (11 Indikator)' : (isR2 ? 'Materi Uji Sirkuit Roda 2 (R2)' : 'Materi Uji Lapangan Roda 4 (R4)')}</th>
              <th class="col-status">Status</th>
            </tr>
          </thead>
          <tbody>${materiRows}</tbody>
        </table>

        ${detailErrors}

        ${noteText ? `<div class="a5-note"><strong>Catatan Penguji:</strong> ${escapeHtml(noteText)}</div>` : ''}

        <div class="a5-note" style="background:#f9fafb;">
          ${tindakLanjut}
          ${reprintFootnote}
        </div>
      </div>

      <div class="a5-footer-grid">
        <div class="a5-sig-col" style="flex:1.4;">
          <div>Disetujui / Penguji ${isT2 ? 'Tahap II' : (isR2 ? 'R2' : 'R4')},</div>
          ${rec.ttd1 && !isT2 ? `<img class="a5-sig-img" src="${rec.ttd1}" alt="TTD Penguji" />` : '<div class="a5-sig-space"></div>'}
          <div style="font-weight:700; text-decoration:underline;">${escapeHtml(sigName)}</div>
          <div>${sigNrp ? 'NRP ' + escapeHtml(sigNrp) : ''}</div>
        </div>

        <div class="a5-qr-col">
          ${generateQRSvg(cekUrl, 96)}
          <div><strong>QR Cek Hasil</strong><br/>${escapeHtml(rec.noUjian)}</div>
        </div>
      </div>
    </div>
  `;
}
