import type { Metadata } from 'next'
import LegalPage, { COMPANY, SUPPORT_EMAIL } from '@/components/LegalPage'

export const metadata: Metadata = { title: `Privacy Policy — ${COMPANY}` }

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="October 2026">
      <p>This policy explains what information {COMPANY} collects, how it is used and the choices you have.</p>
      <h2>Information we collect</h2>
      <ul>
        <li><strong>Account data</strong> — name, email address, password (stored hashed) and workspace details.</li>
        <li><strong>Customer communication data</strong> — messages, contacts and media that you and your customers exchange through connected channels (WhatsApp, Instagram, Messenger).</li>
        <li><strong>Usage data</strong> — log and audit information such as IP address, browser and actions taken in the workspace, used for security and support.</li>
        <li><strong>Billing data</strong> — handled by our payment processor (Stripe); we do not store card numbers.</li>
      </ul>
      <h2>How we use information</h2>
      <p>We use information to provide and secure the Service, deliver messages you send, provide support, process payments and comply with legal obligations. We do not sell personal data.</p>
      <h2>Processing on your behalf</h2>
      <p>For your customers&apos; data, your organisation is the controller and {COMPANY} acts as a processor. You are responsible for having a lawful basis and the necessary consents to message your customers.</p>
      <h2>Sub-processors</h2>
      <p>We share data with service providers only as needed to run the Service, such as Meta (message delivery), cloud hosting and storage providers, email delivery providers, Stripe (payments) and, if you enable AI features, OpenAI (to generate reply suggestions).</p>
      <h2>Retention</h2>
      <p>We keep workspace data while your account is active. When you delete contacts or close your workspace, related data is deleted from our systems within a reasonable period, except where retention is required by law.</p>
      <h2>Security</h2>
      <p>Access tokens for connected channels are encrypted at rest, passwords are hashed, traffic is encrypted in transit and access within a workspace is limited by role.</p>
      <h2>Your rights</h2>
      <p>Depending on where you live you may have the right to access, correct, export or delete your personal data, and to object to certain processing. Contact us to exercise these rights.</p>
      <h2>Contact</h2>
      <p>Privacy questions or requests: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </LegalPage>
  )
}
