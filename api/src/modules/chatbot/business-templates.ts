import { GuidedNode } from './guided-flow'

const question = (id: string, text: string, answerType: 'text' | 'email' | 'date' | 'number', next: string, extra = {}): GuidedNode => ({
  id, type: 'question', data: { text, answerType, variableName: id, successNodeId: next, failureNodeId: 'agent', timeoutNodeId: '__end', maxAttempts: 3, timeoutMinutes: 30, ...extra },
})
const agent: GuidedNode = { id: 'agent', type: 'handover', data: { text: 'Thanks. A member of our team will follow up with you.' } }
const template = (id: string, name: string, description: string, notes: string, keywords: string, nodes: GuidedNode[]) => ({
  id, name, description, notes,
  definition: { name, description, triggerType: id === 'contact-details' ? 'manual' : 'keyword', triggerValue: keywords, priority: 100, nodes: nodes.map((n, i) => ({ ...n, position: { x: 80 + (i % 3) * 300, y: 70 + Math.floor(i / 3) * 220 } })), edges: [] },
})

/** Built-in deterministic starting points. Instantiation always creates an unpublished, editable draft. */
export const businessTemplates = [
  template('lead-intake', 'Lead intake', 'Collect a name, email and enquiry before handing over.', 'Review the wording, contact-field updates and trigger keywords before publishing.', 'quote, enquiry', [
    { id: 'start', type: 'start', data: { next: 'name' } },
    question('name', 'What is your name?', 'text', 'email', { contactField: 'name', maxLength: 120 }),
    question('email', 'What email should our team use?', 'email', 'enquiry', { contactField: 'email' }),
    question('enquiry', 'What would you like help with?', 'text', 'summary', { maxLength: 800 }),
    { id: 'summary', type: 'text', data: { text: 'Thank you, {{answers.name}}. We have your enquiry and will use {{answers.email}} to follow up.', next: 'agent' } }, agent,
  ]),
  template('support-triage', 'Support triage', 'Route order questions and technical issues to the team.', 'This collects context for agents. It does not issue refunds or change orders.', 'support, help', [
    { id: 'start', type: 'start', data: { next: 'topic' } },
    { id: 'topic', type: 'menu', data: { text: 'What do you need help with?', variableName: 'topic', options: [{ label: 'An order', keywords: 'order, delivery', next: 'order' }, { label: 'A technical issue', keywords: 'technical, problem', next: 'issue' }, { label: 'Talk to a person', keywords: 'agent, person', next: 'agent' }], failureNodeId: 'agent', timeoutNodeId: '__end' } },
    question('order', 'What is your order reference?', 'text', 'agent', { maxLength: 100 }),
    question('issue', 'Please describe the technical issue.', 'text', 'agent', { maxLength: 800 }), agent,
  ]),
  template('appointment-request', 'Appointment request', 'Collect a preferred date and contact email for an agent to confirm.', 'Requests are not confirmed bookings. Connect a booking service separately before promising availability.', 'appointment, booking', [
    { id: 'start', type: 'start', data: { next: 'date' } },
    question('date', 'What date would you prefer? Use YYYY-MM-DD.', 'date', 'guests'),
    question('guests', 'How many people will attend? Enter a number from 1 to 20.', 'number', 'email', { min: 1, max: 20 }),
    question('email', 'What is your email address?', 'email', 'summary', { contactField: 'email' }),
    { id: 'summary', type: 'text', data: { text: 'Your request for {{answers.date}} for {{answers.guests}} people is recorded. Our team will confirm availability; this is not a confirmed booking.', next: 'agent' } }, agent,
  ]),
  template('contact-details', 'Contact details', 'A reusable name and email collection flow.', 'Starts only when called by another flow. Success returns name and email answers to the caller; exhausted attempts and timeouts hand over.', '', [
    { id: 'start', type: 'start', data: { next: 'name' } },
    question('name', 'What is your name?', 'text', 'email', { contactField: 'name', timeoutNodeId: 'agent', maxLength: 120 }),
    question('email', 'What is your email address?', 'email', '__end', { contactField: 'email', timeoutNodeId: 'agent' }), agent,
  ]),
]
