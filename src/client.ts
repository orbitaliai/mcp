import type { RealtimeSessionContext } from "./schemas";
import { callDetailSchema, callSummarySchema, workflowSchema, saveWorkflowRequestSchema, type Workflow, type SaveWorkflowRequest } from "./types";
import type { OrbitaliMcpConfig } from "./config";
import type {
  SipConnection,
  SipConnectionInput,
  CreateOutboundCallRequest,
  CreateOutboundCallResponse,
  Agent,
  PublicAgentDetails,
  AgentAssignedPhoneNumber,
  AgentLogSeverity,
  AgentLogsResponse,
  AgentMcpTool,
  AgentMcpToolSelection,
  AgentPhoneNumberAssignment,
  AgentTool,
  AgentToolInput,
  CallDetail,
  CallSummary,
  CreateAgentRequest,
  CreateKnowledgeDocumentRequest,
  KnowledgeDocument,
  McpIntegration,
  PatchAgentRequest,
  PhoneNumber
} from "./types";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
const defaultRequestTimeoutMs = 30_000;

/** Structured error raised when the Orbitali API returns a non-2xx response. */
export class OrbitaliApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly issues?: unknown[];
  readonly details?: unknown;

  constructor(message: string, options: { status: number; code?: string; issues?: unknown[]; details?: unknown }) {
    super(message);
    this.name = "OrbitaliApiError";
    this.status = options.status;
    this.code = options.code;
    this.issues = options.issues;
    this.details = options.details;
  }
}

interface CreatedResponse {
  id: string;
}

export interface CreatedKnowledgeDocumentResponse extends CreatedResponse {
  name: string;
  description: string | null;
}

export interface KnowledgeFileUpload {
  fileName: string;
  file: Blob;
  name?: string;
  description?: string | null;
}

export type ListCallsParams = {
  agentId?: string;
  limit?: number;
};

export type ListAgentLogsParams = {
  limit?: number;
  offset?: number;
  severity?: AgentLogSeverity;
  sessionId?: string;
};

function toQueryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      query.set(key, String(value));
    }
  }
  const encoded = query.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}

export interface RealtimeSessionResponse {
  token: string;
  expiresAt: string;
  websocketUrl: string;
  protocol: {
    inputAudio: { encoding: string; sampleRate: number };
    outputAudio: { encoding: string; sampleRate: number };
  };
}

/**
 * Thin REST client for the Orbitali public API (`/public/v1`).
 *
 * Keeps transport concerns (auth header, JSON encoding, error normalization)
 * out of the workflow handlers so those stay easy to unit test.
 */
export class OrbitaliClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly apiPrefix: string;
  private readonly fetchImpl: FetchLike;

  constructor(config: OrbitaliMcpConfig | { accessToken: string; baseUrl: string; apiPrefix: "/mcp-resource/v1" }, fetchImpl: FetchLike = fetch) {
    this.baseUrl = config.baseUrl;
    this.apiKey = "accessToken" in config ? config.accessToken : config.apiKey;
    this.apiPrefix = "apiPrefix" in config ? config.apiPrefix : "/public/v1";
    this.fetchImpl = fetchImpl;
  }

  async getWorkflow(): Promise<Workflow> {
    return workflowSchema.parse(await this.request("GET", "/public/v1/organization/workflow"));
  }

  async saveWorkflow(input: SaveWorkflowRequest): Promise<Workflow> {
    return workflowSchema.parse(await this.request("PUT", "/public/v1/organization/workflow", saveWorkflowRequestSchema.parse(input)));
  }

  listAgents(): Promise<Agent[]> {
    return this.request<Agent[]>("GET", "/public/v1/agents");
  }

  async getAgent(agentId: string): Promise<PublicAgentDetails> {
    const details = await this.request<PublicAgentDetails>("GET", `/public/v1/agents/${encodeURIComponent(agentId)}`);
    if (details.promptConfig) {
      details.promptConfig.useOrganizationSystemPrompt ??= true;
    }
    return details;
  }

  listAgentTools(agentId: string): Promise<AgentTool[]> {
    return this.request<AgentTool[]>("GET", `/public/v1/agents/${encodeURIComponent(agentId)}/tools`);
  }

  listMcpIntegrations(): Promise<McpIntegration[]> {
    return this.request<McpIntegration[]>("GET", "/public/v1/mcp/servers");
  }

  listAgentHandoffs(agentId: string): Promise<{ targetAgentId: string; description: string }[]> {
    return this.request("GET", `/public/v1/agents/${encodeURIComponent(agentId)}/handoffs`);
  }

  setAgentHandoffs(agentId: string, handoffs: { targetAgentId: string; description: string }[]): Promise<{ targetAgentId: string; description: string }[]> {
    return this.request("PUT", `/public/v1/agents/${encodeURIComponent(agentId)}/handoffs`, handoffs);
  }

  listAgentMcpTools(agentId: string): Promise<AgentMcpTool[]> {
    return this.request<AgentMcpTool[]>("GET", `/public/v1/agents/${encodeURIComponent(agentId)}/mcp-tools`);
  }

  setAgentMcpTools(agentId: string, tools: AgentMcpToolSelection[]): Promise<AgentMcpTool[]> {
    return this.request<AgentMcpTool[]>("PUT", `/public/v1/agents/${encodeURIComponent(agentId)}/mcp-tools`, tools);
  }

  createAgent(body: CreateAgentRequest): Promise<CreatedResponse> {
    return this.request<CreatedResponse>("POST", "/public/v1/agents", body);
  }

  patchAgent(agentId: string, body: PatchAgentRequest): Promise<CreatedResponse> {
    return this.request<CreatedResponse>("PATCH", `/public/v1/agents/${encodeURIComponent(agentId)}`, body);
  }

  createAgentTool(agentId: string, body: AgentToolInput): Promise<CreatedResponse> {
    return this.request<CreatedResponse>("POST", `/public/v1/agents/${encodeURIComponent(agentId)}/tools`, body);
  }

  updateAgentTool(agentId: string, toolId: string, body: AgentToolInput): Promise<CreatedResponse> {
    return this.request<CreatedResponse>(
      "PUT",
      `/public/v1/agents/${encodeURIComponent(agentId)}/tools/${encodeURIComponent(toolId)}`,
      body
    );
  }

  deleteAgent(agentId: string): Promise<CreatedResponse> {
    return this.request<CreatedResponse>("DELETE", `/public/v1/agents/${encodeURIComponent(agentId)}`);
  }

  deleteAgentTool(agentId: string, toolId: string): Promise<CreatedResponse> {
    return this.request<CreatedResponse>(
      "DELETE",
      `/public/v1/agents/${encodeURIComponent(agentId)}/tools/${encodeURIComponent(toolId)}`
    );
  }

  listKnowledgeDocuments(agentId: string): Promise<KnowledgeDocument[]> {
    return this.request<KnowledgeDocument[]>("GET", `/public/v1/agents/${encodeURIComponent(agentId)}/knowledge`);
  }

  uploadKnowledgeText(agentId: string, body: CreateKnowledgeDocumentRequest): Promise<CreatedKnowledgeDocumentResponse> {
    return this.request<CreatedKnowledgeDocumentResponse>("POST", `/public/v1/agents/${encodeURIComponent(agentId)}/knowledge`, body);
  }

  uploadKnowledgeFile(agentId: string, upload: KnowledgeFileUpload): Promise<CreatedKnowledgeDocumentResponse> {
    const formData = new FormData();
    formData.set("file", upload.file, upload.fileName);
    if (upload.name !== undefined) {
      formData.set("name", upload.name);
    }
    if (upload.description !== undefined && upload.description !== null) {
      formData.set("description", upload.description);
    }

    return this.request<CreatedKnowledgeDocumentResponse>(
      "POST",
      `/public/v1/agents/${encodeURIComponent(agentId)}/knowledge`,
      formData
    );
  }

  deleteKnowledgeDocument(agentId: string, documentId: string): Promise<CreatedResponse> {
    return this.request<CreatedResponse>(
      "DELETE",
      `/public/v1/agents/${encodeURIComponent(agentId)}/knowledge/${encodeURIComponent(documentId)}`
    );
  }

  createRealtimeSession(agentId: string, context?: RealtimeSessionContext): Promise<RealtimeSessionResponse> {
    return this.request<RealtimeSessionResponse>("POST", `/public/v1/agents/${encodeURIComponent(agentId)}/realtime-sessions`, context ? { context } : undefined);
  }

  listPhoneNumbers(): Promise<PhoneNumber[]> {
    return this.request<PhoneNumber[]>("GET", "/public/v1/phone-numbers");
  }

  listAgentPhoneNumbers(agentId: string): Promise<AgentAssignedPhoneNumber[]> {
    return this.request<AgentAssignedPhoneNumber[]>("GET", `/public/v1/agents/${encodeURIComponent(agentId)}/phone-numbers`);
  }

  assignPhoneNumber(agentId: string, body: AgentPhoneNumberAssignment): Promise<{ phoneNumberId: string }> {
    return this.request<{ phoneNumberId: string }>(
      "POST",
      `/public/v1/agents/${encodeURIComponent(agentId)}/phone-numbers`,
      body
    );
  }

  unassignPhoneNumber(agentId: string, phoneNumberId: string): Promise<{ phoneNumberId: string }> {
    return this.request<{ phoneNumberId: string }>(
      "DELETE",
      `/public/v1/agents/${encodeURIComponent(agentId)}/phone-numbers/${encodeURIComponent(phoneNumberId)}`
    );
  }

  createOutboundCall(body: CreateOutboundCallRequest): Promise<CreateOutboundCallResponse> {
    return this.request<CreateOutboundCallResponse>("POST", "/public/v1/calls", body);
  }

  async listCalls(params: ListCallsParams = {}): Promise<CallSummary[]> {
    const response = await this.request<unknown>("GET", `/public/v1/calls${toQueryString(params)}`);
    return callSummarySchema.array().parse(response);
  }

  async getCall(callId: string): Promise<CallDetail> {
    const response = await this.request<unknown>("GET", `/public/v1/calls/${encodeURIComponent(callId)}`);
    return callDetailSchema.parse(response);
  }

  listAgentLogs(agentId: string, params: ListAgentLogsParams = {}): Promise<AgentLogsResponse> {
    return this.request<AgentLogsResponse>("GET", `/public/v1/agents/${encodeURIComponent(agentId)}/logs${toQueryString(params)}`);
  }

  listSipConnections(): Promise<SipConnection[]> {
    return this.request("GET", "/public/v1/telephony/sip/connections");
  }
  saveSipConnection(input: SipConnectionInput, id?: string): Promise<{ connection: SipConnection; password?: string }> {
    return this.request(id ? "PUT" : "POST", "/public/v1/telephony/sip/connections" + (id ? "/" + encodeURIComponent(id) : ""), input);
  }
  rotateSipConnection(id: string): Promise<{ connection: SipConnection; password?: string }> {
    return this.request("POST", `/public/v1/telephony/sip/connections/${encodeURIComponent(id)}/rotate`, {});
  }
  deleteSipConnection(id: string): Promise<{ id: string }> {
    return this.request("DELETE", `/public/v1/telephony/sip/connections/${encodeURIComponent(id)}`);
  }
  addSipNumber(input: { connectionId: string; phoneNumber: string }): Promise<{ id: string }> {
    return this.request("POST", "/public/v1/telephony/sip/numbers", input);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json"
    };

    const init: RequestInit = { method, headers };

    if (body instanceof FormData) {
      init.body = body;
    } else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), defaultRequestTimeoutMs);
      init.signal = controller.signal;

      try {
        response = await this.fetchImpl(`${this.baseUrl}${path.replace(/^\/public\/v1/, this.apiPrefix)}`, { ...init, redirect: "error" });
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      if (isAbortError(error)) {
        throw new OrbitaliApiError(`Orbitali API request timed out after ${defaultRequestTimeoutMs}ms (${method} ${path})`, {
          status: 0,
          code: "REQUEST_TIMEOUT"
        });
      }
      throw new OrbitaliApiError(`Failed to reach Orbitali API: ${(error as Error).message}`, { status: 0 });
    }

    const payload = await parseResponseBody(response);

    if (!response.ok) {
      throw toApiError(response.status, payload);
    }

    return payload as T;
  }
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toApiError(status: number, payload: unknown): OrbitaliApiError {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const message = typeof record.error === "string" ? record.error : `Orbitali API request failed with status ${status}`;
    return new OrbitaliApiError(message, {
      status,
      code: typeof record.code === "string" ? record.code : undefined,
      issues: summarizeIssues(record.issues),
      details: summarizeDetails(record.details)
    });
  }

  return new OrbitaliApiError(
    typeof payload === "string" && payload.length > 0 ? payload : `Orbitali API request failed with status ${status}`,
    { status }
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

function summarizeIssues(value: unknown): Array<{ path?: string; message: string }> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const issues = value
    .map((issue) => {
      if (!issue || typeof issue !== "object") {
        return null;
      }
      const record = issue as Record<string, unknown>;
      const message = typeof record.message === "string" ? record.message : null;
      if (!message) {
        return null;
      }
      const path = Array.isArray(record.path) ? record.path.map(String).join(".") : undefined;
      return path ? { path, message } : { message };
    })
    .filter((issue): issue is { path?: string; message: string } => Boolean(issue));

  return issues.length > 0 ? issues : undefined;
}

function summarizeDetails(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
