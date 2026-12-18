/*
 * JEJAK PIRING: logika inti (tanpa DOM).
 * Dipakai oleh aplikasi di browser (window.JP) dan oleh pengujian di Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JP = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;

  const SYMPTOMS = [
    { id: "mual", label: "Mual", gi: true },
    { id: "muntah", label: "Muntah", gi: true },
    { id: "sakit_perut", label: "Sakit perut", gi: true },
    { id: "diare", label: "Diare", gi: true },
    { id: "pusing", label: "Pusing", gi: false },
    { id: "demam", label: "Demam", gi: false },
  ];
  const GI = SYMPTOMS.filter((s) => s.gi).map((s) => s.id);

  const ONSETS = [
    { id: "lt30", label: "Kurang dari 30 menit" },
    { id: "30to60", label: "30 sampai 60 menit" },
    { id: "gt60", label: "Lebih dari 1 jam" },
  ];

  const ROLES = [
    { id: "siswa", label: "Siswa" },
    { id: "guru", label: "Guru" },
    { id: "ortu", label: "Orang tua" },
    { id: "kader", label: "Kader posyandu" },
  ];

  /* Ambang deteksi, sesuai naskah esai (bagian 3.1 dan 3.3). */
  const RULES = {
    waspadaPersons: 2, // definisi KLB: dua orang atau lebih bergejala serupa
    tahanPct: 0.01, // 1% porsi batch
    tahanReports: 5, // atau lima laporan
    tahanSources: 3, // dari minimal tiga sumber (perangkat) berbeda
    windowMs: 6 * HOUR, // dalam enam jam
    dupMs: 10 * MIN, // laporan berisi sama dari satu perangkat dalam 10 menit dihitung sekali
  };

  /* ---------- Kode label (QR) ---------- */

  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function b64urlDecode(s) {
    const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /** Isi kode QR: data batch lengkap, sehingga ponsel mana pun bisa membacanya tanpa server. */
  function encodeLabel(batch, schoolIndex) {
    const payload = {
      v: 1,
      i: batch.id,
      s: batch.sppg,
      m: batch.menu,
      c: batch.cookedAt,
      d: batch.deadline,
      t: batch.schools.map((x) => [x.name, x.porsi]),
      k: schoolIndex,
    };
    return b64urlEncode(JSON.stringify(payload));
  }

  function decodeLabel(code) {
    let p;
    try {
      p = JSON.parse(b64urlDecode(code));
    } catch (e) {
      return null;
    }
    if (!p || p.v !== 1 || typeof p.i !== "string" || !Array.isArray(p.t)) return null;
    if (typeof p.k !== "number" || p.k < 0 || p.k >= p.t.length) return null;
    return {
      batch: {
        id: p.i,
        sppg: String(p.s || ""),
        menu: Array.isArray(p.m) ? p.m.map(String) : [],
        cookedAt: Number(p.c),
        deadline: Number(p.d),
        schools: p.t.map(([name, porsi]) => ({ name: String(name), porsi: Number(porsi) || 0 })),
      },
      schoolIndex: p.k,
    };
  }

  /* ---------- Penerimaan di sekolah ---------- */

  /** Keputusan saat makanan tiba: ditahan karena klaster, lewat batas konsumsi, atau aman. */
  function arrivalCheck(batch, now, level) {
    if (level === "tahan") return { status: "ditahan", reason: "klaster" };
    if (now > batch.deadline) return { status: "lewat", lateMs: now - batch.deadline };
    return { status: "aman", leftMs: batch.deadline - now };
  }

  /* ---------- Laporan gejala ---------- */

  function isGI(r) {
    return r.symptoms.some((s) => GI.includes(s));
  }

  function sameContent(a, b) {
    return (
      a.batchId === b.batchId &&
      a.school === b.school &&
      a.persons === b.persons &&
      a.onset === b.onset &&
      [...a.symptoms].sort().join() === [...b.symptoms].sort().join()
    );
  }

  /** Laporan berisi sama dari perangkat yang sama dalam 10 menit dianggap ganda. */
  function isDuplicate(report, existing) {
    return existing.some(
      (r) => !r.dup && r.device === report.device && Math.abs(report.at - r.at) <= RULES.dupMs && sameContent(r, report)
    );
  }

  /* ---------- Deteksi klaster dua tingkat ---------- */

  function totalPorsi(batch) {
    return batch.schools.reduce((a, s) => a + (s.porsi || 0), 0);
  }

  function tahanPersonsThreshold(batch) {
    return Math.max(RULES.waspadaPersons, Math.ceil(RULES.tahanPct * totalPorsi(batch)));
  }

  /**
   * Menilai satu batch.
   * - Tingkat waspada: total orang bergejala pencernaan serupa >= 2.
   * - Tingkat tahan: dalam jendela 6 jam, laporan datang dari >= 3 perangkat berbeda
   *   DAN (orang bergejala >= 1% porsi ATAU jumlah laporan >= 5).
   */
  function evaluate(batch, reports) {
    const rs = reports
      .filter((r) => r.batchId === batch.id && !r.dup && isGI(r))
      .sort((a, b) => a.at - b.at);
    const pctThreshold = tahanPersonsThreshold(batch);
    const out = {
      level: "aman",
      reports: rs.length,
      persons: 0,
      devices: new Set(rs.map((r) => r.device)).size,
      firstAt: rs.length ? rs[0].at : null,
      lastAt: rs.length ? rs[rs.length - 1].at : null,
      waspadaAt: null,
      tahanAt: null,
      pctThreshold,
      symptoms: {},
    };
    for (const s of SYMPTOMS) out.symptoms[s.id] = 0;
    let cumPersons = 0;
    rs.forEach((r, i) => {
      cumPersons += r.persons;
      for (const s of r.symptoms) out.symptoms[s] += r.persons;
      if (out.waspadaAt === null && cumPersons >= RULES.waspadaPersons) out.waspadaAt = r.at;
      if (out.tahanAt === null) {
        const win = rs.slice(0, i + 1).filter((x) => x.at > r.at - RULES.windowMs);
        const dev = new Set(win.map((x) => x.device)).size;
        const persons = win.reduce((a, x) => a + x.persons, 0);
        if (dev >= RULES.tahanSources && (persons >= pctThreshold || win.length >= RULES.tahanReports)) out.tahanAt = r.at;
      }
    });
    out.persons = cumPersons;
    if (out.tahanAt !== null) out.level = "tahan";
    else if (out.waspadaAt !== null) out.level = "waspada";
    else if (rs.length) out.level = "pantau";
    return out;
  }

  /** Jumlah laporan per 15 menit sejak laporan pertama (untuk grafik dasbor). */
  function buckets(batch, reports, size = 15 * MIN) {
    const rs = reports.filter((r) => r.batchId === batch.id && !r.dup && isGI(r)).sort((a, b) => a.at - b.at);
    if (!rs.length) return [];
    const start = Math.floor(rs[0].at / size) * size;
    const end = rs[rs.length - 1].at;
    const out = [];
    for (let t = start; t <= end; t += size) out.push({ start: t, count: 0 });
    for (const r of rs) out[Math.floor((r.at - start) / size)].count += 1;
    return out;
  }

  /* ---------- Format waktu (gaya Indonesia: 11.50) ---------- */

  function pad2(n) {
    return String(n).padStart(2, "0");
  }
  function fmtTime(ts) {
    const d = new Date(ts);
    return pad2(d.getHours()) + "." + pad2(d.getMinutes());
  }
  function fmtDur(ms) {
    const m = Math.round(Math.abs(ms) / MIN);
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return h + " jam " + r + " mnt";
    if (h) return h + " jam";
    return r + " mnt";
  }

  function newBatchId(now, existingIds) {
    const d = new Date(now);
    const base = "JP-" + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "-";
    let n = 1;
    while (existingIds.includes(base + pad2(n))) n++;
    return base + pad2(n);
  }

  return {
    MIN, HOUR, SYMPTOMS, GI, ONSETS, ROLES, RULES,
    encodeLabel, decodeLabel, arrivalCheck, isGI, isDuplicate,
    totalPorsi, tahanPersonsThreshold, evaluate, buckets,
    fmtTime, fmtDur, newBatchId, b64urlEncode, b64urlDecode,
  };
});
