/**
 * Master Data Golongan SIM & Rubrik Penilaian Uji Praktik SIM
 * Sumber Resmi:
 * 1. Perpol Nomor 5 Tahun 2021 tentang Penerbitan dan Penandaan SIM
 * 2. Perpol Nomor 2 Tahun 2023 tentang Perubahan atas Perpol 5 Tahun 2021
 * 3. Keputusan Kakorlantas Polri Nomor: Kep/105/VIII/2023 tanggal 4 Agustus 2023
 *    tentang Ketentuan Pelaksanaan Uji Praktik Penerbitan SIM
 */

const GOLONGAN_SIM = [
  // Kategori R2 (Roda Dua)
  { kode: 'C', kategori: 'R2', nama: 'SIM C', labelSingkat: 'Motor ≤ 250 cc', deskripsi: 'Sepeda motor ≤ 250 cc (termasuk listrik sejenis)', tipeRubrik: 'R2_UMUM' },
  { kode: 'CI', kategori: 'R2', nama: 'SIM CI', labelSingkat: 'Motor 250–500 cc', deskripsi: 'Sepeda motor > 250 cc s.d. 500 cc / listrik sejenis', tipeRubrik: 'R2_UMUM' },
  { kode: 'CII', kategori: 'R2', nama: 'SIM CII', labelSingkat: 'Motor > 500 cc', deskripsi: 'Sepeda motor > 500 cc / listrik sejenis', tipeRubrik: 'R2_UMUM' },
  { kode: 'D', kategori: 'R2', nama: 'SIM D', labelSingkat: 'Disabilitas R2', deskripsi: 'Kendaraan khusus Penyandang Disabilitas setara SIM C', tipeRubrik: 'R2_D' },

  // Kategori R4+ (Roda Empat atau Lebih)
  { kode: 'A', kategori: 'R4', nama: 'SIM A', labelSingkat: 'Mobil Pribadi ≤ 3,5T', deskripsi: 'Mobil penumpang/barang perseorangan ≤ 3.500 kg / listrik', tipeRubrik: 'R4_UMUM' },
  { kode: 'A_UMUM', kategori: 'R4', nama: 'SIM A Umum', labelSingkat: 'Mobil Umum ≤ 3,5T', deskripsi: 'Mobil penumpang/barang umum ≤ 3.500 kg / listrik', tipeRubrik: 'R4_UMUM' },
  { kode: 'BI', kategori: 'R4', nama: 'SIM BI', labelSingkat: 'Bus/Truk Pribadi > 3,5T', deskripsi: 'Mobil bus/barang perseorangan > 3.500 kg / listrik', tipeRubrik: 'R4_UMUM' },
  { kode: 'BI_UMUM', kategori: 'R4', nama: 'SIM BI Umum', labelSingkat: 'Bus/Truk Umum > 3,5T', deskripsi: 'Mobil bus/barang umum > 3.500 kg / listrik', tipeRubrik: 'R4_UMUM' },
  { kode: 'BII', kategori: 'R4', nama: 'SIM BII', labelSingkat: 'Alat Berat / Gandeng', deskripsi: 'Alat berat / penarik / gandengan > 1.000 kg perseorangan', tipeRubrik: 'R4_UMUM' },
  { kode: 'BII_UMUM', kategori: 'R4', nama: 'SIM BII Umum', labelSingkat: 'Alat Berat Umum', deskripsi: 'Alat berat / penarik / gandengan > 1.000 kg umum', tipeRubrik: 'R4_UMUM' },
  { kode: 'DI', kategori: 'R4', nama: 'SIM DI', labelSingkat: 'Disabilitas R4', deskripsi: 'Kendaraan khusus Penyandang Disabilitas setara SIM A', tipeRubrik: 'R4_DI' }
];

const RUBRIK_KESALAHAN = {
  R2_UMUM: [
    {
      materi: '1. Uji Pengereman / Keseimbangan',
      labelA5: 'Uji Pengereman / Keseimbangan (30 km/jam, Kaki Kiri & Tengok Kanan Belakang)',
      acuan: 'Kep/105/VIII/2023 Huruf D.3.a & Huruf J',
      ringkasan: 'Kecepatan min. 30 km/jam, berhenti di garis stop dgn pengereman kombinasi, kaki kiri turun & tengok kanan belakang.',
      items: [
        { kode: 'R2-01', teks: 'Menyentuh / menjatuhkan 1 (satu) atau lebih patok / sensor elektronik pada lintasan pengereman', saran: 'Jaga pandangan jauh ke depan dan atur posisi bahu sejajar tengah lintasan (lebar 200 cm).' },
        { kode: 'R2-02', teks: 'Mengangkat / menurunkan kaki dari pijakan kaki (footstep) saat kendaraan berjalan', saran: 'Latih keseimbangan pada kecepatan rendah hingga 30 km/jam dengan menjepit tangki/bodi dan menjaga gas stabil.' },
        { kode: 'R2-03', teks: 'Kecepatan tidak mencapai 30 km/jam atau gagal pengereman kombinasi tepat pada garis stop', saran: 'Gunakan kombinasi rem depan dan belakang secara halus sebelum garis stop agar tidak melewati atau kurang dari garis.' },
        { kode: 'R2-04', teks: 'Tidak menurunkan kaki kiri dan/atau tidak menengok kepala ke kanan belakang untuk konfirmasi keselamatan saat berhenti & akan jalan', saran: 'Biasakan SOP berhenti aman: berhenti penuh, turunkan kaki KIRI, lalu tengok kanan belakang sebelum melaju kembali.' }
      ]
    },
    {
      materi: '2. Uji U-Turn Menghindari Hambatan',
      labelA5: 'Uji U-Turn Menghindari Hambatan (Kaki Tetap di Footstep)',
      acuan: 'Kep/105/VIII/2023 Huruf D.3.b & Huruf J',
      ringkasan: 'Memutar balik membentuk huruf U (lebar 2x kendaraan, radius luar 250 cm), kaki tetap pada footstep.',
      items: [
        { kode: 'R2-05', teks: 'Menyentuh / menjatuhkan patok atau keluar garis marka saat berbalik arah (U-Turn)', saran: 'Arahkan pandangan ke titik keluar tikungan U (head turn), jangan melihat ke bawah/ban depan.' },
        { kode: 'R2-06', teks: 'Mengangkat / menurunkan kaki dari pijakan kaki (footstep) saat melakukan U-Turn', saran: 'Gunakan rem belakang tipis (feathering) untuk menstabilkan motor saat memutar pelan.' }
      ]
    },
    {
      materi: '3. Uji Tikungan Kombinasi (Lintasan Huruf S)',
      labelA5: 'Uji Tikungan Kombinasi / Lintasan Huruf S',
      acuan: 'Kep/105/VIII/2023 Huruf D.3.c & Huruf J',
      ringkasan: 'Rangkaian tikungan kanan & kiri (bentuk S) dengan kecepatan stabil tanpa menyentuh patok.',
      items: [
        { kode: 'R2-07', teks: 'Menyentuh / menjatuhkan patok atau melampaui batas marka pada tikungan kombinasi (S)', saran: 'Ambil sudut masuk sedikit melebar lalu ikuti alur lengkung S dengan bukaan gas konstan.' },
        { kode: 'R2-08', teks: 'Mengangkat / menurunkan kaki dari footstep saat melintasi tikungan kombinasi (S)', saran: 'Pertahankan kecepatan stabil yang cukup agar efek giroskopik roda menjaga keseimbangan motor.' }
      ]
    },
    {
      materi: '4. Uji Rem Menghindar',
      labelA5: 'Uji Rem Menghindar (Sesuai Isyarat Arah & Konfirmasi Keselamatan)',
      acuan: 'Kep/105/VIII/2023 Huruf D.3.d & Huruf J',
      ringkasan: 'Kecepatan stabil 30 km/jam, rem di garis petunjuk, lepas rem hindar kanan/kiri sesuai petunjuk, berhenti di garis stop + tengok kanan belakang.',
      items: [
        { kode: 'R2-09', teks: 'Menyentuh / menjatuhkan patok saat manuver rem menghindar', saran: 'Lepaskan tuas rem sesaat sebelum membelok menghindar agar suspensi tidak mengunci.' },
        { kode: 'R2-10', teks: 'Salah memilih arah menghindar (tidak sesuai lampu isyarat / petunjuk arah kanan atau kiri)', saran: 'Fokus perhatikan lampu isyarat / instruksi petugas sejak sebelum garis petunjuk rem.' },
        { kode: 'R2-11', teks: 'Gagal berhenti tepat di garis stop atau tidak menurunkan kaki kiri & menengok kanan belakang saat berhenti akhir', saran: 'Pastikan berhenti tepat sebelum garis stop, kaki kiri turun, lalu konfirmasi kanan belakang.' }
      ]
    },
    {
      materi: '5. Ketentuan Umum & Penyelesaian Rangkaian R2',
      labelA5: 'Penyelesaian Seluruh Rangkaian & Keselamatan Berkendara R2',
      acuan: 'Kep/105/VIII/2023 Huruf J.4',
      ringkasan: 'Peserta wajib menyelesaikan seluruh materi uji sesuai ketentuan dan tata cara aman.',
      items: [
        { kode: 'R2-12', teks: 'Tidak dapat menyelesaikan seluruh rangkaian materi ujian praktik sesuai ketentuan', saran: 'Ikuti seluruh rangkaian sirkuit tanpa terputus mulai garis Start hingga garis Stop akhir.' },
        { kode: 'R2-13', teks: 'Mesin mati mendadak / kehilangan kendali / tidak mengenakan helm & perlengkapan keselamatan uji', saran: 'Lakukan persiapan kendaraan (pencerahan) dan kuasai kopling/gas sebelum start.' }
      ]
    }
  ],

  R2_D: [
    {
      materi: '1. Uji Pengereman / Keseimbangan (SIM D)',
      acuan: 'Kep/105/VIII/2023 Huruf E',
      ringkasan: 'Materi SIM D khusus: pengereman/keseimbangan, slalom/zig-zag, dan reaksi rem menghindar.',
      items: [
        { kode: 'RD-01', teks: 'Menyentuh / menjatuhkan 1 (satu) atau lebih patok / sensor elektronik pada uji pengereman/keseimbangan', saran: 'Jaga kestabilan laju kendaraan khusus di tengah lintasan.' },
        { kode: 'RD-02', teks: 'Gagal melakukan pengereman tepat pada garis stop atau tidak melakukan konfirmasi keselamatan', saran: 'Berhenti tepat di garis stop dan lakukan konfirmasi keselamatan sesuai kondisi kendaraan.' }
      ]
    },
    {
      materi: '2. Uji Slalom / Zig-Zag (SIM D)',
      acuan: 'Kep/105/VIII/2023 Huruf E',
      ringkasan: 'Melintasi patok slalom/zig-zag dengan kendali penuh tanpa menyentuh patok.',
      items: [
        { kode: 'RD-03', teks: 'Menyentuh / menjatuhkan patok atau keluar jalur pada uji slalom / zig-zag', saran: 'Atur kecepatan stabil dan sesuaikan radius belok kendaraan khusus.' }
      ]
    },
    {
      materi: '3. Uji Reaksi Rem Menghindar (SIM D)',
      acuan: 'Kep/105/VIII/2023 Huruf E',
      ringkasan: 'Melakukan pengereman dan menghindar ke arah kanan/kiri sesuai petunjuk.',
      items: [
        { kode: 'RD-04', teks: 'Salah arah menghindar atau menyentuh patok pada uji reaksi rem menghindar', saran: 'Perhatikan isyarat arah petugas/lampu dan lepas rem saat bermanuver menghindar.' },
        { kode: 'RD-05', teks: 'Tidak dapat menyelesaikan seluruh materi ujian praktik SIM D sesuai ketentuan', saran: 'Pastikan seluruh materi (pengereman, slalom, rem menghindar) diselesaikan lengkap.' }
      ]
    }
  ],

  R4_UMUM: [
    {
      materi: '0. Persiapan & Keselamatan Wajib R4',
      labelA5: 'Keselamatan Wajib (Sabuk Keselamatan / Seatbelt)',
      acuan: 'Kep/105/VIII/2023 Huruf A.3, B.3, C.3 & G.1',
      ringkasan: 'Wajib mengenakan sabuk keselamatan (seatbelt) sebelum menjalankan kendaraan uji.',
      items: [
        { kode: 'R4-01', teks: 'Tidak menggunakan sabuk keselamatan (seatbelt) sebelum menjalankan kendaraan bermotor uji', saran: 'Selalu pasang sabuk pengaman, atur posisi kursi & spion, dan pastikan pintu tertutup rapat sebelum jalan.' }
      ]
    },
    {
      materi: '1. Uji Maju & Mundur pada Jalur Sempit',
      labelA5: 'Uji Maju & Mundur Jalur Sempit (Mundur Wajib Lewat Kaca Spion)',
      acuan: 'Kep/105/VIII/2023 Huruf A.3.a / B.3.a / C.3.a & Huruf I',
      ringkasan: 'Lebar jalur = lebar kendaraan + 60 cm, jarak patok 1,5x panjang kendaraan. Saat mundur wajib lewat spion.',
      items: [
        { kode: 'R4-02', teks: 'Menyentuh / menjatuhkan 1 (satu) atau lebih patok / sensor elektronik pada jalur sempit (maju/mundur)', saran: 'Jaga setir lurus, gunakan patokan sudut kap/spion kanan-kiri agar jarak ke patok seimbang.' },
        { kode: 'R4-03', teks: 'Kepala menengok ke belakang saat materi ujian mundur pada jalur sempit (wajib melihat melalui kaca spion)', saran: 'Sesuai Kep/105/VIII/2023 Huruf I.2, pantau jalur mundur hanya melalui kaca spion kiri, kanan, dan tengah.' },
        { kode: 'R4-04', teks: 'Bumper kendaraan tidak sejajar / melewati garis batas start atau finish', saran: 'Kenali dimensi bumper depan dan belakang kendaraan uji saat sesi uji coba.' }
      ]
    },
    {
      materi: '2. Uji Slalom / Zig-Zag Maju & Mundur',
      acuan: 'Kep/105/VIII/2023 Huruf A.3.b / B.3.b / C.3.b & Huruf I',
      ringkasan: 'Maju slalom berhenti di garis stop lalu mundur slalom berhenti di garis start (9 patok + start & finish).',
      items: [
        { kode: 'R4-05', teks: 'Menyentuh / menjatuhkan patok / sensor elektronik saat slalom / zig-zag maju atau mundur', saran: 'Putar kemudi saat pilar B/spion sejajar patok, pertahankan kecepatan pelan dan konstan.' },
        { kode: 'R4-06', teks: 'Tidak berhenti di garis stop / garis start atau keluar dari alur zig-zag', saran: 'Berhenti penuh di garis stop sebelum masuk gigi mundur, lalu selesaikan sampai garis start.' }
      ]
    },
    {
      materi: '3. Uji Parkir Seri & Parkir Paralel',
      acuan: 'Kep/105/VIII/2023 Huruf A.3.c / B.3.c / C.3.c & Huruf I',
      ringkasan: 'Parkir Seri: 1x mundur masuk & 1x maju keluar. Parkir Paralel: 1x mundur + 1x maju masuk, 1x mundur + 1x maju keluar.',
      items: [
        { kode: 'R4-07', teks: 'Menyentuh / menjatuhkan patok pada area Parkir Seri atau Parkir Paralel', saran: 'Gunakan spion untuk memantau jarak bodi belakang dan sudut patok kotak parkir (1,5x dimensi mobil).' },
        { kode: 'R4-08', teks: 'Parkir Seri melebihi ketentuan gerakan (lebih dari 1x gerakan mundur masuk atau 1x maju keluar)', saran: 'Atur jarak samping awal ideal sebelum memutar penuh setir masuk mundur satu kali gerakan.' },
        { kode: 'R4-09', teks: 'Parkir Paralel melebihi ketentuan gerakan (lebih dari 1x mundur + 1x maju masuk/keluar)', saran: 'Latih sudut masuk 45° hingga ban belakang sejajar batas dalam, lalu balas setir penuh.' }
      ]
    },
    {
      materi: '4. Uji Berhenti di Tanjakan & Turunan',
      labelA5: 'Uji Berhenti di Tanjakan & Turunan 15° (Tanpa Mundur / Mati Mesin)',
      acuan: 'Kep/105/VIII/2023 Huruf A.3.d / B.3.d / C.3.d & Huruf I.3',
      ringkasan: 'Kemiringan 15° (tinggi 2,5 m). Berhenti sebelum garis stop (rem kaki + kopling, rem tangan, netral) lalu jalan kembali tanpa mundur/mati mesin.',
      items: [
        { kode: 'R4-10', teks: 'Kendaraan bergerak mundur atau mati mesin pada saat jalan kembali di tanjakan', saran: 'Cari titik gigit kopling (setengah kopling) sambil gas halus sebelum melepas rem tangan secara perlahan.' },
        { kode: 'R4-11', teks: 'Melewati / melanggar marka garis stop di tanjakan, jalan datar atas jembatan, atau turunan', saran: 'Lakukan pengereman bertahap sebelum bumper depan menyentuh marka garis stop.' },
        { kode: 'R4-12', teks: 'Tidak melaksanakan prosedur berhenti (rem kaki, tarik rem tangan, netralkan transmisi) di tanjakan / datar / turunan', saran: 'Wajib ikuti urutan: rem kaki (+ kopling u/ manual) -> berhenti -> tarik rem tangan -> netralkan transmisi -> jalan kembali.' }
      ]
    },
    {
      materi: '5. Ketentuan Umum & Penyelesaian Materi R4',
      labelA5: 'Penyelesaian Seluruh Materi Uji Lapangan R4',
      acuan: 'Kep/105/VIII/2023 Huruf I.4',
      ringkasan: 'Peserta wajib menyelesaikan seluruh materi uji lapangan sesuai ketentuan.',
      items: [
        { kode: 'R4-13', teks: 'Tidak dapat menyelesaikan seluruh materi ujian praktik sesuai ketentuan', saran: 'Lengkapi seluruh 4 rangkaian materi (jalur sempit, slalom, parkir seri/paralel, tanjakan/turunan).' }
      ]
    }
  ],

  R4_DI: [
    {
      materi: '0. Persiapan & Keselamatan Wajib (SIM DI)',
      acuan: 'Kep/105/VIII/2023 Huruf F',
      ringkasan: 'Materi SIM DI: Jalur Sempit, Parkir Paralel & Seri, serta Tanjakan & Turunan (tanpa Slalom Zig-Zag).',
      items: [
        { kode: 'RDI-01', teks: 'Tidak menggunakan sabuk keselamatan sebelum menjalankan kendaraan uji', saran: 'Pastikan sabuk keselamatan terpasang sebelum kendaraan dijalankan.' }
      ]
    },
    {
      materi: '1. Uji Jalur Sempit (SIM DI)',
      acuan: 'Kep/105/VIII/2023 Huruf F & I',
      ringkasan: 'Maju dan mundur di jalur sempit tanpa menyentuh patok; saat mundur melihat spion.',
      items: [
        { kode: 'RDI-02', teks: 'Menyentuh / menjatuhkan patok pada lintasan jalur sempit', saran: 'Jaga kemudi lurus dengan memantau kaca spion kanan dan kiri.' },
        { kode: 'RDI-03', teks: 'Menengok kepala ke belakang saat mundur di jalur sempit (wajib lewat spion)', saran: 'Gunakan kaca spion kendaraan saat melaju mundur.' }
      ]
    },
    {
      materi: '2. Uji Parkir Paralel & Seri (SIM DI)',
      acuan: 'Kep/105/VIII/2023 Huruf F & I',
      ringkasan: 'Memarkir seri dan paralel sesuai batas gerakan tanpa menyentuh patok.',
      items: [
        { kode: 'RDI-04', teks: 'Menyentuh patok atau melebihi batas gerakan pada parkir seri / parkir paralel', saran: 'Perhatikan sudut belok dan batas gerakan sesuai panduan.' }
      ]
    },
    {
      materi: '3. Uji Berhenti di Tanjakan & Turunan (SIM DI)',
      acuan: 'Kep/105/VIII/2023 Huruf F & I',
      ringkasan: 'Berhenti sebelum garis stop dan jalan kembali tanpa mundur atau mati mesin.',
      items: [
        { kode: 'RDI-05', teks: 'Kendaraan bergerak mundur / mati mesin di tanjakan atau melanggar prosedur garis stop', saran: 'Koordinasikan rem tangan dan gas dengan halus saat mulai melaju di tanjakan.' },
        { kode: 'RDI-06', teks: 'Tidak dapat menyelesaikan seluruh materi ujian praktik SIM DI sesuai ketentuan', saran: 'Selesaikan seluruh materi uji praktik SIM DI secara utuh.' }
      ]
    }
  ],

  RUAS_JALAN: [
    {
      materi: 'Uji Praktik pada Ruas Jalan Tertentu (Semua Golongan)',
      acuan: 'Kep/105/VIII/2023 Huruf K & L',
      ringkasan: 'Materi lanjutan pada ruas jalan umum tertentu. Lulus jika tidak melakukan kesalahan.',
      items: [
        { kode: 'RJ-01', teks: 'Kesalahan mengemudi di jalan ramai, berbelok kanan/kiri, atau melewati persimpangan / mix traffic', saran: 'Nyalakan isyarat sein sejak dini dan perhatikan arus lalu lintas dari segala arah.' },
        { kode: 'RJ-02', teks: 'Tidak menjaga posisi / kecepatan aman di belakang kendaraan yang berjalan lambat', saran: 'Tetap sabar mengikuti kendaraan lambat sampai aman untuk mendahului.' },
        { kode: 'RJ-03', teks: 'Mendahului kendaraan lain tidak dengan cara yang benar / membahayakan', saran: 'Dahului dari sisi kanan hanya saat pandangan bebas dan tidak ada marka utuh.' },
        { kode: 'RJ-04', teks: 'Gagal berhenti di tempat yang telah ditentukan', saran: 'Perhatikan instruksi penguji dan lakukan pengereman halus di lokasi yang ditunjuk.' },
        { kode: 'RJ-05', teks: 'Gagal memarkir cepat & tepat sejajar trotoar atau menyentuh tepi trotoar', saran: 'Jaga jarak aman ban terhadap tepi trotoar saat parkir paralel di tepi jalan.' },
        { kode: 'RJ-06', teks: 'Keluar dari jalur lalu lintas saat memutar di jalan sepi', saran: 'Perhitungkan radius putar kendaraan agar tetap di dalam badan jalan.' },
        { kode: 'RJ-07', teks: 'Melanggar peraturan, rambu lalu lintas, marka jalan, atau APILL (lampu lalu lintas)', saran: 'Patuhi seluruh rambu, garis marka, dan isyarat lampu lalu lintas tanpa terkecuali.' },
        { kode: 'RJ-08', teks: 'Tidak menjaga jarak aman saat mengikuti kendaraan lain', saran: 'Terapkan aturan jarak aman minimal 3 detik dari kendaraan di depan.' },
        { kode: 'RJ-09', teks: 'Salah menggunakan lajur saat mendahului atau tidak memberi kesempatan saat didahului', saran: 'Gunakan lajur kanan untuk mendahului dan kembali ke lajur kiri bila aman.' },
        { kode: 'RJ-10', teks: 'Perpindahan lajur / perubahan arah tidak sesuai etika dan ketentuan', saran: 'Cek spion, cek blind spot, nyalakan lampu sein sebelum pindah lajur.' },
        { kode: 'RJ-11', teks: 'Kurang melakukan pengamatan umum SIPDE (Scanning, Identification, Prediction, Decision, Execution)', saran: 'Selalu pindai situasi jalan di depan, samping, dan belakang secara aktif.' }
      ]
    }
  ]
};

const PANDUAN_PENCERAHAN = {
  R2: [
    'Pengecekan fungsi kemudi & kaca spion',
    'Fungsi rem tangan dan rem kaki',
    'Fungsi transmisi & kopling',
    'Oli mesin, oli rem, & sistem pengapian/busi',
    'Lampu utama, sein, rem & klakson',
    'Bahan bakar, kondisi ban depan/belakang & tekanan angin',
    'Wajib menggunakan helm SNI dan rompi peserta uji'
  ],
  R4: [
    'Pengecekan bagian luar bodi ranmor & ban (termasuk ban serep)',
    'Ruang mesin, kabin, posisi tempat duduk & semua pintu tertutup',
    'Posisi tangan memegang kemudi, rem tangan, transmisi netral',
    'Kaca spion luar dan dalam terpasang baik',
    'Wajib menggunakan sabuk pengaman (seatbelt)',
    'Lampu-lampu & kontak kontrol instrumen',
    'Tata cara menjalankan, berhenti, dan keluar pintu (tangan kanan pegang handle + cek spion)'
  ]
};

function getGolonganInfo(kode) {
  return GOLONGAN_SIM.find((g) => g.kode === kode) || GOLONGAN_SIM[0];
}

function getRubrikByGolongan(kode, sertakanRuasJalan = false) {
  const info = getGolonganInfo(kode);
  const base = RUBRIK_KESALAHAN[info.tipeRubrik] || RUBRIK_KESALAHAN.R2_UMUM;
  if (sertakanRuasJalan) {
    return [...base, ...RUBRIK_KESALAHAN.RUAS_JALAN];
  }
  return base;
}

function findKesalahanByKode(kode) {
  for (const group of Object.values(RUBRIK_KESALAHAN)) {
    for (const section of group) {
      const found = section.items.find((it) => it.kode === kode);
      if (found) return { ...found, materi: section.materi, acuan: section.acuan };
    }
  }
  return null;
}

/**
 * Menghitung batas waktu ujian ulang: 14 hari kerja
 * Sesuai Perpol 5/2021 Pasal 19 ayat (4) & Kep/105/VIII/2023 Huruf M
 * (Menghitung Senin-Jumat; 14 hari kerja terhitung mulai hari/1 hari setelah tidak lulus)
 */
function hitungBatasUjianUlang(isoDateStr) {
  const d = new Date(isoDateStr);
  let added = 0;
  while (added < 14) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) {
      added++;
    }
  }
  return d;
}
