import {
  BarChart3, BookOpen, Bot, CreditCard, Gauge, Inbox, KeyRound, LayoutDashboard, Mail, Plug, Settings,
  ShieldCheck, SlidersHorizontal, UserPlus, Users,
} from 'lucide-react';

export const APP_NAV = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/chatbots', label: 'My Chatbots', icon: Bot },
  { to: '/app/knowledge', label: 'Knowledge Base', icon: BookOpen },
  { to: '/app/integrations', label: 'Integrations', icon: Plug },
  { to: '/app/conversations', label: 'Conversations', icon: Inbox },
  { to: '/app/leads', label: 'Leads', icon: Users },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/usage', label: 'Usage & Limits', icon: Gauge },
  { to: '/app/settings', label: 'Settings', icon: Settings },
  { to: '/app/billing', label: 'Billing', icon: CreditCard },
] as const;

export const ADMIN_NAV = [
  { to: '/admin/invitations', label: 'Invitations', icon: Mail },
  { to: '/admin/access-requests', label: 'Access requests', icon: UserPlus },
  { to: '/admin/team-approvals', label: 'Team approvals', icon: ShieldCheck },
  { to: '/admin/password-resets', label: 'Password resets', icon: KeyRound },
  { to: '/admin/settings', label: 'Platform settings', icon: SlidersHorizontal },
] as const;
