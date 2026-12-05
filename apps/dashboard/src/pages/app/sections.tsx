import { BarChart3, CreditCard, Gauge, Plug } from 'lucide-react';
import { ComingSoonPage } from './coming-soon';

export const IntegrationsPage = () => <ComingSoonPage icon={Plug} title="Integrations" phase="Phase 4"
  description="Connect the tools your business already uses."
  details="Shopify (product search, stock, cart and checkout links), HubSpot (contacts and notes) and your own REST APIs." />;
export const AnalyticsPage = () => <ComingSoonPage icon={BarChart3} title="Analytics" phase="Phase 5"
  description="How your assistant is performing."
  details="Conversations, AI replies, most common and unanswered questions, by day and by bot." />;
export const UsagePage = () => <ComingSoonPage icon={Gauge} title="Usage & Limits" phase="Phase 5"
  description="Your plan's allowances and what you've used."
  details="Daily and monthly AI replies, conversations, indexed pages, documents and storage, against your beta plan limits." />;
export const BillingPage = () => <ComingSoonPage icon={CreditCard} title="Billing" phase="a later release"
  description="Plans and payments."
  details="The beta is free. Paid plans will be introduced after the beta, with notice." />;
