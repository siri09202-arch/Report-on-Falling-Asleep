import webpush from "web-push";

const DEFAULT_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTwm6eIQOKMElAznn3Zz4agHGiM5ywWJCFZILbsVdZI_XRvSuM-sSW8uX_6ECschnd7UgaWw31GDbxp/pub?output=csv";

function corsHeaders(origin = "*") {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(body, status = 200, origin = "*") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      fields.push(field.trim()); field = "";
    } else field += char;
  }
  fields.push(field.trim());
  return fields;
}

function latestRecord(csv) {
  const lines = csv.replace(/\r/g, "").split("\n").filter(Boolean);
  if (lines.length <= 2) return null;

  const records = [];
  for (let i = 2; i < lines.length; i++) {
    const row = parseCsvLine(lines[i]);
    if (!row || (row[1] || "").trim() === "" && (row[2] || "").trim() === "") continue;
    const person = (row[1] || "不明").trim();
    const rawNum = (row[2] || "").trim();
    const reportLabel = rawNum
      ? `${rawNum.startsWith("第") ? "" : "第"}${rawNum}${rawNum.endsWith("報") ? "" : "報"}`
      : "第XX報";
    records.push({
      key: `${reportLabel}__${person}__${(row[3] || "").trim()}__${(row[6] || "").trim()}`,
      reportLabel,
      person,
      place: (row[4] || "不明").trim(),
      date: (row[3] || "").trim(),
      time: (row[6] || "").trim(),
    });
  }
  return records.reverse()[0] || null;
}

async function checkAndNotify(env) {
  const csvUrl = env.CSV_URL || DEFAULT_CSV_URL;
  const response = await fetch(csvUrl, { cache: "no-store" });
  if (!response.ok) throw new Error(`CSV fetch failed: ${response.status}`);

  const record = latestRecord(await response.text());
  if (!record) return { checked: true, notified: false };

  const previousKey = await env.PUSH_KV.get("latest-report-key");
  if (previousKey === record.key) return { checked: true, notified: false };

  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(env.VAPID_SUBJECT || "mailto:admin@example.com", env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);

    const list = await env.PUSH_KV.list({ prefix: "subscription:" });
    const payload = JSON.stringify({
      title: `寝落ち報告: ${record.reportLabel}`,
      body: `${record.person} さんが寝落ちしました。場所: ${record.place}`,
      tag: record.key,
      url: env.APP_URL || "./",
    });

    await Promise.allSettled(list.keys.map(async item => {
      const subscription = await env.PUSH_KV.get(item.name, "json");
      if (!subscription) return;
      try { await webpush.sendNotification(subscription, payload); }
      catch (error) {
        if (error.statusCode === 410 || error.statusCode === 404) {
          await env.PUSH_KV.delete(item.name);
        }
      }
    }));
  }

  await env.PUSH_KV.put("latest-report-key", record.key);
  return { checked: true, notified: true, record };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "*";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });

    if (url.pathname === "/vapid-public-key" && request.method === "GET") {
      return json({ publicKey: env.VAPID_PUBLIC_KEY || null }, 200, origin);
    }

    if (url.pathname === "/subscribe" && request.method === "POST") {
      const body = await request.json();
      const subscription = body.subscription;
      if (!subscription?.endpoint) return json({ error: "subscription is required" }, 400, origin);
      const key = `subscription:${await sha256(subscription.endpoint)}`;
      await env.PUSH_KV.put(key, JSON.stringify(subscription));
      return json({ ok: true }, 200, origin);
    }

    if (url.pathname === "/unsubscribe" && request.method === "POST") {
      const body = await request.json();
      const subscription = body.subscription;
      if (!subscription?.endpoint) return json({ error: "subscription is required" }, 400, origin);
      await env.PUSH_KV.delete(`subscription:${await sha256(subscription.endpoint)}`);
      return json({ ok: true }, 200, origin);
    }

    if (url.pathname === "/check" && request.method === "POST") {
      try { return json(await checkAndNotify(env), 200, origin); }
      catch (error) { return json({ error: error.message }, 500, origin); }
    }

    if (url.pathname === "/status" && request.method === "GET") {
      return json({ ok: true, latestKey: await env.PUSH_KV.get("latest-report-key") }, 200, origin);
    }

    return json({ error: "Not found" }, 404, origin);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkAndNotify(env).catch(error => console.error(error)));
  },
};
