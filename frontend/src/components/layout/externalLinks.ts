/**
 * externalLinks.ts: every off-site link in the page chrome, in one place.
 *
 * The footer (Footer.tsx) reads from here, so when a destination changes,
 * this is the only file to edit. The User Guide is not a link: it is part of
 * the portal (components/guide/), opened from the header.
 *
 * Portal-specific destinations, set by the System Owner (2026-11-16):
 *  - Contact Us: an email address (mailto:), so the footer opens the user's
 *    email app rather than a new tab.
 *  - Feedback and the pilot survey: the portal's FormSG feedback form, through
 *    the go.gov.sg short link FEEDBACK_FORM_URL. The form behind it can change
 *    without a new release; the short link itself must stay claimed by PUB.
 *    (Checked 2026-11-16: redirects to form.gov.sg.)
 * These replaced the general PUB pages used as placeholders in 1.3.0.
 */

/** The portal's feedback form (FormSG), used by the footer and the survey prompt. */
export const FEEDBACK_FORM_URL = 'https://go.gov.sg/wise-feedback-form';

/** Where the footer's Contact Us link sends email. */
export const CONTACT_EMAIL = 'ow_zhao_hui@pub.gov.sg';

/**
 * The optional pilot survey offered when a user exports the JSON
 * (components/common/SurveyPrompt.tsx), and described in the User Guide.
 * null turns both off. Nothing from the drawing is added to this link: the
 * survey never receives the user's data.
 *
 * On since 1.5.0, pointing at the same feedback form as the footer.
 * Set it to null when the pilot ends.
 */
export const PILOT_SURVEY: { href: string } | null = { href: FEEDBACK_FORM_URL };

export interface FooterLink {
  label: string;
  href: string;
}

/**
 * Footer links in the DSS TL-4 order:
 *   Contact Us · Feedback · FAQ (if any) · Sitemap (if any) ·
 *   Report Vulnerability · Privacy Statement · Terms of Use
 * The service has no FAQ or sitemap, which TL-4 allows, so neither is listed.
 * The User Guide is opened from the header, so there is one place to look for it.
 */
export const FOOTER_LINKS: FooterLink[] = [
  { label: 'Contact Us', href: `mailto:${CONTACT_EMAIL}` },
  { label: 'Feedback', href: FEEDBACK_FORM_URL },
  { label: 'Report Vulnerability', href: 'https://go.gov.sg/report-vulnerability' },
  { label: 'Privacy Statement', href: 'https://www.pub.gov.sg/privacy-statement' },
  { label: 'Terms of Use', href: 'https://www.pub.gov.sg/termsofuse' },
];
