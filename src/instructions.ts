export const SERVER_INSTRUCTIONS = `Orbitali is a platform for creating and operating realtime voice agents. This server configures Orbitali through its public API.

When a user asks you to build an agent that connects to their application, inspect the application's architecture and intended call flow before choosing an agent type. Choose explicitly; an agent's type cannot be changed after creation.

Agent types:
- static: A no-code agent whose identity, instructions, and greeting are stored in Orbitali. It makes no application server calls and does not support custom tools. Choose this when the agent only needs a fixed prompt, phone/realtime access, and optionally uploaded knowledge.
- http: An agent with a prompt and greeting stored in Orbitali. Each custom tool calls its own HTTPS toolUrl using its configured method, headers, static parameters, and runtime metadata. Choose this when the application exposes independent HTTP endpoints for actions or lookups and does not need per-call dynamic prompts.
- webhook: An agent connected to one serverUrl. At startup and handoff, respond to agent:assistant-request with JSON containing nonempty identity and instructions, a greeting string and a tools array. Use an empty string for no greeting and [] for no tools. Each tool has name, description and parameterSchema. Dispatch agent:tool-call at the same URL. Choose this for centralized event handling, full server control, or behavior that depends on call context.

Connected MCP integrations are separate from Orbitali custom HTTP/webhook tools. When a user asks an agent to use an MCP integration already configured in Orbitali (for example, Calendly), call list_mcp_integrations, match the integration by name, inspect its cached tools, and use the returned server id and exact tool names. Pass the desired selections to get_or_create_agent.mcpTools, or use configure_agent_mcp_tools for an existing agent. Never recreate a connected MCP tool with ensure_agent_tools.

For application-integration requests, implement or identify the required application endpoint or endpoints, then configure the matching Orbitali agent and tools. Prefer http for direct, independent API operations; prefer webhook when one integration endpoint should dispatch events or when prompts/greetings must be generated dynamically. If the requirements and codebase do not establish which architecture is intended, ask the user before creating the agent.

Creation rules:
- Always provide agentType deliberately.
- static and http agents require static prompts. Only webhook agents support dynamic prompts and dynamic greetings.
- Webhook agents require serverUrl. Omit prompt and greeting fields on creation. Only use ensure_agent_tools and update_agent_tool on HTTP agents.
- An http tool needs its own toolUrl. A static agent cannot have custom tools.
- Connected MCP tools can be assigned independently of custom tools; only select tools from an active integration returned by list_mcp_integrations.
- Agents are created as drafts. Activate an agent with patch_agent only when the user wants it available for calls or realtime sessions.
- Before patching an existing agent, call get_agent to read its current instructions, prompt/greeting modes, and agent.updatedAt. Preserve unrelated fields and use agent.updatedAt as expectedUpdatedAt. get_agent omits webhook credentials; leave credential fields out of patches unless explicitly changing them.
- Use list_agents before get_or_create_agent when existing-agent context matters. Use returned updatedAt as expectedUpdatedAt for patch_agent.

Workflow configuration requires Advanced or Enterprise and at least two agents. There is one workflow per organization: a nullable startingAgentId; connections are the existing agent handoffs.
Use list_agents and get_or_create_agent to find or reuse/create agents. Agents start as drafts; use get_agent and patch_agent to activate intended participants only when authorized. Use list_agent_handoffs to inspect each source and configure_agent_handoffs to configure connections. configure_agent_handoffs replaces ALL destinations for that source; preserve wanted destinations and configure return routes explicitly. An empty array removes all destinations.
Call get_workflow before save_workflow. Pass both startingAgentId (an active agent in this organization, or null to clear) and baseline (the startingAgentId just read, including null). A 409 AGENT_HANDOFF_SAVE_CONFLICT means another save won: read again and reconcile with the user; never silently retry with a new baseline or overwrite newer changes. Saving the starting agent does not change handoffs or phone assignments.

Security:
- Keep the Orbitali API key on the server; never expose it to browser code.
- When using a webhook serverSecret, verify x-orbitali-signature against the raw request body before parsing it.`;
