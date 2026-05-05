import { CHAIN_TEMPLATES } from './chain-generator-standalone.mjs';

const API_URL = "http://agents-gateway:4000/v1/chat/completions";
const API_KEY = "sk-agent-internal-use-only";

async function summarizeWithLLM(steps) {
  const prompt = "Summarize this debugging report in one sentence: " + steps.join(" ") + " Summary:";
  
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: "kimi-k2.5",
        messages: [{ role: "user", "content": prompt }],
        temperature: 0.1,
        max_tokens: 100
      })
    });
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || "[no response]";
  } catch (e) {
    return `[error: ${e.message}]`;
  }
}

async function main() {
  for (const t of CHAIN_TEMPLATES.slice(0, 3)) {
    console.log("===", t.id, "===");
    console.log("Steps:", t.steps.join(" | "));
    const summary = await summarizeWithLLM(t.steps);
    console.log("Summary:", summary);
    console.log("Has latency/0.91:", summary.toLowerCase().includes("latency"),
      summary.toLowerCase().includes("0.91"));
    console.log();
  }
}

main();
