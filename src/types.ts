import { z } from "zod";

z.config({ jitless: true });

export const backgroundSoundSchema = z.enum(["none", "keyboard", "typing"]);
export const ambientSoundSchema = z.enum(["none", "office1", "office2", "office"]);

export const toolRuntimeMetadataSchema = z.enum([
  "callId",
  "sessionId",
  "agentId",
  "toolName",
  "fromNumber",
  "toNumber",
  "direction",
  "startedAt",
  "providerCallId"
]);
export type ToolRuntimeMetadata = z.infer<typeof toolRuntimeMetadataSchema>;

export const agentStatusSchema = z.enum(["active", "inactive", "draft"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const agentTypeSchema = z
  .enum(["static", "http", "webhook"])
  .describe(
    "Required integration architecture. Use static for a stored prompt with no custom tools, http when each custom tool calls its own HTTP endpoint, or webhook when one serverUrl provides identity, instructions, greeting and tools at startup and handles tool calls. The type cannot be changed after creation."
  );
export type AgentType = z.infer<typeof agentTypeSchema>;

export const runtimeRegionSchema = z.enum(["eu", "us-east", "us-west"]);

const shiftTimeSchema = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/);

export const handoffHoursSchema = z.object({
  timeZone: z.string().max(128).overwrite(zone => {
    // Normalize ICU's case-insensitive input for the runtime's case-sensitive IANA lookup.
    try { return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone; }
    catch { return ""; }
  }).regex(/^[A-Za-z][A-Za-z0-9_+/.-]*$/, "Choose a valid IANA time zone"),
  slots: z.array(z.object({
    weekday: z.number().int().min(1).max(7),
    start: shiftTimeSchema,
    end: shiftTimeSchema
  }).refine(slot => slot.start !== slot.end, "Shift start and end must differ")).max(168)
});

export type HandoffHours = z.infer<typeof handoffHoursSchema>;

export const agentSchema = z.object({
  region: runtimeRegionSchema.nullable().optional(),
  id: z.uuid(),
  name: z.string().min(1),
  status: agentStatusSchema,
  agentType: agentTypeSchema,
  language: z.string().min(2),
  voiceName: z.string().min(1),
  serverUrl: z.string().nullable(),
  serverHeaders: z.record(z.string(), z.string()),
  serverSecret: z.string().nullable(),
  handoffHours: handoffHoursSchema.nullable().optional(),
  handoffPhoneNumber: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  toolCount: z.number().int().nonnegative(),
  knowledgeDocumentCount: z.number().int().nonnegative(),
  callsToday: z.number().int().nonnegative(),
  successRate: z.number().nonnegative(),
  backgroundSound: backgroundSoundSchema,
  ambientSound: ambientSoundSchema.default("none"),
  ambientSoundVolume: z.number().min(0).max(1).default(0.25),
  ambientSoundDucking: z.boolean().default(true),
  updatedAt: z.iso.datetime()
});
export type Agent = z.infer<typeof agentSchema>;

export const promptTypeSchema = z.enum(["static", "dynamic"]);
export type PromptType = z.infer<typeof promptTypeSchema>;

export const greetingTypeSchema = z.enum(["static", "dynamic", "none"]);
export type GreetingType = z.infer<typeof greetingTypeSchema>;

export const agentPromptFieldsBaseSchema = z.object({
  useOrganizationSystemPrompt: z.boolean().optional(),
  promptType: promptTypeSchema,
  identity: z.string().trim().max(12000),
  instructions: z.string().trim().max(24000),
  greetingType: greetingTypeSchema,
  staticGreeting: z.string().trim().max(1000).nullable(),
});

export const agentPromptFieldsSchema = agentPromptFieldsBaseSchema.superRefine((value, context) => {
  if (value.greetingType === "dynamic" && value.promptType !== "dynamic") {
    context.addIssue({
      code: "custom",
      path: ["greetingType"],
      message: "Dynamic greeting requires dynamic prompt mode"
    });
  }

  if (value.greetingType === "static" && !value.staticGreeting?.trim()) {
    context.addIssue({
      code: "custom",
      path: ["staticGreeting"],
      message: "Static greeting is required"
    });
  }
});
export type AgentPromptFields = z.infer<typeof agentPromptFieldsSchema>;

export const publicAgentDetailsSchema = z.object({
  agent: agentSchema.omit({ serverHeaders: true, serverSecret: true }).extend({
    aiIdentityDisclosureTemplateId: z.string(),
    ambientSound: z.string(),
    ambientSoundVolume: z.number(),
    ambientSoundDucking: z.boolean()
  }),
  promptConfig: z.object({
    useOrganizationSystemPrompt: z.boolean().default(true),
    promptType: promptTypeSchema,
    identity: z.string(),
    instructions: z.string(),
    greetingType: greetingTypeSchema,
    staticGreeting: z.string().nullable(),
  }).nullable()
});
export type PublicAgentDetails = z.infer<typeof publicAgentDetailsSchema>;

export const toolOnErrorSchema = z.enum(["return_error", "return_empty"]);
export type ToolOnError = z.infer<typeof toolOnErrorSchema>;

export const agentToolSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(1000),
  parameterSchema: z.record(z.string(), z.unknown()),
  responseSchema: z.record(z.string(), z.unknown()).nullable(),
  timeoutMs: z.number().int().min(1000).max(30000),
  onError: toolOnErrorSchema,
  enabled: z.boolean(),
  toolUrl: z
    .string()
    .trim()
    .url({ protocol: /^https$/ })
    .nullable()
    .default(null)
    .describe("HTTPS endpoint called for an HTTP agent tool; required for all saved tools."),
  toolMethod: z
    .enum(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"])
    .default("POST")
    .describe("HTTP method used with toolUrl for an HTTP agent tool."),
  toolHeaders: z
    .record(z.string(), z.string())
    .default({})
    .describe("Headers sent to toolUrl for an HTTP agent tool. Keep credentials in server-side configuration."),
  toolStaticParams: z.record(z.string(), z.unknown()).default({}),
  toolContentType: z.enum(["application/json"]).nullable().default("application/json"),
  toolRuntimeMetadata: z.array(toolRuntimeMetadataSchema).default([])
});
export type AgentTool = z.infer<typeof agentToolSchema>;

export const agentToolInputSchema = agentToolSchema.omit({ id: true }).extend({
  toolUrl: agentToolSchema.shape.toolUrl.removeDefault().unwrap().describe("HTTPS endpoint for this saved HTTP tool."),
  name: agentToolSchema.shape.name.refine(name => name !== "handoff_to_agent", "handoff_to_agent is a reserved platform tool")
});
export type AgentToolInput = z.infer<typeof agentToolInputSchema>;

export const mcpIntegrationToolSchema = z.looseObject({
  name: z.string().trim().min(1)
});

export const mcpIntegrationSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  url: z.url(),
  status: z.enum(["pending", "active", "inactive"]),
  authType: z.enum(["none", "headers", "oauth2"]),
  cachedTools: z.array(mcpIntegrationToolSchema),
  cachedToolsAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type McpIntegration = z.infer<typeof mcpIntegrationSchema>;

export const agentMcpToolSchema = z.object({
  id: z.uuid(),
  agentId: z.uuid(),
  mcpServerId: z.uuid(),
  toolName: z.string().trim().min(1),
  enabled: z.boolean()
});
export type AgentMcpTool = z.infer<typeof agentMcpToolSchema>;

export const agentMcpToolSelectionSchema = agentMcpToolSchema.omit({ id: true, agentId: true });
export type AgentMcpToolSelection = z.infer<typeof agentMcpToolSelectionSchema>;

export const knowledgeDocumentSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  type: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  status: z.string().min(1),
  error: z.string().nullable(),
  chunkCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime()
});
export type KnowledgeDocument = z.infer<typeof knowledgeDocumentSchema>;

export const createKnowledgeDocumentRequestSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  content: z.string().min(1, "Content is required").max(1_000_000)
});
export type CreateKnowledgeDocumentRequest = z.infer<typeof createKnowledgeDocumentRequestSchema>;

export const agentPhoneNumberAssignmentSchema = z.object({
  phoneNumberId: z.uuid(),
  handoffPhoneNumber: z.string().trim().max(32).nullable().optional()
});
export type AgentPhoneNumberAssignment = z.infer<typeof agentPhoneNumberAssignmentSchema>;

export const agentServerFieldsSchema = z.object({
  region: runtimeRegionSchema.nullable().optional().describe("Voice runtime override. EU workspaces use eu. US workspaces can choose us-east or us-west. Null restores the workspace default. Omit on updates to preserve the current override."),
  name: z.string().trim().min(1, "Name is required").max(120),
  language: z.string().trim().min(2).max(16),
  voiceName: z.string().trim().min(1).max(80),
  phoneNumberIds: z.array(z.uuid()).max(25).optional(),
  phoneNumberAssignments: z.array(agentPhoneNumberAssignmentSchema).max(25).default([]),
  serverUrl: z.url().nullable(),
  serverHeaders: z.record(z.string(), z.string()),
  serverSecret: z.string().trim().max(500).nullable(),
  handoffHours: handoffHoursSchema.nullable().optional().describe("Weekly transfer availability in an IANA time zone. Weekdays 1–7 start on Monday. Use HH:mm local times. Earlier end times cross midnight. Empty slots block all transfers. Null inherits the organization schedule."),
  handoffPhoneNumber: z.string().trim().max(32).nullable(),
  backgroundSound: z.preprocess(
    (val) => (typeof val === "string" ? val.trim() || undefined : val),
    backgroundSoundSchema.default("none")
  ),
  ambientSound: z.preprocess(
    (val) => (typeof val === "string" ? val.trim() || undefined : val),
    ambientSoundSchema.default("none")
  ),
  ambientSoundVolume: z.number().min(0).max(1).default(0.25),
  ambientSoundDucking: z.boolean().default(true)
});

export const agentCreateServerFieldsSchema = agentServerFieldsSchema.extend({
  agentType: agentTypeSchema.default("webhook")
});

export const createAgentRequestSchema = z.preprocess((input) => {
  if (input && typeof input === "object" && (!("agentType" in input) || input.agentType === "webhook")) {
    const supplied = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
    return { promptType: "dynamic", greetingType: "dynamic", identity: "", instructions: "", staticGreeting: null, ...supplied };
  }
  return input;
}, agentCreateServerFieldsSchema.and(agentPromptFieldsSchema)).superRefine((value, context) => {
  if (value.agentType === "webhook" && (
    value.promptType !== "dynamic" || value.greetingType !== "dynamic" ||
    value.identity || value.instructions || value.staticGreeting !== null
  )) {
    context.addIssue({
      code: "custom",
      path: ["promptType"],
      message: "Webhook agents require identity, instructions, greeting and tools from agent:assistant-request. Omit saved prompt and greeting fields."
    });
  }
  if (value.agentType === "webhook" && !value.serverUrl) {
    context.addIssue({
      code: "custom",
      path: ["serverUrl"],
      message: "Server URL is required for dynamic prompts"
    });
  }
  if ((value.agentType === "static" || value.agentType === "http") && value.promptType === "dynamic") {
    context.addIssue({
      code: "custom",
      path: ["promptType"],
      message: "Static and HTTP agents cannot use dynamic prompts"
    });
  }
});
export type CreateAgentRequest = z.infer<typeof createAgentRequestSchema>;

export const updateAgentServerFieldsSchema = agentServerFieldsSchema.extend({
  status: agentStatusSchema
});

export const patchAgentRequestSchema = updateAgentServerFieldsSchema.merge(agentPromptFieldsBaseSchema).partial().extend({
  ambientSoundVolume: z.number().min(0).max(1).optional(),
  ambientSoundDucking: z.boolean().optional(),
  // Optional defaulted arrays otherwise become [] during MCP validation.
  phoneNumberAssignments: agentServerFieldsSchema.shape.phoneNumberAssignments.removeDefault().optional(),
  expectedUpdatedAt: z.iso.datetime()
});
export type PatchAgentRequest = z.infer<typeof patchAgentRequestSchema>;

export const phoneNumberSchema = z.object({
  id: z.uuid(),
  phoneNumber: z.string().min(1),
  friendlyName: z.string().min(1),
  status: z.enum(["claimed", "available", "released", "suspended"]),
  source: z.enum(["managed", "user"]),
  provider: z.enum(["telnyx", "twilio", "sip"]),
  setupStatus: z.enum(["configured", "setup_required", "pending_verification"]),
  assignedAgentId: z.uuid().nullable(),
  assignedAgentName: z.string().nullable(),
  countryCode: z.string().min(2)
});
export type PhoneNumber = z.infer<typeof phoneNumberSchema>;

export const agentAssignedPhoneNumberSchema = z.object({
  phoneNumberId: z.uuid(),
  phoneNumber: z.string().min(1),
  friendlyName: z.string().min(1),
  handoffPhoneNumber: z.string().nullable()
});
export type AgentAssignedPhoneNumber = z.infer<typeof agentAssignedPhoneNumberSchema>;

export const callStatusSchema = z.enum(["completed", "active", "failed"]);
export type CallStatus = z.infer<typeof callStatusSchema>;

export const callSummarySchema = z.object({
  id: z.uuid(),
  agentName: z.string().min(1),
  fromNumber: z.string().min(1),
  toNumber: z.string().min(1),
  status: callStatusSchema,
  durationSeconds: z.number().int().nonnegative(),
  startedAt: z.iso.datetime(),
  toolInvocations: z.number().int().nonnegative(),
  // Older API deployments return only usageCostEur. Never infer allocation from cost.
  usageCostEur: z.number().nonnegative().optional(),
  billableMinutes: z.number().nonnegative().optional(),
  includedMinutes: z.number().nonnegative().optional(),
  overageMinutes: z.number().nonnegative().optional(),
  usageClassification: z.enum(["included", "overage", "split", "trial", "unallocated"]).optional()
}).superRefine((value, context) => {
  const { billableMinutes, includedMinutes, overageMinutes, usageClassification } = value;
  const allocation = [billableMinutes, includedMinutes, overageMinutes, usageClassification];
  if (allocation.every((field) => field === undefined) && value.usageCostEur !== undefined) {
    return;
  }
  if (billableMinutes === undefined || includedMinutes === undefined || overageMinutes === undefined || usageClassification === undefined) {
    context.addIssue({
      code: "custom",
      path: ["billableMinutes"],
      message: "Provide a complete minute allocation or a legacy usageCostEur"
    });
    return;
  }
  // The producer rounds each interval count to two decimals independently.
  // Allow one hundredth of a minute plus floating-point noise in the sum.
  const total = includedMinutes + overageMinutes;
  const tolerance = 0.01 + Number.EPSILON * Math.max(1, billableMinutes, total) * 4;
  if (Math.abs(billableMinutes - total) > tolerance) {
    context.addIssue({
      code: "custom",
      path: ["billableMinutes"],
      message: "Billable minutes must equal included plus overage minutes within rounding precision"
    });
  }
});
export type CallSummary = z.infer<typeof callSummarySchema>;

export const callMessageSchema = z.object({
  agentId: z.uuid().nullable().optional(),
  id: z.uuid(),
  role: z.string().min(1),
  content: z.string(),
  occurredAt: z.iso.datetime()
});
export type CallMessage = z.infer<typeof callMessageSchema>;

export const callToolInvocationSchema = z.object({
  agentId: z.uuid().nullable().optional(),
  id: z.uuid(),
  agentToolId: z.uuid().nullable(),
  toolName: z.string().min(1),
  request: z.unknown(),
  response: z.string().nullable(),
  status: z.string().min(1),
  durationMs: z.number().int().nonnegative(),
  createdAt: z.iso.datetime()
});
export type CallToolInvocation = z.infer<typeof callToolInvocationSchema>;

export const llmUsageSchema = z.object({
  agentId: z.uuid().nullable().optional(),
  id: z.uuid(),
  model: z.string().min(1),
  promptTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  responseTokens: z.number().int().nonnegative(),
  toolTokens: z.number().int().nonnegative(),
  thoughtTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  estimatedCostUsd: z.number().nonnegative().nullable(),
  rawProviderData: z.unknown().nullable(),
  createdAt: z.iso.datetime()
});
export type LlmUsage = z.infer<typeof llmUsageSchema>;

export const whatsappCallMessageSchema = z.object({
  id: z.uuid(), purpose: z.enum(["immediate","followup","reply"]),
  deliveryStatus: z.enum(["enqueued","sent","delivered","read","failed"]).nullable().optional(),
  consentAt: z.iso.datetime(), status: z.enum(["pending","sending","accepted","failed","skipped","revoked","unknown"])
});

export const callDetailSchema = callSummarySchema.safeExtend({
  whatsappMessages: z.array(whatsappCallMessageSchema).optional(),
  handoffs: z.array(z.object({
    sequence: z.number().int().positive(), sourceAgentId: z.uuid().nullable(), targetAgentId: z.uuid().nullable(),
    sourceAgentName: z.string().nullable().optional(), targetAgentName: z.string().nullable().optional(), occurredAt: z.iso.datetime()
  })).optional(),
  transcriptionStatus: z.enum(["processing", "complete", "incomplete"]).nullable().optional(),
  summary: z.string().nullable(),
  messages: z.array(callMessageSchema),
  toolInvocationsLog: z.array(callToolInvocationSchema),
  llmUsage: z.array(llmUsageSchema)
});
export type CallDetail = z.infer<typeof callDetailSchema>;

export const agentLogSeveritySchema = z.enum(["debug", "info", "warn", "error"]);
export type AgentLogSeverity = z.infer<typeof agentLogSeveritySchema>;

export const agentLogSessionIdSchema = z.string().regex(/^[0-9a-zA-Z]{6}$/);

export const agentLogSchema = z.object({
  id: z.uuid(),
  accountId: z.uuid(),
  agentId: z.uuid(),
  sessionId: agentLogSessionIdSchema,
  timestamp: z.iso.datetime(),
  severity: agentLogSeveritySchema,
  content: z.unknown()
});
export type AgentLog = z.infer<typeof agentLogSchema>;

export const agentLogsResponseSchema = z.object({
  logs: z.array(agentLogSchema),
  pagination: z.object({
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
    hasNextPage: z.boolean(),
    hasPreviousPage: z.boolean()
  })
});
export type AgentLogsResponse = z.infer<typeof agentLogsResponseSchema>;

export const sipConnectionInputSchema = z.object({
  displayLabel: z.string().trim().min(1).max(80),
  authMode: z.enum(["credentials", "ip"]),
  sourceCidrs: z.array(z.string().trim().pipe(z.union([z.ipv4(), z.cidrv4()]))).max(32).default([]),
  enabled: z.boolean().default(true)
}).strict().superRefine((value, ctx) => {
  if (value.authMode === "ip" && value.sourceCidrs.length === 0)
    ctx.addIssue({ code: "custom", message: "IP authentication requires an allowlist", path: ["sourceCidrs"] });
  if (value.authMode === "credentials" && value.sourceCidrs.length !== 0)
    ctx.addIssue({ code: "custom", message: "Credential authentication cannot include an IP allowlist", path: ["sourceCidrs"] });
});
export type SipConnectionInput = z.input<typeof sipConnectionInputSchema>;
export type SipConnection = z.output<typeof sipConnectionInputSchema> & {
  id: string;
  username: string;
  destination: string;
  revision: string;
  provisioningStatus: "pending" | "applied" | "failed";
  verifiedAt: string | null;
};

export const createOutboundCallRequestSchema = z.object({
  agentId: z.uuid(),
  toNumber: z.string().regex(/^\+[1-9]\d{1,14}$/),
  fromNumberId: z.uuid().nullable().optional(),
  greeting: z.string().trim().min(1).max(1000)
});

export type CreateOutboundCallRequest = z.infer<typeof createOutboundCallRequestSchema>;

export const createOutboundCallResponseSchema = z.object({
  callId: z.uuid(),
  providerCallId: z.string().nullable(),
  status: z.enum(["active", "completed", "failed", "unknown"])
});

export type CreateOutboundCallResponse = z.infer<typeof createOutboundCallResponseSchema>;

export const workflowSchema = z.object({ startingAgentId: z.uuid().nullable() });
export type Workflow = z.infer<typeof workflowSchema>;
export const saveWorkflowRequestSchema = z.object({
  startingAgentId: z.uuid().transform(id => id.toLowerCase()).nullable(),
  baseline: z.uuid().transform(id => id.toLowerCase()).nullable()
}).strict();
export type SaveWorkflowRequest = z.infer<typeof saveWorkflowRequestSchema>;
