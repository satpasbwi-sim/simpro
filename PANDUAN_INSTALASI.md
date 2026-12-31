# Panduan Instalasi & Penggunaan SIMPRO (Sistem Penilaian Praktik SIM Online)

**SIMPRO** (*Sistem Penilaian Praktik SIM Online*) — **Satpas Polresta Banyuwangi - Pokja Praktik SIM** adalah Progressive Web App (PWA) untuk digitalisasi alur **Pendaftaran Peserta -> Uji Praktik Tahap I (Lapangan R2 & R4) -> Uji Praktik Tahap II (Ruas Jalan Tertentu, 11 Indikator) -> Penilaian & Penguncian Penguji -> Cetak A5 (Tahap I & Tahap II, termasuk Cetak Ulang Arsip Lintas Hari) -> Cek Hasil Mandiri (Digital Pass + Stepper 4 Tahap) -> Sinkronisasi Google Sheets**.

## 1. Link Live Aplikasi (GitHub Pages HTTPS — v34)
- **Poster / Tampilan QR Code Pemohon:** `https://satpasbwi-sim.github.io/simpro/qr-pemohon.html`
- **Portal Pemohon (Tema Kuning • Daftar & Cek Hasil):** `https://satpasbwi-sim.github.io/simpro/index.html?mode=pemohon`
- **PWA SIMPRO R2 (Aiptu Bakhrul Ilmi, S.H. — Terisolasi `/r2/`):** `https://satpasbwi-sim.github.io/simpro/r2/` *(link lama `penguji-r2.html` otomatis mengarah ke sini)*
- **PWA SIMPRO R4 (Aipda Sri Hadi Utomo, S.H. — Terisolasi `/r4/`):** `https://satpasbwi-sim.github.io/simpro/r4/` *(link lama `penguji-r4.html` otomatis mengarah ke sini)*
- **Portal Admin & Pusat Cetak A5:** `https://satpasbwi-sim.github.io/simpro/index.html`
- **Cetak Massal A5:** `https://satpasbwi-sim.github.io/simpro/cetak-massal.html`

## 2. Google Sheets & Pusat Cetak A5 (12 Tab Terintegrasi)
- **Database Utama:** [SIMPRO - Database Uji Praktik SIM](https://docs.google.com/spreadsheets/d/13kgN-0Lpx7nFebMnmXuQMTZJ-DLR7xFBedQtUSJsFCE/edit)
  - `Data Uji Praktik`: Kolom `A–S` (Tahap I) + Kolom `T–AA` (Tahap II Ruas Jalan Tertentu)
  - `Cetak A5 R2` (`gid=83680773`) & `Cetak A5 R4` (`gid=385669909`): Cetak lembar hasil **Tahap I (Lapangan)**
  - `Cetak A5 Tahap II R2` (`gid=908614975`) & `Cetak A5 Tahap II R4` (`gid=708281921`): Cetak lembar hasil **Tahap II (Ruas Jalan Tertentu)**
  - `Daftar Hari Ini`, `Dashboard Rekap` (Tahap I & Tahap II), `Master Rubrik Kesalahan`, `Master Golongan SIM`, `Log Perubahan`, `Hari Libur`, `Cetak Massal A5`.

## 3. Cara Instalasi Terpisah SIMPRO R2 & SIMPRO R4 di 1 HP Android
Karena `/simpro/r2/` dan `/simpro/r4/` memiliki `id`, `scope`, `manifest.json`, dan Service Worker masing-masing, keduanya dapat terinstall berdampingan di 1 HP:
1. Jika sebelumnya sudah terinstall versi lama (`penguji-r2.html`), **uninstall dulu** aplikasi lama tersebut.
2. Buka `https://satpasbwi-sim.github.io/simpro/r2/` di Chrome → tekan **+ Install Aplikasi** (ikon R2 biru).
3. Buka `https://satpasbwi-sim.github.io/simpro/r4/` di Chrome → tekan **+ Install Aplikasi** (ikon R4 ungu).

## 4. Cetak Ulang Arsip Lintas Hari (Mode Admin)
Tampilan antrean harian PWA direset otomatis pukul **00.00 WIB & 16.00 WIB**, namun seluruh arsip tetap tersimpan permanen di Google Sheets:
1. Login PIN Petugas di `index.html` (Mode Admin) → buka tab **Cek Hasil Peserta**.
2. Ketik **No. Ujian** atau **Nama Pemohon** (dari hari/tanggal mana pun) → sistem mencari ke seluruh riwayat Google Sheets.
3. Cocokkan e-KTP pemohon lalu klik **🖨️ Cetak Ulang A5 Tahap I** atau **🖨️ Cetak Ulang A5 Tahap II**.

## 5. Cara Menjalankan Lokal di Laptop/PC
Buka PowerShell di folder `simpro`, lalu jalankan:
```powershell
python -m http.server 8080
# atau
npx serve . -l 8080
```
Buka browser Chrome/Edge ke `http://localhost:8080`.
