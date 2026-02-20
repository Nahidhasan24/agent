const axios = require("axios");
const cheerio = require("cheerio");
const browserTool = require("./browserAgent");

function parseTripRequest(message) {
  const lower = message.toLowerCase();

  const fromMatch = lower.match(/from\s+([a-z\s]+?)\s+to\s+/i);
  const toMatch = lower.match(
    /to\s+([a-z\s]+?)(?:\s+on\s+|\s+for\s+|\s+at\s+|$)/i,
  );
  const dateMatch = lower.match(/(?:on|for)\s+([a-z0-9,\-\/\s]+)(?:\s|$)/i);

  return {
    from: fromMatch ? fromMatch[1].trim() : null,
    to: toMatch ? toMatch[1].trim() : null,
    date: dateMatch ? dateMatch[1].trim() : null,
    wantsCheapest:
      lower.includes("cheapest") ||
      lower.includes("lowest") ||
      lower.includes("best price"),
  };
}

function extractPrice(snippet = "") {
  const symbols = snippet.match(/(?:\$|₹|€|£)\s?\d+(?:[\.,]\d+)?/g);
  if (symbols && symbols.length > 0) {
    return symbols[0];
  }

  const plain = snippet.match(
    /\b\d{2,6}(?:[\.,]\d+)?\s?(?:usd|inr|eur|gbp|dollars?)\b/i,
  );
  return plain ? plain[0] : null;
}

function normalizePrice(priceText) {
  if (!priceText) {
    return Number.POSITIVE_INFINITY;
  }
  const num = Number(String(priceText).replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? num : Number.POSITIVE_INFINITY;
}

async function searchTickets({ from, to, date }) {
  const query = `cheap tickets from ${from} to ${to}${date ? ` on ${date}` : ""}`;
  const searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

  const { data } = await axios.get(searchUrl, {
    headers: { "User-Agent": "Mozilla/5.0" },
    timeout: 20000,
  });

  const $ = cheerio.load(data);
  const items = [];

  $(".result").each((_, el) => {
    const title = $(el).find(".result__a").first().text().trim();
    const url = $(el).find(".result__a").first().attr("href");
    const snippet = $(el).find(".result__snippet").first().text().trim();

    if (!title || !url) {
      return;
    }

    const priceText = extractPrice(snippet);
    items.push({
      title,
      url,
      snippet,
      priceText,
      numericPrice: normalizePrice(priceText),
    });
  });

  const sorted = items
    .sort((a, b) => a.numericPrice - b.numericPrice)
    .slice(0, 5)
    .map((item, index) => ({
      rank: index + 1,
      title: item.title,
      url: item.url,
      price: item.priceText || "Price not listed",
      snippet: item.snippet,
    }));

  return { query, options: sorted };
}

function formatOptions(result) {
  if (!result.options.length) {
    return "I could not find ticket listings right now. Try adding route/date details again.";
  }

  const lines = result.options.map(
    (o) => `${o.rank}. ${o.title}\n   Price: ${o.price}\n   Link: ${o.url}`,
  );

  return [
    `I found these ticket options for: ${result.query}`,
    "",
    ...lines,
    "",
    "Reply with: confirm ticket 1",
    "You can also add passenger details like: name John Doe, email john@mail.com, phone 123456789.",
  ].join("\n");
}

function parsePassengerDetails(message) {
  const nameMatch = message.match(/name\s+([a-zA-Z\s]{3,50})/i);
  const emailMatch = message.match(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}/i,
  );
  const phoneMatch = message.match(/\b(?:\+?\d[\d\s\-]{7,15})\b/i);

  return {
    name: nameMatch ? nameMatch[1].trim() : null,
    email: emailMatch ? emailMatch[0].trim() : null,
    phone: phoneMatch ? phoneMatch[0].trim() : null,
  };
}

async function runBookingAutomation(option, trip, passenger) {
  const actions = [
    { type: "wait", ms: 1200 },
    {
      type: "autofill_booking",
      data: {
        from: trip.from,
        to: trip.to,
        date: trip.date,
        name: passenger.name,
        email: passenger.email,
        phone: passenger.phone,
      },
    },
    { type: "wait", ms: 1500 },
  ];

  return browserTool.run({ url: option.url, actions });
}

module.exports = {
  name: "ticket_planner",
  description: "Find cheapest ticket options and assist booking automation",
  parseTripRequest,
  parsePassengerDetails,
  searchTickets,
  formatOptions,
  runBookingAutomation,
};
