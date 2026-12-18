export interface AutomationPlaybook {
  id: string
  name: string
  category: 'Sales & Quotations' | 'Finance & AR' | 'Operations & Service' | 'HR & Compliance' | 'WhatsApp & Leads'
  description: string
  badge: string
  triggers: Array<{ type: string; config: Record<string, any> }>
  conditions: { mode: 'all' | 'any'; rules: Array<{ field: string; operator: string; value?: any }> }
  actions: Array<{ type: string; config: Record<string, any>; delayMinutes: number }>
  cooldownMinutes: number
  priority: number
}

export const CRM_TRIGGER_TYPES = [
  'QUOTATION_CREATED',
  'QUOTATION_STATUS_CHANGED',
  'QUOTATION_STALE',
  'INVOICE_OVERDUE',
  'INVOICE_PAID',
  'PDC_MATURING_SOON',
  'DELIVERY_POD_SIGNED',
  'LOW_STOCK_ALERT',
  'SERVICE_TICKET_CREATED',
  'DEAL_STALE',
  'DOCUMENT_EXPIRING',
] as const

export const CRM_ACTION_TYPES = [
  'NOTIFY_TEAM',
  'CREATE_DEAL',
  'REMOVE_TAG',
  'UPDATE_CONTACT',
  'CREATE_SERVICE_TICKET',
  'ADD_INTERNAL_COMMENT',
] as const

export const AUTOMATION_PLAYBOOKS: AutomationPlaybook[] = [
  {
    id: 'vip-quotation-ceo-alert',
    name: 'VIP Quotation Alert (> AED 50,000)',
    category: 'Sales & Quotations',
    badge: 'High-Value Sales',
    description: 'Instantly alerts the CEO/Owner and creates a priority follow-up task whenever a quotation above AED 50,000 is created.',
    triggers: [{ type: 'QUOTATION_CREATED', config: { minAmount: 50000 } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'OWNERS',
          title: 'VIP Quotation {{event.reference}} ({{event.currency}} {{event.amount}})',
          text: 'High-value quotation issued for {{contact.name}}. Review margin and follow up.',
          link: '/quotations',
        },
      },
      {
        type: 'CREATE_TASK',
        delayMinutes: 0,
        config: { title: 'VIP Quote Review: {{event.reference}} — {{contact.name}}', dueInHours: 4 },
      },
    ],
    cooldownMinutes: 60,
    priority: 80,
  },
  {
    id: 'quote-accepted-won-deal',
    name: 'Quotation Accepted → Won Deal & Client Tag',
    category: 'Sales & Quotations',
    badge: 'Auto-Pipeline',
    description: 'When a customer accepts a quotation, automatically tags them as Client, creates a Won CRM deal, and alerts Management.',
    triggers: [{ type: 'QUOTATION_STATUS_CHANGED', config: { status: 'ACCEPTED' } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'ADD_TAG', delayMinutes: 0, config: { tag: 'Client' } },
      { type: 'CREATE_DEAL', delayMinutes: 0, config: { title: 'Accepted Quote {{event.reference}} — {{contact.name}}', stage: 'won' } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Quotation Accepted: {{event.reference}}',
          text: '{{contact.name}} accepted quotation {{event.reference}} ({{event.currency}} {{event.amount}}). Ready for Sales Order.',
          link: '/quotations?tab=orders',
        },
      },
    ],
    cooldownMinutes: 15,
    priority: 75,
  },
  {
    id: 'quote-stale-3d-followup',
    name: '3-Day Unanswered Quotation Follow-Up',
    category: 'Sales & Quotations',
    badge: 'Scheduled Daily',
    description: 'Automatically catches sent quotations sitting unanswered for 3+ days and creates a follow-up task with manager visibility.',
    triggers: [{ type: 'QUOTATION_STALE', config: { days: 3 } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'Follow up on Quotation {{event.reference}} ({{event.daysOverdue}}d pending)', dueInHours: 12 } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Stale Quotation Follow-Up: {{event.reference}}',
          text: 'Quotation {{event.reference}} ({{event.currency}} {{event.amount}}) has been pending for {{event.daysOverdue}} days.',
          link: '/quotations',
        },
      },
    ],
    cooldownMinutes: 1440,
    priority: 60,
  },
  {
    id: 'invoice-overdue-7d',
    name: 'Overdue Tax Invoice AR Escalation (7 Days)',
    category: 'Finance & AR',
    badge: 'AR Collection',
    description: 'Flags customers with invoices overdue 7+ days, adds an Overdue AR tag, creates a collection call task, and alerts Accounts/Managers.',
    triggers: [{ type: 'INVOICE_OVERDUE', config: { days: 7 } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'ADD_TAG', delayMinutes: 0, config: { tag: 'Overdue AR' } },
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'AR Collection Call: {{event.reference}} ({{event.currency}} {{event.amount}})', dueInHours: 8 } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Overdue Invoice: {{event.reference}} ({{event.daysOverdue}}d)',
          text: 'Outstanding balance {{event.currency}} {{event.amount}} requires accounts follow-up.',
          link: '/quotations?tab=invoices',
        },
      },
    ],
    cooldownMinutes: 1440,
    priority: 85,
  },
  {
    id: 'invoice-paid-cleanup',
    name: 'Invoice Paid → Clear Overdue Tag & Notify Accounts',
    category: 'Finance & AR',
    badge: 'Auto-Reconcile',
    description: 'The moment a commercial tax invoice is settled in full, removes the Overdue AR tag, marks Paid Client, and notifies management.',
    triggers: [{ type: 'INVOICE_PAID', config: {} }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'REMOVE_TAG', delayMinutes: 0, config: { tag: 'Overdue AR' } },
      { type: 'ADD_TAG', delayMinutes: 0, config: { tag: 'Paid Client' } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Invoice Settled: {{event.reference}}',
          text: 'Full payment received ({{event.currency}} {{event.amount}}). AR status cleared.',
          link: '/quotations?tab=invoices',
        },
      },
    ],
    cooldownMinutes: 15,
    priority: 70,
  },
  {
    id: 'pdc-maturing-3d',
    name: 'PDC Cheque 3-Day Bank Deposit Reminder',
    category: 'Finance & AR',
    badge: 'UAE Cashflow',
    description: 'Automatically scans holding Post-Dated Cheques maturing within 3 days and creates bank deposit reminder tasks.',
    triggers: [{ type: 'PDC_MATURING_SOON', config: { days: 3 } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'Deposit PDC Cheque {{event.reference}} ({{event.currency}} {{event.amount}})', dueInHours: 12 } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'PDC Maturing Soon: {{event.reference}}',
          text: 'Cheque {{event.reference}} for {{event.currency}} {{event.amount}} matures in {{event.daysOverdue}} day(s). Prepare bank deposit.',
          link: '/quotations?tab=finance&sub=pdc',
        },
      },
    ],
    cooldownMinutes: 1440,
    priority: 85,
  },
  {
    id: 'pod-signed-commissioning',
    name: 'Delivery POD Signed → Auto-Create REMACH Commissioning Ticket',
    category: 'Operations & Service',
    badge: 'Machinery Handover',
    description: 'When a customer signs the mobile Proof-of-Delivery, automatically creates an Installation/Commissioning ticket for REMACH technicians.',
    triggers: [{ type: 'DELIVERY_POD_SIGNED', config: {} }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      {
        type: 'CREATE_SERVICE_TICKET',
        delayMinutes: 0,
        config: {
          ticketType: 'COMMISSIONING',
          priority: 'HIGH',
          title: 'Machine Commissioning — Delivery {{event.reference}}',
          description: 'Auto-created upon customer mobile POD signature for {{event.reference}}.',
        },
      },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Delivery Signed & Commissioning Ticket Created',
          text: 'POD signed for {{event.reference}}. REMACH installation ticket opened automatically.',
          link: '/service',
        },
      },
    ],
    cooldownMinutes: 30,
    priority: 80,
  },
  {
    id: 'urgent-ticket-sla',
    name: 'Urgent Machine Breakdown SLA Escalation',
    category: 'Operations & Service',
    badge: '2-Hour SLA',
    description: 'Immediately escalates any URGENT service breakdown ticket to Management with a 2-hour response SLA task.',
    triggers: [{ type: 'SERVICE_TICKET_CREATED', config: { priority: 'URGENT' } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'URGENT Breakdown: {{event.reference}}',
          text: '{{event.entityTitle}} reported urgent breakdown. Dispatch technician within 2 hours.',
          link: '/service',
        },
      },
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'URGENT SLA Dispatch: {{event.reference}} — {{event.entityTitle}}', dueInHours: 2 } },
    ],
    cooldownMinutes: 15,
    priority: 95,
  },
  {
    id: 'deal-stale-5d',
    name: 'Stale Pipeline Deal Wake-Up (5 Days Idle)',
    category: 'Sales & Quotations',
    badge: 'Pipeline Hygiene',
    description: 'Prevents deals from going cold by alerting sales managers and scheduling a call task whenever an open deal sits idle for 5+ days.',
    triggers: [{ type: 'DEAL_STALE', config: { days: 5 } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'Re-engage Stale Deal: {{event.entityTitle}} ({{event.daysOverdue}}d idle)', dueInHours: 16 } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Stale Deal Alert: {{event.entityTitle}}',
          text: 'Deal has been stuck in stage {{event.status}} for {{event.daysOverdue}} days.',
          link: '/crm',
        },
      },
    ],
    cooldownMinutes: 1440,
    priority: 55,
  },
  {
    id: 'low-stock-procurement',
    name: 'Warehouse Low Stock → Procurement Reorder Task',
    category: 'Operations & Service',
    badge: 'Inventory Control',
    description: 'Daily stock scan that triggers a procurement restock task and manager alert whenever a warehouse SKU hits its reorder threshold.',
    triggers: [{ type: 'LOW_STOCK_ALERT', config: {} }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'Restock Low Inventory: {{event.entityTitle}} ({{event.reference}})', dueInHours: 24 } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Low Stock Alert: {{event.entityTitle}}',
          text: 'Available stock dropped to {{event.amount}} unit(s) at {{event.reference}}. Raise a Purchase Order.',
          link: '/quotations?tab=procurement',
        },
      },
    ],
    cooldownMinutes: 1440,
    priority: 75,
  },
  {
    id: 'doc-expiring-30d',
    name: 'Visa, Emirates ID & PRO License 30-Day Renewal',
    category: 'HR & Compliance',
    badge: 'UAE Compliance',
    description: 'Daily compliance sweep creating PRO renewal tasks and alerts 30 days before employee visas, EIDs, Trade Licenses, or Ejari expire.',
    triggers: [{ type: 'DOCUMENT_EXPIRING', config: { days: 30 } }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'Renew Expiring Document: {{event.entityTitle}} ({{event.daysOverdue}}d left)', dueInHours: 48 } },
      {
        type: 'NOTIFY_TEAM',
        delayMinutes: 0,
        config: {
          audience: 'MANAGERS',
          title: 'Compliance Renewal Due: {{event.entityTitle}}',
          text: '{{event.reference}} expires in {{event.daysOverdue}} day(s). Initiate PRO renewal to avoid UAE fines.',
          link: '/hr?tab=parity&sub=pro-vault',
        },
      },
    ],
    cooldownMinutes: 1440,
    priority: 80,
  },
  {
    id: 'after-hours-whatsapp',
    name: 'After-Hours WhatsApp Auto-Reply & Morning Task',
    category: 'WhatsApp & Leads',
    badge: '24/7 Response',
    description: 'Replies instantly to customers messaging outside business hours and schedules a morning callback task for your sales team.',
    triggers: [{ type: 'OUTSIDE_BUSINESS_HOURS', config: {} }],
    conditions: { mode: 'all', rules: [] },
    actions: [
      {
        type: 'SEND_TEXT',
        delayMinutes: 0,
        config: {
          text: 'Thank you for contacting MYAN Group! Our showroom & sales desk is currently closed. Your inquiry has been logged and a specialist will respond first thing next business morning.',
        },
      },
      { type: 'CREATE_TASK', delayMinutes: 0, config: { title: 'Morning callback for after-hours inquiry — {{contact.name}}', dueInHours: 12 } },
    ],
    cooldownMinutes: 360,
    priority: 65,
  },
]

export function matchesCrmTrigger(trigger: { type: string; config?: Record<string, any> }, event: Record<string, any>): boolean {
  const cfg = trigger.config || {}
  if (trigger.type !== event.type) return false

  switch (trigger.type) {
    case 'QUOTATION_CREATED': {
      const minAmt = Number(cfg.minAmount ?? 0)
      if (Number.isFinite(minAmt) && minAmt > 0 && Number(event.amount || 0) < minAmt) return false
      return true
    }
    case 'QUOTATION_STATUS_CHANGED': {
      if (cfg.status && String(cfg.status).toUpperCase() !== String(event.status || '').toUpperCase()) return false
      const minAmt = Number(cfg.minAmount ?? 0)
      if (Number.isFinite(minAmt) && minAmt > 0 && Number(event.amount || 0) < minAmt) return false
      return true
    }
    case 'QUOTATION_STALE':
    case 'INVOICE_OVERDUE':
    case 'DEAL_STALE': {
      const minDays = Math.max(1, Number(cfg.days ?? 3) || 1)
      return Number(event.daysOverdue ?? 0) >= minDays
    }
    case 'PDC_MATURING_SOON':
    case 'DOCUMENT_EXPIRING': {
      const maxDays = Math.max(1, Number(cfg.days ?? 30) || 1)
      const remaining = Number(event.daysOverdue ?? 9999)
      return remaining <= maxDays
    }
    case 'SERVICE_TICKET_CREATED': {
      if (cfg.priority && String(cfg.priority).toUpperCase() !== String(event.priority || '').toUpperCase()) return false
      if (cfg.ticketType && String(cfg.ticketType).toUpperCase() !== String(event.ticketType || '').toUpperCase()) return false
      return true
    }
    case 'INVOICE_PAID':
    case 'DELIVERY_POD_SIGNED':
    case 'LOW_STOCK_ALERT':
      return true
    default:
      return false
  }
}
