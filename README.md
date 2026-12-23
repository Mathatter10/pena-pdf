# Pena PDF: prototipe editor PDF

Editor PDF berbasis browser. Fiturnya disusun dari inventaris fitur Nitro Pro 10 (hasil analisis statis memakai REA), tapi nama, tampilan, dan kodenya dibuat sendiri. Tidak ada kode, aset, atau merek Nitro yang dipakai.

## Menjalankan

- Jalankan `start.bat`. Perintah ini membuka server lokal `http://localhost:8765` dengan Node (`server.js`), atau Python bila Node tidak ada. **OCR hanya berjalan lewat cara ini.**
- Klik dua kali `index.html` juga bisa untuk semua fitur kecuali OCR, karena browser memblokir mesin OCR (Web Worker + WebAssembly) pada file yang dibuka langsung.

Tidak perlu internet. Library ada di `vendor/`: pdf.js 3.11.174 (tampilan), pdf-lib 1.17.1 + fontkit (menulis PDF dan menyematkan font), serta Tesseract.js 5.1.1 dengan data bahasa Indonesia dan Inggris (OCR). Semua proses berjalan di browser, tanpa unggahan.

## Edit halaman

- **Sisipkan…**: halaman kosong (A4, F4/Folio, Letter, Legal, A5, atau sama dengan halaman ini; tegak/mendatar; jumlah), halaman dari file PDF (semua, ganjil, genap, atau rentang), atau gambar sebagai halaman. Posisinya bisa sebelum/setelah halaman tertentu, di awal, atau di akhir.
- **Gabung PDF…**: daftar file dengan tombol naik/turun. Dokumen yang sedang dibuka ikut di daftar dan bisa dipindah posisinya. Halaman yang diambil bisa dipilih per file. Dari layar awal, tombol ini membuat dokumen gabungan baru.
- **Hapus…** (terpilih, halaman ini, rentang, ganjil, genap), **Ganti…** (ganti halaman dengan halaman dari PDF lain), **Pindahkan…**, **Duplikat**, **Putar**, **Ekstrak…**, **Pisahkan…**
- **Atur halaman**: tampilan grid gambar mini besar. Seret untuk mengubah urutan, Ctrl/Shift+klik untuk memilih banyak, tombol cepat per halaman (putar, sisip, hapus), dan klik dua kali untuk membuka halaman.
- **Klik kanan** gambar mini (panel kiri atau grid) untuk menu halaman.
- Keyboard di panel halaman: Delete (hapus), Ctrl+A (pilih semua), Ctrl+D (duplikat), panah (pindah), Spasi (tambah ke pilihan), Shift+F10 (menu), Esc (keluar dari Atur halaman). Semua perubahan bisa dibatalkan dengan Ctrl+Z.

## OCR

Buka **Edit → OCR**. Pilih halaman, bahasa (Indonesia + Inggris, Indonesia, atau Inggris), dan resolusi. Saat membuka dokumen hasil pindai, aplikasi akan menyarankan OCR.

Setelah OCR, teks hasil pindaian bisa dicari, disorot, diredaksi lewat **Cari & redaksi**, diekspor ke TXT, dan diedit dengan **Edit teks**. Saat disimpan, kata-kata yang dikenali ditulis sebagai lapisan teks tak terlihat (render mode 3) di atas gambar, sehingga PDF bisa dicari dan teksnya bisa disalin di aplikasi PDF lain. Kata yang berada di bawah redaksi atau di bawah teks yang diedit tidak ikut ditulis.

## Font Arial dan Bookman Old Style

Selain tiga font standar PDF (Helvetica, Times, Courier), teks bisa memakai **Arial** dan **Bookman Old Style**. Kedua font ini milik Microsoft, jadi tidak ikut dibundel di folder aplikasi. Saat font dipilih, aplikasi mengambil file font dari komputer pengguna:

1. lewat Local Font Access API (Chrome/Edge akan meminta izin sekali), atau
2. bila API itu tidak tersedia, lewat dialog pilih file (`C:\Windows\Fonts\arial.ttf`/`arialbd.ttf`, `BOOKOS.TTF`/`BOOKOSB.TTF`).

File font disimpan di cache browser (IndexedDB) dan disematkan sebagai subset saat PDF disimpan, termasuk karakter di luar WinAnsi seperti `€`. Edit teks juga mengenali Arial/Bookman pada PDF asli setelah fontnya dimuat. Bila font tidak tersedia saat menyimpan, teks diganti Helvetica/Times dan aplikasi memberi peringatan.

## Foto ke PDF (kamera HP)

Layar awal → **Foto ke PDF**, Beranda → Foto ke PDF, atau Halaman → Dari kamera.

- **Ambil foto** membuka kamera belakang bawaan HP (`<input capture="environment">`). Foto beresolusi penuh dan dengan autofokus, tanpa perlu izin kamera dari browser. Di HP, kamera langsung terbuka begitu tombol diketuk. **Dari galeri** bisa memilih beberapa foto sekaligus.
- Foto bisa diputar, diurutkan, dan dihapus sebelum dijadikan PDF. Pratinjaunya langsung menunjukkan hasil akhir.
- **Koreksi perspektif dengan 4 titik sudut**:
  - Sudut kertas dideteksi otomatis: area terang terbesar (ambang Otsu), lalu titik ekstremnya pada kedua diagonal.
  - Ketuk foto di pratinjau untuk membuka editor sudut. Keempat titik bisa digeser dengan jari atau mouse. Saat menyeret, kaca pembesar 3× muncul di sisi yang tidak tertutup jari, dan titik juga bisa digeser dengan tombol panah.
  - Tersedia tombol *Deteksi otomatis* dan *Seluruh foto*.
  - Kertas yang difoto miring (trapesium) diluruskan dengan homografi menjadi persegi panjang, sehingga hanya kertasnya yang menjadi halaman.
- **Mode warna**:
  - *Dokumen*: warna kertas diperkirakan per bagian foto, lalu setiap piksel dibagi dengan warna itu. Hasilnya, bayangan tangan/HP dan cahaya tidak rata hilang, dan kertas menjadi putih.
  - *Warna asli*, *Abu-abu*, *Hitam-putih*.
- Pilihan kertas: A4, F4, Letter, atau sesuai foto, dengan atau tanpa margin. Hasilnya bisa menjadi dokumen baru atau ditambahkan di akhir dokumen yang sedang dibuka.
- Hasilnya PDF sungguhan, jadi OCR, kompres, dan semua fitur lain langsung bisa dipakai. Foto tetap diproses di HP dan tidak diunggah ke mana pun.

Belum ada: deteksi tepi untuk kertas di atas latar yang sama terangnya (misalnya meja putih). Untuk kasus itu, geser titiknya secara manual.

Tampilan HP (lebar ≤ 760 px): satu kolom, tab dan ribbon bisa digeser ke samping, thumbnail disembunyikan, dan panel Properti/Cari/Komentar/Formulir menjadi strip di bawah yang terbuka saat tabnya diketuk.

## Kompres PDF

Beranda → Kompres PDF (juga ada di tab Dokumen). Hasilnya diunduh sebagai `…-kompres.pdf`; dokumen yang sedang dibuka tidak berubah. Ada tiga tingkat:

| Tingkat | Yang dilakukan |
|---|---|
| Tanpa kehilangan kualitas | Menggabungkan stream yang identik (misalnya font atau gambar yang sama dari PDF yang digabung), membuang objek yang tidak terpakai dan thumbnail tersemat, serta mengompres stream yang belum terkompres. |
| Seimbang | Semua di atas, ditambah gambar diperkecil menjadi maks. 150 DPI (dihitung terhadap ukuran halaman) dan disimpan ulang sebagai JPEG 75%. |
| Ukuran terkecil | Gambar maks. 96 DPI, JPEG 55%. |

Teks, font, anotasi, formulir, dan lapisan OCR tidak disentuh, jadi teks tetap bisa dicari dan disalin. Gambar CMYK, berwarna indeks, atau bermasker dibiarkan apa adanya. Gambar hanya diganti bila hasilnya minimal 10% lebih kecil. Contoh hasil uji: PDF 6,3 MB berisi foto menjadi 723 KB (Seimbang) atau 258 KB (Ukuran terkecil).

Simpan biasa juga lebih hemat sekarang: halaman dari satu file disalin sekaligus, sehingga font dan gambar yang dipakai di banyak halaman hanya disimpan sekali.

## Menaruh online

Aplikasi ini 100% client-side. PDF pengguna tidak pernah dikirim ke server. `dist/` berisi Content Security Policy dengan `connect-src 'self'`, sehingga browser sendiri menolak koneksi ke server lain.

1. `npm run build`: membuat `dist/` (sekitar 14 MB, hanya file yang dipakai).
2. Unggah ke salah satu layanan berikut:
   - **Netlify Drop**: seret folder `dist/` ke app.netlify.com/drop.
   - **Cloudflare Pages**: Create project → Direct Upload → unggah folder `dist/` atau `pena-pdf-dist.zip`.
   - **GitHub Pages**: isi repositori dengan *isi* folder `dist/` (termasuk `.nojekyll`), lalu Settings → Pages → branch `main`, folder root.
3. Setelah online, coba sekali: buka dokumen contoh, jalankan Edit → OCR, lalu simpan.

`_headers` (dibaca Netlify dan Cloudflare) menambahkan CSP sebagai header HTTP, larangan menampilkan aplikasi di dalam iframe situs lain, dan cache untuk `vendor/`. GitHub Pages tidak mendukung header kustom, jadi di sana CSP berlaku lewat tag meta di `index.html`. Bedanya hanya perlindungan iframe yang tidak aktif.

Untuk membuat zip: `tar -a -cf pena-pdf-dist.zip -C dist .`

## Fitur dan asal-usulnya di Nitro Pro

| Area Nitro Pro (string table `NitroPDF.exe`) | Di Pena PDF |
|---|---|
| Edit Text and Images (223), Replace Text (40) | **Edit teks**: klik baris teks lalu ganti isinya. Ukuran, jenis, ketebalan, dan warna huruf diambil dari aslinya. |
| Text Insertion (41), Extract/insert image | **Tambah teks**, **Sisipkan gambar**, **Tutup putih** |
| QuickSign (92), Digital Signature (586) | **Tanda tangan**: digambar lalu disimpan di browser untuk dipakai lagi. Tanda tangan ini visual, bukan sertifikat digital. |
| Highlight/Underline/Cross Out Text (426–428), Sticky Note (30) | **Sorot, Garis bawah, Coret, Catatan**. Catatan disimpan sebagai anotasi PDF `/Text` asli. |
| Drawing/shape tools, stamps | **Pena bebas, Persegi, Elips, Garis, Panah, Stempel** |
| Comments List (331) | Tab **Komentar** di panel kanan |
| Insert, delete and rotate pages (451), Extract pages (447) | Tab **Halaman**, lihat bagian "Edit halaman" di bawah |
| Select pages for '%s' / All, Odd, Even pages / page range (18094–18110) | Pilihan halaman Semua/Ganjil/Genap/Rentang di dialog Sisipkan, Gabung, Ganti, dan Hapus |
| Move Up / Move Down (18215, 18217), New (57600) | Urutan file di **Gabung PDF**, tombol **Baru** |
| Redaction (`_redacted.pdf`, 31) | **Tandai redaksi** dan **Cari & redaksi**. Halaman yang diredaksi diubah menjadi gambar saat disimpan, jadi teks di bawahnya benar-benar terhapus. |
| Headers and footers (79), Bates, watermark | **Header & Bates**, **Tanda air** |
| Forms / Fill in forms (448), Save As Flattened (740) | **Isi formulir** (teks, centang, dropdown, radio) dan **Ratakan formulir** |
| Document Properties (35030) | **Properti** (judul, penulis, subjek, kata kunci) |
| Find (57636), Page Display / zoom / rotate view | **Cari teks**, zoom, lebar penuh, satu halaman |
| Convert: images / plain text (71–72) | **Halaman ke PNG**, **Teks ke TXT** |
| OCR (172), Make Searchable / Editable (105), deteksi dokumen pindaian (107) | **OCR** dengan Tesseract.js (Nitro memakai mesin IRIS `idrsocr15.dll`) |

Pintasan: Ctrl+Z/Y, Ctrl+S, Ctrl+O, Ctrl+F, Ctrl+C/V (objek), Delete, panah (geser objek), V/H/T/E/N/P/R (ganti alat), Esc.

## Belum ada (fitur Nitro yang tidak dibuat ulang)

- OCR dilakukan pada orientasi asli halaman (halaman pindaian yang tersimpan miring belum dikenali), dan hasil OCR tidak masuk riwayat Urungkan
- Konversi ke Word/Excel/PowerPoint, Bandingkan dokumen, Optimasi ukuran
- Enkripsi kata sandi atau sertifikat dan tanda tangan digital berbasis sertifikat (pdf-lib belum mendukung enkripsi)
- Edit teks bekerja per baris (bukan reflow paragraf). Dengan font standar PDF, huruf di luar WinAnsi diganti `?` saat disimpan. Pakai Arial atau Bookman untuk karakter Unicode.
- Header/footer dan tanda air diposisikan menurut orientasi asli halaman, jadi halaman yang diputar menampilkannya menyamping.
- PDF terenkripsi disimpan sebagai gambar per halaman.
