const MAX_PAYLOAD_SLOTS = 10;
const DEFAULT_SEND_COUNT = 5;

function clampPayloadCount(value, fallback = DEFAULT_SEND_COUNT) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_PAYLOAD_SLOTS, Math.max(1, Math.round(n)));
}

function resolveScenarioSendCount(scenario, fallback = DEFAULT_SEND_COUNT) {
  const len = Array.isArray(scenario?.payloads) ? scenario.payloads.length : 0;
  const raw = scenario?.sendPayloadCount ?? fallback;
  const n = clampPayloadCount(raw, fallback);
  if (len > 0) return Math.min(n, len);
  return n;
}

function slicePayloadsForSend(payloads, sendCount) {
  const count = clampPayloadCount(sendCount);
  if (!Array.isArray(payloads) || !payloads.length) {
    throw new Error("No hay payloads para enviar.");
  }
  if (payloads.length < count) {
    throw new Error(
      `El escenario tiene ${payloads.length} payload(s); pide enviar ${count}. Añada más en el editor.`
    );
  }
  return payloads.slice(0, count);
}

function padPayloadList(list, targetCount, filler) {
  const count = clampPayloadCount(targetCount);
  const out = list.map((p) =>
    typeof p === "string" ? JSON.parse(p) : structuredClone(p)
  );
  while (out.length < count) {
    const last = out[out.length - 1] || filler;
    const copy = structuredClone(last);
    copy.dsEstadoServicio = copy.dsEstadoServicio
      ? `${copy.dsEstadoServicio} (${out.length + 1})`
      : `Paso ${out.length + 1}`;
    out.push(copy);
  }
  return out.slice(0, count);
}

module.exports = {
  MAX_PAYLOAD_SLOTS,
  DEFAULT_SEND_COUNT,
  clampPayloadCount,
  resolveScenarioSendCount,
  slicePayloadsForSend,
  padPayloadList,
};
