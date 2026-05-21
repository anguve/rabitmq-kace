const { MAX_PAYLOAD_SLOTS } = require("./payload-utils");

function sanitizePastedText(text) {
  let t = String(text || "").trim();
  t = t.replace(/[\u201C\u201D]/g, '"');
  t = t.replace(/[\u2018\u2019]/g, "'");
  t = t.replace(/\}\s*"\s*$/g, "}");
  t = t.replace(/,(\s*[}\]])/g, "$1");
  return t;
}

function parsePastedPayloads(text) {
  const trimmed = sanitizePastedText(text);
  if (!trimmed) {
    throw new Error("No hay texto para importar.");
  }

  let list = tryParseAsJson(trimmed);
  if (!list) {
    list = parseMultipleObjects(trimmed);
  }

  if (!list.length) {
    throw new Error("No se detectó ningún objeto JSON.");
  }

  if (list.length > MAX_PAYLOAD_SLOTS) {
    throw new Error(
      `Hay ${list.length} JSON; el máximo por escenario es ${MAX_PAYLOAD_SLOTS}.`
    );
  }

  return list.map((obj, i) => normalizePayload(obj, i));
}

function tryParseAsJson(trimmed) {
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.filter((x) => x && typeof x === "object");
    }
    if (parsed && typeof parsed === "object") {
      return [parsed];
    }
  } catch {
    /* multiple objects */
  }
  return null;
}

function parseMultipleObjects(text) {
  const chunks = splitTopLevelObjects(text);
  if (!chunks.length) {
    throw new Error("No se pudieron separar objetos JSON.");
  }

  const list = [];
  for (let i = 0; i < chunks.length; i++) {
    try {
      const obj = JSON.parse(chunks[i]);
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        throw new Error("debe ser un objeto");
      }
      list.push(obj);
    } catch (err) {
      throw new Error(`Bloque ${i + 1} no es JSON válido: ${err.message}`);
    }
  }
  return list;
}

function splitTopLevelObjects(text) {
  const objects = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }

    if (c === '"') {
      inString = true;
      continue;
    }

    if (c === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (c === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        objects.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }

  return objects.filter((s) => s.trim());
}

function normalizePayload(obj, index) {
  const copy = structuredClone(obj);
  if (!copy.dsEstadoServicio) {
    copy.dsEstadoServicio = `Paso ${index + 1}`;
  }
  return copy;
}

function describePayloadFlow(payloads) {
  return payloads.map((p) => p.dsEstadoServicio || "?").join(" → ");
}

function suggestScenarioName(payloads) {
  const servicio = payloads[0]?.dsServicio;
  const asegurado = (payloads[0]?.dsNombreAsegurado || "").trim().split(/\s+/)[0];
  const n = payloads.length;
  const parts = [];
  if (servicio) parts.push(servicio);
  if (asegurado) parts.push(asegurado);
  parts.push(`${n} pasos`);
  return parts.join(" · ") || `escenario ${n} pasos`;
}

module.exports = {
  sanitizePastedText,
  parsePastedPayloads,
  describePayloadFlow,
  suggestScenarioName,
};
