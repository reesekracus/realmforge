var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker/rules.ts
var TRIES = 5;
var LOCK_MS = 3 * 6e4;
var LOCK_MAX = 24 * 36e5;
var nameKey = /* @__PURE__ */ __name((name) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase(), "nameKey");
var validName = /* @__PURE__ */ __name((name) => typeof name === "string" && nameKey(name).length >= 2 && nameKey(name).length <= 20 && !/[\u0000-\u001f<>]/.test(name), "validName");
var validCode = /* @__PURE__ */ __name((code) => typeof code === "string" && /^\d{4}$/.test(code), "validCode");
var lockFor = /* @__PURE__ */ __name((locks) => Math.min(LOCK_MAX, LOCK_MS * 2 ** Math.max(0, locks - 1)), "lockFor");

// worker/index.ts
var IP_TRIES = 40;
var IP_WINDOW = 36e5;
var MAX_SLOTS = 20;
var MAX_DATA = 15e5;
var MAX_META = 24e3;
var SLOT = /^[a-z0-9][a-z0-9.-]{0,39}$/;
var SCHEMA = [
  "CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, pair TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, player TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, locks INTEGER NOT NULL, until INTEGER NOT NULL, at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS saves (player TEXT NOT NULL, slot TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL, meta TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (player, slot))"
];
var ready = null;
var json = /* @__PURE__ */ __name((body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } }), "json");
var fail = /* @__PURE__ */ __name((status, error, extra = {}) => json({ error, ...extra }, status), "fail");
async function sha(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha, "sha");
var randomId = /* @__PURE__ */ __name(() => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join(""), "randomId");
async function triesOf(env, key, now) {
  const r = await env.DB.prepare("SELECT fails, locks, until, at FROM tries WHERE key = ?").bind(key).first();
  if (!r) return { fails: 0, locks: 0, until: 0, at: now };
  if (now - r.at > LOCK_MAX && now > r.until) return { fails: 0, locks: 0, until: 0, at: now };
  return r;
}
__name(triesOf, "triesOf");
async function saveTries(env, key, t) {
  await env.DB.prepare("INSERT INTO tries (key, fails, locks, until, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(key) DO UPDATE SET fails = ?2, locks = ?3, until = ?4, at = ?5").bind(key, t.fails, t.locks, t.until, t.at).run();
}
__name(saveTries, "saveTries");
async function wrongTry(env, key, now) {
  const t = await triesOf(env, key, now);
  t.fails += 1;
  t.at = now;
  if (t.fails >= TRIES) {
    t.locks += 1;
    t.fails = 0;
    t.until = now + lockFor(t.locks);
  }
  await saveTries(env, key, t);
  return { left: t.until > now ? 0 : TRIES - t.fails, wait: t.until > now ? Math.ceil((t.until - now) / 1e3) : 0 };
}
__name(wrongTry, "wrongTry");
async function join(req, env, now) {
  const body = await req.json().catch(() => null);
  if (!body || body.mode !== "create" && body.mode !== "signin") return fail(400, "bad-request");
  if (!validName(body.name)) return fail(400, "bad-name");
  if (!validCode(body.code)) return fail(400, "bad-code");
  const key = nameKey(body.name);
  const lockKey = "n:" + await sha(key);
  const ip = req.headers.get("cf-connecting-ip") ?? "local", ipKey = "ip:" + await sha(ip);
  const ipT = await triesOf(env, ipKey, now);
  if (ipT.until > now) return fail(429, "too-many", { wait: Math.ceil((ipT.until - now) / 1e3) });
  const t = await triesOf(env, lockKey, now);
  if (t.until > now) return fail(423, "locked", { wait: Math.ceil((t.until - now) / 1e3) });
  const pair = await sha(`realmforge|${key}|${body.code}`);
  const player = await env.DB.prepare("SELECT id, name FROM players WHERE pair = ?").bind(pair).first();
  const wrong = /* @__PURE__ */ __name(async (status, error) => {
    const w = await wrongTry(env, lockKey, now);
    const ipFails = ipT.fails + 1;
    await saveTries(env, ipKey, ipFails >= IP_TRIES ? { fails: 0, locks: ipT.locks + 1, until: now + IP_WINDOW, at: now } : { ...ipT, fails: ipFails, at: now });
    return w.wait ? fail(423, "locked", { wait: w.wait }) : fail(status, error, { left: w.left });
  }, "wrong");
  let id, name;
  if (body.mode === "create") {
    if (player) return wrong(409, "taken");
    id = randomId();
    name = body.name.normalize("NFKC").trim().replace(/\s+/g, " ");
    await env.DB.prepare("INSERT INTO players (id, pair, name, created) VALUES (?, ?, ?, ?)").bind(id, pair, name, now).run();
  } else {
    if (!player) return wrong(401, "wrong");
    ({ id, name } = player);
  }
  if (t.fails || t.locks) await env.DB.prepare("DELETE FROM tries WHERE key = ?").bind(lockKey).run();
  const token = randomId();
  await env.DB.prepare("INSERT INTO sessions (token, player, created, seen) VALUES (?, ?, ?, ?)").bind(await sha(token), id, now, now).run();
  return json({ token, name }, body.mode === "create" ? 201 : 200);
}
__name(join, "join");
async function playerOf(req, env) {
  const m = /^Bearer ([0-9a-f]{48})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const token = await sha(m[1]);
  const r = await env.DB.prepare("SELECT player FROM sessions WHERE token = ?").bind(token).first();
  return r ? { id: r.player, token } : null;
}
__name(playerOf, "playerOf");
async function saves(req, env, url, now) {
  const who = await playerOf(req, env);
  if (!who) return fail(401, "signed-out");
  const p = url.pathname.split("/").filter(Boolean);
  if (p[1] === "signout" && req.method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(who.token).run();
    return json({ ok: true });
  }
  if (p[1] !== "saves" || p.length > 3) return fail(404, "not-found");
  if (p.length === 2) {
    if (req.method !== "GET") return fail(405, "method");
    const r2 = await env.DB.prepare("SELECT slot, rev, updated, meta FROM saves WHERE player = ? ORDER BY updated DESC").bind(who.id).all();
    return json({ saves: r2.results.map((x) => ({ ...x, meta: JSON.parse(x.meta) })) });
  }
  const slot = decodeURIComponent(p[2]);
  if (!SLOT.test(slot)) return fail(400, "bad-slot");
  const row = await env.DB.prepare("SELECT rev, updated, meta FROM saves WHERE player = ? AND slot = ?").bind(who.id, slot).first();
  if (req.method === "GET") {
    if (!row) return fail(404, "not-found");
    const d = await env.DB.prepare("SELECT data FROM saves WHERE player = ? AND slot = ?").bind(who.id, slot).first();
    return json({ slot, rev: row.rev, updated: row.updated, meta: JSON.parse(row.meta), data: d?.data });
  }
  if (req.method === "DELETE") {
    await env.DB.prepare("DELETE FROM saves WHERE player = ? AND slot = ?").bind(who.id, slot).run();
    return json({ ok: true });
  }
  if (req.method !== "PUT") return fail(405, "method");
  const body = await req.json().catch(() => null);
  if (!body || typeof body.data !== "string" || body.data.length > MAX_DATA || typeof body.meta !== "object" || !body.meta) return fail(400, "bad-save");
  const meta = JSON.stringify(body.meta);
  if (meta.length > MAX_META) return fail(400, "bad-save");
  if (row && row.rev !== body.base) return fail(409, "newer", { rev: row.rev, updated: row.updated, meta: JSON.parse(row.meta) });
  if (!row) {
    if (body.base) return fail(409, "gone");
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM saves WHERE player = ?").bind(who.id).first();
    if ((n?.n ?? 0) >= MAX_SLOTS) return fail(400, "too-many-slots");
  }
  const rev = (row?.rev ?? 0) + 1;
  const r = await env.DB.prepare(
    `INSERT INTO saves (player, slot, rev, updated, meta, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(player, slot) DO UPDATE SET rev = ?3, updated = ?4, meta = ?5, data = ?6 WHERE saves.rev = ?3 - 1`
  ).bind(who.id, slot, rev, now, meta, body.data).run();
  if (!r.meta.changes) return fail(409, "newer");
  await env.DB.prepare("UPDATE sessions SET seen = ? WHERE token = ?").bind(now, who.token).run();
  return json({ rev, updated: now });
}
__name(saves, "saves");
var worker_default = {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    ready ??= env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))).catch((e) => {
      ready = null;
      throw e;
    });
    try {
      await ready;
      const now = Date.now();
      if (url.pathname === "/api/join" && req.method === "POST") return await join(req, env, now);
      return await saves(req, env, url, now);
    } catch (e) {
      console.error(e);
      return fail(500, "server");
    }
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-AF3z35/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-AF3z35/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
