import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

const API_URL = "http://agents-gateway:4000/v1/chat/completions";
const API_KEY = "sk-agent-internal-use-only";

async function summarizeWithLLM(chainSteps) {
  const prompt = `Summarize the following debugging conversation in 1-2 sentences. Focus on the initial problem, key findings, and final resolution.

Chain messages:
${chainSteps.map((s, i) => `${i}. ${s}`).join('\n')}

Summary:`;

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
        max_tokens: 150
      })
    });
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || "[no response]";
  } catch (e) {
    return `[error: ${e.message}]`;
  }
}

async function main() {
  const template = CHAIN_TEMPLATES[0];
  console.log("Testing LLM summarization on single chain...");
  console.log("Chain:", template.steps.join(" | "));
  const summary = await summarizeWithLLM(template.steps);
  console.log("Summary:", summary);
  console.log("Contains 'latency':", summary.toLowerCase().includes("latency"));
  console.log("Contains '0.91':", summary.toLowerCase().includes("0.91"));
}

main();
