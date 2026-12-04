// sitemap.xml, built from the published trails and regions.

import type { MetadataRoute } from "next";
import { editorLinks } from "@/lib/gpx-editor-links";
import { getSiteUrl } from "@/lib/site";
import { getSitemapEntries } from "@/server/queries/trails";
import { buildSitemap } from "./sitemap-data";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemap(await getSitemapEntries(), getSiteUrl(process.env), editorLinks(process.env).editor);
}
