# Catatan teknis pre-meeting Data Science — Gain Circle Coffee

**Dihitung 22 November 2026 dari file yang diunggah. Bukan hasil yang sudah disetujui owner.**

## 1. EDA selesai
- Coffee financial: lima CSV, masing-masing 877, 48, 133, 92, dan 266 baris (total 1.416 baris lintas ledger, bukan 1.416 transaksi bisnis unik). Missing cell: 0; duplikasi penuh: 0. Pemasukan harian 730 tanggal.
- SME: 2.500 baris, 14 kolom, 30 entitas, rentang 2024-01-01 s.d. 2030-11-04. Label Low 1.165, Medium 797, High 538. Tidak diasumsikan sepadan dengan Sehat/Waspada/Kritis.
- Restaurant Sales: 10.000 baris, 13 kolom, 50 restoran, 367 tanggal, termasuk Cafe 1.374 baris. Kuantitas <= 0: 502 baris. Tidak ada ledger pengeluaran menyeluruh.
- Inventory: 1.000 baris, 14 kolom, 10 bahan x 100 tanggal (2025-06-10 s.d. 2025-09-17), stok di bawah reorder point 32 baris. Hanya stok/demand, bukan kas riil.
- ZIP kedua identik byte-for-byte dengan ZIP pertama.
- Semua sumber CSV di atas tidak memiliki nilai kosong atau duplikasi baris penuh menurut audit ini; bukan berarti otomatis valid secara bisnis.

## 2. Diagnosis label yang diuji
Agregasi kalender mingguan (105 bucket termasuk minggu parsial di kedua tepi), pendapatan dari Sales Revenue main account, expenses dari debit main + debit credit-card non-payment + rincian gusto_payroll.csv. Internal transfer dan pembayaran kartu dikecualikan dari perhitungan biaya ganda. Dengan rasio biaya/omzet 70%/90% yang **masih contoh**, status: Sehat 82, Waspada 0, Kritis 23. Semua 23 minggu Kritis mempunyai pembayaran payroll. Untuk 4-week rolling window sebanyak 102 window, seluruhnya Sehat berdasarkan aturan contoh yang sama. Ini menunjukkan sensitivitas sangat tinggi terhadap periode agregasi. Jangan anggap klasifikasi tiga kelas valid dari data tersebut.

## 3. Pemetaan dan provenance
- Dataset utama: checking_account_main + credit_card_account + gusto_payroll (separasi incurred expense vs cash payment). Secondary account untuk rekonsiliasi; gusto_payroll_bc **karantina** sampai diketahui apakah sama bisnis dan periode.
- SME dataset **terpisah untuk eksperimen**, jangan map Low/Medium/High ke status owner.
- Restaurant Sales untuk variasi omzet / ingredient unit economics (skenario; bukan transaksi kas).
- Inventory untuk simulasi reorder/usage; bukan expense transaksi.
- Tiap nilai hasil gabungan harus memiliki `source_type` (public_synthetic, owner_aggregate atau demo_scenario), currency, business_id, dan `is_complete`; jangan join beda perusahaan berdasarkan tanggal saja.

## 4. Kebijakan label sementara (bukan approved)
- **BELUM_ADA_DATA** jika omzet atau pengeluaran belum tercatat, tanggal tak lengkap, atau data tidak dapat dibandingkan.
- Jika omzet=0 atau hari tutup: status **perlu aturan owner**, jangan otomatis dianggap Kritis.
- Hanya untuk demonstrasi dengan periode lengkap dan revenue>0: r=biaya relevan/omzet; r<=0,70 Sehat; 0,70<r<=0,90 Waspada; r>0,90 Kritis.
- Beban biaya, pengeluaran kas, payroll, investasi/modal owner, dan cicilan/transfer harus dipisah; jangan menyebut r sebagai saldo kas sesungguhnya.
- Keputusan formal PB-06 masih menunggu persetujuan owner.

## 5. Rencana eksperimen — belum melatih model
1. Baseline status periode kini: aturan eksplisit, tanpa ML. Pisahkan dari eksperimen forecast.
2. Target ML yang lebih layak: fitur sampai pekan t untuk target status t+1, jika ada label valid dan kelas memadai. Bandingkan prediksi next-week dengan naive persistence, bukan dengan aturan status minggu t yang sudah terlihat.
3. Urut waktu: contoh train 2022, validasi awal 2023, test akhir 2023; gunakan walk-forward validation bila memungkinkan. Auditing label perlu dilakukan sebelum eksperimen.
4. Feature t: revenue, outflow per kategori, proportion of raw materials/payroll, rolling growth, completeness flags; **jangan** masukkan pengeluaran atau ratio dari minggu t+1.
5. Ukur macro-F1, F1 tiap kelas, balanced accuracy, confusion matrix, calibration jika probabilitas ada. F1≥0,85 tetap target proposal, **bukan metrik tercapai**.
6. Karena data coffee minggu Waspada=0 dan Kritis terikat payroll, supervised 3-kelas **belum layak dievaluasi dengan dataset ini**. Pilihan: demonstrasi rule-based dan skenario sintetis berlabel jelas; atau evaluasi forecasting omzet/biaya dengan metrik MAE/RMSE dan baseline.
7. SHAP hanya jika ada model valid dan interpretable; untuk baseline aturan tampilkan 'indikator yang memicu aturan' bukan klaim SHAP.

## 6. Kontrak kolaborasi (usulan)
- DS: raw-source audit, normalisasi, fitur, policy label, model/evaluasi, penjelasan faktor.
- AE: FastAPI inferensi, validation, respons status, model version, explanation adapter (opsional LLM).
- FS: Express satu-satunya penulis PostgreSQL, API pemasukan/pengeluaran, denah/reservasi terpisah, dashboard, indikator no-data.
- Keputusan yang harus dikunci: (1) status kini vs prediksi minggu depan, (2) label provisional vs approved owner, (3) apakah dapat data agregat owner, (4) struktur field & currency, (5) siapa menghubungkan Express↔FastAPI dan no-data fallback.
- Jangan melanggar backlog: **tidak migrasi transaksi POS historis dan tidak memakai PII customer**.

## 7. Follow-up owner minimal asinkron
Minta satu pesan singkat mengonfirmasi kategori pengeluaran, izin omzet total harian tanpa identitas pelanggan, pengertian Sehat/Waspada/Kritis, serta penanganan omzet nol. Jika tanpa jawaban, label harus diberi `provisional` dan dashboard tidak diklaim mencerminkan kas riil.

## 8. Pernyataan untuk meeting
> Aku sudah audit empat dataset dan EDA awalnya. Dari sisi struktur, kita cukup punya bahan untuk prototipe; tapi saat diuji rasio 70/90, data coffee menghasilkan 82 minggu Sehat, 0 Waspada, dan 23 Kritis, seluruh Kritis jatuh di minggu payroll. Dengan agregasi empat minggu malah semuanya Sehat. Jadi masalah kita bukan sekadar kurang baris data, tapi validitas target. Aku sarankan kita pakai financial dataset sebagai backbone, tiga lainnya terpisah untuk simulasi atau riset, lalu bikin baseline rule-based dahulu. Karena owner belum banyak bisa kita hubungi, 70/90 harus ditandai sebagai asumsi demo dan bukan kebijakan bisnis. Dari sini aku mau kita sepakat soal target model, pembagian data DS/AE/FS, serta kontrak FastAPI–Express.
