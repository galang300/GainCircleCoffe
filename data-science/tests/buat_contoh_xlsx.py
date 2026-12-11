"""Buat file contoh .xlsx (valid & error) untuk uji fitur Impor Sales."""
from pathlib import Path
from openpyxl import Workbook

out_dir = Path(__file__).resolve().parent

wb = Workbook()
ws = wb.active
ws.title = "Sales"
ws.append(["tanggal", "total_omzet"])
ws.append(["2026-12-08", 4200000])
ws.append(["2026-12-09", 4850000])
ws.append(["2026-12-10", 5000000])
ws.append(["2026-12-11", 6000000])
wb.save(out_dir / "contoh_impor_sales_valid.xlsx")

wb_err = Workbook()
ws_err = wb_err.active
ws_err.title = "Sales_Error"
ws_err.append(["tanggal", "total_omzet"])
ws_err.append(["2026-12-07", 3500000])
ws_err.append(["10/12/2026", 2800000])
ws_err.append(["2099-01-01", 3000000])
ws_err.append(["2026-12-07", 3600000])
ws_err.append(["2026-12-06", -50000])
wb_err.save(out_dir / "contoh_impor_sales_error.xlsx")

print("Selesai membuat contoh_impor_sales_valid.xlsx & contoh_impor_sales_error.xlsx")
