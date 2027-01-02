import { expect, test } from "@playwright/test";
import { origin, publicSlugs } from "../../lib/public-routes";

test("public domain, crawl files and genuine missing pages", async ({
  request,
}) => {
  const path = "/pricing?plan=a&plan=b&ref=x%2Fy";
  const redirect = await request.get(path, {
    headers: { Host: "www.staypunch360.com" },
    maxRedirects: 0,
  });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe(origin + path);
  for (const missing of [
    "/missing-staypunch-test",
    "/missing-staypunch-test/detail",
  ]) {
    expect((await request.get(missing)).status()).toBe(404);
  }
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toContain("text/plain");
  expect(await robots.text()).toContain("Sitemap: " + origin + "/sitemap.xml");
  const map = await request.get("/sitemap.xml");
  expect(map.status()).toBe(200);
  expect(map.headers()["content-type"]).toContain("application/xml");
  const paths = ["", ...publicSlugs];
  expect(
    Array.from((await map.text()).matchAll(/<loc>(.*?)<\/loc>/g), (m) => m[1]),
  ).toEqual(paths.map((p) => origin + "/" + p));
  for (const p of [...paths, "login", "register"]) {
    const page = await request.get("/" + p + "?ref=test", { maxRedirects: 0 });
    expect(page.status(), p).toBe(200);
    const html = await page.text();
    expect(html.match(/<link rel="canonical" href="[^"]+"/g), p).toEqual([
      '<link rel="canonical" href="' + origin + "/" + p + '"',
    ]);
    if (p === "") expect(html).toContain('href="/refund-policy"');
    if (p === "refund-policy") {
      expect(html).toContain("mailto:billing@staypunch360.com");
      expect(html).toContain("7–10 working days");
      expect(html).toContain("Hotel guest bookings");
    }
    if (p === "contact")
      expect(html).toContain("mailto:support@staypunch360.com");
  }
});
