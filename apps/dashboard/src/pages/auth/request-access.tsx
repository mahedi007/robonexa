import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { useBrand } from '@/lib/config';
import { Alert, Button, Field, Input, Textarea } from '@/components/ui';
import { AuthLayout } from '@/layouts/auth-layout';

export function RequestAccessPage() {
  const brand = useBrand();
  const [form, setForm] = useState({ name: '', email: '', company: '', website: '', useCase: '' });
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState('busy');
    setError(null);
    try {
      const website = form.website && !/^https?:\/\//.test(form.website) ? `https://${form.website}` : form.website;
      await api('/v1/public/access-requests', { method: 'POST', json: { ...form, website }, auth: false });
      setState('done');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
      setState('idle');
    }
  }

  return (
    <AuthLayout
      title={`Request access to ${brand.name}`}
      subtitle="We're onboarding a small group of beta customers. Tell us about your business and we'll be in touch."
      footer={<>Already invited? <Link to="/login" className="font-medium text-zinc-900 hover:underline">Sign in</Link></>}
    >
      {state === 'done' ? (
        <Alert tone="success" title="Thanks, we've got your request">We'll contact you by email if there's a spot in the beta.</Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Your name">{(id) => <Input id={id} required autoComplete="name" value={form.name} onChange={set('name')} />}</Field>
          <Field label="Work email">{(id) => <Input id={id} type="email" required autoComplete="email" value={form.email} onChange={set('email')} />}</Field>
          <Field label="Business name">{(id) => <Input id={id} autoComplete="organization" value={form.company} onChange={set('company')} />}</Field>
          <Field label="Website" hint="Optional">{(id, d) => <Input id={id} aria-describedby={d} inputMode="url" placeholder="example.com" value={form.website} onChange={set('website')} />}</Field>
          <Field label="What should the assistant help with?" hint="Optional">{(id, d) => <Textarea id={id} aria-describedby={d} maxLength={2000} value={form.useCase} onChange={set('useCase')} />}</Field>
          <Button type="submit" loading={state === 'busy'} className="w-full">Request access</Button>
        </form>
      )}
    </AuthLayout>
  );
}
