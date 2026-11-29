import type { Metadata } from 'next'
import LegalPage, { COMPANY, SUPPORT_EMAIL } from '@/components/LegalPage'

export const metadata: Metadata = { title: `Terms of Service — ${COMPANY}` }

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="October 2026">
      <p>
        These Terms govern your use of {COMPANY} (the &quot;Service&quot;). By creating an account or using the Service you agree to
        these Terms on behalf of yourself and the organisation you represent.
      </p>
      <h2>1. Your account</h2>
      <p>You are responsible for keeping your login credentials secure and for all activity in your workspace. You must provide accurate information and be at least 18 years old.</p>
      <h2>2. Acceptable use</h2>
      <p>
        You must comply with the WhatsApp Business Messaging Policy, Meta Platform Terms and all applicable laws, including consent and
        anti-spam rules. You may only message people who have opted in to receive messages from you, and you must honour opt-out
        requests (for example replies such as &quot;STOP&quot;). You may not use the Service to send unlawful, misleading, harassing or
        unsolicited content.
      </p>
      <h2>3. Third-party platforms</h2>
      <p>The Service connects to platforms operated by third parties such as Meta (WhatsApp, Instagram, Messenger) and Stripe. Your use of those platforms is also subject to their terms, and their availability is outside our control. Messaging fees charged by Meta are your responsibility.</p>
      <h2>4. Subscriptions and billing</h2>
      <p>Paid plans renew automatically until cancelled. You can cancel at any time from the Billing page; access continues until the end of the paid period. Fees are non-refundable except where required by law.</p>
      <h2>5. Your data</h2>
      <p>You retain ownership of the data you upload or receive through the Service. We process it on your behalf as described in our Privacy Policy. You can export your contacts at any time.</p>
      <h2>6. Availability</h2>
      <p>We work to keep the Service available and secure but do not guarantee uninterrupted operation. We may suspend accounts that violate these Terms or put the Service or others at risk.</p>
      <h2>7. Liability</h2>
      <p>To the maximum extent permitted by law, the Service is provided &quot;as is&quot; and our total liability is limited to the fees you paid in the 12 months before the claim.</p>
      <h2>8. Changes</h2>
      <p>We may update these Terms. We will notify workspace owners of material changes before they take effect.</p>
      <h2>Contact</h2>
      <p>Questions about these Terms: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </LegalPage>
  )
}
