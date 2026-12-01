import { BarChart3, BookOpen, Bot, CreditCard, Gauge, Inbox, Plug, Users } from 'lucide-react';
import { ComingSoonPage } from './coming-soon';

export const ChatbotsPage = () => <ComingSoonPage icon={Bot} title="My Chatbots" phase="Phase 3"
  description="Create and configure the assistants on your websites."
  details="Create a chatbot, set its purpose, tone and languages (English, Bangla, Banglish), customise its look and copy the install snippet." />;
export const KnowledgePage = () => <ComingSoonPage icon={BookOpen} title="Knowledge Base" phase="Phase 3"
  description="What your assistant knows about your business."
  details="Crawl your website or sitemap, upload PDF, DOCX and TXT files, and add FAQs. You'll see indexed page counts and can refresh or remove any source." />;
export const IntegrationsPage = () => <ComingSoonPage icon={Plug} title="Integrations" phase="Phase 4"
  description="Connect the tools your business already uses."
  details="Shopify (product search, stock, cart and checkout links), HubSpot (contacts and notes) and your own REST APIs." />;
export const ConversationsPage = () => <ComingSoonPage icon={Inbox} title="Conversations" phase="Phase 5"
  description="Every chat with your website visitors."
  details="An inbox of conversations with summaries, labels, escalation and the language each visitor used." />;
export const LeadsPage = () => <ComingSoonPage icon={Users} title="Leads" phase="Phase 5"
  description="Contacts collected by your assistant, with consent."
  details="Lead status, labels, CSV export and HubSpot sync status." />;
export const AnalyticsPage = () => <ComingSoonPage icon={BarChart3} title="Analytics" phase="Phase 5"
  description="How your assistant is performing."
  details="Conversations, AI replies, most common and unanswered questions, by day and by bot." />;
export const UsagePage = () => <ComingSoonPage icon={Gauge} title="Usage & Limits" phase="Phase 5"
  description="Your plan's allowances and what you've used."
  details="Daily and monthly AI replies, conversations, indexed pages, documents and storage, against your beta plan limits." />;
export const BillingPage = () => <ComingSoonPage icon={CreditCard} title="Billing" phase="a later release"
  description="Plans and payments."
  details="The beta is free. Paid plans will be introduced after the beta, with notice." />;
