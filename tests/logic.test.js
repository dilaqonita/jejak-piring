// Jalankan: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const JP = require("../js/logic.js");

const T0 = new Date(2027, 8, 15, 9, 0).getTime();
const min = (n) => n * JP.MIN;

function batch(porsi = [450, 320]) {
  return {
    id: "JP-0915-01",
    sppg: "SPPG Karangrejo 01",
    menu: ["Nasi putih", "Ayam suwir"],
    cookedAt: T0 - min(240),
    deadline: T0 + min(60),
    schools: porsi.map((p, i) => ({ name: "Sekolah " + i, porsi: p })),
  };
}
let seq = 0;
function rep(at, device, extra = {}) {
  return { id: "r" + seq++, batchId: "JP-0915-01", school: "Sekolah 0", at, device, symptoms: ["mual"], onset: "30to60", persons: 1, role: "siswa", dup: false, ...extra };
}

test("kode label bolak-balik utuh, termasuk huruf non-ASCII", () => {
  const b = batch();
  b.menu.push("Tumis buncis pedas \u00e9");
  const code = JP.encodeLabel(b, 1);
  const back = JP.decodeLabel(code);
  assert.equal(back.batch.id, b.id);
  assert.deepEqual(back.batch.menu, b.menu);
  assert.equal(back.schoolIndex, 1);
  assert.equal(back.batch.deadline, b.deadline);
  assert.equal(JP.decodeLabel("bukan-kode"), null);
});

test("kedatangan: aman sebelum batas, lewat sesudah batas, ditahan bila klaster", () => {
  const b = batch();
  assert.equal(JP.arrivalCheck(b, T0, "aman").status, "aman");
  const late = JP.arrivalCheck(b, b.deadline + min(110), "aman");
  assert.equal(late.status, "lewat");
  assert.equal(JP.fmtDur(late.lateMs), "1 jam 50 mnt");
  assert.equal(JP.arrivalCheck(b, T0, "tahan").status, "ditahan");
});

test("satu laporan = pantau, dua orang = waspada (definisi KLB)", () => {
  const b = batch();
  assert.equal(JP.evaluate(b, [rep(T0, "a")]).level, "pantau");
  assert.equal(JP.evaluate(b, [rep(T0, "a"), rep(T0 + min(5), "b")]).level, "waspada");
});

test("gejala non-pencernaan saja tidak dihitung", () => {
  const b = batch();
  const r = [rep(T0, "a", { symptoms: ["pusing"] }), rep(T0 + 1, "b", { symptoms: ["demam"] })];
  assert.equal(JP.evaluate(b, r).level, "aman");
});

test("tingkat tahan: lima laporan dari tiga perangkat dalam enam jam", () => {
  const b = batch();
  const r = [rep(T0, "a"), rep(T0 + min(5), "a"), rep(T0 + min(9), "b"), rep(T0 + min(12), "b"), rep(T0 + min(20), "c")];
  const e = JP.evaluate(b, r);
  assert.equal(e.level, "tahan");
  assert.equal(e.tahanAt, T0 + min(20));
});

test("lima laporan dari dua perangkat saja belum cukup untuk tahan", () => {
  const b = batch();
  const r = [0, 1, 2, 3, 4].map((i) => rep(T0 + min(i * 3), i % 2 ? "a" : "b"));
  assert.equal(JP.evaluate(b, r).level, "waspada");
});

test("laporan kolektif guru: 1% porsi tercapai dengan tiga sumber", () => {
  const b = batch(); // porsi 770 -> ambang 8 orang
  assert.equal(JP.tahanPersonsThreshold(b), 8);
  const r = [rep(T0, "guru1", { persons: 6, role: "guru" }), rep(T0 + min(4), "x"), rep(T0 + min(6), "y")];
  assert.equal(JP.evaluate(b, r).level, "tahan");
  // satu guru melapor 12 anak dari satu perangkat: waspada, belum tahan (butuh tiga sumber)
  assert.equal(JP.evaluate(b, [rep(T0, "guru1", { persons: 12 })]).level, "waspada");
});

test("laporan di luar jendela enam jam tidak digabung untuk tingkat tahan", () => {
  const b = batch();
  const r = [rep(T0, "a"), rep(T0 + min(10), "b"), rep(T0 + JP.HOUR * 7, "c"), rep(T0 + JP.HOUR * 7 + 1, "c")];
  assert.equal(JP.evaluate(b, r).level, "waspada");
});

test("laporan ganda dari satu perangkat dalam 10 menit dihitung sekali", () => {
  const first = rep(T0, "a");
  assert.equal(JP.isDuplicate(rep(T0 + min(2), "a"), [first]), true);
  assert.equal(JP.isDuplicate(rep(T0 + min(2), "b"), [first]), false);
  assert.equal(JP.isDuplicate(rep(T0 + min(11), "a"), [first]), false);
  assert.equal(JP.isDuplicate(rep(T0 + min(2), "a", { symptoms: ["muntah"] }), [first]), false);
});

test("grafik per 15 menit", () => {
  const b = batch();
  const r = [rep(T0, "a"), rep(T0 + min(16), "b"), rep(T0 + min(17), "c"), rep(T0 + min(31), "d")];
  assert.deepEqual(JP.buckets(b, r).map((x) => x.count), [1, 2, 1]);
});

test("format waktu dan nomor batch", () => {
  assert.equal(JP.fmtTime(new Date(2027, 0, 1, 7, 5).getTime()), "07.05");
  assert.equal(JP.newBatchId(T0, ["JP-0915-01"]), "JP-0915-02");
});
