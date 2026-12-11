# Analisis Pertanyaan Bisnis

> Dibuat otomatis oleh `data-science/scripts/analisis_pertanyaan_bisnis.py`. Jalankan ulang skripnya bila data berubah.
> **Data simulasi** (`SIMULATED_DEMO_NOT_GAINCIRCLE`, 18 kafe × 43 minggu), bukan keuangan Gain Circle. Ambang 70%/90% sudah disetujui owner.
> Analisis data publik mentah (105 minggu) ada di `README.md` §4 dan `GainCircle_PreMeeting_Technical_Notes.md`.

## Pemeriksaan ketepatan data

Dijalankan sebelum analisis. Bila ada baris yang tidak cocok, analisis tidak boleh dipakai sebelum datanya diperbaiki.

| Pemeriksaan | Hasil |
|---|---|
| Pengeluaran = bahan baku + gaji + operasional | 100.0% baris cocok (toleransi Rp1) |
| Rasio = pengeluaran ÷ omzet | selisih maks 5.00e-07 |
| Status minggu berjalan sesuai ambang 70%/90% | 100.0% baris cocok |
| Nilai kosong | 0 sel |
| Duplikat (kafe, minggu) | 0 baris |
| Omzet ≤ 0 (rasio tidak terdefinisi) | 0 baris |

## P1. Bagaimana kondisi kas (Sehat/Waspada/Kritis) berdasarkan rasio pengeluaran ÷ omzet?

Proses: rasio mingguan dihitung dari `expense_7d_idr / revenue_7d_idr`, lalu dipetakan dengan ambang 70% dan 90%.

| Profil kafe | SEHAT | WASPADA | KRITIS | Total |
|---|---|---|---|---|
| BORDERLINE | 40 | 141 | 77 | 258 |
| STABLE_LOW_COST | 229 | 27 | 2 | 258 |
| STRESSED | 6 | 52 | 200 | 258 |

Total 774 minggu: 275 Sehat, 220 Waspada, 279 Kritis.
Profil biaya menentukan sebagian besar status, tetapi tiap profil tetap punya minggu yang berpindah kelas.
Karena itu status perlu dinilai per minggu berjalan, tidak cukup dari profil rata-rata.

## P2. Kategori pengeluaran mana yang paling mendorong kas ke Waspada/Kritis?

Proses (a): rata-rata porsi tiap kategori terhadap omzet (%) pada tiap status.

| Status | Bahan baku | Gaji & upah | Operasional lain |
|---|---|---|---|
| SEHAT | 22.8 | 13.2 | 16.1 |
| WASPADA | 25.2 | 13.1 | 43.3 |
| KRITIS | 24.6 | 13.2 | 64.6 |

Selisih porsi Kritis vs Sehat: **Operasional lain** +48.6 poin, **Bahan baku** +1.8 poin, **Gaji & upah** +0.0 poin.

Proses (b): untuk 91 kejadian status memburuk dari minggu sebelumnya, dihitung rata-rata kenaikan porsi tiap kategori
dan kategori mana yang kenaikannya paling besar pada kejadian itu.

| Kategori | Rata-rata kenaikan porsi (poin %) | Jadi pemicu terbesar |
|---|---|---|
| Bahan baku | -1.3 | 7 dari 91 kejadian |
| Gaji & upah | +0.1 | 5 dari 91 kejadian |
| Operasional lain | +15.1 | 79 dari 91 kejadian |

**Jawaban:** Operasional lain adalah pembeda terbesar antara minggu Sehat dan Kritis, dan
operasional lain paling sering menjadi kategori yang melonjak ketika status memburuk.
Gaji relatif stabil (porsinya sempit di data simulasi), sehingga jarang menjadi pemicu tunggal.
Di aplikasi, "Operasional lain" adalah gabungan Sewa & utilitas, Marketing & event, Peralatan & perawatan, dan Lainnya
(pemetaan di `README.md` §6). Dashboard owner (`/cashflow/shap`) menampilkan kontribusi kategori yang sama (SHAP) untuk periode berjalan.

## P3. Kapan data belum layak dinilai?

- Data simulasi tidak punya minggu tanpa omzet atau pengeluaran (lihat pemeriksaan di atas), jadi aturan
  `BELUM_ADA_DATA` diuji di backend: `/cashflow/summary` mengembalikan status `belum` dan tidak memanggil model
  bila periode berjalan belum punya pemasukan **dan** pengeluaran (`docs/CATATAN_FULLSTACK.md` §4 skenario 2).
- Pada data publik mentah, 1 dari 105 minggu tidak lengkap dan seluruh 23 minggu Kritis jatuh di minggu gajian.
  Di data simulasi, rata-rata rasio minggu gajian 79.1% vs minggu lain 78.4%.
  Penilaian satu minggu yang memuat gajian perlu dibaca bersama tren beberapa minggu.

## Rekomendasi untuk owner dan tim

1. Pantau **porsi operasional lain terhadap omzet** setiap minggu; kategori ini paling sering melonjak saat status memburuk.
   Rinci pengeluaran operasional per sub-kategori agar penyebabnya (sewa, listrik, promosi, perbaikan) terlihat.
2. Tampilkan rasio dan faktor penyebab, bukan hanya label, karena minggu di dekat batas 70%/90% mudah berpindah kelas.
3. Jangan menilai bila omzet atau pengeluaran periode berjalan belum dicatat (status `belum`).
4. Ulangi analisis ini dengan data asli Gain Circle untuk memastikan pola pemicu yang sama juga berlaku di kafe ini.
