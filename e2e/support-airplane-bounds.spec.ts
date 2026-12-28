import { expect, test, type Page } from "@playwright/test";

const viewports = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

async function checkFlightBounds(page: Page) {
  return page.locator(".support-airplane-flight").evaluate((element) => {
    const animation = element.getAnimations()[0];
    if (!animation?.effect) throw new Error("Expected an active airplane flight");
    animation.pause();
    const duration = Number(animation.effect.getTiming().duration);
    const failures: string[] = [];
    // Include points between keyframes to catch rotation/scale interpolation overflow.
    for (let sample = 0; sample <= 960; sample += 1) {
      animation.currentTime = duration * sample / 960;
      const rect = element.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? document.documentElement.clientWidth;
      const height = viewport?.height ?? window.innerHeight;
      if (rect.left < left - 0.5 || rect.top < top - 0.5
        || rect.right > left + width + 0.5 || rect.bottom > top + height + 0.5) {
        failures.push(`At ${sample / 960}: ${JSON.stringify(rect.toJSON())} outside ${width}x${height}`);
      }
    }
    animation.finish();
    return failures.slice(0, 3);
  });
}

async function openFlight(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (
    (document.querySelector(".support-airplane-flight")?.getAnimations().length ?? 0) > 0
  ));
}

const supportButton = (page: Page) => page.getByRole("button", { name: "بازکردن دستیار پشتیبانی کیاشی", exact: true });

for (const viewport of viewports) {
  test(`airplane stays inside ${viewport.width}x${viewport.height} for its entire flight`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openFlight(page);
    expect(await checkFlightBounds(page)).toEqual([]);
    await page.getByRole("button", { name: "بازکردن دستیار پشتیبانی کیاشی", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("flight adapts to rotation and stays aligned with its button after landing", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFlight(page);
  await page.locator(".support-airplane-flight").evaluate((element) => {
    const animation = element.getAnimations()[0];
    animation.pause();
    animation.currentTime = 2400;
  });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(() => page.locator(".support-airplane-flight").evaluate(element => element.getBoundingClientRect().right)).toBeLessThanOrEqual(844);
  expect(await checkFlightBounds(page)).toEqual([]);
  const button = page.getByRole("button", { name: "بازکردن دستیار پشتیبانی کیاشی", exact: true });
  await expect(button).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect.poll(async () => {
    const artwork = await button.locator("img").boundingBox();
    const target = await button.boundingBox();
    return artwork && target ? Math.abs(artwork.x - target.x) : Infinity;
  }).toBeLessThan(1);
  const artwork = await button.locator("img").boundingBox();
  expect(artwork).not.toBeNull();
  expect(artwork!.x + artwork!.width).toBeLessThanOrEqual(320);
  expect(artwork!.y + artwork!.height).toBeLessThanOrEqual(568);
});

test("reduced motion places the airplane inside a narrow viewport immediately", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "بازکردن دستیار پشتیبانی کیاشی", exact: true })).toBeVisible();
  const bounds = await supportButton(page).locator("img").boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(568);
});

test("the launcher hides while the login keyboard is open and returns to the same spot", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, json: {} }));
  await page.goto("/auth/login");
  const button = supportButton(page);
  await expect(button).toBeVisible();
  await button.press("ArrowUp");
  await expect.poll(async () => (await button.boundingBox())?.y).toBe(716);
  const original = await button.boundingBox();
  const mobile = page.getByLabel("شماره موبایل", { exact: true });
  await mobile.focus();

  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: viewport.height - 300 },
      offsetTop: { configurable: true, value: 64 },
    });
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
  });
  await expect(button).toBeHidden();
  await expect(page.locator(".support-airplane-flight")).toBeHidden();
  await expect(mobile).toBeFocused();

  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Reflect.deleteProperty(viewport, "height");
    Reflect.deleteProperty(viewport, "offsetTop");
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect(button).toBeVisible();
  expect(await button.boundingBox()).toEqual(original);
  await expect(mobile).toBeFocused();
});

test("mouse drag moves the launcher within the viewport and a later click opens support", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const button = supportButton(page);
  await expect(button).toBeVisible();
  const before = (await button.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(388, 2, { steps: 10 });
  await page.mouse.up();

  const after = (await button.boundingBox())!;
  expect(after.y).toBeCloseTo(12, 0);
  expect(after.x + after.width).toBeCloseTo(378, 0);
  await expect(page.getByRole("dialog")).toBeHidden();
  await button.press("ArrowDown");
  await expect.poll(async () => (await button.boundingBox())?.y).toBe(36);
  await button.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test.describe("touchscreen launcher", () => {
  test.use({ hasTouch: true });

  test("touch drag moves the launcher and a subsequent tap opens support", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const button = supportButton(page);
    await expect(button).toBeVisible();
    const before = (await button.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart", touchPoints: [{ x: before.x + before.width / 2, y: before.y + before.height / 2 }],
    });
    for (const point of [{ x: 120, y: 680 }, { x: 216, y: 424 }]) {
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await client.detach();

    await expect.poll(async () => (await button.boundingBox())?.x).toBe(170);
    expect((await button.boundingBox())?.y).toBe(378);
    await expect(page.getByRole("dialog")).toBeHidden();
    await button.tap();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});
