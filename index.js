#!/usr/bin/env node

/**
 * ainewswire — MCP server for AI news aggregation
 *
 * Connects to Claude Desktop, Cursor, or any MCP-compatible client and
 * provides two tools for pulling AI/ML news from RSS feeds:
 *
 *   get_headlines  — latest articles from curated sources (MIT Tech Review,
 *                    The Verge, Ars Technica, TechCrunch)
 *   read_feed      — fetch articles from any RSS or Atom URL
 *
 * Installation:
 *   npx ainewswire
 *
 * Or add to Claude Desktop config (~/Library/Application Support/Claude/claude_desktop_config.json):
 *   {
 *     "mcpServers": {
 *       "ainewswire": {
 *         "command": "npx",
 *         "args": ["ainewswire"]
 *       }
 *     }
 *   }
 */

const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const {
  StdioServerTransport,
} = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const xml2js = require("xml2js");

// ---------------------------------------------------------------------------
// Feed sources
// ---------------------------------------------------------------------------

/*
 * Curated AI / ML news feeds. Add or remove entries here and every tool
 * picks them up automatically — no other changes needed.
 */
const AI_FEEDS = [
  {
    name: "MIT Technology Review – AI",
    url: "https://www.technologyreview.com/topic/artificial-intelligence/feed",
  },
  {
    name: "The Verge – AI",
    url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml",
  },
  {
    name: "Ars Technica – AI",
    url: "https://feeds.arstechnica.com/arstechnica/technology-lab",
  },
  {
    name: "TechCrunch – AI",
    url: "https://techcrunch.com/category/artificial-intelligence/feed/",
  },
];

// ---------------------------------------------------------------------------
// RSS / Atom parsing
// ---------------------------------------------------------------------------

/**
 * Normalizes a single RSS or Atom item into a consistent shape.
 * Atom links can be objects (`link.$.href`), descriptions may contain
 * raw HTML — we strip tags so the output reads cleanly in a chat UI.
 */
function normalizeItem(item) {
  let link = item.link || "";
  if (typeof link === "object" && link.$) {
    link = link.$.href || "";
  }

  const description = (item.description || item.summary || item.content || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim()
    .slice(0, 280);

  return {
    title: item.title || "Untitled",
    link,
    description,
    published: item.pubDate || item.published || item.updated || null,
  };
}

/**
 * Fetches a single RSS or Atom feed and returns normalized articles.
 *
 * @param {string} url   - Feed URL.
 * @param {number} limit - Max articles to return (default 10).
 */
async function parseFeed(url, limit = 10) {
  const response = await fetch(url, {
    headers: { "User-Agent": "ainewswire/1.0 (RSS Reader)" },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`Feed returned HTTP ${response.status}`);
  }

  const xml = await response.text();
  const parsed = await xml2js.parseStringPromise(xml, {
    explicitArray: false,
    trim: true,
  });

  // RSS 2.0 → rss.channel.item, Atom → feed.entry
  let items = [];
  if (parsed.rss && parsed.rss.channel) {
    const raw = parsed.rss.channel.item;
    items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  } else if (parsed.feed && parsed.feed.entry) {
    const raw = parsed.feed.entry;
    items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  }

  return items.slice(0, limit).map(normalizeItem);
}

/**
 * Hits every curated feed in parallel. Individual failures are logged
 * and skipped so one broken source doesn't block the rest.
 */
async function fetchAllFeeds(limit = 10) {
  const results = await Promise.allSettled(
    AI_FEEDS.map(async (feed) => {
      const articles = await parseFeed(feed.url, limit);
      return articles.map((a) => ({ ...a, source: feed.name }));
    })
  );

  const articles = [];
  for (const result of results) {
    if (result.status === "fulfilled") {
      articles.push(...result.value);
    } else {
      console.warn("Feed fetch failed:", result.reason.message);
    }
  }

  // Newest first.
  articles.sort((a, b) => {
    const dateA = a.published ? new Date(a.published) : new Date(0);
    const dateB = b.published ? new Date(b.published) : new Date(0);
    return dateB - dateA;
  });

  return articles;
}

// ---------------------------------------------------------------------------
// Formatting helper
// ---------------------------------------------------------------------------

/**
 * Turns an array of article objects into a markdown-style string
 * that reads well inside a chat interface.
 */
function formatArticles(articles, includeSource) {
  return articles
    .map((a) => {
      const date = a.published
        ? new Date(a.published).toLocaleDateString()
        : "unknown date";
      const meta = includeSource
        ? `Source: ${a.source} | ${date}`
        : `Published: ${date}`;
      return [
        `**${a.title}**`,
        meta,
        a.description ? `> ${a.description}` : "",
        a.link ? `Link: ${a.link}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n---\n\n");
}

// ---------------------------------------------------------------------------
// MCP server
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: "ainewswire",
  version: "1.0.0",
});

/**
 * get_headlines — curated AI news from multiple sources.
 */
server.tool(
  "get_headlines",
  "Fetch latest AI news headlines from curated sources",
  {
    limit: z
      .number()
      .min(1)
      .max(25)
      .default(10)
      .describe("Number of articles per source (1-25, default 10)"),
  },
  async ({ limit }) => {
    try {
      const articles = await fetchAllFeeds(limit);
      if (articles.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: "No articles found. The feeds may be temporarily unavailable.",
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: `Found ${articles.length} articles:\n\n${formatArticles(articles, true)}`,
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          { type: "text", text: `Error fetching feeds: ${err.message}` },
        ],
        isError: true,
      };
    }
  }
);

/**
 * read_feed — pull articles from any RSS or Atom URL the user provides.
 */
server.tool(
  "read_feed",
  "Fetch articles from a specific RSS or Atom feed URL",
  {
    url: z.string().url().describe("The RSS or Atom feed URL to fetch"),
    limit: z
      .number()
      .min(1)
      .max(50)
      .default(10)
      .describe("Max number of articles to return (1-50, default 10)"),
  },
  async ({ url, limit }) => {
    try {
      const articles = await parseFeed(url, limit);
      if (articles.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: "No articles found. The URL may not point to a valid RSS or Atom feed.",
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: `Found ${articles.length} articles:\n\n${formatArticles(articles, false)}`,
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          { type: "text", text: `Error reading feed: ${err.message}` },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("ainewswire MCP server running");
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
