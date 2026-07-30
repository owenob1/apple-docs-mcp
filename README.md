# Apple Docs MCP — Apple Developer Documentation MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

MCP server for Apple's developer documentation. Search iOS, iPadOS, macOS, watchOS, tvOS and visionOS docs, browse framework APIs, and search 1,404 WWDC sessions (2014–2026) with full transcripts and code examples — from Claude Code, Claude Desktop, Cursor, or any MCP-compatible client.

> **This is a fork of [kimsungwhee/apple-docs-mcp](https://github.com/kimsungwhee/apple-docs-mcp)** (MIT). It is **not published to npm** — install it by building from source (see [Installation](#-installation)). Changes vs upstream are listed in [Fork changes](#-fork-changes).

Translations of the upstream README (now out of date relative to this fork): [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md)

## 🔀 Fork changes

| Change | Detail |
|--------|--------|
| **WWDC 2026 data** | All 138 WWDC26 sessions added — transcripts, code examples, topics, per-year index. Total is now 1,404 videos across 13 years. |
| **Search rewritten** | `search_apple_docs` scraped Apple's search results page upstream, which stopped returning parseable HTML. It now calls Apple's internal JSON search API (`SEARCH_API` in `src/utils/constants.ts` → `https://devintserv.msc.sbz.apple.com/api/v1/search`). `search-result-parser.ts` was deleted; `search-parser.ts` rewritten. |
| **Regeneration script** | `scripts/generate-wwdc-data.ts` (`pnpm generate:wwdc`) refreshes bundled WWDC data for a given year or all years. |
| **Tool annotations** | `title` and `readOnlyHint` on all 18 tool definitions so clients can reason about side effects. |

## ✨ Features

- 🔍 **Search** — Apple's JSON search API across frameworks, APIs, guides and sample code
- 📚 **Full documentation content** — Apple's JSON documentation API for Swift and Objective-C symbols
- 🔧 **Framework symbol search** — wildcard/type-filtered symbol lookup within a framework
- 📋 **Technology catalog** — browse every Apple framework by category, with beta status
- 📰 **Documentation updates** — WWDC announcements, SDK releases, release notes
- 🎯 **Technology overviews** — Apple's guides and architectural overviews
- 💻 **Sample code library** — Apple's complete sample projects
- 🎥 **WWDC library, fully offline** — 1,404 sessions (2014–2026) with transcripts, code and resources bundled in the repo
- 🔗 **Relationship analysis** — related APIs, similar/replacement APIs, batch reference resolution
- 📊 **Platform compatibility** — deployment targets, deprecations, per-platform availability
- 🔄 **UserAgent pool** — rotation with failure recovery, to keep Apple's endpoints reliable
- ⚡ **In-memory caching** — per-content-type TTLs (see [Caching strategy](#-caching-strategy))

## 🚀 Quick Start

There is no npm package for this fork, so build it once and point your client at the built entry point.

```bash
git clone https://github.com/owenob1/apple-docs-mcp.git
cd apple-docs-mcp
pnpm install && pnpm run build   # or: npm install && npm run build
pwd                              # copy this path — you need it below
```

`pnpm run build` compiles TypeScript to `dist/` **and copies `data/` into `dist/data/`**, which is where the WWDC data is read from at runtime. Skipping the build leaves you with no `dist/index.js`.

### Claude Code

```bash
claude mcp add apple-docs -- node /absolute/path/to/apple-docs-mcp/dist/index.js
```

### Claude Desktop

**macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
**Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "apple-docs": {
      "command": "node",
      "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"]
    }
  }
}
```

Restart the client and start asking about Apple APIs.

> **Why not `npx`?** `dist/` is gitignored and there is no `prepare` script, so `npx github:owenob1/apple-docs-mcp` installs nothing runnable. `npx @kimsungwhee/apple-docs-mcp` works, but that is **upstream's** package — no WWDC26 data and no search fix.

## 📦 Installation

<details>
<summary><strong>🖱️ Cursor</strong></summary>

**Via Settings**: Settings → Cursor Settings → MCP → Add new global MCP server

**Via Config File**: Add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "apple-docs": {
      "command": "node",
      "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"]
    }
  }
}
```

[📖 Cursor MCP docs](https://docs.cursor.com/context/mcp)

</details>

<details>
<summary><strong>🔷 VS Code</strong></summary>

```json
{
  "mcp": {
    "servers": {
      "apple-docs": {
        "type": "stdio",
        "command": "node",
        "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"]
      }
    }
  }
}
```

[📖 VS Code MCP docs](https://code.visualstudio.com/docs/editor/mcp)

</details>

<details>
<summary><strong>🌊 Windsurf</strong></summary>

```json
{
  "mcpServers": {
    "apple-docs": {
      "command": "node",
      "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"]
    }
  }
}
```

[📖 Windsurf MCP docs](https://docs.codeium.com/windsurf/mcp)

</details>

<details>
<summary><strong>⚡ Zed</strong></summary>

Add to your Zed `settings.json`:

```json
{
  "context_servers": {
    "Apple Docs": {
      "command": {
        "path": "node",
        "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"]
      },
      "settings": {}
    }
  }
}
```

[📖 Zed Context Server docs](https://zed.dev/docs/context-servers)

</details>

<details>
<summary><strong>🔧 Cline</strong></summary>

Add to `cline_mcp_settings.json`:

```json
{
  "mcpServers": {
    "apple-docs": {
      "command": "node",
      "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

</details>

<details>
<summary><strong>🪟 Windows paths</strong></summary>

Use a full Windows path with escaped separators:

```json
{
  "mcpServers": {
    "apple-docs": {
      "command": "node",
      "args": ["C:\\Users\\you\\apple-docs-mcp\\dist\\index.js"]
    }
  }
}
```

</details>

<details>
<summary><strong>📡 Amazon Q Developer CLI</strong></summary>

Add to `~/.aws/amazonq/mcp.json`:

```json
{
  "mcpServers": {
    "apple-docs": {
      "command": "node",
      "args": ["/absolute/path/to/apple-docs-mcp/dist/index.js"]
    }
  }
}
```

[📖 Amazon Q Developer CLI MCP docs](https://docs.aws.amazon.com/amazonq/latest/qdeveloper-ug/qdev-mcp.html)

</details>

## 💬 Usage Examples

### 🔍 Search
```
"Search for SwiftUI animations"
"Find withAnimation API documentation"
"Show me UITableView delegate methods"
"Find AVFoundation video playback APIs"
```

### 📚 Documentation Access
```
"Get detailed information about the SwiftUI framework"
"Show me withAnimation API with related APIs"
"Get platform compatibility for SwiftData"
"Get URLSession async/await methods"
```

### 🔧 Framework Exploration
```
"Search UIKit symbols matching UIView*"
"List all protocols in SwiftUI"
"Browse ARKit framework structure"
"Show Vision framework image analysis APIs"
```

### 🔗 API Discovery
```
"Find APIs related to UIViewController"
"Show me similar APIs to withAnimation"
"Get all references from SwiftData documentation"
"Discover modern replacements for NSManagedObject patterns"
```

### 📋 Technology & Platform Analysis
```
"List all Beta frameworks in iOS 26"
"Show me Graphics & Games technologies"
"What machine learning frameworks are available?"
"Analyze platform compatibility for Vision framework"
```

### 📰 Documentation Updates
```
"Show me the latest WWDC updates"
"What's new in SwiftUI?"
"Show me release notes for Xcode"
"Find beta features in the latest updates"
```

### 💻 Sample Code
```
"Show SwiftUI sample code projects"
"Find sample code for machine learning"
"Show featured WWDC sample code"
```

### 🎥 WWDC Video Search
```
"Search WWDC videos about SwiftUI"
"Show me WWDC 2026 videos"
"Search WWDC transcripts for Swift concurrency"
"Find code examples from WWDC sessions on SwiftData"
```

### 📺 WWDC Video Details
```
"Get details for WWDC session 10176"
"Show me the transcript for the WWDC23 SwiftData session"
"Show resources from the Vision Pro WWDC session"
"Find WWDC sessions related to video 10019"
```

### 📋 WWDC Topics & Years
```
"List all WWDC topics"
"Show me Swift topic WWDC videos"
"List WWDC videos from 2026"
"Which WWDC years are available and how many videos each?"
```

## 🛠️ Available Tools

18 tools, all read-only.

| Tool | Description |
|------|-------------|
| `search_apple_docs` | Search Apple Developer Documentation for APIs, frameworks, guides and samples |
| `get_apple_doc_content` | Full content of a documentation page, with optional related/similar API and platform analysis |
| `list_technologies` | Browse all Apple technologies and frameworks by category, with beta status |
| `search_framework_symbols` | Search symbols within one framework — classes, structs, protocols, wildcards, type filters |
| `get_related_apis` | Inheritance, protocol conformances, and Apple's "See Also" relationships |
| `resolve_references_batch` | Resolve every type and API referenced by a documentation page |
| `get_platform_compatibility` | Deployment targets, deprecations, per-platform availability |
| `find_similar_apis` | Alternatives, modern replacements for deprecated APIs, platform-specific variants |
| `get_documentation_updates` | WWDC announcements, framework updates, release notes |
| `get_technology_overviews` | Apple's guides, architectural overviews and best-practice docs |
| `get_sample_code` | Browse Apple's complete sample projects |
| `list_wwdc_videos` | Browse WWDC sessions with topic/year filtering |
| `search_wwdc_content` | Full-text search across all WWDC transcripts and code examples |
| `get_wwdc_video` | Complete session content — full transcript, code, resources |
| `get_wwdc_code_examples` | Browse code examples extracted from WWDC sessions |
| `browse_wwdc_topics` | List WWDC topic categories and their IDs (use before topic filtering) |
| `find_related_wwdc_videos` | Prerequisite, follow-up and thematically similar sessions for a given video |
| `list_wwdc_years` | Available WWDC years with video counts and statistics |

## 🏗️ Architecture

```
apple-docs-mcp/
├── src/
│   ├── index.ts                        # MCP server entry point
│   ├── tools/
│   │   ├── definitions.ts              # Tool definitions + annotations
│   │   ├── handlers.ts                 # Tool dispatch
│   │   ├── search-parser.ts            # Apple JSON search API client + parsing
│   │   ├── doc-fetcher.ts              # JSON documentation API fetching
│   │   ├── doc-formatter.ts            # Documentation → markdown formatting
│   │   ├── search-framework-symbols.ts # Framework symbol search
│   │   ├── list-technologies.ts        # Technology catalog
│   │   ├── get-documentation-updates.ts
│   │   ├── get-technology-overviews.ts
│   │   ├── get-sample-code.ts
│   │   ├── get-related-apis.ts
│   │   ├── resolve-references-batch.ts
│   │   ├── get-platform-compatibility.ts
│   │   ├── find-similar-apis.ts
│   │   ├── tools-guide.ts              # Tool selection guidance for clients
│   │   └── wwdc/
│   │       ├── wwdc-handlers.ts        # WWDC tool handlers
│   │       ├── content-extractor.ts    # Transcript/code extraction
│   │       ├── topics-extractor.ts     # Topic listing
│   │       └── video-list-extractor.ts # Video list parsing
│   ├── schemas/                        # Zod schemas per tool
│   ├── utils/
│   │   ├── wwdc-data-source.ts         # Bundled WWDC data loader
│   │   ├── wwdc-data-source-path.ts    # Resolves dist/data/wwdc
│   │   ├── cache.ts / cache-warmer.ts / preloader.ts
│   │   ├── http-client.ts              # HTTP client with performance tracking
│   │   ├── user-agent-pool.ts          # UserAgent rotation
│   │   ├── http-headers-generator.ts   # Dynamic browser headers
│   │   ├── rate-limiter.ts / error-handler.ts / logger.ts
│   │   └── framework-mapper.ts / topic-mapper.ts / url-converter.ts
│   └── types/
├── data/wwdc/                          # Bundled WWDC data (copied to dist/ on build)
├── scripts/generate-wwdc-data.ts       # WWDC data regeneration
└── tests/                              # Jest tests
```

### 💾 Caching strategy

| Content Type | Cache Duration | Cache Size |
|--------------|----------------|------------|
| API documentation | 30 minutes | 500 entries |
| Search results | 10 minutes | 200 entries |
| Framework indexes | 1 hour | 100 entries |
| Technologies list | 2 hours | 50 entries |
| Documentation updates | 30 minutes | 100 entries |

## 📦 WWDC Data

All WWDC video data lives in `data/wwdc/` in this repo and is copied into `dist/data/` at build time — no network calls, no rate limits, works offline.

- 📹 **1,404 sessions** with transcripts and extracted code examples
- 📅 **13 years** — 2014 through 2026
- 🏷️ **19 topic categories**
- 💾 **~38 MB** of JSON

Per-year counts: 2014 (6), 2015 (10), 2016 (16), 2017 (36), 2018 (18), 2019 (153), 2020 (209), 2021 (207), 2022 (185), 2023 (181), 2024 (123), 2025 (122), 2026 (138).

Regenerate after a new conference:

```bash
pnpm generate:wwdc --year 2027    # one year (defaults to 2026)
pnpm generate:wwdc:all            # every year
pnpm generate:wwdc:dry            # dry run, no writes
```

## ⚙️ Configuration

### UserAgent pool

| Variable | Description | Default |
|----------|-------------|---------|
| `USER_AGENT_ROTATION_ENABLED` | Enable/disable rotation | `true` |
| `USER_AGENT_POOL_STRATEGY` | `random`, `sequential` or `smart` | `random` |
| `USER_AGENT_MAX_RETRIES` | Max retry attempts | `3` |
| `USER_AGENT_POOL_CONFIG` | Custom pool (JSON array) | Built-in agents |

```bash
export USER_AGENT_POOL_CONFIG='[
  {"userAgent": "MyApp/1.0 (compatible)", "weight": 3, "maxUsageCount": 1000},
  {"userAgent": "MyApp/2.0 (advanced)", "weight": 2, "maxUsageCount": 800}
]'
export USER_AGENT_POOL_STRATEGY=smart
export NODE_ENV=development   # verbose logging
```

- **`random`** — fast random selection (best performance)
- **`sequential`** — round-robin (predictable)
- **`smart`** — success-rate weighted (best reliability)

Built-in agents cover Chrome, Firefox, Safari and Edge across macOS (Intel/Apple Silicon), Windows and Linux.

## 🧪 Development

```bash
pnpm run dev             # tsc --watch
pnpm run build           # compile + copy data/ into dist/
pnpm run clean           # remove dist/
pnpm run lint            # eslint src
pnpm test                # jest
pnpm run test:coverage   # jest with coverage
pnpm exec tsc --noEmit   # type check only
```

Run the server directly over stdio:

```bash
node dist/index.js
```

## 🤝 Contributing

Fork, branch, commit, open a PR against [owenob1/apple-docs-mcp](https://github.com/owenob1/apple-docs-mcp). Fixes that aren't fork-specific are better sent upstream to [kimsungwhee/apple-docs-mcp](https://github.com/kimsungwhee/apple-docs-mcp).

## 📄 License

MIT — see [LICENSE](LICENSE). Original work © kimsungwhee; this fork retains the same license.

## ⚠️ Disclaimer

Not affiliated with or endorsed by Apple Inc. Uses publicly available Apple Developer Documentation endpoints for educational and development purposes.

---

<div align="center">

[Report Issues](https://github.com/owenob1/apple-docs-mcp/issues) • [Upstream project](https://github.com/kimsungwhee/apple-docs-mcp)

</div>
