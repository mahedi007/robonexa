import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { member, idle } = vi.hoisted(() => ({
  member: { role: 'owner' as const, organizations: { id: 'o1', name: 'Shop', slug: 'shop', status: 'active' as const } },
  idle: () => ({ mutate: () => {}, isPending: false, isError: false, isSuccess: false }),
}));
vi.mock('@/lib/org', () => ({ useOrg: () => ({ current: member, memberships: [member], select: () => {} }) }));
vi.mock('@/features/chatbots/api', () => ({
  useChatbots: () => ({ isLoading: false, data: [{ id: 'b1', name: 'Shop bot', public_id: 'bot_abc123456' }] }),
}));
vi.mock('@/features/knowledge/api', async (orig) => ({
  ...(await orig<typeof import('@/features/knowledge/api')>()),
  useKnowledge: () => ({
    isLoading: false, isError: false,
    data: {
      canManage: true,
      capacity: { pages_used: 18, pages_limit: 20, documents_used: 1, documents_limit: 5, websites_used: 1, websites_limit: 1, bytes_used: 2_500_000, bytes_limit: 26_214_400 },
      sources: [
        { id: 's1', type: 'website', title: 'shop.com', url: 'https://shop.com/', status: 'processing', error: null, page_count: 12, chunk_count: 40, bytes: 0, last_synced_at: null, created_at: '' },
        { id: 's2', type: 'pdf', title: 'Price list.pdf', url: null, status: 'error', error: 'The file could not be read', page_count: 0, chunk_count: 0, bytes: 1000, last_synced_at: null, created_at: '' },
        { id: 's3', type: 'faq', title: 'FAQs', url: null, status: 'ready', error: null, page_count: 1, chunk_count: 1, bytes: 0, last_synced_at: null, created_at: '' },
      ],
      faqs: [{ id: 'f1', question: 'Delivery charge koto?', answer: 'Dhaka-r bhitore 60 taka.', position: 0 }],
    },
  }),
  useDocuments: () => ({ isLoading: false, data: [] }),
  useAddWebsite: idle, useUploadFile: idle, useAddText: idle, useSaveFaq: idle, useDeleteFaq: idle, useRefreshSource: idle, useDeleteSource: idle,
}));
vi.mock('@/features/inbox/api', async (orig) => ({
  ...(await orig<typeof import('@/features/inbox/api')>()),
  useConversations: () => ({ isLoading: false, data: [{ id: 'c1', bot_id: 'b1', status: 'open', dominant_lang: 'bn-Latn', user_message_count: 3, ai_message_count: 2, lead_id: 'l1', page_url: 'https://shop.com/p', started_at: '2026-12-06T10:00:00Z', last_message_at: '2026-12-06T10:05:00Z', chatbots: { name: 'Shop bot' } }] }),
  useMessages: () => ({ isLoading: false, data: [] }),
  useLeads: () => ({ isLoading: false, data: [{ id: 'l1', bot_id: 'b1', conversation_id: 'c1', name: 'Rahim', email: 'rahim@example.com', phone: null, company: null, requirements: 'Bulk order', consent_text: 'I agree', consent_at: '', source: 'chat', status: 'new', created_at: '2026-12-06T10:00:00Z', chatbots: { name: 'Shop bot' } }] }),
  useUpdateLeadStatus: idle,
}));

import { KnowledgePage } from '@/pages/app/knowledge';
import { ConversationsPage, LeadsPage } from '@/pages/app/inbox';

afterEach(cleanup);
const wrap = (node: React.ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>);

describe('Knowledge Base page', () => {
  it('shows allowances, sources with status and errors, and FAQs', () => {
    wrap(<KnowledgePage />);
    expect(screen.getByRole('progressbar', { name: 'Web pages' })).toHaveAttribute('aria-valuenow', '90');
    expect(screen.getByText('2.4 MB')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('shop.com')).toBeInTheDocument();
    expect(within(table).getByText('Processing…')).toBeInTheDocument();
    expect(within(table).getByText('The file could not be read')).toBeInTheDocument();
    expect(within(table).queryByText('FAQs')).toBeNull(); // FAQs have their own section
    expect(screen.getByText('Delivery charge koto?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add website/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Upload a document')).toHaveAttribute('accept', '.pdf,.docx,.txt,.md');
  });
});

describe('Inbox pages', () => {
  it('lists conversations with language and lead markers', () => {
    wrap(<ConversationsPage />);
    expect(screen.getByText('Banglish', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Lead')).toBeInTheDocument();
  });
  it('lists leads with status and export', () => {
    wrap(<LeadsPage />);
    expect(screen.getByText('rahim@example.com')).toHaveAttribute('href', 'mailto:rahim@example.com');
    expect(screen.getByRole('combobox', { name: 'Lead status' })).toHaveValue('new');
    expect(screen.getByRole('button', { name: /Export CSV/ })).toBeInTheDocument();
  });
});
