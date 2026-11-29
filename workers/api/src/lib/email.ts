/**
 * Email delivery is configuration (docs/phase2-decisions.md D2).
 * Beta default 'manual_link': nothing is sent; the admin UI gets a link + a pre-filled Gmail draft
 * that the platform owner sends personally. Providers plug in later behind EmailProvider.
 */
import type { BrandConfig } from '@robonexa/shared';

export interface ManualDelivery {
  mode: 'manual_link';
  to: string;
  subject: string;
  body: string;
  link: string;
  /** Opens a compose window in the owner's own Gmail; nothing is sent automatically. */
  gmailComposeUrl: string;
  mailtoUrl: string;
}

export interface EmailProvider {
  readonly mode: string;
  sendTransactional(template: EmailTemplate, to: string, vars: Record<string, string>): Promise<void>;
}
export type EmailTemplate = 'platform_invite' | 'team_invite' | 'password_recovery';

export class NoopEmailProvider implements EmailProvider {
  readonly mode = 'manual_link';
  async sendTransactional(): Promise<void> {
    /* intentionally does nothing in manual_link mode */
  }
}

const TEMPLATES: Record<EmailTemplate, (b: BrandConfig, v: Record<string, string>) => { subject: string; body: string }> = {
  platform_invite: (b, v) => ({
    subject: `Your invitation to the ${b.name} beta`,
    body:
      `Hi,\n\nYou're invited to join the ${b.name} beta${v.orgName ? ` for ${v.orgName}` : ''}.\n\n` +
      `Open this link to set your password and get started (valid for ${v.days} days):\n${v.link}\n\n` +
      `If you weren't expecting this, you can ignore this email.\n`,
  }),
  team_invite: (b, v) => ({
    subject: `You've been invited to a ${b.name} workspace`,
    body: `Hi,\n\nYou've been invited to join a workspace on ${b.name}.\n\nAccept the invitation here:\n${v.link}\n`,
  }),
  password_recovery: (b, v) => ({
    subject: `Reset your ${b.name} password`,
    body: `Hi,\n\nYou asked to reset your ${b.name} password. Use this link (it works once):\n${v.link}\n\nIf you didn't ask for this, ignore this email.\n`,
  }),
};

export function manualDelivery(brand: BrandConfig, template: EmailTemplate, to: string, vars: Record<string, string>): ManualDelivery {
  const { subject, body } = TEMPLATES[template](brand, vars);
  const q = (s: string) => encodeURIComponent(s);
  return {
    mode: 'manual_link',
    to,
    subject,
    body,
    link: vars.link ?? '',
    gmailComposeUrl: `https://mail.google.com/mail/?view=cm&fs=1&to=${q(to)}&su=${q(subject)}&body=${q(body)}`,
    mailtoUrl: `mailto:${q(to)}?subject=${q(subject)}&body=${q(body)}`,
  };
}
