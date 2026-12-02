# WA Group Broadcast Bot (Render + Vercel)

## Urutan Deploy

1. **Upload ke GitHub**
   Buat repository baru (boleh Private), lalu upload folder `backend` dan `frontend`.

2. **Deploy Backend di Render**
   - Masuk ke [render.com](https://render.com) -> **New** -> **Web Service** -> pilih repo GitHub.
   - **Root Directory:** `backend`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free ($0/month)
   - **Environment Variables:** Tambahkan `API_SECRET` dengan password pilihanmu (default jika tidak diisi: `rahasia123`).
   - Setelah status **Live**, salin URL Render (contoh: `https://wa-bot-xyz.onrender.com`).

3. **Isi URL Render di Frontend**
   - Buka `frontend/app.js` baris ke-2.
   - Ganti `https://NAMA-BACKEND-KAMU.onrender.com` dengan URL Render kamu, lalu simpan/commit ke GitHub.

4. **Deploy Frontend di Vercel**
   - Masuk ke [vercel.com](https://vercel.com) -> **Add New Project** -> pilih repo yang sama.
   - **Root Directory:** klik Edit -> pilih `frontend`.
   - Klik **Deploy**.

5. **Jaga Server Render Tetap Bangun (Opsional tapi Wajib untuk Jadwal)**
   - Daftar di [cron-job.org](https://cron-job.org) -> buat cronjob baru.
   - Isi URL dengan alamat Render kamu dan atur interval setiap **5 menit**.
