// Shapes of the JSON the API returns. Dates arrive as ISO strings.
// Kept in step with api/prisma/schema.prisma and the `include`/`select` clauses in the services.

export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT'
export type MemberStatus = 'ACTIVE' | 'INVITED' | 'SUSPENDED'
export type Presence = 'ONLINE' | 'OFFLINE' | 'BUSY' | 'AWAY'
export type ConversationStatus = 'OPEN' | 'RESOLVED' | 'PENDING' | 'ARCHIVED'
export type MessageType =
  | 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' | 'STICKER' | 'LOCATION' | 'CONTACTS' | 'TEMPLATE' | 'INTERACTIVE' | 'UNSUPPORTED'
export type MessageStatus = 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED'
export type TemplateCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION'
export type TemplateStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAUSED' | 'DISABLED'
export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | 'FAILED'
export type LeadStatus = 'NEW' | 'QUALIFIED' | 'WON' | 'LOST' | 'NURTURING'
export type AccountStatus = 'PENDING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR'
export type Channel = 'WHATSAPP' | 'INSTAGRAM' | 'MESSENGER'
export type PlanName = 'STARTER' | 'GROWTH' | 'ENTERPRISE'

/** A JSON column: any value the API stored. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
export type JsonObject = { [key: string]: Json }

/** Query-string params passed straight through to list endpoints. */
export type QueryParams = Record<string, string | number | boolean | string[] | undefined>

export interface Paginated<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface UserSummary {
  id: string
  firstName: string
  lastName: string
  avatarUrl: string | null
}

export interface ContactSummary {
  id: string
  name: string | null
  company?: string | null
  email?: string | null
  phone: string | null
  lifecycleStage?: 'NEW_LEAD' | 'HOT_LEAD' | 'PAYMENT' | 'CUSTOMER'
}

// ── Organization & team ─────────────────────

export interface OrgSettings {
  maxAgents: number
  maxPhoneNumbers: number
  aiEnabled: boolean
  aiProvider: string | null
  webhookUrl: string | null
  webhookSecret: string | null
  hasWebhookSecret?: boolean
}

export interface CurrentPermissions {
  canViewCostPrice: boolean
  canViewProfitMargin: boolean
  canDeleteRecords: boolean
  maxDiscountPercent: number
  maxDiscountAmount: number | null
  approvalRequiredAbovePercent: number
  approverLevel: string
}

export interface Organization {
  id: string
  name: string
  slug: string
  logoUrl: string | null
  website: string | null
  timezone: string
  language: string
  currency: string
  tradeLicenseNumber?: string | null
  trn?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  vatRate?: number
  exchangeRateToAed?: number
  bankDetails?: string | null
  businessHours: BusinessHours | null
  settings: OrgSettings | null
  subscription: Subscription | null
  currentPermissions?: CurrentPermissions
  createdAt: string
}

export interface BusinessHours {
  enabled?: boolean
  timezone?: string
  days?: Record<string, Array<{ start: string; end: string }>>
  oooMessage?: string
}

export interface Member {
  id: string
  userId: string
  orgId: string
  role: Role
  status: MemberStatus
  inviteEmail: string | null
  inviteExpiresAt: string | null
  inviteExpired: boolean
  presence: Presence
  maxDiscountPercent?: number
  maxDiscountAmount?: number | null
  approvalRequiredAbovePercent?: number | null
  approverLevel?: string
  canViewCostPrice?: boolean | null
  canViewProfitMargin?: boolean | null
  canDeleteRecords?: boolean | null
  employeeCode?: string | null
  branch?: string | null
  createdAt: string
  user: UserSummary & { email: string; lastLoginAt: string | null }
}

export interface PermissionsMatrix {
  roles: Role[]
  roleLabels: Record<Role, string>
  rows: Array<{
    key: string
    label: string
    overridable: boolean
    roles: Record<Role, boolean>
  }>
  scopingNotes: string[]
}

export interface Label {
  id: string
  name: string
  color: string
  _count?: { conversations: number }
}

export interface ApiKey {
  id: string
  name: string
  keyPrefix: string
  lastUsedAt: string | null
  expiresAt: string | null
  isActive: boolean
  createdAt: string
}

export interface AuditLog {
  id: string
  action: string
  entity: string
  entityId: string | null
  changes: JsonObject | null
  ip: string | null
  createdAt: string
  user: (UserSummary & { email: string }) | null
}

export interface AssignmentRule {
  id: string
  name: string
  priority: number
  strategy: 'ROUND_ROBIN' | 'LEAST_OPEN' | 'SPECIFIC_USER'
  userId: string | null
  onlineOnly: boolean
  slaMinutes: number
  enabled: boolean
}

export interface SlaTransferLog {
  id: string
  conversationId: string
  fromAssigneeId: string
  toAssigneeId: string | null
  fromAssigneeName: string
  toAssigneeName: string | null
  reason: string
  slaMinutes: number
  dueAt: string
  transferredAt: string
  conversation?: { id: string; contact?: { id: string; name: string | null; phone: string | null } }
}

export interface ProductSpec {
  label: string
  value: string
}

export interface ProductItem {
  id: string
  sku: string
  name: string
  brand?: string | null
  category: string | null
  condition?: string
  description: string | null
  modelNumber?: string | null
  machineType?: string | null
  manufacturer?: string | null
  originCountry?: string | null
  powerRequirement?: string | null
  dimensions?: string | null
  weightKg?: number | null
  warranty?: string | null
  videoUrl?: string | null
  specs: ProductSpec[]
  imageUrls: string[]
  sellingPrice: number
  purchaseCost?: number | null
  profitMarginPercent?: number | null
  stockQuantity?: number
  minStock?: number
  isLowStock?: boolean
  stockAvailability?: string
  currency: string
  isActive: boolean
}

export interface QuotationTemplateConfig {
  id: string | null
  companyDisplayName: string
  tagline: string | null
  primaryColor: string
  accentColor: string
  logoUrl: string | null
  coverTitle: string
  coverSubtitle: string | null
  termsAndConditions: string
  backCoverTitle: string
  backCoverContact: string | null
  footerText: string | null
  currency?: string
  vatRate?: number
  trn?: string | null
  tradeLicenseNumber?: string | null
  bankDetails?: string | null
}

export interface QuotationAttachmentPage {
  id: string
  orgId: string
  title: string
  mimeType: string
  size: number
  sortOrder: number
  createdAt: string
}

export interface QuotationLineItem {
  productId?: string | null
  sku?: string | null
  name: string
  category?: string | null
  description?: string | null
  specs?: ProductSpec[]
  imageUrls?: string[]
  quantity: number
  unitPrice: number
  lineTotal: number
  vatRate?: number
  vatAmount?: number
  netAmount?: number
}

export interface QuotationRevisionItem {
  id: string
  revisionNumber: number
  subtotal: number
  discountPercent: number
  discountAmount: number
  totalExclVat?: number
  vatAmount?: number
  total: number
  totalCost?: number | null
  profitMargin?: number | null
  notes: string | null
  createdAt: string
}

export type QuotationStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SENT' | 'ACCEPTED' | 'DECLINED'

export interface QuotationRecord {
  id: string
  quoteNumber: string
  contactId: string | null
  customerCompany?: string | null
  customerTrn?: string | null
  customerAddress?: string | null
  paymentTerms?: string | null
  leadId: string | null
  conversationId: string | null
  createdById: string
  status: QuotationStatus
  currency: string
  subtotal: number
  discountPercent: number
  discountAmount: number
  totalExclVat?: number
  vatAmount?: number
  total: number
  totalCost?: number | null
  profitMargin?: number | null
  marginPercent?: number | null
  requestedDiscountPercent?: number | null
  approvedDiscountPercent?: number | null
  approvalNote?: string | null
  acceptedAt?: string | null
  declinedAt?: string | null
  declineReason?: string | null
  validUntil: string | null
  notes: string | null
  currentRevision: number
  publicToken?: string | null
  publicViewedAt?: string | null
  publicViewCount?: number
  signedByName?: string | null
  signedPoNumber?: string | null
  signedAt?: string | null
  revisionRequestNote?: string | null
  followUpCount?: number
  items: QuotationLineItem[]
  attachmentPageIds?: string[]
  sentAt: string | null
  createdAt: string
  updatedAt: string
  org?: { id: string; name: string; slug: string } | null
  contact?: { id: string; name: string | null; company?: string | null; phone: string | null; email: string | null; trn?: string | null; address?: string | null } | null
  createdBy?: { id: string; firstName: string; lastName: string } | null
  revisions?: QuotationRevisionItem[]
}

// ── Channels ────────────────────────────────

export interface WhatsappAccount {
  id: string
  phoneNumber: string
  displayName: string | null
  status: AccountStatus
  phoneNumberId: string
  wabaId: string
  qualityRating: string | null
  messagingLimit: string | null
  createdAt: string
}

export interface MetaPage {
  id: string
  pageId: string
  pageName: string | null
  instagramBusinessAccountId: string | null
  instagramUsername: string | null
  status: AccountStatus
  createdAt: string
}

export interface WhatsappSetupInfo {
  provider: 'mock' | 'meta'
  webhookUrl: string
  verifyToken: string
  subscribeFields: string[]
}

export interface Integration {
  id: string
  type: string
  name: string
  config: JsonObject
  isActive: boolean
  ingestUrl?: string
  createdAt: string
}

// ── Contacts ────────────────────────────────

export interface ContactIdentity {
  channel: Channel
  externalId: string
  displayName?: string | null
  username: string | null
}

export interface Contact {
  id: string
  phone: string | null
  name: string | null
  company?: string | null
  email: string | null
  avatarUrl: string | null
  city: string | null
  country: string | null
  trn?: string | null
  address?: string | null
  website?: string | null
  industry?: string | null
  customerType?: string
  customerCategory?: string | null
  creditTerms?: string | null
  paymentTerms?: string | null
  notes: string | null
  lifecycleStage?: 'NEW_LEAD' | 'HOT_LEAD' | 'PAYMENT' | 'CUSTOMER'
  tags: string[]
  subscribed: boolean
  lastSeenAt: string | null
  createdAt: string
  identities?: ContactIdentity[]
}

export interface ContactDetail extends Contact {
  conversations: Conversation[]
  leads: Lead[]
}

export interface TagCount {
  tag: string
  count: number
}

export interface ImportResult {
  message: string
  invalid: number
  queued?: boolean
  created?: number
  updated?: number
  skipped?: number
}

// ── Conversations & messages ────────────────

export interface ConversationLabel {
  conversationId: string
  labelId: string
  label: Label
}

export interface Conversation {
  id: string
  contactId: string
  assigneeId: string | null
  status: ConversationStatus
  unreadCount: number
  isPinned: boolean
  snoozedUntil?: string | null
  lastMessageAt: string | null
  lastMessageText: string | null
  lastInboundAt: string | null
  channel: string
  createdAt: string
  // The list endpoint selects these fields; the detail endpoint returns the whole contact
  contact?: Pick<Contact, 'id' | 'name' | 'phone' | 'email' | 'avatarUrl' | 'tags' | 'subscribed'> &
    Partial<Pick<Contact, 'city' | 'country' | 'company' | 'lifecycleStage'>> & { identities?: ContactIdentity[] }
  assignee?: UserSummary | null
  labels?: ConversationLabel[]
  wabaAccount?: { id: string; phoneNumber: string; displayName: string | null } | null
  metaPageAccount?: Pick<MetaPage, 'id' | 'pageId' | 'pageName' | 'instagramUsername' | 'instagramBusinessAccountId'> | null
}

export interface ConversationPage extends Paginated<Conversation> {
  unreadTotal: number
}

export interface Message {
  id: string
  conversationId: string
  senderId: string | null
  direction: 'INBOUND' | 'OUTBOUND'
  type: MessageType
  status: MessageStatus
  body: string | null
  mediaUrl: string | null
  mediaCaption: string | null
  mediaMimeType: string | null
  metadata: JsonObject | null
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
  sender?: UserSummary | null
}

export interface MessagePage extends Paginated<Message> {
  hasMore: boolean
}

export interface Note {
  id: string
  conversationId: string
  body: string
  createdAt: string
  author?: UserSummary | null
}

export interface Notification {
  id: string
  type: string
  title: string
  body: string | null
  data: JsonObject | null
  isRead: boolean
  createdAt: string
}

export interface NotificationPage extends Paginated<Notification> {
  unread: number
}

// ── Templates & campaigns ───────────────────

export interface TemplateButton {
  type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER'
  text: string
  url?: string
  phone_number?: string
}

export interface TemplateComponent {
  type: string
  format?: string
  text?: string
  buttons?: TemplateButton[]
  example?: { body_text?: string[][] }
}

export interface Template {
  id: string
  name: string
  category: TemplateCategory
  language: string
  status: TemplateStatus
  metaTemplateId: string | null
  components: TemplateComponent[]
  rejectionReason: string | null
  createdAt: string
  updatedAt: string
}

export interface CampaignTotals {
  sentCount: number | null
  deliveredCount: number | null
  readCount: number | null
  repliedCount: number | null
  failedCount: number | null
}

export interface Campaign {
  id: string
  name: string
  templateId: string | null
  status: CampaignStatus
  scheduledAt: string | null
  startedAt: string | null
  completedAt: string | null
  totalCount: number
  sentCount: number
  deliveredCount: number
  readCount: number
  failedCount: number
  repliedCount: number
  variables: Json
  createdAt: string
  template?: Pick<Template, 'id' | 'name' | 'status'> | null
}

export interface CampaignPage extends Paginated<Campaign> {
  totals: CampaignTotals
}

export interface CampaignStats {
  campaign: Campaign
  byStatus: Array<{ status: MessageStatus; _count: { status: number } }>
  replied: number
  failures: Array<{ errorCode: string | null; _count: { errorCode: number } }>
}

export interface CampaignRecipient {
  id: string
  contactId: string
  status: MessageStatus
  sentAt: string | null
  deliveredAt: string | null
  readAt: string | null
  failedAt: string | null
  repliedAt: string | null
  errorCode: string | null
  contact: ContactSummary
}

// ── CRM ─────────────────────────────────────

export interface Lead {
  id: string
  contactId: string | null
  title: string
  status: LeadStatus
  value: number | null
  notes: string | null
  assigneeId: string | null
  createdAt: string
  contact?: ContactSummary | null
  _count?: { deals: number; tasks: number }
}

export interface Deal {
  id: string
  leadId: string | null
  title: string
  value: number | null
  stage: string
  lostReason?: string | null
  closedAt: string | null
  updatedAt: string
  lead?: { id: string; title: string; contact: ContactSummary | null } | null
}

export interface DealPage extends Paginated<Deal> {
  stageTotals: Array<{ stage: string; count: number; value: number }>
}

export interface Task {
  id: string
  leadId: string | null
  contactId?: string | null
  quotationId?: string | null
  assigneeId: string | null
  title: string
  taskType?: string
  priority?: string
  status?: string
  isOverdue?: boolean
  description?: string | null
  dueAt: string | null
  reminderAt?: string | null
  isDone: boolean
  completionNotes?: string | null
  createdAt: string
  lead?: { id: string; title: string } | null
  contact?: { id: string; name: string | null; company?: string | null; phone: string | null } | null
  quotation?: { id: string; quoteNumber: string; total: number; currency: string } | null
  assignee?: { id: string; name: string; email: string } | null
}

export interface ExecutiveSummary {
  scope: 'current' | 'all'
  canUseAllCompanies: boolean
  currency: string
  acceptedSales: number
  acceptedCount: number
  totalQuotationValue: number
  totalQuotationCount: number
  openQuotations: number
  pendingApprovals: number
  conversionRate: number
  avgDealValue?: number
  statusBreakdown?: {
    draft: number
    sent: number
    accepted: number
    pending: number
    declined: number
    draftPct: number
    sentPct: number
    acceptedPct: number
  }
  recentActivity?: Array<{
    id: string
    action: string
    entity: string
    actor: string
    createdAt: string
  }>
  profitOnAccepted?: number
  canViewProfit: boolean
  totalLeads: number
  openTasks: number
  overdueTasks: number
  slaTransfers: number
  monthlyAcceptedSales: Array<{ key: string; label: string; amount: number; count: number }>
  companies: Array<{
    id: string
    name: string
    currency: string
    exchangeRateToAed: number
    acceptedSales: number
    acceptedCount: number
    quotationValue: number
    quotationCount: number
    profitOnAccepted?: number
  }>
}

// ── Chatbot, automation, sequences ──────────

export type FlowTriggerType = 'keyword' | 'exact' | 'all' | 'manual'
export type FlowEdge = { id: string; source: string; target: string; sourceHandle?: string; label?: string }
export type MenuOption = { label: string; keywords?: string; next?: string }
export type FlowNode = {
  id: string
  type: 'start' | 'text' | 'menu' | 'question' | 'condition' | 'handover' | 'subflow'
  next?: string | null
  position?: { x: number; y: number }
  data?: {
    text?: string; next?: string; options?: MenuOption[]; fallbackText?: string; keyword?: string; yesNodeId?: string; noNodeId?: string
    answerType?: 'text' | 'email' | 'phone' | 'number' | 'date'; variableName?: string; contactField?: 'name' | 'email' | 'city' | 'country'
    min?: number; max?: number; maxLength?: number; maxAttempts?: number; timeoutMinutes?: number
    successNodeId?: string; failureNodeId?: string; timeoutNodeId?: string
    flowId?: string; versionId?: string; variablePrefix?: string
  }
}

export interface ChatbotFlow {
  id: string
  name: string
  description: string | null
  isPublished: boolean
  priority: number
  draftRevision: number
  hasDraft: boolean
  publishedVersionId: string | null
  publishedVersion: number
  triggerType: FlowTriggerType
  triggerValue: string | null
  nodes: FlowNode[]
  edges: FlowEdge[]
  updatedAt: string
}

export interface BotState {
  flowId: string
  draftRevision?: number
  versionId?: string
  nodeId: string
  at: string
  retries?: number
  variables?: Record<string, string | number>
  expiresAt?: string
}

export interface ChatbotTestResult {
  responses: string[]
  handover: boolean
  state: BotState | null
  variables: Record<string, string | number>
  trace: Array<{ nodeId: string; outcome: string; label?: string; callNodeId?: string }>
  definition: { source: 'draft' | 'version'; id?: string; number?: number; revision?: number }
}

export type ConfigValue = string | number | boolean | string[] | undefined
export type Config = Record<string, ConfigValue>

export interface AutomationTrigger {
  id: string
  type: string
  config: Config
}

export interface AutomationAction {
  id: string
  type: string
  config: Config
  delayMinutes: number
  sortOrder: number
}

export interface Automation {
  id: string
  name: string
  description: string | null
  isActive: boolean
  priority: number
  draftRevision: number
  hasDraft: boolean
  publishedVersionId: string | null
  publishedVersion: number
  conditions: { mode: 'all' | 'any'; rules: Array<{ field: string; operator: string; value?: string | number | boolean }> }
  cooldownMinutes: number
  recheckConditions: boolean
  updatedAt: string
  triggers: AutomationTrigger[]
  actions: AutomationAction[]
}

export interface SequenceStep {
  id: string
  sortOrder: number
  delayHours: number
  templateId: string | null
  bodyText: string | null
  template?: Pick<Template, 'id' | 'name' | 'status'> | null
}

export interface Sequence {
  id: string
  name: string
  description: string | null
  isActive: boolean
  stopOnReply: boolean
  updatedAt: string
  steps: SequenceStep[]
  _count: { enrollments: number }
  /** Enrollments by status; statuses with none are missing */
  enrollmentStats?: Partial<Record<'ACTIVE' | 'COMPLETED' | 'STOPPED' | 'PAUSED', number>>
}

// ── Analytics & billing ─────────────────────

export interface DailyMessages {
  date: string
  day: string
  sent: number
  received: number
}

export interface TopAgent extends Omit<Member, 'user' | 'inviteExpired'> {
  user: UserSummary & { email: string }
  messagesSent: number
  resolved: number
}

export interface DashboardAnalytics {
  range: string
  timezone: string
  kpis: {
    openConversations: number
    unassignedOpen: number
    newConversations: number
    resolvedConversations: number
    messagesSent: number
    messagesReceived: number
    newContacts: number
    contactsTotal: number
    campaignsRunning: number
    avgFirstResponseMinutes: number | null
  }
  campaigns: CampaignTotals & { count: number }
  channels: Array<{ channel: string; count: number }>
  dailyMessages: DailyMessages[]
  topAgents: TopAgent[]
}

export interface CampaignStatusStats {
  status: CampaignStatus
  _count: { status: number }
  _sum: CampaignTotals
}

export interface ConversationStatusStats {
  status: ConversationStatus
  _count: { status: number }
}

export interface Plan {
  id: PlanName
  name: string
  price: number
  maxAgents: number
  maxPhoneNumbers: number
  aiEnabled: boolean
  features: string[]
  available: boolean
}

export interface Invoice {
  id: string
  amount: number
  currency: string
  status: string
  pdfUrl: string | null
  dueAt: string | null
  paidAt: string | null
  createdAt: string
}

export interface Subscription {
  id: string
  plan: PlanName
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'INCOMPLETE'
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  cancelledAt: string | null
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  invoices?: Invoice[]
}

export interface SubscriptionInfo {
  subscription: Subscription | null
  plan: Omit<Plan, 'available'>
  billingEnabled: boolean
  trialDaysLeft: number | null
  usage: {
    members: { used: number; limit: number }
    phoneNumbers: { used: number; limit: number }
  }
}
