import { useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import {
  CATEGORIES, CHANNELS, LEVELS, PRIORITIES, STATUSES, TEAMS,
  type SupportItemDetail, type UpsertSupportItem,
} from '../../lib/types/support'
import { Button, Field, Input, Modal, Segmented, Select, Textarea } from '../../components/ui'
import { EmployeeSelect, ProductSelect } from './components'
import { label, nowLocalInput, toLocalInput, useSupportMeta } from './helpers'

type Form = Omit<UpsertSupportItem, 'projectId'> & { projectId: number | '' }

function initial(item?: SupportItemDetail | null, mine?: number): Form {
  if (item) {
    return {
      receivedAt: toLocalInput(item.receivedAt), channel: item.channel, contactName: item.contactName ?? '', projectId: item.projectId, subject: item.subject,
      details: item.details ?? '', category: item.category, subCategory: item.subCategory ?? '', priority: item.priority, level: item.level, team: item.team,
      assigneeId: item.assigneeId, status: item.status, targetDate: item.targetDate ?? '', betaAt: toLocalInput(item.betaAt), liveAt: toLocalInput(item.liveAt),
      tags: item.tags ?? '', versionId: item.versionId,
    }
  }
  return {
    receivedAt: nowLocalInput(), channel: 'Email', contactName: '', projectId: '', subject: '', details: '', category: 'Issue', subCategory: '',
    priority: 'General', level: 'L1', team: 'Support', assigneeId: mine ?? null, status: 'YetToStart', targetDate: '', betaAt: '', liveAt: '', tags: '', versionId: null,
  }
}

/** Create / edit a support item ("SMS ID"). */
export function ItemFormModal({ item, onClose, onSaved }: { item?: SupportItemDetail | null; onClose: () => void; onSaved?: (id: number) => void }) {
  const { user } = useAuth()
  const meta = useSupportMeta()
  const [f, setF] = useState<Form>(() => initial(item, item ? undefined : user?.employeeId))
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }))
  const editing = !!item

  const save = useAction(
    (body: UpsertSupportItem) => (editing ? api.put(`/api/support/items/${item!.id}`, body).then(() => ({ id: item!.id, ref: item!.ref })) : api.post<{ id: number; ref: string }>('/api/support/items', body)),
    {
      success: (r) => (editing ? `${r.ref} updated` : `${r.ref} created`),
      invalidate: [['support']],
      onSuccess: (r) => { onSaved?.(r.id); onClose() },
    },
  )
  const err = (k: string) => save.error?.field(k)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.projectId) return
    save.mutate({
      ...f, projectId: f.projectId, contactName: f.contactName || null, details: f.details || null, subCategory: f.subCategory || null,
      targetDate: f.targetDate || null, betaAt: f.betaAt || null, liveAt: f.liveAt || null, tags: f.tags || null, receivedAt: f.receivedAt || null,
    })
  }
  const versions = (meta.data?.versions ?? []).filter((v) => v.projectId === f.projectId)

  return (
    <Modal open onClose={onClose} size="xl" title={editing ? `Edit ${item!.ref}` : 'New support item'}
      description={editing ? item!.subject : 'Log a customer request, issue or clarification. A reference (SMS-xxxxx) is generated automatically.'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="support-item-form" loading={save.isPending} disabled={!f.projectId || f.subject.trim().length < 4}>{editing ? 'Save changes' : 'Create item'}</Button>
      </>}>
      <form id="support-item-form" onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Product" required error={err('projectId')}>
            <ProductSelect value={f.projectId} onChange={(v) => { set('projectId', v); set('versionId', null) }} required />
          </Field>
          <Field label="Received at" error={err('receivedAt')}>
            <Input type="datetime-local" value={f.receivedAt ?? ''} max={nowLocalInput()} onChange={(e) => set('receivedAt', e.target.value)} />
          </Field>
          <Field label="Channel">
            <Select value={f.channel} onChange={(e) => set('channel', e.target.value as Form['channel'])}>
              {CHANNELS.map((c) => <option key={c} value={c}>{label(c)}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Subject" required className="sm:col-span-2" error={err('subject')}>
            <Input value={f.subject} maxLength={300} autoFocus={!editing} placeholder="e.g. Refund not reflected in agent ledger" onChange={(e) => set('subject', e.target.value)} />
          </Field>
          <Field label="Customer contact">
            <Input value={f.contactName ?? ''} maxLength={150} placeholder="Name · company" onChange={(e) => set('contactName', e.target.value)} />
          </Field>
        </div>
        <Field label="Details">
          <Textarea rows={4} value={f.details ?? ''} maxLength={4000} placeholder="What happened, steps, booking / invoice reference, impact…" onChange={(e) => set('details', e.target.value)} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Priority">
            <Segmented value={f.priority} onChange={(v) => set('priority', v)} options={PRIORITIES.map((p) => ({ value: p, label: p }))} />
          </Field>
          <Field label="Support level">
            <Segmented value={f.level} onChange={(v) => set('level', v)} options={LEVELS.map((l) => ({ value: l, label: l }))} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Category">
            <Select value={f.category} onChange={(e) => set('category', e.target.value as Form['category'])}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
            </Select>
          </Field>
          <Field label="Sub-category" hint="Pick a suggestion or type your own">
            <Input list="support-subcats" value={f.subCategory ?? ''} maxLength={100} onChange={(e) => set('subCategory', e.target.value)} />
            <datalist id="support-subcats">{meta.data?.subCategories.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Status">
            <Select value={f.status ?? 'YetToStart'} onChange={(e) => set('status', e.target.value as Form['status'])}>
              {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Responsible team">
            <Select value={f.team} onChange={(e) => set('team', e.target.value as Form['team'])}>
              {TEAMS.map((t) => <option key={t} value={t}>{label(t)}</option>)}
            </Select>
          </Field>
          <Field label="Responsible person" error={err('assigneeId')}>
            <EmployeeSelect value={f.assigneeId} onChange={(v) => set('assigneeId', v)} placeholder="Unassigned" />
          </Field>
          <Field label="Target date">
            <Input type="date" value={f.targetDate ?? ''} onChange={(e) => set('targetDate', e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Moved to beta">
            <Input type="datetime-local" value={f.betaAt ?? ''} onChange={(e) => set('betaAt', e.target.value)} />
          </Field>
          <Field label="Moved to live">
            <Input type="datetime-local" value={f.liveAt ?? ''} onChange={(e) => set('liveAt', e.target.value)} />
          </Field>
          <Field label="Planned version" error={err('versionId')}>
            <Select value={f.versionId ?? ''} disabled={versions.length === 0} onChange={(e) => set('versionId', e.target.value ? Number(e.target.value) : null)}>
              <option value="">{versions.length ? 'None' : 'No open versions'}</option>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.versionNo}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Tags" hint={meta.data?.tags.length ? `Comma separated · popular: ${meta.data.tags.slice(0, 8).join(', ')}` : 'Comma separated'}>
          <Input value={f.tags ?? ''} maxLength={300} placeholder="payment, b2b" onChange={(e) => set('tags', e.target.value)} />
        </Field>
      </form>
    </Modal>
  )
}
