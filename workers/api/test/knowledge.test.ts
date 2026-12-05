import { describe, expect, it } from 'vitest';
import { appFor, BOT_ID, fakes, MEMBER, OWNER, site, token } from './helpers';

const base = `/v1/bots/${BOT_ID}/knowledge`;
const json = (body: unknown, auth: string) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, auth });

function upload(name: string, bytes: Uint8Array<ArrayBuffer> | string, auth: string) {
  const form = new FormData();
  form.append('file', new File([bytes], name));
  return { method: 'POST', body: form, auth };
}

describe('knowledge routes', () => {
  it('require a signed-in workspace member', async () => {
    const f = fakes();
    const req = await appFor(f);
    expect((await req(base)).status).toBe(401);
    f.state.access = null;
    expect((await req(base, { auth: await token(OWNER) })).status).toBe(404);
  });

  it('members can read, only owners/admins can change', async () => {
    const f = fakes();
    f.state.access = { ...f.state.access!, role: 'member' };
    const req = await appFor(f);
    const auth = await token(MEMBER);
    const list = await req(base, { auth });
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ canManage: false, capacity: { pages_limit: 20 } });
    expect((await req(`${base}/faqs`, json({ question: 'Delivery?', answer: '2 days' }, auth))).status).toBe(403);
  });

  it('only crawls websites listed under Allowed websites, and never private addresses', async () => {
    const req = await appFor(fakes());
    const auth = await token(OWNER);
    const other = await req(`${base}/website`, json({ url: 'https://another-shop.com', mode: 'site' }, auth));
    expect(other.status).toBe(422);
    expect((await other.json() as { error: { message: string } }).error.message).toMatch(/Allowed websites/);
    expect((await req(`${base}/website`, json({ url: 'http://192.168.0.1/', mode: 'site' }, auth))).status).toBe(422);
  });

  it('adds a website from its sitemap and queues the pages', async () => {
    const f = fakes();
    f.setFetcher(site({
      'https://shop.com/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /admin\nSitemap: https://shop.com/sitemap.xml' },
      'https://shop.com/sitemap.xml': { type: 'application/xml', body: '<urlset><url><loc>https://shop.com/</loc></url><url><loc>https://shop.com/shipping</loc></url><url><loc>https://shop.com/admin/x</loc></url></urlset>' },
    }));
    const res = await (await appFor(f))(`${base}/website`, json({ url: 'shop.com', mode: 'site' }, await token(OWNER)));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: 'src-1', pagesQueued: 2, usedSitemap: true });
    const ws = f.calls.webSources[0] as unknown[];
    expect(ws.slice(0, 4)).toEqual([BOT_ID, 'website', 'https://shop.com/', 'shop.com']);
    expect(ws[4]).toMatchObject({ mode: 'site', robots: { disallow: ['/admin'] } });
    expect(f.calls.addDocs[0]).toEqual({ sourceId: 'src-1', urls: ['https://shop.com/', 'https://shop.com/shipping'], depth: 0 });
  });

  it('refuses when the page allowance is used up', async () => {
    const f = fakes();
    f.state.capacity = { ...f.state.capacity, pages_used: 20 };
    expect((await (await appFor(f))(`${base}/website`, json({ url: 'https://shop.com/', mode: 'single' }, await token(OWNER)))).status).toBe(429);
  });

  it('converts PDFs and DOCX with toMarkdown and checks the file really is one', async () => {
    const f = fakes();
    const req = await appFor(f);
    const auth = await token(OWNER);
    const fake = await req(`${base}/files`, upload('prices.pdf', 'hello this is not a pdf at all', auth));
    expect(fake.status).toBe(422);
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, ...new TextEncoder().encode(' rest of file')]);
    const ok = await req(`${base}/files`, upload('Price list.pdf', pdf, auth));
    expect(ok.status).toBe(201);
    expect(f.calls.toMarkdown).toEqual(['Price list.pdf']);
    expect((f.calls.docSources[0] as unknown[]).slice(0, 3)).toEqual([BOT_ID, 'pdf', 'Price list.pdf']);
    expect((await req(`${base}/files`, upload('photo.jpg', 'x', auth))).status).toBe(422);
  });

  it('reads TXT/MD directly and rejects empty files', async () => {
    const f = fakes();
    const req = await appFor(f);
    const auth = await token(OWNER);
    expect((await req(`${base}/files`, upload('notes.md', '# Delivery\n\nInside Dhaka delivery takes 2 days.', auth))).status).toBe(201);
    expect(f.calls.toMarkdown).toHaveLength(0);
    expect((f.calls.docSources[0] as unknown[]).slice(0, 3)).toEqual([BOT_ID, 'txt', 'notes.md']);
    expect((await req(`${base}/files`, upload('empty.txt', '   ', auth))).status).toBe(422);
  });

  it('manages text and FAQs, refresh and delete', async () => {
    const f = fakes();
    const req = await appFor(f);
    const auth = await token(OWNER);
    expect((await req(`${base}/text`, json({ title: 'Opening hours', content: 'We are open every day from 10am to 8pm except Friday.' }, auth))).status).toBe(201);
    expect((await req(`${base}/faqs`, json({ question: 'Delivery charge koto?', answer: 'Dhaka-r bhitore 60 taka.' }, auth))).status).toBe(201);
    expect(f.calls.faqs[0]).toEqual([BOT_ID, null, 'Delivery charge koto?', 'Dhaka-r bhitore 60 taka.']);
    expect((await req(`${base}/faqs/faq-1`, { ...json({ question: 'Delivery charge?', answer: '70 taka' }, auth), method: 'PATCH' })).status).toBe(200);
    expect((await req(`${base}/src-1/refresh`, { method: 'POST', auth })).status).toBe(200);
    expect((await req(`${base}/missing/refresh`, { method: 'POST', auth })).status).toBe(404);
    expect((await req(`${base}/src-1`, { method: 'DELETE', auth })).status).toBe(200);
    expect(f.calls.audit).toHaveLength(1);
  });
});
