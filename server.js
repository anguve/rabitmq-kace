require("dotenv").config();

const crypto = require("crypto");
const express = require("express");
const path = require("path");
const { RabbitMQRobot, DEFAULT_QUEUE_URL } = require("./lib/rabbitmq-robot");
const {
  defaultPayloads,
  MAX_PAYLOAD_SLOTS,
  DEFAULT_SEND_COUNT,
  payloadLabels,
} = require("./lib/default-payloads");
const { clampPayloadCount, slicePayloadsForSend } = require("./lib/payload-utils");
const storage = require("./lib/storage");
const { ParallelRunner, buildParallelJobs } = require("./lib/parallel-runner");
const { BrowserParallelRunner } = require("./lib/browser-parallel-runner");
const { buildNmRange } = require("./lib/nm-reservation");
const {
  parsePastedPayloads,
  describePayloadFlow,
  suggestScenarioName,
} = require("./lib/parse-payloads-paste");
const plomeroGinela = require("./lib/scenarios/plomero-ginela");

const app = express();
const PORT = process.env.PORT || 3847;

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

let robot = null;
let parallelRunner = null;
let browserParallelRunner = null;
let runState = {
  running: false,
  mode: null,
  logs: [],
  progress: null,
  lastResult: null,
  error: null,
};

const MAX_LOGS = 200;

function pushLog(entry) {
  runState.logs.push(entry);
  if (runState.logs.length > MAX_LOGS) {
    runState.logs = runState.logs.slice(-MAX_LOGS);
  }
}

app.get("/api/config", (_req, res) => {
  res.json({
    queueUrl: process.env.RMQ_QUEUE_URL || DEFAULT_QUEUE_URL,
    username: process.env.RMQ_USER || "",
    delaySeconds: Number(process.env.RMQ_DELAY_SECONDS) || 5,
    rounds: Number(process.env.RMQ_ROUNDS) || 3,
    baseNmAsistencia: defaultPayloads[0]?.nmAsistencia || "",
    defaultPayloads,
    maxPayloadSlots: MAX_PAYLOAD_SLOTS,
    defaultSendCount: DEFAULT_SEND_COUNT,
    payloadLabels,
  });
});

app.get("/api/configs", (_req, res) => {
  res.json(storage.listConfigs());
});

app.get("/api/configs/:id", (req, res) => {
  const cfg = storage.getConfig(req.params.id);
  if (!cfg) return res.status(404).json({ error: "Configuración no encontrada." });
  res.json(cfg);
});

app.post("/api/configs", (req, res) => {
  try {
    const saved = storage.saveConfig(req.body);
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete("/api/configs/:id", (req, res) => {
  storage.deleteConfig(req.params.id);
  res.json({ ok: true });
});

app.get("/api/scenarios", (_req, res) => {
  storage.seedScenariosIfEmpty(defaultPayloads);
  res.json(storage.listScenarios());
});

app.post("/api/scenarios", (req, res) => {
  try {
    const saved = storage.saveScenario(req.body);
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/scenarios/parse-paste", (req, res) => {
  try {
    const payloads = parsePastedPayloads(req.body.text || "");
    res.json({
      count: payloads.length,
      flow: describePayloadFlow(payloads),
      suggestedName: suggestScenarioName(payloads),
      payloads,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/scenarios/import-paste", (req, res) => {
  try {
    const payloads = parsePastedPayloads(req.body.text || "");
    const name = String(req.body.name || suggestScenarioName(payloads)).trim();
    const saved = storage.saveScenario({
      name,
      description: describePayloadFlow(payloads),
      payloads,
      sendPayloadCount: Math.min(
        payloads.length,
        clampPayloadCount(req.body.sendPayloadCount ?? payloads.length)
      ),
    });
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/scenarios/:id", (req, res) => {
  const scenario = storage.getScenario(req.params.id);
  if (!scenario) return res.status(404).json({ error: "Escenario no encontrado." });
  res.json(scenario);
});

app.delete("/api/scenarios/:id", (req, res) => {
  const removed = storage.deleteScenario(req.params.id);
  if (!removed) {
    return res.status(404).json({ error: "Escenario no encontrado." });
  }
  res.json({ ok: true });
});

app.get("/api/history", (_req, res) => {
  res.json(storage.listHistory());
});

/* Ruta exacta antes que /:id para que «DELETE /api/history» no se confunda en algunos proxies. */
app.delete("/api/history", (_req, res) => {
  storage.clearHistory();
  res.json({ ok: true });
});

app.post("/api/history/clear", (_req, res) => {
  storage.clearHistory();
  res.json({ ok: true });
});

app.delete("/api/history/:id", (req, res) => {
  storage.deleteHistoryEntry(req.params.id);
  res.json({ ok: true });
});

app.get("/api/status", (_req, res) => {
  res.json(runState);
});

app.get("/api/nm-preview", (req, res) => {
  try {
    const base = req.query.base;
    const count = Math.min(50, Math.max(1, Number(req.query.count) || 1));
    if (!base) return res.status(400).json({ error: "Parámetro base requerido." });
    const range = buildNmRange(base, count);
    res.json({ base, count, range, first: range[0], last: range[range.length - 1] });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/stop", async (_req, res) => {
  if (robot) await robot.stop();
  if (parallelRunner) parallelRunner.stop();
  if (browserParallelRunner) browserParallelRunner.stop();
  runState.running = false;
  runState.mode = null;
  pushLog({ message: "Detención solicitada.", level: "warn", at: new Date().toISOString() });
  res.json({ ok: true });
});

app.post("/api/run", async (req, res) => {
  if (runState.running) {
    return res.status(409).json({ error: "Ya hay una ejecución en curso." });
  }

  const {
    payloads,
    queueUrl,
    username,
    password,
    delaySeconds = 5,
    rounds = 1,
    baseNmAsistencia,
    sendPayloadCount,
    headless = false,
  } = req.body;

  const user = username || process.env.RMQ_USER;
  const pass = password || process.env.RMQ_PASSWORD;

  if (!user || !pass) {
    return res.status(400).json({
      error: "Configure RMQ_USER y RMQ_PASSWORD en .env o envíelos desde el formulario.",
    });
  }

  const sendCount = clampPayloadCount(
    sendPayloadCount ?? process.env.RMQ_SEND_PAYLOAD_COUNT ?? DEFAULT_SEND_COUNT
  );

  let list;
  try {
    list = slicePayloadsForSend(payloads || defaultPayloads, sendCount);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }

  const roundCount = Math.max(1, Number(rounds) || Number(process.env.RMQ_ROUNDS) || 1);
  const totalSteps = sendCount * roundCount;
  const baseNm =
    baseNmAsistencia || list[0]?.nmAsistencia || defaultPayloads[0]?.nmAsistencia;

  const runId = crypto.randomUUID();

  runState = {
    running: true,
    mode: "browser",
    logs: [],
    progress: { current: 0, total: totalSteps, status: "starting" },
    lastResult: null,
    error: null,
  };

  res.json({ ok: true, message: "Robot iniciado. Abra la ventana del navegador." });

  robot = new RabbitMQRobot({
    onLog: pushLog,
    onProgress: (p) => {
      runState.progress = p;
    },
    onRoundComplete: (caseData) => {
      storage.addHistoryCase(caseData);
    },
  });

  let result = null;
  let error = null;

  try {
    result = await robot.run({
      payloads: list,
      queueUrl: queueUrl || process.env.RMQ_QUEUE_URL || DEFAULT_QUEUE_URL,
      username: user,
      password: pass,
      delaySeconds,
      rounds: roundCount,
      baseNmAsistencia: baseNm,
      headless,
      runId,
    });
    runState.lastResult = result;
  } catch (err) {
    error = err.message;
    runState.error = error;
    pushLog({ message: error, level: "error", at: new Date().toISOString() });
  } finally {
    runState.running = false;
    runState.mode = null;
    robot = null;
  }
});

app.post("/api/run-parallel", async (req, res) => {
  if (runState.running) {
    return res.status(409).json({ error: "Ya hay una ejecución en curso." });
  }

  const {
    engine = "api",
    scenarioIds,
    parallelCount,
    queueUrl,
    username,
    password,
    delaySeconds = 5,
    baseNmAsistencia,
    sendPayloadCount,
    maxConcurrent = 10,
    headless = false,
  } = req.body;

  const useBrowser = engine === "browser" || engine === "visible";

  const user = username || process.env.RMQ_USER;
  const pass = password || process.env.RMQ_PASSWORD;

  if (!user || !pass) {
    return res.status(400).json({ error: "Configure credenciales RabbitMQ." });
  }

  const count = Math.min(50, Math.max(1, Number(parallelCount) || 1));
  const baseNm = baseNmAsistencia || defaultPayloads[0]?.nmAsistencia;

  storage.seedScenariosIfEmpty(defaultPayloads);
  let scenarios = storage.listScenarios();

  if (Array.isArray(scenarioIds) && scenarioIds.length) {
    scenarios = scenarioIds
      .map((id) => storage.getScenario(id))
      .filter(Boolean);
  }

  const sendCount = clampPayloadCount(
    sendPayloadCount ?? process.env.RMQ_SEND_PAYLOAD_COUNT ?? DEFAULT_SEND_COUNT
  );

  let jobs;
  if (!scenarios.length) {
    const inline = req.body.payloads;
    if (Array.isArray(inline) && inline.length) {
      const inlineSend = clampPayloadCount(
        req.body.sendPayloadCount ?? sendCount,
        sendCount
      );
      let list;
      try {
        list = slicePayloadsForSend(inline, inlineSend);
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
      jobs = Array.from({ length: count }, () => ({
        scenarioName: "editor",
        sendPayloadCount: inlineSend,
        payloads: list,
      }));
    } else {
      return res.status(400).json({
        error: "Seleccione al menos un escenario o envíe payloads desde el editor.",
      });
    }
  } else {
    jobs = buildParallelJobs(scenarios, count, sendCount);
  }
  const runId = crypto.randomUUID();

  const runMode = useBrowser ? "parallel-browser" : "parallel";

  runState = {
    running: true,
    mode: runMode,
    logs: [],
    progress: {
      mode: "parallel",
      engine: useBrowser ? "browser" : "api",
      current: 0,
      total: count,
      status: "starting",
    },
    lastResult: null,
    error: null,
  };

  const engineLabel = useBrowser ? "navegadores visibles" : "API RabbitMQ";
  pushLog({
    message: `Inicio paralelo (${engineLabel}): ${count} expediente(s), pool ${Math.min(Number(maxConcurrent) || 10, count)}.`,
    level: "info",
    at: new Date().toISOString(),
  });

  res.json({
    ok: true,
    message: `${count} expediente(s) en paralelo (máx. ${maxConcurrent} simultáneos) · ${engineLabel}.`,
    reservedPreview: buildNmRange(baseNm, count),
  });

  const runnerOpts = {
    onLog: pushLog,
    onProgress: (p) => {
      runState.progress = p;
    },
    onRoundComplete: (caseData) => storage.addHistoryCase(caseData),
  };

  const historyNms = storage.listHistory().map((h) => h.nmAsistencia);
  const queue = queueUrl || process.env.RMQ_QUEUE_URL || DEFAULT_QUEUE_URL;

  try {
    if (useBrowser) {
      browserParallelRunner = new BrowserParallelRunner(runnerOpts);
      const result = await browserParallelRunner.run({
        jobs,
        queueUrl: queue,
        username: user,
        password: pass,
        baseNmAsistencia: baseNm,
        delaySeconds,
        maxConcurrent,
        headless,
        runId,
        historyNms,
      });
      runState.lastResult = result;
    } else {
      parallelRunner = new ParallelRunner(runnerOpts);
      const result = await parallelRunner.run({
        jobs,
        queueUrl: queue,
        username: user,
        password: pass,
        baseNmAsistencia: baseNm,
        delaySeconds,
        maxConcurrent,
        runId,
        historyNms,
      });
      runState.lastResult = result;
    }
  } catch (err) {
    runState.error = err.message;
    pushLog({ message: err.message, level: "error", at: new Date().toISOString() });
  } finally {
    runState.running = false;
    runState.mode = null;
    parallelRunner = null;
    browserParallelRunner = null;
  }
});

app.listen(PORT, () => {
  console.log(`Automatización expediente: http://localhost:${PORT}`);
  console.log(`Datos guardados en: ${path.join(__dirname, "data")}`);
});
