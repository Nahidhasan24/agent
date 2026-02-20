require("dotenv").config();
const readline = require("node:readline/promises");
const { stdin: input, stdout: output } = require("node:process");
const { executeAgent } = require("./agentEngine");

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const CYAN = "\x1b[36m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const MAGENTA = "\x1b[35m";
const BLUE = "\x1b[34m";
const GRAY = "\x1b[90m";

function termWidth() {
  return Math.max(70, Math.min(output.columns || 100, 140));
}

function stripMarkdownInline(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, `${BOLD}$1${RESET}`)
    .replace(/__(.*?)__/g, `${BOLD}$1${RESET}`)
    .replace(/`([^`]+)`/g, `${CYAN}$1${RESET}`)
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/_(.*?)_/g, "$1");
}

function wrapText(text, width) {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) {
    return [""];
  }

  const lines = [];
  let line = "";

  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (trial.length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }

  if (line) {
    lines.push(line);
  }

  return lines;
}

function renderMarkdown(text) {
  const lines = String(text || "")
    .replace(/\r/g, "")
    .split("\n");
  const out = [];
  const width = termWidth() - 8;
  let inCodeBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();

    if (line.startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      out.push(
        `${GRAY}${"─".repeat(Math.max(20, Math.floor(width * 0.8)))}${RESET}`,
      );
      continue;
    }

    if (inCodeBlock) {
      out.push(`${CYAN}${rawLine}${RESET}`);
      continue;
    }

    if (!line.trim()) {
      out.push("");
      continue;
    }

    if (/^#{1,6}\s+/.test(line)) {
      const heading = line.replace(/^#{1,6}\s+/, "");
      out.push(`${BOLD}${MAGENTA}${stripMarkdownInline(heading)}${RESET}`);
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const bullet = line.replace(/^[-*]\s+/, "");
      const wrapped = wrapText(stripMarkdownInline(bullet), width - 4);
      out.push(`${GREEN}•${RESET} ${wrapped[0]}`);
      for (let i = 1; i < wrapped.length; i += 1) {
        out.push(`  ${wrapped[i]}`);
      }
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      const numPrefix = line.match(/^\d+[.)]/)[0];
      const body = line.replace(/^\d+[.)]\s+/, "");
      const wrapped = wrapText(
        stripMarkdownInline(body),
        width - (numPrefix.length + 2),
      );
      out.push(`${YELLOW}${numPrefix}${RESET} ${wrapped[0]}`);
      for (let i = 1; i < wrapped.length; i += 1) {
        out.push(`${" ".repeat(numPrefix.length + 1)}${wrapped[i]}`);
      }
      continue;
    }

    if (/^---+$/.test(line) || /^\*\*\*+$/.test(line)) {
      out.push(
        `${GRAY}${"─".repeat(Math.max(20, Math.floor(width * 0.8)))}${RESET}`,
      );
      continue;
    }

    const wrapped = wrapText(stripMarkdownInline(rawLine), width);
    out.push(...wrapped);
  }

  return out.join("\n");
}

function printBanner() {
  const width = Math.min(82, termWidth() - 2);
  const border = `${BLUE}${"═".repeat(width)}${RESET}`;
  console.log(border);
  console.log(
    `${BOLD}${CYAN}Mini Agent CLI${RESET} ${DIM}• General-purpose AI task terminal${RESET}`,
  );
  console.log(`${DIM}Commands: help | clear | exit${RESET}`);
  console.log(border);
}

function printHelp() {
  const helpText = [
    "## Quick examples",
    "- book me cheapest ticket from dhaka to kolkata on 2026-03-12",
    "- confirm ticket 1 name John Doe email john@x.com phone +8801...",
    "- set me a meeting with product team today 1:30AM",
    "- list meetings",
    "- search latest AI coding news",
  ].join("\n");

  console.log(renderMarkdown(helpText));
}

function printAgentReply(result) {
  const stamp = new Date().toLocaleTimeString();
  const label = result.toolUsed ? `[${result.toolUsed}]` : "";
  const header =
    `${BOLD}${MAGENTA}Agent${RESET} ${DIM}${label} ${stamp}${RESET}`.trim();
  const divider = `${GRAY}${"─".repeat(Math.max(30, Math.min(96, termWidth() - 4)))}${RESET}`;

  console.log(`\n${header}`);
  console.log(divider);
  console.log(renderMarkdown(result.reply));
  console.log(divider);
}

async function startCli() {
  const rl = readline.createInterface({ input, output });
  const userId = "cli-user";

  printBanner();
  printHelp();

  while (true) {
    const message = await rl.question(`\n${BOLD}${CYAN}You${RESET}: `);
    const cmd = (message || "").trim();
    const lower = cmd.toLowerCase();

    if (!cmd || lower === "exit") {
      break;
    }

    if (lower === "help") {
      printHelp();
      continue;
    }

    if (lower === "clear") {
      output.write("\x1Bc");
      printBanner();
      continue;
    }

    const result = await executeAgent(userId, cmd);
    printAgentReply(result);
  }

  console.log(`${DIM}Session closed.${RESET}`);
  rl.close();
}

startCli();
