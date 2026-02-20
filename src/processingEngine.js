require("dotenv").config();
const axios = require("axios");

function toGeminiContents(history) {
  return history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

function extractJson(text) {
  if (!text) {
    return null;
  }

  const cleaned = text
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const candidate = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate);
      } catch {
        return null;
      }
    }
    return null;
  }
}

function fallbackPlan(message) {
  const lower = message.toLowerCase();

  if (lower.includes("time")) {
    return {
      mode: "tool",
      command: "get_time:run",
      tool: "get_time",
      args: {},
    };
  }

  if (lower.includes("weather")) {
    const city = lower.split("weather in ")[1]?.trim() || "your city";
    return {
      mode: "tool",
      command: "get_weather:run",
      tool: "get_weather",
      args: { city },
    };
  }

  if (lower.includes("summari") && lower.includes("result")) {
    const match = lower.match(/result\s+(\d+)/);
    return {
      mode: "tool",
      command: "web_summarize:run",
      tool: "web_summarize",
      args: { index: match ? Number(match[1]) : 1 },
    };
  }

  if (
    lower.includes("search") ||
    lower.includes("who is") ||
    lower.includes("what is") ||
    lower.includes("latest news")
  ) {
    return {
      mode: "tool",
      command: "web_search:run",
      tool: "web_search",
      args: { query: message },
    };
  }

  if (
    lower.includes("ticket") ||
    lower.includes("flight") ||
    lower.includes("book")
  ) {
    return {
      mode: "tool",
      command: "ticket_planner:auto",
      tool: "ticket_planner",
      args: { action: "auto", text: message },
    };
  }

  if (lower.includes("meeting") || lower.includes("list meetings")) {
    return {
      mode: "tool",
      command: "meeting_scheduler:auto",
      tool: "meeting_scheduler",
      args: { action: "auto", text: message },
    };
  }

  return {
    mode: "chat",
    command: "chat:reply",
    tool: "none",
    args: {},
    reply: "",
  };
}

function normalizePlan(plan, message) {
  if (!plan || typeof plan !== "object") {
    return fallbackPlan(message);
  }

  const normalized = {
    mode: plan.mode === "tool" ? "tool" : "chat",
    command: String(plan.command || "").trim() || "chat:reply",
    tool: String(plan.tool || "none").trim() || "none",
    args: plan.args && typeof plan.args === "object" ? plan.args : {},
    reply: typeof plan.reply === "string" ? plan.reply : "",
  };

  const validTools = new Set([
    "get_time",
    "get_weather",
    "web_search",
    "web_summarize",
    "ticket_planner",
    "meeting_scheduler",
    "browser_agent",
    "none",
  ]);

  if (!validTools.has(normalized.tool)) {
    return fallbackPlan(message);
  }

  if (normalized.mode === "tool" && normalized.tool === "none") {
    return fallbackPlan(message);
  }

  return normalized;
}

async function decidePlan({ message, history, state }) {
  const compactState = {
    hasPendingTicket: Boolean(state?.pendingTicket?.options?.length),
    pendingTicketOptions: state?.pendingTicket?.options?.length || 0,
    hasLastWebSearch: Boolean(state?.lastWebSearch?.results?.length),
    lastWebSearchCount: state?.lastWebSearch?.results?.length || 0,
  };

  const recentHistory = (history || []).slice(-8);

  const instruction = [
    "You are a command processing engine for an AI agent.",
    "Decide if the user message should call a tool or be answered directly.",
    "Return STRICT JSON only with keys: mode, command, tool, args, reply.",
    "- mode: 'tool' or 'chat'",
    "- command: normalized command like 'web_search:run'",
    "- tool: one of get_time,get_weather,web_search,web_summarize,ticket_planner,meeting_scheduler,browser_agent,none",
    "- args: object with tool arguments",
    "- reply: only for mode=chat; otherwise empty string",
    "Rules:",
    "1) Use meeting_scheduler for schedule/list meetings.",
    "2) Use ticket_planner for book/cheapest/confirm ticket requests.",
    "3) Use web_summarize for 'summarize result N'.",
    "4) Use web_search for search/news/factual lookup that needs internet.",
    "5) If tool needed, do not write natural language answer in reply.",
    "6) If no tool needed, set tool='none' and write concise helpful reply.",
    `Current state: ${JSON.stringify(compactState)}`,
    `Recent history: ${JSON.stringify(recentHistory)}`,
    `User message: ${message}`,
  ].join("\n");

  try {
    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        contents: toGeminiContents([
          { role: "user", content: instruction },
          { role: "user", content: "Return JSON now." },
        ]),
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 350,
        },
      },
    );

    const text =
      response.data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = extractJson(text);
    return normalizePlan(parsed, message);
  } catch {
    return fallbackPlan(message);
  }
}

module.exports = {
  decidePlan,
};
