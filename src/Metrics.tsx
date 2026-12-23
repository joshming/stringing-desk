import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Download, Printer } from 'lucide-react'
import type { InventoryItem, Job } from './App'

type Reel = { string_name: string | null; colour: string; cost: number | null; opened_at: string | null; estimated: boolean }
type DatedJob = Job & { date: Date; string: string; brand: string; pounds: number | null }
type Group = { label: string; jobs: number; revenue: number; pounds: number[] }
type Period = { label: string; name: string; jobs: number; revenue: number; reelCost: number }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const KNOWN_BRANDS = ['Yonex', 'Victor', 'Li-Ning', 'Ashaway', 'Gosen', 'Kizuna', 'Apacs', 'Kumpoo', 'Kawasaki', 'Mizuno']
const currency = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })
const money = (value: number) => currency.format(value)
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const customerKey = (job: Job) => `${(job.customer_name || '').toLowerCase()}|${job.phone_number || ''}`

// The API stores UTC times without a zone. Dates here are in the viewer's own time zone.
const parseDate = (value: string) => new Date(/Z|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`)

// Tension is free text: "26", "26 lbs", "24x26" (averaged) and "11.5 kg" are all understood.
function parsePounds(text: string): number | null {
  const scale = /kg|kilo/i.test(text) ? 2.20462 : 1
  const values = (text.match(/\d+(\.\d+)?/g) ?? []).map((value) => Number(value) * scale).filter((value) => value >= 15 && value <= 40).slice(0, 2)
  return values.length ? sum(values) / values.length : null
}

const averagePounds = (values: number[]) => values.length ? `${(sum(values) / values.length).toFixed(1)} lbs` : '–'

function groupBy(jobs: DatedJob[], label: (job: DatedJob) => string): Group[] {
  const groups = new Map<string, Group>()
  jobs.forEach((job) => {
    const name = label(job).trim().replace(/\s+/g, ' ')
    const group = groups.get(name.toLowerCase()) ?? { label: name, jobs: 0, revenue: 0, pounds: [] }
    group.jobs += 1; group.revenue += job.total
    if (job.pounds !== null) group.pounds.push(job.pounds)
    groups.set(name.toLowerCase(), group)
  })
  return [...groups.values()].sort((a, b) => b.jobs - a.jobs || b.revenue - a.revenue || a.label.localeCompare(b.label))
}

function csvCell(value: string | number) {
  // A leading quote stops spreadsheets from running text such as "=1+1" as a formula.
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)
  return `"${text.replace(/"/g, '""')}"`
}

function downloadJobs(jobs: DatedJob[], year: number) {
  const rows = [['Date', 'Customer', 'Racket', 'String', 'Colour', 'Tension', 'String supplied by', 'Location', 'Status', 'Total (CAD)'],
    ...[...jobs].sort((a, b) => a.date.getTime() - b.date.getTime()).map((job) => [job.date.toLocaleDateString('en-CA'), job.customer_name || 'Unnamed customer', job.racket_model, job.string, job.colour, job.tension, job.uses_inventory ? 'You' : 'Customer', job.location, job.status, job.total.toFixed(2)])]
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url; link.download = `stringing-jobs-${year}.csv`; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function printSummary(year: number) {
  const title = document.title
  document.title = `Stringing summary ${year}` // becomes the PDF's file name
  window.print()
  document.title = title
}

export default function Metrics({ jobs, inventory, loading }: { jobs: Job[]; inventory: InventoryItem[]; loading: boolean }) {
  const [now] = useState(() => new Date())
  const thisYear = now.getFullYear()
  const [view, setView] = useState<'overview' | 'summary'>('overview')
  const [selected, setSelected] = useState<number | 'all'>(thisYear)
  const [reels, setReels] = useState<Reel[] | null>(null)
  const [reelError, setReelError] = useState(false)

  useEffect(() => {
    fetch('/api/reel-costs').then((response) => { if (!response.ok) throw new Error(); return response.json() }).then(setReels).catch(() => setReelError(true))
  }, [])

  const dated = useMemo<DatedJob[]>(() => {
    // Customers' own strings are typed by hand, so "BG80" is matched to "Yonex BG80" when only one string has that model.
    const byName = new Map(inventory.map((item) => [item.string_name.toLowerCase(), item]))
    const byModel = new Map<string, InventoryItem | null>()
    inventory.forEach((item) => { const key = item.model.toLowerCase(); byModel.set(key, byModel.has(key) ? null : item) })
    return jobs.map((job) => {
      const name = job.string_name.trim().toLowerCase()
      const item = byName.get(name) ?? byModel.get(name)
      const brand = item?.brand || KNOWN_BRANDS.find((known) => name.startsWith(`${known.toLowerCase()} `)) || 'Brand not known'
      return { ...job, date: parseDate(job.created_at), string: item?.string_name ?? job.string_name, brand, pounds: parsePounds(job.tension) }
    })
  }, [jobs, inventory])

  const years = useMemo(() => [...new Set([thisYear, ...dated.map((job) => job.date.getFullYear())])].sort((a, b) => b - a), [dated, thisYear])
  const year = view === 'summary' && selected === 'all' ? thisYear : selected

  const data = useMemo(() => {
    const inPeriod = (date: Date) => year === 'all' || date.getFullYear() === year
    const current = dated.filter((job) => inPeriod(job.date))
    const datedReels = (reels ?? []).filter((reel) => reel.opened_at !== null).map((reel) => ({ ...reel, date: parseDate(reel.opened_at!) }))
    const currentReels = datedReels.filter((reel) => inPeriod(reel.date))
    const undated = (reels ?? []).filter((reel) => reel.opened_at === null)
    const countedReels = year === 'all' ? [...currentReels, ...undated] : currentReels

    const bucket = (label: string, name: string, matches: (date: Date) => boolean): Period => {
      const matching = current.filter((job) => matches(job.date))
      return { label, name, jobs: matching.length, revenue: sum(matching.map((job) => job.total)), reelCost: sum(currentReels.filter((reel) => matches(reel.date)).map((reel) => reel.cost ?? 0)) }
    }
    const periods = year === 'all'
      ? [...years].reverse().map((value) => bucket(String(value), String(value), (date) => date.getFullYear() === value))
      : MONTHS.map((name, month) => bucket(name.slice(0, 3), name, (date) => date.getMonth() === month))

    // Part of this year is compared with the same part of last year.
    let previous: { label: string; jobs: number; revenue: number } | null = null
    if (year !== 'all') {
      const cutoff = new Date(now); cutoff.setFullYear(year - 1)
      const earlier = dated.filter((job) => job.date.getFullYear() === year - 1 && (year !== thisYear || job.date <= cutoff))
      if (earlier.length) previous = { label: year === thisYear ? `same time in ${year - 1}` : String(year - 1), jobs: earlier.length, revenue: sum(earlier.map((job) => job.total)) }
    }

    const firstJob = new Map<string, Date>()
    dated.forEach((job) => { const first = firstJob.get(customerKey(job)); if (!first || job.date < first) firstJob.set(customerKey(job), job.date) })
    const customers = new Map<string, Group>()
    current.forEach((job) => {
      const group = customers.get(customerKey(job)) ?? { label: job.customer_name || job.phone_number || 'Unnamed customer', jobs: 0, revenue: 0, pounds: [] }
      group.jobs += 1; group.revenue += job.total; customers.set(customerKey(job), group)
    })

    const pounds = current.flatMap((job) => job.pounds === null ? [] : [job.pounds])
    const rounded = pounds.map(Math.round)
    const low = Math.min(...rounded), high = Math.max(...rounded)
    const tensions = rounded.length ? Array.from({ length: high - low + 1 }, (_, index) => ({ label: String(low + index), count: rounded.filter((value) => value === low + index).length })) : []

    const revenue = sum(current.map((job) => job.total))
    const open = current.filter((job) => job.status === 'Open')
    const supplied = current.filter((job) => !job.uses_inventory).length
    return {
      jobs: current, periods, previous, revenue, pounds, tensions,
      unreadTensions: current.length - pounds.length,
      reelCost: sum(countedReels.map((reel) => reel.cost ?? 0)),
      reelsWithoutCost: countedReels.filter((reel) => reel.cost === null).length,
      estimatedReels: currentReels.some((reel) => reel.estimated && reel.cost !== null),
      undatedCost: year === 'all' ? 0 : sum(undated.map((reel) => reel.cost ?? 0)),
      openJobs: open.length, openRevenue: sum(open.map((job) => job.total)),
      newCustomers: [...customers.keys()].filter((key) => inPeriod(firstJob.get(key)!)).length,
      customers: [...customers.values()].sort((a, b) => b.revenue - a.revenue || b.jobs - a.jobs),
      strings: groupBy(current, (job) => job.string),
      brands: groupBy(current, (job) => job.brand),
      stock: groupBy(current.filter((job) => job.uses_inventory), (job) => `${job.string} · ${job.colour}`),
      rackets: groupBy(current.filter((job) => job.racket_model !== 'Racket model not provided'), (job) => job.racket_model),
      locations: groupBy(current, (job) => job.location),
      source: [{ label: 'Your string', jobs: current.length - supplied }, { label: "Customer's own", jobs: supplied }],
    }
  }, [dated, reels, year, years, now, thisYear])

  const change = (value: number, before: number | undefined) => {
    if (!data.previous || !before) return null
    const percent = Math.round((value - before) / before * 100)
    return `${percent > 0 ? '▲' : percent < 0 ? '▼' : ''} ${percent === 0 ? 'Same as' : `${Math.abs(percent)}% ${percent > 0 ? 'more' : 'less'} than`} ${data.previous.label}`.trim()
  }
  const reelsReady = reels !== null
  const pendingCost = reelError ? 'Not available' : '…'
  const tiles = <div className="metric-tiles">
    <Tile label="Rackets strung" value={String(data.jobs.length)} note={change(data.jobs.length, data.previous?.jobs)} />
    <Tile label="Revenue" value={money(data.revenue)} note={change(data.revenue, data.previous?.revenue)} />
    <Tile label="Spent on reels" value={reelsReady ? money(data.reelCost) : pendingCost} note={data.reelsWithoutCost > 0 ? `${plural(data.reelsWithoutCost, 'reel')} with no cost entered` : null} />
    <Tile label="Revenue minus reels" value={reelsReady ? money(data.revenue - data.reelCost) : pendingCost} />
    <Tile label="Average per racket" value={data.jobs.length ? money(data.revenue / data.jobs.length) : '–'} />
    <Tile label="Customers" value={String(data.customers.length)} note={year === 'all' ? null : `${data.newCustomers} new, ${data.customers.length - data.newCustomers} returning`} />
  </div>

  const notes = [
    data.openJobs > 0 && `Revenue includes ${plural(data.openJobs, 'open job')} worth ${money(data.openRevenue)}.`,
    data.unreadTensions > 0 && `${plural(data.unreadTensions, 'job')} had a tension that could not be read as pounds or kilograms, so tension figures leave ${data.unreadTensions === 1 ? 'it' : 'them'} out.`,
    data.estimatedReels && 'A reel counts on the day you pressed Restock. The first reel of each colour counts on the day of its first job, because its purchase date is not stored.',
    data.undatedCost > 0 && `${money(data.undatedCost)} of unused reels is not counted, because those reels have no jobs or restock date yet.`,
    reelError && 'Reel costs could not be loaded. Refresh the page to try again.',
  ].filter((note): note is string => Boolean(note))
  const noteList = notes.length > 0 && <ul className="metric-notes">{notes.map((note) => <li key={note}>{note}</li>)}</ul>

  const empty = <div className="card metric-card empty-state"><strong>{loading ? 'Loading your jobs...' : `No jobs ${year === 'all' ? 'yet' : `in ${year}`}`}</strong>{!loading && <span>Jobs are counted by the date you added them.</span>}</div>

  return <section className="metrics-page">
    <div className="metric-controls no-print">
      <div className="metric-views">
        <button type="button" aria-pressed={view === 'overview'} onClick={() => setView('overview')}>Overview</button>
        <button type="button" aria-pressed={view === 'summary'} onClick={() => setView('summary')}>Year-end summary</button>
      </div>
      <label>{view === 'summary' ? 'Year' : 'Period'}<select value={year} onChange={(event) => setSelected(event.target.value === 'all' ? 'all' : Number(event.target.value))}>{years.map((value) => <option key={value} value={value}>{value}</option>)}{view === 'overview' && <option value="all">All time</option>}</select></label>
      {view === 'summary' && year !== 'all' && data.jobs.length > 0 && <div className="metric-actions"><button type="button" onClick={() => printSummary(year)}><Printer size={14} /> Print or save as PDF</button><button type="button" onClick={() => downloadJobs(data.jobs, year)}><Download size={14} /> Download jobs (CSV)</button></div>}
    </div>
    {data.jobs.length === 0 ? empty : view === 'overview' || year === 'all' ? <>
      {tiles}
      <div className="metric-grid">
        <Card title={`Rackets by ${year === 'all' ? 'year' : 'month'}`}><Columns items={data.periods.map((period) => ({ label: period.label, value: period.jobs, tip: `${period.name}: ${plural(period.jobs, 'racket')}` }))} format={String} /></Card>
        <Card title={`Revenue by ${year === 'all' ? 'year' : 'month'}`}><Columns items={data.periods.map((period) => ({ label: period.label, value: period.revenue, tip: `${period.name}: ${money(period.revenue)}` }))} format={(value) => `$${Math.round(value).toLocaleString('en-CA')}`} /></Card>
        <Card title="Most used strings" hint="Rackets strung, average tension and revenue"><Bars items={data.strings.map((group) => ({ ...group, detail: `${averagePounds(group.pounds)} · ${money(group.revenue)}` }))} /></Card>
        <Card title="Tension" hint={`Rackets at each tension, in lbs. Average ${averagePounds(data.pounds)}`}>{data.tensions.length ? <Columns items={data.tensions.map((bin) => ({ label: bin.label, value: bin.count, tip: `${bin.label} lbs: ${plural(bin.count, 'racket')}` }))} format={String} /> : <p className="metric-hint">No readable tensions yet.</p>}</Card>
        <Card title="Stock used" hint="Your own string by colour, to help you reorder"><Bars items={data.stock} /></Card>
        <Card title="Brands"><Bars items={data.brands} /></Card>
        <Card title="Rackets you see most"><Bars items={data.rackets} /></Card>
        <Card title="Locations"><Bars items={data.locations.map((group) => ({ ...group, detail: money(group.revenue) }))} /></Card>
        <Card title="Top customers" hint="By revenue"><Bars items={data.customers.map((group) => ({ ...group, detail: plural(group.jobs, 'racket') }))} value={(group) => group.revenue ?? 0} format={money} /></Card>
        <Card title="Who supplies the string"><Bars items={data.source} format={(count) => `${count} (${Math.round(count / data.jobs.length * 100)}%)`} /></Card>
      </div>
      {noteList}
    </> : <article className="card year-summary">
      <p className="eyebrow">STRINGING DESK</p>
      <h2>{year} year-end summary</h2>
      <p className="metric-hint">{year === thisYear ? `January 1 to ${now.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })}. The year is not over yet.` : `January 1 to December 31, ${year}.`}</p>
      {tiles}
      <h3>Highlights</h3>
      <Highlights data={data} />
      <h3>Month by month</h3>
      <Table head={['Month', 'Rackets', 'Revenue', 'Reels', 'Revenue minus reels']} rows={data.periods.map((period) => [period.name, String(period.jobs), money(period.revenue), reelsReady ? money(period.reelCost) : pendingCost, reelsReady ? money(period.revenue - period.reelCost) : pendingCost])} foot={['Total', String(data.jobs.length), money(data.revenue), reelsReady ? money(data.reelCost) : pendingCost, reelsReady ? money(data.revenue - data.reelCost) : pendingCost]} />
      <h3>Strings</h3>
      <Table head={['String', 'Rackets', 'Average tension', 'Revenue']} rows={data.strings.map((group) => [group.label, String(group.jobs), averagePounds(group.pounds), money(group.revenue)])} />
      <h3>Locations</h3>
      <Table head={['Location', 'Rackets', 'Revenue']} rows={data.locations.map((group) => [group.label, String(group.jobs), money(group.revenue)])} />
      {noteList}
    </article>}
  </section>
}

function Highlights({ data }: { data: { periods: Period[]; strings: Group[]; rackets: Group[]; customers: Group[]; tensions: { label: string; count: number }[] } }) {
  const busiest = data.periods.reduce((best, period) => period.jobs > best.jobs ? period : best)
  const tension = data.tensions.length ? data.tensions.reduce((best, bin) => bin.count > best.count ? bin : best) : null
  const string = data.strings[0], racket = data.rackets[0], customer = data.customers[0]
  const items: [string, string, string][] = [['Busiest month', busiest.name, plural(busiest.jobs, 'racket')]]
  if (string) items.push(['Most used string', string.label, plural(string.jobs, 'racket')])
  if (tension) items.push(['Most common tension', `${tension.label} lbs`, plural(tension.count, 'racket')])
  if (racket) items.push(['Most common racket', racket.label, plural(racket.jobs, 'time')])
  if (customer) items.push(['Top customer', customer.label, `${money(customer.revenue)} over ${plural(customer.jobs, 'racket')}`])
  return <dl className="metric-highlights">{items.map(([label, value, detail]) => <div key={label}><dt>{label}</dt><dd>{value}<small>{detail}</small></dd></div>)}</dl>
}

function Tile({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return <div className="metric-tile"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <section className="card metric-card"><h3>{title}</h3>{hint && <p className="metric-hint">{hint}</p>}{children}</section>
}

function Columns({ items, format }: { items: { label: string; value: number; tip: string }[]; format: (value: number) => string }) {
  const highest = Math.max(...items.map((item) => item.value))
  const peak = items.findIndex((item) => item.value === highest)
  // Only the peak is labelled; hover, focus or tap shows the rest.
  return <div className="columns" role="list">{items.map((item, index) => <div className="column" role="listitem" tabIndex={0} key={item.label} aria-label={item.tip} data-tip={item.tip}><div className="column-plot">{index === peak && highest > 0 && <span className="column-value">{format(item.value)}</span>}<i style={{ height: highest > 0 ? `${item.value / highest * 100}%` : 0 }} /></div><span className="column-label">{item.label}</span></div>)}</div>
}

type BarItem = { label: string; jobs: number; revenue?: number; detail?: string }
function Bars({ items, value = (item) => item.jobs, format = String }: { items: BarItem[]; value?: (item: BarItem) => number; format?: (value: number) => string }) {
  const [showAll, setShowAll] = useState(false)
  const limit = 6
  const highest = Math.max(1, ...items.map(value))
  if (items.length === 0) return <p className="metric-hint">Nothing to show yet.</p>
  return <><ul className="bars">{(showAll ? items : items.slice(0, limit)).map((item, index) => <li key={`${index}-${item.label}`}><div className="bar-text"><span>{item.label}{item.detail && <small>{item.detail}</small>}</span><b>{format(value(item))}</b></div><div className="bar-track"><i style={{ width: `${value(item) / highest * 100}%` }} /></div></li>)}</ul>{items.length > limit && <button type="button" className="bars-more" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${items.length}`}</button>}</>
}

function Table({ head, rows, foot }: { head: string[]; rows: string[][]; foot?: string[] }) {
  return <div className="metric-table"><table><thead><tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row[0]}>{row.map((cell, index) => index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}</tbody>{foot && <tfoot><tr>{foot.map((cell, index) => index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>)}</tr></tfoot>}</table></div>
}
