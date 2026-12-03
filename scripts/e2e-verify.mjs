import { spawn } from "child_process";

const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Server did not become ready in time");
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    stdio: "pipe",
    shell: true,
  });

  try {
    const health = await waitForServer();
    console.log("Health OK:", JSON.stringify(health));
    assert(health.ok === true, "health.ok must be true");

    // 1. Initial plan in London
    console.log("\n[1] Testing POST /api/plan (Shoreditch, London)...");
    const res1 = await fetch(`${BASE_URL}/api/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "I'm in Shoreditch, London. Looking for a cozy, artsy first date this evening.",
      }),
    });
    const data1 = await res1.json();
    assert(res1.ok, `Plan 1 failed: ${JSON.stringify(data1)}`);
    const s1 = data1.session;
    assert(s1.plan.stops.length >= 2, "Expected >= 2 stops in London");
    assert(s1.plan.grounding.allLinksVerified === true, "All links must be verified");
    assert(
      s1.plan.grounding.verifiedStops === s1.plan.grounding.totalStops,
      "All stops must be verified"
    );
    console.log(
      `London Plan: "${s1.plan.title}" | ${s1.plan.stops.map((s) => s.name).join(" -> ")}`
    );

    // 2. Refine: "cheaper"
    console.log('\n[2] Testing POST /api/plan/refine ("cheaper")...');
    const res2 = await fetch(`${BASE_URL}/api/plan/refine`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: s1.id, session: s1, reply: "cheaper" }),
    });
    const data2 = await res2.json();
    assert(res2.ok, `Refine cheaper failed: ${JSON.stringify(data2)}`);
    const s2 = data2.session;
    assert(s2.preferences.budget === "$", `Expected budget '$', got ${s2.preferences.budget}`);
    assert(s2.plan.grounding.allLinksVerified === true, "Links verified after cheaper");
    console.log(`Cheaper Plan: ${s2.plan.stops.map((s) => `${s.name} (${s.priceTier})`).join(" -> ")}`);

    // 3. Refine: "something indoors"
    console.log('\n[3] Testing POST /api/plan/refine ("something indoors")...');
    const res3 = await fetch(`${BASE_URL}/api/plan/refine`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: s2.id, session: s2, reply: "something indoors" }),
    });
    const data3 = await res3.json();
    assert(res3.ok, `Refine indoors failed: ${JSON.stringify(data3)}`);
    const s3 = data3.session;
    assert(s3.preferences.indoorOnly === true, "Expected indoorOnly=true");
    assert(
      s3.plan.stops.every((s) => s.indoor === true),
      "All stops must be indoor"
    );
    console.log(`Indoor Plan: ${s3.plan.stops.map((s) => `${s.name} (indoor=${s.indoor})`).join(" -> ")}`);

    // 4. Refine: "later in the evening"
    console.log('\n[4] Testing POST /api/plan/refine ("later in the evening")...');
    const res4 = await fetch(`${BASE_URL}/api/plan/refine`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: s3.id, session: s3, reply: "later in the evening" }),
    });
    const data4 = await res4.json();
    assert(res4.ok, `Refine later failed: ${JSON.stringify(data4)}`);
    const s4 = data4.session;
    assert(s4.preferences.startHour >= 20, `Expected startHour >= 20, got ${s4.preferences.startHour}`);
    console.log(`Late Plan (${s4.plan.stops[0].startTime}): ${s4.plan.stops.map((s) => s.name).join(" -> ")}`);

    // 5. Global test: Tokyo
    console.log("\n[5] Testing POST /api/plan (Shibuya, Tokyo)...");
    const res5 = await fetch(`${BASE_URL}/api/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Shibuya, Tokyo — romantic foodie evening" }),
    });
    const data5 = await res5.json();
    assert(res5.ok, `Tokyo plan failed: ${JSON.stringify(data5)}`);
    assert(data5.session.plan.stops.length >= 2, "Expected >= 2 stops in Tokyo");
    assert(data5.session.plan.grounding.allLinksVerified === true, "Tokyo links verified");
    console.log(
      `Tokyo Plan: "${data5.session.plan.title}" | ${data5.session.plan.stops.map((s) => s.name).join(" -> ")}`
    );

    console.log("\nALL LIVE E2E CHECKS PASSED!");
  } finally {
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
