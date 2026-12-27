import { expect, test } from "@playwright/test";

test("a slow or unavailable seal never blocks page load or verification", async ({ page }) => {
  const query = "id=9370670&Code=bjKxCbj12Ln3ii5ueRVgxqFzHtKU6Vgq";
  const logo = `https://trustseal.enamad.ir/logo.aspx?${query}`;
  let release: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route(logo, async (route) => {
    await pending;
    await route.fulfill({ status: 403 });
  });
  const request = page.waitForRequest(logo);
  const seal = page.getByRole("link", { name: "استعلام نماد اعتماد الکترونیکی کیاشی" });
  try {
    await page.goto("/", { waitUntil: "load" });
    await seal.scrollIntoViewIfNeeded();
    await request;
    await expect(seal.locator("img")).toHaveAttribute("referrerpolicy", "origin");
    await expect(seal).toHaveText("استعلام اینماد");
  } finally {
    release();
  }
  await expect(seal.locator("img")).toHaveCount(0);
  await expect(seal).toHaveAttribute("href", `https://trustseal.enamad.ir/?${query}`);
  await expect(seal).toHaveAttribute("referrerpolicy", "origin");
  await expect(seal).toHaveText("استعلام اینماد");
});
