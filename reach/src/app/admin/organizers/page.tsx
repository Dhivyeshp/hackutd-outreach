'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useKind } from '@/components/KindContext';
import { ResumeBox } from '@/components/ResumeBox';
import { PageTitle } from '@/components/Shell';
import { Button, Notice, Status, inputCls, tdCls, thCls } from '@/components/ui';
import { ACCESS, accessOf, type Access, type AccessOption } from '@/lib/access';
import { api } from '@/lib/client-api';
import { TEAM } from '@/lib/kind';
import { HARD_MAX_DAILY, RAMP_DAY1_CAP, TEAM_MAX_DAILY } from '@/lib/limits';

interface Org extends Access {
  id: string;
  email: string;
  name: string;
  /** What the viewer may do here. Without 'manage' the settings below are not sent. */
  say: 'manage' | 'remove' | null;
  access: string;
  canResume: boolean;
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
function AccessPicker({ label, now, options = ACCESS, onPick }: { label: string; now: AccessOption | null; options?: readonly AccessOption[]; onPick: (o: AccessOption) => void }) {
  return (
    <select required className={`${inputCls} !w-56`} aria-label={label} value={now?.value ?? ''} onChange={(e) => onPick(options.find((o) => o.value === e.target.value)!)}>
      <option value="" disabled>Pick a team…</option>
      {[...options, ...(now && !options.some((o) => o.value === now.value) ? [now] : [])].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** How many automatic emails everyone together may send in a day. Leads see it, a super admin sets it. */
function TeamLimit({ canSet, onError }: { canSet: boolean; onError: (message: string) => void }) {
  const [day, setDay] = useState<{ cap: number; sent: number } | null>(null);
  useEffect(() => {
    api<{ cap: number; sent: number }>('/api/admin/team-limit').then(setDay, (e: Error) => onError(e.message));
  }, [onError]);
  if (!day) return null;
  async function save(input: HTMLInputElement) {
    const cap = input.valueAsNumber;
    if (cap === day!.cap) return;
    onError('');
    try {
      if (!input.checkValidity() || Number.isNaN(cap)) throw new Error(`Pick a number from 0 to ${TEAM_MAX_DAILY}`);
      setDay(await api('/api/admin/team-limit', { method: 'PATCH', body: { cap } }));
    } catch (e) {
      input.value = String(day!.cap);
      onError((e as Error).message);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">Whole team</span>
      {canSet ? <input className={`${inputCls} !w-20`} type="number" min={0} max={TEAM_MAX_DAILY} aria-label="Daily limit for the whole team" defaultValue={day.cap} onBlur={(e) => void save(e.target)} /> : <span>{day.cap}</span>}
      <span>automatic emails a day</span>
      <span className="text-muted">{day.sent} sent in the last 24 hours. Split evenly between whoever is sending, up to {HARD_MAX_DAILY} each.</span>
    </div>
  );
}

export default function OrganizersPage() {
  const { user } = useKind();
  /** A lead only adds organizers, and only to a team they run. */
  const options = user.isAdmin ? ACCESS : ACCESS.filter((o) => o.role !== 'ADMIN' && !o.leads.length && o.teams.every((k) => user.leads.includes(k)));
  const only = options.length === 1 ? options[0] : null;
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

  const [resuming, setResuming] = useState<Org | null>(null);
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
    const chosen = only ?? access;
    setError('');
    try {
      await api('/api/admin/organizers', { body: { email, ...(chosen && stored(chosen)) } });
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
      {resuming && (
        <ResumeBox
          title={`Turn on ${resuming.name || resuming.email}'s automatic emails?`}
          query={`scope=person&id=${resuming.id}`}
          onResume={async (seen) => {
            await api('/api/admin/organizers', { method: 'PATCH', body: { id: resuming.id, paused: false, seen } });
            await load();
          }}
          onClose={() => setResuming(null)}
        />
      )}
      {error && <Notice tone="red">{error}</Notice>}
      <form onSubmit={invite} className="flex flex-wrap items-center gap-2">
        <input className={`${inputCls} max-w-xs`} type="email" required placeholder="name@acmutd.co" aria-label="Email to invite" value={email} onChange={(e) => setEmail(e.target.value)} />
        {!only && <AccessPicker label="Access for the person you invite" now={access} options={options} onPick={setAccess} />}
        <Button type="submit">{only ? `Add to ${TEAM[only.teams[0]].name}` : 'Invite'}</Button>
        <span className="text-sm text-muted">They sign in, press Connect Gmail once, and their contacts can be emailed from their inbox.</span>
      </form>

      <p className="text-sm text-muted">{user.isAdmin ? 'Organizers see their own contacts. Admins see and approve everything on their team, and add organizers to it. Super admins run every team and choose the admins.' : 'You can add organizers to your team, take them off it, and change their settings. A super admin chooses the admins.'}</p>

      <TeamLimit canSet={user.isAdmin} onError={setError} />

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
                  {user.isAdmin ? <AccessPicker label={`Access for ${o.email}`} now={accessOf(o)} onPick={(v) => patch(o.id, stored(v))} /> : o.access}
                  {!o.teams.length && !o.disabled && <div className="mt-1"><Status tone="red">No team, sees nothing</Status></div>}
                </td>
                <td className={`${tdCls} !align-middle`}>
                  {o.say === 'manage' && <input
                    className={`${inputCls} !w-40`}
                    defaultValue={o.senderTitle}
                    aria-label={`Title for ${o.email}`}
                    maxLength={80}
                    onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== o.senderTitle && patch(o.id, { senderTitle: e.target.value.trim() })}
                  />}
                </td>
                <td className={`${tdCls} !align-middle`}>{o.gmailConnected ? <Status tone="green">Connected</Status> : <Status tone="red">Not connected</Status>}</td>
                <td className={`${tdCls} !align-middle`}>
                  {o.say === 'manage' && <input
                    className={`${inputCls} !w-20`}
                    aria-label={`Daily limit for ${o.email}`}
                    type="number"
                    min={0}
                    max={HARD_MAX_DAILY}
                    defaultValue={o.dailyCap}
                    onBlur={(e) => Number(e.target.value) !== o.dailyCap && patch(o.id, { dailyCap: Number(e.target.value) })}
                  />}
                </td>
                <td className={`${tdCls} !align-middle`}>
                  {o.say === 'manage' && <input type="checkbox" aria-label={`Slow first day for ${o.email}`} title={`At most ${RAMP_DAY1_CAP} emails in their first 24 hours`} checked={o.rampEnabled} onChange={(e) => patch(o.id, { rampEnabled: e.target.checked })} />}
                </td>
                <td className={`${tdCls} !align-middle`}>
                  {o.say !== 'manage' ? null : o.paused ? (
                    <div className="flex items-center gap-2">
                      <Status tone="amber">{o.pausedReason ?? 'Paused'}</Status>
                      {o.canResume && <Button variant="secondary" onClick={() => setResuming(o)}>Resume</Button>}
                    </div>
                  ) : (
                    <Button variant="secondary" onClick={() => patch(o.id, { paused: true })}>
                      Pause
                    </Button>
                  )}
                </td>
                <td className={`${tdCls} !align-middle`}>
                  {user.isAdmin ? (
                    <Button
                      variant={o.disabled ? 'secondary' : 'danger'}
                      onClick={() => (o.disabled || window.confirm(`Disable ${o.email}? This revokes their stored Gmail access.`)) && patch(o.id, { disabled: !o.disabled })}
                    >
                      {o.disabled ? 'Re-enable' : 'Disable'}
                    </Button>
                  ) : o.disabled ? (
                    <Status tone="red">Disabled</Status>
                  ) : (
                    o.say && (
                      <Button variant="secondary" onClick={() => window.confirm(`Take ${o.name || o.email} off your team? Their contacts stay under their name until you give them to someone else.`) && patch(o.id, { teams: [] })}>
                        Remove
                      </Button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
