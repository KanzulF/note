const URL_SB = 'https://vhhiqaefnqxzromvruwk.supabase.co';
const KEY = 'sb_publishable_jSus7qxtteH9ayFBKq3iuA_2-wyeSjK';   // kunci publik; data dijaga login + RLS
const $ = id => document.getElementById(id);
const waktu = v => (v ? new Date(v).getTime() : 0);
const kosong = () => ({ sesi: null, tugas: [], hapus: [], isi: '', kirim: false, dasar: 0 });
let D = kosong();
try { D = { ...kosong(), ...JSON.parse(localStorage.getItem('note')) }; } catch {}
const simpan = () => { try { localStorage.setItem('note', JSON.stringify(D)); } catch {} };
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

class PerluMasuk extends Error {}
async function panggil(method, path, body, prefer, token = D.sesi?.access) {
  const h = { apikey: KEY, 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  if (prefer) h.Prefer = prefer;
  const r = await fetch(URL_SB + path, { method, headers: h, body: body && JSON.stringify(body), cache: 'no-store' });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error(t), { code: r.status });
  return t ? JSON.parse(t) : null;
}
const jadikanSesi = s => ({ access: s.access_token, refresh: s.refresh_token, sampai: Date.now() + (s.expires_in - 90) * 1000 });
async function pastikanSesi() {
  if (Date.now() < D.sesi.sampai) return;
  try { D.sesi = jadikanSesi(await panggil('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: D.sesi.refresh }, null, null)); simpan(); }
  catch (e) { if ([400, 401, 403].includes(e.code)) throw new PerluMasuk(); throw e; }
}

let sibuk = false, ulang = false;
async function sinkron() {
  if (!D.sesi) return;
  if (sibuk) { ulang = true; return; }
  sibuk = true;
  try {
    await pastikanSesi();
    const kotor = new Map(D.tugas.filter(t => t.kirim).map(t => [t.id, { ...t }]));
    const hapus = [...D.hapus], isi = D.isi, kirim = D.kirim, dasar = D.dasar;
    if (hapus.length) await panggil('DELETE', `/rest/v1/tugas?id=in.(${hapus.join(',')})`);
    const baris = await panggil('GET', '/rest/v1/tugas?select=id,teks,selesai,diubah&order=diubah');
    const penuh = baris.length >= 1000;
    const jauh = new Map(baris.map(r => [r.id, { id: r.id, teks: r.teks, selesai: r.selesai, waktu: waktu(r.diubah) }]));
    const dorong = [];
    for (const t of kotor.values()) if (!jauh.has(t.id) || jauh.get(t.id).waktu < t.waktu) {
      dorong.push({ id: t.id, teks: t.teks, selesai: t.selesai, diubah: new Date(t.waktu).toISOString() });
      jauh.set(t.id, { id: t.id, teks: t.teks, selesai: t.selesai, waktu: t.waktu });
    }
    if (dorong.length) await panggil('POST', '/rest/v1/tugas?on_conflict=id', dorong, 'resolution=merge-duplicates,return=minimal');
    let [c] = await panggil('GET', '/rest/v1/catatan?select=isi,diubah');
    if (kirim && c?.isi !== isi) {
      // dua sisi sama-sama berubah: gabung, jangan buang
      const baru = c?.isi && waktu(c.diubah) !== dasar ? (isi ? `${c.isi}\n\n--- dari HP ---\n${isi}` : c.isi) : isi;
      [c] = await panggil('POST', '/rest/v1/catatan?on_conflict=user_id', [{ isi: baru, diubah: new Date().toISOString() }], 'resolution=merge-duplicates,return=representation');
    }
    // gabungkan ke data lokal; yang berubah selama sinkron dibiarkan dan dikirim putaran berikutnya
    if (!D.sesi) return;
    D.hapus = D.hapus.filter(i => !hapus.includes(i));
    const ada = new Set();
    D.tugas = D.tugas.filter(t => {
      ada.add(t.id);
      if (t.kirim && kotor.get(t.id)?.waktu !== t.waktu) return true;
      const r = jauh.get(t.id);
      if (!r) return penuh;
      Object.assign(t, r, { kirim: false });
      return true;
    });
    for (const r of jauh.values()) if (!ada.has(r.id) && !D.hapus.includes(r.id)) D.tugas.push({ ...r, kirim: false });
    if (D.isi === isi) {
      D.dasar = waktu(c?.diubah); D.kirim = false;
      if (c && c.isi !== isi) { D.isi = c.isi; tulisCatatan(); }
    } else if (c && c.isi === isi) D.dasar = waktu(c.diubah);
    simpan(); gambar(); status('Tersinkron');
  } catch (e) {
    if (e instanceof PerluMasuk) { D.sesi = null; simpan(); $('pesan').textContent = 'Sesi berakhir. Masuk lagi.'; gambar(); }
    else { if (e.code === 401 && D.sesi) D.sesi.sampai = 0; status(e.code ? 'Gagal sinkron, dicoba lagi' : 'Offline, disinkron nanti'); }
  } finally { sibuk = false; if (ulang) { ulang = false; setTimeout(sinkron, 200); } }
}

const status = t => { $('status').textContent = t; };
function tulisCatatan() {
  const el = $('catatan'), p = el.selectionStart;
  el.value = D.isi;
  if (document.activeElement === el) el.setSelectionRange(p, p);
}
let gambarTerakhir = '';
function gambar() {
  $('masuk').hidden = !!D.sesi; $('isi').hidden = !D.sesi;
  const urut = [...D.tugas].sort((a, b) => a.selesai - b.selesai || a.waktu - b.waktu);
  const tanda = JSON.stringify(urut.map(t => [t.id, t.teks, t.selesai]));
  if (tanda === gambarTerakhir) return;
  gambarTerakhir = tanda;
  $('daftar').replaceChildren(...urut.map(t => {
    const li = document.createElement('li'), l = document.createElement('label'), c = document.createElement('input'), s = document.createElement('span'), x = document.createElement('button');
    c.type = 'checkbox'; c.checked = t.selesai; s.textContent = t.teks; li.className = t.selesai ? 'selesai' : '';
    x.textContent = '×'; x.setAttribute('aria-label', 'Hapus ' + t.teks);
    c.onchange = () => ubah(() => { const a = D.tugas.find(k => k.id === t.id); if (a) Object.assign(a, { selesai: c.checked, waktu: Date.now(), kirim: true }); });
    x.onclick = () => ubah(() => buang([t.id]));
    l.append(c, s); li.append(l, x); return li;
  }));
  const n = urut.filter(t => !t.selesai).length;
  $('jumlah').textContent = n ? `${n} belum selesai` : urut.length ? 'Semua selesai' : '';
  $('bersih').hidden = n === urut.length;
}
const buang = ids => { D.tugas = D.tugas.filter(t => !ids.includes(t.id)); D.hapus.push(...ids); };
function ubah(f) { f(); simpan(); gambar(); sinkron(); }

$('tambah').onsubmit = e => {
  e.preventDefault();
  const teks = $('baru').value.trim(); if (!teks) return;
  $('baru').value = '';
  ubah(() => D.tugas.push({ id: uuid(), teks, selesai: false, waktu: Date.now(), kirim: true }));
};
$('bersih').onclick = () => ubah(() => buang(D.tugas.filter(t => t.selesai).map(t => t.id)));
let tunda;
$('catatan').oninput = () => { D.isi = $('catatan').value; D.kirim = true; simpan(); clearTimeout(tunda); tunda = setTimeout(sinkron, 900); };
$('masuk').onsubmit = async e => {
  e.preventDefault();
  const b = e.target.querySelector('button'); b.disabled = true; $('pesan').textContent = 'Masuk…';
  try {
    const s = jadikanSesi(await panggil('POST', '/auth/v1/token?grant_type=password', { email: $('email').value.trim(), password: $('sandi').value }, null, null));
    D.sesi = s; D.tugas.forEach(t => { t.kirim = true; }); D.hapus = []; D.dasar = 0; D.kirim = !!D.isi;
    $('sandi').value = ''; $('pesan').textContent = ''; simpan(); tulisCatatan(); gambar(); status('Menyinkron…'); sinkron();
  } catch (err) { $('pesan').textContent = !err.code ? 'Tidak bisa tersambung. Cek internet.' : /not_confirmed/.test(err.message) ? 'Email belum dikonfirmasi di Supabase.' : 'Email atau password salah.'; }
  b.disabled = false;
};
$('keluar').onclick = () => {
  const belum = D.kirim || D.hapus.length || D.tugas.some(t => t.kirim);
  if (!confirm(belum ? 'Ada perubahan yang belum tersinkron dan akan hilang dari HP ini. Tetap keluar?' : 'Keluar dari HP ini?')) return;
  D = kosong(); simpan(); gambarTerakhir = ''; tulisCatatan(); gambar();
};
tulisCatatan(); gambar(); sinkron();
setInterval(() => { if (!document.hidden) sinkron(); }, 6000);
document.addEventListener('visibilitychange', () => sinkron());
addEventListener('online', sinkron);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
