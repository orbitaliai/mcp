# @orbitali/mcp

A [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that lets coding
agents configure Orbitali voice agents through the public REST API (`/public/v1`).

It wraps the API with higher-level, workflow-safe tools so an agent can create or reuse voice
agents, create, update, or delete tools, and mint realtime sessions without hand-writing REST calls.
It can also upload, list, and delete agent knowledge documents, manage phone number assignments,
inspect call history and agent runtime logs, and assign tools from MCP integrations already connected
in the Orbitali dashboard.

The npm package runs locally over **stdio**. The production deployment also exposes a remote
Streamable HTTP endpoint for clients that support hosted MCP servers.

## OAuth host packages

This branch adds inbound OAuth account linking for remote clients. Deployment of the
matching authorization service and dashboard is required; production was not changed.
Install the prepared ChatGPT/Codex, Claude Code or Gemini CLI package using
[integrations/INSTALL.md](integrations/INSTALL.md). Actual client results and limitations
are in [HOST-TESTS.md](integrations/HOST-TESTS.md). Rebuild ZIPs with
`rtk python3 scripts/package-integrations.py`.

OAuth uses sign-in, organization consent, PKCE, scoped access and revocation in Settings →
Connected applications. Configure the remote process using `.env.example`: the API and
MCP require the same private `MCP_EXCHANGE_SECRET`, issuer and exact resource URL.
`ORBITALI_API_KEY` is required only for stdio. Existing remote API-key clients remain supported.

## Stdio configuration

The server is configured with environment variables:

| Variable                | Required | Default                    | Description                          |
| ----------------------- | -------- | -------------------------- | ------------------------------------ |
| `ORBITALI_API_KEY`      | Yes      | —                          | Your Orbitali public API key.        |
| `ORBITALI_API_BASE_URL` | No       | `https://api.orbitali.ai`  | Override for self-hosted / staging.  |

Create an API key in the Orbitali dashboard under **Settings → API keys**.

## Tools

| Tool                       | Description                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `get_agent`                | Read settings, stored instructions, prompt/greeting modes, and `agent.updatedAt`; webhook credentials are omitted. |
| `get_workflow`             | Read the organization's nullable starting agent. |
| `save_workflow`            | Save or clear the starting agent using the previously read baseline. |
| `list_agent_handoffs`      | Read a source agent's destinations. |
| `configure_agent_handoffs` | Replace all destinations for a source agent. |
| `list_agents`              | List the voice agents in the organization.                                                      |
| `list_agent_tools`         | List the custom tools configured on an agent.                                                   |
| `list_mcp_integrations`    | List connected MCP integrations and their available cached tools without exposing credentials. |
| `list_agent_mcp_tools`     | List connected MCP tools assigned to an agent.                                                  |
| `configure_agent_mcp_tools`| Replace an agent's connected MCP tool assignments.                                              |
| `get_or_create_agent`      | Reuse an agent matching name, agentType, language, voiceName, and serverUrl, or create one.     |
| `patch_agent`              | Update agent fields (requires `expectedUpdatedAt` for optimistic concurrency).                  |
| `ensure_agent_tools`       | Create tools whose name does not already exist; optionally update existing matching tools.      |
| `update_agent_tool`        | Replace one existing custom tool definition on an agent.                                       |
| `delete_agent`             | Permanently delete an agent and its configuration; unassign numbers and retain voice call history. |
| `delete_agent_tool`        | Delete one custom tool from an agent.                                                          |
| `list_knowledge_documents` | List the knowledge documents configured on an agent.                                            |
| `upload_knowledge_document`| Upload document text or a local `.txt`, `.md`, or `.pdf` file to an agent knowledge base.       |
| `delete_knowledge_document`| Delete a knowledge document from an agent.                                                      |
| `create_realtime_session`  | Mint a short-lived realtime session (token, expiration, WebSocket URL, audio protocol).         |
| `list_phone_numbers`       | List the organization's phone numbers with claim status and current agent assignment.           |
| `assign_phone_number`      | Assign a claimed phone number to an agent (moves it if assigned to another agent).              |
| `unassign_phone_number`    | Remove a phone number assignment from an agent; the number stays claimed.                       |
| `create_outbound_call` | Place a Telnyx or Twilio call with `agentId`, `toNumber`, required `greeting`, and `fromNumberId` (required for multiple usable numbers). Requires `calls:write`. |
| `list_calls`               | List calls inside the plan history window, optionally filtered by agent.                                         |
| `get_call`                 | Read a retained call within the plan window, including its transcript and usage.                |
| `list_agent_logs`          | List agent runtime logs from the last 24 hours (severity, session, pagination filters).         |

To assign connected MCP tools during creation or reuse, call `list_mcp_integrations` first and use
the exact returned server IDs and tool names in `get_or_create_agent.mcpTools`. Use
`list_agent_mcp_tools` to inspect existing assignments and `configure_agent_mcp_tools` to replace
them later.

## Choosing an agent type

The MCP server sends coding agents workflow instructions during MCP initialization and requires an
explicit `agentType` when creating an agent. Coding agents should inspect the user's application and
select the integration architecture before calling `get_or_create_agent`:

- `static`: No-code agent with identity, instructions, and greeting stored in Orbitali. It makes no
  application server calls and does not support custom tools.
- `http`: Prompt and greeting stored in Orbitali. Each custom tool calls its own HTTPS endpoint,
  which suits applications that expose independent APIs for actions and lookups.
- `webhook`: Supply a `serverUrl` and omit the prompt and greeting fields. At startup and
  handoff, respond to `agent:assistant-request` with JSON such as
  `{"identity":"Support","instructions":"Help callers","greeting":"Hello","tools":[]}`.
  Declare each tool with `name`, `description` and `parameterSchema` and handle
  `agent:tool-call` at the same URL. Only HTTP agents use `ensure_agent_tools`.
  Connected MCP tools can be assigned independently.

Agent type is immutable after creation.

## Running locally

After installing from npm:

```bash
ORBITALI_API_KEY=orb_sk_REPLACE_LOCALLY bunx @orbitali/mcp
```

From a local checkout of this repository:

```bash
ORBITALI_API_KEY=orb_sk_REPLACE_LOCALLY bun run dev
```

## Running remotely

Remote MCP clients can connect to:

```text
https://mcp.orbitali.ai/mcp
```

OAuth-capable clients discover account linking automatically after deployment. Legacy clients may continue to pass an Orbitali API key as an HTTP header:

```text
Authorization: Bearer orb_sk_REPLACE_LOCALLY
```

The hosted MCP process does not store or ship an Orbitali API key. Each request is authorized with
the key supplied by the MCP client.

## Kubernetes secret setup

Copy `infra/k8s/mcp/secrets.example.yaml` to `infra/k8s/mcp/secrets.yaml`
(ignored by Git). Set `stringData.MCP_EXCHANGE_SECRET` to the same private
value configured on the API, then apply the secret before the deployment:

```bash
rtk kubectl apply -f infra/k8s/mcp/secrets.yaml
rtk kubectl apply -k infra/k8s/mcp
```

The secret is applied separately so the tracked Kustomize configuration works
without the local secrets file. After changing an existing secret, restart the
deployment to load the updated environment variable:

```bash
rtk kubectl rollout restart deployment/orbitali-mcp -n orbitali
```

## Coding-agent configuration

The server is launched by your coding agent over stdio. Point the agent at the package with
`bunx` and pass your API key in `env`.

### Claude Code

```bash
claude mcp add orbitali \
  --env ORBITALI_API_KEY=orb_sk_REPLACE_LOCALLY \
  -- bunx @orbitali/mcp
```

Or add it to `.mcp.json`:

```json
{
  "mcpServers": {
    "orbitali": {
      "command": "bunx",
      "args": ["@orbitali/mcp"],
      "env": {
        "ORBITALI_API_KEY": "orb_sk_REPLACE_LOCALLY"
      }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`) / Windsurf / generic MCP clients

```json
{
  "mcpServers": {
    "orbitali": {
      "command": "bunx",
      "args": ["@orbitali/mcp"],
      "env": {
        "ORBITALI_API_KEY": "orb_sk_REPLACE_LOCALLY",
        "ORBITALI_API_BASE_URL": "https://api.orbitali.ai"
      }
    }
  }
}
```

## Development

```bash
bun install
bun run typecheck
bun test
```

## License

MIT

## Scope

Intentionally out of scope: OAuth, phone number purchasing/claiming, billing, and
dashboard-only endpoints. Phone number assignment, call history, and agent logs are supported;
buying or claiming numbers still happens in the dashboard. The public REST API remains the source
of truth; `ensure_agent_tools` matches existing tools by exact name.

### Inbound SIP

When the platform has SIP enabled, use `save_sip_connection` to create a credential-authenticated or IPv4-allowlisted connection, `add_sip_number` to link an E.164 number, and `assign_phone_number` to choose its agent. `list_sip_connections` distinguishes applied configuration from a verified call. Use `rotate_sip_password` to replace credentials, or update with `enabled: false` to disable new calls. These tools manage inbound settings; configure SIP handoff routes in the dashboard (see prerequisites below). REGISTER is not supported. Updates replace inbound settings: list the connection first and preserve its authentication mode, allowlist and enabled state unless intentionally changing them. IP ranges cannot overlap across connections, even disabled ones.

Passwords may appear on creation, rotation, or authentication-mode changes. Hand them securely to the operator and do not persist them in agent prompts or logs.

### Inspect before updating an agent

Call `list_agents`, then `get_agent({ agentId })` before editing an existing agent.
The response contains `agent` (including `updatedAt`) and `promptConfig` (including
identity, instructions, prompt/greeting modes, and greetings). `promptConfig` is
`null` when no prompt is stored. Dynamic prompts are not resolved and no webhook
is invoked. `serverHeaders` and `serverSecret` are omitted; do not clear or replace
credentials when patching unrelated settings. Pass `agent.updatedAt` as
`expectedUpdatedAt` to `patch_agent`, and read back with `get_agent` afterward.
Use the separate list tools for custom tools, MCP assignments, knowledge, and phones.

This tool requires the API deployment that provides `GET /public/v1/agents/:id`.
Deploy that endpoint before using this MCP release; older APIs cannot supply the
stored prompt through `list_agents`.

### SIP handoff prerequisites

`assign_phone_number` accepts an E.164 `handoffPhoneNumber` for an existing SIP number. This sets the destination; it does not configure an outbound trunk. Configure the SIP connection's `outbound` route in the Orbitali dashboard: PBX host/port, UDP/TCP transport, optional independent outbound credentials and an authorized E.164 caller ID. Wait for provisioning to be applied before placing a new call. Use the SIP tools above for inbound connection provisioning; outbound routes are configured in the dashboard.

With the matching platform/gateway release, `transfer_call` becomes available only when the connection has an applied outbound route and a handoff destination. Asterisk waits up to 30 seconds for an answer; unsuccessful transfers retain the agent conversation. On answer, the AI session ends and Asterisk bridges caller and human until either hangs up. Call completion/AI usage stop at handoff. Do not promise original caller-ID preservation, extension dialing, REFER, attended transfers, TLS or outbound REGISTER. Leave transfers disabled until the customer's PBX/trunk is configured and tested; never place credentials in prompts or logs.

Call details may include `transcriptionStatus` (`processing`, `complete`, or `incomplete`). When processing, fetch the call again after finalization before treating its transcript as complete. A null or absent status means the legacy transcription path did not track completion.

Outbound creation returns the latest stored status (`active`, `completed`, or `failed`). If the outcome is uncertain, the API may return `202` with a null `providerCallId`; `status: "unknown"` means persistence could not be read. Keep the returned call ID for reconciliation and do not automatically redial.

### Regional voice sessions

`create_realtime_session` returns the WebSocket URL selected for the agent’s effective voice runtime region (its override or the organization’s default). Pass `websocketUrl` to the caller unchanged, including its hostname, path, and token. Do not reconstruct it from the API base URL or assume a fixed agent hostname. Changing the organization region affects new calls; the response contract is unchanged.

### Agent voice region

Agent creation and updates accept `region: "eu" | "us-east" | "us-west" | null`. A null override inherits the organization’s default voice region; an omitted update preserves the current override. `get_or_create_agent` includes the override in its reuse comparison. Regions apply to new browser, Twilio, and Telnyx calls; active calls keep their original destination and SIP remains unchanged. EU uses the platform’s configured European runtime endpoint.

EU selection may return HTTP 503 with `RUNTIME_REGION_ROLLOUT_PENDING` until the platform has drained old API replicas and enabled `ENABLE_EU_RUNTIME_REGION_WRITES=true`.

### Entry agents and specialists

Both `list_agent_handoffs` and `configure_agent_handoffs` require the companion [platform handoff API deployment](https://github.com/orbitaliai/platform/pull/364). Agent-to-agent transfers require Advanced or Enterprise. Saved routes are retained but unavailable after a downgrade.

Use `list_agents` to identify active specialists, then `configure_agent_handoffs`
to replace an entry agent's allowed destinations. Supply `agentId` and a `handoffs`
array of `{ "targetAgentId": "...", "description": "When this specialist should take over" }`.
Targets must belong to the same organization and use the same effective runtime region.
Only the entry agent needs a phone number. Each handoff retains the call and carries
bounded context to a fresh specialist session. Return routes are explicit; calls
allow at most eight handoffs. `list_agent_handoffs` reads the configuration.
The platform's built-in `handoff_to_agent` tool performs live handoffs; do not create
an HTTP tool with that name. Context is transient and is not stored in handoff history.

## Organization workflow

Workflow configuration requires Advanced or Enterprise and at least two agents. There is one workflow per organization: a nullable startingAgentId; connections are the existing agent handoffs.
Use list_agents and get_or_create_agent to find or reuse/create agents. Agents start as drafts; use get_agent and patch_agent to activate intended participants only when authorized. Use list_agent_handoffs to inspect each source and configure_agent_handoffs to configure connections. configure_agent_handoffs replaces ALL destinations for that source; preserve wanted destinations and configure return routes explicitly. An empty array removes all destinations.
Call get_workflow before save_workflow. Pass both startingAgentId (an active agent in this organization, or null to clear) and baseline (the startingAgentId just read, including null). A 409 AGENT_HANDOFF_SAVE_CONFLICT means another save won: read again and reconcile with the user; never silently retry with a new baseline or overwrite newer changes. Saving the starting agent does not change handoffs or phone assignments.

`get_workflow` uses `GET /public/v1/organization/workflow` (`agents:read`).
`save_workflow` uses `PUT /public/v1/organization/workflow` (`agents:write`).
OAuth uses the same paths under `/mcp-resource/v1`. Deploy the companion platform workflow endpoints before using these tools.

```json
{ "startingAgentId": "10000000-0000-4000-8000-000000000001", "baseline": null }
```

Both fields are required nullable UUIDs. Successful reads and saves return `{ "startingAgentId": "..." }` or `{ "startingAgentId": null }`.
