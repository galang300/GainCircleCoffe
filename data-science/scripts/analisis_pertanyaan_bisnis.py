"""Analisis untuk menjawab tiga pertanyaan bisnis di data-science/README.md §2.

Jalankan dari root repo:
    python data-science/scripts/analisis_pertanyaan_bisnis.py

Keluaran: data-science/reports/analisis_pertanyaan_bisnis.md
"""
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
DATA_PATH = ROOT / "GEN-AI" / "model" / "data" / "data_model_sintetis.csv"
OUT = ROOT / "data-science" / "reports" / "analisis_pertanyaan_bisnis.md"
ORDER = ["SEHAT", "WASPADA", "KRITIS"]
KATEGORI = {"cogs": "Bahan baku", "payroll": "Gaji & upah", "operating": "Operasional lain"}

df = pd.read_csv(DATA_PATH).sort_values(["scenario_id", "week_start"]).reset_index(drop=True)

# ---------------------------------------------------------------- pemeriksaan ketepatan data
cek = []
selisih_total = (df.cogs_7d_idr + df.payroll_7d_idr + df.operating_7d_idr - df.expense_7d_idr).abs()
cek.append(("Pengeluaran = bahan baku + gaji + operasional", f"{(selisih_total <= 1).mean():.1%} baris cocok (toleransi Rp1)"))
rasio_hitung = df.expense_7d_idr / df.revenue_7d_idr
cek.append(("Rasio = pengeluaran ÷ omzet", f"selisih maks {(rasio_hitung - df.expense_revenue_ratio).abs().max():.2e}"))
status_hitung = pd.cut(df.expense_revenue_ratio, [-1, 0.70, 0.90, 1e9], labels=ORDER).astype(str)
cek.append(("Status minggu berjalan sesuai ambang 70%/90%", f"{(status_hitung == df.status_current_week).mean():.1%} baris cocok"))
cek.append(("Nilai kosong", f"{int(df.isna().sum().sum())} sel"))
cek.append(("Duplikat (kafe, minggu)", f"{int(df.duplicated(['scenario_id', 'week_start']).sum())} baris"))
cek.append(("Omzet ≤ 0 (rasio tidak terdefinisi)", f"{int((df.revenue_7d_idr <= 0).sum())} baris"))

for k in KATEGORI:
    df[f"{k}_share"] = df[f"{k}_7d_idr"] / df.revenue_7d_idr

# ---------------------------------------------------------------- P1: distribusi status
p1 = pd.crosstab(df.scenario_profile_metadata, df.status_current_week)[ORDER]
p1["Total"] = p1.sum(axis=1)
p1_total = df.status_current_week.value_counts().reindex(ORDER)

# ---------------------------------------------------------------- P2: kategori pemicu
# a) Rata-rata porsi tiap kategori terhadap omzet per status
porsi = df.groupby("status_current_week")[[f"{k}_share" for k in KATEGORI]].mean().reindex(ORDER) * 100
porsi.columns = list(KATEGORI.values())
naik = (porsi.loc["KRITIS"] - porsi.loc["SEHAT"]).sort_values(ascending=False)

# b) Saat status memburuk dari minggu ke minggu, kategori mana yang porsinya paling naik
g = df.groupby("scenario_id")
peringkat = {s: i for i, s in enumerate(ORDER)}
df["skor"] = df.status_current_week.map(peringkat)
df["memburuk"] = g["skor"].diff() > 0
for k in KATEGORI:
    df[f"d_{k}"] = g[f"{k}_share"].diff() * 100
mb = df[df.memburuk]
kenaikan = mb[[f"d_{k}" for k in KATEGORI]].mean()
kenaikan.index = list(KATEGORI.values())
pemicu = mb[[f"d_{k}" for k in KATEGORI]].idxmax(axis=1).str[2:].map(KATEGORI).value_counts()

# ---------------------------------------------------------------- P3: kesiapan data
minggu_gaji = df.groupby("payroll_due_within_7d").expense_revenue_ratio.mean() * 100


def md(d, idx_name=""):
    d = d.reset_index()
    if idx_name:
        d = d.rename(columns={d.columns[0]: idx_name})
    kol = [str(c) for c in d.columns]
    rows = ["| " + " | ".join(kol) + " |", "|" + "---|" * len(kol)]
    for r in d.itertuples(index=False):
        rows.append("| " + " | ".join(f"{v:.1f}" if isinstance(v, float) else str(v) for v in r) + " |")
    return "\n".join(rows)


laporan = f"""# Analisis Pertanyaan Bisnis

> Dibuat otomatis oleh `data-science/scripts/analisis_pertanyaan_bisnis.py`. Jalankan ulang skripnya bila data berubah.
> **Data simulasi** (`SIMULATED_DEMO_NOT_GAINCIRCLE`, 18 kafe × 43 minggu), bukan keuangan Gain Circle. Ambang 70%/90% sudah disetujui owner.
> Analisis data publik mentah (105 minggu) ada di `README.md` §4 dan `GainCircle_PreMeeting_Technical_Notes.md`.

## Pemeriksaan ketepatan data

Dijalankan sebelum analisis. Bila ada baris yang tidak cocok, analisis tidak boleh dipakai sebelum datanya diperbaiki.

| Pemeriksaan | Hasil |
|---|---|
""" + "\n".join(f"| {a} | {b} |" for a, b in cek) + f"""

## P1. Bagaimana kondisi kas (Sehat/Waspada/Kritis) berdasarkan rasio pengeluaran ÷ omzet?

Proses: rasio mingguan dihitung dari `expense_7d_idr / revenue_7d_idr`, lalu dipetakan dengan ambang 70% dan 90%.

{md(p1, "Profil kafe")}

Total {len(df)} minggu: {p1_total["SEHAT"]} Sehat, {p1_total["WASPADA"]} Waspada, {p1_total["KRITIS"]} Kritis.
Profil biaya menentukan sebagian besar status, tetapi tiap profil tetap punya minggu yang berpindah kelas.
Karena itu status perlu dinilai per minggu berjalan, tidak cukup dari profil rata-rata.

## P2. Kategori pengeluaran mana yang paling mendorong kas ke Waspada/Kritis?

Proses (a): rata-rata porsi tiap kategori terhadap omzet (%) pada tiap status.

{md(porsi.round(1), "Status")}

Selisih porsi Kritis vs Sehat: {", ".join(f"**{k}** +{v:.1f} poin" for k, v in naik.items())}.

Proses (b): untuk {len(mb)} kejadian status memburuk dari minggu sebelumnya, dihitung rata-rata kenaikan porsi tiap kategori
dan kategori mana yang kenaikannya paling besar pada kejadian itu.

| Kategori | Rata-rata kenaikan porsi (poin %) | Jadi pemicu terbesar |
|---|---|---|
""" + "\n".join(
    f"| {k} | {kenaikan[k]:+.1f} | {int(pemicu.get(k, 0))} dari {len(mb)} kejadian |" for k in KATEGORI.values()
) + f"""

**Jawaban:** {naik.index[0]} adalah pembeda terbesar antara minggu Sehat dan Kritis, dan
{pemicu.index[0].lower()} paling sering menjadi kategori yang melonjak ketika status memburuk.
Gaji relatif stabil (porsinya sempit di data simulasi), sehingga jarang menjadi pemicu tunggal.
Di aplikasi, "Operasional lain" adalah gabungan Sewa & utilitas, Marketing & event, Peralatan & perawatan, dan Lainnya
(pemetaan di `README.md` §6). Dashboard owner (`/cashflow/shap`) menampilkan kontribusi kategori yang sama (SHAP) untuk periode berjalan.

## P3. Kapan data belum layak dinilai?

- Data simulasi tidak punya minggu tanpa omzet atau pengeluaran (lihat pemeriksaan di atas), jadi aturan
  `BELUM_ADA_DATA` diuji di backend: `/cashflow/summary` mengembalikan status `belum` dan tidak memanggil model
  bila periode berjalan belum punya pemasukan **dan** pengeluaran (`docs/CATATAN_FULLSTACK.md` §4 skenario 2).
- Pada data publik mentah, 1 dari 105 minggu tidak lengkap dan seluruh 23 minggu Kritis jatuh di minggu gajian.
  Di data simulasi, rata-rata rasio minggu gajian {minggu_gaji.get(1, float('nan')):.1f}% vs minggu lain {minggu_gaji.get(0, float('nan')):.1f}%.
  Penilaian satu minggu yang memuat gajian perlu dibaca bersama tren beberapa minggu.

## Rekomendasi untuk owner dan tim

1. Pantau **porsi {naik.index[0].lower()} terhadap omzet** setiap minggu; kategori ini paling sering melonjak saat status memburuk.
   Rinci pengeluaran operasional per sub-kategori agar penyebabnya (sewa, listrik, promosi, perbaikan) terlihat.
2. Tampilkan rasio dan faktor penyebab, bukan hanya label, karena minggu di dekat batas 70%/90% mudah berpindah kelas.
3. Jangan menilai bila omzet atau pengeluaran periode berjalan belum dicatat (status `belum`).
4. Ulangi analisis ini dengan data asli Gain Circle untuk memastikan pola pemicu yang sama juga berlaku di kafe ini.
"""
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(laporan, encoding="utf-8")
print(laporan)
