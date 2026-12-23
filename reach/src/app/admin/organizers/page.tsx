'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageTitle } from '@/components/Shell';
import { Button, Notice, Status, inputCls, tdCls, thCls } from '@/components/ui';
import { api } from '@/lib/client-api';
import { KINDS, TEAM, type Kind } from '@/lib/kind';

interface Org {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'ORGANIZER';
  leads: Kind[];
  gmailConnected: boolean;
  dailyCap: number;
  rampEnabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  timezone: string;
  disabled: boolean;
  senderTitle: string;
}

/** One dropdown for what is stored as a role plus the teams they lead. */
const roleOf = (o: Org) => (o.role === 'ADMIN' ? 'ADMIN' : o.leads.length > 1 ? 'BOTH' : (o.leads[0] ?? 'ORGANIZER'));
const fieldsFor = (v: string): Pick<Org, 'role' | 'leads'> => ({
  role: v === 'ADMIN' ? 'ADMIN' : 'ORGANIZER',
  leads: v === 'BOTH' ? [...KINDS] : KINDS.filter((k) => k === v),
});

export default function OrganizersPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setOrgs(await api<Org[]>('/api/admin/organizers'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function patch(id: string, fields: Partial<Pick<Org, 'role' | 'leads' | 'paused' | 'rampEnabled' | 'dailyCap' | 'timezone' | 'disabled' | 'senderTitle'>>) {
    setError('');
    try {
      await api('/api/admin/organizers', { method: 'PATCH', body: { id, ...fields } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/admin/organizers', { body: { email } });
      setEmail('');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle>Team</PageTitle>
      {error && <Notice tone="red">{error}</Notice>}
      <form onSubmit={invite} className="flex flex-wrap items-center gap-2">
        <input className={`${inputCls} max-w-xs`} type="email" required placeholder="name@acmutd.co" aria-label="Email to invite" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit">Invite</Button>
        <span className="text-sm text-muted">They sign in, press Connect Gmail once, and their contacts can be emailed from their inbox.</span>
      </form>

      <p className="text-sm text-muted">A team lead sees and approves only their team. An admin runs both teams and this page.</p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line">
            <tr>
              {['Person', 'Role', 'Title in emails', 'Gmail', 'Daily limit', 'Slow first day', 'Sending', ''].map((h) => (
                <th key={h} className={thCls}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orgs.map((o) => (
              <tr key={o.id}>
                <td className={`${tdCls} font-medium`}>
                  {o.name || 'Not signed in yet'}
                  <div className="text-xs font-normal text-muted">{o.email}</div>
                </td>
                <td className={`${tdCls} !align-middle`}>
                  <select className={`${inputCls} !w-40`} aria-label={`Role for ${o.email}`} value={roleOf(o)} onChange={(e) => patch(o.id, fieldsFor(e.target.value))}>
                    <option value="ORGANIZER">POC</option>
                    {KINDS.map((k) => <option key={k} value={k}>{TEAM[k].name} lead</option>)}
                    <option value="BOTH">Leads both teams</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </td>
                <td className={`${tdCls} !align-middle`}>
                  <input
                    className={`${inputCls} !w-40`}
                    defaultValue={o.senderTitle}
                    aria-label={`Title for ${o.email}`}
                    maxLength={80}
                    onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== o.senderTitle && patch(o.id, { senderTitle: e.target.value.trim() })}
                  />
                </td>
                <td className={`${tdCls} !align-middle`}>{o.gmailConnected ? <Status tone="green">Connected</Status> : <Status tone="red">Not connected</Status>}</td>
                <td className={`${tdCls} !align-middle`}>
                  <input
                    className={`${inputCls} !w-20`}
                    aria-label={`Daily limit for ${o.email}`}
                    type="number"
                    min={0}
                    max={1500}
                    defaultValue={o.dailyCap}
                    onBlur={(e) => Number(e.target.value) !== o.dailyCap && patch(o.id, { dailyCap: Number(e.target.value) })}
                  />
                </td>
                <td className={`${tdCls} !align-middle`}>
                  <input type="checkbox" aria-label={`Slow first day for ${o.email}`} title="At most 300 emails in their first 24 hours" checked={o.rampEnabled} onChange={(e) => patch(o.id, { rampEnabled: e.target.checked })} />
                </td>
                <td className={`${tdCls} !align-middle`}>
                  {o.paused ? (
                    <div className="flex items-center gap-2">
                      <Status tone="amber">{o.pausedReason ?? 'Paused'}</Status>
                      <Button variant="secondary" onClick={() => patch(o.id, { paused: false })}>
                        Resume
                      </Button>
                    </div>
                  ) : (
                    <Button variant="secondary" onClick={() => patch(o.id, { paused: true })}>
                      Pause
                    </Button>
                  )}
                </td>
                <td className={`${tdCls} !align-middle`}>
                  <Button
                    variant={o.disabled ? 'secondary' : 'danger'}
                    onClick={() => (o.disabled || window.confirm(`Disable ${o.email}? This revokes their stored Gmail access.`)) && patch(o.id, { disabled: !o.disabled })}
                  >
                    {o.disabled ? 'Re-enable' : 'Disable'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
