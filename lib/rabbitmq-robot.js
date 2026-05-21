const { chromium } = require("playwright");
const { incrementNmAsistencia, applyNmAsistenciaToPayloads } = require("./nm-asistencia");

const DEFAULT_QUEUE_URL =
  "https://myrtle-mustang.rmq.cloudamqp.com/#/queues/seguros.vh/seguros.asistencia.expedientes";

/** Hash obligatorio de la cola en RabbitMQ Management (vhost + nombre de cola). */
const QUEUE_HASH_PATH = "#/queues/seguros.vh/seguros.asistencia.expedientes";

/**
 * Garantiza ir a la pantalla de la cola expedientes (misma URL que pide Management).
 * Si en Conexión pusieron solo el host u otra cola, se corrige el fragmento #/queues/...
 */
function normalizeQueueUrl(queueUrl) {
  const raw = String(queueUrl || "").trim();
  if (!raw) return DEFAULT_QUEUE_URL;

  const hashIdx = raw.indexOf("#");
  const originPart = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
  const hashPart = hashIdx >= 0 ? raw.slice(hashIdx) : "";

  const okHash =
    hashPart.includes("seguros.asistencia.expedientes") &&
    hashPart.includes("seguros.vh") &&
    hashPart.includes("queues");

  if (okHash) return raw.replace(/\/+$/, "");

  try {
    const base = originPart.replace(/\/+$/, "");
    const u = new URL(base.includes("://") ? base : `https://${base}`);
    return `${u.origin}${QUEUE_HASH_PATH}`;
  } catch {
    return DEFAULT_QUEUE_URL;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class RabbitMQRobot {
  constructor({ onLog, onProgress, onRoundComplete }) {
    this.onLog = onLog || (() => {});
    this.onProgress = onProgress || (() => {});
    this.onRoundComplete = onRoundComplete || null;
    this.browser = null;
    this.page = null;
    this.running = false;
    this.abortRequested = false;
  }

  log(message, level = "info") {
    this.onLog({ message, level, at: new Date().toISOString() });
  }

  progress(data) {
    this.onProgress(data);
  }

  async stop() {
    this.abortRequested = true;
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        /* ignore */
      }
      this.browser = null;
      this.page = null;
    }
    this.running = false;
  }

  async loginIfNeeded(page, username, password) {
    const userField = page.locator('input[name="username"], input#username');
    const passField = page.locator('input[name="password"], input#password');

    if ((await userField.count()) === 0) {
      this.log("Sin formulario de login (sesión o credenciales en URL).");
      return;
    }

    this.log("Iniciando sesión en RabbitMQ Management...");
    await userField.first().fill(username);
    await passField.first().fill(password);
    await page.locator('button[type="submit"], input[type="submit"]').first().click();
    await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    await sleep(1500);
  }

  async scrollToPublishSection(page) {
    this.log("Buscando sección Publish message...");
    const publishHeading = page.getByText(/publish\s*message/i);
    await publishHeading.first().waitFor({ state: "visible", timeout: 60000 });
    await publishHeading.first().scrollIntoViewIfNeeded();
    await sleep(400);
    /* A veces el bloque está colapsado: un clic despliega el formulario */
    try {
      await publishHeading.first().click({ timeout: 2000 });
      await sleep(500);
    } catch {
      /* ya estaba abierto */
    }
    await sleep(600);
  }

  async findPayloadTextarea(page) {
    const tryInScope = async (scope) => {
      const candidates = [
        scope.locator('textarea[name="payload"]'),
        scope.locator('textarea[ng-model*="payload"]'),
        scope.locator('[ng-model*="payload"] textarea'),
        scope.locator('#publish-message textarea[name="payload"]'),
        scope.locator(".publish-message textarea"),
        scope.locator('label:has-text("Payload") ~ textarea'),
        scope.locator('label:has-text("Payload") + textarea'),
        scope.locator('div:has-text("Payload") textarea').filter({
          hasNot: scope.locator("[readonly]"),
        }),
      ];

      for (const locator of candidates) {
        try {
          const n = await locator.count();
          if (n > 0) {
            const first = locator.first();
            await first.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
            if (await first.isVisible().catch(() => false)) return first;
          }
        } catch {
          /* siguiente */
        }
      }

      const editable = scope.locator("textarea").filter({ hasNot: scope.locator("[readonly]") });
      const cnt = await editable.count();
      if (cnt > 0) {
        /* Preferir la que está debajo de Publish / Payload (suele ser la última del bloque) */
        const last = editable.last();
        await last.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
        if (await last.isVisible().catch(() => false)) return last;
      }
      return null;
    };

    let ta = await tryInScope(page);
    if (ta) return { textarea: ta, scope: page };

    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      try {
        ta = await tryInScope(frame);
        if (ta) {
          this.log("Campo payload encontrado dentro de un iframe.");
          return { textarea: ta, scope: frame };
        }
      } catch {
        /* ignorar */
      }
    }

    throw new Error("No se encontró el campo Payload (textarea).");
  }

  async setPayloadText(scope, textarea, payloadJson) {
    await textarea.scrollIntoViewIfNeeded();
    await textarea.click({ timeout: 15000 });
    await textarea.click({ clickCount: 3 });
    await textarea.press("Backspace").catch(() => {});

    await textarea.fill(payloadJson, { timeout: 30000 });

    /* AngularJS/ng-model a veces no ve el valor hasta disparar eventos */
    await textarea.evaluate((el, json) => {
      el.value = json;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      try {
        el.dispatchEvent(new InputEvent("input", { bubbles: true, data: json }));
      } catch {
        /* IE-era environments */
      }
    }, payloadJson);

    await sleep(300);

    const got = await textarea.inputValue().catch(() => "");
    if (!got || got.trim().length < 5) {
      throw new Error(
        "El campo Payload quedó vacío tras escribir (¿UI distinta o campo equivocado?)."
      );
    }
  }

  async clickPublish(scope) {
    const buttonCandidates = [
      scope.getByRole("button", { name: /publish\s*message/i }),
      scope.getByRole("button", { name: /^publish$/i }),
      scope.locator('button[type="submit"]:has-text("Publish")'),
      scope.locator('input[type="submit"][value="Publish message"]'),
      scope.locator('input[type="button"][value="Publish message"]'),
      scope.locator('button:has-text("Publish message")'),
      scope.locator(".publish-message button").filter({ hasText: /publish/i }),
    ];

    let lastErr = null;
    for (const btn of buttonCandidates) {
      try {
        const n = await btn.count();
        if (n === 0) continue;
        const b = btn.first();
        await b.waitFor({ state: "visible", timeout: 5000 });
        await b.scrollIntoViewIfNeeded();
        await sleep(200);
        await b.click({ timeout: 10000, force: true });
        return;
      } catch (e) {
        lastErr = e;
      }
    }

    throw new Error(
      lastErr
        ? `No se pudo pulsar Publicar: ${lastErr.message}`
        : 'No se encontró el botón "Publish message".'
    );
  }

  async publishOne(page, payloadJson, index, total) {
    const { textarea, scope } = await this.findPayloadTextarea(page);
    await this.setPayloadText(scope, textarea, payloadJson);
    await sleep(450);

    try {
      await this.clickPublish(scope);
    } catch (err) {
      this.log(`Fallo al publicar (${index + 1}/${total}): ${err.message}`, "error");
      throw err;
    }

    this.log(`Payload ${index + 1}/${total} publicado.`, "success");
    await sleep(1800);
  }

  /**
   * Login → URL exacta de la cola (hash SPA) → esperar carga → sección Publish message.
   */
  async navigateToQueuePublishUI(page, queueUrl, username, password) {
    const raw = String(queueUrl || "").trim();
    const target = normalizeQueueUrl(queueUrl);
    const baseUrl = target.split("#")[0];

    if (target !== raw && raw) {
      this.log(`URL de cola ajustada a expedientes: ${target}`, "info");
    }

    this.log(`Paso 1/3: ${baseUrl} (sesión / login)`);
    await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
    await this.loginIfNeeded(page, username, password);

    this.log(`Paso 2/3: abrir cola expedientes → ${target}`);
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 90000 });

    await page
      .waitForFunction(
        () => {
          const h = window.location.hash || "";
          return (
            h.includes("seguros.asistencia.expedientes") &&
            h.includes("seguros.vh") &&
            h.includes("queues")
          );
        },
        { timeout: 25000 }
      )
      .catch(() => {
        this.log(
          "Aviso: el hash de la página no coincide con la cola expedientes; compruebe URL en Conexión.",
          "warn"
        );
      });

    await page.waitForLoadState("networkidle", { timeout: 45000 }).catch(() => {});
    await sleep(2200);

    /* Management suele mostrar el nombre de la cola en la cabecera */
    await page
      .getByText("seguros.asistencia.expedientes", { exact: false })
      .first()
      .waitFor({ state: "visible", timeout: 20000 })
      .catch(() => {
        this.log(
          "Aviso: no se ve aún el nombre de la cola en pantalla; se intenta Publish message igualmente.",
          "warn"
        );
      });

    this.log("Paso 3/3: localizar Payload y botón Publish message…");
    await this.scrollToPublishSection(page);
  }

  async openSession({ queueUrl, username, password, headless = false, slowMo = 80 }) {
    const headed = !Boolean(headless);
    if (
      headed &&
      process.platform === "linux" &&
      !process.env.DISPLAY &&
      !process.env.WAYLAND_DISPLAY
    ) {
      this.log(
        "AVISO: no hay DISPLAY/WAYLAND_DISPLAY. Las ventanas del robot pueden no mostrarse. Pruebe: export DISPLAY=:0 o xvfb-run npm start",
        "warn"
      );
    }

    const launchArgs = ["--start-maximized"];
    if (process.platform === "linux") {
      launchArgs.push("--no-sandbox", "--disable-setuid-sandbox");
    }

    this.browser = await chromium.launch({
      headless: Boolean(headless),
      slowMo: Number(slowMo) || 0,
      args: launchArgs,
    });

    const context = await this.browser.newContext({
      viewport: headless ? { width: 1400, height: 900 } : null,
      ignoreHTTPSErrors: true,
    });

    const page = await context.newPage();
    await this.navigateToQueuePublishUI(page, queueUrl, username, password);
    this.page = page;
    return page;
  }

  async closeSession(keepOpenMs = 0) {
    if (keepOpenMs > 0 && this.browser) {
      await sleep(keepOpenMs);
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
      this.page = null;
    }
  }

  /** Un expediente: un nm, N payloads en el mismo navegador. */
  async runExpediente({
    queueUrl = DEFAULT_QUEUE_URL,
    username,
    password,
    templates,
    nm,
    delaySeconds = 5,
    headless = false,
    runId = null,
    roundIndex = 1,
    roundTotal = 1,
    logPrefix = "",
  }) {
    const prefix = logPrefix ? `${logPrefix} ` : "";
    const log = (msg, level = "info") => this.log(`${prefix}${msg}`, level);

    if (!username || !password) {
      throw new Error("Usuario y contraseña de RabbitMQ son obligatorios.");
    }

    const list = applyNmAsistenciaToPayloads(templates, nm);
    const perRound = list.length;
    const delayMs = Math.max(0, Number(delaySeconds) || 5) * 1000;
    const estadosRonda = list.map((p) => p.dsEstadoServicio || "—");

    log(`Inicio · nm ${nm} · ${perRound} envío(s)`);
    const page = await this.openSession({ queueUrl, username, password, headless });

    try {
      for (let i = 0; i < list.length; i++) {
        if (this.abortRequested) throw new Error("cancelled");

        const payloadStr = JSON.stringify(list[i], null, 2);
        const estado = list[i].dsEstadoServicio || `paso ${i + 1}`;
        log(`${estado} (${i + 1}/${perRound})`);
        await this.publishOne(page, payloadStr, i, perRound);

        if (i < list.length - 1 && !this.abortRequested) {
          log(`Esperando ${delaySeconds}s…`);
          await sleep(delayMs);
        }
      }

      if (this.abortRequested) throw new Error("cancelled");

      const caseData = {
        completedAt: new Date().toISOString(),
        nmAsistencia: nm,
        roundIndex,
        roundTotal,
        runId,
        estados: estadosRonda,
        status: "completo",
      };

      if (this.onRoundComplete) {
        await this.onRoundComplete(caseData);
      }

      log(`Completado · ${estadosRonda.join(" → ")}`, "success");
      return { ok: true, nm, estados: estadosRonda };
    } finally {
      await this.closeSession(2000);
    }
  }

  async run({
    payloads,
    queueUrl = DEFAULT_QUEUE_URL,
    username,
    password,
    delaySeconds = 5,
    rounds = 1,
    baseNmAsistencia,
    headless = false,
    slowMo = 80,
    runId = null,
  }) {
    if (this.running) {
      throw new Error("El robot ya está en ejecución.");
    }

    if (!Array.isArray(payloads) || payloads.length < 1) {
      throw new Error("Se requiere al menos un payload JSON.");
    }

    const templates = payloads.map((p) =>
      typeof p === "string" ? JSON.parse(p) : structuredClone(p)
    );
    const perRound = templates.length;
    const roundCount = Math.max(1, Number(rounds) || 1);

    const baseNm =
      baseNmAsistencia ||
      templates[0]?.nmAsistencia ||
      (() => {
        throw new Error("Indique nmAsistencia base.");
      })();

    const totalSteps = perRound * roundCount;

    if (!username || !password) {
      throw new Error("Usuario y contraseña de RabbitMQ son obligatorios.");
    }

    this.running = true;
    this.abortRequested = false;

    const delayMs = Math.max(0, Number(delaySeconds) || 5) * 1000;

    try {
      this.log("Abriendo navegador (modo visible)...");
      this.browser = await chromium.launch({
        headless: Boolean(headless),
        slowMo: Number(slowMo) || 0,
        args: ["--start-maximized"],
      });

      const context = await this.browser.newContext({
        viewport: headless ? { width: 1400, height: 900 } : null,
        ignoreHTTPSErrors: true,
      });

      this.page = await context.newPage();

      const targetQueue = normalizeQueueUrl(queueUrl);
      await this.navigateToQueuePublishUI(this.page, targetQueue, username, password);

      let published = 0;
      let globalStep = 0;
      const nmAsistenciaList = [];

      for (let r = 0; r < roundCount; r++) {
        if (this.abortRequested) break;

        const nm = incrementNmAsistencia(baseNm, r);
        nmAsistenciaList.push(nm);
        const roundPayloads = applyNmAsistenciaToPayloads(templates, nm);

        this.log(
          `—— Ronda ${r + 1}/${roundCount} — nmAsistencia: ${nm} (mismo número en los ${perRound} envíos) ——`,
          "info"
        );

        const estadosRonda = roundPayloads.map((p) => p.dsEstadoServicio || "—");
        let pasosCompletados = 0;

        for (let i = 0; i < roundPayloads.length; i++) {
          if (this.abortRequested) {
            this.log("Ejecución cancelada por el usuario.", "warn");
            break;
          }

          globalStep += 1;
          const obj = roundPayloads[i];
          pasosCompletados += 1;
          const payloadStr = JSON.stringify(obj, null, 2);
          const estado = obj.dsEstadoServicio || `paso ${i + 1}`;

          this.progress({
            current: globalStep,
            total: totalSteps,
            round: r + 1,
            roundTotal: roundCount,
            stepInRound: i + 1,
            stepsPerRound: perRound,
            nmAsistencia: nm,
            estado,
            status: "publishing",
          });

          this.log(
            `Ronda ${r + 1} · ${estado} (${i + 1}/${perRound}) · nmAsistencia ${nm}`
          );
          await this.publishOne(this.page, payloadStr, i, perRound);
          published += 1;

          const moreInRound = i < roundPayloads.length - 1;
          const moreRounds = r < roundCount - 1;
          if ((moreInRound || (moreRounds && i === roundPayloads.length - 1)) && !this.abortRequested) {
            const label = moreInRound ? "siguiente estado" : "siguiente ronda (nuevo expediente)";
            this.log(`Esperando ${delaySeconds}s antes del ${label}...`);
            this.progress({
              current: globalStep,
              total: totalSteps,
              round: r + 1,
              roundTotal: roundCount,
              nmAsistencia: nm,
              status: "waiting",
              waitSeconds: delaySeconds,
            });
            await sleep(delayMs);
          }
        }

        if (pasosCompletados === perRound && !this.abortRequested) {
          const caseData = {
            completedAt: new Date().toISOString(),
            nmAsistencia: nm,
            roundIndex: r + 1,
            roundTotal: roundCount,
            runId,
            baseNmAsistencia: baseNm,
            estados: estadosRonda,
            status: "completo",
          };

          if (this.onRoundComplete) {
            await this.onRoundComplete(caseData);
          }

          this.progress({
            current: globalStep,
            total: totalSteps,
            round: r + 1,
            roundTotal: roundCount,
            nmAsistencia: nm,
            status: "round_complete",
            casoRegistrado: true,
          });

          this.log(
            `Caso registrado en historial: ${nm} (${estadosRonda.join(" → ")})`,
            "success"
          );
        }
      }

      if (!this.abortRequested) {
        this.progress({
          current: totalSteps,
          total: totalSteps,
          round: roundCount,
          roundTotal: roundCount,
          payloadCount: perRound,
          status: "done",
        });
        this.log(
          `Completado: ${roundCount} ronda(s) × ${perRound} mensajes = ${published} publicaciones.`,
          "success"
        );
      }

      const completedRounds = this.abortRequested
        ? nmAsistenciaList.length
        : roundCount;

      return {
        ok: !this.abortRequested,
        published: this.abortRequested ? "partial" : published,
        rounds: roundCount,
        completedRounds,
        perRound,
        baseNmAsistencia: baseNm,
        nmAsistenciaList: this.abortRequested
          ? nmAsistenciaList.slice(0, completedRounds)
          : nmAsistenciaList,
        expected: totalSteps,
      };
    } finally {
      this.running = false;
      if (this.browser && !this.abortRequested) {
        this.log("Manteniendo navegador abierto 5 s para revisión...");
        await sleep(5000);
      }
      if (this.browser) {
        await this.browser.close().catch(() => {});
        this.browser = null;
        this.page = null;
      }
    }
  }
}

module.exports = { RabbitMQRobot, DEFAULT_QUEUE_URL, normalizeQueueUrl, QUEUE_HASH_PATH };
