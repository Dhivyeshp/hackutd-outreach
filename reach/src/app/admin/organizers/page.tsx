'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageTitle } from '@/components/Shell';
import { Button, Notice, Status, inputCls, tdCls, thCls } from '@/components/ui';
import { ACCESS, accessOf, type Access, type AccessOption } from '@/lib/access';
import { api } from '@/lib/client-api';

interface Org extends Access {
  id: string;
  email: string;
  name: string;
  gmailConnected: boolean;
  dailyCap: number;
  rampEnabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  timezone: string;
  disabled: boolean;
  senderTitle: string;
}

/** What someone can see and do, in one dropdown. A mix that isn't on the list is shown as it is until something else is picked. */
function AccessPicker({ label, now, onPick }: { label: string; now: AccessOption | null; onPick: (o: AccessOption) => void }) {
  return (
    <select required className={`${inputCls} !w-56`} aria-label={label} value={now?.value ?? ''} onChange={(e) => onPick(ACCESS.find((o) => o.value === e.target.value)!)}>
      <option value="" disabled>Pick a team…</option>
      {[...ACCESS, ...(now && !ACCESS.some((o) => o.value === now.value) ? [now] : [])].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export default function OrganizersPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState<AccessOption | null>(null);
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

  const stored = ({ role, teams, leads }: Access): Access => ({ role, teams, leads });
  async function patch(id: string, fields: Partial<Pick<Org, 'role' | 'teams' | 'leads' | 'paused' | 'rampEnabled' | 'dailyCap' | 'timezone' | 'disabled' | 'senderTitle'>>) {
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
      await api('/api/admin/organizers', { body: { email, ...(access && stored(access)) } });
      setEmail('');
      setAccess(null);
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
        <AccessPicker label="Access for the person you invite" now={access} onPick={setAccess} />
        <Button type="submit">Invite</Button>
        <span className="text-sm text-muted">They sign in, press Connect Gmail once, and their contacts can be emailed from their inbox.</span>
      </form>

      <p className="text-sm text-muted">People only see the teams they are on. A lead also sees and approves everything on the team they lead. An admin runs both teams and this page.</p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line">
            <tr>
              {['Person', 'Access', 'Title in emails', 'Gmail', 'Daily limit', 'Slow first day', 'Sending', ''].map((h) => (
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
                  <AccessPicker label={`Access for ${o.email}`} now={accessOf(o)} onPick={(v) => patch(o.id, stored(v))} />
                  {!o.teams.length && !o.disabled && <div className="mt-1"><Status tone="red">No team, sees nothing</Status></div>}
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
