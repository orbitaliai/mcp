import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { OrbitaliClient, type FetchLike } from "./client";
import { SERVER_INSTRUCTIONS } from "./instructions";
import { createServer } from "./server";

let client: Client | undefined;
let server: McpServer | undefined;

afterEach(async () => {
  await client?.close();
  await server?.close();
  client = undefined;
  server = undefined;
});

describe("MCP discovery metadata", () => {
  test("delete_agent uses authenticated DELETE and advertises destructive behavior", async () => {
    const agentId = "10000000-0000-4000-8000-000000000001";
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    await connect(async (url, init) => {
      requests.push({ url, init });
      return Response.json({ id: agentId });
    });
    const tool = (await client!.listTools()).tools.find(({ name }) => name === "delete_agent");
    expect(tool?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    const result = await client!.callTool({ name: "delete_agent", arguments: { agentId } });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({ id: agentId });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(`https://api.example.com/public/v1/agents/${agentId}`);
    expect(requests[0]!.init?.method).toBe("DELETE");
    expect(requests[0]!.init?.body).toBeUndefined();
    expect(requests[0]!.init?.headers).toMatchObject({ Authorization: "Bearer sk_test" });
    await client!.callTool({ name: "delete_agent", arguments: { agentId: "not-a-uuid" } });
    expect(requests).toHaveLength(1);
  });

  test("delete_agent reports a missing or foreign agent without retrying", async () => {
    await connect(async () => Response.json({ error: "Agent not found" }, { status: 404 }));
    const result = await client!.callTool({ name: "delete_agent", arguments: {
      agentId: "10000000-0000-4000-8000-000000000001"
    } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: "Agent not found", status: 404 });
  });

  test("get_agent reads configuration over authenticated GET and is read-only", async () => {
    const agentId = "10000000-0000-4000-8000-000000000001";
    const detail = {
      agent: { id: agentId, updatedAt: "2026-10-04T10:00:00.000Z" },
      promptConfig: { instructions: "Keep this text\nexactly", promptType: "static", greetingType: "none" }
    };
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    await connect(async (url, init) => {
      requests.push({ url, init });
      return Response.json(detail);
    });
    const tool = (await client!.listTools()).tools.find(({ name }) => name === "get_agent");
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.inputSchema.required).toContain("agentId");
    const result = await client!.callTool({ name: "get_agent", arguments: { agentId } });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      ...detail,
      promptConfig: { ...detail.promptConfig, useOrganizationSystemPrompt: true }
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(`https://api.example.com/public/v1/agents/${agentId}`);
    expect(requests[0]!.init?.method).toBe("GET");
    expect(requests[0]!.init?.body).toBeUndefined();
    expect(requests[0]!.init?.headers).toMatchObject({ Authorization: "Bearer sk_test" });
    await client!.callTool({ name: "get_agent", arguments: { agentId: "not-a-uuid" } });
    expect(requests).toHaveLength(1);
  });

  test("get_agent preserves an explicit organization prompt opt-out and a null prompt config", async () => {
    const agentId = "10000000-0000-4000-8000-000000000001";
    let promptConfig: { useOrganizationSystemPrompt: boolean } | null = { useOrganizationSystemPrompt: false };
    await connect(async () => Response.json({ agent: { id: agentId }, promptConfig }));
    const readAgent = () => client!.callTool({ name: "get_agent", arguments: { agentId } });
    expect((await readAgent()).structuredContent).toMatchObject({ promptConfig });
    promptConfig = null;
    expect((await readAgent()).structuredContent).toMatchObject({ promptConfig });
  });

  test("get_agent reports API errors without creating or modifying an agent", async () => {
    await connect(async () => Response.json({ error: "Agent not found" }, { status: 404 }));
    const result = await client!.callTool({ name: "get_agent", arguments: {
      agentId: "10000000-0000-4000-8000-000000000001"
    } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: "Agent not found", status: 404 });
  });

  test("sends agent architecture guidance during initialization", async () => {
    await connect();

    expect(client?.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    expect(client?.getInstructions()).toContain("static: A no-code agent");
    expect(client?.getInstructions()).toContain("http: An agent with a prompt");
    expect(client?.getInstructions()).toContain("webhook: An agent connected to one serverUrl");
  });

  test("requires and describes agentType on the creation tool", async () => {
    await connect();

    const result = await client!.listTools();
    const tool = result.tools.find(({ name }) => name === "get_or_create_agent");
    const inputSchema = tool?.inputSchema as {
      required?: string[];
      properties?: Record<string, { description?: string }>;
    };

    expect(tool?.description).toContain("Select agentType from the application architecture");
    expect(inputSchema.required).toContain("agentType");
    expect(inputSchema.properties?.agentType?.description).toContain("Required integration architecture");
    expect(inputSchema.properties?.mcpTools?.description).toContain("list_mcp_integrations");
  });

  test("advertises connected MCP integration discovery and assignment tools", async () => {
    await connect();

    const result = await client!.listTools();
    const tools = new Map(result.tools.map((tool) => [tool.name, tool]));

    expect(tools.get("list_mcp_integrations")?.description).toContain("Credentials are never returned");
    expect(tools.get("list_agent_mcp_tools")?.description).toContain("currently assigned");
    expect(tools.get("configure_agent_mcp_tools")?.description).toContain("Replace");
  });
});

async function connect(fetchImpl?: FetchLike): Promise<void> {
  server = createServer(
    new OrbitaliClient({
      apiKey: "sk_test",
      baseUrl: "https://api.example.com"
    }, fetchImpl)
  );
  client = new Client({ name: "orbitali-mcp-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);
}

describe("SIP tools", () => {
  const id = "10000000-0000-4000-8000-000000000001";

  test("executes the complete SIP lifecycle with defaults and one-time credentials", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const response = { connection: { id }, password: "synthetic-one-time-password" };
    await connect(async (url, init) => {
      requests.push({ url, init });
      return Response.json(response);
    });
    const operations = [
      { name: "list_sip_connections", arguments: {} },
      { name: "save_sip_connection", arguments: { displayLabel: " SIP ", authMode: "credentials" } },
      { name: "save_sip_connection", arguments: { id, displayLabel: "SIP", authMode: "ip", sourceCidrs: ["192.0.2.1", "198.51.100.0/24"], enabled: false } },
      { name: "rotate_sip_password", arguments: { id } },
      { name: "add_sip_number", arguments: { connectionId: id, phoneNumber: "+34910000001" } },
      { name: "delete_sip_connection", arguments: { id } }
    ];
    for (const operation of operations) {
      const result = await client!.callTool(operation);
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toEqual(response);
    }
    expect(requests.map(r => r.init?.method)).toEqual(["GET", "POST", "PUT", "POST", "POST", "DELETE"]);
    expect(requests.map(r => r.url)).toEqual([
      "connections", "connections", `connections/${id}`, `connections/${id}/rotate`, "numbers", `connections/${id}`
    ].map(path => "https://api.example.com/public/v1/telephony/sip/" + path));
    expect(JSON.parse(String(requests[1]!.init?.body))).toEqual({
      displayLabel: "SIP", authMode: "credentials", sourceCidrs: [], enabled: true
    });
    expect(JSON.parse(String(requests[2]!.init?.body))).toEqual({
      displayLabel: "SIP", authMode: "ip", sourceCidrs: ["192.0.2.1", "198.51.100.0/24"], enabled: false
    });
  });

  test("rejects malformed inputs and incompatible authentication settings before fetching", async () => {
    const requests: string[] = [];
    await connect(async url => { requests.push(url); return Response.json({}); });
    const invalidConnections = [
      { authMode: "ip", sourceCidrs: [] },
      { authMode: "ip", sourceCidrs: ["not-an-ip"] },
      { authMode: "ip", sourceCidrs: ["256.1.2.3"] },
      { authMode: "ip", sourceCidrs: ["192.0.2.1/33"] },
      { authMode: "ip", sourceCidrs: ["::1"] },
      { authMode: "ip", sourceCidrs: Array(33).fill("192.0.2.1") },
      { authMode: "credentials", sourceCidrs: ["192.0.2.1"] }
    ];
    for (const input of invalidConnections) {
      const result = await client!.callTool({ name: "save_sip_connection", arguments: { displayLabel: "SIP", ...input } });
      expect(result.isError).toBe(true);
    }
    for (const operation of [
      { name: "save_sip_connection", arguments: { id: "invalid", displayLabel: "SIP", authMode: "credentials" } },
      { name: "rotate_sip_password", arguments: { id: "invalid" } },
      { name: "delete_sip_connection", arguments: { id: "invalid" } },
      { name: "add_sip_number", arguments: { connectionId: id, phoneNumber: "910000001" } }
    ]) {
      expect((await client!.callTool(operation)).isError).toBe(true);
    }
    expect(requests).toHaveLength(0);
  });

  test("reports allowlist conflicts without retrying", async () => {
    let count = 0;
    await connect(async () => {
      count++;
      return Response.json({ error: "Allowlist overlaps another connection", code: "SIP_ALLOWLIST_OVERLAP" }, { status: 409 });
    });
    const result = await client!.callTool({ name: "save_sip_connection", arguments: {
      displayLabel: "SIP", authMode: "ip", sourceCidrs: ["192.0.2.0/24"]
    } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ status: 409, code: "SIP_ALLOWLIST_OVERLAP" });
    expect(count).toBe(1);
  });
});

 test("agent handoff configuration uses scoped endpoints and rejects duplicate destinations before fetching", async () => {
  const agentId = "10000000-0000-4000-8000-000000000001";
  const handoff = {targetAgentId:"a0000000-0000-4000-8000-000000000002",description:"Bookings"};
  const requests: Array<{url:string;init?:RequestInit}> = [];
  await connect(async (url,init) => { requests.push({url,init}); return Response.json([handoff]); });
  const tools = (await client!.listTools()).tools;
  expect(tools.find(t=>t.name === "list_agent_handoffs")?.annotations?.readOnlyHint).toBe(true);
  const result = await client!.callTool({name:"configure_agent_handoffs",arguments:{agentId,handoffs:[handoff]}});
  expect(result.isError).not.toBe(true);
  expect(requests[0]?.url).toBe(`https://api.example.com/public/v1/agents/${agentId}/handoffs`);
  expect(requests[0]?.init?.method).toBe("PUT");
  expect(JSON.parse(String(requests[0]?.init?.body))).toEqual([handoff]);
  await client!.callTool({name:"configure_agent_handoffs",arguments:{agentId,handoffs:[handoff,{...handoff,targetAgentId:handoff.targetAgentId.toUpperCase()}]}});
  expect(requests).toHaveLength(1);
  await client!.callTool({name:"list_agent_handoffs",arguments:{agentId}});
  expect(requests[1]?.init?.method).toBe("GET");
 });

describe("workflow tools", () => {
  const id = "10000000-0000-4000-8000-000000000001";
  test("registers scopes, validates required nullable UUIDs, and preserves null", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    await connect(async (url, init) => { requests.push({ url, init }); return Response.json({ startingAgentId: null }); });
    const tools = (await client!.listTools()).tools;
    for (const [name, scope, readOnly] of [["get_workflow", "agents:read", true], ["save_workflow", "agents:write", false]] as const) {
      const tool = tools.find(t => t.name === name);
      expect(tool?.annotations?.readOnlyHint).toBe(readOnly);
      expect(tool?._meta).toMatchObject({ securitySchemes: [{ type: "oauth2", scopes: [scope] }] });
    }
    expect(tools.find(t => t.name === "save_workflow")?.inputSchema.required).toEqual(["startingAgentId", "baseline"]);
    expect((await client!.callTool({ name: "get_workflow", arguments: {} })).structuredContent).toEqual({ startingAgentId: null });
    for (const args of [{}, { startingAgentId: null }, { baseline: null }, { startingAgentId: "bad", baseline: null }, { startingAgentId: null, baseline: "bad" }, { startingAgentId: null, baseline: null, extra: true }]) {
      expect((await client!.callTool({ name: "save_workflow", arguments: args })).isError).toBe(true);
    }
    expect(requests).toHaveLength(1);
    for (const args of [{ startingAgentId: id, baseline: null }, { startingAgentId: null, baseline: id }, { startingAgentId: null, baseline: null }]) {
      expect((await client!.callTool({ name: "save_workflow", arguments: args })).structuredContent).toEqual({ startingAgentId: null });
      expect(JSON.parse(String(requests.at(-1)?.init?.body))).toEqual(args);
    }
  });
  test("propagates structured conflicts without retries", async () => {
    let calls = 0;
    await connect(async () => { calls++; return Response.json({ error: "Changed", code: "AGENT_HANDOFF_SAVE_CONFLICT" }, { status: 409 }); });
    const result = await client!.callTool({ name: "save_workflow", arguments: { startingAgentId: id, baseline: null } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ error: "Changed", status: 409, code: "AGENT_HANDOFF_SAVE_CONFLICT" });
    expect(calls).toBe(1);
  });
});
