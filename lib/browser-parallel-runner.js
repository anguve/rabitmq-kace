const { RabbitMQRobot } = require("./rabbitmq-robot");
const { reserveNmRange, releaseReservation, markNmUsed } = require("./nm-reservation");

class BrowserParallelRunner {
  constructor({ onLog, onProgress, onRoundComplete }) {
    this.onLog = onLog || (() => {});
    this.onProgress = onProgress || (() => {});
    this.onRoundComplete = onRoundComplete || null;
    this.abortRequested = false;
    this.running = false;
    this.activeWorkers = [];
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
    for (const w of this.activeWorkers) {
      w.abortRequested = true;
      w.stop().catch(() => {});
    }
    this.activeWorkers = [];
  }

  async runWorker(worker, ctx) {
    const { templates, nm, workerIndex, scenarioName, runId, roundTotal } = worker;
    const robot = new RabbitMQRobot({
      onLog: (entry) =>
        this.onLog({
          ...entry,
          message: `[Navegador ${workerIndex + 1}] ${entry.message}`,
        }),
      onRoundComplete: this.onRoundComplete,
    });

    robot.abortRequested = this.abortRequested;
    this.activeWorkers.push(robot);

    try {
      await robot.runExpediente({
        queueUrl: ctx.queueUrl,
        username: ctx.username,
        password: ctx.password,
        templates,
        nm,
        delaySeconds: ctx.delaySeconds,
        headless: ctx.headless,
        runId,
        roundIndex: workerIndex + 1,
        roundTotal,
        logPrefix: `${scenarioName} ·`,
      });
      markNmUsed(nm);
      return { workerIndex, nm, scenarioName, ok: true };
    } catch (err) {
      if (err.message === "cancelled") throw err;
      return {
        workerIndex,
        nm,
        scenarioName,
        ok: false,
        error: err.message,
      };
    } finally {
      this.activeWorkers = this.activeWorkers.filter((r) => r !== robot);
    }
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
            `[Navegador ${worker.workerIndex + 1}] Error: ${err.message}`,
            "error"
          );
        }
        completed += 1;
        this.progress({
          mode: "parallel",
          engine: "browser",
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
    maxConcurrent = 3,
    headless = false,
    runId,
    historyNms = [],
  }) {
    if (this.running) throw new Error("Ejecución paralela ya en curso.");
    if (!jobs?.length) throw new Error("No hay trabajos para ejecutar.");

    const count = jobs.length;
    if (count > 50) throw new Error("Máximo 50 navegadores en paralelo.");

    this.running = true;
    this.abortRequested = false;

    const concurrency = Math.min(50, Math.max(1, Number(maxConcurrent) || 3));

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
      `Robot visible en paralelo: ${count} expediente(s) · ${concurrency} navegador(es) a la vez · nm ${reserved[0]} → ${reserved[reserved.length - 1]}`
    );

    const ctx = {
      queueUrl,
      username,
      password,
      delaySeconds,
      headless,
      runId,
      roundTotal: count,
    };

    try {
      const results = await this.runPool(workers, concurrency, ctx);
      const ok = results.filter((r) => r.ok).length;
      this.log(
        `Paralelo visible terminado: ${ok}/${count} exitosos.`,
        ok === count ? "success" : "warn"
      );
      return { ok: !this.abortRequested && ok === count, results, reserved };
    } finally {
      releaseReservation(runId);
      this.running = false;
      this.activeWorkers = [];
    }
  }
}

module.exports = { BrowserParallelRunner };
