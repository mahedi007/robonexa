import { describe, expect, it } from 'vitest';
import { leadsToCsv, type LeadRow } from '@/features/inbox/api';

const lead = (over: Partial<LeadRow> = {}): LeadRow => ({
  id: 'l1', bot_id: 'b', conversation_id: null, name: 'Rahim', email: 'rahim@example.com', phone: '01700000000', company: null,
  requirements: 'Bulk order, "50 pcs"', consent_text: 'I agree.', consent_at: '2026-12-06T10:00:00Z', source: 'chat', status: 'new',
  created_at: '2026-12-06T10:00:00Z', chatbots: { name: 'Shop bot' }, ...over,
});

describe('leadsToCsv', () => {
  it('quotes fields and neutralises spreadsheet formulas', () => {
    const csv = leadsToCsv([lead(), lead({ name: '=HYPERLINK("http://evil")', phone: '+8801700000000' })]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('Created,Chatbot,Name,Email,Phone,Company,Needs,Status,Consent,Consent at');
    expect(lines[1]).toContain('"Bulk order, ""50 pcs"""');
    expect(lines[2]).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(lines[2]).toContain("'+8801700000000");
  });
});
