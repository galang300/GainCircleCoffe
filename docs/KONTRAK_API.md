# Kontrak API yang diharapkan frontend

Basis: `VITE_API_BASE_URL` (mis. `/api/v1`). Auth: `Authorization: Bearer <token>`. Semua JSON kecuali impor (multipart).

**Respons seragam**

```json
{ "success": true, "data": {} }
{ "success": false, "error": { "code": "TABLE_ALREADY_BOOKED", "message": "…", "fields": { "guests": "…" }, "retry_after": 30, "meta": {} } }
```

Frontend memetakan `error.code` ke pesan Bahasa Indonesia (`src/lib/errors.js`) dan tidak pernah menampilkan error mentah server.
Referensi implementasi lengkap ada di `frontend/src/mocks/server.js` (diuji oleh `frontend/src/mocks/__tests__/`).

Tanda: **[spec]** = ada di spesifikasi awal, **[tambahan]** = endpoint/field yang dibutuhkan desain dan **perlu disepakati dengan tim backend**.

## Auth

| Endpoint | Body → respons |
|---|---|
| `POST /auth/register` [spec] | `{name,email,phone,password}` → 201 `{email_masked, resend_in}` (verifikasi email OTP). 409 `EMAIL_ALREADY_REGISTERED`, 422 `fields` |
| `POST /auth/login` [spec] | `{email,password}` → `{token, user}` (langsung masuk jika email sudah terverifikasi, atau `{email_masked, resend_in}` jika belum verifikasi). 401 `INVALID_CREDENTIALS` |
| `POST /staff/auth/login` [spec] | `{email,password}` → `{email_masked, resend_in}` (2FA OTP wajib untuk staf/owner). 401 `INVALID_CREDENTIALS` |
| `POST /auth/otp/verify` · `/staff/auth/otp/verify` [spec] | `{email,code}` → `{token, user:{id,name,email,phone,role}}`. 422 `OTP_INVALID` (`meta.attempts_left`), 410 `OTP_EXPIRED`, 429 `OTP_TOO_MANY` |
| `POST /auth/otp/resend` [spec] | `{email, scope?}` → `{resend_in}`. Kode baru **hanya dikirim bila ada tantangan OTP aktif** (setelah daftar/login berhasil, ≤ 30 menit, belum terverifikasi); selain itu respons sama tetapi tidak ada email (anti bom email / enumerasi akun). 429 `RATE_LIMITED` + `retry_after` bila masih masa tunggu |
| `POST /auth/logout`, `GET /auth/me` [spec] | |
| `PATCH /auth/me` [tambahan] | Edit profil `{name, phone}` → user terbaru. Email tidak bisa diubah. 422 `fields` |
| `POST /auth/change-password` [tambahan] | `{current_password, new_password(min 8)}` → `{}`. 422 `INVALID_CURRENT_PASSWORD` / `fields` |

Aturan OTP yang diasumsikan UI: 6 digit, berlaku 5 menit, 3 percobaan (dikurangi secara atomik di server, sehingga permintaan paralel tidak menambah jatah), kode hanya bisa dipakai sekali, kirim ulang setelah `resend_in` detik. `role` ∈ `customer | staff | owner`.
Field `demo_hint` hanya dikirim oleh mock; backend asli tidak boleh mengirimnya.

## Reservasi pelanggan

| Endpoint | Catatan |
|---|---|
| `GET /tables` [spec] | `[{id, shape:'c'|'r', x, y, w, h, seats, area}]`. Koordinat pada kanvas 640×430 |
| `GET /availability?date=&slot=` [spec] | `{tables:[{id,status:'free'|'booked', display_status?}], full, is_live_slot?, live?}` |
| `GET /events/tables` [tambahan] | Server-Sent Events (SSE) event `tables_updated` untuk pembaruan denah/reservasi real-time |
| `GET /availability?date=` [tambahan] | `{slots:[{slot,total,free}]}` untuk menandai slot penuh di pemilih jam |
| `POST /reservations` [spec] | Header `Idempotency-Key`. Body `{date,slot,table_id,guests,purpose,note?}` → 201 reservasi. 409 `TABLE_ALREADY_BOOKED`, 409 `RESERVATION_LIMIT` (maks. 5 reservasi aktif per akun dan 2 meja per jam), 422 `fields` / `SLOT_PAST` / `Idempotency-Key` tidak valid (1–128 karakter `A-Za-z0-9_-:.`) |
| `GET /reservations/mine?status=upcoming|history&page=` [spec] | `{items,page,page_size,total,total_pages}`. Tiap item membawa `created_at` (ISO) untuk mengurutkan "terbaru dipesan" |
| `GET /reservations/lookup?code=&phone4=` [spec] | Tanpa login. 404 `TICKET_NOT_FOUND`, 429 `RATE_LIMITED` + `retry_after` |
| `GET /reservations/:code` [spec] | Hanya milik pemanggil |

Objek reservasi: `{code,name,table,slot,date,guests,status}` dengan `slot` seperti `19-21` dan `status` ∈ `dikonfirmasi | check_in | selesai | no_show | dibatalkan`.
Kanal `GET /events/tables` hanya membawa sinyal perubahan `{reason}`; **tidak pernah** kode tiket atau data pribadi. Maksimal 300 koneksi (503 `BUSY`).
Server wajib memvalidasi ulang slot lewat, kapasitas meja (tamu ≤ kursi), dan rentang tanggal (hari ini sampai +30 hari).

## Staf & owner

| Endpoint | Catatan |
|---|---|
| `GET /staff/reservations?date=&status=&q=&page=&page_size=` [spec] | Mengembalikan `{...pagination, kpi:{total,guests,occupied,tables,full_slots,full_slot_labels,delta}}` (`kpi` [tambahan]) |
| `GET /staff/reservations/:code` [spec] | Menambah `purpose,note,phone,email,history:[{at,text}]` |
| `PATCH /staff/reservations/:code` [spec] | `{action:'check_in'|'no_show'|'cancel', reason?}`. 422 `NOT_ALLOWED` (mis. no-show sebelum 15 menit; **check-in hanya pada hari reservasi dan sebelum slot berakhir**) |
| `GET /staff/tables/status` [spec] | `[{id,status:'kosong'|'dipesan'|'terisi'|'perlu_disiapkan', next}]` |
| `PATCH /staff/tables/:id/status` [spec] | `{status}` |
| `GET /staff/tables/log` [tambahan] | `[{id,at,table,status,by}]` untuk "Log terakhir" |

## Keuangan

| Endpoint | Catatan |
|---|---|
| `GET /expenses?category=&page=&page_size=` [spec] | Paginasi |
| `GET /expenses/summary` [tambahan] | `{today:{revenue,outflow,ratio,status}, month:[{category,total}]}` |
| `POST /expenses`, `PATCH /expenses/:id` [spec] | `{date,category,amount,note?}`. Kategori: Bahan baku, Gaji & upah, Sewa & utilitas, Marketing & event, Peralatan & perawatan, Lainnya |
| `GET /sales/daily?limit=` [spec] | `[{date,revenue,outflow,ratio,status,source:'Manual'|'Impor'}]` |
| `POST /sales/daily` [spec] | `{date,revenue}`. Satu tanggal satu nilai (menimpa) |
| `POST /sales/import/preview` · `/commit` [spec] | multipart `file` (.csv/.xlsx, maks 2 MB). Preview: `{valid, overwrite, errors:[{row,date,value,reason}] (maks. 100 pertama), errors_total, rows:[{row,date,value,overwrite}]}`. Batas: 3.700 baris, tanggal ≥ 2020-01-01, omzet ≤ Rp100 miliar; angka dibaca ketat (`1.500.000`, `1,500,000`, `1e6` benar; `12abc` ditolak). Commit: `{imported, overwritten, skipped}` |

## Arus kas & asisten (owner)

| Endpoint | Catatan |
|---|---|
| `GET /cashflow/summary?period=month|week&category=` [spec] | `{status,ratio,confidence,inflow,outflow,top_category:{name,share},warning:{title,detail,ask}|null,main_factor,period_label,f1,model_error,updated_at,…}` |
| `GET /cashflow/series`, `/categories`, `/shap`, `/history` [spec] | Seri `[{label,inflow,outflow}]`, `[{category,total}]`, `[{label,value}]`, `[{id,at,status,ratio,confidence,factor}]` |
| `GET /cashflow/forecast` | `{status:'ok'|'belum'|'error', period_label, current_ratio, current_status, predicted_ratio, predicted_status, range_low, range_high, trend, model_name, model_version, mae_test, beats_baseline, warnings}` (status `belum` bila 7 hari terakhir kosong, `error` bila layanan model gagal) |
| `GET /notifications` [spec] | `[{id,unread,title,detail,created_at}]` |
| `POST /assistant/messages` [spec] | `{text}` → `{text,intent,intent_score,sources,created_at}`. 503 `AI_UNAVAILABLE` boleh membawa `meta.fallback` (ringkasan tanpa AI) |
| `GET /assistant/history` [spec] | `[{role,text,at,…}]` |

`status` ∈ `sehat | waspada | kritis | belum`. Ambang 70%/90% (disetujui owner) menjadi batas bawah: bila model menilai lebih ringan dari aturan rasio, `status` mengikuti aturan dengan `status_basis: 'ambang'`, `confidence: null`, dan penilaian model tetap dikirim di `model_status` / `model_confidence`. `status_basis` lain: `model` (status dari model) dan `aturan` (model gagal, `model_error: true`). Frontend menerima status dari server, tetapi memakai ambang 70%/90% (`src/lib/constants.js`) untuk keterangan di layar. Jika ambang berubah, ubah di kedua sisi.

## Kode error umum

| Status | Kode | Arti |
|---|---|---|
| 400 | `BAD_JSON` | Badan permintaan bukan JSON yang valid |
| 413 | `PAYLOAD_TOO_LARGE` | Badan > 1 MB (impor file maks. 2 MB) |
| 429 | `RATE_LIMITED` | Terlalu banyak percobaan; `retry_after` (detik) + header `Retry-After`. Login/daftar: 10 per 15 menit per IP+email; ganti sandi: 10 per 15 menit per akun; OTP: 12 per 15 menit (maks. 6 kirim ulang per jendela 30 menit); asisten: 10 per menit; lookup tiket: 5 gagal per menit per IP dan per kode |
| 503 | `DB_UNAVAILABLE` | `/health/ready` saat database tidak terjangkau |
