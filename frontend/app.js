// GANTI URL INI dengan alamat Render kamu setelah deploy backend
const RAW_API_URL = 'https://NAMA-BACKEND-KAMU.onrender.com';
const API_URL = RAW_API_URL.replace(/\/+$/, '');

let allGroups = [];
let selectedIds = new Set();
let hasLoadedGroups = false;

const el = (id) => document.getElementById(id);

function getApiKey() {
  return localStorage.getItem('wa_api_key') || 'rahasia123';
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function apiFetch(path, options = {}) {
  if (API_URL.includes('NAMA-BACKEND-KAMU')) {
    throw new Error('Ganti RAW_API_URL di file frontend/app.js dengan URL Render kamu terlebih dahulu.');
  }
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': getApiKey(),
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Terjadi kesalahan server.');
  return data;
}

async function checkStatus() {
  try {
    const data = await apiFetch('/api/status');
    el('loadingText').classList.add('hidden');

    if (data.status === 'connected') {
      el('statusBadge').textContent = 'Terhubung';
      el('statusBadge').className = 'badge badge-ok';
      el('qrSection').classList.add('hidden');
      el('connectedSection').classList.remove('hidden');
      el('connectedPhone').textContent = data.phone || '-';

      if (!hasLoadedGroups) {
        hasLoadedGroups = true;
        loadGroups();
      }
      loadJobs();
    } else if (data.status === 'qr' && data.qr) {
      el('statusBadge').textContent = 'Menunggu Scan QR';
      el('statusBadge').className = 'badge badge-qr';
      el('connectedSection').classList.add('hidden');
      el('qrSection').classList.remove('hidden');
      el('qrImage').src = data.qr;
      hasLoadedGroups = false;
    } else {
      el('statusBadge').textContent = 'Menghubungkan...';
      el('statusBadge').className = 'badge badge-wait';
      el('qrSection').classList.add('hidden');
      el('connectedSection').classList.add('hidden');
      el('loadingText').classList.remove('hidden');
      el('loadingText').textContent = 'Menyiapkan koneksi WhatsApp...';
    }
  } catch (err) {
    el('statusBadge').textContent = 'Gagal Terhubung';
    el('statusBadge').className = 'badge badge-wait';
    el('loadingText').classList.remove('hidden');
    el('loadingText').textContent = err.message;
  }
}

async function loadGroups() {
  const container = el('groupList');
  container.innerHTML = '<p class="hint">Memuat daftar grup...</p>';
  try {
    const data = await apiFetch('/api/groups');
    allGroups = data.groups || [];
    el('totalGroups').textContent = allGroups.length;
    renderGroups();
  } catch (err) {
    container.innerHTML = `<p class="hint">${escapeHtml(err.message)}</p>`;
  }
}

function renderGroups() {
  const keyword = el('searchGroup').value.trim().toLowerCase();
  const filtered = allGroups.filter((g) => g.name.toLowerCase().includes(keyword));
  const container = el('groupList');

  if (filtered.length === 0) {
    container.innerHTML = '<p class="hint">Tidak ada grup ditemukan.</p>';
    updateSelectedCount();
    return;
  }

  container.innerHTML = filtered
    .map(
      (g) => `
      <label class="group-item">
        <input type="checkbox" class="group-cb" value="${escapeHtml(g.id)}" ${selectedIds.has(g.id) ? 'checked' : ''} />
        <span>${escapeHtml(g.name)}</span>
        <span class="group-meta">${g.participants} anggota</span>
      </label>
    `
    )
    .join('');

  container.querySelectorAll('.group-cb').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      if (e.target.checked) selectedIds.add(e.target.value);
      else selectedIds.delete(e.target.value);
      updateSelectedCount();
    });
  });

  updateSelectedCount();
}

function updateSelectedCount() {
  el('selectedCount').textContent = selectedIds.size;
  el('selectAllGroups').checked = allGroups.length > 0 && selectedIds.size === allGroups.length;
}

async function loadJobs() {
  try {
    const data = await apiFetch('/api/jobs');
    const list = el('jobsList');
    if (!data.jobs || data.jobs.length === 0) {
      list.innerHTML = '<p class="hint">Belum ada riwayat pengiriman.</p>';
      return;
    }

    list.innerHTML = data.jobs
      .map((job) => {
        const waktu = job.scheduleTime
          ? new Date(job.scheduleTime).toLocaleString('id-ID')
          : 'Kirim Langsung';
        const statusLabel =
          job.status === 'pending'
            ? 'Menunggu Jadwal'
            : job.status === 'running'
            ? `Mengirim (${job.sent}/${job.total})`
            : `Selesai (${job.sent} terkirim, ${job.failed} gagal)`;

        return `
          <div class="job-item">
            <div class="row-between">
              <strong>${statusLabel}</strong>
              <span class="hint">${waktu}</span>
            </div>
            <div class="job-msg">${escapeHtml(job.message)}</div>
            <div class="row-between">
              <span class="hint">Target: ${job.total} grup | Jeda: ${job.delaySeconds} dtk</span>
              ${
                job.status === 'pending'
                  ? `<button class="btn-danger" onclick="cancelJob('${escapeHtml(job.id)}')">Batalkan</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  } catch (_) {}
}

window.cancelJob = async (id) => {
  try {
    await apiFetch(`/api/jobs/${id}`, { method: 'DELETE' });
    loadJobs();
  } catch (err) {
    alert(err.message);
  }
};

// Event Listeners
el('apiKeyInput').value = getApiKey();
el('saveKeyBtn').addEventListener('click', () => {
  localStorage.setItem('wa_api_key', el('apiKeyInput').value.trim());
  checkStatus();
});

el('selectAllGroups').addEventListener('change', (e) => {
  if (e.target.checked) {
    allGroups.forEach((g) => selectedIds.add(g.id));
  } else {
    selectedIds.clear();
  }
  renderGroups();
});

el('searchGroup').addEventListener('input', renderGroups);
el('refreshGroupsBtn').addEventListener('click', loadGroups);
el('refreshJobsBtn').addEventListener('click', loadJobs);

el('logoutBtn').addEventListener('click', async () => {
  if (!confirm('Putuskan nomor WhatsApp ini?')) return;
  await apiFetch('/api/logout', { method: 'POST' });
  hasLoadedGroups = false;
  allGroups = [];
  selectedIds.clear();
  renderGroups();
  checkStatus();
});

el('sendBtn').addEventListener('click', async () => {
  const feedback = el('feedbackMsg');
  const message = el('messageInput').value.trim();
  const scheduleRaw = el('scheduleInput').value;
  const delaySeconds = Number(el('delayInput').value) || 6;

  if (selectedIds.size === 0) {
    feedback.textContent = 'Pilih minimal 1 grup terlebih dahulu.';
    feedback.style.color = '#dc2626';
    return;
  }
  if (!message) {
    feedback.textContent = 'Isi pesan tidak boleh kosong.';
    feedback.style.color = '#dc2626';
    return;
  }

  // Konversi waktu lokal browser (WIB) ke ISO UTC agar sinkron dengan server Render
  const scheduleTime = scheduleRaw ? new Date(scheduleRaw).toISOString() : null;

  el('sendBtn').disabled = true;
  feedback.textContent = 'Mengirim perintah ke server...';
  feedback.style.color = '#475569';

  try {
    await apiFetch('/api/send', {
      method: 'POST',
      body: JSON.stringify({
        groupIds: Array.from(selectedIds),
        message,
        scheduleTime,
        delaySeconds,
      }),
    });

    feedback.textContent = scheduleTime
      ? 'Jadwal berhasil disimpan.'
      : 'Pengiriman massal dimulai di latar belakang.';
    feedback.style.color = '#16a34a';
    el('messageInput').value = '';
    el('scheduleInput').value = '';
    loadJobs();
  } catch (err) {
    feedback.textContent = err.message;
    feedback.style.color = '#dc2626';
  } finally {
    el('sendBtn').disabled = false;
  }
});

// Cek status otomatis setiap 5 detik
checkStatus();
setInterval(checkStatus, 5000);
