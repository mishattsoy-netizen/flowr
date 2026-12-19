# MCP

Status: to be implemented in Slice 6 of `docs/plan-v0.1.md`.

## Flowr as an MCP server

- Endpoint: `/api/mcp`, Streamable HTTP transport, bearer token `MCP_TOKEN` (generated into `.flowr/.env` on first run, compared with `timingSafeEqual`); missing/wrong token → 401.
- Transport note to verify at implementation: use the Web-standard Streamable HTTP transport from `@modelcontextprotocol/sdk` if it fits Next App Router `Request`/`Response`; otherwise run the Node transport on `127.0.0.1:8787` mounted by Electron main.
- Tools (v0.1): `search_content`, `read_content`, `write_content`, `list_items`, `list_tasks`, `create_task`, `update_task`, `brain_search`, `brain_get_nodes`, `brain_add_node`, `brain_link`, `brain_context`.
- Client snippet (Settings → Connections shows the same with real values):

```bash
claude mcp add --transport http flowr http://127.0.0.1:3000/api/mcp --header "Authorization: Bearer <token>"
```

## Flowr as an MCP client

- Servers live in `flowr.yaml` under `mcp.servers` (`id`, `type: stdio|http`, `command/args/env` or `url/token`).
- Each turn connects the configured servers, merges their tools into the registry as `<server>__<tool>`, and closes the connections afterwards. A server that fails to connect is logged and skipped.

## Non-goals for v0.1

- No resources/prompts/sampling exposed; tools only.
- No OAuth; local bearer token only.
