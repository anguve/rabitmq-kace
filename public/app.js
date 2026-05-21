let MAX_PAYLOAD_SLOTS = 10;
let DEFAULT_SEND_COUNT = 5;
let editorSlotCount = 5;
let payloadLabels = [];

const els = {
  queueUrl: document.getElementById("queueUrl"),
  delaySeconds: document.getElementById("delaySeconds"),
  baseNmAsistencia: document.getElementById("baseNmAsistencia"),
  rounds: document.getElementById("rounds"),
  sendPayloadCount: document.getElementById("sendPayloadCount"),
  username: document.getElementById("username"),
  password: document.getElementById("password"),
  payloadTabs: document.getElementById("payloadTabs"),
  payloadEditor: document.getElementById("payloadEditor"),
  activePayloadLabel: document.getElementById("activePayloadLabel"),
  btnReloadDefaults: document.getElementById("btnReloadDefaults"),
  btnLoadPlomeroExample: document.getElementById("btnLoadPlomeroExample"),
  pastePayloadsInput: document.getElementById("pastePayloadsInput"),
  pastePreview: document.getElementById("pastePreview"),
  btnPreviewPaste: document.getElementById("btnPreviewPaste"),
  btnApplyPaste: document.getElementById("btnApplyPaste"),
  btnImportPasteSave: document.getElementById("btnImportPasteSave"),
  importPastePanel: document.getElementById("importPastePanel"),
  btnStartRun: document.getElementById("btnStartRun"),
  btnStop: document.getElementById("btnStop"),
  roundsHint: document.getElementById("roundsHint"),
  parallelScenariosHint: document.getElementById("parallelScenariosHint"),
  runBadge: document.getElementById("runBadge"),
  progressBar: document.getElementById("progressBar"),
  progressFill: document.getElementById("progressFill"),
  progressText: document.getElementById("progressText"),
  logOutput: document.getElementById("logOutput"),
  configName: document.getElementById("configName"),
  btnSaveConfig: document.getElementById("btnSaveConfig"),
  savedConfigList: document.getElementById("savedConfigList"),
  historyTableBody: document.getElementById("historyTableBody"),
  historyEmpty: document.getElementById("historyEmpty"),
  historyTable: document.getElementById("historyTable"),
  historySearch: document.getElementById("historySearch"),
  btnCopyHistory: document.getElementById("btnCopyHistory"),
  btnClearHistory: document.getElementById("btnClearHistory"),
  historyToolbarHint: document.getElementById("historyToolbarHint"),
  scenarioSelect: document.getElementById("scenarioSelect"),
  scenarioCurrentLabel: document.getElementById("scenarioCurrentLabel"),
  btnSaveScenario: document.getElementById("btnSaveScenario"),
  btnNewScenario: document.getElementById("btnNewScenario"),
  scenarioList: document.getElementById("scenarioList"),
  parallelCount: document.getElementById("parallelCount"),
  maxConcurrent: document.getElementById("maxConcurrent"),
  nmPreview: document.getElementById("nmPreview"),
  btnRunParallel: document.getElementById("btnRunParallel"),
  btnSelectAllScenarios: document.getElementById("btnSelectAllScenarios"),
  btnSelectNoneScenarios: document.getElementById("btnSelectNoneScenarios"),
  modeVisiblePanel: document.getElementById("modeVisiblePanel"),
  modeApiPanel: document.getElementById("modeApiPanel"),
  runModeRadios: document.querySelectorAll('input[name="runMode"]'),
};

let payloads = [];
let activeIndex = 0;
let pollTimer = null;
let historyCache = [];
let editingConfigId = null;
let scenariosCache = [];
let activeScenarioId = null;

function formatJson(obj) {
  return JSON.stringify(obj, null, 2);
}

function isValidJson(str) {
  try {
    JSON.parse(str);
    return true;
  } catch {
    return false;
  }
}

function clampPayloadCount(n, fallback = DEFAULT_SEND_COUNT) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(MAX_PAYLOAD_SLOTS, Math.max(1, Math.round(v)));
}

function getSendPayloadCount() {
  return clampPayloadCount(els.sendPayloadCount?.value, DEFAULT_SEND_COUNT);
}

function getEditorSlotCount() {
  return Math.max(editorSlotCount, getSendPayloadCount());
}

function resizePayloadSlots(targetCount) {
  const count = clampPayloadCount(targetCount);
  editorSlotCount = count;
  saveEditorToPayload();

  while (payloads.length < count) {
    const last = payloads[payloads.length - 1] || "{}";
    let obj;
    try {
      obj = JSON.parse(last);
    } catch {
      obj = {};
    }
    const copy = structuredClone(obj);
    if (copy.dsEstadoServicio) {
      copy.dsEstadoServicio = `${copy.dsEstadoServicio} (${payloads.length + 1})`;
    }
    payloads.push(formatJson(copy));
  }
  if (payloads.length > count) {
    payloads = payloads.slice(0, count);
    if (activeIndex >= count) activeIndex = count - 1;
  }
  renderTabs();
  els.payloadEditor.value = payloads[activeIndex] || "";
}

function syncPayloadSlotsFromInput() {
  const send = getSendPayloadCount();
  const slots = Math.max(payloads.length, send, 1);
  if (els.sendPayloadCount) {
    els.sendPayloadCount.max = String(Math.min(MAX_PAYLOAD_SLOTS, slots));
    if (send > slots) els.sendPayloadCount.value = String(slots);
  }
  resizePayloadSlots(Math.max(editorSlotCount, send));
}

function saveEditorToPayload() {
  payloads[activeIndex] = els.payloadEditor.value;
}

function getPayloadTabLabel(index) {
  const raw = payloads[index];
  if (raw && isValidJson(raw)) {
    try {
      const estado = JSON.parse(raw).dsEstadoServicio;
      if (estado) return String(estado).trim();
    } catch {
      /* ignore */
    }
  }
  return payloadLabels[index] || `Paso ${index + 1}`;
}

function syncPayloadLabelsFromEditor() {
  payloadLabels = payloads.map((_, i) => getPayloadTabLabel(i));
}

function renderTabs() {
  const slots = getEditorSlotCount();
  els.payloadTabs.innerHTML = "";
  for (let i = 0; i < slots; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab" + (i === activeIndex ? " active" : "");
    if (!isValidJson(payloads[i] || "")) btn.classList.add("invalid");
    const label = getPayloadTabLabel(i);
    btn.textContent = `${i + 1}. ${label}`;
    btn.addEventListener("click", () => selectTab(i));
    els.payloadTabs.appendChild(btn);
  }
}

function selectTab(index) {
  saveEditorToPayload();
  activeIndex = index;
  els.payloadEditor.value = payloads[index] || "";
  els.activePayloadLabel.textContent = String(index + 1);
  renderTabs();
}

function setPayloadsFromDefaults(list) {
  payloads = list.map((p) => formatJson(p));
  payloadLabels = list.map((p) => p.dsEstadoServicio || "?");
  editorSlotCount = list.length;
  if (els.sendPayloadCount) {
    els.sendPayloadCount.max = String(Math.min(MAX_PAYLOAD_SLOTS, list.length));
    els.sendPayloadCount.value = String(list.length);
  }
  selectTab(0);
  renderTabs();
}

async function parsePasteRequest(text) {
  const res = await fetch("/api/scenarios/parse-paste", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

  let data = null;
  const raw = await res.text();
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    if (res.status === 404) {
      throw new Error(
        "El servidor no tiene la ruta de importación. Detenga y vuelva a ejecutar: npm start"
      );
    }
    throw new Error("Respuesta inválida del servidor. Reinicie con npm start.");
  }

  if (!res.ok) {
    throw new Error(data?.error || `Error ${res.status}`);
  }
  return data;
}

async function previewPastedPayloads() {
  const text = els.pastePayloadsInput?.value?.trim();
  if (!text) {
    if (els.pastePreview) els.pastePreview.textContent = "Vista previa: pegue JSON arriba.";
    return null;
  }
  try {
    const data = await parsePasteRequest(text);
    if (els.pastePreview) {
      els.pastePreview.textContent = `Detectados ${data.count} paso(s): ${data.flow}`;
      els.pastePreview.classList.remove("paste-error");
    }
    return data;
  } catch (err) {
    if (els.pastePreview) {
      els.pastePreview.textContent = `Error: ${err.message}`;
      els.pastePreview.classList.add("paste-error");
    }
    return null;
  }
}

function applyParsedPayloadsToEditor(data) {
  if (!data?.payloads?.length) return;
  activeScenarioId = null;
  updateScenarioLabel("importado (sin guardar)");
  setPayloadsFromDefaults(data.payloads);
  if (data.payloads[0]?.nmAsistencia && els.baseNmAsistencia) {
    els.baseNmAsistencia.value = String(data.payloads[0].nmAsistencia);
  }
}

async function applyPastedToEditor() {
  const data = await previewPastedPayloads();
  if (!data) return;
  applyParsedPayloadsToEditor(data);
  if (els.importPastePanel) els.importPastePanel.open = true;
}

async function importPastedAndSave() {
  const text = els.pastePayloadsInput?.value?.trim();
  if (!text) {
    alert("Pegue los JSON primero.");
    return;
  }
  let preview;
  try {
    preview = await parsePasteRequest(text);
  } catch (err) {
    alert(err.message);
    return;
  }

  const defaultName = preview.suggestedName || nextScenarioName();
  const name = prompt("Nombre del escenario", defaultName);
  if (!name?.trim()) return;

  const res = await fetch("/api/scenarios/import-paste", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      name: name.trim(),
      sendPayloadCount: preview.count,
    }),
  });
  let saved;
  try {
    saved = await res.json();
  } catch {
    alert("Error al importar. Reinicie el servidor (npm start).");
    return;
  }
  if (!res.ok) {
    alert(saved.error || "No se pudo importar");
    return;
  }

  activeScenarioId = saved.id;
  applyScenario(saved);
  if (els.pastePayloadsInput) els.pastePayloadsInput.value = "";
  if (els.pastePreview) els.pastePreview.textContent = `Guardado: ${saved.name}`;
  await loadScenarios(saved.id);
}

function validateAllPayloads() {
  saveEditorToPayload();
  const need = Math.max(getEditorSlotCount(), getSendPayloadCount());
  for (let i = 0; i < need; i++) {
    if (!payloads[i] || !isValidJson(payloads[i])) {
      alert(`El payload ${i + 1} no es JSON válido.`);
      selectTab(i);
      return false;
    }
  }
  return true;
}

function getCurrentPayloadsParsed() {
  saveEditorToPayload();
  const slots = getEditorSlotCount();
  return payloads.slice(0, slots).map((p) => JSON.parse(p));
}

function getPayloadsForSend() {
  const send = getSendPayloadCount();
  const all = getCurrentPayloadsParsed();
  if (all.length < send) {
    throw new Error(
      `Hay ${all.length} payload(s) en el escenario; indique enviar ${send}. Guarde o amplíe el escenario.`
    );
  }
  return all.slice(0, send);
}

function nextScenarioName() {
  const re = /^escenario\s*(\d+)$/i;
  let max = 0;
  for (const s of scenariosCache) {
    const m = String(s.name || "").trim().match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `escenario${max + 1}`;
}

function sortScenariosByNumber(list) {
  const num = (name) => {
    const m = String(name || "").match(/^escenario\s*(\d+)$/i);
    return m ? parseInt(m[1], 10) : 9999;
  };
  return [...list].sort((a, b) => num(a.name) - num(b.name));
}

function updateScenarioLabel(name) {
  if (els.scenarioCurrentLabel) {
    els.scenarioCurrentLabel.textContent = name || "sin guardar (edite y pulse Guardar)";
  }
}

function applyScenarioSendCount(scenario) {
  const len = scenario?.payloads?.length || 0;
  const send = clampPayloadCount(
    scenario?.sendPayloadCount ?? Math.min(DEFAULT_SEND_COUNT, len || DEFAULT_SEND_COUNT),
    DEFAULT_SEND_COUNT
  );
  const capped = len > 0 ? Math.min(send, len) : send;
  if (els.sendPayloadCount) {
    els.sendPayloadCount.max = String(Math.max(len, 1) || MAX_PAYLOAD_SLOTS);
    els.sendPayloadCount.value = String(capped);
  }
  syncPayloadSlotsFromInput();
}

function applyScenario(scenario) {
  if (!scenario?.payloads?.length) return;
  activeScenarioId = scenario.id;
  updateScenarioLabel(scenario.name);
  if (els.scenarioSelect) els.scenarioSelect.value = scenario.id;
  setPayloadsFromDefaults(scenario.payloads);
  applyScenarioSendCount(scenario);
  renderScenarioList();
}

async function loadScenarios(selectId = null) {
  const res = await fetch("/api/scenarios");
  scenariosCache = sortScenariosByNumber(await res.json());

  if (els.scenarioSelect) {
    els.scenarioSelect.innerHTML = scenariosCache
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}"${s.id === activeScenarioId ? " selected" : ""}>${escapeHtml(s.name)}</option>`
      )
      .join("");
  }

  const pick = selectId || activeScenarioId || scenariosCache[0]?.id;
  if (pick) {
    const found = scenariosCache.find((s) => s.id === pick);
    if (found) applyScenario(found);
  } else {
    activeScenarioId = null;
    updateScenarioLabel(null);
  }

  renderScenarioList();
}

function renderScenarioList() {
  if (!els.scenarioList) return;

  if (!scenariosCache.length) {
    els.scenarioList.innerHTML = '<p class="empty-hint">No hay escenarios guardados.</p>';
    return;
  }

  els.scenarioList.innerHTML = sortScenariosByNumber(scenariosCache)
    .map((s) => {
      const active = s.id === activeScenarioId;
      const total = (s.payloads || []).length;
      const sendN = clampPayloadCount(
        s.sendPayloadCount ?? Math.min(DEFAULT_SEND_COUNT, total || DEFAULT_SEND_COUNT),
        DEFAULT_SEND_COUNT
      );
      const sendCount = total > 0 ? Math.min(sendN, total) : sendN;
      const flujo = (s.payloads || [])
        .slice(0, sendCount)
        .map((p) => p.dsEstadoServicio || "?")
        .join(" → ");
      const sid = escapeAttr(s.id);
      return `
      <article class="item-card scenario-card${active ? " active" : ""}" data-id="${sid}">
        <header>
          <label class="scenario-check-wrap">
            <input type="checkbox" class="scenario-check" data-id="${sid}" checked />
          </label>
          <div class="scenario-card-body">
            <h3>${escapeHtml(s.name)}${active ? ' <span class="badge-scenario">activo</span>' : ""}</h3>
            <p class="meta">Envía <strong>${sendCount}</strong> de ${total} payload(s): ${escapeHtml(flujo)}</p>
            <p class="meta">Actualizado: ${new Date(s.updatedAt).toLocaleString()}</p>
          </div>
          <div class="item-actions">
            <button type="button" class="btn secondary small btn-load-scenario" data-scenario-id="${sid}">Usar</button>
            <button type="button" class="btn danger small btn-delete-scenario" data-scenario-id="${sid}" onclick="handleDeleteScenarioClick(event, '${sid}')">Eliminar</button>
          </div>
        </header>
      </article>`;
    })
    .join("");

  els.scenarioList.querySelectorAll(".scenario-check").forEach((cb) => {
    cb.addEventListener("change", updateNmPreview);
  });
}

async function saveCurrentScenario() {
  if (!validateAllPayloads()) return;

  const parsed = getCurrentPayloadsParsed();
  const send = getSendPayloadCount();
  if (send > parsed.length) {
    alert(
      `«Payloads a enviar» es ${send}, pero el escenario solo tiene ${parsed.length} JSON definido(s). Añada más pestañas o baje el número.`
    );
    return;
  }

  const active = scenariosCache.find((s) => s.id === activeScenarioId);
  const name = active ? active.name : nextScenarioName();

  const res = await fetch("/api/scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: activeScenarioId || undefined,
      name,
      payloads: getCurrentPayloadsParsed(),
      sendPayloadCount: getSendPayloadCount(),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || "Error al guardar escenario");
    return;
  }

  activeScenarioId = data.id;
  updateScenarioLabel(data.name);
  await loadScenarios(data.id);
}

async function newScenario() {
  const cfgRes = await fetch("/api/config");
  const cfg = await cfgRes.json();
  const name = nextScenarioName();

  const saveRes = await fetch("/api/scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      payloads: cfg.defaultPayloads,
      sendPayloadCount: Math.min(
        DEFAULT_SEND_COUNT,
        cfg.defaultPayloads?.length || DEFAULT_SEND_COUNT
      ),
    }),
  });
  const data = await saveRes.json();
  if (!saveRes.ok) {
    alert(data.error || "Error al crear escenario");
    return;
  }

  await loadScenarios(data.id);
}

function getRunMode() {
  const checked = document.querySelector('input[name="runMode"]:checked');
  return checked?.value === "api" ? "api" : "visible";
}

function getParallelCount() {
  return Math.min(50, Math.max(1, Number(els.parallelCount?.value) || 1));
}

function getMaxConcurrent() {
  return Math.min(50, Math.max(1, Number(els.maxConcurrent?.value) || 3));
}

function updateRunHints() {
  const mode = getRunMode();
  const count = getParallelCount();
  const isApi = mode === "api";
  if (els.roundsHint) {
    els.roundsHint.classList.toggle("hidden", isApi || count > 1);
  }
  if (els.parallelScenariosHint) {
    els.parallelScenariosHint.classList.toggle("hidden", !isApi && count <= 1);
  }
  if (els.btnStartRun) {
    els.btnStartRun.textContent =
      isApi
        ? `Ejecutar por API (${count} expediente${count > 1 ? "s" : ""})`
        : count > 1
          ? `Ejecutar ${count} navegadores visibles`
          : "Ejecutar robot visible";
  }
}

function setRunMode(mode) {
  const isApi = mode === "api";
  if (els.modeVisiblePanel) els.modeVisiblePanel.classList.toggle("hidden", isApi);
  if (els.modeApiPanel) els.modeApiPanel.classList.toggle("hidden", !isApi);
  els.runModeRadios?.forEach((r) => {
    r.checked = r.value === mode;
  });
  try {
    localStorage.setItem("runMode", mode);
  } catch {
    /* ignore */
  }
  updateNmPreview();
  updateRunHints();
}

function initRunMode() {
  let mode = "visible";
  try {
    mode = localStorage.getItem("runMode") === "api" ? "api" : "visible";
  } catch {
    /* ignore */
  }
  setRunMode(mode);
  els.runModeRadios?.forEach((r) => {
    r.addEventListener("change", () => {
      if (r.checked) setRunMode(r.value);
    });
  });
}

function setUiRunning(running) {
  if (els.btnStartRun) els.btnStartRun.disabled = running;
  els.btnStop.disabled = !running;
  els.runBadge.textContent = running ? "Ejecutando…" : "Inactivo";
  els.runBadge.className = "badge " + (running ? "running" : "idle");
  if (running) {
    els.progressBar.classList.remove("hidden");
  }
}

function renderLogs(logs) {
  els.logOutput.innerHTML = (logs || [])
    .map((l) => {
      const cls = l.level || "info";
      const time = new Date(l.at).toLocaleTimeString();
      return `<div class="log-line ${cls}">[${time}] ${escapeHtml(l.message)}</div>`;
    })
    .join("");
  els.logOutput.scrollTop = els.logOutput.scrollHeight;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;");
}

async function deleteScenarioById(id) {
  if (!id) {
    alert("No se pudo identificar el escenario.");
    return false;
  }

  try {
    const res = await fetch(`/api/scenarios/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    let data = {};
    const raw = await res.text();
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }
    }
    if (!res.ok) {
      alert(data.error || `No se pudo eliminar (HTTP ${res.status})`);
      return false;
    }

    if (activeScenarioId === id) activeScenarioId = null;
    await loadScenarios();
    return true;
  } catch (err) {
    alert(`Error al eliminar: ${err.message}`);
    return false;
  }
}

function handleDeleteScenarioClick(event, id) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  const btn = event?.currentTarget || event?.target;
  if (btn?.dataset?.confirming === "1") {
    btn.disabled = true;
    btn.textContent = "Eliminando…";
    deleteScenarioById(id).finally(() => {
      btn.disabled = false;
      btn.dataset.confirming = "";
      btn.textContent = "Eliminar";
    });
    return;
  }

  if (btn) {
    btn.dataset.confirming = "1";
    btn.textContent = "¿Confirmar?";
    btn.classList.add("confirm-pending");
    const reset = () => {
      if (btn.dataset.confirming !== "1") return;
      btn.dataset.confirming = "";
      btn.textContent = "Eliminar";
      btn.classList.remove("confirm-pending");
    };
    setTimeout(reset, 5000);
    return;
  }

  deleteScenarioById(id);
}

async function loadScenarioById(id) {
  const res = await fetch(`/api/scenarios/${encodeURIComponent(id)}`);
  if (!res.ok) {
    alert("No se pudo cargar el escenario.");
    return;
  }
  applyScenario(await res.json());
}

function initScenarioListDelegation() {
  if (document.body.dataset.scenarioActionsBound === "1") return;
  document.body.dataset.scenarioActionsBound = "1";

  document.addEventListener(
    "click",
    (e) => {
      const deleteBtn = e.target.closest("#scenarioList .btn-delete-scenario");
      if (deleteBtn && !deleteBtn.getAttribute("onclick")) {
        const id =
          deleteBtn.getAttribute("data-scenario-id") ||
          deleteBtn.closest(".scenario-card")?.getAttribute("data-id");
        handleDeleteScenarioClick(e, id);
        return;
      }

      const loadBtn = e.target.closest("#scenarioList .btn-load-scenario");
      if (loadBtn) {
        e.preventDefault();
        e.stopPropagation();
        const id =
          loadBtn.getAttribute("data-scenario-id") ||
          loadBtn.closest(".scenario-card")?.getAttribute("data-id");
        if (id) loadScenarioById(id);
      }
    },
    true
  );
}

function getSelectedScenarioIds() {
  if (!els.scenarioList) return [];
  return [...els.scenarioList.querySelectorAll(".scenario-check:checked")].map(
    (el) => el.dataset.id
  );
}

async function updateNmPreview() {
  if (!els.nmPreview) return;
  const base = els.baseNmAsistencia?.value?.trim();
  const count = Number(els.parallelCount?.value) || 1;
  if (!base || !/^\d+$/.test(base)) {
    els.nmPreview.textContent = "Rango nm: indique nmAsistencia inicial válido";
    return;
  }
  try {
    const res = await fetch(
      `/api/nm-preview?base=${encodeURIComponent(base)}&count=${count}`
    );
    const data = await res.json();
    if (!res.ok) {
      els.nmPreview.textContent = `Rango nm: ${data.error}`;
      return;
    }
    els.nmPreview.textContent = `Rango nm (${data.count} únicos): ${data.first} → ${data.last}`;
  } catch {
    els.nmPreview.textContent = "Rango nm: error al calcular";
  }
}

function updateProgress(progress, running, error) {
  if (!progress) return;
  const total = progress.total || getSendPayloadCount();
  const pct = ((progress.current || 0) / total) * 100;
  els.progressFill.style.width = `${pct}%`;

  if (progress.mode === "parallel") {
    els.progressText.textContent = `Paralelo: ${progress.current || 0} / ${progress.total} expedientes completados`;
    return;
  }

  if (progress.status === "waiting") {
    els.progressText.textContent = `Esperando ${progress.waitSeconds}s… (paso ${progress.current}/${progress.total})`;
  } else if (progress.status === "publishing") {
    const r = progress.round ? `Ronda ${progress.round}/${progress.roundTotal} · ` : "";
    const nm = progress.nmAsistencia ? `Expediente ${progress.nmAsistencia} · ` : "";
    const est = progress.estado ? `${progress.estado} · ` : "";
    els.progressText.textContent = `${r}${nm}${est}envío ${progress.current}/${progress.total}`;
  } else if (progress.status === "done") {
    const r = progress.roundTotal || 1;
    const n = progress.payloadCount || getSendPayloadCount();
    els.progressText.textContent = `Completado: ${r} ronda(s) × ${n} mensaje(s).`;
    els.runBadge.textContent = "Completado";
    els.runBadge.className = "badge done";
  } else {
    els.progressText.textContent = progress.status || "—";
  }

  if (error) {
    els.runBadge.textContent = "Error";
    els.runBadge.className = "badge error";
    els.progressText.textContent = error;
  }

  if (!running && !error && progress.status !== "done") {
    els.progressBar.classList.add("hidden");
  }
}

async function pollStatus() {
  try {
    const res = await fetch("/api/status");
    const data = await res.json();
    renderLogs(data.logs);
    updateProgress(data.progress, data.running, data.error);

    if (data.progress?.status === "round_complete" || data.progress?.casoRegistrado) {
      await loadHistory();
    }

    if (data.running) {
      pollTimer = setTimeout(pollStatus, 800);
    } else {
      setUiRunning(false);
      if (data.error) {
        els.runBadge.textContent = "Error";
        els.runBadge.className = "badge error";
      } else if (data.lastResult?.ok) {
        els.runBadge.textContent = "Completado";
        els.runBadge.className = "badge done";
      }
      await loadHistory();
      const nextNm = suggestNextNmFromHistory();
      if (nextNm) els.baseNmAsistencia.value = nextNm;
    }
  } catch (e) {
    console.error(e);
  }
}

function collectCurrentSettings() {
  saveEditorToPayload();
  return {
    queueUrl: els.queueUrl.value.trim(),
    delaySeconds: Number(els.delaySeconds.value) || 5,
    rounds: Number(els.rounds.value) || 1,
    baseNmAsistencia: els.baseNmAsistencia.value.trim(),
    username: els.username.value.trim(),
    payloads: getCurrentPayloadsParsed(),
    sendPayloadCount: getSendPayloadCount(),
  };
}

function applySettings(cfg) {
  els.queueUrl.value = cfg.queueUrl || "";
  els.delaySeconds.value = cfg.delaySeconds ?? 5;
  els.rounds.value = cfg.rounds ?? 3;
  els.baseNmAsistencia.value = cfg.baseNmAsistencia || "";
  if (cfg.username) els.username.value = cfg.username;
  if (cfg.payloads?.length) {
    setPayloadsFromDefaults(cfg.payloads);
    applyScenarioSendCount({ payloads: cfg.payloads, sendPayloadCount: cfg.sendPayloadCount });
  }
}

async function loadSavedConfigs() {
  const res = await fetch("/api/configs");
  const configs = await res.json();

  if (!configs.length) {
    els.savedConfigList.innerHTML = '<p class="empty-hint">No hay configuraciones guardadas.</p>';
    return;
  }

  els.savedConfigList.innerHTML = configs
    .map(
      (c) => `
    <article class="item-card" data-id="${escapeHtml(c.id)}">
      <header>
        <div>
          <h3>${escapeHtml(c.name)}</h3>
          <p class="meta">nm inicial: ${escapeHtml(c.baseNmAsistencia)} · ${c.rounds} ronda(s) · ${c.delaySeconds}s</p>
          <p class="meta">Actualizado: ${new Date(c.updatedAt).toLocaleString()}</p>
        </div>
        <div class="item-actions">
          <button type="button" class="btn secondary small btn-load-config">Cargar</button>
          <button type="button" class="btn secondary small btn-delete-config">Eliminar</button>
        </div>
      </header>
    </article>`
    )
    .join("");

  els.savedConfigList.querySelectorAll(".btn-load-config").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest(".item-card").dataset.id;
      const res = await fetch(`/api/configs/${id}`);
      const cfg = await res.json();
      applySettings(cfg);
      els.configName.value = cfg.name;
      editingConfigId = cfg.id;
    });
  });

  els.savedConfigList.querySelectorAll(".btn-delete-config").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest(".item-card").dataset.id;
      if (!confirm("¿Eliminar esta configuración?")) return;
      await fetch(`/api/configs/${id}`, { method: "DELETE" });
      if (editingConfigId === id) editingConfigId = null;
      loadSavedConfigs();
    });
  });
}

async function saveCurrentConfig() {
  const name = els.configName.value.trim();
  if (!name) {
    alert("Escriba un nombre para la configuración.");
    return;
  }

  if (!validateAllPayloads()) return;

  const body = {
    id: editingConfigId || undefined,
    name,
    ...collectCurrentSettings(),
  };

  const res = await fetch("/api/configs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || "Error al guardar");
    return;
  }

  editingConfigId = data.id;
  els.configName.value = data.name;
  loadSavedConfigs();
}

function suggestNextNmFromHistory() {
  if (!historyCache.length) return;
  const lastNm = historyCache[0]?.nmAsistencia;
  if (!lastNm || !/^\d+$/.test(lastNm)) return;

  const prefix = lastNm.slice(0, -5);
  const tail = parseInt(lastNm.slice(-5), 10) + 1;
  if (tail > 99999) return;
  return prefix + String(tail).padStart(5, "0");
}

function historyStatusLabel(status) {
  if (status === "completo" || status === "completed") return "Completo";
  if (status === "cancelled" || status === "cancelado") return "Cancelado";
  if (status === "error") return "Error";
  return status || "—";
}

function setHistoryToolbarHint(message, kind = "") {
  const el = els.historyToolbarHint;
  if (!el) return;
  el.textContent = message || "";
  el.classList.remove("hint-success", "hint-error");
  if (kind === "success") el.classList.add("hint-success");
  else if (kind === "error") el.classList.add("hint-error");
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function historyFlujoText(row) {
  return row.flujo || (Array.isArray(row.estados) ? row.estados.join(" → ") : "") || "—";
}

async function copyAllHistoryCases() {
  if (!historyCache.length) {
    setHistoryToolbarHint("No hay casos en el historial para copiar.", "error");
    return;
  }

  const blocks = historyCache.map((row, i) => {
    const flujo = historyFlujoText(row);
    const st = historyStatusLabel(row.status || "completo");
    const fecha = new Date(row.completedAt).toLocaleString();
    return `${i + 1}. nmAsistencia: ${row.nmAsistencia}\n   Fecha: ${fecha}\n   Estados (orden): ${flujo}\n   Estado final: ${st}`;
  });

  const header = "nmAsistencia\tfecha\testados_en_orden\testado_final";
  const tsvLines = historyCache.map((row) => {
    const flujo = historyFlujoText(row);
    const st = historyStatusLabel(row.status || "completo");
    const fecha = new Date(row.completedAt).toLocaleString();
    return `${row.nmAsistencia}\t${fecha}\t${flujo.replace(/\t/g, " ")}\t${st}`;
  });

  const full = `${blocks.join("\n\n")}\n\n--- TSV (Excel / hoja de cálculo) ---\n${header}\n${tsvLines.join("\n")}`;
  const ok = await copyTextToClipboard(full);
  setHistoryToolbarHint(
    ok
      ? `Copiados ${historyCache.length} caso(s) (nm + estados + resultado).`
      : "No se pudo copiar (permiso del navegador o vista sin clipboard).",
    ok ? "success" : "error"
  );
}

let clearHistoryConfirmTimer = null;

function resetClearHistoryButton() {
  const btn = els.btnClearHistory;
  if (!btn) return;
  clearTimeout(clearHistoryConfirmTimer);
  btn.dataset.confirming = "";
  btn.textContent = "Vaciar historial";
  btn.classList.remove("confirm-pending");
}

function renderHistory() {
  if (!els.historyTableBody) return;

  const q = (els.historySearch.value || "").trim().toLowerCase();
  const filtered = historyCache.filter((row) => {
    if (!q) return true;
    const nm = String(row.nmAsistencia || "");
    const flujo = String(row.flujo || "");
    return nm.includes(q) || flujo.toLowerCase().includes(q);
  });

  const showTable = filtered.length > 0;
  if (els.historyTable) els.historyTable.classList.toggle("hidden", !showTable);
  if (els.historyEmpty) els.historyEmpty.classList.toggle("hidden", showTable);

  if (!showTable) {
    els.historyTableBody.innerHTML = "";
    return;
  }

  els.historyTableBody.innerHTML = filtered
    .map((row, idx) => {
      const st = row.status || "completo";
      const stClass =
        st === "completo" || st === "completed"
          ? "completed"
          : st === "error"
            ? "error"
            : "cancelled";
      const deleteId = row.deleteId || row.id;
      const flujo = historyFlujoText(row);
      return `
      <tr>
        <td>${idx + 1}</td>
        <td>${new Date(row.completedAt).toLocaleString()}</td>
        <td class="cell-nm"><code>${escapeHtml(row.nmAsistencia)}</code></td>
        <td>${row.roundIndex} / ${row.roundTotal}</td>
        <td class="cell-flujo">${escapeHtml(flujo)}</td>
        <td><span class="status-pill ${stClass}">${historyStatusLabel(st)}</span></td>
        <td class="cell-actions">
          <button type="button" class="btn secondary small btn-use-nm" data-nm="${escapeHtml(row.nmAsistencia)}">Usar</button>
          <button type="button" class="btn secondary small btn-delete-history" data-id="${escapeHtml(deleteId)}">×</button>
        </td>
      </tr>`;
    })
    .join("");

  els.historyTableBody.querySelectorAll(".btn-use-nm").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.baseNmAsistencia.value = btn.dataset.nm;
    });
  });

  els.historyTableBody.querySelectorAll(".btn-delete-history").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      if (!id) return;
      btn.disabled = true;
      try {
        const res = await fetch(`/api/history/${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok) {
          let msg = `HTTP ${res.status}`;
          try {
            const j = await res.json();
            if (j.error) msg = j.error;
          } catch {
            /* ignore */
          }
          setHistoryToolbarHint(`No se pudo borrar la fila: ${msg}`, "error");
          return;
        }
        await loadHistory();
        setHistoryToolbarHint("Fila eliminada del historial.", "success");
      } catch (err) {
        setHistoryToolbarHint(`Error de red: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });
}

async function loadHistory() {
  const res = await fetch("/api/history");
  if (!res.ok) {
    historyCache = [];
    renderHistory();
    setHistoryToolbarHint(`No se pudo cargar el historial (HTTP ${res.status}).`, "error");
    return;
  }
  historyCache = await res.json();
  renderHistory();

  const next = suggestNextNmFromHistory();
  if (next && !els.baseNmAsistencia.value.trim()) {
    els.baseNmAsistencia.value = next;
  }
}

async function loadConfig() {
  const res = await fetch("/api/config");
  const cfg = await res.json();
  MAX_PAYLOAD_SLOTS = cfg.maxPayloadSlots ?? 10;
  DEFAULT_SEND_COUNT = cfg.defaultSendCount ?? 5;
  payloadLabels = cfg.payloadLabels ?? [];
  els.queueUrl.value = cfg.queueUrl;
  els.delaySeconds.value = cfg.delaySeconds ?? 5;
  els.rounds.value = cfg.rounds ?? 3;
  els.baseNmAsistencia.value = cfg.baseNmAsistencia ?? "";
  if (cfg.username) els.username.value = cfg.username;
  setPayloadsFromDefaults(cfg.defaultPayloads);
  await loadScenarios();
  await loadHistory();
  await loadSavedConfigs();
  await updateNmPreview();
  updateRunHints();
}

async function runParallelUnified(engine) {
  const baseNm = els.baseNmAsistencia.value.trim();
  if (!/^\d+$/.test(baseNm) || baseNm.length < 5) {
    alert("Indique nmAsistencia inicial válido.");
    return;
  }

  const parallelCount = getParallelCount();
  const maxConcurrent = getMaxConcurrent();
  const scenarioIds = getSelectedScenarioIds();
  const useBrowser = engine === "browser";

  let editorPayloads;
  let editorSend;
  /* Sin escenarios marcados: usar el editor (válido para 1 o varios expedientes en paralelo). */
  if (!scenarioIds.length) {
    if (!validateAllPayloads()) return;
    try {
      editorPayloads = getCurrentPayloadsParsed();
      editorSend = getSendPayloadCount();
    } catch (e) {
      alert(e.message);
      return;
    }
  }

  const modeLabel = useBrowser ? "navegador(es) visible(s)" : "API";
  /* No usar confirm(): en vistas embebidas / algunos navegadores no aparece y parece que «no hace nada». */
  els.progressText.textContent = `Iniciando ${parallelCount} expediente(s) (${modeLabel}), máx. ${maxConcurrent} a la vez…`;

  setUiRunning(true);
  els.logOutput.innerHTML = "";
  els.progressBar.classList.remove("hidden");

  const body = {
    engine: useBrowser ? "browser" : "api",
    queueUrl: els.queueUrl.value.trim(),
    delaySeconds: Number(els.delaySeconds.value) || 5,
    baseNmAsistencia: baseNm,
    parallelCount,
    maxConcurrent,
    username: els.username.value.trim(),
    password: els.password.value,
    headless: false,
  };

  if (scenarioIds.length) {
    body.scenarioIds = scenarioIds;
  } else {
    body.payloads = editorPayloads;
    body.sendPayloadCount = editorSend;
  }

  let res;
  try {
    res = await fetch("/api/run-parallel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (netErr) {
    setUiRunning(false);
    alert(`No se pudo contactar al servidor: ${netErr.message}`);
    return;
  }

  let data = {};
  try {
    const txt = await res.text();
    if (txt) data = JSON.parse(txt);
  } catch {
    setUiRunning(false);
    alert(`Respuesta inválida del servidor (HTTP ${res.status}). ¿Está npm start en marcha?`);
    return;
  }

  if (!res.ok) {
    setUiRunning(false);
    alert(data.error || `Error al iniciar (HTTP ${res.status})`);
    return;
  }

  if (data.reservedPreview?.length) {
    els.nmPreview.textContent = `Reservados: ${data.reservedPreview[0]} → ${data.reservedPreview[data.reservedPreview.length - 1]}`;
  }

  pollStatus();
}

async function runRobotSequential() {
  if (!validateAllPayloads()) return;
  let parsed;
  try {
    parsed = getPayloadsForSend();
  } catch (e) {
    alert(e.message);
    return;
  }

  setUiRunning(true);
  els.logOutput.innerHTML = "";
  els.progressBar.classList.remove("hidden");

  const baseNm = els.baseNmAsistencia.value.trim();
  if (!/^\d+$/.test(baseNm) || baseNm.length < 5) {
    alert("Indique un nmAsistencia inicial válido (solo números, mínimo 5 dígitos).");
    return;
  }

  const body = {
    queueUrl: els.queueUrl.value.trim(),
    delaySeconds: Number(els.delaySeconds.value) || 5,
    rounds: Number(els.rounds.value) || 1,
    baseNmAsistencia: baseNm,
    username: els.username.value.trim(),
    password: els.password.value,
    payloads: parsed,
    sendPayloadCount: parsed.length,
    headless: false,
  };

  const res = await fetch("/api/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (!res.ok) {
    setUiRunning(false);
    alert(data.error || "Error al iniciar");
    return;
  }

  pollStatus();
}

async function startExecution() {
  const mode = getRunMode();
  const parallelCount = getParallelCount();

  if (mode === "visible" && parallelCount === 1) {
    await runRobotSequential();
    return;
  }

  await runParallelUnified(mode === "api" ? "api" : "browser");
}

async function stopRobot() {
  await fetch("/api/stop", { method: "POST" });
  setUiRunning(false);
}

els.payloadEditor.addEventListener("input", () => {
  payloads[activeIndex] = els.payloadEditor.value;
  syncPayloadLabelsFromEditor();
  renderTabs();
});

if (els.btnPreviewPaste) els.btnPreviewPaste.addEventListener("click", previewPastedPayloads);
let pastePreviewTimer = null;
if (els.pastePayloadsInput) {
  els.pastePayloadsInput.addEventListener("input", () => {
    clearTimeout(pastePreviewTimer);
    pastePreviewTimer = setTimeout(() => previewPastedPayloads(), 500);
  });
}
if (els.btnApplyPaste) els.btnApplyPaste.addEventListener("click", applyPastedToEditor);
if (els.btnImportPasteSave) els.btnImportPasteSave.addEventListener("click", importPastedAndSave);
if (els.btnLoadPlomeroExample) {
  els.btnLoadPlomeroExample.addEventListener("click", async () => {
    await loadScenarios();
    const ex = scenariosCache.find((s) => s.name.includes("Plomero GINELA"));
    if (ex) {
      applyScenario(ex);
      if (els.importPastePanel) els.importPastePanel.open = false;
      return;
    }
    alert('Ejecute "Importar y guardar" tras pegar sus JSON, o recargue para ver el escenario "Plomero GINELA".');
  });
}

els.btnReloadDefaults.addEventListener("click", async () => {
  const res = await fetch("/api/config");
  const cfg = await res.json();
  setPayloadsFromDefaults(cfg.defaultPayloads);
});

if (els.scenarioSelect) {
  els.scenarioSelect.addEventListener("change", async () => {
    const id = els.scenarioSelect.value;
    const res = await fetch(`/api/scenarios/${id}`);
    if (res.ok) applyScenario(await res.json());
  });
}
if (els.btnSaveScenario) els.btnSaveScenario.addEventListener("click", saveCurrentScenario);
if (els.btnNewScenario) els.btnNewScenario.addEventListener("click", newScenario);

if (els.btnStartRun) els.btnStartRun.addEventListener("click", startExecution);
els.btnStop.addEventListener("click", stopRobot);
if (els.parallelCount) {
  els.parallelCount.addEventListener("input", () => {
    updateNmPreview();
    updateRunHints();
  });
}
if (els.baseNmAsistencia) els.baseNmAsistencia.addEventListener("input", updateNmPreview);
if (els.sendPayloadCount) {
  els.sendPayloadCount.addEventListener("change", syncPayloadSlotsFromInput);
  els.sendPayloadCount.addEventListener("input", () => {
    const v = clampPayloadCount(els.sendPayloadCount.value);
    if (String(v) !== els.sendPayloadCount.value) els.sendPayloadCount.value = String(v);
  });
}
if (els.btnSelectAllScenarios) {
  els.btnSelectAllScenarios.addEventListener("click", () => {
    els.scenarioList?.querySelectorAll(".scenario-check").forEach((c) => {
      c.checked = true;
    });
  });
}
if (els.btnSelectNoneScenarios) {
  els.btnSelectNoneScenarios.addEventListener("click", () => {
    els.scenarioList?.querySelectorAll(".scenario-check").forEach((c) => {
      c.checked = false;
    });
  });
}
els.btnSaveConfig.addEventListener("click", saveCurrentConfig);
els.historySearch.addEventListener("input", renderHistory);

els.btnCopyHistory?.addEventListener("click", () => {
  copyAllHistoryCases();
});

els.btnClearHistory?.addEventListener("click", async () => {
  const btn = els.btnClearHistory;
  if (!btn) return;

  /* Igual que escenarios: evitar confirm(), que en IFRAME / WebView a veces no aparece. */
  if (btn.dataset.confirming !== "1") {
    btn.dataset.confirming = "1";
    btn.textContent = "¿Confirmar vaciar?";
    btn.classList.add("confirm-pending");
    clearTimeout(clearHistoryConfirmTimer);
    clearHistoryConfirmTimer = setTimeout(resetClearHistoryButton, 5000);
    setHistoryToolbarHint("Pulse de nuevo dentro de 5 s para borrar todo el historial.", "");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Vaciando…";
  try {
    let res = await fetch("/api/history", { method: "DELETE" });
    if (!res.ok) {
      res = await fetch("/api/history/clear", { method: "POST" });
    }
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j.error) msg = j.error;
      } catch {
        /* ignore */
      }
      setHistoryToolbarHint(`No se pudo vaciar el historial: ${msg}`, "error");
      resetClearHistoryButton();
      return;
    }
    await loadHistory();
    setHistoryToolbarHint("Historial vaciado.", "success");
    resetClearHistoryButton();
  } catch (err) {
    setHistoryToolbarHint(`Error de red: ${err.message}`, "error");
    resetClearHistoryButton();
  } finally {
    btn.disabled = false;
  }
});

window.handleDeleteScenarioClick = handleDeleteScenarioClick;
window.deleteScenarioById = deleteScenarioById;

initScenarioListDelegation();
initRunMode();
loadConfig();
