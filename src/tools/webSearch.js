const axios = require("axios");
const cheerio = require("cheerio");

const SEARCH_ENDPOINTS = [
  "https://duckduckgo.com/html/?q=",
  "https://html.duckduckgo.com/html/?q=",
  "https://lite.duckduckgo.com/lite/?q=",
];

function decodeDdgRedirect(url) {
  if (!url) {
    return null;
  }

  try {
    const absolute = url.startsWith("http") ? url : `https:${url}`;
    const parsed = new URL(absolute);
    const uddg = parsed.searchParams.get("uddg");
    return uddg ? decodeURIComponent(uddg) : absolute;
  } catch {
    return url;
  }
}

function collectResults(html) {
  const $ = cheerio.load(html);
  const results = [];

  $(".result").each((_, el) => {
    const title = $(el).find(".result__a").first().text().trim();
    const href = $(el).find(".result__a").first().attr("href");
    const snippet = $(el).find(".result__snippet").first().text().trim();

    if (title && href) {
      results.push({ title, url: decodeDdgRedirect(href), snippet });
    }
  });

  if (results.length === 0) {
    $("a.result-link, a[href*='uddg='], .links_main a").each((_, el) => {
      const title = $(el).text().trim();
      const href = $(el).attr("href");
      if (title && href) {
        const parentText = $(el).closest("tr, .result, .links_main").text();
        const snippet = parentText.replace(/\s+/g, " ").trim().slice(0, 220);
        results.push({ title, url: decodeDdgRedirect(href), snippet });
      }
    });
  }

  const deduped = [];
  const seen = new Set();

  for (const item of results) {
    if (!item.url || seen.has(item.url)) {
      continue;
    }
    seen.add(item.url);
    deduped.push(item);
  }

  return deduped.slice(0, 5);
}

function formatResults(query, results) {
  const lines = results.map((result, index) => {
    const snippet = result.snippet ? `\n   ${result.snippet}` : "";
    return `${index + 1}. ${result.title}\n   ${result.url}${snippet}`;
  });

  return [
    `Top web results for: ${query}`,
    "",
    ...lines,
    "",
    "Tip: ask a follow-up like 'summarize result 1' to get deeper content summary.",
  ].join("\n");
}

function extractPageContent(html) {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, iframe, nav, footer, header").remove();

  const chunks = [];
  const seen = new Set();

  $("h1, h2, h3, article p, main p, p, li").each((_, el) => {
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (text.length < 45) {
      return;
    }
    if (seen.has(text)) {
      return;
    }

    seen.add(text);
    chunks.push(text);
  });

  return chunks.slice(0, 80).join(" ");
}

function summarizeText(text) {
  const normalized = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return "Could not extract enough readable article content from this page.";
  }

  const sentences = normalized
    .split(/(?<=[.!?])\s+|\s+\|\s+|\s+-\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 35 && sentence.length < 260);

  const picked = [];
  let currentLength = 0;

  for (const sentence of sentences) {
    if (picked.length >= 6 || currentLength > 850) {
      break;
    }
    picked.push(sentence);
    currentLength += sentence.length;
  }

  if (picked.length === 0) {
    return normalized.slice(0, 650);
  }

  return picked.join(" ");
}

async function search(query) {
  let lastError = null;

  for (const baseUrl of SEARCH_ENDPOINTS) {
    try {
      const searchUrl = `${baseUrl}${encodeURIComponent(query)}`;
      const { data } = await axios.get(searchUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeout: 15000,
      });

      const results = collectResults(data);
      if (results.length > 0) {
        return {
          query,
          results,
          source: new URL(baseUrl).hostname,
        };
      }
    } catch (endpointError) {
      lastError = endpointError;
    }
  }

  return {
    query,
    results: [],
    error: lastError?.message || "No results found from search providers",
  };
}

async function summarizeResult(results, index) {
  if (!Array.isArray(results) || results.length === 0) {
    return "No prior search results found. Run a search first.";
  }

  const selected = results[index];
  if (!selected) {
    return `Invalid result number. Choose 1-${results.length}.`;
  }

  try {
    const { data } = await axios.get(selected.url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      timeout: 20000,
      maxRedirects: 5,
    });

    const content = extractPageContent(data);
    const summary = summarizeText(content);

    if (summary.includes("Could not extract enough readable")) {
      const fallback = selected.snippet
        ? `Quick summary from search snippet: ${selected.snippet}`
        : "Could not extract readable content from the page. Try another result.";

      return [
        `Summary for result ${index + 1}: ${selected.title}`,
        selected.url,
        "",
        fallback,
      ].join("\n");
    }

    return [
      `Summary for result ${index + 1}: ${selected.title}`,
      selected.url,
      "",
      summary,
    ].join("\n");
  } catch (error) {
    const reason = error?.message || "Unknown fetch error";
    const fallback = selected.snippet
      ? `Quick summary from search snippet: ${selected.snippet}`
      : "No fallback snippet available for this result.";

    return [
      `Summary for result ${index + 1}: ${selected.title}`,
      selected.url,
      "",
      fallback,
      `Note: deep page fetch was blocked (${reason}).`,
    ].join("\n");
  }
}

module.exports = {
  name: "web_search",
  description: "Search the web and return top results with snippets",
  search,
  formatResults,
  summarizeResult,

  run: async (query) => {
    try {
      const result = await search(query);
      if (!result.results?.length) {
        return "No results found from search providers. Try a shorter query.";
      }
      return formatResults(result.query, result.results);
    } catch (err) {
      const reason = err?.message || "Unknown network/parser error";
      return `Web search failed: ${reason}`;
    }
  },
};
