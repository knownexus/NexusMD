// widget-sync.js — home widgets for account sync: the content of each widget (`{ id, type, config }`, shared per
// profile) apart from where it sits on this device (order and width). Pure functions over the `homeWidgets` list kept
// in tweaks; account-sync-state.js reads and writes through them.

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const WIDTHS = new Set(['half', 'full'])

/** A widget's id as a string, or null when it has none that can be synced. */
export function widgetIdOf(w) {
  if (!isPlainObject(w)) return null
  if (typeof w.id === 'string') return w.id || null
  return Number.isFinite(w.id) ? String(w.id) : null
}

/** The widget without its width (where it sits, not what it is). */
export function widgetContent(w) {
  const config = isPlainObject(w.config) ? { ...w.config } : {}
  delete config.width
  return { ...w, config }
}

/** One record per widget with an id (the first of a duplicated id), and this device's placement of them. */
export function splitWidgets(list) {
  const records = new Map()
  const placement = { order: [], widths: {} }
  if (!Array.isArray(list)) return { records, placement }
  for (const w of list) {
    const id = widgetIdOf(w)
    if (!id || records.has(id)) continue
    records.set(id, widgetContent(w))
    placement.order.push(id)
    const width = w.config && w.config.width
    if (WIDTHS.has(width)) placement.widths[id] = width
  }
  return { records, placement }
}

/** The list with one widget set (in place, keeping this device's width), appended when new, or removed (`widget` null). */
export function applyWidget(list, widgetId, widget) {
  const out = Array.isArray(list) ? [...list] : []
  const i = out.findIndex((x) => widgetIdOf(x) === widgetId)
  if (widget == null) {
    if (i >= 0) out.splice(i, 1)
    return out
  }
  const content = widgetContent(widget)
  if (i < 0) {
    out.push(content)
    return out
  }
  const width = out[i] && out[i].config && out[i].config.width
  out[i] = WIDTHS.has(width) ? { ...content, config: { ...content.config, width } } : content
  return out
}

/** The list in this device's order and widths. Widgets the placement does not name keep their place after the named ones. */
export function applyPlacement(list, placement) {
  const items = Array.isArray(list) ? list : []
  const order = isPlainObject(placement) && Array.isArray(placement.order) ? placement.order.map(String) : []
  const widths = isPlainObject(placement) && isPlainObject(placement.widths) ? placement.widths : {}
  const rank = new Map(order.map((id, i) => [id, i]))
  const rankOf = (w) => { const id = widgetIdOf(w); return id != null && rank.has(id) ? rank.get(id) : Infinity }
  return items
    .map((w, i) => ({ w, i, r: rankOf(w) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ w, r }) => {
      if (r === Infinity) return w
      const id = widgetIdOf(w)
      const config = isPlainObject(w.config) ? { ...w.config } : {}
      if (WIDTHS.has(widths[id])) config.width = widths[id]
      else delete config.width
      return { ...w, config }
    })
}
