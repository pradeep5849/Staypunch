import type { MetadataRoute } from "next";
import { origin } from "../lib/public-routes";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/app/",
        "/admin/",
        "/qr/",
        "/invite",
        "/verify-email",
        "/reset-password",
      ],
    },
    sitemap: origin + "/sitemap.xml",
  };
}
