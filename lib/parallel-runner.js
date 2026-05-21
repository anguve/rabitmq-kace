const { incrementNmAsistencia, applyNmAsistenciaToPayloads } = require("./nm-asistencia");
const {
  parseQueueFromManagementUrl,
  managementApiBase,
  publishMessage,
} = require("./rabbitmq-publish-api");
const { reserveNmRange, releaseReservation } = require("./nm-reservation");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ParallelRunner {
  constructor({ onLog, onProgress, onRoundComplete }) {
    this.onLog = onLog || (() => {});
    this.onProgress = onProgress || (() => {});
    this.onRoundComplete = onRoundComplete || null;
    this.abortRequested = false;
    this.running = false;
  }

  log(message, level = "info") {
    this.onLog({ message, level, at: new Date().toISOString() });
  }

  progress(data) {
    this.onProgress(data);
  }

  stop() {
    this.abortRequested = true;
    this.running = false;
  }

  async runWorker(worker, ctx) {
    const { templates, nm, workerIndex, scenarioName, delayMs, runId, roundTotal } = worker;
    const payloads = applyNmAsistenciaToPayloads(templates, nm);
    const estados = payloads.map((p) => p.dsEstadoServicio || "—");

    this.log(`[Worker ${workerIndex + 1}] Inicio · ${scenarioName} · nm ${nm}`);

    for (let i = 0; i < payloads.length; i++) {
      if (this.abortRequested) throw new Error("cancelled");

      await publishMessage({
        managementBase: ctx.managementBase,
        vhost: ctx.vhost,
        routingKey: ctx.routingKey,
        username: ctx.username,
        password: ctx.password,
        payload: payloads[i],
      });

      this.log(
        `[Worker ${workerIndex + 1}] ${estados[i]} (${i + 1}/${payloads.length}) · ${nm}`,
        "success"
      );

      if (i < payloads.length - 1) {
        await sleep(delayMs);
      }
    }

    const caseData = {
      completedAt: new Date().toISOString(),
      nmAsistencia: nm,
      roundIndex: workerIndex + 1,
      roundTotal,
      runId,
      baseNmAsistencia: ctx.baseNm,
      estados,
      status: "completo",
    };

    if (this.onRoundComplete) {
      await this.onRoundComplete(caseData);
    }

    const { markNmUsed } = require("./nm-reservation");
    markNmUsed(nm);

    return { workerIndex, nm, scenarioName, ok: true };
  }

  async runPool(workers, maxConcurrent, ctx) {
    const results = [];
    let index = 0;
    let completed = 0;
    const total = workers.length;

    const runNext = async () => {
      while (index < workers.length && !this.abortRequested) {
        const current = index++;
        const worker = workers[current];
        try {
          const result = await this.runWorker(worker, ctx);
          results.push(result);
        } catch (err) {
          if (err.message === "cancelled") break;
          results.push({
            workerIndex: worker.workerIndex,
            nm: worker.nm,
            scenarioName: worker.scenarioName,
            ok: false,
            error: err.message,
          });
          this.log(
            `[Worker ${worker.workerIndex + 1}] Error: ${err.message}`,
            "error"
          );
        }
        completed += 1;
        this.progress({
          mode: "parallel",
          current: completed,
          total,
          status: completed >= total ? "done" : "running",
        });
      }
    };

    const poolSize = Math.min(maxConcurrent, workers.length);
    await Promise.all(Array.from({ length: poolSize }, () => runNext()));
    return results;
  }

  async run({
    jobs,
    queueUrl,
    username,
    password,
    baseNmAsistencia,
    delaySeconds = 5,
    maxConcurrent = 10,
    runId,
    historyNms = [],
  }) {
    if (this.running) throw new Error("Ejecución paralela ya en curso.");
    if (!jobs?.length) throw new Error("No hay trabajos para ejecutar.");

    const count = jobs.length;
    if (count > 50) throw new Error("Máximo 50 ejecuciones paralelas.");

    this.running = true;
    this.abortRequested = false;

    const { vhost, routingKey } = parseQueueFromManagementUrl(queueUrl);
    const managementBase = managementApiBase(queueUrl);
    const delayMs = Math.max(0, Number(delaySeconds) || 5) * 1000;
    const concurrency = Math.min(50, Math.max(1, Number(maxConcurrent) || 10));

    let reserved = [];
    try {
      reserved = reserveNmRange(baseNmAsistencia, count, runId, historyNms);
    } catch (e) {
      this.running = false;
      throw e;
    }

    const workers = jobs.map((job, i) => ({
      workerIndex: i,
      scenarioName: job.scenarioName || `escenario-${i + 1}`,
      templates: job.payloads,
      nm: reserved[i],
    }));

    this.log(
      `Paralelo: ${count} expedientes · ${concurrency} simultáneos · nm ${reserved[0]} → ${reserved[reserved.length - 1]}`
    );

    const ctx = {
      managementBase,
      vhost,
      routingKey,
      username,
      password,
      baseNm: baseNmAsistencia,
      runId,
      roundTotal: count,
    };

    try {
      const results = await this.runPool(workers, concurrency, ctx);
      const ok = results.filter((r) => r.ok).length;
      this.log(`Paralelo terminado: ${ok}/${count} exitosos.`, ok === count ? "success" : "warn");
      return { ok: this.abortRequested ? false : ok === count, results, reserved };
    } finally {
      releaseReservation(runId);
      this.running = false;
    }
  }
}

function buildParallelJobs(scenarios, parallelCount, fallbackSendCount) {
  const { slicePayloadsForSend, resolveScenarioSendCount } = require("./payload-utils");
  const jobs = [];
  for (let i = 0; i < parallelCount; i++) {
    const scenario = scenarios[i % scenarios.length];
    const sendCount = resolveScenarioSendCount(scenario, fallbackSendCount);
    jobs.push({
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      sendPayloadCount: sendCount,
      payloads: slicePayloadsForSend(scenario.payloads, sendCount),
    });
  }
  return jobs;
}

module.exports = { ParallelRunner, buildParallelJobs, buildNmRange: require("./nm-reservation").buildNmRange };
