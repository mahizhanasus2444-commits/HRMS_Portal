/**
 * Offline demo data. Used instead of the API on front-end-only deployments (Vercel) and for the offline
 * sign-in. data.json holds GET responses recorded from the local demo server (fictional seed data); it is
 * loaded lazily as its own chunk, so it costs nothing until the first request.
 *
 * Refresh it by running the API with seed data and re-running the capture script (see README).
 */
type Store = Record<string, unknown>

let store: Promise<Store> | null = null
const load = () => (store ??= import('./data.json').then((m) => m.default as Store))

/** Starts downloading the demo data early (e.g. on the login page) so the first screen is instant. */
export function preloadMock() { void load() }

const pathOf = (url: string) => url.split('?')[0].replace(/\/$/, '')
const paramsOf = (url: string) => new URLSearchParams(url.split('?')[1] ?? '')
/** /api/tasks/12/logs -> /api/tasks/:n/logs */
const shapeOf = (path: string) => path.replace(/\/\d+(?=\/|$)/g, '/:n')

const clone = <T>(v: unknown) => (v === undefined || v === null ? v : structuredClone(v)) as T

/** Picks the recorded URL whose query string shares the most parameters with the requested one. */
function bestMatch(keys: string[], url: string) {
  const want = paramsOf(url)
  let best = keys[0]
  let score = -1
  for (const k of keys) {
    const have = paramsOf(k)
    let s = 0
    for (const [name, value] of want) {
      if (have.get(name) === value) s += 2
      else if (have.has(name)) s += 1
    }
    if (s > score) { score = s; best = k }
  }
  return best
}

export class MockMiss extends Error {}

export async function mockGet<T>(url: string): Promise<T> {
  const data = await load()
  if (url in data) return clone<T>(data[url])

  const path = pathOf(url)
  const samePath = Object.keys(data).filter((k) => pathOf(k) === path)
  if (samePath.length) return clone<T>(data[bestMatch(samePath, url)])

  // Detail pages for records that were not recorded: serve another record of the same kind.
  const shape = shapeOf(path)
  const sameShape = Object.keys(data).filter((k) => shapeOf(pathOf(k)) === shape)
  if (sameShape.length) return clone<T>(data[bestMatch(sameShape, url)])

  throw new MockMiss(url)
}

let nextId = 100_000

/** Writes are accepted but not stored: the demo has no database. */
export async function mockWrite<T>(method: string, body: unknown): Promise<T> {
  if (method === 'DELETE' || method === 'PUT') return undefined as T
  const fields = body && typeof body === 'object' && !(body instanceof FormData) ? body : {}
  return { id: nextId++, ...fields } as T
}
