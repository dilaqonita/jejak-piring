# JEJAK PIRING: purwarupa demo

Purwarupa interaktif untuk esai AKSI 2026 "JEJAK PIRING: Ketertelusuran Batch dan Pelaporan Gejala Anonim untuk Deteksi Dini Keracunan Massal MBG".

Situs statis biasa (HTML, CSS, JavaScript). Tidak ada proses build, server, atau basis data.

## Isi

| Halaman | Peran | Fungsi |
|---|---|---|
| `#/` | Beranda | Penjelasan singkat dan dua tombol skenario demo |
| `#/dapur` | Dapur SPPG | Membuat batch, lalu mencetak label QR per sekolah |
| `#/sekolah` | Sekolah | Memindai label saat makanan tiba. Lewat batas konsumsi berarti ditahan |
| `#/lapor` | Siswa, guru, orang tua | Lapor gejala anonim dalam 3 langkah, bisa untuk beberapa anak sekaligus |
| `#/dasbor` | Puskesmas, Dinkes, BGN | Status per batch, linimasa, grafik 15 menit, rekap terbuka (CSV) |

Aturan deteksi ada di `js/logic.js`:
- **Waspada**: 2 orang atau lebih bergejala pencernaan pada batch yang sama (definisi KLB, Permenkes 2/2013).
- **Tahan**: dalam 6 jam, laporan dari minimal 3 perangkat berbeda dan mencakup 1% porsi batch atau 5 laporan. Batch langsung ditahan di sekolah yang belum menerima atau belum makan.
- Laporan berisi sama dari satu perangkat dalam 10 menit dihitung sekali.

## Batasan demo

Data disimpan di `localStorage` peramban, jadi setiap perangkat punya datanya sendiri.
- Label QR memuat seluruh data batch, sehingga ponsel mana pun yang memindainya bisa menampilkan batch dan menilai kedatangan.
- Laporan dari ponsel A **tidak** muncul di dasbor ponsel B. Pada sistem sungguhan, laporan dikirim ke server Kemenkes.
- Untuk mensimulasikan banyak pelapor di satu perangkat, pakai tombol **"Lapor dari perangkat lain"** setelah mengirim laporan, atau tombol **skenario klaster gejala** di beranda.

## Menjalankan di komputer

Kamera hanya jalan di HTTPS atau `localhost`.

```bash
python -m http.server 8000
# buka http://localhost:8000
```

Tes logika (Node 18 ke atas):

```bash
node --test tests/logic.test.js
```

## Unggah ke GitHub Pages

1. Buat repositori publik baru di GitHub, misalnya `jejak-piring`.
2. Unggah **isi** folder ini, sehingga `index.html` ada di akar repositori. Caranya lewat Add file, lalu Upload files.
3. Buka Settings, lalu Pages. Pada Source pilih *Deploy from a branch*, lalu branch `main` dan folder `/ (root)`. Simpan.
4. Tunggu 1 sampai 2 menit. Alamatnya akan berbentuk `https://<username>.github.io/jejak-piring/`.

## Unggah ke Vercel

1. Masuk ke vercel.com, pilih Add New, lalu Project, dan impor repositori di atas. Cara lain: jalankan `npx vercel` di folder ini.
2. Framework Preset: **Other**. Build command dan output directory dikosongkan.
3. Deploy. Alamatnya akan berbentuk `https://jejak-piring.vercel.app`.

## Lisensi pihak ketiga

- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4, MIT (`vendor/qrcode.js`)
- [jsQR](https://github.com/cozmo/jsQR) 1.4.0, Apache-2.0 (`vendor/jsQR-LICENSE.txt`)
- Plus Jakarta Sans, SIL Open Font License 1.1 (`fonts/OFL.txt`)

Nama sekolah, SPPG, dan petugas dalam skenario demo bersifat ilustratif.
