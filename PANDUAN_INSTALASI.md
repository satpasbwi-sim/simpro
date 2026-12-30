# Panduan Instalasi & Penggunaan SIMPRO (Sistem Penilaian Praktik SIM Online)

**SIMPRO** (*Sistem Penilaian Praktik SIM Online*) — **Satpas Polresta Banyuwangi - Pokja Praktik SIM** adalah Progressive Web App (PWA) untuk digitalisasi alur **Pendaftaran Peserta -> Uji Praktik (R2 & R4) -> Penilaian Checklist Kesalahan oleh Penguji -> Approval 2 Penguji -> Cetak A5 + QR Cek Hasil Mandiri + Hasil Ujian Praktik + Sinkronisasi Google Sheets**.

## 1. Link Live Aplikasi (GitHub Pages HTTPS)
- **Poster / Tampilan QR Code Pemohon:** `https://satpasbwi-sim.github.io/simpro/qr-pemohon.html`
- **Portal Pemohon (Pop-up Daftar & Cek Hasil):** `https://satpasbwi-sim.github.io/simpro/index.html?mode=pemohon`
- **PWA SIMPRO R2 (Aiptu Bakhrul Ilmi, S.H.):** `https://satpasbwi-sim.github.io/simpro/penguji-r2.html`
- **PWA SIMPRO R4 (Aipda Sri Hadi Utomo, S.H.):** `https://satpasbwi-sim.github.io/simpro/penguji-r4.html`

## 2. Cara Menjalankan Lokal di Laptop/PC
Buka PowerShell di folder `simpro`, lalu jalankan:
```powershell
python -m http.server 8080
# atau
npx serve . -l 8080
```
Buka browser Chrome/Edge ke `http://localhost:8080`.

## 3. Cara Edit Hasil Cetak A5
1. **Langsung di Aplikasi:** Tab **Rekap & Pengaturan** -> ubah Kop Baris 1, Kop Baris 2, Sub-Kop/Alamat, Judul Lembar A5, atau Nama Penguji Default R2/R4 -> **Simpan Pengaturan**.
2. **Template Google Docs A5 di Google Drive:** Buka folder Drive **SIMPRO** (`Template Hasil Uji Praktik SIM (A5 - Dapat Diedit)`) untuk mengedit desain/logo secara bebas.
