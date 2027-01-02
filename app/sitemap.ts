import type { MetadataRoute } from "next";
import { origin, publicSlugs } from "../lib/public-routes";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", ...publicSlugs].map((slug) => ({ url: origin + "/" + slug }));
}
