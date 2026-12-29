'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/client-api';
import { GROUP_LABEL, GROUPS, type Group } from '@/lib/logistics';
import { Button, inputCls, Notice } from './ui';

const FIELDS = [
  ['company', 'Vendor', 200], ['item', 'Meal or item', 200], ['name', 'Contact person', 120], ['email', 'Email', 254], ['phone', 'Phone', 60], ['website', 'Website or form', 300],
] as const;

/** One vendor, by hand. Only the name is needed, because some can only be called. */
export function AddVendor({ group, onClose }: { group: Group | ''; onClose: () => void }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { id } = await api<{ id: string }>('/api/contacts', { body: Object.fromEntries(new FormData(e.currentTarget)) });
      router.push(`/c/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog ref={box} aria-labelledby="add-vendor" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-2xl bg-white p-7 text-sm text-ink shadow-2xl backdrop:bg-black/40">
      <form onSubmit={add} className="space-y-4">
        <h2 id="add-vendor" className="text-xl font-bold">Add a vendor</h2>
        {error && <Notice tone="red">{error}</Notice>}
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-muted">Group</span>
            <select name="category" required className={inputCls} defaultValue={group}>
              <option value="" disabled>Pick one…</option>
              {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
            </select>
          </label>
          {FIELDS.map(([name, label, max]) => (
            <label key={name} className="block">
              <span className="mb-1 block text-muted">{label}</span>
              <input name={name} className={inputCls} type={name === 'email' ? 'email' : 'text'} required={name === 'company'} autoFocus={name === 'company'} maxLength={max} autoComplete="off" />
            </label>
          ))}
        </div>
        <p className="text-muted">No email? Leave it empty, then note your call or their form on the next page.</p>
        <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add vendor'}</Button><Button variant="secondary" onClick={() => box.current?.close()}>Cancel</Button></div>
      </form>
    </dialog>
  );
}
