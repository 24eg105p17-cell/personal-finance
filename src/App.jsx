import { useCallback, useEffect, useState } from 'react'
import './App.css'

const API = '/api'
const today = new Date().toISOString().slice(0, 10)
const emptyFinance = { transactions: [], budgets: [], goals: [], investments: [], recurring: [], reminders: [], monthlyBudget: 30000 }
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value) || 0)
const dateLabel = (value) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const sum = (items) => items.reduce((total, item) => total + Number(item.amount || 0), 0)

function App() {
  const [activeTab, setActiveTab] = useState('Dashboard')
  const [finance, setFinance] = useState(emptyFinance)
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('pf_user')) } catch { return null }
  })
  const [token, setToken] = useState(() => localStorage.getItem('pf_token'))
  const [authMode, setAuthMode] = useState('login')
  const [authError, setAuthError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState(null)
  const [editing, setEditing] = useState(null)
  const [showUserMenu, setShowUserMenu] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('pf_theme') === 'dark')
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get('reset') || '')

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.message || 'Request failed. Please try again.')
    return body
  }, [token])

  useEffect(() => {
    if (!token) return
    api('/finance')
      .then((data) => setFinance({ ...emptyFinance, ...data.finance }))
      .catch((error) => {
        if (/session|auth/i.test(error.message)) logout()
        else setNotice(error.message)
      })
  }, [api, token])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(timer)
  }, [notice])

  const currentMonth = today.slice(0, 7)
  const monthTransactions = finance.transactions.filter((item) => item.date?.startsWith(currentMonth))
  const monthlyIncome = sum(monthTransactions.filter((item) => item.type === 'income'))
  const monthlyExpenses = sum(monthTransactions.filter((item) => item.type === 'expense'))
  const budgetSpent = (budget) => sum(monthTransactions.filter((item) => item.type === 'expense' && item.category?.toLowerCase() === budget.category?.toLowerCase()))
  const balance = sum(finance.transactions.filter((item) => item.type === 'income')) - sum(finance.transactions.filter((item) => item.type === 'expense'))
  const savings = monthlyIncome - monthlyExpenses
  const budgetUsed = finance.budgets.reduce((total, item) => total + Number(item.limit || 0), 0) || Number(finance.monthlyBudget || 0)
  const savingsGoalTotal = sum(finance.goals.map((goal) => ({ amount: goal.target })))
  const savingsGoalSaved = sum(finance.goals.map((goal) => ({ amount: goal.saved })))
  const expenseCategories = [...new Set(monthTransactions.filter((item) => item.type === 'expense').map((item) => item.category))]
    .map((category) => ({ category, amount: sum(monthTransactions.filter((item) => item.type === 'expense' && item.category === category)) }))
    .sort((a, b) => b.amount - a.amount)
  const insights = (() => {
    const results = []
    if (monthlyIncome && monthlyExpenses > monthlyIncome) results.push('Your spending is higher than your income this month. Review non-essential expenses first.')
    else if (monthlyIncome) results.push(`You saved ${Math.round((savings / monthlyIncome) * 100)}% of this month's income. Keep building that cushion.`)
    if (expenseCategories[0]) results.push(`${expenseCategories[0].category} is your largest expense category at ${money(expenseCategories[0].amount)}.`)
    const nearing = finance.budgets.find((item) => item.limit > 0 && budgetSpent(item) / item.limit >= 0.8)
    if (nearing) results.push(`Your ${nearing.category} budget is ${Math.round((budgetSpent(nearing) / nearing.limit) * 100)}% used.`)
    if (!results.length) results.push('Add transactions to get private, on-device spending insights.')
    return results
  })()

  async function persist(next) {
    setBusy(true)
    try {
      const response = await api('/finance', { method: 'PUT', body: JSON.stringify(next) })
      setFinance({ ...emptyFinance, ...response.finance })
      setNotice('Your changes have been saved.')
      return true
    } catch (error) {
      setNotice(error.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function submitAuth(event) {
    event.preventDefault()
    setBusy(true)
    setAuthError('')
    const form = new FormData(event.currentTarget)
    const payload = Object.fromEntries(form.entries())
    const route = authMode === 'register' ? 'register' : 'login'
    try {
      if (route === 'register' && payload.password !== payload.confirmPassword) throw new Error('Passwords do not match.')
      delete payload.confirmPassword
      const data = await api(`/auth/${route}`, { method: 'POST', body: JSON.stringify(payload), headers: {} })
      localStorage.setItem('pf_token', data.token)
      localStorage.setItem('pf_user', JSON.stringify(data.user))
      setToken(data.token)
      setUser(data.user)
    } catch (error) {
      setAuthError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function forgotPassword(event) {
    event.preventDefault()
    setBusy(true)
    const email = new FormData(event.currentTarget).get('email')
    try {
      await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }), headers: {} })
      setAuthError('If an account exists, a reset link has been generated. In this local JSON demo, check the API server terminal for the link.')
    } catch (error) { setAuthError(error.message) }
    finally { setBusy(false) }
  }

  async function resetPassword(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = form.get('password')
    if (password !== form.get('confirmPassword')) { setAuthError('Passwords do not match.'); return }
    setBusy(true)
    setAuthError('')
    try {
      await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: resetToken, password }), headers: {} })
      window.history.replaceState({}, '', window.location.pathname)
      setResetToken('')
      setAuthMode('login')
      setAuthError('Password reset successfully. Sign in with your new password.')
    } catch (error) { setAuthError(error.message) }
    finally { setBusy(false) }
  }

  function logout() {
    localStorage.removeItem('pf_token')
    localStorage.removeItem('pf_user')
    setToken(null)
    setUser(null)
    setFinance(emptyFinance)
    setShowUserMenu(false)
  }

  function openModal(kind, item = null) {
    setEditing(item)
    setModal(kind)
  }

  async function saveRecord(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form.entries())
    let collection = modal
    let record = { ...values }
    if (['transaction', 'income'].includes(modal)) {
      collection = 'transactions'
      record = { ...record, amount: Number(values.amount), type: modal === 'income' ? 'income' : values.type, ...(modal === 'income' ? { source: values.source } : {}) }
    } else if (modal === 'budget') {
      collection = 'budgets'
      record = { ...record, limit: Number(values.limit), spent: Number(values.spent || 0) }
    } else if (modal === 'goal') {
      collection = 'goals'
      record = { ...record, target: Number(values.target), saved: Number(values.saved || 0) }
    } else if (modal === 'investment') {
      collection = 'investments'
      record = { ...record, amount: Number(values.amount), units: Number(values.units || 0) }
    } else if (modal === 'recurring') {
      collection = 'recurring'
      record = { ...record, amount: Number(values.amount), active: values.active === 'true' }
    } else if (modal === 'reminder') {
      collection = 'reminders'
      record = { ...record, amount: Number(values.amount || 0), done: false }
    }
    const entries = [...(finance[collection] || [])]
    if (editing) {
      const index = entries.findIndex((entry) => String(entry.id) === String(editing.id))
      if (index >= 0) entries[index] = { ...editing, ...record }
    } else {
      entries.unshift({ ...record, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` })
    }
    const success = await persist({ ...finance, [collection]: entries })
    if (success) setModal(null)
  }

  async function removeRecord(collection, id) {
    if (!window.confirm('Delete this item? This cannot be undone.')) return
    await persist({ ...finance, [collection]: finance[collection].filter((entry) => String(entry.id) !== String(id)) })
  }

  async function saveProfile(event) {
    event.preventDefault()
    setBusy(true)
    const form = new FormData(event.currentTarget)
    const payload = Object.fromEntries(form.entries())
    try {
      const data = await api('/auth/profile', { method: 'PUT', body: JSON.stringify(payload) })
      setUser(data.user)
      localStorage.setItem('pf_user', JSON.stringify(data.user))
      setNotice('Profile updated.')
      setModal(null)
    } catch (error) { setNotice(error.message) }
    finally { setBusy(false) }
  }

  async function savePassword(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const currentPassword = form.get('currentPassword')
    const password = form.get('password')
    if (password !== form.get('confirmPassword')) { setNotice('New passwords do not match.'); return }
    setBusy(true)
    try {
      await api('/auth/password', { method: 'PUT', body: JSON.stringify({ currentPassword, password }) })
      setNotice('Password changed successfully.')
      setModal(null)
    } catch (error) { setNotice(error.message) }
    finally { setBusy(false) }
  }

  function setTheme() {
    const next = !dark
    setDark(next)
    localStorage.setItem('pf_theme', next ? 'dark' : 'light')
  }

  if (!token || authMode === 'forgot' || authMode === 'reset') {
    const formMode = resetToken ? 'reset' : authMode
    return (
      <div className="auth-page">
        <section className="auth-brand-panel"><div className="auth-brand"><span className="brand-mark">₹</span><span>Montra</span></div><div className="auth-quote"><p>YOUR MONEY, IN BALANCE</p><h1>Build healthier financial habits.</h1><span>Plan with clarity. Make every rupee count.</span></div><div className="auth-private">Private by design · Stored in your local JSON file</div></section>
        <section className="auth-form-panel">
          <form className="auth-form" onSubmit={formMode === 'forgot' ? forgotPassword : formMode === 'reset' ? resetPassword : submitAuth}>
            <div className="auth-heading"><p>{formMode === 'login' ? 'WELCOME BACK' : formMode === 'register' ? 'CREATE ACCOUNT' : 'ACCOUNT RECOVERY'}</p><h2>{formMode === 'login' ? 'Sign in to Montra' : formMode === 'register' ? 'Start managing your money' : formMode === 'reset' ? 'Choose a new password' : 'Reset your password'}</h2><span>{formMode === 'forgot' ? 'Enter your account email to request a reset link.' : formMode === 'reset' ? 'Choose a strong password with at least 8 characters.' : 'Your personal finance workspace.'}</span></div>
            {formMode === 'register' && <label>Full name<input name="name" required placeholder="Your name" autoComplete="name" /></label>}
            {formMode !== 'reset' && <label>Email address<input name="email" type="email" required placeholder="you@example.com" autoComplete="email" /></label>}
            {formMode !== 'forgot' && <><label>Password<input name="password" type="password" required minLength="8" placeholder="At least 8 characters" autoComplete={formMode === 'login' ? 'current-password' : 'new-password'} /></label>{['register', 'reset'].includes(formMode) && <label>Confirm password<input name="confirmPassword" type="password" required minLength="8" placeholder="Enter password again" autoComplete="new-password" /></label>}</>}
            {authError && <div className="auth-error" role="status">{authError}</div>}
            <button className="auth-submit" disabled={busy}>{busy ? 'Please wait...' : formMode === 'login' ? 'Sign in' : formMode === 'register' ? 'Create account' : formMode === 'reset' ? 'Update password' : 'Send reset link'}</button>
            <div className="auth-links">{formMode === 'login' && <button type="button" onClick={() => { setAuthMode('forgot'); setAuthError('') }}>Forgot password?</button>}{formMode !== 'reset' && <button type="button" className="auth-switch" onClick={() => { setAuthMode(formMode === 'register' ? 'login' : 'register'); setAuthError('') }}>{formMode === 'register' ? 'Already have an account? Sign in' : formMode === 'forgot' ? 'Back to sign in' : 'New to Montra? Create an account'}</button>}</div>
          </form>
        </section>
      </div>
    )
  }

  const nav = [['Dashboard', '⌂'], ['Transactions', '↕'], ['Income', '↗'], ['Budgets', '◫'], ['Savings', '◎'], ['Investments', '◈'], ['Bills', '◷'], ['Reports', '▤']]
  const monthName = new Date(`${currentMonth}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const budgetProgress = budgetUsed ? Math.min(monthlyExpenses / budgetUsed * 100, 100) : 0
  const pageHeading = { Dashboard: 'Your money, in balance', Transactions: 'All transactions', Income: 'Income history', Budgets: 'Plan your spending', Savings: 'Your savings goals', Investments: 'Investment portfolio', Bills: 'Recurring & reminders', Reports: 'Monthly reports' }[activeTab]

  return (
    <div className={`app-shell${dark ? ' dark' : ''}`}>
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">₹</span><span>Montra</span></div>
        <div className="side-caption">WORKSPACE</div>
        <nav>{nav.map(([label, icon]) => <button key={label} className={activeTab === label ? 'nav-item active' : 'nav-item'} onClick={() => setActiveTab(label)}><span className="nav-icon">{icon}</span><span>{label}</span>{label === 'Budgets' && finance.budgets.some((item) => item.limit && budgetSpent(item) / item.limit >= .8) && <i className="nav-alert" />}</button>)}</nav>
        <div className="sidebar-bottom"><div className="privacy-note"><span>✳</span><div><strong>Your data stays yours</strong><small>Stored securely on this device</small></div></div><button className="support" onClick={() => setModal('profile')}><span>⚙</span> Profile & settings</button></div>
      </aside>

      <main>
        <header className="topbar">
          <div><p className="eyebrow">{monthName.toUpperCase()} <span>·</span> PERSONAL FINANCE</p><h1>{activeTab}</h1></div>
          <div className="header-actions"><button className="theme-button" onClick={setTheme} aria-label="Toggle dark mode">{dark ? '☼' : '◐'}<span>{dark ? 'Light' : 'Dark'} mode</span></button><div className="user-menu-wrap"><button className="avatar" aria-label="Open account menu" onClick={() => setShowUserMenu((value) => !value)}>{(user?.name || 'U').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</button>{showUserMenu && <div className="user-menu"><div className="user-details"><strong>{user?.name}</strong><span>{user?.email}</span></div><button onClick={() => { setShowUserMenu(false); setModal('profile') }}>⚙ Profile settings</button><button onClick={() => { setShowUserMenu(false); setModal('password') }}>⌑ Change password</button><button className="logout-button" onClick={logout}>↪ Log out</button></div>}</div></div>
        </header>

        {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice('')}>×</button></div>}

        {activeTab === 'Dashboard' && <div className="page-content">
          <section className="welcome-row"><div><h2>{pageHeading}</h2><p>A clear view of what came in and where it went.</p></div><button className="primary-button" onClick={() => openModal('transaction')}><span>＋</span> Add transaction</button></section>
          <section className="summary-grid">
            <article className="summary-card balance-card"><div className="card-label"><span>Total account balance</span><span className="metric-icon">₹</span></div><strong>{money(balance)}</strong><div className="metric-foot"><span className="metric-badge">NET</span> Income minus expenses to date</div></article>
            <article className="summary-card"><div className="card-label"><span>Monthly income</span><span className="metric-icon green-icon">↗</span></div><strong>{money(monthlyIncome)}</strong><div className="metric-foot"><span className="positive">This month</span> · {monthName}</div></article>
            <article className="summary-card"><div className="card-label"><span>Monthly expenses</span><span className="metric-icon coral-icon">↘</span></div><strong>{money(monthlyExpenses)}</strong><div className="metric-foot"><span className={budgetProgress >= 80 ? 'warning' : 'positive'}>{Math.round(budgetProgress)}% of budget</span> · {money(Math.max(budgetUsed - monthlyExpenses, 0))} left</div></article>
            <article className="summary-card"><div className="card-label"><span>Monthly savings</span><span className="metric-icon blue-icon">◎</span></div><strong>{money(savings)}</strong><div className="metric-foot">{monthlyIncome ? `${Math.max(0, Math.round(savings / monthlyIncome * 100))}% savings rate` : 'Add income to track your rate'}</div></article>
          </section>
          <section className="dashboard-grid">
            <article className="panel spending-panel"><div className="panel-heading"><div><p>Spending by month</p><h2>{money(monthlyExpenses)} <small>this month</small></h2></div><span className="panel-kicker">6 MONTHS</span></div><MonthlyChart transactions={finance.transactions} currentMonth={currentMonth} /></article>
            <article className="panel budget-panel"><div className="panel-heading"><div><p>Monthly budget</p><h2>{money(budgetUsed)}</h2></div><button className="text-button" onClick={() => setActiveTab('Budgets')}>Manage →</button></div><div className="budget-ring" style={{ '--progress': `${budgetProgress * 3.6}deg` }}><div><strong>{Math.round(budgetProgress)}%</strong><span>spent</span></div></div><div className="budget-summary"><span>{money(monthlyExpenses)} spent</span><strong>{money(Math.max(budgetUsed - monthlyExpenses, 0))} left</strong></div><div className="budget-progress"><span style={{ width: `${budgetProgress}%` }} /></div></article>
          </section>
          <section className="insight-row"><div className="insight-symbol">✳</div><div><span className="section-label">YOUR FINANCIAL SNAPSHOT</span><p>{insights[0]}</p></div><button className="text-button" onClick={() => setActiveTab('Reports')}>All insights →</button></section>
          <TransactionTable transactions={finance.transactions.slice(0, 5)} onEdit={(item) => openModal('transaction', item)} onDelete={(id) => removeRecord('transactions', id)} onAdd={() => openModal('transaction')} compact />
        </div>}

        {activeTab === 'Transactions' && <div className="page-content"><section className="welcome-row"><div><h2>{pageHeading}</h2><p>Review, edit, and organize every rupee.</p></div><button className="primary-button" onClick={() => openModal('transaction')}>＋ Add transaction</button></section><div className="stat-strip"><div><span>Income this month</span><strong className="income-text">{money(monthlyIncome)}</strong></div><div><span>Expenses this month</span><strong>{money(monthlyExpenses)}</strong></div><div><span>Net this month</span><strong className={savings >= 0 ? 'income-text' : 'expense-text'}>{money(savings)}</strong></div></div><TransactionTable transactions={finance.transactions} onEdit={(item) => openModal('transaction', item)} onDelete={(id) => removeRecord('transactions', id)} onAdd={() => openModal('transaction')} /></div>}

        {activeTab === 'Income' && <div className="page-content"><section className="welcome-row"><div><h2>Every source, accounted for.</h2><p>Track salary, business income, and other earnings.</p></div><button className="primary-button" onClick={() => openModal('income')}>＋ Add income</button></section><div className="stat-strip"><div><span>Income this month</span><strong className="income-text">{money(monthlyIncome)}</strong></div><div><span>Salary & business</span><strong>{money(sum(monthTransactions.filter((item) => item.type === 'income' && ['Salary', 'Business'].includes(item.category))))}</strong></div><div><span>Income records</span><strong>{finance.transactions.filter((item) => item.type === 'income').length}</strong></div></div><TransactionTable transactions={finance.transactions.filter((item) => item.type === 'income')} onEdit={(item) => openModal('income', item)} onDelete={(id) => removeRecord('transactions', id)} onAdd={() => openModal('income')} incomeOnly /></div>}

        {activeTab === 'Budgets' && <div className="page-content"><section className="welcome-row"><div><h2>Give every rupee a purpose.</h2><p>Set monthly and category-wise spending limits.</p></div><div className="button-cluster"><button className="secondary-button" onClick={() => openModal('monthlyBudget')}>Set monthly limit</button><button className="primary-button" onClick={() => openModal('budget')}>＋ Add category</button></div></section><div className="budget-hero panel"><div><span className="section-label">{monthName.toUpperCase()} OVERVIEW</span><h2>{money(monthlyExpenses)} <small>of {money(budgetUsed)} spent</small></h2><div className="wide-progress"><span className={budgetProgress >= 100 ? 'over' : ''} style={{ width: `${budgetProgress}%` }} /></div><p>{budgetProgress >= 100 ? 'You have reached your monthly budget.' : `${money(Math.max(budgetUsed - monthlyExpenses, 0))} remaining this month`}</p></div><div className="budget-hero-percent">{Math.round(budgetProgress)}<small>%</small></div></div><section className="panel content-panel"><SectionHeading title="Category budgets" subtitle="Your spending against each category limit" action="Add category" onAction={() => openModal('budget')} /><div className="budget-list">{finance.budgets.map((item) => { const spent = budgetSpent(item); const used = item.limit ? Math.min(spent / item.limit * 100, 100) : 0; return <div className="budget-item" key={item.id}><div className="budget-item-top"><span className="category-avatar">{item.category?.slice(0, 1).toUpperCase()}</span><div className="budget-category"><strong>{item.category}</strong><small>{money(spent)} of {money(item.limit)}</small></div><span className={used >= 80 ? 'warning' : 'muted'}>{Math.round(used)}%</span><button className="row-action" onClick={() => openModal('budget', item)}>Edit</button><button className="row-action danger" onClick={() => removeRecord('budgets', item.id)}>Delete</button></div><div className="thin-progress"><span className={used >= 100 ? 'over' : ''} style={{ width: `${used}%` }} /></div>{used >= 80 && <small className="budget-alert">Budget alert · {used >= 100 ? 'Limit reached' : 'Approaching limit'}</small>}</div> })}{finance.budgets.length === 0 && <EmptyState title="No category budgets yet" text="Add a category limit to keep an eye on spending." action="Create a budget" onClick={() => openModal('budget')} />}</div></section></div>}

        {activeTab === 'Savings' && <div className="page-content"><section className="welcome-row"><div><h2>Small steps. Bigger safety net.</h2><p>Set goals and follow your progress over time.</p></div><button className="primary-button" onClick={() => openModal('goal')}>＋ Create savings goal</button></section><div className="stat-strip"><div><span>Savings this month</span><strong className={savings >= 0 ? 'income-text' : 'expense-text'}>{money(savings)}</strong></div><div><span>Across your goals</span><strong>{money(savingsGoalSaved)}</strong></div><div><span>Goal progress</span><strong>{savingsGoalTotal ? `${Math.round(savingsGoalSaved / savingsGoalTotal * 100)}%` : '—'}</strong></div></div><section className="goal-grid">{finance.goals.map((goal) => { const progress = goal.target ? Math.min(goal.saved / goal.target * 100, 100) : 0; return <article className="panel goal-card" key={goal.id}><div className="goal-card-top"><span className="goal-icon">{goal.emergency === 'yes' ? '✚' : '◎'}</span><button className="row-action" onClick={() => openModal('goal', goal)}>Edit</button><button className="row-action danger" onClick={() => removeRecord('goals', goal.id)}>Delete</button></div><span className="section-label">{goal.emergency === 'yes' ? 'EMERGENCY FUND' : 'SAVINGS GOAL'}</span><h3>{goal.name}</h3><div className="goal-numbers"><strong>{money(goal.saved)}</strong><span>of {money(goal.target)}</span></div><div className="wide-progress"><span style={{ width: `${progress}%` }} /></div><p>{Math.round(progress)}% complete{goal.deadline ? ` · Target ${dateLabel(goal.deadline)}` : ''}</p></article> })}{finance.goals.length === 0 && <EmptyState title="Make your first savings goal" text="Try an emergency fund, holiday, or something you’re looking forward to." action="Create a goal" onClick={() => openModal('goal')} />}</section><section className="panel content-panel"><SectionHeading title="Emergency fund tracker" subtitle="A dedicated safety net for unexpected costs" action="Set up fund" onAction={() => openModal('goal', { emergency: 'yes' })} />{finance.goals.some((goal) => goal.emergency === 'yes') ? <p className="muted copy-line">{money(sum(finance.goals.filter((goal) => goal.emergency === 'yes').map((goal) => ({ amount: goal.saved }))))} saved across emergency fund goals.</p> : <p className="muted copy-line">Create an emergency fund goal to track your safety net separately.</p>}</section></div>}

        {activeTab === 'Investments' && <div className="page-content"><section className="welcome-row"><div><h2>Know what you own.</h2><p>Track stocks, mutual funds, gold, and fixed deposits.</p></div><button className="primary-button" onClick={() => openModal('investment')}>＋ Add investment</button></section><div className="stat-strip"><div><span>Portfolio value</span><strong>{money(sum(finance.investments.map((item) => ({ amount: item.currentValue || item.amount }))))}</strong></div><div><span>Invested amount</span><strong>{money(sum(finance.investments.map((item) => ({ amount: item.amount }))))}</strong></div><div><span>Holdings</span><strong>{finance.investments.length}</strong></div></div><section className="panel content-panel"><SectionHeading title="Your portfolio" subtitle="Values are manually tracked and are not live market prices" action="Add investment" onAction={() => openModal('investment')} /><div className="table-wrap"><table><thead><tr><th>Investment</th><th>Type</th><th>Units</th><th>Invested</th><th>Current value</th><th>Actions</th></tr></thead><tbody>{finance.investments.map((item) => <tr key={item.id}><td><span className="category-avatar">{item.name?.slice(0, 1).toUpperCase()}</span><strong>{item.name}</strong></td><td><span className="category-pill">{item.type}</span></td><td>{item.units || '—'}</td><td>{money(item.amount)}</td><td><strong>{money(item.currentValue || item.amount)}</strong></td><td><button className="row-action" onClick={() => openModal('investment', item)}>Edit</button><button className="row-action danger" onClick={() => removeRecord('investments', item.id)}>Delete</button></td></tr>)}</tbody></table>{finance.investments.length === 0 && <EmptyState title="Your portfolio starts here" text="Add an investment to keep its value alongside the rest of your finances." action="Add investment" onClick={() => openModal('investment')} />}</div></section></div>}

        {activeTab === 'Bills' && <div className="page-content"><section className="welcome-row"><div><h2>Keep the due dates in sight.</h2><p>Track recurring payments and upcoming bill reminders.</p></div><div className="button-cluster"><button className="secondary-button" onClick={() => openModal('reminder')}>＋ Add reminder</button><button className="primary-button" onClick={() => openModal('recurring')}>＋ Recurring payment</button></div></section><section className="two-column"><article className="panel content-panel"><SectionHeading title="Recurring payments" subtitle="Your regular monthly commitments" action="Add payment" onAction={() => openModal('recurring')} /><div className="simple-list">{finance.recurring.map((item) => <div className="simple-list-row" key={item.id}><span className="bill-icon">↻</span><div className="simple-list-main"><strong>{item.name}</strong><small>{item.category} · Due day {item.day || '—'} · {item.active ? 'Active' : 'Paused'}</small></div><strong>{money(item.amount)}</strong><button className="row-action" onClick={() => openModal('recurring', item)}>Edit</button><button className="row-action danger" onClick={() => removeRecord('recurring', item.id)}>Delete</button></div>)}{finance.recurring.length === 0 && <EmptyState title="No recurring payments" text="Add rent, subscriptions, or other regular bills." action="Add recurring" onClick={() => openModal('recurring')} />}</div></article><article className="panel content-panel"><SectionHeading title="Bill reminders" subtitle="Upcoming payments to remember" action="Add reminder" onAction={() => openModal('reminder')} /><div className="simple-list">{finance.reminders.map((item) => <div className="simple-list-row" key={item.id}><span className={item.done ? 'bill-icon done-icon' : 'bill-icon'}>{item.done ? '✓' : '◷'}</span><div className="simple-list-main"><strong>{item.name}</strong><small>Due {dateLabel(item.date)}{item.done ? ' · Paid' : ''}</small></div>{item.amount > 0 && <strong>{money(item.amount)}</strong>}<button className="row-action" onClick={() => persist({ ...finance, reminders: finance.reminders.map((reminder) => reminder.id === item.id ? { ...reminder, done: !reminder.done } : reminder) })}>{item.done ? 'Undo' : 'Mark paid'}</button><button className="row-action danger" onClick={() => removeRecord('reminders', item.id)}>Delete</button></div>)}{finance.reminders.length === 0 && <EmptyState title="No reminders yet" text="Add a due date so your next bill doesn’t sneak up on you." action="Add reminder" onClick={() => openModal('reminder')} />}</div></article></section></div>}

        {activeTab === 'Reports' && <div className="page-content report-page"><section className="welcome-row"><div><h2>Make sense of the month.</h2><p>{monthName} · Your numbers and practical, private insights.</p></div><button className="primary-button" onClick={() => window.print()}>⇩ Download PDF</button></section><section className="summary-grid report-summary"><article className="summary-card"><div className="card-label">Income</div><strong>{money(monthlyIncome)}</strong><div className="metric-foot">{monthTransactions.filter((item) => item.type === 'income').length} transactions</div></article><article className="summary-card"><div className="card-label">Expenses</div><strong>{money(monthlyExpenses)}</strong><div className="metric-foot">{monthTransactions.filter((item) => item.type === 'expense').length} transactions</div></article><article className="summary-card"><div className="card-label">Net savings</div><strong className={savings >= 0 ? 'income-text' : 'expense-text'}>{money(savings)}</strong><div className="metric-foot">{monthlyIncome ? `${Math.round(savings / monthlyIncome * 100)}% of monthly income` : 'No income recorded'}</div></article></section><section className="report-grid"><article className="panel content-panel"><SectionHeading title="Expense breakdown" subtitle="Categories for this month" /><div className="category-breakdown">{expenseCategories.map((item, index) => <div className="category-breakdown-row" key={item.category}><div className="category-breakdown-label"><span className={`category-color color-${index % 5}`} /><strong>{item.category}</strong><span>{money(item.amount)}</span><small>{monthlyExpenses ? Math.round(item.amount / monthlyExpenses * 100) : 0}%</small></div><div className="thin-progress"><span className={`color-fill-${index % 5}`} style={{ width: `${monthlyExpenses ? item.amount / monthlyExpenses * 100 : 0}%` }} /></div></div>)}{expenseCategories.length === 0 && <p className="muted copy-line">Add expenses to see a category breakdown.</p>}</div></article><article className="panel content-panel"><SectionHeading title="Financial insights" subtitle="Private guidance based on your entries" /><div className="insight-list">{insights.map((item, index) => <div className="insight-list-item" key={item}><span>{String(index + 1).padStart(2, '0')}</span><p>{item}</p></div>)}</div><p className="privacy-footnote">Insights are generated on this device from your data. They are not financial advice.</p></article></section><section className="panel content-panel"><SectionHeading title="Monthly transaction history" subtitle={`${monthTransactions.length} entries in ${monthName}`} /><TransactionTable transactions={monthTransactions} onEdit={(item) => openModal(item.type === 'income' ? 'income' : 'transaction', item)} onDelete={(id) => removeRecord('transactions', id)} onAdd={() => openModal('transaction')} /></section></div>}
      </main>

      {modal && modal !== 'profile' && modal !== 'password' && <RecordModal kind={modal} item={editing} monthlyBudget={finance.monthlyBudget} busy={busy} onClose={() => setModal(null)} onSubmit={modal === 'monthlyBudget' ? async (event) => { event.preventDefault(); const value = Number(new FormData(event.currentTarget).get('monthlyBudget')); if (value > 0) { if (await persist({ ...finance, monthlyBudget: value })) setModal(null) } } : saveRecord} />}
      {modal === 'profile' && <ModalShell title="Profile settings" onClose={() => setModal(null)}><form onSubmit={saveProfile}><label>Full name<input name="name" required defaultValue={user?.name} /></label><label>Email address<input name="email" type="email" required defaultValue={user?.email} /></label><button className="submit-button" disabled={busy}>{busy ? 'Saving...' : 'Save profile'}</button></form><button className="auth-switch modal-password-link" onClick={() => setModal('password')}>Change password →</button></ModalShell>}
      {modal === 'password' && <ModalShell title="Change password" onClose={() => setModal(null)}><form onSubmit={savePassword}><label>Current password<input name="currentPassword" type="password" required autoComplete="current-password" /></label><label>New password<input name="password" type="password" required minLength="8" autoComplete="new-password" /></label><label>Confirm new password<input name="confirmPassword" type="password" required minLength="8" autoComplete="new-password" /></label><button className="submit-button" disabled={busy}>{busy ? 'Saving...' : 'Update password'}</button></form></ModalShell>}
    </div>
  )
}

function MonthlyChart({ transactions, currentMonth }) {
  const [year, month] = currentMonth.split('-').map(Number)
  const months = Array.from({ length: 6 }, (_, index) => new Date(year, month - 6 + index, 1))
  const amounts = months.map((date) => sum(transactions.filter((item) => item.type === 'expense' && item.date?.startsWith(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`))))
  const max = Math.max(...amounts, 1)
  return <div className="chart" aria-label="Monthly expense chart">{months.map((date, index) => <div className="bar-column" key={`${date.getFullYear()}-${date.getMonth()}`}><span className="chart-value">{amounts[index] ? money(amounts[index]) : ''}</span><div className="bar-track"><div className={index === 5 ? 'bar active' : 'bar'} style={{ height: `${Math.max(amounts[index] / max * 100, amounts[index] ? 8 : 2)}%` }} /></div><span>{date.toLocaleDateString('en-IN', { month: 'short' })}</span></div>)}</div>
}

function TransactionTable({ transactions, onEdit, onDelete, onAdd, compact = false, incomeOnly = false }) {
  return <section className="panel transactions-panel"><div className="panel-heading"><div><p>{compact ? 'Recent transactions' : incomeOnly ? 'Income history' : 'Transaction history'}</p>{compact && <span className="panel-subtitle">Your latest activity</span>}</div><button className="secondary-button small-button" onClick={onAdd}>＋ Add {incomeOnly ? 'income' : 'transaction'}</button></div><div className="table-wrap"><table><thead><tr><th>Transaction</th><th>Category</th><th>Date</th><th>Amount</th><th>Actions</th></tr></thead><tbody>{transactions.map((item) => <tr key={item.id}><td><span className={`transaction-icon ${item.type}`}>{item.type === 'income' ? '↗' : '↘'}</span><div className="transaction-name"><strong>{item.name}</strong>{item.source && <small>{item.source}</small>}</div></td><td><span className="category-pill">{item.category}</span></td><td>{dateLabel(item.date)}</td><td className={item.type === 'income' ? 'amount income' : 'amount'}>{item.type === 'income' ? '+' : '−'}{money(item.amount)}</td><td className="table-actions"><button className="row-action" onClick={() => onEdit(item)}>Edit</button><button className="row-action danger" onClick={() => onDelete(item.id)}>Delete</button></td></tr>)}</tbody></table>{transactions.length === 0 && <EmptyState title="Nothing here yet" text="Add your first entry to start tracking." action={incomeOnly ? 'Add income' : 'Add transaction'} onClick={onAdd} />}</div></section>
}

function SectionHeading({ title, subtitle, action, onAction }) { return <div className="section-heading"><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action && <button className="text-button" onClick={onAction}>{action} →</button>}</div> }
function EmptyState({ title, text, action, onClick }) { return <div className="empty-state"><span>✳</span><h3>{title}</h3><p>{text}</p>{action && <button className="secondary-button" onClick={onClick}>{action}</button>}</div> }
function ModalShell({ title, onClose, children }) { return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="modal"><div className="modal-heading"><div><span className="section-label">MONTRA</span><h2>{title}</h2></div><button type="button" onClick={onClose} aria-label="Close">×</button></div>{children}</section></div> }
function RecordModal({ kind, item, monthlyBudget, busy, onClose, onSubmit }) {
  const title = { transaction: item ? 'Edit transaction' : 'Add transaction', income: item ? 'Edit income' : 'Add income', budget: item ? 'Edit category budget' : 'Set category budget', goal: item ? 'Edit savings goal' : 'Create savings goal', investment: item ? 'Edit investment' : 'Add investment', recurring: item ? 'Edit recurring payment' : 'Add recurring payment', reminder: item ? 'Edit bill reminder' : 'Add bill reminder', monthlyBudget: 'Set monthly budget' }[kind]
  const input = (label, name, type = 'text', extra = {}) => <label>{label}<input name={name} type={type} required={extra.required !== false} defaultValue={item?.[name] ?? extra.defaultValue ?? ''} min={extra.min} step={extra.step} placeholder={extra.placeholder} /></label>
  return <ModalShell title={title} onClose={onClose}><form onSubmit={onSubmit}>
    {kind === 'transaction' && <>{input('Description', 'name', 'text', { placeholder: 'e.g. Grocery shopping' })}<div className="form-row">{input('Amount (₹)', 'amount', 'number', { min: '.01', step: '.01' })}<label>Type<select name="type" defaultValue={item?.type || 'expense'}><option value="expense">Expense</option><option value="income">Income</option></select></label></div><div className="form-row">{input('Category', 'category', 'text', { placeholder: 'Groceries' })}{input('Date', 'date', 'date', { defaultValue: item?.date || today })}</div>{item?.type === 'income' && input('Income source', 'source', 'text', { required: false, placeholder: 'Salary, business, other' })}</>}
    {kind === 'income' && <>{input('Income description', 'name', 'text', { placeholder: 'e.g. Monthly salary' })}<div className="form-row">{input('Amount (₹)', 'amount', 'number', { min: '.01', step: '.01' })}<label>Income type<select name="source" defaultValue={item?.source || 'Salary'}><option>Salary</option><option>Business income</option><option>Freelance</option><option>Investment returns</option><option>Other income</option></select></label></div><div className="form-row">{input('Category', 'category', 'text', { defaultValue: item?.category || 'Salary' })}{input('Date', 'date', 'date', { defaultValue: item?.date || today })}</div></>}
    {kind === 'budget' && <>{input('Category', 'category', 'text', { placeholder: 'e.g. Groceries' })}<div className="form-row">{input('Monthly limit (₹)', 'limit', 'number', { min: '1', step: '.01' })}{input('Spent so far (₹)', 'spent', 'number', { min: '0', step: '.01', required: false, defaultValue: item?.spent || 0 })}</div></>}
    {kind === 'goal' && <>{input('Goal name', 'name', 'text', { placeholder: 'e.g. Emergency fund' })}<div className="form-row">{input('Target amount (₹)', 'target', 'number', { min: '1', step: '.01' })}{input('Saved so far (₹)', 'saved', 'number', { min: '0', step: '.01', required: false, defaultValue: item?.saved || 0 })}</div><div className="form-row"><label>Goal type<select name="emergency" defaultValue={item?.emergency || 'no'}><option value="no">Savings goal</option><option value="yes">Emergency fund</option></select></label>{input('Target date', 'deadline', 'date', { required: false })}</div></>}
    {kind === 'investment' && <>{input('Investment name', 'name', 'text', { placeholder: 'e.g. Nifty 50 Index Fund' })}<div className="form-row"><label>Investment type<select name="type" defaultValue={item?.type || 'Mutual fund'}>{['Stock', 'Mutual fund', 'Gold', 'Fixed deposit', 'Other'].map((type) => <option key={type}>{type}</option>)}</select></label>{input('Units', 'units', 'number', { min: '0', step: '.001', required: false })}</div><div className="form-row">{input('Invested amount (₹)', 'amount', 'number', { min: '.01', step: '.01' })}{input('Current value (₹)', 'currentValue', 'number', { min: '0', step: '.01', required: false })}</div></>}
    {kind === 'recurring' && <>{input('Payment name', 'name', 'text', { placeholder: 'e.g. Rent' })}<div className="form-row">{input('Amount (₹)', 'amount', 'number', { min: '.01', step: '.01' })}{input('Category', 'category', 'text', { placeholder: 'Housing' })}</div>{input('Due day of month', 'day', 'number', { min: '1', max: '31', placeholder: '1–31' })}<label>Status<select name="active" defaultValue={item?.active === false ? 'false' : 'true'}><option value="true">Active</option><option value="false">Paused</option></select></label></>}
    {kind === 'reminder' && <>{input('Bill or reminder name', 'name', 'text', { placeholder: 'e.g. Electricity bill' })}<div className="form-row">{input('Due date', 'date', 'date', { defaultValue: item?.date || today })}{input('Amount (₹)', 'amount', 'number', { min: '0', step: '.01', required: false })}</div></>}
    {kind === 'monthlyBudget' && input('Monthly budget (₹)', 'monthlyBudget', 'number', { min: '1', step: '.01', defaultValue: monthlyBudget || 30000 })}
    <button className="submit-button" disabled={busy}>{busy ? 'Saving...' : item ? 'Save changes' : kind === 'budget' ? 'Save budget' : kind === 'goal' ? 'Save goal' : kind === 'investment' ? 'Save investment' : kind === 'recurring' ? 'Save payment' : kind === 'reminder' ? 'Save reminder' : kind === 'monthlyBudget' ? 'Save monthly budget' : 'Save transaction'}</button>
  </form></ModalShell>
}

export default App
