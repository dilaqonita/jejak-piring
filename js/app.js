/* JEJAK PIRING: antarmuka purwarupa. Logika deteksi ada di js/logic.js. */
(function () {
  "use strict";

  const JP = window.JP;
  const $app = document.getElementById("app");
  const KEY = "jejakpiring.v1";
  const DEVKEY = "jejakpiring.device";
  const MIN = JP.MIN;
  const HOUR = JP.HOUR;

  /* ================= Penyimpanan ================= */

  function emptyState() {
    return { batches: [], reports: [], events: [] };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.batches)) return s;
    } catch (e) { /* abaikan */ }
    return emptyState();
  }
  let state = load();
  function save() {
    localStorage.setItem(KEY, JSON.stringify(state));
  }
  function rid() {
    return Math.random().toString(36).slice(2, 10);
  }
  function deviceId() {
    let d = localStorage.getItem(DEVKEY);
    if (!d) { d = rid(); localStorage.setItem(DEVKEY, d); }
    return d;
  }
  function switchDevice() {
    const d = rid();
    localStorage.setItem(DEVKEY, d);
    return d;
  }

  /* ================= Utilitas ================= */

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const now = () => Date.now();
  const t = JP.fmtTime;

  let toastTimer = 0;
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function getBatch(id) {
    return state.batches.find((b) => b.id === id);
  }
  function log(batchId, type, text, at) {
    state.events.push({ batchId, type, text, at: at || now() });
  }
  function evalBatch(b) {
    return JP.evaluate(b, state.reports);
  }
  function levelOf(b) {
    if (b.cleared) return "diverifikasi";
    return evalBatch(b).level;
  }
  const LEVEL = {
    aman: { cls: "aman", text: "Aman" },
    pantau: { cls: "pantau", text: "Pantau" },
    waspada: { cls: "waspada", text: "Waspada" },
    tahan: { cls: "tahan", text: "Klaster: ditahan" },
    diverifikasi: { cls: "aman", text: "Diverifikasi aman" },
  };
  const SEVERITY = { tahan: 4, waspada: 3, pantau: 2, diverifikasi: 1, aman: 0 };
  function chip(level) {
    const l = LEVEL[level] || LEVEL.aman;
    return `<span class="chip ${l.cls}">${l.text}</span>`;
  }
  function deliveryChip(s) {
    if (s.decision === "disajikan") return `<span class="chip aman">Diterima ${t(s.arrivedAt)}</span>`;
    if (s.decision === "lewat") return `<span class="chip lewat">Lewat batas, ditahan</span>`;
    if (s.decision === "ditahan") return `<span class="chip ditahan">Ditahan: klaster</span>`;
    return `<span class="chip netral">Dalam perjalanan</span>`;
  }

  function toLocalInput(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function baseUrl() {
    return location.href.split("#")[0];
  }
  function labelUrl(b, k) {
    return baseUrl() + "#/b/" + JP.encodeLabel(b, k);
  }
  function qrSvg(text) {
    const qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }

  /** Simpan batch dari dapur atau dari QR yang dipindai. Data kedatangan yang sudah ada dipertahankan. */
  function upsertBatch(b) {
    const ex = getBatch(b.id);
    if (ex) return ex;
    const nb = {
      id: b.id,
      sppg: b.sppg,
      menu: b.menu,
      cookedAt: b.cookedAt,
      deadline: b.deadline,
      createdAt: b.createdAt || now(),
      schools: b.schools.map((s) => ({ name: s.name, porsi: s.porsi, arrivedAt: s.arrivedAt || null, decision: s.decision || null })),
      flags: {},
      cleared: false,
    };
    state.batches.push(nb);
    return nb;
  }

  /** Setelah laporan masuk: catat eskalasi dan tahan batch di sekolah yang belum makan. */
  function escalate(b) {
    const e = evalBatch(b);
    b.flags = b.flags || {};
    if (e.firstAt && !b.flags.first) {
      b.flags.first = true;
      const r = state.reports.filter((x) => x.batchId === b.id && !x.dup && JP.isGI(x)).sort((a, c) => a.at - c.at)[0];
      log(b.id, "laporan", `Laporan gejala pertama masuk dari ${r ? r.school : "sekolah"}`, e.firstAt);
    }
    if (e.waspadaAt && !b.flags.waspada) {
      b.flags.waspada = true;
      log(b.id, "waspada", "Ambang waspada terlampaui. Puskesmas dan sekolah dikabari, distribusi tetap berjalan.", e.waspadaAt);
    }
    if (e.tahanAt && !b.flags.tahan) {
      b.flags.tahan = true;
      const held = b.schools.filter((s) => !s.arrivedAt && !s.decision);
      held.forEach((s) => (s.decision = "ditahan"));
      log(b.id, "tahan", `Tingkat tahan: klaster dari ${e.devices} perangkat. Batch ditahan di ${held.length} sekolah yang belum makan.`, e.tahanAt);
      log(b.id, "info", "Dinas Kesehatan dan BGN diberi tahu otomatis.", e.tahanAt);
    }
  }

  /* ================= Skenario demo ================= */

  function seedSidoarjo() {
    const n = now();
    const ids = state.batches.map((b) => b.id);
    const cooked = n - (5 * HOUR + 50 * MIN);
    const b = upsertBatch({
      id: JP.newBatchId(n, ids),
      sppg: "SPPG Karangrejo 01",
      menu: ["Nasi putih", "Ayam suwir", "Tumis buncis", "Pisang"],
      cookedAt: cooked,
      deadline: n - 110 * MIN,
      createdAt: cooked + 40 * MIN,
      schools: [
        { name: "SDN Karangrejo 5", porsi: 320, arrivedAt: cooked + 2 * HOUR + 12 * MIN, decision: "disajikan" },
        { name: "SMPN 1 Karangrejo", porsi: 450 },
      ],
    });
    log(b.id, "dibuat", "Batch dibuat dan 770 label QR dicetak di dapur.", b.createdAt);
    log(b.id, "tiba", "Diterima SDN Karangrejo 5, masih sebelum batas konsumsi.", b.schools[0].arrivedAt);
    save();
    location.hash = `#/tiba/${b.id}/1`;
  }

  function seedKlaster() {
    const n = now();
    const ids = state.batches.map((b) => b.id);
    const cooked = n - 4 * HOUR;
    const b = upsertBatch({
      id: JP.newBatchId(n, ids),
      sppg: "SPPG Karangrejo 01",
      menu: ["Nasi kuning", "Telur balado", "Sayur sop", "Jeruk"],
      cookedAt: cooked,
      deadline: n + 75 * MIN,
      createdAt: cooked + 30 * MIN,
      schools: [
        { name: "SDN Karangrejo 3", porsi: 420, arrivedAt: n - 3 * HOUR - 20 * MIN, decision: "disajikan" },
        { name: "SDN Sumberan 1", porsi: 380 },
        { name: "MI Nurul Huda", porsi: 350 },
      ],
    });
    log(b.id, "dibuat", "Batch dibuat dan 1.150 label QR dicetak di dapur.", b.createdAt);
    log(b.id, "tiba", "Diterima SDN Karangrejo 3, masih sebelum batas konsumsi.", b.schools[0].arrivedAt);
    // 14 laporan dari 9 perangkat dalam 47 menit
    const plan = [
      [50, "d1", ["mual"], 1, "siswa"],
      [44, "d2", ["mual", "pusing"], 1, "siswa"],
      [40, "d3", ["mual", "muntah"], 1, "ortu"],
      [37, "d1", ["muntah"], 1, "siswa"],
      [33, "d4", ["mual", "sakit_perut"], 1, "siswa"],
      [30, "d5", ["mual", "muntah", "sakit_perut"], 3, "guru"],
      [27, "d6", ["mual"], 1, "ortu"],
      [24, "d2", ["sakit_perut"], 1, "siswa"],
      [20, "d7", ["mual", "muntah"], 1, "siswa"],
      [16, "d8", ["mual", "diare"], 1, "ortu"],
      [12, "d3", ["muntah", "sakit_perut"], 1, "ortu"],
      [9, "d9", ["mual"], 1, "siswa"],
      [6, "d4", ["mual", "muntah"], 1, "siswa"],
      [3, "d6", ["sakit_perut"], 1, "ortu"],
    ];
    const onsets = ["lt30", "30to60", "gt60"];
    plan.forEach(([ago, dev, sym, persons, role], i) => {
      state.reports.push({
        id: rid(), batchId: b.id, school: "SDN Karangrejo 3", at: n - ago * MIN,
        symptoms: sym, onset: onsets[i % 3], persons, role, device: b.id + "-" + dev, dup: false,
      });
    });
    escalate(b);
    save();
    location.hash = `#/dasbor/${b.id}`;
  }

  function resetAll() {
    if (!confirm("Hapus semua data demo di perangkat ini?")) return;
    state = emptyState();
    save();
    toast("Data demo dihapus.");
    render();
  }

  /* ================= Router ================= */

  let actions = {};
  let cleanup = null;

  function route() {
    const h = location.hash.replace(/^#\/?/, "");
    return h ? h.split("/") : [];
  }

  function setNav(name) {
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === name));
  }

  function render() {
    if (cleanup) { cleanup(); cleanup = null; }
    actions = {};
    const [p, a, b] = route();
    const views = {
      "": viewHome,
      dapur: viewDapur,
      label: () => viewLabels(a),
      sekolah: viewSekolah,
      b: () => viewQrLanding(a),
      tiba: () => viewTiba(a, Number(b)),
      lapor: () => (a ? viewLapor(a, Number(b)) : viewLaporPick()),
      dasbor: () => viewDasbor(a),
    };
    const v = views[p || ""] || viewHome;
    setNav({ label: "dapur", b: "sekolah", tiba: "sekolah" }[p] || p || "");
    $app.innerHTML = v();
    if (typeof afterRender === "function") { const fn = afterRender; afterRender = null; fn(); }
    window.scrollTo(0, 0);
  }
  let afterRender = null;

  $app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el || !actions[el.dataset.action]) return;
    e.preventDefault();
    actions[el.dataset.action](el);
  });
  window.addEventListener("hashchange", render);

  /* ================= Beranda ================= */

  function viewHome() {
    actions.sidoarjo = seedSidoarjo;
    actions.klaster = seedKlaster;
    actions.reset = resetAll;
    return `
      <section class="hero">
        <div class="eyebrow" style="color:rgba(255,255,255,.7)">Purwarupa esai AKSI 2026</div>
        <h1 style="margin-top:8px">Setiap piring meninggalkan jejak. Negara cukup membacanya.</h1>
        <p>JEJAK PIRING menautkan setiap batch Makan Bergizi Gratis ke kode QR. Sekolah memindainya saat makanan tiba, warga memakainya untuk melapor gejala tanpa identitas, dan sistem menahan batch yang sama begitu klaster terbaca.</p>
        <div class="row" style="margin-top:20px">
          <button class="btn" style="background:#fff;color:var(--navy)" data-action="sidoarjo">Coba skenario: makanan tiba terlambat</button>
          <button class="btn" style="background:rgba(255,255,255,.14)" data-action="klaster">Coba skenario: klaster gejala</button>
        </div>
      </section>

      <div class="grid g4 roles">
        ${roleCard(1, "#/dapur", "Dapur SPPG", "Buat batch, isi batas konsumsi, lalu cetak label QR untuk setiap sekolah tujuan.")}
        ${roleCard(2, "#/sekolah", "Sekolah", "Pindai label saat makanan tiba. Lewat batas konsumsi berarti penyajian ditahan.")}
        ${roleCard(3, "#/lapor", "Lapor gejala", "Siswa, guru, atau orang tua melapor dalam tiga langkah. Tanpa nama, tanpa nomor HP.")}
        ${roleCard(4, "#/dasbor", "Dasbor", "Puskesmas, dinas kesehatan, dan BGN melihat klaster per batch secara langsung.")}
      </div>

      <div class="grid g2" style="margin-top:16px">
        <div class="card">
          <h2>Cara mencoba dalam dua menit</h2>
          <ol class="stack" style="padding-left:20px;margin:14px 0 0">
            <li>Tekan <b>skenario makanan tiba terlambat</b>. Layar sekolah langsung menahan penyajian karena batas konsumsi pukul ${t(now() - 110 * MIN)} sudah lewat.</li>
            <li>Tekan <b>skenario klaster gejala</b>. Dasbor menampilkan 14 laporan dari 9 perangkat dan batch yang sama otomatis ditahan di dua sekolah lain.</li>
            <li>Buat batch sendiri di <b>Dapur SPPG</b>, cetak labelnya, lalu pindai QR dengan kamera ponsel untuk melapor gejala.</li>
          </ol>
        </div>
        <div class="card">
          <h2>Aturan deteksi</h2>
          <ul class="rules" style="padding-left:18px;margin:12px 0 0">
            <li><b>Waspada</b>: dua orang atau lebih melaporkan gejala pencernaan serupa pada batch yang sama (definisi KLB, Permenkes 2/2013). Puskesmas dikabari, distribusi tetap berjalan.</li>
            <li><b>Tahan</b>: dalam enam jam, laporan datang dari minimal tiga perangkat berbeda dan mencakup 1% porsi batch atau lima laporan. Batch ditahan di sekolah yang belum makan.</li>
            <li>Laporan berisi sama dari satu perangkat dalam 10 menit dihitung sekali.</li>
          </ul>
          <div class="row" style="margin-top:16px">
            <span class="muted small">${state.batches.length} batch, ${state.reports.length} laporan tersimpan di perangkat ini.</span>
            <span class="spacer"></span>
            <button class="btn ghost sm" data-action="reset">Hapus data demo</button>
          </div>
        </div>
      </div>`;
  }
  function roleCard(n, href, title, text) {
    return `<a class="card role" href="${href}"><div class="num">${n}</div><h3>${title}</h3><p>${text}</p></a>`;
  }

  /* ================= Dapur ================= */

  function viewDapur() {
    const n = now();
    const cooked = Math.floor(n / (5 * MIN)) * 5 * MIN;
    actions["add-school"] = () => {
      const wrap = document.getElementById("schools");
      wrap.insertAdjacentHTML("beforeend", schoolRow("", ""));
    };
    actions["del-school"] = (el) => {
      const rows = document.querySelectorAll("#schools .school-row");
      if (rows.length > 1) el.closest(".school-row").remove();
    };
    afterRender = () => {
      document.getElementById("batch-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const f = e.target;
        const cookedAt = new Date(f.cooked.value).getTime();
        const deadline = new Date(f.deadline.value).getTime();
        const schools = [...document.querySelectorAll("#schools .school-row")]
          .map((r) => ({ name: r.querySelector("[name=sname]").value.trim(), porsi: parseInt(r.querySelector("[name=sporsi]").value, 10) || 0 }))
          .filter((s) => s.name && s.porsi > 0);
        if (!f.sppg.value.trim()) return toast("Isi nama SPPG.");
        if (!(deadline > cookedAt)) return toast("Batas konsumsi harus setelah waktu selesai masak.");
        if (!schools.length) return toast("Tambahkan minimal satu sekolah tujuan dengan jumlah porsi.");
        const b = upsertBatch({
          id: JP.newBatchId(now(), state.batches.map((x) => x.id)),
          sppg: f.sppg.value.trim(),
          menu: f.menu.value.split(",").map((s) => s.trim()).filter(Boolean),
          cookedAt, deadline, schools,
        });
        const total = JP.totalPorsi(b);
        log(b.id, "dibuat", `Batch dibuat dan ${total.toLocaleString("id-ID")} label QR dicetak di dapur.`);
        save();
        location.hash = `#/label/${b.id}`;
      });
    };
    const list = [...state.batches].sort((a, b) => b.createdAt - a.createdAt);
    return `
      <div class="page-head">
        <div><div class="eyebrow">Peran 1</div><h1>Dapur SPPG</h1><p>Setiap batch mendapat kode QR berisi identitas SPPG, menu, waktu selesai masak, batas konsumsi, dan sekolah tujuan. Kode dicetak pada label yang sudah ada.</p></div>
      </div>
      <div class="grid g2">
        <form class="card stack" id="batch-form" autocomplete="off">
          <h2>Batch baru</h2>
          <label class="field"><span>Nama SPPG</span><input type="text" name="sppg" value="SPPG Karangrejo 01" required></label>
          <label class="field"><span>Menu (pisahkan dengan koma)</span><input type="text" name="menu" value="Nasi putih, Ayam suwir, Tumis buncis, Pisang"></label>
          <div class="grid g2" style="gap:12px">
            <label class="field"><span>Selesai masak</span><input type="datetime-local" name="cooked" value="${toLocalInput(cooked)}" required></label>
            <label class="field"><span>Batas konsumsi</span><input type="datetime-local" name="deadline" value="${toLocalInput(cooked + 4 * HOUR)}" required></label>
          </div>
          <div>
            <div class="row" style="margin-bottom:6px"><b class="small">Sekolah tujuan dan porsi</b></div>
            <div id="schools" class="stack" style="--gap:8px">
              ${schoolRow("SMPN 1 Karangrejo", 450)}
              ${schoolRow("SDN Karangrejo 5", 320)}
            </div>
            <button type="button" class="btn ghost sm" style="margin-top:10px" data-action="add-school">+ Tambah sekolah</button>
          </div>
          <button class="btn block" type="submit">Simpan batch dan buat label QR</button>
        </form>
        <div class="card">
          <h2>Batch tersimpan</h2>
          ${list.length ? `<table class="list" style="margin-top:10px"><thead><tr><th>Batch</th><th>Batas</th><th>Status</th><th></th></tr></thead><tbody>
            ${list.map((b) => `<tr><td><b>${esc(b.id)}</b><div class="muted small">${esc(b.sppg)}</div></td><td class="mono">${t(b.deadline)}</td><td>${chip(levelOf(b))}</td><td style="text-align:right"><a class="btn ghost sm" href="#/label/${esc(b.id)}">Label QR</a></td></tr>`).join("")}
          </tbody></table>` : `<div class="empty">Belum ada batch. Isi formulir di samping atau coba skenario di beranda.</div>`}
        </div>
      </div>`;
  }
  function schoolRow(name, porsi) {
    return `<div class="school-row">
      <input type="text" name="sname" placeholder="Nama sekolah" value="${esc(name)}" aria-label="Nama sekolah">
      <input type="number" name="sporsi" min="1" placeholder="Porsi" value="${esc(porsi)}" aria-label="Porsi">
      <button type="button" class="icon-btn" data-action="del-school" aria-label="Hapus sekolah">&times;</button>
    </div>`;
  }

  /* ================= Label QR ================= */

  function viewLabels(id) {
    const b = getBatch(id);
    if (!b) return notFound();
    actions.print = () => window.print();
    return `
      <div class="page-head no-print">
        <div><div class="eyebrow">Label batch</div><h1>${esc(b.id)}</h1><p>Cetak dan tempel pada wadah kiriman. Kode yang sama dipindai sekolah saat makanan tiba dan dipakai warga untuk melapor gejala. Tempel juga di kelas agar siswa bisa melapor tanpa menghadap guru.</p></div>
        <div class="row"><button class="btn" data-action="print">Cetak label</button><a class="btn ghost" href="#/dapur">Kembali</a></div>
      </div>
      <div class="labels">
        ${b.schools.map((s, k) => {
          const url = labelUrl(b, k);
          return `<div class="label">
            <div>
              <h3>JEJAK PIRING</h3>
              <div class="id">${esc(b.id)}</div>
              <dl>
                <dt>SPPG</dt><dd>${esc(b.sppg)}</dd>
                <dt>Tujuan</dt><dd>${esc(s.name)}</dd>
                <dt>Porsi</dt><dd>${s.porsi}</dd>
                <dt>Selesai masak</dt><dd>${t(b.cookedAt)}</dd>
              </dl>
            </div>
            <div class="qr">${qrSvg(url)}</div>
            <div class="deadline"><span>Konsumsi sebelum</span><span>pukul ${t(b.deadline)}</span></div>
            <div class="hint">Pindai saat tiba. Pindai juga untuk melapor gejala tanpa identitas. <a class="no-print" href="#/b/${JP.encodeLabel(b, k)}">Simulasikan pindai</a></div>
          </div>`;
        }).join("")}
      </div>`;
  }

  /* ================= Pemindai ================= */

  let scan = null;
  function stopScanner() {
    if (!scan) return;
    cancelAnimationFrame(scan.raf);
    scan.stream.getTracks().forEach((tr) => tr.stop());
    scan = null;
  }
  function handleCode(data) {
    const i = data.indexOf("#/b/");
    if (i < 0) { toast("Kode ini bukan label JEJAK PIRING."); return false; }
    stopScanner();
    location.hash = data.slice(i);
    return true;
  }
  async function startScanner() {
    const video = document.getElementById("cam");
    const box = document.getElementById("scanbox");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast("Kamera tidak tersedia di peramban ini. Gunakan unggah foto atau simulasi pindai.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      box.querySelector(".placeholder") && box.querySelector(".placeholder").remove();
      video.hidden = false;
      video.srcObject = stream;
      video.setAttribute("playsinline", "");
      await video.play();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      scan = { stream, raf: 0 };
      const tick = () => {
        if (!scan) return;
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
          if (code && code.data && handleCode(code.data)) return;
        }
        scan.raf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      toast("Izin kamera ditolak atau kamera tidak ditemukan.");
    }
  }
  function decodeImageFile(file) {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      const code = window.jsQR(d.data, c.width, c.height, { inversionAttempts: "attemptBoth" });
      URL.revokeObjectURL(img.src);
      if (code && code.data) handleCode(code.data);
      else toast("QR tidak terbaca. Coba foto yang lebih dekat dan terang.");
    };
    img.src = URL.createObjectURL(file);
  }

  function pickList(target) {
    const rows = [];
    state.batches.forEach((b) => b.schools.forEach((s, k) => rows.push({ b, s, k })));
    rows.sort((x, y) => (x.s.arrivedAt ? 1 : 0) - (y.s.arrivedAt ? 1 : 0) || y.b.createdAt - x.b.createdAt);
    if (!rows.length) return `<div class="empty">Belum ada batch di perangkat ini. Buat di <a href="#/dapur">Dapur SPPG</a> atau coba skenario di <a href="#/">beranda</a>.</div>`;
    return `<table class="list"><thead><tr><th>Batch</th><th>Sekolah</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(({ b, s, k }) => `<tr><td><b>${esc(b.id)}</b><div class="muted small">batas ${t(b.deadline)}</div></td><td>${esc(s.name)}</td><td>${deliveryChip(s)}</td>
      <td style="text-align:right"><a class="btn ghost sm" href="${target === "lapor" ? `#/lapor/${esc(b.id)}/${k}` : `#/b/${JP.encodeLabel(b, k)}`}">${target === "lapor" ? "Lapor" : "Pindai"}</a></td></tr>`).join("")}
    </tbody></table>`;
  }

  function scannerCard() {
    actions.cam = startScanner;
    actions.upload = () => document.getElementById("qrfile").click();
    cleanup = stopScanner;
    afterRender = () => {
      document.getElementById("qrfile").addEventListener("change", (e) => {
        if (e.target.files[0]) decodeImageFile(e.target.files[0]);
        e.target.value = "";
      });
    };
    return `<div class="card stack">
      <h2>Pindai label</h2>
      <div class="scanner" id="scanbox"><video id="cam" hidden muted></video><div class="placeholder small">Kamera belum aktif</div><div class="frame"></div></div>
      <div class="row"><button class="btn" data-action="cam">Aktifkan kamera</button><button class="btn ghost" data-action="upload">Unggah foto label</button></div>
      <input type="file" id="qrfile" accept="image/*" hidden>
      <p class="muted small">Di ponsel, kamera bawaan juga bisa langsung membuka tautan dari QR.</p>
    </div>`;
  }

  /* ================= Sekolah ================= */

  function viewSekolah() {
    return `
      <div class="page-head"><div><div class="eyebrow">Peran 2</div><h1>Sekolah</h1><p>Guru piket memindai label saat menerima kiriman, sama seperti saat menghitung ompreng yang datang. Waktu tiba tercatat otomatis.</p></div></div>
      <div class="grid g2">
        ${scannerCard()}
        <div class="card"><h2>Simulasi pindai</h2><p class="muted small" style="margin:4px 0 10px">Tanpa kamera? Pilih kiriman di bawah seolah labelnya dipindai.</p>${pickList("sekolah")}</div>
      </div>`;
  }

  function viewQrLanding(code) {
    const dec = JP.decodeLabel(code || "");
    if (!dec) return `<div class="card empty"><h2>Kode tidak dikenali</h2><p style="margin-top:8px">Label ini bukan label JEJAK PIRING atau sudah rusak.</p></div>`;
    const b = upsertBatch(dec.batch);
    save();
    const s = b.schools[dec.schoolIndex];
    const lvl = levelOf(b);
    return `<div class="phone stack">
      <div class="card">
        <div class="eyebrow">Label terbaca</div>
        <h1 style="margin-top:4px">${esc(b.id)}</h1>
        <p class="muted" style="margin-top:4px">${esc(b.sppg)} untuk <b>${esc(s.name)}</b> (${s.porsi} porsi)</p>
        <div class="row" style="margin-top:12px">${chip(lvl)} ${deliveryChip(s)}</div>
        <p class="small" style="margin-top:12px">${esc(b.menu.join(", "))}</p>
        <p class="small muted">Selesai masak ${t(b.cookedAt)}, konsumsi sebelum pukul <b>${t(b.deadline)}</b></p>
      </div>
      <a class="btn block" href="#/tiba/${esc(b.id)}/${dec.schoolIndex}">Saya petugas sekolah: catat kedatangan</a>
      <a class="btn ghost block" href="#/lapor/${esc(b.id)}/${dec.schoolIndex}">Saya ingin melapor gejala</a>
    </div>`;
  }

  function viewTiba(id, k) {
    const b = getBatch(id);
    if (!b || !b.schools[k]) return notFound();
    const s = b.schools[k];
    if (!s.arrivedAt) {
      const lvl = levelOf(b);
      const res = JP.arrivalCheck(b, now(), lvl === "tahan" ? "tahan" : "aman");
      s.arrivedAt = now();
      s.decision = res.status === "aman" ? "disajikan" : res.status === "lewat" ? "lewat" : "ditahan";
      const msg = {
        disajikan: `Diterima ${s.name}, masih sebelum batas konsumsi.`,
        lewat: `Diterima ${s.name} terlambat ${JP.fmtDur(res.lateMs || 0)}. Penyajian ditahan otomatis.`,
        ditahan: `Kiriman ke ${s.name} ditahan karena klaster aktif pada batch ini.`,
      }[s.decision];
      log(b.id, s.decision === "disajikan" ? "tiba" : "tahan", msg, s.arrivedAt);
      save();
    }
    actions.kembalikan = () => { log(b.id, "info", `${s.name} menahan dan mengembalikan kiriman ke SPPG.`); save(); toast("Kiriman ditandai dikembalikan ke SPPG."); };
    actions.kabari = () => { log(b.id, "info", `${s.name} mengabari SPPG dan puskesmas.`); save(); toast("SPPG dan puskesmas sudah dikabari."); };
    const facts = `<div class="facts"><div><small>Tiba</small><b>${t(s.arrivedAt)}</b></div><div><small>Batas</small><b>${t(b.deadline)}</b></div><div><small>Porsi</small><b>${s.porsi}</b></div></div>`;
    let verdict;
    if (s.decision === "lewat") {
      verdict = `<div class="verdict lewat"><div class="eyebrow" style="color:rgba(255,255,255,.85)">Lewat batas konsumsi</div><div class="big">Terlambat ${JP.fmtDur(s.arrivedAt - b.deadline)}</div>${facts}</div>
        <div class="card stack"><p>Batch <b>${esc(b.id)}</b> dari ${esc(b.sppg)}. <b>Jangan disajikan ke siswa.</b></p>
        <label class="row small"><input type="checkbox" checked> Sampel disimpan untuk uji lab</label>
        <button class="btn red block" data-action="kembalikan">Tahan dan kembalikan</button>
        <button class="btn ghost block" data-action="kabari">Kabari SPPG dan puskesmas</button></div>`;
    } else if (s.decision === "ditahan") {
      verdict = `<div class="verdict ditahan"><div class="eyebrow" style="color:rgba(255,255,255,.85)">Batch ditahan</div><div class="big">Klaster gejala terdeteksi</div>${facts}</div>
        <div class="card stack"><p>Batch yang sama memicu laporan gejala di sekolah lain. <b>Jangan disajikan.</b> Simpan sampel dan tunggu arahan puskesmas.</p>
        <button class="btn red block" data-action="kembalikan">Tahan dan kembalikan</button></div>`;
    } else {
      verdict = `<div class="verdict aman"><div class="eyebrow" style="color:rgba(255,255,255,.85)">Aman disajikan</div><div class="big">Sisa ${JP.fmtDur(Math.max(0, b.deadline - s.arrivedAt))} sebelum batas</div>${facts}</div>
        <div class="card stack"><p>Kedatangan tercatat. Bila ada siswa yang merasa tidak enak badan setelah makan, mereka bisa melapor lewat kode QR yang sama.</p>
        <a class="btn ghost block" href="#/lapor/${esc(b.id)}/${k}">Buka halaman lapor</a></div>`;
    }
    return `<div class="phone stack"><div><div class="eyebrow">${esc(s.name)}</div><h1 style="margin-top:4px">Pindai kedatangan</h1></div>${verdict}
      <a class="btn ghost block" href="#/dasbor/${esc(b.id)}">Lihat di dasbor</a></div>`;
  }

  /* ================= Lapor gejala ================= */

  function viewLaporPick() {
    return `
      <div class="page-head"><div><div class="eyebrow">Peran 3</div><h1>Lapor gejala</h1><p>Pindai kode QR pada label atau poster kelas. Tautan halaman lapor juga bisa dibagikan lewat grup WhatsApp kelas, karena gejala bisa muncul setelah anak pulang.</p></div></div>
      <div class="grid g2">
        ${scannerCard()}
        <div class="card"><h2>Simulasi pindai</h2><p class="muted small" style="margin:4px 0 10px">Pilih batch dan sekolah seolah kodenya dipindai.</p>${pickList("lapor")}</div>
      </div>`;
  }

  let form = null;
  function viewLapor(id, k) {
    const b = getBatch(id);
    if (!b || !b.schools[k]) return notFound();
    const key = id + "/" + k;
    if (!form || form.key !== key) form = { key, step: 1, symptoms: [], onset: null, mode: "sendiri", persons: 2, role: "siswa", done: null };
    const s = b.schools[k];
    const rerender = () => { $app.innerHTML = laporBody(b, s, k); };

    actions.sym = (el) => {
      const v = el.dataset.v;
      form.symptoms = form.symptoms.includes(v) ? form.symptoms.filter((x) => x !== v) : [...form.symptoms, v];
      rerender();
    };
    actions.onset = (el) => { form.onset = el.dataset.v; rerender(); };
    actions.mode = (el) => { form.mode = el.dataset.v; rerender(); };
    actions.role = (el) => { form.role = el.dataset.v; rerender(); };
    actions.inc = () => { form.persons = Math.min(60, form.persons + 1); rerender(); };
    actions.dec = () => { form.persons = Math.max(2, form.persons - 1); rerender(); };
    actions.next = () => { form.step++; rerender(); window.scrollTo(0, 0); };
    actions.back = () => { form.step--; rerender(); };
    actions.send = () => {
      const r = {
        id: rid(), batchId: b.id, school: s.name, at: now(),
        symptoms: form.symptoms, onset: form.onset,
        persons: form.mode === "sendiri" ? 1 : form.persons, role: form.role, device: deviceId(),
      };
      r.dup = JP.isDuplicate(r, state.reports);
      state.reports.push(r);
      escalate(b);
      save();
      form.done = { dup: r.dup, level: levelOf(b) };
      form.step = 4;
      rerender();
    };
    actions.again = () => { form = null; render(); };
    actions.newdevice = () => { switchDevice(); form = null; render(); toast("Sekarang melapor sebagai perangkat simulasi baru."); };
    return laporBody(b, s, k);
  }

  function laporBody(b, s, k) {
    const f = form;
    const head = `<div class="row"><span class="chip pantau" style="background:var(--green-bg);color:var(--green)">Anonim</span><span class="spacer"></span><span class="muted small">${f.step <= 3 ? `Langkah ${f.step} dari 3` : "Selesai"}</span></div>
      <div class="steps">${[1, 2, 3].map((i) => `<i class="${i <= f.step ? "on" : ""}"></i>`).join("")}</div>`;
    const ctx = `<p class="muted small">Batch ${esc(b.id)} untuk ${esc(s.name)}: ${esc(b.menu.join(", "))}</p>`;
    let body = "";
    if (f.step === 1) {
      body = `<h1>Apa yang kamu rasakan setelah makan?</h1>${ctx}
        <div class="sym-grid" style="margin-top:16px">${JP.SYMPTOMS.map((x) => `<button class="toggle" data-action="sym" data-v="${x.id}" aria-pressed="${f.symptoms.includes(x.id)}">${x.label}</button>`).join("")}</div>
        <h3 style="margin:22px 0 8px">Mulai terasa sejak makan</h3>
        <div class="seg">${JP.ONSETS.map((x) => `<button class="toggle" data-action="onset" data-v="${x.id}" aria-pressed="${f.onset === x.id}">${x.label}</button>`).join("")}</div>
        <button class="btn block" style="margin-top:22px" data-action="next" ${f.symptoms.length && f.onset ? "" : "disabled"}>Lanjut</button>`;
    } else if (f.step === 2) {
      body = `<h1>Kamu melapor untuk siapa?</h1>
        <div class="seg" style="margin-top:16px"><button class="toggle" data-action="mode" data-v="sendiri" aria-pressed="${f.mode === "sendiri"}">Diri sendiri</button><button class="toggle" data-action="mode" data-v="banyak" aria-pressed="${f.mode === "banyak"}">Beberapa anak</button></div>
        ${f.mode === "banyak" ? `<div class="card" style="margin-top:14px"><p class="small muted">Guru dan orang tua dapat melapor untuk beberapa anak sekaligus, misalnya siswa SD yang tidak memegang ponsel.</p>
          <div class="stepper" style="margin-top:10px"><button data-action="dec" aria-label="Kurangi">&minus;</button><output>${f.persons}</output><button data-action="inc" aria-label="Tambah">+</button><span class="muted small">anak bergejala</span></div></div>` : ""}
        <h3 style="margin:22px 0 8px">Peranmu</h3>
        <div class="seg">${JP.ROLES.map((x) => `<button class="toggle" data-action="role" data-v="${x.id}" aria-pressed="${f.role === x.id}">${x.label}</button>`).join("")}</div>
        <div class="row" style="margin-top:22px"><button class="btn ghost" data-action="back">Kembali</button><span class="spacer"></span><button class="btn" data-action="next">Lanjut</button></div>`;
    } else if (f.step === 3) {
      const sy = f.symptoms.map((id) => JP.SYMPTOMS.find((x) => x.id === id).label).join(", ");
      const on = JP.ONSETS.find((x) => x.id === f.onset).label.toLowerCase();
      body = `<h1>Periksa sebelum mengirim</h1>
        <div class="card stack" style="margin-top:16px">
          <div><span class="muted small">Gejala</span><div><b>${esc(sy)}</b></div></div>
          <div><span class="muted small">Mulai terasa</span><div><b>${esc(on)} setelah makan</b></div></div>
          <div><span class="muted small">Jumlah orang</span><div><b>${f.mode === "sendiri" ? 1 : f.persons}</b> (${esc(JP.ROLES.find((x) => x.id === f.role).label.toLowerCase())})</div></div>
          <div><span class="muted small">Batch</span><div><b>${esc(b.id)}</b>, ${esc(s.name)}</div></div>
        </div>
        <div class="safe-note" style="margin-top:14px"><span aria-hidden="true">&#128274;</span><span><b>Identitasmu aman.</b> Nama, nomor induk siswa, dan nomor HP tidak diminta dan tidak disimpan. Laporan langsung diteruskan ke puskesmas tanpa melewati sekolah.</span></div>
        <div class="row" style="margin-top:22px"><button class="btn ghost" data-action="back">Kembali</button><span class="spacer"></span><button class="btn" data-action="send">Kirim laporan</button></div>`;
    } else {
      const lv = f.done.level;
      const status = lv === "tahan" ? "Klaster terdeteksi. Batch yang sama sudah ditahan di sekolah yang belum makan." : lv === "waspada" ? "Puskesmas sudah dikabari dan sedang memantau batch ini." : "Laporan tercatat dan dipantau.";
      body = `<div style="text-align:center;padding:12px 0">
          <div style="width:64px;height:64px;border-radius:50%;background:var(--green-bg);color:var(--green);display:grid;place-items:center;margin:0 auto;font-size:30px">&#10003;</div>
          <h1 style="margin-top:14px">Laporan terkirim</h1><p class="muted" style="margin-top:6px">Tanpa nama, tanpa nomor HP.</p></div>
        ${f.done.dup ? `<div class="safe-note" style="background:var(--amber-bg);color:#6b4500">Laporan yang sama dari perangkat ini sudah diterima beberapa menit lalu, jadi dihitung satu kali.</div>` : ""}
        <div class="card" style="margin-top:14px"><div class="row">${chip(lv)}</div><p class="small" style="margin-top:8px">${status}</p></div>
        <div class="card" style="margin-top:14px;border-style:dashed"><b class="small">Alat demo</b><p class="small muted" style="margin-top:4px">Untuk meniru laporan dari ponsel lain (misalnya orang tua siswa lain), ganti perangkat simulasi lalu laporkan lagi.</p>
          <div class="row" style="margin-top:10px"><button class="btn sm" data-action="newdevice">Lapor dari perangkat lain</button><a class="btn ghost sm" href="#/dasbor/${esc(b.id)}">Lihat dasbor</a></div></div>`;
    }
    return `<div class="phone"><div class="card">${head}${body}</div></div>`;
  }

  /* ================= Dasbor ================= */

  function viewDasbor(selId) {
    const n = now();
    const batches = state.batches;
    if (!batches.length) {
      actions.sidoarjo = seedSidoarjo;
      actions.klaster = seedKlaster;
      return `<div class="page-head"><div><div class="eyebrow">Peran 4</div><h1>Dasbor pusat kendali</h1></div></div>
        <div class="card empty"><h2>Belum ada data</h2><p style="margin:8px 0 16px">Muat skenario untuk melihat dasbor bekerja.</p>
        <div class="row" style="justify-content:center"><button class="btn" data-action="klaster">Skenario klaster gejala</button><button class="btn ghost" data-action="sidoarjo">Skenario makanan terlambat</button></div></div>`;
    }
    const evals = new Map(batches.map((b) => [b.id, evalBatch(b)]));
    const lvl = (b) => (b.cleared ? "diverifikasi" : evals.get(b.id).level);
    const sorted = [...batches].sort((a, b) => SEVERITY[lvl(b)] - SEVERITY[lvl(a)] || b.createdAt - a.createdAt);
    const sel = getBatch(selId) || sorted[0];
    const deliveries = batches.flatMap((b) => b.schools);
    const arrived = deliveries.filter((s) => s.arrivedAt).length;
    const goodReports = state.reports.filter((r) => !r.dup);
    const lastHour = goodReports.filter((r) => r.at > n - HOUR).length;
    const active = batches.filter((b) => lvl(b) === "tahan").length;
    const sppgCount = new Set(batches.map((b) => b.sppg)).size;

    actions.csv = downloadCsv;
    actions.tim = () => { log(sel.id, "info", "Puskesmas mengirim tim ke lokasi."); save(); toast("Tim puskesmas dikirim."); render(); };
    actions.clear = () => {
      if (!confirm("Tandai batch ini aman setelah diverifikasi puskesmas?")) return;
      sel.cleared = true;
      log(sel.id, "aman", "Puskesmas memverifikasi di lapangan: batch dinyatakan aman, penahanan dicabut.");
      save(); render();
    };

    return `
      <div class="page-head">
        <div><div class="eyebrow">Peran 4</div><h1>Dasbor pusat kendali</h1><p>Untuk puskesmas, dinas kesehatan, dan BGN. Data disimpan di bawah Kemenkes dan rekap per SPPG dibuka untuk publik.</p></div>
        <div class="muted small mono">Diperbarui ${t(n)}</div>
      </div>
      <div class="grid g4">
        ${kpi("Batch", batches.length, `dari ${sppgCount} SPPG`, "")}
        ${kpi("Terpindai saat tiba", deliveries.length ? Math.round((arrived / deliveries.length) * 100) + "%" : "0%", "target minimal 90%", "color:var(--green)")}
        ${kpi("Laporan gejala", goodReports.length, `+${lastHour} dalam 1 jam`, "color:var(--amber)")}
        ${kpi("Klaster aktif", active, active ? "perlu tindakan" : "tidak ada", active ? "color:var(--red)" : "")}
      </div>
      <div class="grid dash" style="margin-top:16px">
        <div>
          <div class="card">
            <h2>Batch</h2>
            <table class="list" style="margin-top:10px"><thead><tr><th>Batch</th><th>SPPG</th><th>Sekolah</th><th>Status</th></tr></thead><tbody>
              ${sorted.map((b) => `<tr class="click ${b.id === sel.id ? "sel" : ""}" onclick="location.hash='#/dasbor/${esc(b.id)}'"><td><b>${esc(b.id)}</b></td><td>${esc(b.sppg)}</td><td>${b.schools.length} sekolah, ${JP.totalPorsi(b).toLocaleString("id-ID")} porsi</td><td>${chip(lvl(b))}</td></tr>`).join("")}
            </tbody></table>
          </div>
          <div class="card">
            <div class="row"><h2>Rekap terbuka per SPPG</h2><span class="spacer"></span><button class="btn ghost sm" data-action="csv">Unduh CSV</button></div>
            <p class="muted small" style="margin-top:4px">Data agregat tanpa pengenal perangkat. Bisa diperiksa siapa saja, termasuk mahasiswa sebagai auditor independen.</p>
            ${rekapTable(evals)}
          </div>
        </div>
        ${detailCard(sel, evals.get(sel.id), lvl(sel))}
      </div>`;
  }
  function kpi(label, value, sub, style) {
    return `<div class="card kpi"><div class="k-label">${label}</div><div class="value">${value}</div><div class="sub" style="${style}">${sub}</div></div>`;
  }

  function rekapTable(evals) {
    const by = new Map();
    for (const b of state.batches) {
      const e = evals.get(b.id);
      const r = by.get(b.sppg) || { batch: 0, laporan: 0, orang: 0, klaster: 0 };
      r.batch++; r.laporan += e.reports; r.orang += e.persons; if (e.level === "tahan") r.klaster++;
      by.set(b.sppg, r);
    }
    return `<table class="list" style="margin-top:10px"><thead><tr><th>SPPG</th><th>Batch</th><th>Laporan</th><th>Orang bergejala</th><th>Klaster</th></tr></thead><tbody>
      ${[...by].map(([k, r]) => `<tr><td>${esc(k)}</td><td class="mono">${r.batch}</td><td class="mono">${r.laporan}</td><td class="mono">${r.orang}</td><td class="mono">${r.klaster}</td></tr>`).join("")}
    </tbody></table>`;
  }

  function detailCard(b, e, level) {
    const head = {
      tahan: `Klaster terdeteksi &middot; ${t(e.tahanAt)}`,
      waspada: `Waspada &middot; ${t(e.waspadaAt)}`,
      pantau: "Dipantau",
      aman: "Belum ada laporan",
      diverifikasi: "Diverifikasi aman",
    }[level];
    const cls = level === "diverifikasi" ? "aman" : level;
    const mins = e.firstAt ? Math.round(((e.lastAt || e.firstAt) - e.firstAt) / MIN) : 0;
    const maxSym = Math.max(1, ...Object.values(e.symptoms));
    const syms = JP.SYMPTOMS.filter((s) => e.symptoms[s.id] > 0);
    const events = state.events.filter((x) => x.batchId === b.id).sort((a, c) => a.at - c.at);
    const dot = { laporan: "amber", waspada: "amber", tahan: "red", aman: "green", tiba: "green" };
    const bk = JP.buckets(b, state.reports);
    const maxB = Math.max(3, ...bk.map((x) => x.count));
    const thrPct = (JP.RULES.waspadaPersons / maxB) * 100;
    return `<div class="card alert-card ${cls}">
      <div class="alert-head"><small>${head}</small><h2 style="margin-top:2px">Batch ${esc(b.id)}</h2></div>
      <div class="alert-body stack">
        <p class="muted small">${esc(b.sppg)}, ${esc(b.menu.join(", "))}</p>
        <div class="mini-stats"><div><b>${e.reports}</b><small>laporan</small></div><div><b>${e.devices}</b><small>perangkat</small></div><div><b>${e.firstAt ? mins + "'" : "-"}</b><small>sejak awal</small></div></div>
        ${syms.length ? `<div>${syms.map((s) => `<div class="bar-row"><span>${s.label}</span><div class="bar"><i style="width:${(e.symptoms[s.id] / maxSym) * 100}%"></i></div><b class="mono">${e.symptoms[s.id]}</b></div>`).join("")}</div>` : ""}
        <div><h3>Distribusi</h3><table class="list" style="margin-top:4px">${b.schools.map((s) => `<tr><td>${esc(s.name)}<div class="muted small">${s.porsi} porsi</div></td><td style="text-align:right">${deliveryChip(s)}</td></tr>`).join("")}</table></div>
        ${events.length ? `<div><h3>Linimasa</h3><ul class="timeline" style="margin-top:6px">${events.map((x) => `<li><span class="mono muted">${t(x.at)}</span><span class="dot ${dot[x.type] || ""}"></span><span>${esc(x.text)}</span></li>`).join("")}</ul></div>` : ""}
        ${bk.length ? `<div><div class="row"><h3>Laporan gejala per 15 menit</h3><span class="spacer"></span><span class="small" style="color:var(--amber);font-weight:700">- - - ambang waspada</span></div>
          <div class="chart"><div class="thr" style="bottom:${thrPct}%"></div>${bk.map((x) => `<div class="col">${x.count ? `<b>${x.count}</b>` : ""}<i style="height:${(x.count / maxB) * 100}%"></i></div>`).join("")}</div>
          <div class="chart-x">${bk.map((x) => `<span>${t(x.start)}</span>`).join("")}</div></div>` : ""}
        <div class="rules small">Ambang tahan batch ini: laporan dari minimal 3 perangkat dan ${e.pctThreshold} orang (1% dari ${JP.totalPorsi(b).toLocaleString("id-ID")} porsi) atau 5 laporan, dalam 6 jam.</div>
        ${level === "tahan" ? `<div class="row"><button class="btn red" data-action="tim">Kirim tim puskesmas</button><button class="btn ghost" data-action="clear">Verifikasi aman</button></div>` : ""}
      </div>
    </div>`;
  }

  function downloadCsv() {
    const rows = [["sppg", "batch", "sekolah", "porsi", "status_kedatangan", "waktu_tiba", "batas_konsumsi", "laporan_gejala_batch", "orang_bergejala_batch", "tingkat_batch"]];
    for (const b of state.batches) {
      const e = evalBatch(b);
      for (const s of b.schools) {
        rows.push([b.sppg, b.id, s.name, s.porsi, s.decision || "dalam_perjalanan", s.arrivedAt ? new Date(s.arrivedAt).toISOString() : "", new Date(b.deadline).toISOString(), e.reports, e.persons, b.cleared ? "diverifikasi" : e.level]);
      }
    }
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "rekap-jejak-piring.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function notFound() {
    return `<div class="card empty"><h2>Batch tidak ditemukan di perangkat ini</h2><p style="margin-top:8px">Pindai labelnya untuk memuat data, atau buka <a href="#/">beranda</a>.</p></div>`;
  }

  render();
})();
