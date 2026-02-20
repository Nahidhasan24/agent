require("dotenv").config();
const axios = require("axios");

const {
  addMessage,
  getHistory,
  getState,
  setState,
  clearState,
} = require("./memory");
const timeTool = require("./tools/time");
const weatherTool = require("./tools/weather");
const webTool = require("./tools/webSearch");
const browserTool = require("./tools/browserAgent");
const ticketPlanner = require("./tools/ticketPlanner");
const meetingScheduler = require("./tools/meetingScheduler");
const { decidePlan } = require("./processingEngine");

function toGeminiContents(history) {
  return history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

function parseSummarizeResultIndex(message) {
  const match = message.match(/summari[sz]e\s+result\s+(\d+)/i);
  if (!match) {
    return null;
  }
  return Number(match[1]);
}

async function handleTicketFlow(userId, message) {
  const lower = message.toLowerCase();
  const state = getState(userId);

  if (lower.includes("confirm ticket")) {
    const pending = state.pendingTicket;
    if (!pending || !pending.options?.length) {
      return {
        reply:
          "No pending ticket plan. Ask: book me cheapest ticket from X to Y on DATE.",
      };
    }

    const indexMatch = lower.match(/confirm ticket\s+(\d+)/i);
    const selectedIndex = indexMatch ? Number(indexMatch[1]) : 1;
    const selected = pending.options[selectedIndex - 1];

    if (!selected) {
      return {
        reply: `Invalid option number. Choose 1-${pending.options.length}.`,
      };
    }

    const passenger = {
      ...(pending.passenger || {}),
      ...ticketPlanner.parsePassengerDetails(message),
    };

    setState(userId, {
      pendingTicket: {
        ...pending,
        passenger,
      },
    });

    const browserResult = await ticketPlanner.runBookingAutomation(
      selected,
      pending.trip,
      passenger,
    );

    clearState(userId, "pendingTicket");

    return {
      reply: [
        `Selected option ${selectedIndex}: ${selected.title}`,
        browserResult,
        "Please review the opened browser and finalize payment manually for security.",
      ].join("\n"),
      toolUsed: "ticket_planner",
    };
  }

  const trip = ticketPlanner.parseTripRequest(message);
  if (!trip.from || !trip.to) {
    return {
      reply:
        "Please provide route details. Example: book me cheapest ticket from Dhaka to Chittagong on 2026-03-10",
      toolUsed: "ticket_planner",
    };
  }

  const searchResult = await ticketPlanner.searchTickets(trip);
  const passenger = ticketPlanner.parsePassengerDetails(message);

  setState(userId, {
    pendingTicket: {
      trip,
      options: searchResult.options,
      passenger,
      createdAt: new Date().toISOString(),
    },
  });

  return {
    reply: ticketPlanner.formatOptions(searchResult),
    toolUsed: "ticket_planner",
  };
}

function handleMeetingFlow(userId, message, action = "auto") {
  const lower = (message || "").toLowerCase();

  if (
    action === "list" ||
    lower.includes("list meetings") ||
    lower.includes("show meetings")
  ) {
    return {
      reply: meetingScheduler.listMeetings(userId),
      toolUsed: "meeting_scheduler",
    };
  }

  const result = meetingScheduler.createMeeting(userId, message);
  return {
    reply: result.message,
    toolUsed: "meeting_scheduler",
  };
}

function buildTicketMessageFromPlan(originalMessage, args = {}) {
  const action = String(args.action || "auto").toLowerCase();

  if (action !== "confirm") {
    return args.text || originalMessage;
  }

  if ((args.text || "").toLowerCase().includes("confirm ticket")) {
    return args.text;
  }

  const index = Number(args.optionIndex || args.index || 1);
  const passenger = args.passenger || {};
  const fragments = [`confirm ticket ${index}`];

  if (passenger.name) {
    fragments.push(`name ${passenger.name}`);
  }
  if (passenger.email) {
    fragments.push(`email ${passenger.email}`);
  }
  if (passenger.phone) {
    fragments.push(`phone ${passenger.phone}`);
  }

  return fragments.join(" ");
}

async function executeToolPlan(userId, message, plan) {
  const args = plan.args || {};

  if (plan.tool === "get_time") {
    const reply = await timeTool.run();
    return { reply, toolUsed: "get_time", command: plan.command };
  }

  if (plan.tool === "get_weather") {
    const fallbackCity = message.toLowerCase().split("weather in ")[1];
    const city =
      String(args.city || "").trim() ||
      String(fallbackCity || "").trim() ||
      "your city";
    const reply = await weatherTool.run(city);
    return { reply, toolUsed: "get_weather", command: plan.command };
  }

  if (plan.tool === "meeting_scheduler") {
    const action = String(args.action || "auto").toLowerCase();
    const text = String(args.text || message);
    const result = handleMeetingFlow(userId, text, action);
    return { ...result, command: plan.command };
  }

  if (plan.tool === "ticket_planner") {
    const ticketMessage = buildTicketMessageFromPlan(message, args);
    const result = await handleTicketFlow(userId, ticketMessage);
    return { ...result, command: plan.command };
  }

  if (plan.tool === "web_search") {
    const query = String(args.query || message);
    const searchData = await webTool.search(query);
    if (!searchData.results?.length) {
      return {
        reply: "No results found from search providers. Try a shorter query.",
        toolUsed: "web_search",
        command: plan.command,
      };
    }

    setState(userId, {
      lastWebSearch: {
        query: searchData.query,
        results: searchData.results,
        source: searchData.source,
        savedAt: new Date().toISOString(),
      },
    });

    const reply = webTool.formatResults(searchData.query, searchData.results);
    return { reply, toolUsed: "web_search", command: plan.command };
  }

  if (plan.tool === "web_summarize") {
    const state = getState(userId);
    const lastSearch = state.lastWebSearch;

    if (!lastSearch?.results?.length) {
      return {
        reply:
          "No recent search results found. Run a search first, then use: summarize result 1",
        toolUsed: "web_summarize",
        command: plan.command,
      };
    }

    const requested = Number(
      args.index || parseSummarizeResultIndex(message) || 1,
    );
    const reply = await webTool.summarizeResult(
      lastSearch.results,
      requested - 1,
    );
    return { reply, toolUsed: "web_summarize", command: plan.command };
  }

  if (plan.tool === "browser_agent") {
    const url = String(args.url || "").trim();
    const actions = Array.isArray(args.actions) ? args.actions : [];
    if (!url) {
      return {
        reply: "browser_agent requires args.url",
        toolUsed: "browser_agent",
        command: plan.command,
      };
    }

    const reply = await browserTool.run({ url, actions });
    return { reply, toolUsed: "browser_agent", command: plan.command };
  }

  return null;
}

async function getGeminiReply(userId) {
  const history = [
    {
      role: "user",
      content:
        "You are an autonomous task-oriented assistant. Be concise, practical, and ask for missing details only when required.",
    },
    ...getHistory(userId),
  ];

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      contents: toGeminiContents(history),
      generationConfig: { temperature: 0.7 },
    },
  );

  return (
    response.data?.candidates?.[0]?.content?.parts?.[0]?.text ||
    "Sorry, no response."
  );
}

async function executeAgent(userId, message) {
  addMessage(userId, "user", message);

  try {
    const history = getHistory(userId);
    const state = getState(userId);
    const plan = await decidePlan({ message, history, state });

    if (plan.mode === "tool") {
      const toolResult = await executeToolPlan(userId, message, plan);
      if (toolResult) {
        addMessage(userId, "assistant", toolResult.reply);
        return toolResult;
      }
    }

    let reply = plan.reply;
    if (!reply) {
      reply = await getGeminiReply(userId);
    }

    addMessage(userId, "assistant", reply);
    return {
      reply,
      toolUsed: "gemini",
      command: plan.command || "chat:reply",
    };
  } catch (error) {
    const messageText = error.response?.data?.error?.message || error.message;
    const fail = `Task failed: ${messageText}`;
    addMessage(userId, "assistant", fail);
    return { reply: fail };
  }
}

module.exports = {
  executeAgent,
};
