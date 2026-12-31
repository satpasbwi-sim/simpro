/* Pemilih tanggal ujian berbentuk kalender (SIMPRO Admin dan Cetak Massal).
   Nilai input: 'HARI INI', 'SEMUA', atau 'YYYY-MM-DD'. */
const BULAN_KALENDER = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function isTanggalKey(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

// Ubah nilai kalender menjadi filter getA5PrintJobs ('' = semua tanggal)
function tanggalKalender(nilai) {
  if (nilai === 'SEMUA') return '';
  return isTanggalKey(nilai) ? nilai : getWibDateKeyFromIso();
}

function labelTanggalKalender(nilai) {
  if (nilai === 'SEMUA') return 'Semua Tanggal';
  const [y, m, d] = tanggalKalender(nilai).split('-').map(Number);
  return `${nilai === 'HARI INI' ? 'Hari Ini, ' : ''}${d} ${BULAN_KALENDER[m - 1].slice(0, nilai === 'HARI INI' ? 3 : 9)} ${y}`;
}

// hitung() mengembalikan { 'YYYY-MM-DD': jumlah } untuk angka kecil di tiap tanggal
function pasangKalender(input, { wadah, hitung, satuan = 'peserta', onOpen } = {}) {
  const box = document.createElement('div');
  box.className = 'kal';
  box.innerHTML = `
    <button type="button" class="kal-btn" aria-haspopup="dialog" aria-expanded="false"></button>
    <div class="kal-pop" role="dialog" aria-label="Pilih tanggal ujian" hidden></div>`;
  if (wadah) wadah.append(box);
  else input.after(box);
  const btn = box.querySelector('.kal-btn');
  const pop = box.querySelector('.kal-pop');
  let bulan = '';

  const tampilkanLabel = () => {
    btn.textContent = `📅 ${labelTanggalKalender(input.value)}`;
    btn.setAttribute('aria-label', `Tanggal ujian: ${labelTanggalKalender(input.value)}. Buka kalender`);
  };
  const gambar = () => {
    const [y, m] = bulan.split('-').map(Number);
    const today = getWibDateKeyFromIso();
    const pilih = input.value === 'SEMUA' ? '' : tanggalKalender(input.value);
    const jumlah = hitung ? hitung() : {};
    let sel = '';
    const kosong = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // mulai Senin
    for (let i = 0; i < kosong; i++) sel += '<span></span>';
    const akhir = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= akhir; d++) {
      const key = `${bulan}-${String(d).padStart(2, '0')}`;
      const n = jumlah[key] || 0;
      const cls = `kal-hari${key === pilih ? ' pilih' : ''}${key === today ? ' today' : ''}${n ? ' isi' : ''}`;
      sel += `<button type="button" class="${cls}" data-kal="${key}" ${key > today ? 'disabled' : ''}${key === pilih ? ' aria-pressed="true"' : ''} aria-label="${d} ${BULAN_KALENDER[m - 1]} ${y}, ${n} ${satuan}">${d}<small>${n || ''}</small></button>`;
    }
    pop.innerHTML = `
      <div class="kal-head">
        <button type="button" data-geser="-1" aria-label="Bulan sebelumnya">‹</button>
        <strong>${BULAN_KALENDER[m - 1]} ${y}</strong>
        <button type="button" data-geser="1" aria-label="Bulan berikutnya" ${bulan >= today.slice(0, 7) ? 'disabled' : ''}>›</button>
      </div>
      <div class="kal-grid"><b>Sen</b><b>Sel</b><b>Rab</b><b>Kam</b><b>Jum</b><b>Sab</b><b>Min</b>${sel}</div>
      <p class="kal-ket">Angka kecil = jumlah ${satuan} pada tanggal itu.</p>
      <div class="kal-kaki">
        <button type="button" data-kal="HARI INI">Hari Ini</button>
        <button type="button" data-kal="SEMUA">Semua Tanggal</button>
      </div>`;
  };
  const tutup = () => {
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };

  btn.addEventListener('click', async () => {
    if (!pop.hidden) return tutup();
    bulan = (tanggalKalender(input.value) || getWibDateKeyFromIso()).slice(0, 7);
    gambar();
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (onOpen) {
      await onOpen();
      if (!pop.hidden) gambar();
    }
  });
  pop.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    e.stopPropagation(); // isi kalender digambar ulang; jangan dianggap klik di luar
    if (el.dataset.geser) {
      const [y, m] = bulan.split('-').map(Number);
      bulan = new Date(Date.UTC(y, m - 1 + Number(el.dataset.geser), 1)).toISOString().slice(0, 7);
      gambar();
      return;
    }
    input.value = el.dataset.kal;
    tutup();
    btn.focus();
    input.dispatchEvent(new Event('change'));
  });
  document.addEventListener('click', (e) => {
    if (!pop.hidden && !box.contains(e.target)) tutup();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      e.stopPropagation();
      tutup();
      btn.focus();
    }
  });
  // Dua kalender boleh memakai input yang sama; labelnya ikut berubah bersama
  input.addEventListener('change', tampilkanLabel);
  tampilkanLabel();
}
