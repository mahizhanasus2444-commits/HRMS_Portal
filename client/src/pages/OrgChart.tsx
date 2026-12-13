import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronDown, ChevronUp, ChevronsDownUp, ChevronsUpDown, Maximize, Minus, Network, Plus, RotateCcw, Search, Users, X,
} from 'lucide-react'
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton, StatusBadge, type Tone } from '../components/ui'
import { api } from '../lib/api'
import type { OrgNode } from '../lib/types'
import { cn, plural } from '../lib/utils'

// ---------------------------------------------------------------- tree model
interface TreeNode extends OrgNode {
  children: TreeNode[]
  depth: number
  teamSize: number // all descendants
}
interface Model {
  roots: TreeNode[]
  byId: Map<number, TreeNode>
  parent: Map<number, number | null>
  maxDepth: number
  managers: number
}

function buildTree(list: OrgNode[]): Model {
  const byId = new Map<number, TreeNode>()
  for (const n of list) byId.set(n.id, { ...n, children: [], depth: 0, teamSize: 0 })
  const parent = new Map<number, number | null>()
  const roots: TreeNode[] = []
  for (const n of byId.values()) {
    const p = n.managerId != null && n.managerId !== n.id ? byId.get(n.managerId) : undefined
    if (p) { p.children.push(n); parent.set(n.id, p.id) } else { roots.push(n); parent.set(n.id, null) }
  }
  // Guard against cycles in bad data: anything unreachable from a root becomes a root.
  const seen = new Set<number>()
  let maxDepth = 0
  let managers = 0
  const byName = (a: TreeNode, b: TreeNode) => b.children.length - a.children.length || a.name.localeCompare(b.name)
  const walk = (n: TreeNode, depth: number): number => {
    seen.add(n.id)
    n.depth = depth
    maxDepth = Math.max(maxDepth, depth)
    n.children = n.children.filter((c) => !seen.has(c.id)).sort(byName)
    if (n.children.length) managers++
    let size = 0
    for (const c of n.children) size += 1 + walk(c, depth + 1)
    n.teamSize = size
    return size
  }
  roots.sort(byName)
  for (const r of roots) walk(r, 0)
  for (const n of byId.values()) if (!seen.has(n.id)) { parent.set(n.id, null); roots.push(n); walk(n, 0) }
  return { roots, byId, parent, maxDepth, managers }
}

const DEPT_TONES: Tone[] = ['brand', 'blue', 'green', 'violet', 'amber', 'red', 'gray']
function deptTone(name: string): Tone {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return DEPT_TONES[h % DEPT_TONES.length]
}

// ---------------------------------------------------------------- connectors (CSS, scoped)
const TREE_CSS = `
.oc-tree ul { display: flex; justify-content: center; position: relative; padding-top: 24px; margin: 0; list-style: none; }
.oc-tree li { position: relative; display: flex; flex-direction: column; align-items: center; padding: 24px 10px 0; }
.oc-tree li::before, .oc-tree li::after { content: ''; position: absolute; top: 0; right: 50%; width: 50%; height: 24px; border-top: 1.5px solid var(--oc-line); }
.oc-tree li::after { right: auto; left: 50%; border-left: 1.5px solid var(--oc-line); }
.oc-tree li:only-child::before, .oc-tree li:only-child::after { border-top: 0; }
.oc-tree li:only-child::before { display: none; }
.oc-tree li:first-child::before, .oc-tree li:last-child::after { border: 0 none; }
.oc-tree li:last-child::before { border-right: 1.5px solid var(--oc-line); border-radius: 0 10px 0 0; }
.oc-tree li:first-child::after { border-radius: 10px 0 0 0; }
.oc-tree li:only-child::after { border-radius: 0; }
.oc-tree ul ul::before { content: ''; position: absolute; top: 0; left: 50%; height: 24px; border-left: 1.5px solid var(--oc-line); }
.oc-tree > ul { padding-top: 0; gap: 48px; }
.oc-tree > ul > li { padding-top: 0; }
.oc-tree > ul > li::before, .oc-tree > ul > li::after { display: none; }
.oc-tree { --oc-line: color-mix(in oklab, var(--color-muted) 45%, transparent); }
`

type View = { x: number; y: number; scale: number }
const MIN_SCALE = 0.25
const MAX_SCALE = 2
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
/** When every child is a leaf and there are many, render them as a compact grid instead of one very wide row. */
const LEAF_GROUP_MIN = 4

// ---------------------------------------------------------------- page
export default function OrgChart() {
  const q = useQuery({ queryKey: ['employees', 'org-chart'], queryFn: () => api.get<OrgNode[]>('/api/employees/org-chart'), staleTime: 5 * 60_000 })
  const model = useMemo(() => (q.data ? buildTree(q.data) : null), [q.data])

  return (
    <div>
      <style>{TREE_CSS}</style>
      <PageHeader title="Org chart" subtitle={model
        ? `${plural(model.byId.size, 'person', 'people')} · ${plural(model.managers, 'manager')} · ${plural(model.maxDepth + 1, 'level')}`
        : 'Reporting lines across the company'} />
      {q.isError ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : !model ? (
        <ChartSkeleton />
      ) : model.roots.length === 0 ? (
        <Card><EmptyState icon={<Network />} title="No one here yet" description="Add employees and assign managers to build the org chart." /></Card>
      ) : (
        <OrgCanvas model={model} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- interactive canvas
function OrgCanvas({ model }: { model: Model }) {
  const navigate = useNavigate()
  const canvasRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  const [expanded, setExpanded] = useState<Set<number>>(() => {
    const s = new Set<number>()
    for (const n of model.byId.values()) if (n.depth <= 1 && n.children.length) s.add(n.id)
    return s
  })
  const [view, setView] = useState<View>({ x: 0, y: 24, scale: 1 })
  const viewRef = useRef(view)
  useEffect(() => { viewRef.current = view }, [view])

  // ---- search
  const [query, setQuery] = useState('')
  const [matchIndex, setMatchIndex] = useState(0)
  const matches = useMemo(() => {
    const t = query.trim().toLowerCase()
    if (!t) return [] as number[]
    const out: number[] = []
    // depth-first order so "next" walks the chart naturally
    const visit = (n: TreeNode) => {
      if (n.name.toLowerCase().includes(t) || n.designation.toLowerCase().includes(t) || n.department.toLowerCase().includes(t)) out.push(n.id)
      n.children.forEach(visit)
    }
    model.roots.forEach(visit)
    return out
  }, [query, model])
  const matchSet = useMemo(() => new Set(matches), [matches])
  const activeId = matches.length ? matches[Math.min(matchIndex, matches.length - 1)] : null

  const expandPathTo = useCallback((ids: number[]) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      let changed = false
      for (const id of ids) {
        let p = model.parent.get(id) ?? null
        while (p != null) {
          if (!next.has(p)) { next.add(p); changed = true }
          p = model.parent.get(p) ?? null
        }
      }
      return changed ? next : prev
    })
  }, [model])

  const onSearch = (value: string) => {
    setQuery(value)
    setMatchIndex(0)
    const t = value.trim().toLowerCase()
    if (!t) return
    const hits: number[] = []
    for (const n of model.byId.values()) {
      if (n.name.toLowerCase().includes(t) || n.designation.toLowerCase().includes(t) || n.department.toLowerCase().includes(t)) hits.push(n.id)
      if (hits.length >= 60) break // keep the chart readable for very broad queries
    }
    expandPathTo(hits)
  }
  const step = (dir: 1 | -1) => {
    if (!matches.length) return
    const i = (Math.min(matchIndex, matches.length - 1) + dir + matches.length) % matches.length
    setMatchIndex(i)
    expandPathTo([matches[i]])
  }

  // ---- view helpers
  const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
    const el = canvasRef.current
    if (!el) return
    setView((v) => {
      const scale = clampScale(v.scale * factor)
      const cx = px ?? el.clientWidth / 2
      const cy = py ?? el.clientHeight / 2
      const k = scale / v.scale
      return { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
    })
  }, [])

  const fit = useCallback((mode: 'fit' | 'reset') => {
    const el = canvasRef.current
    const content = contentRef.current
    if (!el || !content) return
    const w = content.offsetWidth
    const h = content.offsetHeight
    const pad = 32
    const scale = mode === 'reset' ? 1 : clampScale(Math.min(1, (el.clientWidth - pad * 2) / w, (el.clientHeight - pad * 2) / h))
    const x = (el.clientWidth - w * scale) / 2
    const y = mode === 'reset' || h * scale > el.clientHeight - pad * 2 ? pad : (el.clientHeight - h * scale) / 2
    setView({ x, y, scale })
  }, [])

  /** Pans so the given node card sits in the middle of the canvas. */
  const centerOn = useCallback((id: number) => {
    const el = canvasRef.current
    const node = el?.querySelector<HTMLElement>(`[data-node-id="${id}"]`)
    if (!el || !node) return
    const c = el.getBoundingClientRect()
    const r = node.getBoundingClientRect()
    const dx = c.left + c.width / 2 - (r.left + r.width / 2)
    const dy = c.top + c.height / 3 - (r.top + r.height / 2)
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
  }, [])

  // Initial framing: centre the top of the chart horizontally.
  useEffect(() => {
    const id = requestAnimationFrame(() => fit('reset'))
    return () => cancelAnimationFrame(id)
  }, [fit])

  // Bring the active search hit into view once the path to it has rendered.
  useEffect(() => {
    if (activeId == null) return
    const id = requestAnimationFrame(() => centerOn(activeId))
    return () => cancelAnimationFrame(id)
  }, [activeId, centerOn])

  // Wheel: pan; Ctrl/⌘ + wheel (or trackpad pinch): zoom around the cursor. Needs a non-passive listener.
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect()
        zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top)
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // ---- drag to pan (click-through preserved unless the pointer actually moved)
  const drag = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const [dragging, setDragging] = useState(false)

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const v = viewRef.current
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false }
    suppressClick.current = false
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      d.moved = true
      setDragging(true)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }))
  }
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (d.moved) {
      suppressClick.current = true
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    }
    drag.current = null
    setDragging(false)
  }

  const onCanvasKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const stepPx = e.shiftKey ? 160 : 60
    const map: Record<string, () => void> = {
      ArrowLeft: () => setView((v) => ({ ...v, x: v.x + stepPx })),
      ArrowRight: () => setView((v) => ({ ...v, x: v.x - stepPx })),
      ArrowUp: () => setView((v) => ({ ...v, y: v.y + stepPx })),
      ArrowDown: () => setView((v) => ({ ...v, y: v.y - stepPx })),
      '+': () => zoomAt(1.2), '=': () => zoomAt(1.2), '-': () => zoomAt(1 / 1.2), '0': () => fit('reset'),
    }
    const fn = map[e.key]
    if (fn) { e.preventDefault(); fn() }
  }

  // ---- expand / collapse
  const toggle = useCallback((id: number) => {
    if (suppressClick.current) { suppressClick.current = false; return }
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const expandAll = () => setExpanded(new Set([...model.byId.values()].filter((n) => n.children.length).map((n) => n.id)))
  const collapseAll = () => {
    setExpanded(new Set())
    requestAnimationFrame(() => fit('reset'))
  }

  const open = useCallback((id: number) => {
    if (suppressClick.current) { suppressClick.current = false; return }
    navigate(`/people/${id}`)
  }, [navigate])

  // The tree only re-renders when structure/highlight changes — never while panning or zooming.
  const tree = useMemo(() => (
    <div className="oc-tree inline-block">
      <ul>
        {model.roots.map((r) => (
          <Branch key={r.id} node={r} expanded={expanded} matches={matchSet} activeId={activeId} searching={matches.length > 0}
            onToggle={toggle} onOpen={open} />
        ))}
      </ul>
    </div>
  ), [model, expanded, matchSet, activeId, matches.length, toggle, open])

  const allExpanded = expanded.size >= model.managers

  return (
    <Card className="overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="relative w-full max-w-sm">
            <Input icon={<Search />} value={query} placeholder="Search name, role or department…" aria-label="Search the org chart"
              onChange={(e) => onSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1) }
                if (e.key === 'Escape') onSearch('')
              }}
              className={cn(query && 'pr-9')} />
            {query && (
              <button type="button" onClick={() => onSearch('')} aria-label="Clear search"
                className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
                <X className="size-3.5" />
              </button>
            )}
          </div>
          {query && (
            <div className="flex shrink-0 items-center gap-1 text-xs text-muted" aria-live="polite">
              <span className="tabular">{matches.length ? `${Math.min(matchIndex, matches.length - 1) + 1} / ${matches.length}` : 'No matches'}</span>
              <Button variant="ghost" size="icon" className="size-8" disabled={matches.length < 2} onClick={() => step(-1)} aria-label="Previous match"><ChevronUp className="size-4" /></Button>
              <Button variant="ghost" size="icon" className="size-8" disabled={matches.length < 2} onClick={() => step(1)} aria-label="Next match"><ChevronDown className="size-4" /></Button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" icon={<ChevronsUpDown className="size-3.5" />} onClick={expandAll} disabled={allExpanded}>Expand all</Button>
          <Button variant="secondary" size="sm" icon={<ChevronsDownUp className="size-3.5" />} onClick={collapseAll} disabled={expanded.size === 0}>Collapse all</Button>
          <div className="flex items-center rounded-xl border border-border bg-surface-2 p-0.5" role="group" aria-label="Zoom">
            <Button variant="ghost" size="icon" className="size-8" onClick={() => zoomAt(1 / 1.2)} disabled={view.scale <= MIN_SCALE + 0.001} aria-label="Zoom out"><Minus className="size-4" /></Button>
            <span className="w-12 text-center text-xs font-medium tabular">{Math.round(view.scale * 100)}%</span>
            <Button variant="ghost" size="icon" className="size-8" onClick={() => zoomAt(1.2)} disabled={view.scale >= MAX_SCALE - 0.001} aria-label="Zoom in"><Plus className="size-4" /></Button>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <Button variant="ghost" size="icon" className="size-8" onClick={() => fit('fit')} aria-label="Fit to screen" title="Fit to screen"><Maximize className="size-4" /></Button>
            <Button variant="ghost" size="icon" className="size-8" onClick={() => fit('reset')} aria-label="Reset view" title="Reset view (0)"><RotateCcw className="size-4" /></Button>
          </div>
        </div>
      </div>

      {/* Canvas */}
      <div ref={canvasRef} tabIndex={0} role="region" aria-label="Org chart canvas. Drag or use arrow keys to pan, plus and minus to zoom."
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={onCanvasKey}
        className={cn('relative h-[calc(100dvh-15rem)] min-h-[460px] touch-none overflow-hidden bg-surface-2 select-none focus-visible:outline-offset-[-2px]',
          dragging ? 'cursor-grabbing' : 'cursor-grab')}
        style={{
          backgroundImage: 'radial-gradient(circle, color-mix(in oklab, var(--color-muted) 28%, transparent) 1px, transparent 1px)',
          backgroundSize: `${20 * view.scale}px ${20 * view.scale}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}>
        <div ref={contentRef} className="absolute top-0 left-0 origin-top-left will-change-transform"
          style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`, transition: dragging ? 'none' : 'transform 120ms ease-out' }}>
          {tree}
        </div>
        <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-lg border border-border bg-surface/90 px-2.5 py-1.5 text-[11px] text-muted backdrop-blur sm:block">
          Drag to pan · Ctrl + scroll to zoom · Click a card to open profile
        </div>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- branches & cards
interface BranchProps {
  node: TreeNode
  expanded: Set<number>
  matches: Set<number>
  activeId: number | null
  searching: boolean
  onToggle: (id: number) => void
  onOpen: (id: number) => void
}

function Branch({ node, expanded, matches, activeId, searching, onToggle, onOpen }: BranchProps) {
  const isOpen = node.children.length > 0 && expanded.has(node.id)
  const leafGroup = isOpen && node.children.length >= LEAF_GROUP_MIN && node.children.every((c) => c.children.length === 0)
  const cols = Math.min(3, Math.ceil(node.children.length / 5))
  return (
    <li>
      <NodeCard node={node} isOpen={isOpen} match={matches.has(node.id)} active={activeId === node.id} dim={searching && !matches.has(node.id)}
        onToggle={onToggle} onOpen={onOpen} />
      {isOpen && (leafGroup ? (
        <ul>
          <li>
            <div className="grid gap-2 rounded-2xl border border-dashed border-border bg-surface/60 p-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {node.children.map((c) => (
                <NodeCard key={c.id} node={c} compact isOpen={false} match={matches.has(c.id)} active={activeId === c.id} dim={searching && !matches.has(c.id)}
                  onToggle={onToggle} onOpen={onOpen} />
              ))}
            </div>
          </li>
        </ul>
      ) : (
        <ul>
          {node.children.map((c) => (
            <Branch key={c.id} node={c} expanded={expanded} matches={matches} activeId={activeId} searching={searching} onToggle={onToggle} onOpen={onOpen} />
          ))}
        </ul>
      ))}
    </li>
  )
}

function NodeCard({ node, isOpen, match, active, dim, compact, onToggle, onOpen }: {
  node: TreeNode; isOpen: boolean; match: boolean; active: boolean; dim: boolean; compact?: boolean
  onToggle: (id: number) => void; onOpen: (id: number) => void
}) {
  const reports = node.children.length
  return (
    <div data-node-id={node.id}
      className={cn('group relative w-56 rounded-2xl border bg-surface text-left shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition-[box-shadow,opacity,transform,border-color] duration-200',
        compact && 'w-52',
        active ? 'border-brand-500 shadow-lg ring-4 ring-brand-500/25' : match ? 'border-amber-400 ring-2 ring-amber-400/40' : 'border-border hover:border-brand-300 hover:shadow-md',
        dim && 'opacity-45')}>
      <button type="button" onClick={() => onOpen(node.id)} aria-label={`${node.name}, ${node.designation}. Open profile`}
        className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left focus-visible:outline-offset-[-2px]">
        <Avatar id={node.id} name={node.name} size={compact ? 'sm' : 'md'} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold group-hover:text-brand-700 dark:group-hover:text-brand-300">{node.name}</div>
          <div className="truncate text-xs text-muted">{node.designation}</div>
          {!compact && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <Badge tone={deptTone(node.department)} className="max-w-full truncate">{node.department}</Badge>
              {node.status !== 'Active' && <StatusBadge status={node.status} />}
            </div>
          )}
        </div>
      </button>
      {reports > 0 && (
        <button type="button" onClick={() => onToggle(node.id)} aria-expanded={isOpen}
          aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${plural(reports, 'direct report')} of ${node.name}`}
          title={`${plural(reports, 'direct report')} · team of ${node.teamSize}`}
          className={cn('absolute -bottom-3 left-1/2 z-10 inline-flex h-6 -translate-x-1/2 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-semibold shadow-sm transition-colors tabular',
            isOpen ? 'border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-brand-200'
              : 'border-border bg-surface text-fg hover:border-brand-300 hover:text-brand-700 dark:hover:text-brand-300')}>
          <Users className="size-3" />{reports}
          {isOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- skeleton
function SkeletonBox() {
  return (
    <div className="flex w-52 items-center gap-3 rounded-2xl border border-border bg-surface p-3">
      <Skeleton className="size-10 rounded-full" />
      <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
    </div>
  )
}

function ChartSkeleton() {
  return (
    <Card className="overflow-hidden" aria-busy="true" aria-label="Loading org chart">
      <div className="flex gap-2 border-b border-border p-3"><Skeleton className="h-9.5 w-72" /><div className="flex-1" /><Skeleton className="h-8 w-48" /></div>
      <div className="flex h-[calc(100dvh-15rem)] min-h-[460px] flex-col items-center gap-10 bg-surface-2 pt-10">
        <SkeletonBox />
        <div className="flex gap-6"><SkeletonBox /><SkeletonBox /><span className="hidden md:block"><SkeletonBox /></span></div>
        <div className="hidden gap-6 lg:flex"><SkeletonBox /><SkeletonBox /><SkeletonBox /><SkeletonBox /></div>
      </div>
    </Card>
  )
}
