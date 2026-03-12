# ainewswire

An MCP (Model Context Protocol) server that aggregates AI news headlines from curated RSS feeds. Works with Claude Desktop, Cursor, and any MCP-compatible client.

## Tools

### `get_headlines`

Fetches the latest AI news from curated sources:

- MIT Technology Review – AI
- The Verge – AI
- Ars Technica – AI
- TechCrunch – AI

**Parameters:**

| Name    | Type   | Default | Description                        |
| ------- | ------ | ------- | ---------------------------------- |
| `limit` | number | 10      | Articles per source (1-25)         |

### `read_feed`

Fetches articles from any RSS or Atom feed URL.

**Parameters:**

| Name    | Type   | Default | Description                        |
| ------- | ------ | ------- | ---------------------------------- |
| `url`   | string | —       | RSS or Atom feed URL (required)    |
| `limit` | number | 10      | Max articles to return (1-50)      |

## Installation

### Claude Desktop

Add to your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "ainewswire": {
      "command": "npx",
      "args": ["ainewswire"]
    }
  }
}
```

### Cursor

Add to your Cursor MCP settings:

```json
{
  "mcpServers": {
    "ainewswire": {
      "command": "npx",
      "args": ["ainewswire"]
    }
  }
}
```

### Run directly

```bash
npx ainewswire
```

## License

ISC
