import type { BrandConfig } from '@robonexa/shared';

export interface PublicConfig {
  brand: BrandConfig;
  registration: { mode: 'invite_only' | 'waitlist' | 'open' };
  languages: string[];
}
export interface Membership {
  role: 'owner' | 'admin' | 'member';
  organizations: { id: string; name: string; slug: string; status: 'active' | 'suspended' } | null;
}
export interface Me {
  user: { id: string; email: string | null };
  profile: { id: string; full_name: string | null; default_org_id: string | null } | null;
  memberships: Membership[];
  isPlatformAdmin: boolean;
}
export interface ManualDelivery {
  mode: 'manual_link';
  to: string;
  subject: string;
  body: string;
  link: string;
  gmailComposeUrl: string;
  mailtoUrl: string;
}
