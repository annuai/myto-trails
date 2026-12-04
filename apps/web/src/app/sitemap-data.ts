// Builds the sitemap and robots rules as plain data, so they can be tested without Next.js.

import type { MetadataRoute } from "next";

type Entries = { trails: { slug: string; updatedAt: string }[]; regions: { path: string }[] };

export function buildSitemap(entries: Entries, siteUrl: string, editorUrl: string): MetadataRoute.Sitemap {
  return [
    { url: siteUrl },
    { url: `${siteUrl}/trails` },
    { url: `${siteUrl}/regions` },
    { url: `${siteUrl}/app` },
    { url: editorUrl },
    ...entries.regions.map((r) => ({ url: `${siteUrl}${r.path}` })),
    ...entries.trails.map((t) => ({ url: `${siteUrl}/trails/${t.slug}`, lastModified: new Date(t.updatedAt) })),
  ];
}

export function buildRobots(siteUrl: string): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/design", "/api/"] },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
