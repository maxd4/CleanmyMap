import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { EXPLORER_ROUTE } from "@/lib/accueil-pilotage-routes";
import {
  getPrivateSectionRoutes,
  PRIVATE_APP_ROUTE_PREFIXES,
} from "@/lib/seo/indexability";

const appUrl = env["NEXT_PUBLIC_APP_URL"] || "https://cleanmymap.fr";

const PRIVATE_ROBOTS_PATHS = [
  ...PRIVATE_APP_ROUTE_PREFIXES,
  ...getPrivateSectionRoutes(),
  // SPOGOMI public events remain crawlable; account and event management do not.
  "/spogomi/nouveau",
  "/spogomi/mes-evenements",
  "/spogomi/*/gestion",
  "/spogomi/*/espace",
  "/api/",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: PRIVATE_ROBOTS_PATHS,
      },
      {
        // Search discovery is distinct from model training.
        userAgent: ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"],
        allow: "/",
        disallow: PRIVATE_ROBOTS_PATHS,
      },
      {
        userAgent: "GPTBot",
        allow: [
          EXPLORER_ROUTE,
          "/methodologie",
          "/learn",
        ],
        disallow: [
          ...PRIVATE_ROBOTS_PATHS,
        ],
      },
      {
        userAgent: "ChatGPT-User",
        allow: [
          EXPLORER_ROUTE,
          "/methodologie",
        ],
        disallow: [
          ...PRIVATE_ROBOTS_PATHS,
        ],
      },
      {
        userAgent: "ClaudeBot",
        disallow: "/",
      },
      {
        userAgent: "Google-Extended",
        allow: "/",
        disallow: PRIVATE_ROBOTS_PATHS,
      },
      {
        userAgent: "BingBot",
        allow: "/",
        disallow: PRIVATE_ROBOTS_PATHS,
      },
    ],
    sitemap: `${appUrl}/sitemap.xml`,
  };
}
