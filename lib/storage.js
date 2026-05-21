const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "..", "data");
const CONFIGS_FILE = path.join(DATA_DIR, "configs.json");
const HISTORY_FILE = path.join(DATA_DIR, "history.json");
const SCENARIOS_FILE = path.join(DATA_DIR, "scenarios.json");
const MAX_HISTORY = 500;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJson(file, fallback) {
  ensureDataDir();
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  ensureDataDir();
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

function listConfigs() {
  const items = readJson(CONFIGS_FILE, []);
  return items.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

function getConfig(id) {
  return listConfigs().find((c) => c.id === id) || null;
}

function saveConfig(payload) {
  const { name, queueUrl, delaySeconds, rounds, baseNmAsistencia, username, payloads } =
    payload;

  if (!name || !String(name).trim()) {
    throw new Error("El nombre de la configuración es obligatorio.");
  }

  const items = listConfigs();
  const now = new Date().toISOString();
  const entry = {
    id: payload.id || crypto.randomUUID(),
    name: String(name).trim(),
    queueUrl: queueUrl || "",
    delaySeconds: Number(delaySeconds) || 5,
    rounds: Math.max(1, Number(rounds) || 1),
    baseNmAsistencia: String(baseNmAsistencia || "").trim(),
    username: String(username || "").trim(),
    payloads: payloads || [],
    createdAt: payload.createdAt || now,
    updatedAt: now,
  };

  const idx = items.findIndex((c) => c.id === entry.id);
  if (idx >= 0) {
    entry.createdAt = items[idx].createdAt;
    items[idx] = entry;
  } else {
    items.push(entry);
  }

  writeJson(CONFIGS_FILE, items);
  return entry;
}

function deleteConfig(id) {
  const before = listConfigs();
  const items = before.filter((c) => c.id !== id);
  writeJson(CONFIGS_FILE, items);
  return items.length < before.length;
}

function listHistoryRaw() {
  return readJson(HISTORY_FILE, []);
}

/** Una fila por caso (expediente con los 5 estados enviados). */
function listHistoryCases() {
  const items = listHistoryRaw();
  const rows = [];

  for (const h of items) {
    if (h.type === "caso" && h.nmAsistencia) {
      rows.push(h);
      continue;
    }
    if (Array.isArray(h.nmAsistenciaList) && h.nmAsistenciaList.length) {
      h.nmAsistenciaList.forEach((nm, idx) => {
        rows.push({
          id: `${h.id}-r${idx}`,
          deleteId: h.id,
          type: "caso",
          completedAt: h.finishedAt || h.startedAt,
          nmAsistencia: nm,
          roundIndex: idx + 1,
          roundTotal: h.rounds || h.nmAsistenciaList.length,
          runId: h.id,
          baseNmAsistencia: h.baseNmAsistencia,
          estados: [],
          flujo: "—",
          status: h.status === "completed" ? "completo" : h.status,
        });
      });
    }
  }

  return rows.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
}

function listHistory() {
  return listHistoryCases();
}

function addHistoryCase(entry) {
  const items = listHistoryRaw();
  const estados = entry.estados || [];
  const record = {
    id: crypto.randomUUID(),
    type: "caso",
    completedAt: entry.completedAt || new Date().toISOString(),
    nmAsistencia: String(entry.nmAsistencia),
    roundIndex: entry.roundIndex,
    roundTotal: entry.roundTotal,
    runId: entry.runId,
    baseNmAsistencia: entry.baseNmAsistencia,
    estados,
    flujo: estados.length ? estados.join(" → ") : entry.flujo || "",
    status: entry.status || "completo",
  };

  items.unshift(record);
  if (items.length > MAX_HISTORY) items.length = MAX_HISTORY;
  writeJson(HISTORY_FILE, items);
  return record;
}

function deleteHistoryEntry(id) {
  const items = listHistoryRaw();
  const filtered = items.filter((h) => h.id !== id);
  writeJson(HISTORY_FILE, filtered);
}

function clearHistory() {
  writeJson(HISTORY_FILE, []);
}

function listScenarios() {
  const items = readJson(SCENARIOS_FILE, []);
  return items.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

function getScenario(id) {
  return listScenarios().find((s) => s.id === id) || null;
}

function saveScenario(payload) {
  const { MAX_PAYLOAD_SLOTS } = require("./payload-utils");
  const name = String(payload.name || "").trim();
  if (!name) throw new Error("El nombre del escenario es obligatorio.");

  const { clampPayloadCount, DEFAULT_SEND_COUNT } = require("./payload-utils");
  const list = payload.payloads;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_PAYLOAD_SLOTS) {
    throw new Error(`El escenario debe tener entre 1 y ${MAX_PAYLOAD_SLOTS} payloads.`);
  }

  let sendPayloadCount = clampPayloadCount(
    payload.sendPayloadCount ?? DEFAULT_SEND_COUNT,
    DEFAULT_SEND_COUNT
  );
  if (sendPayloadCount > list.length) {
    throw new Error(
      `«Payloads a enviar» (${sendPayloadCount}) no puede superar los ${list.length} definidos en el escenario.`
    );
  }

  const items = listScenarios();
  const now = new Date().toISOString();
  const entry = {
    id: payload.id || crypto.randomUUID(),
    name,
    description: String(payload.description || "").trim(),
    payloads: list,
    sendPayloadCount,
    createdAt: payload.createdAt || now,
    updatedAt: now,
  };

  const idx = items.findIndex((s) => s.id === entry.id);
  if (idx >= 0) {
    entry.createdAt = items[idx].createdAt;
    items[idx] = entry;
  } else {
    items.push(entry);
  }

  writeJson(SCENARIOS_FILE, items);
  return entry;
}

function deleteScenario(id) {
  const before = listScenarios();
  const items = before.filter((s) => s.id !== id);
  writeJson(SCENARIOS_FILE, items);
  return items.length < before.length;
}

function seedScenariosIfEmpty(defaultPayloads) {
  if (fs.existsSync(SCENARIOS_FILE)) {
    return listScenarios();
  }

  const items = readJson(SCENARIOS_FILE, null);
  if (items !== null && items.length > 0) {
    return listScenarios();
  }

  const now = new Date().toISOString();
  const { DEFAULT_SEND_COUNT } = require("./payload-utils");
  const seeded = [
    {
      id: crypto.randomUUID(),
      name: "escenario1",
      description: "Plantilla inicial GRUA (5 estados)",
      payloads: defaultPayloads,
      sendPayloadCount: Math.min(DEFAULT_SEND_COUNT, defaultPayloads.length),
      createdAt: now,
      updatedAt: now,
    },
  ];
  writeJson(SCENARIOS_FILE, seeded);
  ensurePresetScenarios();
  return listScenarios();
}

function ensurePresetScenarios() {
  let presets = [];
  try {
    presets = [require("./scenarios/plomero-ginela")];
  } catch {
    return;
  }

  const items = listScenarios();
  const now = new Date().toISOString();
  let changed = false;

  for (const preset of presets) {
    if (items.some((s) => s.name === preset.name)) continue;
    items.push({
      id: crypto.randomUUID(),
      name: preset.name,
      description: preset.description || "",
      payloads: preset.payloads,
      sendPayloadCount: preset.sendPayloadCount ?? preset.payloads.length,
      createdAt: now,
      updatedAt: now,
    });
    changed = true;
  }

  if (changed) writeJson(SCENARIOS_FILE, items);
}

module.exports = {
  listConfigs,
  getConfig,
  saveConfig,
  deleteConfig,
  listHistory,
  addHistoryCase,
  deleteHistoryEntry,
  clearHistory,
  listScenarios,
  getScenario,
  saveScenario,
  deleteScenario,
  seedScenariosIfEmpty,
  ensurePresetScenarios,
};
