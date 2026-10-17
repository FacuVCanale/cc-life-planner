#!/usr/bin/env node
// cc-life-planner — tokens consumidos por agente (Claude Code y Codex), para calibrar cuánto
// cuesta una tarea antes de lanzarla.
//
// Uso:
//   node scripts/token-usage.js --from 2026-09-18T12:55Z --to 2026-09-18T23:59Z \
//     [--claude-session <uuid>]... [--codex] [--cwd <regex>] [--labels labels.json] \
//     [--rate-log ~/.claude/rate-limits.log] [--out usage.json] [--table]
//
// Fuentes (sólo lectura):
//   Claude Code: ~/.claude/projects/*/<uuid>.jsonl (el orquestador) y <uuid>/subagents/agent-*.jsonl
//     con su .meta.json (descripción). Una misma respuesta de la API ocupa varias líneas con el
//     mismo message.id: se cuenta una vez.
//   Codex: ~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl. Cada token_usage_record es una respuesta
//     (se deduplica por response_id). Los hilos que spawnea un orquestador comparten session_id y
//     se agrupan con él; la clave del grupo es la carpeta de trabajo del hilo raíz.
//
// Métricas: input_fresh (input sin caché; en Claude incluye la escritura de caché), cache_read,
// output (incluye razonamiento) y total = suma de las tres. Sólo cuentan respuestas dentro de
// [--from, --to]. --cwd filtra los grupos de Codex por carpeta del hilo raíz, pero la cuota semanal
// se calcula con todas las sesiones de Codex de la ventana, porque es una sola cuota.
//
// --labels: JSON { "groups": { "<clave>": { "kind", "m_equiv", "deliverables": [...] } } }.
// m_equiv mide el trabajo en sub-entregas medianas (S = 0,5; M = 1, la escala del triage). Con
// labels, cada grupo suma tokens por m_equiv y la salida resume por kind.
//
// --rate-log: el registro de % de cuota que escribe ~/.claude/statusline.sh. Con eso la salida da
// tokens y dólares de API equivalente por punto de la cuota semanal de Claude, sumando todas las
// sesiones de Claude Code de la cuenta en la ventana (la cuota es una sola). api_usd usa precio de
// lista (CLAUDE_PRICES); sirve para comparar con mediciones de terceros, no es lo que se paga.
//
// Límites (claude_limits con --rate-log, codex_limits con --codex): por semana de cuota, el % usado
// al cierre, lo que quedó sin usar, si se tocó el tope y cuántas horas se pasó en él; por ventana
// de 5 h, el pico y los toques; los puntos semanales consumidos por hora local, día de la semana y
// fecha; en Codex además el plan de cada semana y el saldo, las recargas y el consumo de créditos.
// Una semana se parte en segmentos cuando la cuota se reinicia antes de su reset programado.
//   --tz <IANA>          zona para horas y fechas (default America/Argentina/Buenos_Aires)
//   --hit-pct <n>        % desde el que una cuota cuenta como tocada (default 100)
//   --near-pct <n>       % que cuenta como "cerca del tope" (default 90)
//   --reset-drop <pts>   caída mínima de una muestra fresca para leerla como reinicio (default 10)
//   --topup-min <cr>     suba mínima del saldo de créditos de Codex que cuenta como recarga (default 1000;
//                        las sesiones paralelas informan el saldo fuera de orden con ruido de decenas)
//   --credit-usd <usd>   precio de un crédito de Codex para pasarlo a dólares (default 0.04: el checkout
//                        de ChatGPT del 2026-10-17 vende 2.500 por US$100 y 25.000 por US$1.000)
//
// Salida: JSON { window, groups, by_kind, unlabeled, claude_quota, codex_quota, claude_limits,
// codex_limits, codex_hits_vs_claude } en stdout o en --out; --table imprime además un resumen
// legible. Con --codex, el avance del barrido de sesiones va a stderr.

const fs = require('fs');
const os = require('os');
const path = require('path');

function args(name) { const out = []; process.argv.forEach((a, i) => { if (a === name) out.push(process.argv[i + 1]); }); return out; }
function arg(name, def) { const v = args(name); return v.length ? v[v.length - 1] : def; }
function flag(name) { return process.argv.includes(name); }

// keep: filtro opcional sobre la línea cruda, para no parsear líneas que no pueden interesar.
function* jsonl(file, keep) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line || (keep && !keep(line))) continue;
    try { yield JSON.parse(line); } catch { /* línea truncada por un proceso vivo */ }
  }
}

const zero = () => ({ input_fresh: 0, cache_read: 0, output: 0, total: 0, responses: 0 });
function add(acc, u) {
  acc.input_fresh += u.input_fresh; acc.cache_read += u.cache_read; acc.output += u.output;
  acc.total += u.input_fresh + u.cache_read + u.output; acc.responses += u.responses ?? 1;
}
function span(g, t) { g.first = g.first === null ? t : Math.min(g.first, t); g.last = g.last === null ? t : Math.max(g.last, t); }
function median(xs) { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function quantile(xs, q) { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }
const r1 = (x) => Math.round(x * 10) / 10;
const iso = (t) => (t === null || t === undefined ? null : new Date(t).toISOString());

const fmtCache = new Map();
// Fecha, hora y día de la semana en la zona del usuario (la máquina puede estar en otra).
function local(t, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
    fmtCache.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: p.weekday, at: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` };
}

// Avance de un barrido largo en stderr: [i/N] (xx%) · transcurrido · ETA, como mucho una vez por segundo.
// items = cantidad de ítems; units = peso total (p. ej. bytes), que es lo que mide el avance.
function progress(label, items, units) {
  const t0 = Date.now();
  let last = 0;
  const fmt = (ms) => { const s = Math.round(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`; };
  return (i, done) => {
    const now = Date.now();
    const finished = i >= items;
    if (!finished && now - last < 1000) return;
    last = now;
    const frac = units ? done / units : 1;
    const eta = frac > 0 ? (now - t0) * (1 - frac) / frac : 0;
    const msg = `${label} [${i}/${items}] (${(frac * 100).toFixed(0)}%) · ${fmt(now - t0)} · ETA ${fmt(eta)}`;
    process.stderr.write(process.stderr.isTTY ? `\r${msg}${finished ? '\n' : ''}` : `${msg}\n`);
  };
}

// ---------- cuotas: segmentos semanales, ventanas cortas y perfil horario ----------

// samples: [{ t, used, key, resets_at (epoch s), fresh }] en orden de tiempo. key separa las semanas
// (el reset programado). Dentro de una semana el % no baja: una caída de más de resetDrop puntos
// en una muestra fresca es un reinicio antes de tiempo y abre otro segmento; una caída menor, o
// cualquier muestra no fresca, es un dato viejo y se descarta. Un segmento cuyo reset programado
// todavía no llegó cuando empieza otra semana termina en early_reset (reset usado, reinicio del
// proveedor o cambio de plan).
function weeklySegments(samples, o) {
  const segs = [];
  const cur = new Map();
  for (const s of samples) {
    let seg = cur.get(s.key);
    if (!s.fresh) { if (seg) seg.discarded += 1; continue; }
    if (!seg || s.used < seg.used_end - o.resetDrop) {
      if (seg) { seg.ended_by = 'intra_week_reset'; seg.ended_at = s.t; }
      if (!seg) {
        for (const other of cur.values()) {
          if (!other.ended_by && other.resets_at * 1000 > s.t) { other.ended_by = 'early_reset'; other.ended_at = s.t; }
        }
      }
      const started_by = seg ? 'intra_week_reset' : 'week';
      seg = { key: s.key, resets_at: s.resets_at, t0: s.t, t1: s.t, used_start: s.used, used_end: s.used, started_by, ended_by: null, ended_at: null, discarded: 0, hit_at: null, near_at: null, deltas: [], first: s, last: s };
      cur.set(s.key, seg); segs.push(seg);
    } else if (s.used < seg.used_end) { seg.discarded += 1; continue; }
    if (s.used > seg.used_end) seg.deltas.push({ t: s.t, pts: s.used - seg.used_end });
    seg.used_end = s.used; seg.t1 = s.t; seg.last = s;
    if (seg.hit_at === null && s.used >= o.hitPct) seg.hit_at = s.t;
    if (seg.near_at === null && s.used >= o.nearPct) seg.near_at = s.t;
  }
  for (const seg of segs) {
    if (seg.ended_by) continue;
    const due = seg.resets_at * 1000;
    seg.ended_by = due <= o.now ? 'week_reset' : 'open';
    seg.ended_at = due <= o.now ? due : null;
  }
  return segs;
}

function segmentOut(seg, o) {
  const end = seg.ended_at ?? o.now;
  return {
    resets_at: iso(seg.resets_at * 1000), from: iso(seg.t0), to: iso(seg.t1),
    started_by: seg.started_by, ended_by: seg.ended_by, ended_at: iso(seg.ended_at),
    used_pct_start: r1(seg.used_start), used_pct_end: r1(seg.used_end), consumed_pct: r1(seg.used_end - seg.used_start),
    // Lo que quedó sin usar cuando la cuota se reinició; null si el segmento sigue abierto.
    unused_pct_at_end: seg.ended_by === 'open' ? null : r1(Math.max(0, 100 - seg.used_end)),
    hours_to_reset: seg.ended_by === 'open' ? r1((seg.resets_at * 1000 - o.now) / 3600e3) : null,
    hit_at: seg.hit_at && local(seg.hit_at, o.tz).at,
    hit_at_utc: iso(seg.hit_at),
    hours_at_limit: seg.hit_at ? r1(Math.max(0, end - seg.hit_at) / 3600e3) : 0,
    near_at: seg.near_at && local(seg.near_at, o.tz).at,
    discarded_samples: seg.discarded,
  };
}

// Puntos de cuota semanal consumidos por hora local, día de la semana y fecha.
function quotaProfile(segs, tz) {
  const by_hour = Array(24).fill(0);
  const by_weekday = {};
  const by_day = {};
  for (const seg of segs) {
    for (const d of seg.deltas) {
      const l = local(d.t, tz);
      by_hour[l.hour] += d.pts;
      by_weekday[l.weekday] = (by_weekday[l.weekday] || 0) + d.pts;
      by_day[l.date] = (by_day[l.date] || 0) + d.pts;
    }
  }
  const round = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, r1(v)]));
  // Por semana ISO (lunes a domingo, fecha local): puede pasar de 100 si la cuota se reinició antes de tiempo.
  return { pts_by_local_hour: by_hour.map(r1), pts_by_weekday: round(by_weekday), pts_by_local_day: round(by_day), pts_by_iso_week: round(byIsoWeek(by_day)) };
}

// Semana ISO de una fecha AAAA-MM-DD ("2026-W42").
function isoWeek(date) {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - firstThursday) / 86400e3 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function byIsoWeek(byDay) {
  const out = {};
  for (const [day, v] of Object.entries(byDay)) { const w = isoWeek(day); out[w] = (out[w] || 0) + v; }
  return out;
}

// Ventanas cortas (5 h): samples [{ t, used, resets_at }] frescas y en orden. Una ventana nueva
// empieza cuando el reset cambia más de 10 minutos.
function shortWindows(samples, o) {
  const ws = [];
  let w = null;
  for (const s of samples) {
    if (!w || Math.abs(s.resets_at - w.resets_at) > 600) {
      w = { resets_at: s.resets_at, first: s.t, last: s.t, peak: s.used, peak_at: s.t, hit_at: null };
      ws.push(w);
    }
    w.last = s.t;
    if (s.used > w.peak) { w.peak = s.used; w.peak_at = s.t; }
    if (w.hit_at === null && s.used >= o.hitPct) w.hit_at = s.t;
  }
  const peaks = ws.map((x) => x.peak);
  const row = (x) => ({ starts_at: local((x.resets_at - o.windowMinutes * 60) * 1000, o.tz).at, peak_at: local(x.peak_at, o.tz).at, peak_pct: r1(x.peak), hit_at: x.hit_at && local(x.hit_at, o.tz).at });
  const peakHours = Array(24).fill(0);
  for (const x of ws) if (x.peak >= o.nearPct) peakHours[local(x.peak_at, o.tz).hour] += 1;
  return {
    window_minutes: o.windowMinutes,
    windows: ws.length,
    peak_pct: { p50: quantile(peaks, 0.5), p90: quantile(peaks, 0.9), max: peaks.length ? Math.max(...peaks) : null },
    hits: ws.filter((x) => x.hit_at !== null).length,
    near: ws.filter((x) => x.peak >= o.nearPct).length,
    // Hora local del pico de las ventanas que pasaron near_pct.
    near_by_local_hour: peakHours,
    top: [...ws].sort((a, b) => b.peak - a.peak).slice(0, 5).map(row),
  };
}

// Cada vez que la semanal de Codex tocó el tope: cuánto duró, cuántos créditos se gastaron y cómo
// estaban las semanas de Claude que se solapan con ese tramo (cuota que quedó libre en la otra).
function crossLimits(cl, cx, now) {
  if (!cl || !cx) return null;
  const weekMs = WEEK_MINUTES * 60e3;
  const claude = cl.weekly.segments.map((s) => ({
    ...s,
    a: s.started_by === 'week' ? Date.parse(s.resets_at) - weekMs : Date.parse(s.from),
    b: s.ended_at ? Date.parse(s.ended_at) : now,
  }));
  return cx.weekly.segments.filter((s) => s.hit_at_utc).map((s) => {
    const a = Date.parse(s.hit_at_utc);
    const b = a + s.hours_at_limit * 3600e3;
    return {
      codex_hit_at: s.hit_at, codex_hours_at_limit: s.hours_at_limit,
      codex_credits_spent_after_hit: s.credits_spent_after_hit, codex_credits_spent_usd: s.credits_spent_usd,
      claude_weeks: claude.filter((c) => c.a <= b && c.b >= a).map((c) => ({ resets_at: c.resets_at, started_by: c.started_by, used_pct_end: c.used_pct_end, unused_pct_at_end: c.unused_pct_at_end, ended_by: c.ended_by })),
    };
  });
}

function limitOpts() {
  return {
    tz: arg('--tz', 'America/Argentina/Buenos_Aires'),
    hitPct: Number(arg('--hit-pct', 100)),
    nearPct: Number(arg('--near-pct', 90)),
    resetDrop: Number(arg('--reset-drop', 10)),
    topupMin: Number(arg('--topup-min', 1000)),
    creditUsd: Number(arg('--credit-usd', 0.04)),
  };
}

// ---------- Claude Code ----------

function findClaudeSession(uuid) {
  const base = path.join(os.homedir(), '.claude', 'projects');
  for (const dir of fs.readdirSync(base)) {
    const f = path.join(base, dir, `${uuid}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  throw new Error(`sesión de Claude ${uuid} no encontrada en ${base}`);
}

// Precio de lista en USD por millón (API equivalente), para convertir la cuota a dólares y
// compararla con mediciones de terceros. Modelos sin precio conocido quedan sin api_usd.
// Escritura de caché: 1,25× el input (5 min) y 2× (1 h). Lectura: 0,1× salvo Opus 5.5 (0,05×) y
// Fable 5.1 (0,025×). Haiku 5.5 usa el precio de prompts de hasta 100K tokens.
const CLAUDE_PRICES = {
  'claude-fable-5-1': { input: 10, write_5m: 12.5, write_1h: 20, read: 0.25, output: 50 },
  'claude-opus-5-5': { input: 4, write_5m: 5, write_1h: 8, read: 0.2, output: 20 },
  'claude-opus-5': { input: 5, write_5m: 6.25, write_1h: 10, read: 0.5, output: 25 },
  'claude-sonnet-5-5': { input: 2, write_5m: 2.5, write_1h: 4, read: 0.2, output: 10 },
  'claude-sonnet-5': { input: 2, write_5m: 2.5, write_1h: 4, read: 0.2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, write_5m: 0.125, write_1h: 0.2, read: 0.01, output: 0.5 },
};

function claudeUsage(file, from, to) {
  const seen = new Map();
  for (const d of jsonl(file)) {
    if (d.type !== 'assistant') continue;
    const m = d.message || {};
    const u = m.usage;
    if (!u || !m.id || m.model === '<synthetic>') continue;
    const t = Date.parse(d.timestamp);
    if (t < from || t > to) continue;
    const prev = seen.get(m.id);
    if (prev && (u.output_tokens || 0) <= prev.output) continue;
    const write = u.cache_creation_input_tokens || 0;
    const write1h = u.cache_creation?.ephemeral_1h_input_tokens || 0;
    const e = {
      t, model: m.model,
      input_fresh: (u.input_tokens || 0) + write,
      cache_read: u.cache_read_input_tokens || 0,
      output: u.output_tokens || 0,
    };
    const p = CLAUDE_PRICES[m.model];
    e.api_usd = p ? ((u.input_tokens || 0) * p.input + (write - write1h) * p.write_5m + write1h * p.write_1h + e.cache_read * p.read + e.output * p.output) / 1e6 : null;
    seen.set(m.id, e);
  }
  return [...seen.values()];
}

function claudeGroup(file, key, extra, from, to) {
  const g = { source: 'claude', key, ...extra, first: null, last: null, tokens: zero(), by_model: {}, api_usd: 0, unpriced_responses: 0 };
  for (const u of claudeUsage(file, from, to)) {
    add(g.tokens, u);
    add((g.by_model[u.model] ??= zero()), u);
    if (u.api_usd === null) g.unpriced_responses += 1; else g.api_usd += u.api_usd;
    span(g, u.t);
  }
  g.api_usd = Math.round(g.api_usd * 100) / 100;
  return g;
}

// Todas las respuestas de Claude Code de la cuenta en la ventana (orquestadores y subagentes de
// cualquier proyecto): la cuota semanal es una sola.
function claudeAllUsage(from, to) {
  const base = path.join(os.homedir(), '.claude', 'projects');
  const out = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) walk(full);
      else if (f.name.endsWith('.jsonl') && fs.statSync(full).mtimeMs >= from) out.push(...claudeUsage(full, from, to));
    }
  };
  walk(base);
  return out;
}

// ~/.claude/rate-limits.log (lo escribe ~/.claude/statusline.sh):
// "<ts> <5h%> <7d%> <reset 7d> <reset 5h>" ("-" = dato ausente; las primeras líneas no traen el
// reset de 5 h). Cada sesión de Claude Code escribe lo último que le dijo la API, así que una sesión
// ociosa repite valores viejos. Una muestra es fresca si su reset de 5 h es el más nuevo visto hasta
// ese momento; sin reset de 5 h ("-") no lo es. Las líneas sin esa columna cuentan como frescas.
function claudeRateSamples(logFile, from, to) {
  const out = [];
  let maxReset5 = -Infinity;
  for (const line of fs.readFileSync(logFile, 'utf8').split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const t = Date.parse(cols[0]);
    const five = Number(cols[1]);
    const week = Number(cols[2]);
    const reset7 = Number(cols[3]);
    const legacy = cols.length < 5;
    const reset5 = legacy ? null : Number(cols[4]);
    let fresh = legacy;
    if (Number.isFinite(reset5)) { fresh = reset5 >= maxReset5 - 60; maxReset5 = Math.max(maxReset5, reset5); }
    if (Number.isNaN(t) || t < from || t > to || !Number.isFinite(week) || !Number.isFinite(reset7)) continue;
    out.push({ t, used: week, key: Math.round(reset7 / 3600), resets_at: reset7, fresh, legacy, five, reset5 });
  }
  return out;
}

function claudeQuota(samples, usage, o) {
  return weeklySegments(samples, o).map((seg) => {
    const tok = zero();
    let usd = 0;
    for (const u of usage) if (u.t >= seg.t0 && u.t <= seg.t1) { add(tok, u); usd += u.api_usd ?? 0; }
    const consumed = seg.used_end - seg.used_start;
    return {
      resets_at: new Date(seg.resets_at * 1000).toISOString(),
      from: new Date(seg.t0).toISOString(), to: new Date(seg.t1).toISOString(),
      started_by: seg.started_by, ended_by: seg.ended_by,
      used_pct_start: seg.used_start, used_pct_end: seg.used_end, consumed_pct: consumed,
      five_hour_pct_last: Number.isFinite(seg.last.five) ? seg.last.five : null, discarded_samples: seg.discarded,
      tokens: tok, api_usd: Math.round(usd * 100) / 100,
      tokens_per_pct: consumed > 0 ? Math.round(tok.total / consumed) : null,
      api_usd_per_pct: consumed > 0 ? Math.round((usd / consumed) * 100) / 100 : null,
    };
  });
}

function claudeLimits(logFile, samples, o) {
  const segs = weeklySegments(samples, o);
  const five = samples
    .filter((s) => s.fresh && !s.legacy && Number.isFinite(s.five) && Number.isFinite(s.reset5))
    .map((s) => ({ t: s.t, used: s.five, resets_at: s.reset5 }));
  return {
    log: path.resolve(logFile), tz: o.tz, hit_pct: o.hitPct, near_pct: o.nearPct, reset_drop: o.resetDrop,
    samples: { total: samples.length, fresh: samples.filter((s) => s.fresh).length, legacy_without_5h_reset: samples.filter((s) => s.legacy).length },
    first_sample: iso(samples[0]?.t), last_sample: iso(samples[samples.length - 1]?.t),
    weekly: {
      segments: segs.map((s) => segmentOut(s, o)),
      hits: segs.filter((s) => s.hit_at !== null).length,
      near: segs.filter((s) => s.near_at !== null).length,
      // Reinicios antes del reset programado: dentro de la misma semana (intra_week_reset) o con una
      // semana nueva que empieza antes (early_reset: reset usado, reinicio del proveedor o cambio de plan).
      early_resets: segs.filter((s) => s.ended_by === 'intra_week_reset' || s.ended_by === 'early_reset').map((s) => ({ at: local(s.ended_at, o.tz).at, used_pct_before: r1(s.used_end), kind: s.ended_by })),
    },
    five_hour: shortWindows(five, { ...o, windowMinutes: 300 }),
    ...quotaProfile(segs, o.tz),
  };
}

function claudeGroups(uuid, from, to) {
  const file = findClaudeSession(uuid);
  const groups = [claudeGroup(file, `orquestador ${uuid.slice(0, 8)}`, { role: 'orchestrator', session: uuid }, from, to)];
  const subdir = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
  if (fs.existsSync(subdir)) {
    for (const f of fs.readdirSync(subdir).filter((x) => x.endsWith('.jsonl')).sort()) {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(subdir, f.replace(/\.jsonl$/, '.meta.json')), 'utf8')); } catch { /* sin meta */ }
      const g = claudeGroup(path.join(subdir, f), meta.description || f, { role: 'subagent', session: uuid, agent: f.replace(/\.jsonl$/, ''), requested_model: meta.model ?? null }, from, to);
      if (g.tokens.responses) groups.push(g);
    }
  }
  return groups.filter((g) => g.tokens.responses);
}

// ---------- Codex ----------

function codexFiles(from, to) {
  const base = path.join(os.homedir(), '.codex', 'sessions');
  const files = new Set();
  // Las carpetas van por fecha local: se barre un día de margen a cada lado de la ventana.
  const start = Number.isFinite(from) && from > 0 ? from : Date.parse('2020-01-01');
  const end = Number.isFinite(to) ? to : Date.now();
  for (let t = start - 86400e3; t <= end + 86400e3; t += 86400e3) {
    const d = new Date(t);
    const dir = path.join(base, String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0'));
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) files.add(path.join(dir, f));
  }
  return [...files].sort();
}

const WEEK_MINUTES = 10080;
const CODEX_MAIN_LIMIT = 'codex';
// Sólo estas líneas de un rollout aportan algo; el resto (mensajes, herramientas) se saltea sin parsear.
const codexLine = (l) => l.includes('"token_count"') || l.includes('token_usage_record') || l.includes('"session_meta"') || l.includes('"turn_context"');

function codexThread(file, from, to) {
  let meta = null, model = null, effort = null;
  const records = new Map();
  const fallback = [];
  // quota: muestras de la ventana semanal. rate_limits: cada lectura completa (plan, ventanas, créditos).
  const quota = [];
  const rateLimits = [];
  let ordinal = 0;
  for (const d of jsonl(file, codexLine)) {
    ordinal += 1;
    const p = d.payload || {};
    if (d.type === 'session_meta') { meta ??= p; continue; }
    if (d.type === 'turn_context') {
      model ??= p.model ?? p.collaboration_mode?.settings?.model ?? null;
      effort ??= p.collaboration_mode?.settings?.reasoning_effort ?? p.effort ?? null;
      continue;
    }
    const t = Date.parse(d.timestamp);
    if (t < from || t > to) continue;
    if (d.type === 'token_usage_record') {
      const u = p.usage || {};
      records.set(p.response_id || `${file}#${ordinal}`, {
        t,
        input_fresh: (u.input_tokens || 0) - (u.cached_input_tokens || 0),
        cache_read: u.cached_input_tokens || 0,
        output: u.output_tokens || 0,
      });
    } else if (d.type === 'event_msg' && p.type === 'token_count') {
      const u = p.info?.last_token_usage;
      if (u) fallback.push({ t, input_fresh: (u.input_tokens || 0) - (u.cached_input_tokens || 0), cache_read: u.cached_input_tokens || 0, output: u.output_tokens || 0 });
      const rl = p.rate_limits;
      if (rl) {
        // Hasta mediados de 2026 primary era la ventana de 5 h y secondary la semanal; después
        // primary pasó a ser la semanal. Se distinguen por window_minutes. Cada lectura es de un
        // límite (limit_id): "codex" es la cuota general; otros (p. ej. un modelo con cupo propio)
        // van aparte en rate_limits y no entran en quota.
        const limit = rl.limit_id || CODEX_MAIN_LIMIT;
        const windows = [rl.primary, rl.secondary].filter((q) => q && Number.isFinite(q.used_percent));
        const weekly = windows.find((q) => q.window_minutes === WEEK_MINUTES) ?? (windows[0] && !windows[0].window_minutes ? windows[0] : null);
        if (weekly && limit === CODEX_MAIN_LIMIT) quota.push({ t, used: weekly.used_percent, resets_at: weekly.resets_at, window_minutes: weekly.window_minutes });
        const c = rl.credits;
        rateLimits.push({
          t, limit, limit_name: rl.limit_name ?? null, plan: rl.plan_type ?? null, reached: rl.rate_limit_reached_type ?? null, windows,
          credits: c ? (c.has_credits ? Number(c.balance) : 0) : null,
          unlimited_credits: c?.unlimited ?? null,
        });
      }
    }
  }
  // Versiones de Codex sin token_usage_record: el token_count trae la última respuesta.
  const usage = records.size ? [...records.values()] : fallback;
  return { meta: meta || {}, model, effort, usage, quota, rate_limits: rateLimits };
}

function codexGroups(from, to, cwdRe, o) {
  const groups = new Map();
  const all = zero();
  const allUsage = [];
  const quota = [];
  const rateLimits = [];
  const files = codexFiles(from, to);
  const sizes = files.map((f) => fs.statSync(f).size);
  const totalBytes = sizes.reduce((a, b) => a + b, 0);
  const tick = progress(`codex ${(totalBytes / 1e9).toFixed(1)} GB`, files.length, totalBytes);
  let bytes = 0;
  for (const [i, file] of files.entries()) {
    const th = codexThread(file, from, to);
    bytes += sizes[i];
    tick(i + 1, bytes);
    quota.push(...th.quota);
    rateLimits.push(...th.rate_limits);
    if (!th.usage.length) continue;
    const m = th.meta;
    const root = m.session_id || m.id || file;
    const g = groups.get(root) ?? { source: 'codex', key: null, session: root, cwd: null, threads: 0, roles: {}, first: null, last: null, tokens: zero(), by_model: {} };
    groups.set(root, g);
    g.threads += 1;
    if (m.id === root || !g.cwd) { g.cwd = m.cwd || g.cwd; g.key = path.basename(g.cwd || file); }
    const role = m.agent_role || (m.id === root ? 'orchestrator' : 'thread');
    g.roles[role] = (g.roles[role] || 0) + 1;
    const mk = `${th.model || '?'}${th.effort ? `/${th.effort}` : ''}`;
    for (const u of th.usage) {
      add(g.tokens, u); add((g.by_model[mk] ??= zero()), u); add(all, u);
      allUsage.push(u); span(g, u.t);
    }
  }
  const selected = [...groups.values()].filter((g) => !cwdRe || cwdRe.test(g.cwd || ''));
  rateLimits.sort((a, b) => a.t - b.t);
  const weekly = codexWeeklySamples(quota);
  return { groups: selected, quota: codexQuota(weekly, allUsage, o), limits: codexLimits(weekly, rateLimits, o), all };
}

// Muestras de la ventana semanal en orden de tiempo. Cada token_count viene de una respuesta viva.
// Con 0 % usado la ventana todavía no arrancó y Codex informa un reset provisorio (ahora + 7 días)
// que cambia en cada muestra: esas no fijan semana y se descartan. resets_at varía unos segundos
// entre respuestas de la misma semana: la clave de la semana se redondea a la hora.
function codexWeeklySamples(quota) {
  const key = resetKey();
  return [...quota].sort((a, b) => a.t - b.t).map((s) => ({ t: s.t, used: s.used, key: s.used > 0 ? key(s.resets_at) : null, resets_at: s.resets_at, fresh: s.used > 0 }));
}

// Clave de semana para un reset que varía unos segundos entre respuestas: el mismo reset ± 10 min
// es la misma semana (redondear a la hora parte en dos una semana cuyo reset cae cerca de y media).
function resetKey(tol = 600) {
  const known = [];
  return (resetsAt) => {
    const hit = known.find((k) => Math.abs(k - resetsAt) <= tol);
    if (hit !== undefined) return hit;
    known.push(resetsAt);
    return resetsAt;
  };
}

// La cuota semanal es global: los tokens por punto porcentual salen de TODAS las sesiones de la
// ventana, segmentadas por semana de cuota (y por reinicio a mitad de semana) para no mezclar dos.
function codexQuota(weekly, usage, o) {
  return weeklySegments(weekly, o).map((seg) => {
    const tok = zero();
    for (const u of usage) if (u.t >= seg.t0 && u.t <= seg.t1) add(tok, u);
    const consumed = seg.used_end - seg.used_start;
    return {
      resets_at: new Date(seg.resets_at * 1000).toISOString(),
      from: new Date(seg.t0).toISOString(), to: new Date(seg.t1).toISOString(),
      started_by: seg.started_by, ended_by: seg.ended_by,
      used_pct_start: seg.used_start, used_pct_end: seg.used_end, consumed_pct: consumed,
      tokens: tok,
      tokens_per_pct: consumed > 0 ? Math.round(tok.total / consumed) : null,
      fresh_plus_output_per_pct: consumed > 0 ? Math.round((tok.input_fresh + tok.output) / consumed) : null,
    };
  });
}

// Saldo de créditos de Codex: cada lectura trae el saldo de la cuenta. Una suba de al menos
// topupMin es una recarga; el consumo de un tramo es la caída neta más lo recargado en él.
function creditFlow(readings, o) {
  const xs = readings.filter((r) => Number.isFinite(r.credits));
  const topUps = [];
  for (let i = 1; i < xs.length; i++) {
    const d = xs[i].credits - xs[i - 1].credits;
    if (d >= o.topupMin) topUps.push({ at: local(xs[i].t, o.tz).at, from: r1(xs[i - 1].credits), to: r1(xs[i].credits), added: r1(d) });
  }
  const spent = (a, b) => {
    const seg = xs.filter((r) => r.t >= a && r.t <= b);
    if (seg.length < 2) return 0;
    let added = 0;
    for (let i = 1; i < seg.length; i++) { const d = seg[i].credits - seg[i - 1].credits; if (d >= o.topupMin) added += d; }
    return seg[0].credits - seg[seg.length - 1].credits + added;
  };
  const byDay = {};
  for (let i = 1; i < xs.length; i++) {
    const d = xs[i - 1].credits - xs[i].credits;
    if (-d >= o.topupMin) continue;
    const day = local(xs[i].t, o.tz).date;
    byDay[day] = (byDay[day] || 0) + d;
  }
  return {
    readings: xs.length,
    first: xs.length ? { at: local(xs[0].t, o.tz).at, balance: r1(xs[0].credits) } : null,
    last: xs.length ? { at: local(xs[xs.length - 1].t, o.tz).at, balance: r1(xs[xs.length - 1].credits) } : null,
    top_ups: topUps,
    spent_total: xs.length ? r1(spent(xs[0].t, xs[xs.length - 1].t)) : 0,
    spent_total_usd: xs.length ? Math.round(spent(xs[0].t, xs[xs.length - 1].t) * o.creditUsd) : 0,
    top_ups_usd: Math.round(topUps.reduce((a, x) => a + x.added, 0) * o.creditUsd),
    spent_by_local_day: Object.fromEntries(Object.entries(byDay).map(([k, v]) => [k, r1(v)])),
    spent_by_iso_week: Object.fromEntries(Object.entries(byIsoWeek(byDay)).map(([k, v]) => [k, r1(v)])),
    spent_in: spent,
  };
}

function codexLimits(weekly, readings, o) {
  const segs = weeklySegments(weekly, o);
  const credits = creditFlow(readings, o);
  const plans = (a, b) => {
    const n = {};
    for (const r of readings) if (r.t >= a && r.t <= b && r.plan) n[r.plan] = (n[r.plan] || 0) + 1;
    return n;
  };
  // Plan por día local (el más leído ese día; las sesiones que siguen vivas tras un cambio de plan
  // informan el viejo un rato), agrupado en tramos consecutivos.
  const byDay = new Map();
  for (const r of readings) {
    if (!r.plan) continue;
    const day = local(r.t, o.tz).date;
    const n = byDay.get(day) ?? {};
    n[r.plan] = (n[r.plan] || 0) + 1;
    byDay.set(day, n);
  }
  const planChanges = [];
  for (const [day, n] of byDay) {
    const plan = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
    const prev = planChanges[planChanges.length - 1];
    if (prev && prev.plan === plan) prev.to = day;
    else planChanges.push({ plan, from: day, to: day });
  }
  // Ventanas cortas y semanales de un límite. Con 0 % la ventana no arrancó (reset provisorio).
  const windowsOf = (limit) => {
    const short = [];
    const week = [];
    const key = resetKey();
    let minutes = null;
    for (const r of readings) {
      if (r.limit !== limit) continue;
      for (const w of r.windows) {
        if (!(w.used_percent > 0)) continue;
        if (w.window_minutes === WEEK_MINUTES) week.push({ t: r.t, used: w.used_percent, key: key(w.resets_at), resets_at: w.resets_at, fresh: true });
        else if (w.window_minutes) { short.push({ t: r.t, used: w.used_percent, resets_at: w.resets_at }); minutes = Math.min(minutes ?? Infinity, w.window_minutes); }
      }
    }
    return { short: short.length ? shortWindows(short, { ...o, windowMinutes: minutes }) : null, week };
  };
  const main = windowsOf(CODEX_MAIN_LIMIT);
  const others = {};
  for (const r of readings) {
    if (r.limit === CODEX_MAIN_LIMIT || others[r.limit]) continue;
    const w = windowsOf(r.limit);
    const ws = weeklySegments(w.week, o);
    others[r.limit] = {
      limit_name: r.limit_name, readings: readings.filter((x) => x.limit === r.limit).length,
      short_window: w.short,
      weekly: { segments: ws.map((s) => segmentOut(s, o)), hits: ws.filter((s) => s.hit_at !== null).length },
    };
  }
  const reached = {};
  for (const r of readings) if (r.reached) reached[`${r.limit}:${r.reached}`] = (reached[`${r.limit}:${r.reached}`] || 0) + 1;
  return {
    tz: o.tz, hit_pct: o.hitPct, near_pct: o.nearPct, reset_drop: o.resetDrop, topup_min: o.topupMin,
    readings: readings.length,
    first_reading: iso(readings[0]?.t), last_reading: iso(readings[readings.length - 1]?.t),
    plan_by_period: planChanges,
    rate_limit_reached: reached,
    weekly: {
      segments: segs.map((s) => {
        const end = s.ended_at ?? o.now;
        return { ...segmentOut(s, o), plans: plans(s.t0, end), credits_spent: r1(credits.spent_in(s.t0, end)), credits_spent_usd: Math.round(credits.spent_in(s.t0, end) * o.creditUsd), credits_spent_after_hit: s.hit_at ? r1(credits.spent_in(s.hit_at, end)) : 0 };
      }),
      hits: segs.filter((s) => s.hit_at !== null).length,
      near: segs.filter((s) => s.near_at !== null).length,
      // Reinicios antes del reset programado: dentro de la misma semana (intra_week_reset) o con una
      // semana nueva que empieza antes (early_reset: reset usado, reinicio del proveedor o cambio de plan).
      early_resets: segs.filter((s) => s.ended_by === 'intra_week_reset' || s.ended_by === 'early_reset').map((s) => ({ at: local(s.ended_at, o.tz).at, used_pct_before: r1(s.used_end), kind: s.ended_by })),
    },
    short_window: main.short,
    other_limits: others,
    credits: { ...credits, spent_in: undefined },
    ...quotaProfile(segs, o.tz),
  };
}

// ---------- labels y salida ----------

function applyLabels(groups, labels) {
  const byKind = new Map();
  const unlabeled = [];
  for (const g of groups) {
    const l = labels?.groups?.[g.key];
    if (!l) { unlabeled.push(g.key); continue; }
    g.kind = l.kind; g.m_equiv = l.m_equiv ?? null; g.deliverables = l.deliverables ?? []; if (l.note) g.note = l.note;
    if (g.m_equiv) g.total_per_m_equiv = Math.round(g.tokens.total / g.m_equiv);
    if (g.m_equiv) g.fresh_plus_output_per_m_equiv = Math.round((g.tokens.input_fresh + g.tokens.output) / g.m_equiv);
    const k = `${g.source}:${l.kind}`;
    const agg = byKind.get(k) ?? { source: g.source, kind: l.kind, groups: 0, m_equiv: 0, tokens: zero(), per_group_total_per_m: [] };
    agg.groups += 1; add(agg.tokens, g.tokens);
    if (g.m_equiv) { agg.m_equiv += g.m_equiv; agg.per_group_total_per_m.push(g.total_per_m_equiv); }
    byKind.set(k, agg);
  }
  const by_kind = [...byKind.values()].map((a) => {
    const xs = a.per_group_total_per_m;
    const out = { source: a.source, kind: a.kind, groups: a.groups, m_equiv: a.m_equiv, tokens: a.tokens };
    if (a.m_equiv) {
      out.total_per_m_equiv = Math.round(a.tokens.total / a.m_equiv);
      out.fresh_plus_output_per_m_equiv = Math.round((a.tokens.input_fresh + a.tokens.output) / a.m_equiv);
      out.total_per_m_equiv_median = Math.round(median(xs));
      out.total_per_m_equiv_min = Math.min(...xs);
      out.total_per_m_equiv_max = Math.max(...xs);
    }
    return out;
  });
  return { by_kind, unlabeled };
}

const M = (n) => (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
function table(out) {
  const lines = [`ventana ${out.window.from} → ${out.window.to}`, ''];
  lines.push('fuente  grupo                                   total    nuevos  salida  resp  m_eq  total/m_eq');
  for (const g of out.groups) {
    lines.push([
      g.source.padEnd(7), String(g.key).slice(0, 38).padEnd(39), M(g.tokens.total).padStart(7),
      M(g.tokens.input_fresh).padStart(8), M(g.tokens.output).padStart(7), String(g.tokens.responses).padStart(5),
      String(g.m_equiv ?? '-').padStart(5), (g.total_per_m_equiv ? M(g.total_per_m_equiv) : '-').padStart(11),
    ].join(' '));
  }
  if (out.by_kind.length) {
    lines.push('', 'por kind: total/m_eq agregado · mediana por grupo [min–max]');
    for (const k of out.by_kind) {
      lines.push(`  ${k.source}:${k.kind}  grupos=${k.groups} m_eq=${k.m_equiv} total=${M(k.tokens.total)}` +
        (k.m_equiv ? `  ${M(k.total_per_m_equiv)}/m_eq · mediana ${M(k.total_per_m_equiv_median)} [${M(k.total_per_m_equiv_min)}–${M(k.total_per_m_equiv_max)}] · nuevos+salida ${M(k.fresh_plus_output_per_m_equiv)}/m_eq` : ''));
    }
  }
  for (const q of out.claude_quota) {
    lines.push('', `cuota Claude (reset ${q.resets_at}${q.started_by === 'intra_week_reset' ? ', tras reinicio' : ''}): ${q.used_pct_start}% → ${q.used_pct_end}% usado = ${q.consumed_pct} pts · ${M(q.tokens.total)} tokens de todas las sesiones · US$${q.api_usd} API equiv · ${q.tokens_per_pct ? M(q.tokens_per_pct) : '-'}/pt · US$${q.api_usd_per_pct ?? '-'}/pt · 5h ${q.five_hour_pct_last ?? '-'}%`);
  }
  for (const q of out.codex_quota) {
    lines.push('', `cuota Codex (reset ${q.resets_at}${q.started_by === 'intra_week_reset' ? ', tras reinicio' : ''}): ${q.used_pct_start}% → ${q.used_pct_end}% usado = ${q.consumed_pct} pts · ${M(q.tokens.total)} tokens de todas las sesiones · ${q.tokens_per_pct ? M(q.tokens_per_pct) : '-'}/pt (nuevos+salida ${q.fresh_plus_output_per_pct ? M(q.fresh_plus_output_per_pct) : '-'}/pt)`);
  }
  for (const [name, l] of [['Claude', out.claude_limits], ['Codex', out.codex_limits]]) {
    if (!l) continue;
    lines.push('', `límites ${name} (${l.tz}; tope ${l.hit_pct}%, cerca ${l.near_pct}%)`);
    for (const s of l.weekly.segments) {
      const plan = s.plans ? ` · plan ${Object.keys(s.plans).join('+') || '-'}` : '';
      const cr = s.credits_spent ? ` · créditos ${s.credits_spent} (${s.credits_spent_after_hit} con el tope tocado)` : '';
      const end = s.ended_by === 'open' ? `abierto, faltan ${s.hours_to_reset} h` : `${s.ended_by}, sin usar ${s.unused_pct_at_end}%`;
      lines.push(`  semana reset ${s.resets_at.slice(0, 10)}${s.started_by === 'intra_week_reset' ? ' (tras reinicio)' : ''}: ${s.used_pct_start}% → ${s.used_pct_end}% · ${end}${s.hit_at ? ` · tope ${s.hit_at}, ${s.hours_at_limit} h en el tope` : ''}${plan}${cr}`);
    }
    const er = l.weekly.early_resets;
    if (er.length) lines.push(`  reinicios antes del reset programado: ${er.length} (${er.map((x) => `${x.at} con ${x.used_pct_before}%`).join(', ')})`);
    const w = l.five_hour ?? l.short_window;
    if (w) lines.push(`  ventanas de ${w.window_minutes / 60} h: ${w.windows} · pico p50 ${w.peak_pct.p50}% p90 ${w.peak_pct.p90}% máx ${w.peak_pct.max}% · topes ${w.hits} · cerca ${w.near}`);
    const hours = l.pts_by_local_hour.map((v, h) => [h, v]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
    lines.push(`  horas locales con más consumo semanal: ${hours.map(([h, v]) => `${String(h).padStart(2, '0')}h ${v} pts`).join(' · ')}`);
    lines.push(`  puntos por semana ISO: ${Object.entries(l.pts_by_iso_week).map(([w, v]) => `${w} ${v}`).join(' · ')}`);
    if (l.credits?.spent_by_iso_week) lines.push(`  créditos por semana ISO: ${Object.entries(l.credits.spent_by_iso_week).filter(([, v]) => Math.abs(v) >= 1).map(([w, v]) => `${w} ${v}`).join(' · ')}`);
    if (l.credits?.readings) lines.push(`  créditos: ${l.credits.first.balance} (${l.credits.first.at}) → ${l.credits.last.balance} (${l.credits.last.at}) · recargas ${l.credits.top_ups.map((x) => `${x.at} +${x.added}`).join(', ') || 'ninguna'} · gastado ${l.credits.spent_total}`);
    if (l.plan_by_period) lines.push(`  plan: ${l.plan_by_period.map((p) => `${p.plan} ${p.from}…${p.to}`).join(' → ')}`);
    for (const [id, x] of Object.entries(l.other_limits ?? {})) {
      const sw = x.short_window;
      lines.push(`  otro límite ${id} (${x.limit_name ?? '-'}): ${x.readings} lecturas · semanas ${x.weekly.segments.length}, topes semanales ${x.weekly.hits}${sw ? ` · ventanas de ${sw.window_minutes / 60} h: ${sw.windows}, pico máx ${sw.peak_pct.max}%, topes ${sw.hits}` : ''}`);
    }
  }
  for (const x of out.codex_hits_vs_claude ?? []) {
    const cw = x.claude_weeks.map((c) => `Claude semana ${c.resets_at.slice(0, 10)}${c.started_by === 'intra_week_reset' ? ' (tras reinicio)' : ''} terminó en ${c.used_pct_end}%${c.unused_pct_at_end === null ? ' (abierta)' : ''}`).join('; ');
    lines.push(`Codex en el tope ${x.codex_hit_at} durante ${x.codex_hours_at_limit} h · ${x.codex_credits_spent_after_hit} créditos (US$${x.codex_credits_spent_usd}) · ${cw || 'sin datos de Claude'}`);
  }
  if (out.unlabeled.length) lines.push('', `sin label: ${out.unlabeled.join(', ')}`);
  return lines.join('\n');
}

function main() {
  const from = arg('--from') ? Date.parse(arg('--from')) : 0;
  const to = arg('--to') ? Date.parse(arg('--to')) : Date.now();
  if (Number.isNaN(from) || Number.isNaN(to)) throw new Error('--from/--to deben ser fechas ISO');
  const cwd = arg('--cwd');
  const labelsFile = arg('--labels');
  const labels = labelsFile ? JSON.parse(fs.readFileSync(labelsFile, 'utf8')) : null;

  const o = { ...limitOpts(), now: Math.min(to, Date.now()) };
  const groups = [];
  for (const uuid of args('--claude-session')) groups.push(...claudeGroups(uuid, from, to));
  let claude_quota = [];
  let claude_limits = null;
  if (arg('--rate-log')) {
    const samples = claudeRateSamples(arg('--rate-log'), from, to);
    claude_quota = claudeQuota(samples, claudeAllUsage(from, to), o);
    claude_limits = claudeLimits(arg('--rate-log'), samples, o);
  }
  let codex_quota = [];
  let codex_limits = null;
  if (flag('--codex')) {
    const c = codexGroups(from, to, cwd ? new RegExp(cwd) : null, o);
    groups.push(...c.groups);
    codex_quota = c.quota;
    codex_limits = c.limits;
  }
  for (const g of groups) {
    g.first = g.first && new Date(g.first).toISOString();
    g.last = g.last && new Date(g.last).toISOString();
  }
  groups.sort((a, b) => (a.source === b.source ? b.tokens.total - a.tokens.total : a.source.localeCompare(b.source)));
  const { by_kind, unlabeled } = applyLabels(groups, labels);
  const out = {
    window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    labels: labelsFile ? path.resolve(labelsFile) : null,
    groups, by_kind, unlabeled, claude_quota, codex_quota, claude_limits, codex_limits,
    codex_hits_vs_claude: crossLimits(claude_limits, codex_limits, o.now),
  };
  const json = JSON.stringify(out, null, 2);
  if (arg('--out')) fs.writeFileSync(arg('--out'), json + '\n');
  if (flag('--table')) console.log(table(out));
  else if (!arg('--out')) console.log(json);
}

if (require.main === module) {
  try { main(); } catch (e) { console.error(`token-usage: ${e.message}`); process.exit(1); }
}

module.exports = { isoWeek, claudeRateSamples, codexWeeklySamples, weeklySegments, segmentOut, shortWindows, creditFlow, resetKey, codexThread };
