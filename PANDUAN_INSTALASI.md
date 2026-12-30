# Panduan Instalasi & Penggunaan E-UPRAK SIM (PWA)

Aplikasi **E-UPRAK SIM** adalah Progressive Web App (PWA) untuk digitalisasi alur **Pendaftaran Peserta -> Uji Praktik (R2 & R4) -> Penilaian Checklist Kesalahan oleh Penguji -> Approval 2 Penguji -> Cetak A5 + QR Cek Hasil Mandiri + Layar Monitor TV + Sinkronisasi Google Sheets**.

## 1. Cara Menjalankan PWA Secara Lokal (Uji Coba di Laptop/PC)
Buka PowerShell di folder `e-uprak-sim`, lalu jalankan salah satu server lokal (agar fitur PWA & Service Worker aktif):

```powershell
# Jika sudah terpasang Python:
python -m http.server 8080

# Atau jika menggunakan Node.js:
npx serve . -l 8080
```
Lalu buka browser Chrome/Edge ke: `http://localhost:8080`
*(Atau untuk preview cepat tanpa install PWA, file `index.html` juga bisa langsung dibuka di browser).*

## 2. Cara Deploy Gratis (Agar Bisa Di-install di HP Pemohon & Tablet Penguji)
PWA dapat di-host **100% gratis** menggunakan **GitHub Pages**, **Firebase Hosting**, atau **Netlify** (karena 100% file statis HTML/CSS/JS tanpa backend server):
- Upload isi folder `e-uprak-sim/` ke GitHub Pages / Netlify / Firebase Hosting.
- Buka link HTTPS-nya di HP Android/iOS atau Tablet Penguji -> klik tombol **"+ Install Aplikasi"** (atau *Add to Home Screen*).

## 3. Cara Menghubungkan ke Google Sheets (Sinkronisasi Real-Time Multi-Perangkat)
Agar data yang diinput **Pemohon** di Kiosk/HP langsung muncul di **Tablet Penguji**, **Komputer Cetak A5**, dan **Layar Monitor TV**:
1. Buka Google Sheet pendukung yang sudah dibuatkan.
2. Klik menu **Ekstensi (Extensions) -> Apps Script**.
3. Hapus kode bawaan, lalu salin-tempel seluruh isi file `google-apps-script/Code.gs`.
4. Klik **Terapkan (Deploy) -> Deployment baru (New deployment)**.
5. Pilih jenis: **Aplikasi web (Web app)**:
   - Jalankan sebagai: **Saya (Me)**
   - Yang memiliki akses: **Siapa saja (Anyone)**
6. Klik **Terapkan**, izinkan akses, lalu salin **URL Aplikasi Web** (berakhiran `/exec`).
7. Buka PWA E-UPRAK SIM -> tab **Rekap & Pengaturan** -> tempel URL tersebut pada kolom **URL Web App Google Apps Script** -> klik **Simpan Pengaturan**.

## 4. Cara Cetak Lembar Hasil Ukuran A5
1. Di tab **Penilaian Penguji** (PIN default: `1234`), pilih peserta -> centang kesalahan (atau biarkan kosong jika Lulus) -> isi nama Penguji I & II -> klik **Approve & Cetak A5**.
2. Pada dialog Print Chrome/Edge:
   - **Ukuran Kertas (Paper Size):** pilih **A5** (`148 × 210 mm`).
   - **Margin:** Default / Minimum.
   - **Background graphics:** Centang (agar kotak status hijau/merah tercetak jelas).
3. Klik **Print** (atau **Save as PDF** untuk arsip elektronik).
