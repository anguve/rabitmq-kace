const fs = require("fs");
const path = require("path");
const { incrementNmAsistencia } = require("./nm-asistencia");

const RESERVATIONS_FILE = path.join(__dirname, "..", "data", "nm-reservations.json");

function readReservations() {
  try {
    if (!fs.existsSync(RESERVATIONS_FILE)) return { active: null, used: [] };
    return JSON.parse(fs.readFileSync(RESERVATIONS_FILE, "utf8"));
  } catch {
    return { active: null, used: [] };
  }
}

function writeReservations(data) {
  const dir = path.dirname(RESERVATIONS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(RESERVATIONS_FILE, JSON.stringify(data, null, 2), "utf8");
}

function buildNmRange(baseNm, count) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push(incrementNmAsistencia(baseNm, i));
  }
  return list;
}

function reserveNmRange(baseNm, count, runId, extraUsed = []) {
  const range = buildNmRange(baseNm, count);
  const store = readReservations();
  const blocked = new Set([...(store.used || []), ...extraUsed]);
  const conflict = range.find((nm) => blocked.has(nm));
  if (conflict) {
    throw new Error(
      `nmAsistencia ${conflict} ya está en uso. Elija otro número inicial.`
    );
  }

  store.active = { runId, baseNm, range, reservedAt: new Date().toISOString() };
  writeReservations(store);
  return range;
}

function releaseReservation(runId) {
  const store = readReservations();
  if (!store.active || store.active.runId !== runId) return;

  const merged = [...(store.used || []), ...store.active.range];
  store.used = [...new Set(merged)].slice(-5000);
  store.active = null;
  writeReservations(store);
}

function markNmUsed(nm) {
  const store = readReservations();
  if (!store.used.includes(nm)) {
    store.used.push(nm);
    if (store.used.length > 5000) store.used = store.used.slice(-5000);
    writeReservations(store);
  }
}

module.exports = {
  buildNmRange,
  reserveNmRange,
  releaseReservation,
  markNmUsed,
};
