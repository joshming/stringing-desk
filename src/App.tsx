import { FormEvent, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronRight, CircleHelp, ClipboardList, MapPin, Pencil, Plus, Search, SlidersHorizontal, Trash2, UserRound, X } from 'lucide-react'
import Metrics from './Metrics'

export type Job = {
  id: number
  customer_name: string | null
  phone_number: string | null
  racket_model: string
  string_name: string
  colour: string
  tension: string
  pickup_date: string
  location: string
  total: number
  uses_inventory: boolean
  status: 'Open' | 'Complete'
  notes: string
  created_at: string
}

type StringingItem = { racket_model: string; string_name: string; colour: string; tension: string; total: string; uses_inventory: boolean }
export type InventoryItem = { id: number; string_name: string; brand: string; model: string; colours: string[]; used_by_colour: Record<string, number>; size_by_colour: Record<string, number>; cost_by_colour: Record<string, number | null>; total_spent: number; remaining_by_colour: Record<string, number> }
type Customer = { customer_name: string; phone_number: string }
type Location = { id: number; name: string }
type CustomerNote = { id: number; customer_name: string; phone_number: string; note: string; created_at: string }
type FormState = { customer_name: string; phone_number: string; pickup_date: string; location: string; notes: string; rackets: StringingItem[] }

const API_URL = '/api'
const defaultLocations = ['Sheridan Centre', "Battaglia's", 'Stoney Creek']
const commonBrands = ['Yonex', 'Victor', 'Li-Ning', 'Ashaway', 'Gosen', 'Kizuna']
const newRacket = (): StringingItem => ({ racket_model: '', string_name: '', colour: '', tension: '', total: '', uses_inventory: true })
const blankForm: FormState = { customer_name: '', phone_number: '', pickup_date: '', location: defaultLocations[0], notes: '', rackets: [newRacket()] }

function formatDate(date: string) {
  if (!date) return 'No pickup date'
  return new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T12:00:00`))
}

// Customers are told apart by name, ignoring case, and phone number.
function customerKey(customer: { customer_name: string | null; phone_number: string | null }) {
  return `${(customer.customer_name || '').trim().toLowerCase()}|${(customer.phone_number || '').trim()}`
}

// Note times are saved in UTC.
function formatNoteDate(createdAt: string) {
  return new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${createdAt}Z`))
}

function initials(job: Job) {
  const label = job.customer_name || job.phone_number || 'New customer'
  return label.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

export default function App() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [locations, setLocations] = useState<Location[]>(defaultLocations.map((name, id) => ({ id, name })))
  const [form, setForm] = useState<FormState>(blankForm)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'All' | 'Open' | 'Complete'>('All')
  const [stringFilter, setStringFilter] = useState('All string types')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [inventoryBrand, setInventoryBrand] = useState('')
  const [inventoryModel, setInventoryModel] = useState('')
  const [inventoryColours, setInventoryColours] = useState('')
  const [activeTab, setActiveTab] = useState<'jobs' | 'inventory' | 'customers' | 'locations' | 'metrics'>('jobs')
  const [locationName, setLocationName] = useState('')
  const [editingLocationId, setEditingLocationId] = useState<number | null>(null)
  const [editingLocationName, setEditingLocationName] = useState('')
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null)
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false)
  const [editingInventoryId, setEditingInventoryId] = useState<number | null>(null)
  const [editingInventoryBrand, setEditingInventoryBrand] = useState('')
  const [editingInventoryModel, setEditingInventoryModel] = useState('')
  const [editingInventoryColours, setEditingInventoryColours] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [customerNotes, setCustomerNotes] = useState<CustomerNote[]>([])
  const jobsPerPage = 8
  // Kept here so they survive switching tabs.
  const [collapsedBrands, setCollapsedBrands] = useState<Record<string, boolean>>({})
  const [brandPages, setBrandPages] = useState<Record<string, number>>({})
  const stringsPerPage = 3

  const loadJobs = async () => {
    try {
      const [jobsResponse, inventoryResponse, locationsResponse, notesResponse] = await Promise.all([fetch(`${API_URL}/jobs`), fetch(`${API_URL}/inventory`), fetch(`${API_URL}/locations`), fetch(`${API_URL}/customer-notes`)] )
      if (!jobsResponse.ok || !inventoryResponse.ok || !locationsResponse.ok || !notesResponse.ok) throw new Error('Could not load desk data')
      setJobs(await jobsResponse.json()); setInventory(await inventoryResponse.json()); setLocations(await locationsResponse.json()); setCustomerNotes(await notesResponse.json())
    } catch {
      setError('The desk could not load your data. Refresh the page to try again.')
    } finally { setLoading(false) }
  }

  useEffect(() => { void loadJobs() }, [])
  // Keep the form on a location that exists, since the defaults can be renamed or removed.
  useEffect(() => {
    if (locations.length > 0 && !locations.some((location) => location.name === form.location)) setForm((current) => ({ ...current, location: locations[0].name }))
  }, [locations, form.location])

  const visibleJobs = useMemo(() => jobs.filter((job) => {
    const haystack = `${job.customer_name || ''} ${job.phone_number || ''} ${job.racket_model} ${job.string_name} ${job.colour} ${job.tension} ${job.location}`.toLowerCase()
    return (filter === 'All' || job.status === filter) && (stringFilter === 'All string types' || job.string_name === stringFilter) && haystack.includes(search.toLowerCase())
  }).sort((a, b) => {
    const completionOrder = Number(a.status === 'Complete') - Number(b.status === 'Complete')
    if (completionOrder !== 0) return completionOrder
    return a.pickup_date.localeCompare(b.pickup_date) || b.id - a.id
  }), [jobs, filter, stringFilter, search])

  const stringTypes = useMemo(() => [...new Set(jobs.map((job) => job.string_name).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [jobs])

  const totalPages = Math.max(1, Math.ceil(visibleJobs.length / jobsPerPage))
  const paginatedJobs = visibleJobs.slice((currentPage - 1) * jobsPerPage, currentPage * jobsPerPage)

  useEffect(() => { setCurrentPage(1) }, [filter, stringFilter, search])
  useEffect(() => { if (currentPage > totalPages) setCurrentPage(totalPages) }, [currentPage, totalPages])

  const customerSuggestions = useMemo(() => {
    const query = `${form.customer_name} ${form.phone_number}`.trim().toLowerCase()
    const customers = new Map<string, Customer>()
    jobs.forEach((job) => {
      if (!job.customer_name && !job.phone_number) return
      const customer = { customer_name: job.customer_name || '', phone_number: job.phone_number || '' }
      customers.set(`${customer.customer_name.toLowerCase()}|${customer.phone_number}`, customer)
    })
    return [...customers.values()]
      .filter((customer) => `${customer.customer_name} ${customer.phone_number}`.toLowerCase().includes(query))
      .slice(0, 6)
  }, [jobs, form.customer_name, form.phone_number])

  const pastCustomers = useMemo(() => {
    const customers = new Map<string, Customer>()
    jobs.forEach((job) => {
      if (!job.customer_name && !job.phone_number) return
      const customer = { customer_name: job.customer_name || '', phone_number: job.phone_number || '' }
      customers.set(`${customer.customer_name.toLowerCase()}|${customer.phone_number}`, customer)
    })
    return [...customers.entries()].sort(([, a], [, b]) => (a.customer_name || a.phone_number).localeCompare(b.customer_name || b.phone_number))
  }, [jobs])

  const selectedCustomer = pastCustomers.find(([key]) => key === selectedCustomerKey)?.[1]
  const selectedCustomerJobs = selectedCustomer ? jobs.filter((job) => (job.customer_name || '').toLowerCase() === selectedCustomer.customer_name.toLowerCase() && (job.phone_number || '') === selectedCustomer.phone_number).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3) : []
  const customerRevenue = useMemo(() => {
    const revenue = new Map<string, number>()
    jobs.forEach((job) => {
      const key = `${(job.customer_name || '').toLowerCase()}|${job.phone_number || ''}`
      revenue.set(key, (revenue.get(key) || 0) + job.total)
    })
    return revenue
  }, [jobs])
  const totalCustomerRevenue = jobs.reduce((total, job) => total + job.total, 0)

  const formCustomerNotes = customerNotes.filter((note) => customerKey(note) === customerKey(form))

  // Brands are matched ignoring case. Strings without a brand go last.
  const inventoryByBrand = useMemo(() => {
    const groups = new Map<string, { brand: string; items: InventoryItem[] }>()
    inventory.forEach((item) => {
      const key = item.brand.toLowerCase()
      const group = groups.get(key) ?? { brand: item.brand, items: [] }
      group.items.push(item); groups.set(key, group)
    })
    groups.forEach((group) => group.items.sort((a, b) => a.model.localeCompare(b.model, undefined, { numeric: true })))
    return [...groups.values()].sort((a, b) => Number(!a.brand) - Number(!b.brand) || a.brand.localeCompare(b.brand))
  }, [inventory])
  const brandOptions = useMemo(() => {
    const used = inventoryByBrand.map((group) => group.brand).filter(Boolean)
    return [...used, ...commonBrands.filter((brand) => !used.some((name) => name.toLowerCase() === brand.toLowerCase()))]
  }, [inventoryByBrand])

  const updateForm = (key: 'customer_name' | 'phone_number' | 'pickup_date' | 'location' | 'notes', value: string) => setForm((current) => ({ ...current, [key]: value }))
  const updateRacket = (index: number, key: keyof StringingItem, value: string) => setForm((current) => ({ ...current, rackets: current.rackets.map((racket, racketIndex) => racketIndex === index ? { ...racket, [key]: value } : racket) }))
  const selectCustomer = (customer: Customer) => { setForm((current) => ({ ...current, customer_name: customer.customer_name, phone_number: customer.phone_number })); setShowCustomerSuggestions(false) }

  async function submit(event: FormEvent) {
    event.preventDefault(); setError('')
    if (!form.customer_name.trim() && !form.phone_number.trim()) { setError('Add a customer name or phone number.'); return }
    setSaving(true)
    try {
      const response = await fetch(`${API_URL}/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_name: form.customer_name, phone_number: form.phone_number, pickup_date: form.pickup_date, location: form.location, notes: form.notes, items: form.rackets.map((racket) => ({ ...racket, total: Number(racket.total || 0) })) }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not save job')
      setJobs((current) => [...data, ...current]); setForm(blankForm)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not save job') } finally { setSaving(false) }
  }

  async function patchJob(id: number, changes: Partial<Pick<Job, 'status' | 'notes' | 'pickup_date' | 'location'>>) {
    const response = await fetch(`${API_URL}/jobs/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) })
    if (!response.ok) throw new Error('Could not update job')
    const updated = await response.json(); setJobs((current) => current.map((job) => job.id === id ? updated : job))
  }

  const openCount = jobs.filter((job) => job.status === 'Open').length
  const readyCount = jobs.filter((job) => job.status === 'Complete').length

  async function addInventory(event: FormEvent) {
    event.preventDefault(); setError('')
    try {
      const response = await fetch(`${API_URL}/inventory`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand: inventoryBrand, model: inventoryModel, colours: inventoryColours.split(',') }) })
      const data = await response.json()
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check the brand, model and colours.')
      setInventory((current) => [...current.filter((item) => item.id !== data.id), data]); setInventoryModel(''); setInventoryColours('')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not add inventory') }
  }

  async function removeInventory(id: number) {
    try { const response = await fetch(`${API_URL}/inventory/${id}`, { method: 'DELETE' }); if (!response.ok) throw new Error('Could not remove inventory item'); setInventory((current) => current.filter((item) => item.id !== id)) }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not remove inventory item') }
  }

  async function decreaseInventory(id: number, colour: string) {
    setError('')
    try {
      const response = await fetch(`${API_URL}/inventory/${id}/consume`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ colour }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not update inventory')
      setInventory((current) => current.map((item) => item.id === id ? data : item))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not update inventory') }
  }

  async function updateReel(id: number, action: 'restock' | 'reel-size' | 'reel-cost', body: { colour: string; size?: number; cost?: number | null }) {
    setError('')
    try {
      const response = await fetch(`${API_URL}/inventory/${id}/${action}`, { method: action === 'restock' ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await response.json()
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check the reel size and cost.')
      setInventory((current) => current.map((item) => item.id === id ? data : item))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not update inventory') }
  }

  // Blank means the cost is not known. undefined means it is not a usable amount.
  function parseCost(text: string): number | null | undefined {
    const value = text.trim().replace(/^\$/, '')
    if (!value) return null
    const cost = Number(value)
    return cost >= 0 && cost <= 10000 ? cost : undefined
  }

  function restock(item: InventoryItem, colour: string) {
    const left = item.remaining_by_colour[colour]
    const warning = left > 0 ? ` The ${left} left on the current reel will be dropped.` : ''
    const answer = window.prompt(`Start a new ${colour} reel of ${item.string_name} with ${item.size_by_colour[colour]} strings?${warning}\n\nCost of the new reel in CAD (leave blank if unknown):`, item.cost_by_colour[colour]?.toFixed(2) ?? '')
    if (answer === null) return
    const cost = parseCost(answer)
    if (cost === undefined) setError('Reel cost must be an amount from 0 to 10000. The reel was not restocked.')
    else void updateReel(item.id, 'restock', { colour, cost })
  }

  function startInventoryEdit(item: InventoryItem) {
    setEditingInventoryId(item.id); setEditingInventoryBrand(item.brand); setEditingInventoryModel(item.model); setEditingInventoryColours(item.colours.join(', '))
  }

  async function saveInventoryEdit(id: number) {
    setError('')
    try {
      const response = await fetch(`${API_URL}/inventory/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand: editingInventoryBrand, model: editingInventoryModel, colours: editingInventoryColours.split(',') }) })
      const data = await response.json()
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check the brand, model and colours.')
      setInventory((current) => [...current.filter((item) => item.id !== id), data]); setEditingInventoryId(null)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not update inventory') }
  }

  async function addCustomerNote(customer: Customer, note: string) {
    setError('')
    try {
      const response = await fetch(`${API_URL}/customer-notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...customer, note }) })
      const data = await response.json()
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not save note')
      setCustomerNotes((current) => [data, ...current])
      return true
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not save note'); return false }
  }

  async function removeCustomerNote(id: number) {
    if (!window.confirm('Delete this note?')) return
    setError('')
    try {
      const response = await fetch(`${API_URL}/customer-notes/${id}`, { method: 'DELETE' })
      if (!response.ok) throw new Error('Could not delete note')
      setCustomerNotes((current) => current.filter((note) => note.id !== id))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not delete note') }
  }

  async function addLocation(event: FormEvent) {
    event.preventDefault(); setError('')
    try {
      const response = await fetch(`${API_URL}/locations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: locationName }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not add location')
      setLocations((current) => [...current, data].sort((a, b) => a.name.localeCompare(b.name))); setLocationName('')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not add location') }
  }

  function startLocationEdit(location: Location) { setEditingLocationId(location.id); setEditingLocationName(location.name) }

  async function saveLocationEdit(id: number) {
    setError('')
    try {
      const response = await fetch(`${API_URL}/locations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: editingLocationName }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not update location')
      setLocations((current) => current.map((location) => location.id === id ? data : location).sort((a, b) => a.name.localeCompare(b.name)))
      setJobs((current) => current.map((job) => job.location === locations.find((location) => location.id === id)?.name ? { ...job, location: data.name } : job))
      setForm((current) => current.location === locations.find((location) => location.id === id)?.name ? { ...current, location: data.name } : current); setEditingLocationId(null)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not update location') }
  }

  async function removeLocation(id: number) {
    setError('')
    try {
      const response = await fetch(`${API_URL}/locations/${id}`, { method: 'DELETE' })
      if (!response.ok) { const data = await response.json(); throw new Error(data.detail || 'Could not remove location') }
      setLocations((current) => current.filter((location) => location.id !== id))
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not remove location') }
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><span></span><span></span><span></span></div><div><div className="brand-name">STRINGING<span>DESK</span></div><div className="brand-subtitle">Badminton service tracker</div></div></div><nav className="main-nav"><button className={activeTab === 'jobs' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('jobs')}>Jobs</button><button className={activeTab === 'customers' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('customers')}>Customers</button><button className={activeTab === 'inventory' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('inventory')}>Inventory</button><button className={activeTab === 'locations' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('locations')}>Locations</button><button className={activeTab === 'metrics' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('metrics')}>Metrics</button></nav>
      <div className="topbar-actions"><button className="icon-button" title="Help"><CircleHelp size={19} /></button></div>
    </header>
    <main className="page">
      <section className="intro"><div><p className="eyebrow">{activeTab === 'jobs' ? 'WORKSPACE / TODAY' : activeTab === 'inventory' ? 'STOCKROOM / INVENTORY' : activeTab === 'customers' ? 'CUSTOMER DIRECTORY' : activeTab === 'metrics' ? 'BUSINESS / METRICS' : 'SETTINGS / LOCATIONS'}</p><h1>{activeTab === 'jobs' ? 'Keep every racket moving.' : activeTab === 'inventory' ? 'Know what is on hand.' : activeTab === 'customers' ? 'Know your regulars.' : activeTab === 'metrics' ? 'See how it is going.' : 'Choose where jobs happen.'}</h1><p className="intro-copy">{activeTab === 'jobs' ? 'A clear view of customers, setups, and pickups — all in one place.' : activeTab === 'inventory' ? 'Manage your strings and colours before taking on the next job.' : activeTab === 'customers' ? 'Select a customer to see their preferences, feedback and recent jobs.' : activeTab === 'metrics' ? 'Strings, tensions, revenue and costs, by year or all time.' : 'Manage the pickup and drop-off locations available to your customers.'}</p></div><div className="date-stamp"><CalendarDays size={17} /><span>{new Intl.DateTimeFormat('en-CA', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</span></div></section>
      {error && <div className="alert"><span>{error}</span><button onClick={() => setError('')}><X size={16} /></button></div>}
      {activeTab === 'customers' && <section className="customer-revenue-section"><div><p className="eyebrow">REVENUE OVERVIEW</p><h2>Total customer revenue <strong>${totalCustomerRevenue.toFixed(2)}</strong></h2></div><div className="customer-revenue-list">{pastCustomers.map(([key, customer]) => <div className="customer-revenue-row" key={key}><span>{customer.customer_name || customer.phone_number}</span><strong>${(customerRevenue.get(key) || 0).toFixed(2)}</strong></div>)}</div></section>}
      {activeTab === 'metrics' ? <Metrics jobs={jobs} inventory={inventory} loading={loading} /> : activeTab === 'locations' ? <LocationsPanel locations={locations} locationName={locationName} setLocationName={setLocationName} editingLocationId={editingLocationId} editingLocationName={editingLocationName} setEditingLocationName={setEditingLocationName} onAdd={addLocation} onStartEdit={startLocationEdit} onSave={saveLocationEdit} onCancel={() => setEditingLocationId(null)} onRemove={removeLocation} /> : activeTab === 'jobs' ? <section className="dashboard-grid">
        <form className="card form-card" onSubmit={submit}>
          <div className="card-heading"><div><p className="eyebrow">NEW ENTRY</p><h2>Add a stringing job</h2></div><div className="heading-icon"><Plus size={18} /></div></div>
          <div className="section-label"><UserRound size={15} /> Customer</div>
          <div className="field-row"><label>Name<input value={form.customer_name || ''} onFocus={() => setShowCustomerSuggestions(true)} onBlur={() => window.setTimeout(() => setShowCustomerSuggestions(false), 150)} onChange={(e) => { updateForm('customer_name', e.target.value); setShowCustomerSuggestions(true) }} placeholder="e.g. Alex Chen" /></label><label>Phone number<input value={form.phone_number || ''} onFocus={() => setShowCustomerSuggestions(true)} onBlur={() => window.setTimeout(() => setShowCustomerSuggestions(false), 150)} onChange={(e) => { updateForm('phone_number', e.target.value); setShowCustomerSuggestions(true) }} placeholder="(905) 555-0198" /></label></div>
          {showCustomerSuggestions && customerSuggestions.length > 0 && <div className="customer-suggestions">{customerSuggestions.map((customer) => <button type="button" key={`${customer.customer_name}|${customer.phone_number}`} onMouseDown={(event) => event.preventDefault()} onClick={() => selectCustomer(customer)}><span className="suggestion-avatar">{(customer.customer_name || customer.phone_number).slice(0, 1).toUpperCase()}</span><span><strong>{customer.customer_name || 'Unnamed customer'}</strong><small>{customer.phone_number || 'No phone number'}</small></span></button>)}</div>}
          <p className="field-hint">Add at least a name or phone number. Past customers will appear as you type.</p>
          {formCustomerNotes.length > 0 && <div className="form-customer-notes"><strong>Preferences &amp; feedback</strong><ul>{formCustomerNotes.map((note) => <li key={note.id}>{note.note} <small>{formatNoteDate(note.created_at)}</small></li>)}</ul></div>}
          {inventory.length === 0 && <p className="field-hint inventory-hint">Add your strings and colours in the Inventory tab before creating a job.</p>}
          {form.rackets.map((racket, index) => <div className="racket-entry" key={index}><div className="racket-entry-heading"><strong>Racket {index + 1}</strong>{form.rackets.length > 1 && <button type="button" className="remove-racket" onClick={() => setForm((current) => ({ ...current, rackets: current.rackets.filter((_, racketIndex) => racketIndex !== index) }))}><Trash2 size={14} /> Remove</button>}</div><label>Racket name / model<input required value={racket.racket_model} onChange={(e) => updateRacket(index, 'racket_model', e.target.value)} placeholder="e.g. Yonex Astrox 100 ZZ" /></label><label className="supply-toggle"><input type="checkbox" checked={!racket.uses_inventory} onChange={(e) => setForm((current) => ({ ...current, rackets: current.rackets.map((item, itemIndex) => itemIndex === index ? { ...item, uses_inventory: !e.target.checked, string_name: '', colour: '' } : item) }))} /> Customer is supplying their own string</label>{racket.uses_inventory ? <><label>String<select required value={racket.string_name} onChange={(e) => { updateRacket(index, 'string_name', e.target.value); updateRacket(index, 'colour', '') }}><option value="">Select a string</option>{inventoryByBrand.map((group) => <optgroup key={group.brand} label={group.brand || 'No brand'}>{group.items.map((item) => <option key={item.id} value={item.string_name}>{item.string_name}</option>)}</optgroup>)}</select></label><div className="field-row"><label>Colour<select required value={racket.colour} disabled={!racket.string_name} onChange={(e) => updateRacket(index, 'colour', e.target.value)}><option value="">{racket.string_name ? 'Select a colour' : 'Select a string first'}</option>{inventory.find((item) => item.string_name === racket.string_name)?.colours.filter((colour) => (inventory.find((item) => item.string_name === racket.string_name)?.remaining_by_colour[colour] ?? 0) > 0).map((colour) => <option key={colour} value={colour}>{colour} ({inventory.find((item) => item.string_name === racket.string_name)?.remaining_by_colour[colour] ?? 0} left)</option>)}</select></label><label>Tension<input required value={racket.tension} onChange={(e) => updateRacket(index, 'tension', e.target.value)} placeholder="e.g. 26 lbs" /></label></div></> : <><div className="field-row"><label>Customer's string<input required value={racket.string_name} onChange={(e) => updateRacket(index, 'string_name', e.target.value)} placeholder="e.g. BG80" /></label><label>Colour<input required value={racket.colour} onChange={(e) => updateRacket(index, 'colour', e.target.value)} placeholder="e.g. Yellow" /></label></div><label>Tension<input required value={racket.tension} onChange={(e) => updateRacket(index, 'tension', e.target.value)} placeholder="e.g. 26 lbs" /></label></>}<label>Total <span className="muted">(CAD)</span><div className="money-input"><span>$</span><input required min="0" step="0.01" type="number" value={racket.total} onChange={(e) => updateRacket(index, 'total', e.target.value)} placeholder="35.00" /></div></label></div>)}
          <button type="button" className="add-racket-button" onClick={() => setForm((current) => ({ ...current, rackets: [...current.rackets, newRacket()] }))}><Plus size={15} /> Add another racket</button>
          <div className="field-row"><label>Pickup date<input required type="date" value={form.pickup_date} onChange={(e) => updateForm('pickup_date', e.target.value)} /></label>
          <label>Pickup / drop-off location<select required value={form.location} onChange={(e) => updateForm('location', e.target.value)}>{locations.map((location) => <option key={location.id} value={location.name}>{location.name}</option>)}</select></label></div>
          <label>Job notes <span className="muted">(optional)</span><textarea value={form.notes} onChange={(e) => updateForm('notes', e.target.value)} placeholder="e.g. discount, anything about this job..." rows={2} /></label>
          <button className="primary-button" disabled={saving}>{saving ? 'Saving...' : <><Plus size={17} /> Save stringing job</>}</button>
        </form>
        <section className="card jobs-card">
          <div className="jobs-header"><div><p className="eyebrow">JOB BOARD</p><h2>Stringing jobs <span className="count-pill">{jobs.length}</span></h2></div><div className="stats"><button className={filter === 'Open' ? 'stat active' : 'stat'} onClick={() => setFilter(filter === 'Open' ? 'All' : 'Open')}><span className="status-dot open"></span>{openCount} open</button><button className={filter === 'Complete' ? 'stat active' : 'stat'} onClick={() => setFilter(filter === 'Complete' ? 'All' : 'Complete')}><span className="status-dot ready"></span>{readyCount} complete</button></div></div>
          <div className="toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search work, racket or customer..." /></div><select className="string-filter" value={stringFilter} onChange={(e) => setStringFilter(e.target.value)}><option>All string types</option>{stringTypes.map((stringType) => <option key={stringType}>{stringType}</option>)}</select></div>
          <div className="job-list">{loading ? <div className="empty-state">Loading the job board...</div> : visibleJobs.length === 0 ? <div className="empty-state"><ClipboardList size={28} /><strong>{jobs.length ? 'No jobs match your search' : 'Your job board is ready'}</strong><span>{jobs.length ? 'Try a different search or filter.' : 'Add your first stringing job to get started.'}</span></div> : paginatedJobs.map((job) => <JobCard key={job.id} job={job} locations={locations} onUpdate={patchJob} />)}</div>
          {visibleJobs.length > jobsPerPage && <div className="pagination"><button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => page - 1)}>Previous</button><span>Page {currentPage} of {totalPages}</span><button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => page + 1)}>Next</button></div>}
        </section>
      </section> : activeTab === 'inventory' ? <section className="inventory-page"><section className="card inventory-card"><div className="card-heading"><div><p className="eyebrow">INVENTORY</p><h2>Strings on hand</h2></div><div className="heading-icon"><SlidersHorizontal size={17} /></div></div><div className="inventory-layout"><div className="inventory-add"><p className="inventory-copy">A new reel starts at 20 strings. If you get more or fewer from one, change its total. Customer-supplied string does not reduce your stock. To add a colour to a string you already have, enter its brand and model again.</p><p className="inventory-action-hint">Use − when a string is used outside a job or wasted, and Restock when you open a new reel. Enter what each reel cost in its $ box.</p><form className="inventory-form" onSubmit={addInventory}><datalist id="brand-options">{brandOptions.map((brand) => <option key={brand} value={brand} />)}</datalist><div className="field-row"><label>Brand<input required maxLength={50} list="brand-options" value={inventoryBrand} onChange={(e) => setInventoryBrand(e.target.value)} placeholder="e.g. Yonex" /></label><label>Model<input required maxLength={69} value={inventoryModel} onChange={(e) => setInventoryModel(e.target.value)} placeholder="e.g. BG80" /></label></div><label>Colours <span className="muted">(comma separated)</span><input required value={inventoryColours} onChange={(e) => setInventoryColours(e.target.value)} placeholder="White, black, yellow" /></label><button className="secondary-button"><Plus size={15} /> Add to inventory</button></form></div><div className="inventory-list">{inventoryByBrand.map((group) => {
        const collapsed = collapsedBrands[group.brand] ?? false
        const pages = Math.ceil(group.items.length / stringsPerPage)
        const page = Math.min(brandPages[group.brand] ?? 1, pages)
        const goToPage = (next: number) => { setBrandPages((current) => ({ ...current, [group.brand]: next })); setEditingInventoryId(null) }
        return <section className="brand-group" key={group.brand}><h3><button type="button" className="brand-toggle" aria-expanded={!collapsed} onClick={() => setCollapsedBrands((current) => ({ ...current, [group.brand]: !collapsed }))}>{collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}{group.brand || 'No brand yet'}<span>{group.items.length} {group.items.length === 1 ? 'string' : 'strings'}</span></button></h3>{!collapsed && <>{!group.brand && <p className="brand-hint">Use the pencil to add a brand to these.</p>}{/* Every page is laid out in the same spot, so the brand stays as tall as its tallest page. */}<div className="brand-pages">{Array.from({ length: pages }, (_, index) => <div className={index + 1 === page ? 'brand-page' : 'brand-page is-hidden'} key={index}>{group.items.slice(index * stringsPerPage, (index + 1) * stringsPerPage).map((item) => editingInventoryId === item.id ? <div className="inventory-item inventory-edit-item" key={item.id}><div className="inventory-edit-fields"><input aria-label="Brand" maxLength={50} list="brand-options" value={editingInventoryBrand} onChange={(e) => setEditingInventoryBrand(e.target.value)} placeholder="Brand" /><input aria-label="Model" maxLength={69} value={editingInventoryModel} onChange={(e) => setEditingInventoryModel(e.target.value)} placeholder="Model" /><input value={editingInventoryColours} onChange={(e) => setEditingInventoryColours(e.target.value)} placeholder="Colours, comma separated" /></div><div className="inventory-edit-actions"><button type="button" className="save-inventory-button" onClick={() => void saveInventoryEdit(item.id)}>Save</button><button type="button" className="cancel-inventory-button" onClick={() => setEditingInventoryId(null)}>Cancel</button></div></div> : <div className="inventory-item" key={item.id}><div><strong>{item.model}</strong><div className="reel-list">{item.colours.map((colour) => <div className="reel-row" key={colour}><span className="reel-colour">{colour}</span><span className="reel-count">{item.remaining_by_colour[colour]} left of</span><input className="reel-size-input" type="number" min="1" max="500" step="1" aria-label={`Strings on the ${colour} reel of ${item.string_name}`} key={item.size_by_colour[colour]} defaultValue={item.size_by_colour[colour]} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} onBlur={(event) => { const size = Number(event.target.value); if (!Number.isInteger(size) || size < 1 || size > 500) { event.target.value = String(item.size_by_colour[colour]); setError('Reel size must be a whole number from 1 to 500.') } else if (size !== item.size_by_colour[colour]) void updateReel(item.id, 'reel-size', { colour, size }) }} /><span className="reel-cost">$<input className="reel-cost-input" type="number" min="0" max="10000" step="0.01" placeholder="cost" aria-label={`Cost of the ${colour} reel of ${item.string_name}`} key={`cost-${item.cost_by_colour[colour]}`} defaultValue={item.cost_by_colour[colour]?.toFixed(2) ?? ''} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} onBlur={(event) => { const cost = event.target.validity.badInput ? undefined : parseCost(event.target.value); if (cost === undefined) { event.target.value = item.cost_by_colour[colour]?.toFixed(2) ?? ''; setError('Reel cost must be an amount from 0 to 10000.') } else if (cost !== item.cost_by_colour[colour]) void updateReel(item.id, 'reel-cost', { colour, cost }) }} /></span><button type="button" className="decrease-inventory-button" disabled={item.remaining_by_colour[colour] <= 0} title={`Use one ${colour} string`} onClick={() => void decreaseInventory(item.id, colour)}>−</button><button type="button" className="restock-button" onClick={() => restock(item, colour)}>Restock</button></div>)}</div>{item.total_spent > 0 && <span className="reel-spent">Spent on reels: ${item.total_spent.toFixed(2)}</span>}</div><div className="inventory-item-actions"><button type="button" title={`Edit ${item.string_name}`} onClick={() => startInventoryEdit(item)}><Pencil size={14} /></button><button type="button" title={`Remove ${item.string_name}`} onClick={() => void removeInventory(item.id)}><Trash2 size={14} /></button></div></div>)}</div>)}</div>{pages > 1 && <div className="pagination"><button type="button" aria-label={`Previous ${group.brand || 'unbranded'} strings`} disabled={page === 1} onClick={() => goToPage(page - 1)}>Previous</button><span>{page} of {pages}</span><button type="button" aria-label={`Next ${group.brand || 'unbranded'} strings`} disabled={page === pages} onClick={() => goToPage(page + 1)}>Next</button></div>}</>}</section>
      })}{inventory.length === 0 && <p className="empty-inventory">No strings added yet.</p>}</div></div></section></section> : <section className="customers-page"><div className="customer-directory card"><div className="card-heading"><div><p className="eyebrow">PAST CUSTOMERS</p><h2>{pastCustomers.length} customers</h2></div><div className="heading-icon"><UserRound size={17} /></div></div><div className="customer-directory-grid"><div className="customer-list">{pastCustomers.length === 0 ? <div className="empty-state"><UserRound size={26} /><strong>No past customers yet</strong><span>Customers will appear here after their first job.</span></div> : pastCustomers.map(([key, customer]) => <button type="button" className={selectedCustomerKey === key ? 'customer-list-item selected' : 'customer-list-item'} key={key} onClick={() => setSelectedCustomerKey(key)}><span className="customer-directory-avatar">{(customer.customer_name || customer.phone_number).slice(0, 1).toUpperCase()}</span><span><strong>{customer.customer_name || 'Unnamed customer'}</strong><small>{customer.phone_number || 'No phone number'}</small></span><b>{jobs.filter((job) => (job.customer_name || '').toLowerCase() === customer.customer_name.toLowerCase() && (job.phone_number || '') === customer.phone_number).length}</b></button>)}</div><div className="customer-history">{selectedCustomer ? <><div className="history-heading"><div><p className="eyebrow">CUSTOMER HISTORY</p><h2>{selectedCustomer.customer_name || selectedCustomer.phone_number}</h2><p>{selectedCustomer.phone_number || 'No phone number'}</p></div></div><CustomerNotes key={selectedCustomerKey} notes={customerNotes.filter((note) => customerKey(note) === customerKey(selectedCustomer))} onAdd={(note) => addCustomerNote(selectedCustomer, note)} onRemove={removeCustomerNote} />{selectedCustomerJobs.map((job) => <JobCard key={job.id} job={job} onUpdate={patchJob} />)}</> : <div className="empty-state"><ClipboardList size={28} /><strong>Select a customer</strong><span>Their notes and last three stringing jobs will appear here.</span></div>}</div></div></div></section>}
    </main>
  </div>
}

function LocationsPanel({ locations, locationName, setLocationName, editingLocationId, editingLocationName, setEditingLocationName, onAdd, onStartEdit, onSave, onCancel, onRemove }: { locations: Location[]; locationName: string; setLocationName: (value: string) => void; editingLocationId: number | null; editingLocationName: string; setEditingLocationName: (value: string) => void; onAdd: (event: FormEvent) => Promise<void>; onStartEdit: (location: Location) => void; onSave: (id: number) => Promise<void>; onCancel: () => void; onRemove: (id: number) => Promise<void> }) {
  return <section className="locations-page"><section className="card locations-card"><div className="card-heading"><div><p className="eyebrow">STRINGING LOCATIONS</p><h2>Pickup & drop-off locations</h2></div><div className="heading-icon"><MapPin size={17} /></div></div><form className="location-form" onSubmit={onAdd}><input required value={locationName} onChange={(event) => setLocationName(event.target.value)} placeholder="e.g. Mississauga Community Centre" /><button className="secondary-button"><Plus size={15} /> Add location</button></form><div className="locations-list">{locations.map((location) => editingLocationId === location.id ? <div className="location-row" key={location.id}><input className="location-edit-input" value={editingLocationName} onChange={(event) => setEditingLocationName(event.target.value)} /><div className="location-actions"><button type="button" className="save-inventory-button" onClick={() => void onSave(location.id)}>Save</button><button type="button" className="cancel-inventory-button" onClick={onCancel}>Cancel</button></div></div> : <div className="location-row" key={location.id}><span><MapPin size={14} />{location.name}</span><div className="location-actions"><button type="button" title={`Edit ${location.name}`} onClick={() => onStartEdit(location)}><Pencil size={14} /></button><button type="button" title={`Remove ${location.name}`} onClick={() => void onRemove(location.id)}><Trash2 size={14} /></button></div></div>)}{locations.length === 0 && <p className="empty-inventory">No locations added yet.</p>}</div></section></section>
}

function CustomerNotes({ notes, onAdd, onRemove }: { notes: CustomerNote[]; onAdd: (note: string) => Promise<boolean>; onRemove: (id: number) => Promise<void> }) {
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!draft.trim()) return
    setSaving(true)
    if (await onAdd(draft)) setDraft('')
    setSaving(false)
  }
  return <section className="customer-notes"><h3>Preferences &amp; feedback</h3><form onSubmit={submit}><textarea required maxLength={2000} rows={2} aria-label="New customer note" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="e.g. Likes BG80 at 26 lbs. Found 27 too stiff." /><button className="secondary-button" disabled={saving}><Plus size={15} /> Add note</button></form>{notes.length === 0 ? <p className="customer-notes-empty">No preferences or feedback noted yet.</p> : <ul>{notes.map((note) => <li key={note.id}><div><p>{note.note}</p><small>{formatNoteDate(note.created_at)}</small></div><button type="button" title="Delete note" onClick={() => void onRemove(note.id)}><Trash2 size={14} /></button></li>)}</ul>}</section>
}

function JobCard({ job, locations = defaultLocations.map((name, id) => ({ id, name })), onUpdate }: { job: Job, locations?: Location[], onUpdate: (id: number, changes: Partial<Pick<Job, 'status' | 'notes' | 'pickup_date' | 'location'>>) => Promise<void> }) {
  const [notes, setNotes] = useState(job.notes)
  const [editingNotes, setEditingNotes] = useState(false)
  const [editingPickup, setEditingPickup] = useState(false)
  const [pickupDate, setPickupDate] = useState(job.pickup_date)
  const [location, setLocation] = useState(job.location)
  const [updating, setUpdating] = useState(false)
  const saveStatus = async () => { setUpdating(true); try { await onUpdate(job.id, { status: job.status === 'Open' ? 'Complete' : 'Open' }) } finally { setUpdating(false) } }
  const saveNotes = async () => { setUpdating(true); try { await onUpdate(job.id, { notes }); setEditingNotes(false) } finally { setUpdating(false) } }
  const savePickup = async () => { setUpdating(true); try { await onUpdate(job.id, { pickup_date: pickupDate, location }); setEditingPickup(false) } finally { setUpdating(false) } }
  const cancelPickup = () => { setPickupDate(job.pickup_date); setLocation(job.location); setEditingPickup(false) }
  return <article className={`job-card ${job.status === 'Complete' ? 'is-ready' : ''}`}><div className="job-main"><div className="customer-avatar">{initials(job)}</div><div className="job-customer"><div className="customer-line"><h3>{job.customer_name || 'Unnamed customer'}</h3><span className={`status-badge ${job.status.toLowerCase()}`}><span className="status-dot"></span>{job.status}</span></div><p>{job.phone_number || 'No phone number'}</p><div className="service-summary"><strong>{job.racket_model}</strong><span>{job.uses_inventory ? job.string_name : `Customer's ${job.string_name}`}</span><span>{job.colour}</span><span>{job.tension}</span></div></div><div className="job-total"><small>Total</small><strong>${job.total.toFixed(2)}</strong></div></div><div className={`job-meta ${editingPickup ? 'editing-meta' : ''}`}>{editingPickup ? <><label><span>Pick up date</span><input type="date" value={pickupDate} onChange={(event) => setPickupDate(event.target.value)} /></label><label><span>Location</span><select value={location} onChange={(event) => setLocation(event.target.value)}>{locations.map((option) => <option key={option.id} value={option.name}>{option.name}</option>)}</select></label><button className="save-detail-button" onClick={() => void savePickup()} disabled={updating}><Check size={14} /> Save</button><button className="cancel-detail-button" onClick={cancelPickup}>Cancel</button></> : <><span><CalendarDays size={14} /> Pick up <b>{formatDate(job.pickup_date)}</b></span><span><MapPin size={14} /> {job.location}</span><button className="edit-detail-button" onClick={() => setEditingPickup(true)}><Pencil size={13} /> Edit pickup</button><button className={`complete-button ${job.status === 'Complete' ? 'done' : ''}`} onClick={() => void saveStatus()} disabled={updating}>{job.status === 'Complete' ? <><Check size={15} /> Complete</> : 'Mark complete'}</button></>}</div><div className="notes-row">{editingNotes ? <><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Write a note for this job..." rows={2} /><button onClick={() => void saveNotes()} disabled={updating}>Save note</button><button className="cancel-note" onClick={() => setEditingNotes(false)}>Cancel</button></> : <button className="notes-link" onClick={() => setEditingNotes(true)}>{job.notes ? <><span className="note-label">Note</span> {job.notes}</> : <><Plus size={14} /> Add a job note</>}</button>}</div></article>
}
