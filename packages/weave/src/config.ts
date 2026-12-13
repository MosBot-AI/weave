import { isAbsolute } from 'node:path'
import { z } from 'zod'

const positive = z.int().positive()
const label = z.string().trim().min(1).max(128)
const wallTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const timezone = label.refine(zone => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch { return false }
}, 'Expected an IANA time zone')

// Only the private profile may be activated until provider consent can be verified.
const profiles = z.strictObject({
  private: z.strictObject({
    strategy: z.literal('fallback').default('fallback'),
    providers: z.array(z.enum(['sensevoice-local','whisper-large-v3-turbo'])).min(1).max(2)
      .refine(ids=>new Set(ids).size===ids.length).default(['sensevoice-local']),
    allowCloudAudio: z.literal(false).default(false),
  }).prefault({}),
  hybrid: z.strictObject({
    strategy: z.literal('cascade'),
    requiresExplicitCloudConsent: z.literal(true),
    streamProvider: label,
    finalProviders: z.array(label).min(1),
  }).optional(),
})

export const Config = z.strictObject({
  profile: z.literal('personal').default('personal'),
  locale: z.enum(['zh-CN', 'en']).default('zh-CN'),
  timezone: timezone.default('Asia/Shanghai'),
  mobile: z.strictObject({
    bind: z.literal('127.0.0.1').default('127.0.0.1'),
    gateway: z.strictObject({
      bind: z.ipv4(), port: positive.max(65535), origin: z.url(),
      certFile: z.string().min(1), keyFile: z.string().min(1),
    }).optional(),
    routePrefix: z.literal('/api/v1/weave').default('/api/v1/weave'),
    pairingTtlSeconds: positive.default(300),
    accessTtlSeconds: positive.default(900),
    refreshTtlDays: positive.default(30),
  }).prefault({}),
  models: z.strictObject({
    assistant: z.enum(['opencode-go/deepseek-v4.1-flash', 'host-local', 'disabled']).default('opencode-go/deepseek-v4.1-flash'),
    research: label.default('host-local'),
    correction: label.default('disabled'),
    memory: label.default('disabled'),
  }).prefault({}),
  budgets: z.strictObject({
    dailyCost: z.number().nonnegative().default(0),
    // The selected Go plan uses the owner's existing subscription. For metered
    // deployments require a configured upper bound before admitting a call.
    billing: z.enum(['subscription','metered']).default('subscription'),
    maxCallCost: z.number().positive().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).default('CNY'),
    dailyTokens: positive.default(50000),
    maxConcurrentRuns: positive.default(2),
    maxRunSeconds: positive.default(600),
    maxRetries: z.int().nonnegative().default(2),
  }).prefault({}),
  speech: z.strictObject({
    activeProfile: z.literal('private').default('private'),
    profiles: profiles.prefault({}),
    whisper: z.strictObject({
      modelFile:z.string().endsWith('.gguf').refine(isAbsolute),
      sha256:z.string().regex(/^[0-9a-f]{64}$/i),
      language:z.enum(['zh','auto']).default('zh'),
    }).optional(),
    vad: z.strictObject({ silenceMs: positive.default(700) }).prefault({}),
  }).refine(s=>!s.profiles.private.providers.includes('whisper-large-v3-turbo') || !!s.whisper,
    'Whisper requires a local model file and SHA-256').prefault({}),
  correction: z.strictObject({
    policy: z.literal('confirm_semantic_change').default('confirm_semantic_change'),
    contextTurns: z.int().nonnegative().default(0),
    retainOriginalAudio: z.literal(false).default(false),
    allowCloudText: z.literal(false).default(false),
    glossary: z.boolean().default(true),
    intentRewrite: z.literal(false).default(false),
  }).prefault({}),
  routines: z.strictObject({
    proactiveResearch: z.literal('read_only').default('read_only'),
    enableOnExplicitRequest: z.boolean().default(true),
    requireConfirmationForSuggestions: z.literal(true).default(true),
    requireConfirmationForTriggerChange: z.literal(true).default(true),
    missedRunPolicy: z.enum(['skip', 'latest']).default('skip'),
    destination: z.literal('private_inbox').default('private_inbox'),
    previewExternalWrites: z.literal(false).default(false),
    quietHours: z.tuple([wallTime, wallTime]).default(['22:00', '08:00']),
    dailySuggestionLimit: z.int().nonnegative().default(3),
  }).prefault({}),
  pushEndpoint: z.url().optional(),
  approvals: z.strictObject({
    bindToRevision: z.literal(true).default(true),
    externalActionDefault: z.literal('require_confirmation').default('require_confirmation'),
  }).prefault({}),
}).prefault({})

export type Config = z.output<typeof Config>
export const configSchema = () => z.toJSONSchema(Config, { io: 'input' })
