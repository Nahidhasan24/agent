const { chromium } = require("playwright");

async function clickByText(page, textVariants) {
  const escaped = textVariants
    .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");

  const locator = page.getByText(new RegExp(escaped, "i")).first();
  const count = await locator.count();
  if (count > 0) {
    await locator.click({ timeout: 5000 });
    return true;
  }
  return false;
}

async function fillByHints(page, hints, value) {
  for (const hint of hints) {
    const selector = `input[name*="${hint}" i], input[id*="${hint}" i], input[placeholder*="${hint}" i], textarea[name*="${hint}" i], textarea[id*="${hint}" i]`;
    const field = page.locator(selector).first();
    if ((await field.count()) > 0) {
      await field.fill(String(value));
      return true;
    }
  }
  return false;
}

async function autoFillBooking(page, data = {}) {
  const map = [
    { value: data.from, hints: ["from", "origin", "departure"] },
    { value: data.to, hints: ["to", "destination", "arrival"] },
    { value: data.date, hints: ["date", "depart", "travel"] },
    { value: data.name, hints: ["name", "fullname", "full_name", "passenger"] },
    { value: data.email, hints: ["email", "mail"] },
    { value: data.phone, hints: ["phone", "mobile", "contact"] },
  ];

  for (const entry of map) {
    if (entry.value) {
      await fillByHints(page, entry.hints, entry.value);
    }
  }

  await clickByText(page, ["search", "find", "continue", "book", "next"]);
}

module.exports = {
  name: "browser_agent",
  description: "Navigate websites and perform actions",

  run: async ({ url, actions }) => {
    const browser = await chromium.launch({ headless: false });
    const page = await browser.newPage();

    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });

      for (const act of actions) {
        switch (act.type) {
          case "click":
            await page.click(act.selector);
            break;

          case "click_text":
            await clickByText(
              page,
              Array.isArray(act.text) ? act.text : [act.text],
            );
            break;

          case "type":
            await page.fill(act.selector, act.value);
            break;

          case "wait":
            await page.waitForTimeout(act.ms || 1000);
            break;

          case "press":
            await page.keyboard.press(act.key);
            break;

          case "scroll":
            await page.evaluate(() => window.scrollBy(0, window.innerHeight));
            break;

          case "goto":
            await page.goto(act.url, {
              waitUntil: "domcontentloaded",
              timeout: 30000,
            });
            break;

          case "autofill_booking":
            await autoFillBooking(page, act.data || {});
            break;
        }
      }

      const title = await page.title();
      const urlNow = page.url();

      await browser.close();

      return `✅ Browser task done on: ${title} (${urlNow})`;
    } catch (err) {
      await browser.close();
      return "❌ Browser automation failed.";
    }
  },
};
