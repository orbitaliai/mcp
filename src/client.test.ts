import { describe, expect, test } from "bun:test";
import { OrbitaliApiError, OrbitaliClient, type FetchLike } from "./client";
import type { AgentMcpToolSelection } from "./types";

const config = { apiKey: "sk_test", baseUrl: "https://api.example.com" };

const callSummary = {
  id: "33333333-3333-4333-8333-333333333333",
  agentName: "Receptionist",
  fromNumber: "+15550001000",
  toNumber: "+15550002000",
  status: "completed" as const,
  durationSeconds: 30,
  startedAt: "2026-08-17T10:02:00.000Z",
  toolInvocations: 0
};
const detailFields = { summary: null, messages: [], toolInvocationsLog: [], llmUsage: [] };

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function mockFetch(body: unknown, status: number): { fetchImpl: FetchLike; calls: CapturedRequest[] } {
  const calls: CapturedRequest[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    // Build a fresh response per call so the body can be read more than once.
    return Response.json(body, { status });
  };
  return { fetchImpl, calls };
}

describe("OrbitaliClient", () => {
  test("sends bearer auth and parses success JSON", async () => {
    const { fetchImpl, calls } = mockFetch([{ id: "agent-1" }], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const agents = await client.listAgents();

    expect(agents).toEqual([{ id: "agent-1" }] as never);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk_test");
  });

  test("sends JSON content type and body for writes", async () => {
    const { fetchImpl, calls } = mockFetch({ id: "agent-9" }, 201);
    const client = new OrbitaliClient(config, fetchImpl);

    await client.createAgent({ name: "Support" } as never);

    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(calls[0]?.init?.method).toBe("POST");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: "Support" }));
  });

  test("lists connected MCP integrations with GET", async () => {
    const { fetchImpl, calls } = mockFetch([], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    expect(await client.listMcpIntegrations()).toEqual([]);
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/mcp/servers");
    expect(calls[0]?.init?.method).toBe("GET");
  });

  test("lists an agent's connected MCP tools with GET", async () => {
    const { fetchImpl, calls } = mockFetch([], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    expect(await client.listAgentMcpTools("agent-1")).toEqual([]);
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/mcp-tools");
    expect(calls[0]?.init?.method).toBe("GET");
  });

  test("replaces an agent's connected MCP tools with PUT", async () => {
    const agentId = "11111111-1111-4111-8111-111111111111";
    const tools: AgentMcpToolSelection[] = [
      {
        mcpServerId: "22222222-2222-4222-8222-222222222222",
        toolName: "book_appointment",
        enabled: true
      }
    ];
    const assigned = [{ id: "33333333-3333-4333-8333-333333333333", agentId, ...tools[0]! }];
    const { fetchImpl, calls } = mockFetch(assigned, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    expect(await client.setAgentMcpTools(agentId, tools)).toEqual(assigned);
    expect(calls[0]?.url).toBe(`https://api.example.com/public/v1/agents/${agentId}/mcp-tools`);
    expect(calls[0]?.init?.method).toBe("PUT");
    expect(calls[0]?.init?.body).toBe(JSON.stringify(tools));
  });

  test("uploads knowledge text as JSON", async () => {
    const { fetchImpl, calls } = mockFetch({ id: "doc-1", name: "Refund policy", description: null }, 201);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.uploadKnowledgeText("agent-1", {
      name: "Refund policy",
      content: "# Refund policy"
    });

    expect(result).toEqual({ id: "doc-1", name: "Refund policy", description: null });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/knowledge");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ name: "Refund policy", content: "# Refund policy" }));
  });

  test("lists knowledge documents with GET", async () => {
    const { fetchImpl, calls } = mockFetch([], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.listKnowledgeDocuments("agent-1");

    expect(result).toEqual([]);
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/knowledge");
    expect(calls[0]?.init?.method).toBe("GET");
  });

  test("uploads knowledge files as multipart form data", async () => {
    const { fetchImpl, calls } = mockFetch({ id: "doc-1", name: "Refund policy", description: "Refund details" }, 201);
    const client = new OrbitaliClient(config, fetchImpl);

    await client.uploadKnowledgeFile("agent-1", {
      fileName: "refund-policy.md",
      file: new Blob(["# Refund policy"]),
      name: "Refund policy",
      description: "Refund details"
    });

    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(calls[0]?.init?.body).toBeInstanceOf(FormData);

    const body = calls[0]?.init?.body as FormData;
    expect(body.get("name")).toBe("Refund policy");
    expect(body.get("description")).toBe("Refund details");
    const file = body.get("file") as File;
    expect(file.name).toBe("refund-policy.md");
    expect(await file.text()).toBe("# Refund policy");
  });

  test("deletes knowledge documents with DELETE", async () => {
    const { fetchImpl, calls } = mockFetch({ id: "doc-1" }, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.deleteKnowledgeDocument("agent-1", "doc-1");

    expect(result).toEqual({ id: "doc-1" });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/knowledge/doc-1");
    expect(calls[0]?.init?.method).toBe("DELETE");
  });

  test("updates agent tools with PUT", async () => {
    const { fetchImpl, calls } = mockFetch({ id: "tool-1" }, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.updateAgentTool("agent-1", "tool-1", {
      name: "check_availability",
      description: "Check availability",
      parameterSchema: {},
      responseSchema: null,
      timeoutMs: 5000,
      onError: "return_error",
      enabled: true,
      toolUrl: "https://example.com/tool",
      toolMethod: "POST",
      toolHeaders: {},
      toolStaticParams: {},
      toolContentType: "application/json",
      toolRuntimeMetadata: []
    });

    expect(result).toEqual({ id: "tool-1" });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/tools/tool-1");
    expect(calls[0]?.init?.method).toBe("PUT");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
  });

  test("deletes agent tools with DELETE", async () => {
    const { fetchImpl, calls } = mockFetch({ id: "tool-1" }, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.deleteAgentTool("agent-1", "tool-1");

    expect(result).toEqual({ id: "tool-1" });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/tools/tool-1");
    expect(calls[0]?.init?.method).toBe("DELETE");
  });

  test("reports API error message and Zod issues", async () => {
    const issues = [{ path: ["name"], message: "Name is required" }];
    const { fetchImpl } = mockFetch({ error: "Invalid request body", issues }, 400);
    const client = new OrbitaliClient(config, fetchImpl);

    const promise = client.createAgent({} as never);

    await expect(promise).rejects.toBeInstanceOf(OrbitaliApiError);
    try {
      await client.createAgent({} as never);
    } catch (error) {
      const apiError = error as OrbitaliApiError;
      expect(apiError.status).toBe(400);
      expect(apiError.message).toBe("Invalid request body");
      expect(apiError.issues).toEqual([{ path: "name", message: "Name is required" }]);
    }
  });

  test("lists phone numbers with GET", async () => {
    const { fetchImpl, calls } = mockFetch([], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.listPhoneNumbers();

    expect(result).toEqual([]);
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/phone-numbers");
    expect(calls[0]?.init?.method).toBe("GET");
  });

  test("assigns a phone number with POST", async () => {
    const { fetchImpl, calls } = mockFetch({ phoneNumberId: "pn-1" }, 201);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.assignPhoneNumber("agent-1", { phoneNumberId: "pn-1", handoffPhoneNumber: "+15550001234" });

    expect(result).toEqual({ phoneNumberId: "pn-1" });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/phone-numbers");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ phoneNumberId: "pn-1", handoffPhoneNumber: "+15550001234" }));
  });

  test("unassigns a phone number with DELETE", async () => {
    const { fetchImpl, calls } = mockFetch({ phoneNumberId: "pn-1" }, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.unassignPhoneNumber("agent-1", "pn-1");

    expect(result).toEqual({ phoneNumberId: "pn-1" });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/agents/agent-1/phone-numbers/pn-1");
    expect(calls[0]?.init?.method).toBe("DELETE");
  });

  test("lists calls with encoded query parameters", async () => {
    const { fetchImpl, calls } = mockFetch([], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    await client.listCalls({ agentId: "agent-1", limit: 10 });

    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/calls?agentId=agent-1&limit=10");
    expect(calls[0]?.init?.method).toBe("GET");
  });

  test("lists calls without a query string when no params are set", async () => {
    const { fetchImpl, calls } = mockFetch([], 200);
    const client = new OrbitaliClient(config, fetchImpl);

    await client.listCalls();

    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/calls");
  });

  test("gets call detail with GET", async () => {
    const whatsappMessages = [
      { id: crypto.randomUUID(), consentAt: new Date().toISOString(), purpose: "reply", status: "accepted", deliveryStatus: "read" },
      { id: crypto.randomUUID(), consentAt: new Date().toISOString(), purpose: "followup", status: "accepted" },
    ];
    const { fetchImpl, calls } = mockFetch({ ...callSummary, usageCostEur: 0.05, ...detailFields, whatsappMessages }, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    const result = await client.getCall("call-1");

    expect(result).toMatchObject({ id: callSummary.id, usageCostEur: 0.05, whatsappMessages });
    expect(calls[0]?.url).toBe("https://api.example.com/public/v1/calls/call-1");
  });

  test("lists agent logs with filter query parameters", async () => {
    const { fetchImpl, calls } = mockFetch({ logs: [], pagination: { limit: 25, offset: 0, hasNextPage: false, hasPreviousPage: false } }, 200);
    const client = new OrbitaliClient(config, fetchImpl);

    await client.listAgentLogs("agent-1", { severity: "error", limit: 50, offset: 25, sessionId: "abc123" });

    expect(calls[0]?.url).toBe(
      "https://api.example.com/public/v1/agents/agent-1/logs?severity=error&limit=50&offset=25&sessionId=abc123"
    );
    expect(calls[0]?.init?.method).toBe("GET");
  });

  test("surfaces the concurrency conflict code from the API", async () => {
    const { fetchImpl } = mockFetch(
      { error: "Agent update conflict", details: "Agent changed since expectedUpdatedAt" },
      409
    );
    const client = new OrbitaliClient(config, fetchImpl);

    try {
      await client.patchAgent("agent-1", {} as never);
      throw new Error("expected patchAgent to reject");
    } catch (error) {
      const apiError = error as OrbitaliApiError;
      expect(apiError.status).toBe(409);
      expect(apiError.message).toBe("Agent update conflict");
      expect(apiError.details).toBe("Agent changed since expectedUpdatedAt");
    }
  });
});

test("SIP client keeps account-scoped public paths and request shapes", async () => {
  const { fetchImpl, calls } = mockFetch({ id: "sip-id" }, 200);
  const client = new OrbitaliClient(config, fetchImpl);
  const input = { displayLabel: "SIP", authMode: "credentials" as const, sourceCidrs: [], enabled: true };
  await client.listSipConnections();
  await client.saveSipConnection(input);
  await client.saveSipConnection({ ...input, enabled: false }, "sip-id");
  await client.rotateSipConnection("sip-id");
  await client.addSipNumber({ connectionId: "sip-id", phoneNumber: "+34910000001" });
  await client.deleteSipConnection("sip-id");
  expect(calls.map(c => c.init?.method)).toEqual(["GET", "POST", "PUT", "POST", "POST", "DELETE"]);
  expect(calls.map(c => c.url)).toEqual([
    "connections", "connections", "connections/sip-id", "connections/sip-id/rotate", "numbers", "connections/sip-id"
  ].map(path => "https://api.example.com/public/v1/telephony/sip/" + path));
  expect(calls[2]?.init?.body).toBe(JSON.stringify({ ...input, enabled: false }));
  expect(calls[3]?.url).toEndWith("/connections/sip-id/rotate");
});

test("outbound call sends the explicit per-call parameters", async () => {
  const result = { callId: crypto.randomUUID(), providerCallId: "provider-id", status: "active" as const };
  const { fetchImpl, calls } = mockFetch(result, 201);
  const client = new OrbitaliClient(config, fetchImpl);
  const input = { agentId: crypto.randomUUID(), fromNumberId: crypto.randomUUID(), toNumber: "+15555550100", greeting: "Hello from Acme" };
  expect(await client.createOutboundCall(input)).toEqual(result);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe("https://api.example.com/public/v1/calls");
  expect(calls[0]?.init?.method).toBe("POST");
  expect(JSON.parse(calls[0]?.init?.body as string)).toEqual(input);
});


test("outbound reconciliation responses preserve null provider IDs and terminal or unknown status", async () => {
  for (const status of ["unknown", "completed", "failed"] as const) {
    const result = { callId: crypto.randomUUID(), providerCallId: null, status };
    const { fetchImpl } = mockFetch(result, 202);
    const client = new OrbitaliClient(config, fetchImpl);
    expect(await client.createOutboundCall({ agentId: crypto.randomUUID(), toNumber: "+15555550100", greeting: "Hello" })).toEqual(result);
  }
});

describe("call response validation", () => {
  for (const usage of [
    { usageCostEur: 0.05 },
    { billableMinutes: 0.5, includedMinutes: 0.17, overageMinutes: 0.33, usageClassification: "split" as const }
  ]) {
    test(`preserves ${"usageCostEur" in usage ? "legacy" : "allocated"} usage in list and detail responses`, async () => {
      const summary = { ...callSummary, ...usage };
      const listClient = new OrbitaliClient(config, mockFetch([summary], 200).fetchImpl);
      expect(await listClient.listCalls()).toEqual([summary]);
      const detail = { ...summary, ...detailFields };
      const detailClient = new OrbitaliClient(config, mockFetch(detail, 200).fetchImpl);
      expect(await detailClient.getCall(callSummary.id)).toEqual(detail);
    });
  }

  test("rejects inconsistent allocations in list and detail responses", async () => {
    const summary = {
      ...callSummary, billableMinutes: 1, includedMinutes: 1, overageMinutes: 1, usageClassification: "split"
    };
    const listClient = new OrbitaliClient(config, mockFetch([summary], 200).fetchImpl);
    await expect(listClient.listCalls()).rejects.toThrow("Billable minutes");
    const detailClient = new OrbitaliClient(config, mockFetch({ ...summary, ...detailFields }, 200).fetchImpl);
    await expect(detailClient.getCall(callSummary.id)).rejects.toThrow("Billable minutes");
  });
});

test("SIP client accepts omitted defaulted fields and encodes connection IDs", async () => {
  const { fetchImpl, calls } = mockFetch({}, 200);
  const client = new OrbitaliClient(config, fetchImpl);
  await client.saveSipConnection({ displayLabel: "SIP", authMode: "credentials" });
  await client.saveSipConnection({ displayLabel: "SIP", authMode: "credentials" }, "a/b");
  await client.rotateSipConnection("a/b");
  await client.deleteSipConnection("a/b");
  expect(calls.slice(1).map(c => c.url)).toEqual([
    "connections/a%2Fb", "connections/a%2Fb/rotate", "connections/a%2Fb"
  ].map(path => "https://api.example.com/public/v1/telephony/sip/" + path));
});

describe("workflow client", () => {
  for (const oauth of [false, true]) {
    test(`workflow requests preserve baseline with ${oauth ? "OAuth" : "API key"}`, async () => {
      const requests: Array<{ url: string; init?: RequestInit }> = [];
      const config = oauth ? { accessToken: "internal-token", baseUrl: "https://api.example.com", apiPrefix: "/mcp-resource/v1" as const } : { apiKey: "sk_test", baseUrl: "https://api.example.com" };
      const api = new OrbitaliClient(config, async (url, init) => { requests.push({ url, init }); return Response.json({ startingAgentId: null }); });
      expect(await api.getWorkflow()).toEqual({ startingAgentId: null });
      expect(await api.saveWorkflow({ startingAgentId: null, baseline: null })).toEqual({ startingAgentId: null });
      expect(requests.map(r => r.url)).toEqual(Array(2).fill(`https://api.example.com/${oauth ? "mcp-resource" : "public"}/v1/organization/workflow`));
      expect(requests.map(r => r.init?.method)).toEqual(["GET", "PUT"]);
      expect(requests[0]?.init?.body).toBeUndefined();
      expect(requests[1]?.init?.body).toBe(JSON.stringify({ startingAgentId: null, baseline: null }));
      expect(requests[1]?.init?.headers).toMatchObject({ Authorization: `Bearer ${oauth ? "internal-token" : "sk_test"}` });
    });
  }
});
