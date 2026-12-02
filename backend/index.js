const express = require('express');
const cors = require('cors');
const fs = require('fs');
const pino = require('pino');
const QRCode = require('qrcode');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const API_SECRET = process.env.API_SECRET || 'rahasia123';
const AUTH_FOLDER = './auth_info';

let sock = null;
let waStatus = 'connecting'; // 'connecting' | 'qr' | 'connected'
let qrCodeDataUrl = null;
let jobs = [];
let isBroadcasting = false;
let isStarting = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Middleware keamanan sederhana agar orang lain tidak bisa memakai API bot kamu
function checkAuth(req, res, next) {
  const key = req.headers['x-api-key'];
  if (key !== API_SECRET) {
    return res.status(401).json({ error: 'Password API salah.' });
  }
  next();
}

async function startWhatsApp() {
  if (isStarting) return;
  isStarting = true;

  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: ['WA Broadcast Web', 'Chrome', '1.0.0'],
      printQRInTerminal: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        waStatus = 'qr';
        qrCodeDataUrl = await QRCode.toDataURL(qr);
        console.log('QR Code baru siap di-scan lewat web.');
      }

      if (connection === 'open') {
        waStatus = 'connected';
        qrCodeDataUrl = null;
        console.log('WhatsApp terhubung:', sock.user?.id);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        waStatus = 'connecting';
        qrCodeDataUrl = null;

        if (loggedOut) {
          console.log('Sesi logout. Menghapus auth_info dan membuat QR baru...');
          fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
          setTimeout(startWhatsApp, 2000);
        } else {
          console.log('Koneksi terputus, mencoba sambung ulang dalam 3 detik...');
          setTimeout(startWhatsApp, 3000);
        }
      }
    });
  } catch (err) {
    console.error('Gagal memulai WhatsApp:', err.message);
    waStatus = 'connecting';
    setTimeout(startWhatsApp, 5000);
  } finally {
    isStarting = false;
  }
}

// Eksekusi pengiriman massal ke grup dengan jeda acak
async function executeJob(job) {
  if (isBroadcasting) return;
  isBroadcasting = true;
  job.status = 'running';

  for (let i = 0; i < job.groupIds.length; i++) {
    const groupId = job.groupIds[i];
    try {
      if (waStatus !== 'connected' || !sock) {
        throw new Error('WhatsApp terputus di tengah pengiriman.');
      }
      await sock.sendMessage(groupId, { text: job.message });
      job.sent += 1;
    } catch (err) {
      console.error(`Gagal kirim ke ${groupId}:`, err.message);
      job.failed += 1;
    }

    // Jeda antar grup (base delay + acak 1-4 detik) kecuali di grup terakhir
    if (i < job.groupIds.length - 1) {
      const randomJitter = Math.floor(Math.random() * 3000) + 1000;
      await sleep(job.delaySeconds * 1000 + randomJitter);
    }
  }

  job.status = 'completed';
  job.finishedAt = new Date().toISOString();
  isBroadcasting = false;
}

// Penjadwal otomatis: mengecek antrean setiap 10 detik
setInterval(() => {
  if (waStatus !== 'connected' || isBroadcasting) return;

  const now = Date.now();
  const readyJob = jobs.find(
    (j) => j.status === 'pending' && j.scheduleTimestamp <= now
  );

  if (readyJob) {
    executeJob(readyJob);
  }
}, 10000);

// Endpoint health check (dipakai oleh Cron-job.org / UptimeRobot agar Render tidak sleep)
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    waStatus,
    activeJobs: jobs.filter((j) => j.status === 'pending').length,
  });
});

// Cek status koneksi & ambil gambar QR
app.get('/api/status', checkAuth, (req, res) => {
  res.json({
    status: waStatus,
    qr: qrCodeDataUrl,
    phone: sock?.user?.id ? sock.user.id.split(':')[0] : null,
  });
});

// Ambil semua grup yang diikuti nomor bot
app.get('/api/groups', checkAuth, async (req, res) => {
  if (waStatus !== 'connected' || !sock) {
    return res.status(400).json({ error: 'WhatsApp belum terhubung.' });
  }
  try {
    const groupsMap = await sock.groupFetchAllParticipating();
    const groups = Object.values(groupsMap)
      .map((g) => ({
        id: g.id,
        name: g.subject,
        participants: g.participants?.length || 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ total: groups.length, groups });
  } catch (err) {
    res.status(500).json({ error: 'Gagal mengambil daftar grup: ' + err.message });
  }
});

// Kirim langsung atau jadwalkan pesan massal
app.post('/api/send', checkAuth, (req, res) => {
  const { groupIds, message, scheduleTime, delaySeconds } = req.body;

  if (!Array.isArray(groupIds) || groupIds.length === 0) {
    return res.status(400).json({ error: 'Pilih minimal 1 grup.' });
  }
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
  }

  const parsedDelay = Math.max(3, Number(delaySeconds) || 5);
  const scheduleTimestamp = scheduleTime ? new Date(scheduleTime).getTime() : Date.now();

  if (Number.isNaN(scheduleTimestamp)) {
    return res.status(400).json({ error: 'Format jadwal tidak valid.' });
  }

  const newJob = {
    id: Date.now().toString(),
    message: message.trim(),
    groupIds,
    total: groupIds.length,
    sent: 0,
    failed: 0,
    delaySeconds: parsedDelay,
    scheduleTime: scheduleTime || null,
    scheduleTimestamp,
    status: 'pending', // 'pending' | 'running' | 'completed'
    createdAt: new Date().toISOString(),
  };

  jobs.unshift(newJob);

  // Jika kirim sekarang dan tidak ada antrean berjalan, langsung eksekusi
  if (!scheduleTime && waStatus === 'connected' && !isBroadcasting) {
    executeJob(newJob);
  }

  res.json({ success: true, job: newJob });
});

// Lihat daftar jadwal & riwayat pengiriman
app.get('/api/jobs', checkAuth, (req, res) => {
  res.json({ jobs: jobs.slice(0, 20) });
});

// Batalkan jadwal yang belum berjalan
app.delete('/api/jobs/:id', checkAuth, (req, res) => {
  const index = jobs.findIndex((j) => j.id === req.params.id && j.status === 'pending');
  if (index === -1) {
    return res.status(404).json({ error: 'Jadwal tidak ditemukan atau sudah berjalan.' });
  }
  jobs.splice(index, 1);
  res.json({ success: true });
});

// Putuskan koneksi / ganti nomor WA
app.post('/api/logout', checkAuth, async (req, res) => {
  try {
    if (sock) await sock.logout();
  } catch (_) {}
  fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
  waStatus = 'connecting';
  qrCodeDataUrl = null;
  setTimeout(startWhatsApp, 1500);
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
  startWhatsApp();
});
