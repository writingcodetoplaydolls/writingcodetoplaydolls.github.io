// A tree on a time axis: the author at the root, each of their texts a node on a branch off the trunk
// at the height of its year, the oldest at the bottom, the newest at the top. Texts from the same
// year fan around the trunk; each later year turns the fan by the golden angle so branches do not
// stack. Undated texts hang on a short side branch at the root end. The root can sit above the
// newest year (an inverted tree, hanging down into the past) or below the oldest (a tree growing up).
// Pure geometry, no Three objects.
//
//   const lay = layoutTree(works, { rootAt: 'top', yearStep: 0.6, reach: 1.6 })
//   lay.root      {x,y,z}                              where the author sits
//   lay.trunk     { from, to }                         the trunk, root end first
//   lay.years     [{ year, y }]                        one tick per year that has a text
//   lay.nodes     [{ work, year, angle, x, y, z, anchor }]   anchor = where the branch leaves the trunk
//   lay.bounds    { minY, maxY, radius }
// works: [{ id, year: number|null, size }]; size only orders the texts within a year, largest first.
//
//   fan(center, n, { radius, drop })  ->  n points on a flat spiral disc below a node, for its leaves

const GOLDEN = Math.PI * (3 - Math.sqrt(5))     // 2.39996 rad

export function layoutTree(works, { rootAt = 'top', yearStep = 0.6, reach = 1.6, rootGap = 2.0, undatedGap = 1.0 } = {}) {
  const dated = works.filter(w => Number.isFinite(w.year))
  const undated = works.filter(w => !Number.isFinite(w.year))
  const years = [...new Set(dated.map(w => w.year))].sort((a, b) => a - b)
  const y0 = years[0] ?? 0, y1 = years[years.length - 1] ?? 0
  const yOf = year => (year - y0) * yearStep                       // oldest at 0, newest highest
  const top = yOf(y1)
  const root = rootAt === 'top' ? { x: 0, y: top + rootGap, z: 0 } : { x: 0, y: -rootGap, z: 0 }
  const tip = rootAt === 'top' ? { x: 0, y: 0, z: 0 } : { x: 0, y: top, z: 0 }

  const nodes = []
  for (const year of years) {
    const group = dated.filter(w => w.year === year).sort((a, b) => b.size - a.size)
    const n = group.length, turn = (year - y0) * GOLDEN
    group.forEach((w, i) => {
      const angle = turn + (i / n) * Math.PI * 2
      const r = reach * (n === 1 ? 1 : 0.85 + 0.3 * (i % 2))     // alternate reach so neighbours in a crowded year stay apart
      const y = yOf(year)
      nodes.push({ work: w, year, angle, x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, anchor: { x: 0, y, z: 0 } })
    })
  }
  undated.forEach((w, i) => {
    const angle = Math.PI * 0.75 + i * 0.7, r = reach * 0.8
    const y = root.y + (rootAt === 'top' ? -undatedGap : undatedGap)
    nodes.push({ work: w, year: null, angle, x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, anchor: { x: 0, y, z: 0 } })
  })

  const ys = [root.y, tip.y, ...nodes.map(n => n.y)]
  return {
    root, tip, trunk: { from: root, to: tip },
    years: years.map(year => ({ year, y: yOf(year) })),
    nodes,
    bounds: { minY: Math.min(...ys), maxY: Math.max(...ys), radius: reach * 1.15 },
  }
}

// n points on a flat Fermat spiral below a node: evenly filled, the first point nearest the centre.
export function fan(center, n, { radius = 0.6, drop = 0.35 } = {}) {
  const out = []
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN, r = radius * Math.sqrt((i + 0.5) / Math.max(n, 1))
    out.push({ x: center.x + Math.cos(a) * r, y: center.y - drop, z: center.z + Math.sin(a) * r })
  }
  return out
}
