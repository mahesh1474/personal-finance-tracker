/* ====================================================================
   LEDGER — Personal Finance Tracker
   Vanilla JS, no build step, no backend. Everything lives in
   localStorage under one namespaced key so it's safe to deploy as-is
   on GitHub Pages.

   DATA SHAPE (in localStorage under STORAGE_KEY):
   {
     months: {
       "2026-01": {
         income:  [ { id, date, source,   amount, notes } ],
         expense: [ { id, date, category, amount, notes } ]
       },
       ...
     },
     activeMonth: "2026-01",
     theme: "light" | "dark",

     // ---- Loan Management (v2 addition) ----
     loans: [
       {
         id, name, type,
         originalAmount, outstandingAmount, emiAmount,
         interestRate,            // optional, may be null
         startDate, endDate,      // "YYYY-MM-DD"
         notes,
         status: "active" | "closed",
         closedDate: "YYYY-MM-DD" | null,
         history: [               // debt reduction history for this loan
           { date: "YYYY-MM-DD", outstandingAmount, reducedBy }
         ]
       }
     ],
     emiPayments: {
       // month key -> { loanId: "paid" | "pending" }
       "2026-01": { "loan-abc123": "paid", "loan-def456": "pending" }
     },
     activeLoanView: "add" | "emi",  // which tab is open in Loan Management

     // ---- Planning & Achievements (v3 addition) ----
     extraMonthlyPayment: 0,         // used by the Debt-Free Planner
     scenarioExtras: [0, 5000, 10000], // What-If Simulator's 3 comparison amounts

     receivables: [                  // money owed TO the user
       { id, person, amount, dateGiven, expectedReturnDate, notes,
         status: "pending" | "partial" | "returned", returnedAmount }
     ],
     borrowings: [                   // money the user owes to individuals
       { id, person, amount, dateBorrowed, dueDate, notes,
         status: "pending" | "partial" | "repaid", repaidAmount }
     ],

     netWorth: {
       cashSavings: 0, bankBalance: 0, mutualFunds: 0, investments: 0,
       history: [ { date: "YYYY-MM-DD", netWorth, assets, liabilities } ]
     },

     goals: [
       { id, name, targetAmount, currentAmount, targetDate, createdDate, achievedDate }
     ],

     emergencyFund: { targetAmount: 0, currentAmount: 0 },

     achievements: {
       badges: [ { id, milestoneAmount, dateEarned } ],     // debt-reduction milestones
       timeline: [ { id, date, label, type } ],             // journey events (auto + manual)
       streaks: {
         savings: { current: 0, best: 0, lastQualifyingMonth: null },
         emiOnTime: { current: 0, best: 0, lastQualifyingMonth: null }
       },
       journeyStartDate: "YYYY-MM-DD" | null,
       healthScoreHistory: [ { month: "YYYY-MM", score: 0 } ]  // one point per visited month
     }
   }
   ==================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------
     CONSTANTS
     ------------------------------------------------------------------ */
  const STORAGE_KEY = 'ledger.financeTracker.v1';

  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const EXPENSE_CATEGORY_COLORS = {
    Food: '#E08573',
    Fuel: '#D9A441',
    Mobile: '#6FA8C9',
    Internet: '#7C8FD6',
    Family: '#C77DC2',
    Shopping: '#E07AA0',
    Medical: '#5FB89C',
    Travel: '#82C46B',
    Miscellaneous: '#A39C8E'
  };

  const currencyFormatter = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  });

  const currencyFormatterPrecise = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  });

  /* ------------------------------------------------------------------
     SVG ICON LIBRARY (v4)
     Stroke-based line icons, 24x24 viewBox, "currentColor" stroke so
     they inherit context color. Replaces emoji used across summary
     cards, insights, badges, streaks, scoreboard, timeline, and modals.
     Kept as small template strings rather than a sprite sheet so each
     call site can size/color them with normal CSS.
     ------------------------------------------------------------------ */
  const ICONS = {
    income: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`,
    expense: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>`,
    savings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18M3 12a9 9 0 0 1 18 0M3 12a9 9 0 0 0 18 0" /><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>`,
    debt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="12" rx="2"/><path d="M3 11h18M7 15h2"/></svg>`,
    emi: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>`,
    paid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
    remaining: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12A10 10 0 1 1 12 2"/><path d="M22 2 12 12"/></svg>`,
    target: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>`,
    flag: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h13l-3 4 3 4H5"/></svg>`,
    warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.86 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.86a2 2 0 0 0-3.4 0z"/></svg>`,
    trendDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l7 7 4-4 7 7"/><path d="M21 13v4h-4"/></svg>`,
    trendUp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l7-7 4 4 7-7"/><path d="M21 11V7h-4"/></svg>`,
    wallet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7H6a2 2 0 0 1 0-4h11v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-8H5a2 2 0 0 1 0-4h16v-4"/></svg>`,
    folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>`,
    pulse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2 8 4-16 2 8h6"/></svg>`,
    food: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7a4 4 0 0 0 4 4v9M7 2v7M11 2v7"/><path d="M17 2c-2 2-2 6 0 9 1 1 1 2 1 3v6"/></svg>`,
    trophy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 5H4a2 2 0 0 0 0 4h.5M17 5h3a2 2 0 0 1 0 4h-.5"/></svg>`,
    medal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="15" r="6"/><path d="M9 10.5 7 3h3l2 5M15 10.5 17 3h-3l-2 5"/></svg>`,
    flame: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4-1 6-4 6-8 0-2-1-3-2-4 .3 2-.7 3-1.5 2.3C15 11 14 9 14 7c-3 1-6 4-6 8 0 .8.1 1.5.4 2.2C7.5 16 7 14.7 7 13c-1.3 1.3-2 3-2 5 0 2.2 3 4 7 4z"/></svg>`,
    checkCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5 11 15l5-5.5"/></svg>`,
    calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18M8 3v4M16 3v4"/></svg>`,
    handshake: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l4-4 4 2 2-2 4 4-3 3-2-2-2 2-3-3"/><path d="M11 13l2 2 4-4 4 4-2 2"/></svg>`,
    shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>`,
    heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-4.5-9.5-9C1 8.5 2 5 5.5 4.5 8 4 10 5.5 12 8c2-2.5 4-4 6.5-3.5C21.9 5 23 8.5 21.5 12c-2.5 4.5-9.5 9-9.5 9z"/></svg>`,
    compass: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M14.5 9.5 10 14l-1.5 1.5L14.5 9.5z"/></svg>`,
    sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>`,
    document: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v4h4M9 13h6M9 17h6"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>`,
    lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
    confetti: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l3-9M9 20l2-7M14 20l1-5"/><circle cx="17" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="20" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="13" cy="4" r="1" fill="currentColor" stroke="none"/></svg>`
  };

  /** Returns an inline SVG icon string sized via the `.icon-svg` class so
   *  callers don't need to repeat width/height/stroke inline each time. */
  function svgIcon(name, extraClass) {
    const markup = ICONS[name] || ICONS.sparkles;
    return markup.replace('<svg ', `<svg class="icon-svg${extraClass ? ' ' + extraClass : ''}" `);
  }


  /* ------------------------------------------------------------------
     STATE
     ------------------------------------------------------------------ */
  let state = loadState();

  // Transient UI state (not persisted)
  const ui = {
    activeFormTab: 'income',
    editing: { type: null, id: null },     // currently-edited entry, if any
    pendingDelete: { type: null, id: null }, // entry queued for delete-confirmation
    search: '',
    filterType: 'all',
    filterCategory: 'all',
    sortDir: 'desc' // 'desc' = newest first
  };

  let pieChart = null;
  let barChart = null;

  /* ------------------------------------------------------------------
     STORAGE HELPERS
     ------------------------------------------------------------------ */

  /** Load state from localStorage, seeding sensible defaults on first run. */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.months) {
          // Backward-compatible migration: existing users from v1 won't have
          // loans/emiPayments yet. Seed them in place without touching
          // anything else, so all existing finance-tracker data is preserved.
          if (!Array.isArray(parsed.loans)) parsed.loans = [];
          if (!parsed.emiPayments || typeof parsed.emiPayments !== 'object') parsed.emiPayments = {};
          if (!parsed.activeLoanView) parsed.activeLoanView = 'add';

          // v3 migration: Planning & Achievements. Same approach — seed
          // missing fields in place, never overwrite anything that exists.
          if (typeof parsed.extraMonthlyPayment !== 'number') parsed.extraMonthlyPayment = 0;
          if (!Array.isArray(parsed.scenarioExtras)) parsed.scenarioExtras = [0, 5000, 10000];
          if (!Array.isArray(parsed.receivables)) parsed.receivables = [];
          if (!Array.isArray(parsed.borrowings)) parsed.borrowings = [];
          if (!parsed.netWorth || typeof parsed.netWorth !== 'object') {
            parsed.netWorth = { cashSavings: 0, bankBalance: 0, mutualFunds: 0, investments: 0, history: [] };
          }
          if (!Array.isArray(parsed.netWorth.history)) parsed.netWorth.history = [];
          if (!Array.isArray(parsed.goals)) parsed.goals = [];
          if (!parsed.emergencyFund || typeof parsed.emergencyFund !== 'object') {
            parsed.emergencyFund = { targetAmount: 0, currentAmount: 0 };
          }
          if (!parsed.achievements || typeof parsed.achievements !== 'object') {
            parsed.achievements = {
              badges: [],
              timeline: [],
              streaks: {
                savings: { current: 0, best: 0, lastQualifyingMonth: null },
                emiOnTime: { current: 0, best: 0, lastQualifyingMonth: null }
              },
              journeyStartDate: null
            };
          }
          if (!Array.isArray(parsed.achievements.badges)) parsed.achievements.badges = [];
          if (!Array.isArray(parsed.achievements.timeline)) parsed.achievements.timeline = [];
          if (!parsed.achievements.streaks) {
            parsed.achievements.streaks = {
              savings: { current: 0, best: 0, lastQualifyingMonth: null },
              emiOnTime: { current: 0, best: 0, lastQualifyingMonth: null }
            };
          }
          if (!Array.isArray(parsed.achievements.healthScoreHistory)) parsed.achievements.healthScoreHistory = [];
          if (!parsed.activeAppView) parsed.activeAppView = 'finance';

          return parsed;
        }
      }
    } catch (err) {
      console.error('Ledger: failed to parse saved data, starting fresh.', err);
    }

    // First-time default: current month, pre-seeded with the next two months too,
    // matching the brief's example of Jan/Feb/Mar style multi-month setup.
    const now = new Date();
    const currentKey = monthKey(now.getFullYear(), now.getMonth());
    return {
      months: { [currentKey]: emptyMonth() },
      activeMonth: currentKey,
      theme: window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
      loans: [],
      emiPayments: {},
      activeLoanView: 'add',
      activeAppView: 'finance',

      extraMonthlyPayment: 0,
      scenarioExtras: [0, 5000, 10000],
      receivables: [],
      borrowings: [],
      netWorth: { cashSavings: 0, bankBalance: 0, mutualFunds: 0, investments: 0, history: [] },
      goals: [],
      emergencyFund: { targetAmount: 0, currentAmount: 0 },
      achievements: {
        badges: [],
        timeline: [],
        streaks: {
          savings: { current: 0, best: 0, lastQualifyingMonth: null },
          emiOnTime: { current: 0, best: 0, lastQualifyingMonth: null }
        },
        journeyStartDate: null,
        healthScoreHistory: []
      }
    };
  }

  /** Persist the entire state object to localStorage. */
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Ledger: failed to save data.', err);
      showToast('Could not save — your browser storage may be full.');
    }
  }

  function emptyMonth() {
    return { income: [], expense: [] };
  }

  /** Build the "YYYY-MM" key used to index months. */
  function monthKey(year, monthIndexZeroBased) {
    return `${year}-${String(monthIndexZeroBased + 1).padStart(2, '0')}`;
  }

  /** Human label for a "YYYY-MM" key, e.g. "January 2026". */
  function monthLabel(key) {
    const [y, m] = key.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
  }

  /** Ensure a month exists in state.months, creating it empty if missing. */
  function ensureMonth(key) {
    if (!state.months[key]) state.months[key] = emptyMonth();
  }

  function getActiveMonthData() {
    ensureMonth(state.activeMonth);
    return state.months[state.activeMonth];
  }

  /* ------------------------------------------------------------------
     ID GENERATION
     ------------------------------------------------------------------ */
  function generateId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /* ------------------------------------------------------------------
     DOM REFERENCES
     ------------------------------------------------------------------ */
  const el = {
    monthSelector: document.getElementById('monthSelector'),
    prevMonthBtn: document.getElementById('prevMonthBtn'),
    nextMonthBtn: document.getElementById('nextMonthBtn'),
    addMonthBtn: document.getElementById('addMonthBtn'),
    themeToggle: document.getElementById('themeToggle'),

    /* ---- v5: loading overlay, hamburger nav, mobile drawer ---- */
    loadingOverlay: document.getElementById('loadingOverlay'),
    hamburgerBtn: document.getElementById('hamburgerBtn'),
    navDrawer: document.getElementById('navDrawer'),
    navDrawerBackdrop: document.getElementById('navDrawerBackdrop'),
    navDrawerCloseBtn: document.getElementById('navDrawerCloseBtn'),
    drawerViewFinanceBtn: document.getElementById('drawerViewFinanceBtn'),
    drawerViewLoansBtn: document.getElementById('drawerViewLoansBtn'),
    drawerViewPlanningBtn: document.getElementById('drawerViewPlanningBtn'),
    drawerViewAchievementsBtn: document.getElementById('drawerViewAchievementsBtn'),
    drawerMonthSelector: document.getElementById('drawerMonthSelector'),
    drawerPrevMonthBtn: document.getElementById('drawerPrevMonthBtn'),
    drawerNextMonthBtn: document.getElementById('drawerNextMonthBtn'),
    drawerAddMonthBtn: document.getElementById('drawerAddMonthBtn'),
    drawerMonthSection: document.getElementById('drawerMonthSection'),
    drawerExportBtn: document.getElementById('drawerExportBtn'),

    /* ---- v5: footer ---- */
    footerYear: document.getElementById('footerYear'),
    footerViewBtns: document.querySelectorAll('[data-footer-view]'),

    totalIncomeValue: document.getElementById('totalIncomeValue'),
    totalExpenseValue: document.getElementById('totalExpenseValue'),
    totalSavingsValue: document.getElementById('totalSavingsValue'),
    incomeCount: document.getElementById('incomeCount'),
    expenseCount: document.getElementById('expenseCount'),
    savingsRate: document.getElementById('savingsRate'),

    entryTabs: document.querySelectorAll('.entry-tab'),
    incomeForm: document.getElementById('incomeForm'),
    expenseForm: document.getElementById('expenseForm'),

    incomeEditId: document.getElementById('incomeEditId'),
    incomeDate: document.getElementById('incomeDate'),
    incomeSource: document.getElementById('incomeSource'),
    incomeAmount: document.getElementById('incomeAmount'),
    incomeNotes: document.getElementById('incomeNotes'),
    incomeSubmitBtn: document.getElementById('incomeSubmitBtn'),
    incomeCancelBtn: document.getElementById('incomeCancelBtn'),

    expenseEditId: document.getElementById('expenseEditId'),
    expenseDate: document.getElementById('expenseDate'),
    expenseCategory: document.getElementById('expenseCategory'),
    expenseAmount: document.getElementById('expenseAmount'),
    expenseDescription: document.getElementById('expenseDescription'),
    expenseSubmitBtn: document.getElementById('expenseSubmitBtn'),
    expenseCancelBtn: document.getElementById('expenseCancelBtn'),

    searchInput: document.getElementById('searchInput'),
    filterType: document.getElementById('filterType'),
    filterCategory: document.getElementById('filterCategory'),
    sortDateBtn: document.getElementById('sortDateBtn'),
    sortIcon: document.getElementById('sortIcon'),

    historyTableBody: document.getElementById('historyTableBody'),
    tableEmptyState: document.getElementById('tableEmptyState'),

    confirmModal: document.getElementById('confirmModal'),
    confirmModalText: document.getElementById('confirmModalText'),
    confirmCancelBtn: document.getElementById('confirmCancelBtn'),
    confirmDeleteBtn: document.getElementById('confirmDeleteBtn'),

    addMonthModal: document.getElementById('addMonthModal'),
    newMonthInput: document.getElementById('newMonthInput'),
    addMonthCancelBtn: document.getElementById('addMonthCancelBtn'),
    addMonthConfirmBtn: document.getElementById('addMonthConfirmBtn'),

    exportDataBtn: document.getElementById('exportDataBtn'),
    toast: document.getElementById('toast'),

    pieEmptyState: document.getElementById('pieEmptyState'),
    expensePieChart: document.getElementById('expensePieChart'),
    incomeExpenseBarChart: document.getElementById('incomeExpenseBarChart'),

    /* ---- Loan Management (v2 addition) ---- */
    viewFinanceBtn: document.getElementById('viewFinanceBtn'),
    viewLoansBtn: document.getElementById('viewLoansBtn'),
    financeView: document.getElementById('financeView'),
    loansView: document.getElementById('loansView'),

    totalOutstandingValue: document.getElementById('totalOutstandingValue'),
    activeLoanCount: document.getElementById('activeLoanCount'),
    totalMonthlyEmiValue: document.getElementById('totalMonthlyEmiValue'),
    emiLoanCount: document.getElementById('emiLoanCount'),
    debtPaidValue: document.getElementById('debtPaidValue'),
    debtPaidMeta: document.getElementById('debtPaidMeta'),
    remainingDebtValue: document.getElementById('remainingDebtValue'),
    closedLoanCount: document.getElementById('closedLoanCount'),

    debtProgressPercent: document.getElementById('debtProgressPercent'),
    debtProgressFill: document.getElementById('debtProgressFill'),
    debtStartedValue: document.getElementById('debtStartedValue'),
    debtCurrentValue: document.getElementById('debtCurrentValue'),

    insightsGrid: document.getElementById('insightsGrid'),

    monthlySummaryMonthLabel: document.getElementById('monthlySummaryMonthLabel'),
    msIncome: document.getElementById('msIncome'),
    msExpenses: document.getElementById('msExpenses'),
    msEmis: document.getElementById('msEmis'),
    msSurplus: document.getElementById('msSurplus'),

    debtTrendChart: document.getElementById('debtTrendChart'),
    debtTrendEmptyState: document.getElementById('debtTrendEmptyState'),
    loanDistributionChart: document.getElementById('loanDistributionChart'),
    loanDistributionEmptyState: document.getElementById('loanDistributionEmptyState'),
    debtReductionChart: document.getElementById('debtReductionChart'),
    debtReductionEmptyState: document.getElementById('debtReductionEmptyState'),

    loanTabs: document.querySelectorAll('[data-loan-tab]'),
    loanForm: document.getElementById('loanForm'),
    loanEditId: document.getElementById('loanEditId'),
    loanName: document.getElementById('loanName'),
    loanType: document.getElementById('loanType'),
    loanOriginalAmount: document.getElementById('loanOriginalAmount'),
    loanOutstandingAmount: document.getElementById('loanOutstandingAmount'),
    loanEmiAmount: document.getElementById('loanEmiAmount'),
    loanInterestRate: document.getElementById('loanInterestRate'),
    loanStartDate: document.getElementById('loanStartDate'),
    loanEndDate: document.getElementById('loanEndDate'),
    loanNotes: document.getElementById('loanNotes'),
    loanSubmitBtn: document.getElementById('loanSubmitBtn'),
    loanCancelBtn: document.getElementById('loanCancelBtn'),

    emiMonthLabel: document.getElementById('emiMonthLabel'),
    emiMonthTotals: document.getElementById('emiMonthTotals'),
    emiList: document.getElementById('emiList'),
    emiEmptyState: document.getElementById('emiEmptyState'),

    loansTableBody: document.getElementById('loansTableBody'),
    loansEmptyState: document.getElementById('loansEmptyState'),
    closedLoansTableBody: document.getElementById('closedLoansTableBody'),
    closedLoansEmptyState: document.getElementById('closedLoansEmptyState'),

    updateOutstandingModal: document.getElementById('updateOutstandingModal'),
    updateOutstandingLoanName: document.getElementById('updateOutstandingLoanName'),
    newOutstandingInput: document.getElementById('newOutstandingInput'),
    updateOutstandingCancelBtn: document.getElementById('updateOutstandingCancelBtn'),
    updateOutstandingConfirmBtn: document.getElementById('updateOutstandingConfirmBtn'),

    /* ---- Planning & Achievements (v3 addition) ---- */
    viewPlanningBtn: document.getElementById('viewPlanningBtn'),
    viewAchievementsBtn: document.getElementById('viewAchievementsBtn'),
    planningView: document.getElementById('planningView'),
    achievementsView: document.getElementById('achievementsView'),

    plannerTotalDebt: document.getElementById('plannerTotalDebt'),
    plannerMonthlyEmi: document.getElementById('plannerMonthlyEmi'),
    plannerExtraPayment: document.getElementById('plannerExtraPayment'),
    plannerResult: document.getElementById('plannerResult'),

    scenarioInputs: document.getElementById('scenarioInputs'),
    scenarioCards: document.getElementById('scenarioCards'),

    totalReceivableValue: document.getElementById('totalReceivableValue'),
    receivableCount: document.getElementById('receivableCount'),
    receivableForm: document.getElementById('receivableForm'),
    receivableEditId: document.getElementById('receivableEditId'),
    receivablePerson: document.getElementById('receivablePerson'),
    receivableAmount: document.getElementById('receivableAmount'),
    receivableDateGiven: document.getElementById('receivableDateGiven'),
    receivableExpectedReturn: document.getElementById('receivableExpectedReturn'),
    receivableStatus: document.getElementById('receivableStatus'),
    receivableNotes: document.getElementById('receivableNotes'),
    receivableSubmitBtn: document.getElementById('receivableSubmitBtn'),
    receivableCancelBtn: document.getElementById('receivableCancelBtn'),
    receivableSearchInput: document.getElementById('receivableSearchInput'),
    receivablesTableBody: document.getElementById('receivablesTableBody'),
    receivablesEmptyState: document.getElementById('receivablesEmptyState'),

    totalBorrowedValue: document.getElementById('totalBorrowedValue'),
    borrowingCount: document.getElementById('borrowingCount'),
    borrowingForm: document.getElementById('borrowingForm'),
    borrowingEditId: document.getElementById('borrowingEditId'),
    borrowingPerson: document.getElementById('borrowingPerson'),
    borrowingAmount: document.getElementById('borrowingAmount'),
    borrowingDateBorrowed: document.getElementById('borrowingDateBorrowed'),
    borrowingDueDate: document.getElementById('borrowingDueDate'),
    borrowingStatus: document.getElementById('borrowingStatus'),
    borrowingNotes: document.getElementById('borrowingNotes'),
    borrowingSubmitBtn: document.getElementById('borrowingSubmitBtn'),
    borrowingCancelBtn: document.getElementById('borrowingCancelBtn'),
    borrowingSearchInput: document.getElementById('borrowingSearchInput'),
    borrowingsTableBody: document.getElementById('borrowingsTableBody'),
    borrowingsEmptyState: document.getElementById('borrowingsEmptyState'),

    nwCashSavings: document.getElementById('nwCashSavings'),
    nwBankBalance: document.getElementById('nwBankBalance'),
    nwMutualFunds: document.getElementById('nwMutualFunds'),
    nwInvestments: document.getElementById('nwInvestments'),
    nwSaveBtn: document.getElementById('nwSaveBtn'),
    networthBreakdown: document.getElementById('networthBreakdown'),

    goalForm: document.getElementById('goalForm'),
    goalEditId: document.getElementById('goalEditId'),
    goalName: document.getElementById('goalName'),
    goalTargetAmount: document.getElementById('goalTargetAmount'),
    goalCurrentAmount: document.getElementById('goalCurrentAmount'),
    goalTargetDate: document.getElementById('goalTargetDate'),
    goalSubmitBtn: document.getElementById('goalSubmitBtn'),
    goalCancelBtn: document.getElementById('goalCancelBtn'),
    goalsGrid: document.getElementById('goalsGrid'),
    goalsEmptyState: document.getElementById('goalsEmptyState'),

    efTarget: document.getElementById('efTarget'),
    efCurrent: document.getElementById('efCurrent'),
    efSaveBtn: document.getElementById('efSaveBtn'),
    efAmountsLabel: document.getElementById('efAmountsLabel'),
    efProgressPercent: document.getElementById('efProgressPercent'),
    efProgressFill: document.getElementById('efProgressFill'),

    healthScoreRing: document.getElementById('healthScoreRing'),
    healthScoreValue: document.getElementById('healthScoreValue'),
    healthScoreBadge: document.getElementById('healthScoreBadge'),
    healthScoreSuggestions: document.getElementById('healthScoreSuggestions'),

    smartInsightsGrid: document.getElementById('smartInsightsGrid'),

    netWorthTrendChart: document.getElementById('netWorthTrendChart'),
    netWorthTrendEmptyState: document.getElementById('netWorthTrendEmptyState'),
    debtVsAssetsChart: document.getElementById('debtVsAssetsChart'),
    receivablesBreakdownChart: document.getElementById('receivablesBreakdownChart'),
    receivablesBreakdownEmptyState: document.getElementById('receivablesBreakdownEmptyState'),
    healthScoreTrendChart: document.getElementById('healthScoreTrendChart'),
    healthScoreTrendEmptyState: document.getElementById('healthScoreTrendEmptyState'),

    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonBtn: document.getElementById('importJsonBtn'),
    importJsonInput: document.getElementById('importJsonInput'),
    downloadMonthlyReportBtn: document.getElementById('downloadMonthlyReportBtn'),
    importConfirmModal: document.getElementById('importConfirmModal'),
    importConfirmCancelBtn: document.getElementById('importConfirmCancelBtn'),
    importConfirmProceedBtn: document.getElementById('importConfirmProceedBtn'),

    amountUpdateModal: document.getElementById('amountUpdateModal'),
    amountUpdateTitle: document.getElementById('amountUpdateTitle'),
    amountUpdateSubtext: document.getElementById('amountUpdateSubtext'),
    amountUpdateLabel: document.getElementById('amountUpdateLabel'),
    amountUpdateInput: document.getElementById('amountUpdateInput'),
    amountUpdateCancelBtn: document.getElementById('amountUpdateCancelBtn'),
    amountUpdateConfirmBtn: document.getElementById('amountUpdateConfirmBtn'),

    countdownDateLabel: document.getElementById('countdownDateLabel'),
    countdownDays: document.getElementById('countdownDays'),
    countdownMonths: document.getElementById('countdownMonths'),
    countdownPercent: document.getElementById('countdownPercent'),

    motivationBanner: document.getElementById('motivationBanner'),
    scoreboardGrid: document.getElementById('scoreboardGrid'),
    streaksGrid: document.getElementById('streaksGrid'),
    badgesGrid: document.getElementById('badgesGrid'),
    victoryMonthLabel: document.getElementById('victoryMonthLabel'),
    victoryList: document.getElementById('victoryList'),
    journeyTimeline: document.getElementById('journeyTimeline'),
    timelineEmptyState: document.getElementById('timelineEmptyState'),

    yearReviewSelector: document.getElementById('yearReviewSelector'),
    yearReviewGrid: document.getElementById('yearReviewGrid'),
    yearReviewAchievement: document.getElementById('yearReviewAchievement'),

    celebrationModal: document.getElementById('celebrationModal'),
    celebrationConfetti: document.getElementById('celebrationConfetti'),
    celebrationLoanName: document.getElementById('celebrationLoanName'),
    celebrationAmount: document.getElementById('celebrationAmount'),
    celebrationDate: document.getElementById('celebrationDate'),
    celebrationCloseBtn: document.getElementById('celebrationCloseBtn'),

    milestoneModal: document.getElementById('milestoneModal'),
    milestoneConfetti: document.getElementById('milestoneConfetti'),
    milestoneText: document.getElementById('milestoneText'),
    milestoneCloseBtn: document.getElementById('milestoneCloseBtn')
  };

  // Chart.js instances for the Loan Management view (separate from the
  // existing pieChart/barChart so neither view's charts interfere)
  let debtTrendChart = null;
  let loanDistributionChart = null;
  let debtReductionChart = null;

  // Tracks which loan a pending "update outstanding balance" modal applies to
  let pendingOutstandingUpdateLoanId = null;

  /* ------------------------------------------------------------------
     RENDER: MONTH SELECTOR
     ------------------------------------------------------------------ */
  function renderMonthSelector() {
    const keys = Object.keys(state.months).sort(); // "YYYY-MM" sorts correctly as strings
    const optionsHtml = keys
      .map(k => `<option value="${k}" ${k === state.activeMonth ? 'selected' : ''}>${monthLabel(k)}</option>`)
      .join('');
    el.monthSelector.innerHTML = optionsHtml;

    // Disable prev/next at the boundaries of the available months list
    const idx = keys.indexOf(state.activeMonth);
    el.prevMonthBtn.disabled = idx <= 0;
    el.nextMonthBtn.disabled = idx === -1 || idx >= keys.length - 1;

    // v5: mirror the same options/state into the mobile drawer's month
    // control, so both stay in sync regardless of which one was used.
    if (el.drawerMonthSelector) {
      el.drawerMonthSelector.innerHTML = optionsHtml;
      el.drawerPrevMonthBtn.disabled = el.prevMonthBtn.disabled;
      el.drawerNextMonthBtn.disabled = el.nextMonthBtn.disabled;
    }
  }

  /* ------------------------------------------------------------------
     RENDER: SUMMARY CARDS
     ------------------------------------------------------------------ */
  function renderSummary() {
    const data = getActiveMonthData();
    const totalIncome = sumAmounts(data.income);
    const totalExpense = sumAmounts(data.expense);
    const savings = totalIncome - totalExpense;

    el.totalIncomeValue.textContent = currencyFormatter.format(totalIncome);
    el.totalExpenseValue.textContent = currencyFormatter.format(totalExpense);
    el.totalSavingsValue.textContent = currencyFormatter.format(savings);

    el.incomeCount.textContent = `${data.income.length} ${pluralize(data.income.length, 'entry', 'entries')}`;
    el.expenseCount.textContent = `${data.expense.length} ${pluralize(data.expense.length, 'entry', 'entries')}`;

    el.savingsRate.textContent = totalIncome > 0
      ? `${Math.round((savings / totalIncome) * 100)}% of income`
      : '— of income';

    // Color the savings figure red if the user is in the red this month
    el.totalSavingsValue.style.color = savings < 0 ? 'var(--expense)' : 'var(--savings)';
  }

  function sumAmounts(entries) {
    return entries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  }

  function pluralize(n, singular, plural) {
    return n === 1 ? singular : plural;
  }

  /* ------------------------------------------------------------------
     RENDER: CHARTS (Chart.js)
     ------------------------------------------------------------------ */
  function renderCharts() {
    // Chart.js loads from a CDN (see index.html). If it's blocked, offline,
    // or slow to arrive, the rest of the app (summary, table, storage)
    // must keep working — so charts fail silently and independently.
    if (typeof Chart === 'undefined') {
      el.pieEmptyState.textContent = 'Charts unavailable (Chart.js failed to load).';
      el.pieEmptyState.style.display = 'flex';
      el.expensePieChart.style.display = 'none';
      return;
    }
    const data = getActiveMonthData();
    try {
      renderPieChart(data.expense);
      renderBarChart(data.income, data.expense);
    } catch (err) {
      console.error('Ledger: chart rendering failed.', err);
    }
  }

  function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function renderPieChart(expenseEntries) {
    // Aggregate expense amounts by category
    const totalsByCategory = {};
    expenseEntries.forEach(e => {
      totalsByCategory[e.category] = (totalsByCategory[e.category] || 0) + Number(e.amount);
    });

    const labels = Object.keys(totalsByCategory);
    const values = Object.values(totalsByCategory);

    el.pieEmptyState.style.display = labels.length === 0 ? 'flex' : 'none';
    el.expensePieChart.style.display = labels.length === 0 ? 'none' : 'block';

    if (pieChart) pieChart.destroy();
    if (labels.length === 0) return;

    pieChart = new Chart(el.expensePieChart, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: labels.map(l => EXPENSE_CATEGORY_COLORS[l] || '#A39C8E'),
          borderColor: getCssVar('--bg-elevated'),
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '60%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: getCssVar('--ink-soft'),
              font: { family: 'Poppins', size: 11.5 },
              boxWidth: 11,
              padding: 10
            }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${currencyFormatterPrecise.format(ctx.parsed)}`
            }
          }
        }
      }
    });
  }

  function renderBarChart(incomeEntries, expenseEntries) {
    const totalIncome = sumAmounts(incomeEntries);
    const totalExpense = sumAmounts(expenseEntries);

    if (barChart) barChart.destroy();

    barChart = new Chart(el.incomeExpenseBarChart, {
      type: 'bar',
      data: {
        labels: [monthLabel(state.activeMonth)],
        datasets: [
          {
            label: 'Income',
            data: [totalIncome],
            backgroundColor: getCssVar('--income'),
            borderRadius: 6,
            maxBarThickness: 64
          },
          {
            label: 'Expense',
            data: [totalExpense],
            backgroundColor: getCssVar('--expense'),
            borderRadius: 6,
            maxBarThickness: 64
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 12 } },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: getCssVar('--ink-soft'),
              font: { family: 'Poppins', size: 10.5 },
              callback: (v) => currencyFormatter.format(v)
            },
            grid: { color: getCssVar('--hairline') }
          }
        },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 12 }, boxWidth: 12 }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${currencyFormatterPrecise.format(ctx.parsed.y)}`
            }
          }
        }
      }
    });
  }

  /* ------------------------------------------------------------------
     RENDER: TRANSACTION HISTORY TABLE
     ------------------------------------------------------------------ */
  function renderCategoryFilterOptions() {
    const data = getActiveMonthData();
    const categories = new Set(data.expense.map(e => e.category));
    const current = el.filterCategory.value || 'all';

    const options = ['<option value="all">All Categories</option>']
      .concat(
        [...categories].sort().map(c => `<option value="${c}">${c}</option>`)
      );
    el.filterCategory.innerHTML = options.join('');
    el.filterCategory.value = [...categories].includes(current) ? current : 'all';
  }

  function buildCombinedTransactions() {
    const data = getActiveMonthData();
    const incomeRows = data.income.map(e => ({
      id: e.id,
      type: 'income',
      date: e.date,
      categoryOrSource: e.source,
      amount: Number(e.amount),
      notes: e.notes || ''
    }));
    const expenseRows = data.expense.map(e => ({
      id: e.id,
      type: 'expense',
      date: e.date,
      categoryOrSource: e.category,
      amount: Number(e.amount),
      notes: e.notes || ''
    }));
    return incomeRows.concat(expenseRows);
  }

  function getFilteredSortedTransactions() {
    let rows = buildCombinedTransactions();

    // Filter by type
    if (ui.filterType !== 'all') {
      rows = rows.filter(r => r.type === ui.filterType);
    }

    // Filter by category/source
    if (ui.filterCategory !== 'all') {
      rows = rows.filter(r => r.categoryOrSource === ui.filterCategory);
    }

    // Search across category/source and notes
    if (ui.search.trim()) {
      const q = ui.search.trim().toLowerCase();
      rows = rows.filter(r =>
        r.categoryOrSource.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
      );
    }

    // Sort by date
    rows.sort((a, b) => {
      const diff = new Date(a.date) - new Date(b.date);
      return ui.sortDir === 'asc' ? diff : -diff;
    });

    return rows;
  }

  function renderHistoryTable() {
    renderCategoryFilterOptions();
    const rows = getFilteredSortedTransactions();

    el.tableEmptyState.classList.toggle('is-visible', rows.length === 0);

    el.historyTableBody.innerHTML = rows.map(r => `
      <tr data-id="${r.id}" data-type="${r.type}">
        <td>${formatDateDisplay(r.date)}</td>
        <td><span class="type-badge is-${r.type}">${r.type === 'income' ? svgIcon('income', 'badge-icon') : svgIcon('expense', 'badge-icon')}${r.type === 'income' ? 'Income' : 'Expense'}</span></td>
        <td>${escapeHtml(r.categoryOrSource)}</td>
        <td class="cell-amount is-${r.type}">${r.type === 'expense' ? '-' : '+'}${currencyFormatterPrecise.format(r.amount)}</td>
        <td class="cell-notes" title="${escapeHtml(r.notes)}">${escapeHtml(r.notes) || '—'}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="row-action-btn edit" data-action="edit" aria-label="Edit entry">✎</button>
            <button type="button" class="row-action-btn delete" data-action="delete" aria-label="Delete entry">🗑</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  function formatDateDisplay(isoDate) {
    const d = new Date(isoDate + 'T00:00:00');
    if (isNaN(d)) return isoDate;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  /* ====================================================================
     ===========================  LOAN MANAGEMENT  =======================
     ====================================================================
     Everything below this banner is the v2 addition. It reuses existing
     helpers (currencyFormatter, escapeHtml, showToast, getCssVar, monthKey,
     monthLabel, generateId, saveState) and existing CSS classes, and does
     not modify any income/expense/month logic above.
     ==================================================================== */

  const LOAN_CATEGORY_COLORS = {
    'Gold Loan': '#D9A441',
    'Crop Loan': '#82C46B',
    'Personal Loan': '#7C8FD6',
    'Bike Loan': '#6FA8C9',
    'Home Loan': '#E07AA0',
    'App Loan': '#C77DC2',
    'Other': '#A39C8E'
  };

  /* ------------------------------------------------------------------
     LOAN DATA HELPERS
     ------------------------------------------------------------------ */
  function getActiveLoans() {
    return state.loans.filter(l => l.status === 'active');
  }

  function getClosedLoans() {
    return state.loans.filter(l => l.status === 'closed');
  }

  function findLoan(id) {
    return state.loans.find(l => l.id === id);
  }

  /** Sum of (originalAmount) across ALL loans ever taken — the debt-free journey's starting point. */
  function getTotalOriginalDebt() {
    return state.loans.reduce((sum, l) => sum + Number(l.originalAmount || 0), 0);
  }

  /** Sum of current outstanding balances across active loans only. */
  function getTotalOutstandingDebt() {
    return getActiveLoans().reduce((sum, l) => sum + Number(l.outstandingAmount || 0), 0);
  }

  /** Sum of monthly EMI across active loans only. */
  function getTotalMonthlyEmi() {
    return getActiveLoans().reduce((sum, l) => sum + Number(l.emiAmount || 0), 0);
  }

  /** Total debt paid so far = original total - current outstanding total (active + closed-at-zero). */
  function getTotalDebtPaid() {
    const totalOriginal = getTotalOriginalDebt();
    const totalOutstanding = getTotalOutstandingDebt(); // closed loans are 0 outstanding by definition
    return Math.max(0, totalOriginal - totalOutstanding);
  }

  /* ------------------------------------------------------------------
     RENDER: DEBT DASHBOARD CARDS
     ------------------------------------------------------------------ */
  function renderDebtDashboard() {
    const active = getActiveLoans();
    const closed = getClosedLoans();
    const totalOutstanding = getTotalOutstandingDebt();
    const totalEmi = getTotalMonthlyEmi();
    const totalOriginal = getTotalOriginalDebt();
    const totalPaid = getTotalDebtPaid();

    el.totalOutstandingValue.textContent = currencyFormatter.format(totalOutstanding);
    el.activeLoanCount.textContent = `${active.length} active ${pluralize(active.length, 'loan', 'loans')}`;

    el.totalMonthlyEmiValue.textContent = currencyFormatter.format(totalEmi);
    el.emiLoanCount.textContent = `across ${active.length} ${pluralize(active.length, 'loan', 'loans')}`;

    el.debtPaidValue.textContent = currencyFormatter.format(totalPaid);
    el.debtPaidMeta.textContent = totalOriginal > 0
      ? `${Math.round((totalPaid / totalOriginal) * 100)}% of total debt`
      : 'since loans began';

    el.remainingDebtValue.textContent = currencyFormatter.format(totalOutstanding);
    el.closedLoanCount.textContent = `${closed.length} ${pluralize(closed.length, 'loan', 'loans')} closed`;
  }

  /* ------------------------------------------------------------------
     RENDER: DEBT-FREE PROGRESS BAR
     ------------------------------------------------------------------ */
  function renderDebtProgress() {
    const totalOriginal = getTotalOriginalDebt();
    const totalOutstanding = getTotalOutstandingDebt();
    const progressPct = totalOriginal > 0
      ? Math.min(100, Math.max(0, Math.round(((totalOriginal - totalOutstanding) / totalOriginal) * 100)))
      : 0;

    el.debtProgressPercent.textContent = `${progressPct}%`;
    el.debtProgressFill.style.width = `${progressPct}%`;
    el.debtStartedValue.textContent = currencyFormatter.format(totalOriginal);
    el.debtCurrentValue.textContent = currencyFormatter.format(totalOutstanding);
  }

  /* ------------------------------------------------------------------
     RENDER: FINANCIAL INSIGHTS
     ------------------------------------------------------------------ */
  function renderInsights() {
    const active = getActiveLoans();
    const closed = getClosedLoans();

    const insights = [];

    if (active.length > 0) {
      const highestEmiLoan = active.reduce((max, l) => Number(l.emiAmount) > Number(max.emiAmount) ? l : max, active[0]);
      insights.push({
        icon: svgIcon('emi'),
        label: 'Highest EMI Loan',
        value: `${highestEmiLoan.name} — ${currencyFormatter.format(highestEmiLoan.emiAmount)}/mo`
      });

      const closestToClosure = active.reduce((min, l) =>
        Number(l.outstandingAmount) < Number(min.outstandingAmount) ? l : min, active[0]);
      insights.push({
        icon: svgIcon('flag'),
        label: 'Closest to Closure',
        value: `${closestToClosure.name} — ${currencyFormatter.format(closestToClosure.outstandingAmount)} left`
      });
    }

    // Total debt reduced this calendar year, from each loan's reduction history
    const currentYear = new Date().getFullYear();
    const reducedThisYear = state.loans.reduce((sum, loan) => {
      const yearReductions = (loan.history || [])
        .filter(h => new Date(h.date).getFullYear() === currentYear)
        .reduce((s, h) => s + Math.max(0, Number(h.reducedBy) || 0), 0);
      return sum + yearReductions;
    }, 0);
    insights.push({
      icon: svgIcon('trendDown'),
      label: `Debt Reduced in ${currentYear}`,
      value: currencyFormatter.format(reducedThisYear)
    });

    insights.push({ icon: svgIcon('folder'), label: 'Active Loans', value: `${active.length}` });
    insights.push({ icon: svgIcon('checkCircle'), label: 'Closed Loans', value: `${closed.length}` });

    el.insightsGrid.innerHTML = insights.map((insight, idx) => `
      <article class="insight-card" style="animation-delay: ${idx * 0.04}s">
        <span class="insight-card__icon" aria-hidden="true">${insight.icon}</span>
        <span class="insight-card__label">${escapeHtml(insight.label)}</span>
        <span class="insight-card__value">${escapeHtml(insight.value)}</span>
      </article>
    `).join('');
  }

  /* ------------------------------------------------------------------
     RENDER: MONTHLY FINANCIAL SUMMARY (Income - Expenses - EMIs)
     ------------------------------------------------------------------ */
  function renderMonthlyFinancialSummary() {
    const data = getActiveMonthData();
    const monthlyIncome = sumAmounts(data.income);
    const monthlyExpenses = sumAmounts(data.expense);
    const monthlyEmis = getTotalMonthlyEmi(); // active loans' EMI applies to the current month in view
    const surplus = monthlyIncome - monthlyExpenses - monthlyEmis;

    el.monthlySummaryMonthLabel.textContent = `— ${monthLabel(state.activeMonth)}`;
    el.msIncome.textContent = currencyFormatterPrecise.format(monthlyIncome);
    el.msExpenses.textContent = `-${currencyFormatterPrecise.format(monthlyExpenses)}`;
    el.msEmis.textContent = `-${currencyFormatterPrecise.format(monthlyEmis)}`;
    el.msSurplus.textContent = currencyFormatterPrecise.format(surplus);
    el.msSurplus.classList.toggle('is-income', surplus >= 0);
    el.msSurplus.classList.toggle('is-expense', surplus < 0);
  }

  /* ------------------------------------------------------------------
     RENDER: DEBT PROGRESS CHARTS (Chart.js)
     ------------------------------------------------------------------ */
  function renderDebtCharts() {
    if (typeof Chart === 'undefined') {
      // Mirror the same graceful-degradation pattern used for the finance charts
      [el.debtTrendEmptyState, el.loanDistributionEmptyState, el.debtReductionEmptyState].forEach(elState => {
        if (elState) {
          elState.textContent = 'Charts unavailable (Chart.js failed to load).';
          elState.style.display = 'flex';
        }
      });
      [el.debtTrendChart, el.loanDistributionChart, el.debtReductionChart].forEach(c => { if (c) c.style.display = 'none'; });
      return;
    }
    try {
      renderDebtTrendChart();
      renderLoanDistributionChart();
      renderDebtReductionChart();
    } catch (err) {
      console.error('Ledger: debt chart rendering failed.', err);
    }
  }

  /** Outstanding Debt Trend — line chart of total outstanding debt over time,
   *  built from every loan's history entries, merged and summed by date. */
  function renderDebtTrendChart() {
    // Collect all history points across all loans, with running totals per date.
    // Approach: build a timeline of unique dates, then for each date compute
    // total outstanding across all loans as of that date (carry-forward).
    const allDates = new Set();
    state.loans.forEach(loan => (loan.history || []).forEach(h => allDates.add(h.date)));

    const sortedDates = [...allDates].sort();
    el.debtTrendEmptyState.style.display = sortedDates.length === 0 ? 'flex' : 'none';
    el.debtTrendChart.style.display = sortedDates.length === 0 ? 'none' : 'block';

    if (debtTrendChart) debtTrendChart.destroy();
    if (sortedDates.length === 0) return;

    // For each loan, build a date->outstanding lookup from its history,
    // then carry the last-known value forward across the unified timeline.
    const perLoanSeries = state.loans.map(loan => {
      const sortedHistory = [...(loan.history || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
      const series = [];
      let lastKnown = Number(loan.originalAmount || 0);
      let historyIdx = 0;
      sortedDates.forEach(date => {
        while (historyIdx < sortedHistory.length && sortedHistory[historyIdx].date <= date) {
          lastKnown = Number(sortedHistory[historyIdx].outstandingAmount);
          historyIdx++;
        }
        series.push(lastKnown);
      });
      return series;
    });

    const totals = sortedDates.map((_, i) => perLoanSeries.reduce((sum, series) => sum + series[i], 0));

    debtTrendChart = new Chart(el.debtTrendChart, {
      type: 'line',
      data: {
        labels: sortedDates.map(d => formatDateDisplay(d)),
        datasets: [{
          label: 'Total Outstanding Debt',
          data: totals,
          borderColor: getCssVar('--expense'),
          backgroundColor: getCssVar('--expense-bg'),
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointBackgroundColor: getCssVar('--expense')
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10.5 } }, grid: { display: false } },
          y: {
            beginAtZero: true,
            ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10 }, callback: v => currencyFormatter.format(v) },
            grid: { color: getCssVar('--hairline') }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => ` ${currencyFormatterPrecise.format(ctx.parsed.y)}` } }
        }
      }
    });
  }

  /** Loan Distribution — pie chart of outstanding balance share across active loans. */
  function renderLoanDistributionChart() {
    const active = getActiveLoans();
    el.loanDistributionEmptyState.style.display = active.length === 0 ? 'flex' : 'none';
    el.loanDistributionChart.style.display = active.length === 0 ? 'none' : 'block';

    if (loanDistributionChart) loanDistributionChart.destroy();
    if (active.length === 0) return;

    const labels = active.map(l => l.name);
    const values = active.map(l => Number(l.outstandingAmount));
    const colors = active.map(l => LOAN_CATEGORY_COLORS[l.type] || '#A39C8E');

    loanDistributionChart = new Chart(el.loanDistributionChart, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{ data: values, backgroundColor: colors, borderColor: getCssVar('--bg-elevated'), borderWidth: 2 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '60%',
        plugins: {
          legend: { position: 'right', labels: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 11 }, boxWidth: 10, padding: 8 } },
          tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${currencyFormatterPrecise.format(ctx.parsed)}` } }
        }
      }
    });
  }

  /** Debt Reduction Progress — bar chart of total debt reduced per calendar month, across all loans. */
  function renderDebtReductionChart() {
    // Aggregate reducedBy amounts from every loan's history, grouped by "YYYY-MM"
    const reductionByMonth = {};
    state.loans.forEach(loan => {
      (loan.history || []).forEach(h => {
        const reduced = Number(h.reducedBy) || 0;
        if (reduced <= 0) return; // only count actual reductions, not increases
        const mKey = h.date.slice(0, 7); // "YYYY-MM"
        reductionByMonth[mKey] = (reductionByMonth[mKey] || 0) + reduced;
      });
    });

    const sortedMonths = Object.keys(reductionByMonth).sort();
    el.debtReductionEmptyState.style.display = sortedMonths.length === 0 ? 'flex' : 'none';
    el.debtReductionChart.style.display = sortedMonths.length === 0 ? 'none' : 'block';

    if (debtReductionChart) debtReductionChart.destroy();
    if (sortedMonths.length === 0) return;

    debtReductionChart = new Chart(el.debtReductionChart, {
      type: 'bar',
      data: {
        labels: sortedMonths.map(monthLabel),
        datasets: [{
          label: 'Debt Reduced',
          data: sortedMonths.map(m => reductionByMonth[m]),
          backgroundColor: getCssVar('--income'),
          borderRadius: 6,
          maxBarThickness: 48
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10.5 } }, grid: { display: false } },
          y: {
            beginAtZero: true,
            ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10 }, callback: v => currencyFormatter.format(v) },
            grid: { color: getCssVar('--hairline') }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => ` ${currencyFormatterPrecise.format(ctx.parsed.y)}` } }
        }
      }
    });
  }

  /* ------------------------------------------------------------------
     RENDER: ACTIVE LOANS TABLE
     ------------------------------------------------------------------ */
  function renderLoansTable() {
    const active = getActiveLoans();
    el.loansEmptyState.classList.toggle('is-visible', active.length === 0);

    el.loansTableBody.innerHTML = active.map(loan => `
      <tr data-loan-id="${loan.id}">
        <td>${escapeHtml(loan.name)}</td>
        <td>${escapeHtml(loan.type)}</td>
        <td class="cell-amount">${currencyFormatterPrecise.format(loan.originalAmount)}</td>
        <td class="cell-amount is-expense">${currencyFormatterPrecise.format(loan.outstandingAmount)}</td>
        <td class="cell-amount">${currencyFormatterPrecise.format(loan.emiAmount)}</td>
        <td>${loan.interestRate != null && loan.interestRate !== '' ? `${loan.interestRate}%` : '—'}</td>
        <td>${loan.endDate ? formatDateDisplay(loan.endDate) : '—'}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="row-action-btn" data-loan-action="update-outstanding" title="Update outstanding balance" aria-label="Update outstanding balance">₹</button>
            <button type="button" class="row-action-btn edit" data-loan-action="edit" aria-label="Edit loan">✎</button>
            <button type="button" class="row-action-btn delete" data-loan-action="delete" aria-label="Delete loan">🗑</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  /* ------------------------------------------------------------------
     RENDER: CLOSED LOANS TABLE
     ------------------------------------------------------------------ */
  function renderClosedLoansTable() {
    const closed = getClosedLoans();
    el.closedLoansEmptyState.classList.toggle('is-visible', closed.length === 0);

    el.closedLoansTableBody.innerHTML = closed.map(loan => `
      <tr data-loan-id="${loan.id}">
        <td>${escapeHtml(loan.name)}</td>
        <td>${escapeHtml(loan.type)}</td>
        <td class="cell-amount">${currencyFormatterPrecise.format(loan.originalAmount)}</td>
        <td><span class="loan-status-badge is-closed">${svgIcon('paid', 'badge-icon')}Closed</span> ${loan.closedDate ? formatDateDisplay(loan.closedDate) : ''}</td>
        <td class="cell-notes" title="${escapeHtml(loan.notes || '')}">${escapeHtml(loan.notes || '') || '—'}</td>
      </tr>
    `).join('');
  }

  /* ------------------------------------------------------------------
     RENDER: EMI TRACKING PANEL (month-wise)
     ------------------------------------------------------------------ */
  function getEmiStatus(monthKeyStr, loanId) {
    const monthPayments = state.emiPayments[monthKeyStr];
    return (monthPayments && monthPayments[loanId]) || 'pending';
  }

  function setEmiStatus(monthKeyStr, loanId, status) {
    if (!state.emiPayments[monthKeyStr]) state.emiPayments[monthKeyStr] = {};
    state.emiPayments[monthKeyStr][loanId] = status;
  }

  function renderEmiPanel() {
    const active = getActiveLoans();
    el.emiMonthLabel.textContent = monthLabel(state.activeMonth);
    el.emiEmptyState.classList.toggle('is-visible', active.length === 0);

    const totalEmi = getTotalMonthlyEmi();
    const paidCount = active.filter(l => getEmiStatus(state.activeMonth, l.id) === 'paid').length;
    el.emiMonthTotals.textContent = active.length > 0
      ? `${currencyFormatter.format(totalEmi)} total · ${paidCount}/${active.length} paid`
      : '';

    el.emiList.innerHTML = active.map(loan => {
      const status = getEmiStatus(state.activeMonth, loan.id);
      return `
        <div class="emi-row" data-loan-id="${loan.id}">
          <div class="emi-row__info">
            <span class="emi-row__name">${escapeHtml(loan.name)}</span>
            <span class="emi-row__type">${escapeHtml(loan.type)}</span>
          </div>
          <span class="emi-row__amount">${currencyFormatterPrecise.format(loan.emiAmount)}</span>
          <button type="button" class="emi-status-btn is-${status}" data-emi-toggle="${loan.id}">
            ${status === 'paid' ? `<span class="inline-icon">${svgIcon('paid')}</span>Paid` : 'Pending'}
          </button>
        </div>
      `;
    }).join('');
  }

  function toggleEmiStatus(loanId) {
    const current = getEmiStatus(state.activeMonth, loanId);
    setEmiStatus(state.activeMonth, loanId, current === 'paid' ? 'pending' : 'paid');
    saveState();
    renderEmiPanel();
    renderMonthlyFinancialSummary();
  }

  /* ------------------------------------------------------------------
     LOAN: ADD / EDIT / DELETE
     ------------------------------------------------------------------ */
  function handleLoanSubmit(evt) {
    evt.preventDefault();

    const originalAmount = parseFloat(el.loanOriginalAmount.value);
    const outstandingAmount = parseFloat(el.loanOutstandingAmount.value);
    const emiAmount = parseFloat(el.loanEmiAmount.value);
    const interestRateRaw = el.loanInterestRate.value;
    const interestRate = interestRateRaw === '' ? null : parseFloat(interestRateRaw);

    if (!el.loanName.value.trim() || !el.loanType.value || !el.loanStartDate.value ||
        isNaN(originalAmount) || originalAmount < 0 ||
        isNaN(outstandingAmount) || outstandingAmount < 0 ||
        isNaN(emiAmount) || emiAmount < 0) {
      showToast('Please fill in all required loan fields with valid amounts.');
      return;
    }

    const editingId = el.loanEditId.value;

    if (editingId) {
      const loan = findLoan(editingId);
      if (!loan) return;

      const previousOutstanding = Number(loan.outstandingAmount);

      loan.name = el.loanName.value.trim();
      loan.type = el.loanType.value;
      loan.originalAmount = originalAmount;
      loan.emiAmount = emiAmount;
      loan.interestRate = interestRate;
      loan.startDate = el.loanStartDate.value;
      loan.endDate = el.loanEndDate.value || null;
      loan.notes = el.loanNotes.value.trim();

      // If outstanding amount changed via the edit form, route it through the
      // same debt-reduction-tracking logic as the dedicated "update outstanding" modal
      if (outstandingAmount !== previousOutstanding) {
        applyOutstandingUpdate(loan, outstandingAmount);
      }

      showToast('Loan updated.');
    } else {
      const newLoan = {
        id: generateId(),
        name: el.loanName.value.trim(),
        type: el.loanType.value,
        originalAmount,
        outstandingAmount,
        emiAmount,
        interestRate,
        startDate: el.loanStartDate.value,
        endDate: el.loanEndDate.value || null,
        notes: el.loanNotes.value.trim(),
        status: outstandingAmount <= 0 ? 'closed' : 'active',
        closedDate: outstandingAmount <= 0 ? new Date().toISOString().slice(0, 10) : null,
        history: [
          { date: new Date().toISOString().slice(0, 10), outstandingAmount, reducedBy: 0 }
        ]
      };
      state.loans.push(newLoan);
      showToast('Loan added.');
      if (newLoan.status === 'closed') celebrateLoanClosure(newLoan);
    }

    saveState();
    resetLoanForm();
    renderLoansView();
  }

  /** Shared logic for recording an outstanding-balance change, used by both
   *  the dedicated "Update Outstanding" modal and inline loan edits.
   *  Automatically computes debt reduced, logs history, and auto-closes
   *  the loan (with celebration) if the balance reaches zero. */
  function applyOutstandingUpdate(loan, newOutstandingAmount) {
    const previous = Number(loan.outstandingAmount);
    const reducedBy = previous - newOutstandingAmount; // positive = paid down, negative = balance increased

    loan.outstandingAmount = newOutstandingAmount;
    if (!Array.isArray(loan.history)) loan.history = [];
    loan.history.push({
      date: new Date().toISOString().slice(0, 10),
      outstandingAmount: newOutstandingAmount,
      reducedBy
    });

    if (newOutstandingAmount <= 0 && loan.status !== 'closed') {
      loan.status = 'closed';
      loan.closedDate = new Date().toISOString().slice(0, 10);
      celebrateLoanClosure(loan);
    } else if (newOutstandingAmount > 0 && loan.status === 'closed') {
      // Defensive: if a closed loan's balance is edited back above zero, reopen it
      loan.status = 'active';
      loan.closedDate = null;
    }

    // v3: every outstanding-balance update is a chance to cross a debt-reduction
    // milestone, regardless of whether this particular loan closed.
    checkDebtMilestones();

    return reducedBy;
  }

  function celebrateLoanClosure(loan) {
    showToast(`🎉 ${loan.name} is fully paid off! Loan closed.`);

    // v3: record this closure on the journey timeline and pop the
    // full celebration modal with confetti.
    addTimelineEvent(loan.closedDate, `Closed ${loan.name}`, 'closure');
    showCelebrationModal(loan);
  }

  function startEditLoan(id) {
    const loan = findLoan(id);
    if (!loan) return;

    switchLoanTab('add');
    el.loanEditId.value = loan.id;
    el.loanName.value = loan.name;
    el.loanType.value = loan.type;
    el.loanOriginalAmount.value = loan.originalAmount;
    el.loanOutstandingAmount.value = loan.outstandingAmount;
    el.loanEmiAmount.value = loan.emiAmount;
    el.loanInterestRate.value = loan.interestRate != null ? loan.interestRate : '';
    el.loanStartDate.value = loan.startDate;
    el.loanEndDate.value = loan.endDate || '';
    el.loanNotes.value = loan.notes || '';

    el.loanSubmitBtn.textContent = 'Save Changes';
    el.loanCancelBtn.hidden = false;
    el.loanForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function resetLoanForm() {
    el.loanForm.reset();
    el.loanEditId.value = '';
    el.loanSubmitBtn.textContent = 'Add Loan';
    el.loanCancelBtn.hidden = true;
  }

  function requestDeleteLoan(id) {
    const loan = findLoan(id);
    if (!loan) return;
    // Reuse the existing shared confirm-delete modal, with a loan-specific pending-delete marker
    ui.pendingDelete = { type: 'loan', id };
    el.confirmModalText.textContent = `Delete the loan "${loan.name}"? This will also remove its EMI and debt-reduction history. This action can't be undone.`;
    el.confirmModal.hidden = false;
  }

  /* ------------------------------------------------------------------
     UPDATE OUTSTANDING BALANCE MODAL
     ------------------------------------------------------------------ */
  function openUpdateOutstandingModal(loanId) {
    const loan = findLoan(loanId);
    if (!loan) return;
    pendingOutstandingUpdateLoanId = loanId;
    el.updateOutstandingLoanName.textContent = `${loan.name} — current outstanding: ${currencyFormatterPrecise.format(loan.outstandingAmount)}`;
    el.newOutstandingInput.value = loan.outstandingAmount;
    el.updateOutstandingModal.hidden = false;
    el.newOutstandingInput.focus();
  }

  function closeUpdateOutstandingModal() {
    el.updateOutstandingModal.hidden = true;
    pendingOutstandingUpdateLoanId = null;
  }

  function confirmUpdateOutstanding() {
    const loan = findLoan(pendingOutstandingUpdateLoanId);
    if (!loan) return closeUpdateOutstandingModal();

    const newAmount = parseFloat(el.newOutstandingInput.value);
    if (isNaN(newAmount) || newAmount < 0) {
      showToast('Please enter a valid amount.');
      return;
    }

    const reducedBy = applyOutstandingUpdate(loan, newAmount);
    saveState();
    closeUpdateOutstandingModal();
    renderLoansView();

    if (reducedBy > 0) {
      showToast(`Debt reduced by ${currencyFormatterPrecise.format(reducedBy)}.`);
    } else if (reducedBy < 0) {
      showToast(`Outstanding balance increased by ${currencyFormatterPrecise.format(-reducedBy)}.`);
    } else {
      showToast('Outstanding balance updated.');
    }
  }

  /* ------------------------------------------------------------------
     LOAN VIEW TAB SWITCHING (Add Loan / Track EMIs)
     ------------------------------------------------------------------ */
  function switchLoanTab(tab) {
    state.activeLoanView = tab;
    el.loanTabs.forEach(btn => btn.classList.toggle('is-active', btn.dataset.loanTab === tab));
    el.loanForm.classList.toggle('is-active', tab === 'add');
    document.querySelector('[data-form="emi"]').classList.toggle('is-active', tab === 'emi');
    saveState();
  }

  /* ------------------------------------------------------------------
     TOP-LEVEL VIEW SWITCHING (Finance Tracker / Loan Management)
     ------------------------------------------------------------------ */
  function switchAppView(view) {
    el.viewFinanceBtn.classList.toggle('is-active', view === 'finance');
    el.viewLoansBtn.classList.toggle('is-active', view === 'loans');
    el.viewPlanningBtn.classList.toggle('is-active', view === 'planning');
    el.viewAchievementsBtn.classList.toggle('is-active', view === 'achievements');
    el.viewFinanceBtn.setAttribute('aria-selected', String(view === 'finance'));
    el.viewLoansBtn.setAttribute('aria-selected', String(view === 'loans'));
    el.viewPlanningBtn.setAttribute('aria-selected', String(view === 'planning'));
    el.viewAchievementsBtn.setAttribute('aria-selected', String(view === 'achievements'));

    // v5: mirror the active state into the mobile drawer's nav links
    el.drawerViewFinanceBtn.classList.toggle('is-active', view === 'finance');
    el.drawerViewLoansBtn.classList.toggle('is-active', view === 'loans');
    el.drawerViewPlanningBtn.classList.toggle('is-active', view === 'planning');
    el.drawerViewAchievementsBtn.classList.toggle('is-active', view === 'achievements');

    // Toggle visibility using hidden attribute + is-active class
    el.financeView.hidden = view !== 'finance';
    el.loansView.hidden = view !== 'loans';
    el.planningView.hidden = view !== 'planning';
    el.achievementsView.hidden = view !== 'achievements';
    el.financeView.classList.toggle('is-active', view === 'finance');
    el.loansView.classList.toggle('is-active', view === 'loans');
    el.planningView.classList.toggle('is-active', view === 'planning');
    el.achievementsView.classList.toggle('is-active', view === 'achievements');

    // Month controls only make sense in the finance view
    el.monthSelector.closest('.month-control').style.display = view === 'finance' ? 'flex' : 'none';
    el.addMonthBtn.style.display = view === 'finance' ? 'inline-flex' : 'none';
    if (el.drawerMonthSection) {
      el.drawerMonthSection.style.display = view === 'finance' ? '' : 'none';
    }

    state.activeAppView = view;
    saveState();

    if (view === 'loans') renderLoansView();
    if (view === 'planning') renderPlanningView();
    if (view === 'achievements') renderAchievementsView();
  }

  /* ------------------------------------------------------------------
     MASTER RENDER for the Loan Management view
     ------------------------------------------------------------------ */
  function renderLoansView() {
    renderDebtDashboard();
    renderDebtProgress();
    renderInsights();
    renderMonthlyFinancialSummary();
    renderDebtCharts();
    renderLoansTable();
    renderClosedLoansTable();
    renderEmiPanel();
  }

  /* ====================================================================
     ========================  END LOAN MANAGEMENT  ======================
     ==================================================================== */

  /* ====================================================================
     ===================  PLANNING & ACHIEVEMENTS (v3)  ==================
     ====================================================================
     Everything below this banner is the v3 addition. It reuses existing
     helpers (currencyFormatter, escapeHtml, showToast, getCssVar, monthKey,
     monthLabel, generateId, saveState, getActiveLoans, getTotalOutstandingDebt,
     getTotalMonthlyEmi, getTotalOriginalDebt, sumAmounts, pluralize) and
     existing CSS classes. It does not modify any Finance Tracker or Loan
     Management logic above.
     ==================================================================== */

  let netWorthTrendChartInstance = null;
  let debtVsAssetsChartInstance = null;
  let receivablesBreakdownChartInstance = null;
  let healthScoreTrendChartInstance = null;

  // Tracks which record a pending generic "amount update" modal applies to
  let pendingAmountUpdate = { kind: null, id: null };

  // If a debt milestone is crossed in the same update that also closes a loan,
  // the milestone modal waits until the celebration modal is dismissed.
  let pendingMilestoneAfterCelebration = null;

  const DEBT_MILESTONES = [50000, 100000, 250000, 500000, 1000000];

  /* ------------------------------------------------------------------
     SHARED CALCULATION HELPERS
     ------------------------------------------------------------------ */

  /** Months to pay off `principal` at `monthlyPayment`, assuming no interest
   *  compounding (matches the brief's simple EMI + extra-payment model).
   *  Returns Infinity if the payment can never clear the principal. */
  function monthsToPayOff(principal, monthlyPayment) {
    if (principal <= 0) return 0;
    if (monthlyPayment <= 0) return Infinity;
    return Math.ceil(principal / monthlyPayment);
  }

  function addMonthsToDate(date, months) {
    const d = new Date(date);
    d.setMonth(d.getMonth() + months);
    return d;
  }

  function formatMonthsAsYearsMonths(totalMonths) {
    if (!isFinite(totalMonths)) return 'never, at this payment rate';
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;
    const parts = [];
    if (years > 0) parts.push(`${years} ${pluralize(years, 'year', 'years')}`);
    if (months > 0 || years === 0) parts.push(`${months} ${pluralize(months, 'month', 'months')}`);
    return parts.join(', ');
  }

  function getTotalReceivables() {
    return state.receivables.reduce((sum, r) => {
      const remaining = Number(r.amount || 0) - Number(r.returnedAmount || 0);
      return sum + Math.max(0, remaining);
    }, 0);
  }

  function getTotalBorrowings() {
    return state.borrowings.reduce((sum, b) => {
      const remaining = Number(b.amount || 0) - Number(b.repaidAmount || 0);
      return sum + Math.max(0, remaining);
    }, 0);
  }

  function getTotalAssets() {
    const nw = state.netWorth;
    return Number(nw.cashSavings || 0) + Number(nw.bankBalance || 0) +
      Number(nw.mutualFunds || 0) + Number(nw.investments || 0) + getTotalReceivables();
  }

  function getTotalLiabilities() {
    return getTotalOutstandingDebt() + getTotalBorrowings();
  }

  function getNetWorth() {
    return getTotalAssets() - getTotalLiabilities();
  }

  /* ------------------------------------------------------------------
     DEBT-FREE PLANNER
     ------------------------------------------------------------------ */
  function renderDebtFreePlanner() {
    // Auto-fill from active loans the first time, but respect anything
    // the person has typed in manually — only overwrite empty fields.
    if (el.plannerTotalDebt.value === '') el.plannerTotalDebt.value = getTotalOutstandingDebt() || '';
    if (el.plannerMonthlyEmi.value === '') el.plannerMonthlyEmi.value = getTotalMonthlyEmi() || '';
    el.plannerExtraPayment.value = state.extraMonthlyPayment || '';

    computeAndRenderPlanner();
  }

  function computeAndRenderPlanner() {
    const debt = parseFloat(el.plannerTotalDebt.value) || 0;
    const emi = parseFloat(el.plannerMonthlyEmi.value) || 0;
    const extra = parseFloat(el.plannerExtraPayment.value) || 0;
    const totalMonthly = emi + extra;

    if (debt <= 0 || totalMonthly <= 0) {
      el.plannerResult.innerHTML = `<p class="muted-label">Enter your outstanding debt and monthly payment to see your debt-free projection.</p>`;
      return;
    }

    const months = monthsToPayOff(debt, totalMonthly);
    const totalToPay = isFinite(months) ? months * totalMonthly : debt;
    const freeDate = isFinite(months) ? addMonthsToDate(new Date(), months) : null;

    el.plannerResult.innerHTML = `
      <p class="planner-result__headline">${isFinite(months)
        ? `You will become debt-free in approximately ${months} ${pluralize(months, 'month', 'months')}.`
        : `At this payment rate, this debt won't be cleared. Add an extra payment to make progress.`}</p>
      <div class="planner-result__stats">
        <div class="planner-stat">
          <span class="planner-stat__label">Estimated Debt-Free Date</span>
          <span class="planner-stat__value">${freeDate ? freeDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '—'}</span>
        </div>
        <div class="planner-stat">
          <span class="planner-stat__label">Remaining Months</span>
          <span class="planner-stat__value">${isFinite(months) ? months : '—'}</span>
        </div>
        <div class="planner-stat">
          <span class="planner-stat__label">Total Yet To Be Paid</span>
          <span class="planner-stat__value">${currencyFormatter.format(totalToPay)}</span>
        </div>
      </div>
    `;
  }

  function handlePlannerInputChange() {
    state.extraMonthlyPayment = parseFloat(el.plannerExtraPayment.value) || 0;
    saveState();
    computeAndRenderPlanner();
    renderScenarioSimulator(); // scenario A always mirrors the live extra payment
    renderCountdown();
  }

  /* ------------------------------------------------------------------
     WHAT-IF SCENARIO SIMULATOR
     ------------------------------------------------------------------ */
  function renderScenarioSimulator() {
    const extras = state.scenarioExtras.length === 3 ? state.scenarioExtras : [0, 5000, 10000];

    el.scenarioInputs.innerHTML = extras.map((amt, i) => `
      <div class="field">
        <label for="scenarioExtra${i}">Scenario ${String.fromCharCode(65 + i)} — Extra Payment (₹)</label>
        <input type="number" id="scenarioExtra${i}" min="0" step="0.01" value="${amt}" data-scenario-idx="${i}" />
      </div>
    `).join('');

    el.scenarioInputs.querySelectorAll('input').forEach(input => {
      input.addEventListener('input', () => {
        const idx = Number(input.dataset.scenarioIdx);
        state.scenarioExtras[idx] = parseFloat(input.value) || 0;
        saveState();
        renderScenarioCards();
      });
    });

    renderScenarioCards();
  }

  function renderScenarioCards() {
    const debt = parseFloat(el.plannerTotalDebt.value) || getTotalOutstandingDebt();
    const baseEmi = parseFloat(el.plannerMonthlyEmi.value) || getTotalMonthlyEmi();
    const extras = state.scenarioExtras;

    if (debt <= 0 || baseEmi <= 0) {
      el.scenarioCards.innerHTML = `<p class="muted-label">Set your debt and EMI in the Debt-Free Planner above to compare scenarios.</p>`;
      return;
    }

    const results = extras.map(extra => {
      const months = monthsToPayOff(debt, baseEmi + extra);
      return { extra, months };
    });

    const fastest = Math.min(...results.filter(r => isFinite(r.months)).map(r => r.months));
    const slowestFinite = Math.max(...results.filter(r => isFinite(r.months)).map(r => r.months));

    el.scenarioCards.innerHTML = results.map((r, i) => {
      const isBest = isFinite(r.months) && r.months === fastest && extras.length > 1;
      const timeSaved = isFinite(r.months) && isFinite(slowestFinite) ? slowestFinite - r.months : 0;
      const freeDate = isFinite(r.months) ? addMonthsToDate(new Date(), r.months) : null;
      return `
        <article class="scenario-card ${isBest ? 'is-best' : ''}">
          <span class="scenario-card__label">Scenario ${String.fromCharCode(65 + i)}</span>
          ${isBest ? '<span class="scenario-card__badge">Fastest</span>' : ''}
          <span class="scenario-card__date">${freeDate ? freeDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : 'Never'}</span>
          <span class="scenario-card__meta">Extra: ${currencyFormatter.format(r.extra)}/mo</span>
          <span class="scenario-card__meta">${isFinite(r.months) ? `${r.months} ${pluralize(r.months, 'month', 'months')} to debt-free` : 'Balance never clears'}</span>
          ${timeSaved > 0 ? `<span class="scenario-card__meta">⏱ ${timeSaved} ${pluralize(timeSaved, 'month', 'months')} faster than slowest</span>` : ''}
        </article>
      `;
    }).join('');
  }

  /* ------------------------------------------------------------------
     RECEIVABLES (Money Owed To Me)
     ------------------------------------------------------------------ */
  function findReceivable(id) { return state.receivables.find(r => r.id === id); }

  function getReceivableStatusLabel(status) {
    return { pending: 'Pending', partial: 'Partially Returned', returned: 'Fully Returned' }[status] || status;
  }

  function handleReceivableSubmit(evt) {
    evt.preventDefault();
    const amount = parseFloat(el.receivableAmount.value);
    if (!el.receivablePerson.value.trim() || !el.receivableDateGiven.value || isNaN(amount) || amount < 0) {
      showToast('Please fill in the person, amount, and date given.');
      return;
    }

    const editingId = el.receivableEditId.value;
    const status = el.receivableStatus.value;
    const returnedAmount = status === 'returned' ? amount : (status === 'pending' ? 0 : undefined);

    if (editingId) {
      const r = findReceivable(editingId);
      if (!r) return;
      r.person = el.receivablePerson.value.trim();
      r.amount = amount;
      r.dateGiven = el.receivableDateGiven.value;
      r.expectedReturnDate = el.receivableExpectedReturn.value || null;
      r.notes = el.receivableNotes.value.trim();
      r.status = status;
      if (returnedAmount !== undefined) r.returnedAmount = returnedAmount;
      showToast('Receivable updated.');
    } else {
      state.receivables.push({
        id: generateId(),
        person: el.receivablePerson.value.trim(),
        amount,
        dateGiven: el.receivableDateGiven.value,
        expectedReturnDate: el.receivableExpectedReturn.value || null,
        notes: el.receivableNotes.value.trim(),
        status,
        returnedAmount: returnedAmount !== undefined ? returnedAmount : 0
      });
      showToast('Receivable added.');
    }

    saveState();
    resetReceivableForm();
    renderReceivables();
    renderPlanningSecondaryModules();
  }

  function resetReceivableForm() {
    el.receivableForm.reset();
    el.receivableEditId.value = '';
    el.receivableStatus.value = 'pending';
    el.receivableSubmitBtn.textContent = 'Add Receivable';
    el.receivableCancelBtn.hidden = true;
  }

  function startEditReceivable(id) {
    const r = findReceivable(id);
    if (!r) return;
    el.receivableEditId.value = r.id;
    el.receivablePerson.value = r.person;
    el.receivableAmount.value = r.amount;
    el.receivableDateGiven.value = r.dateGiven;
    el.receivableExpectedReturn.value = r.expectedReturnDate || '';
    el.receivableStatus.value = r.status;
    el.receivableNotes.value = r.notes || '';
    el.receivableSubmitBtn.textContent = 'Save Changes';
    el.receivableCancelBtn.hidden = false;
    el.receivableForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function requestDeleteReceivable(id) {
    const r = findReceivable(id);
    if (!r) return;
    ui.pendingDelete = { type: 'receivable', id };
    el.confirmModalText.textContent = `Delete the receivable from "${r.person}" (${currencyFormatterPrecise.format(r.amount)})? This action can't be undone.`;
    el.confirmModal.hidden = false;
  }

  function renderReceivables() {
    const search = (el.receivableSearchInput.value || '').toLowerCase().trim();
    const filtered = state.receivables.filter(r =>
      !search || r.person.toLowerCase().includes(search) || (r.notes || '').toLowerCase().includes(search)
    );

    const total = getTotalReceivables();
    el.totalReceivableValue.textContent = currencyFormatter.format(total);
    el.receivableCount.textContent = `${state.receivables.length} ${pluralize(state.receivables.length, 'entry', 'entries')}`;

    el.receivablesEmptyState.classList.toggle('is-visible', filtered.length === 0);
    el.receivablesTableBody.innerHTML = filtered.map(r => `
      <tr data-id="${r.id}">
        <td>${escapeHtml(r.person)}</td>
        <td class="cell-amount is-income">${currencyFormatterPrecise.format(r.amount)}</td>
        <td>${formatDateDisplay(r.dateGiven)}</td>
        <td>${r.expectedReturnDate ? formatDateDisplay(r.expectedReturnDate) : '—'}</td>
        <td><span class="status-badge is-${r.status}">${getReceivableStatusLabel(r.status)}</span></td>
        <td class="cell-notes" title="${escapeHtml(r.notes || '')}">${escapeHtml(r.notes || '') || '—'}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="row-action-btn edit" data-action="edit" aria-label="Edit receivable">✎</button>
            <button type="button" class="row-action-btn delete" data-action="delete" aria-label="Delete receivable">🗑</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  /* ------------------------------------------------------------------
     PERSONAL BORROWINGS (Money I Owe)
     ------------------------------------------------------------------ */
  function findBorrowing(id) { return state.borrowings.find(b => b.id === id); }

  function getBorrowingStatusLabel(status) {
    return { pending: 'Pending', partial: 'Partially Repaid', repaid: 'Fully Repaid' }[status] || status;
  }

  function handleBorrowingSubmit(evt) {
    evt.preventDefault();
    const amount = parseFloat(el.borrowingAmount.value);
    if (!el.borrowingPerson.value.trim() || !el.borrowingDateBorrowed.value || isNaN(amount) || amount < 0) {
      showToast('Please fill in the person, amount, and date borrowed.');
      return;
    }

    const editingId = el.borrowingEditId.value;
    const status = el.borrowingStatus.value;
    const repaidAmount = status === 'repaid' ? amount : (status === 'pending' ? 0 : undefined);

    if (editingId) {
      const b = findBorrowing(editingId);
      if (!b) return;
      b.person = el.borrowingPerson.value.trim();
      b.amount = amount;
      b.dateBorrowed = el.borrowingDateBorrowed.value;
      b.dueDate = el.borrowingDueDate.value || null;
      b.notes = el.borrowingNotes.value.trim();
      b.status = status;
      if (repaidAmount !== undefined) b.repaidAmount = repaidAmount;
      showToast('Borrowing updated.');
    } else {
      state.borrowings.push({
        id: generateId(),
        person: el.borrowingPerson.value.trim(),
        amount,
        dateBorrowed: el.borrowingDateBorrowed.value,
        dueDate: el.borrowingDueDate.value || null,
        notes: el.borrowingNotes.value.trim(),
        status,
        repaidAmount: repaidAmount !== undefined ? repaidAmount : 0
      });
      showToast('Borrowing added.');
    }

    saveState();
    resetBorrowingForm();
    renderBorrowings();
    renderPlanningSecondaryModules();
  }

  function resetBorrowingForm() {
    el.borrowingForm.reset();
    el.borrowingEditId.value = '';
    el.borrowingStatus.value = 'pending';
    el.borrowingSubmitBtn.textContent = 'Add Borrowing';
    el.borrowingCancelBtn.hidden = true;
  }

  function startEditBorrowing(id) {
    const b = findBorrowing(id);
    if (!b) return;
    el.borrowingEditId.value = b.id;
    el.borrowingPerson.value = b.person;
    el.borrowingAmount.value = b.amount;
    el.borrowingDateBorrowed.value = b.dateBorrowed;
    el.borrowingDueDate.value = b.dueDate || '';
    el.borrowingStatus.value = b.status;
    el.borrowingNotes.value = b.notes || '';
    el.borrowingSubmitBtn.textContent = 'Save Changes';
    el.borrowingCancelBtn.hidden = false;
    el.borrowingForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function requestDeleteBorrowing(id) {
    const b = findBorrowing(id);
    if (!b) return;
    ui.pendingDelete = { type: 'borrowing', id };
    el.confirmModalText.textContent = `Delete the borrowing from "${b.person}" (${currencyFormatterPrecise.format(b.amount)})? This action can't be undone.`;
    el.confirmModal.hidden = false;
  }

  function renderBorrowings() {
    const search = (el.borrowingSearchInput.value || '').toLowerCase().trim();
    const filtered = state.borrowings.filter(b =>
      !search || b.person.toLowerCase().includes(search) || (b.notes || '').toLowerCase().includes(search)
    );

    const total = getTotalBorrowings();
    el.totalBorrowedValue.textContent = currencyFormatter.format(total);
    el.borrowingCount.textContent = `${state.borrowings.length} ${pluralize(state.borrowings.length, 'entry', 'entries')}`;

    el.borrowingsEmptyState.classList.toggle('is-visible', filtered.length === 0);
    el.borrowingsTableBody.innerHTML = filtered.map(b => `
      <tr data-id="${b.id}">
        <td>${escapeHtml(b.person)}</td>
        <td class="cell-amount is-expense">${currencyFormatterPrecise.format(b.amount)}</td>
        <td>${formatDateDisplay(b.dateBorrowed)}</td>
        <td>${b.dueDate ? formatDateDisplay(b.dueDate) : '—'}</td>
        <td><span class="status-badge is-${b.status}">${getBorrowingStatusLabel(b.status)}</span></td>
        <td class="cell-notes" title="${escapeHtml(b.notes || '')}">${escapeHtml(b.notes || '') || '—'}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="row-action-btn edit" data-action="edit" aria-label="Edit borrowing">✎</button>
            <button type="button" class="row-action-btn delete" data-action="delete" aria-label="Delete borrowing">🗑</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  /* ------------------------------------------------------------------
     NET WORTH DASHBOARD
     ------------------------------------------------------------------ */
  function renderNetWorthInputs() {
    const nw = state.netWorth;
    el.nwCashSavings.value = nw.cashSavings || '';
    el.nwBankBalance.value = nw.bankBalance || '';
    el.nwMutualFunds.value = nw.mutualFunds || '';
    el.nwInvestments.value = nw.investments || '';
  }

  function handleSaveNetWorth() {
    state.netWorth.cashSavings = parseFloat(el.nwCashSavings.value) || 0;
    state.netWorth.bankBalance = parseFloat(el.nwBankBalance.value) || 0;
    state.netWorth.mutualFunds = parseFloat(el.nwMutualFunds.value) || 0;
    state.netWorth.investments = parseFloat(el.nwInvestments.value) || 0;

    const assets = getTotalAssets();
    const liabilities = getTotalLiabilities();
    const netWorth = assets - liabilities;
    const today = new Date().toISOString().slice(0, 10);

    // One snapshot per day — update today's entry if it already exists,
    // otherwise append a new one, so re-saving repeatedly doesn't spam history.
    const existingIdx = state.netWorth.history.findIndex(h => h.date === today);
    const snapshot = { date: today, netWorth, assets, liabilities };
    if (existingIdx >= 0) {
      state.netWorth.history[existingIdx] = snapshot;
    } else {
      state.netWorth.history.push(snapshot);
    }

    saveState();
    renderNetWorthBreakdown();
    renderAdvancedAnalytics();
    showToast('Net worth snapshot saved.');
  }

  function renderNetWorthBreakdown() {
    const assets = getTotalAssets();
    const liabilities = getTotalLiabilities();
    const netWorth = assets - liabilities;

    el.networthBreakdown.innerHTML = `
      <div class="networth-stat">
        <span class="networth-stat__label">Total Assets</span>
        <span class="networth-stat__value is-positive">${currencyFormatter.format(assets)}</span>
      </div>
      <div class="networth-stat">
        <span class="networth-stat__label">Total Liabilities</span>
        <span class="networth-stat__value is-negative">${currencyFormatter.format(liabilities)}</span>
      </div>
      <div class="networth-stat">
        <span class="networth-stat__label">Net Worth</span>
        <span class="networth-stat__value ${netWorth >= 0 ? 'is-positive' : 'is-negative'}">${netWorth < 0 ? '-' : ''}${currencyFormatter.format(Math.abs(netWorth))}</span>
      </div>
    `;
  }

  /* ------------------------------------------------------------------
     FINANCIAL GOALS
     ------------------------------------------------------------------ */
  function findGoal(id) { return state.goals.find(g => g.id === id); }

  function handleGoalSubmit(evt) {
    evt.preventDefault();
    const target = parseFloat(el.goalTargetAmount.value);
    const current = parseFloat(el.goalCurrentAmount.value) || 0;
    if (!el.goalName.value.trim() || isNaN(target) || target <= 0) {
      showToast('Please enter a goal name and a target amount greater than zero.');
      return;
    }

    const editingId = el.goalEditId.value;
    if (editingId) {
      const g = findGoal(editingId);
      if (!g) return;
      g.name = el.goalName.value.trim();
      g.targetAmount = target;
      g.currentAmount = Math.min(current, target);
      g.targetDate = el.goalTargetDate.value || null;
      if (g.currentAmount >= g.targetAmount && !g.achievedDate) {
        g.achievedDate = new Date().toISOString().slice(0, 10);
        addTimelineEvent(g.achievedDate, `Achieved goal: ${g.name}`, 'goal');
      }
      showToast('Goal updated.');
    } else {
      const newGoal = {
        id: generateId(),
        name: el.goalName.value.trim(),
        targetAmount: target,
        currentAmount: Math.min(current, target),
        targetDate: el.goalTargetDate.value || null,
        createdDate: new Date().toISOString().slice(0, 10),
        achievedDate: null
      };
      if (newGoal.currentAmount >= newGoal.targetAmount) {
        newGoal.achievedDate = newGoal.createdDate;
        addTimelineEvent(newGoal.createdDate, `Achieved goal: ${newGoal.name}`, 'goal');
      }
      state.goals.push(newGoal);
      showToast('Goal added.');
    }

    saveState();
    resetGoalForm();
    renderGoals();
  }

  function resetGoalForm() {
    el.goalForm.reset();
    el.goalEditId.value = '';
    el.goalSubmitBtn.textContent = 'Add Goal';
    el.goalCancelBtn.hidden = true;
  }

  function startEditGoal(id) {
    const g = findGoal(id);
    if (!g) return;
    el.goalEditId.value = g.id;
    el.goalName.value = g.name;
    el.goalTargetAmount.value = g.targetAmount;
    el.goalCurrentAmount.value = g.currentAmount;
    el.goalTargetDate.value = g.targetDate || '';
    el.goalSubmitBtn.textContent = 'Save Changes';
    el.goalCancelBtn.hidden = false;
    el.goalForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function requestDeleteGoal(id) {
    const g = findGoal(id);
    if (!g) return;
    ui.pendingDelete = { type: 'goal', id };
    el.confirmModalText.textContent = `Delete the goal "${g.name}"? This action can't be undone.`;
    el.confirmModal.hidden = false;
  }

  function openGoalProgressUpdate(id) {
    const g = findGoal(id);
    if (!g) return;
    pendingAmountUpdate = { kind: 'goal', id };
    el.amountUpdateTitle.textContent = 'Update Goal Progress';
    el.amountUpdateSubtext.textContent = `${g.name} — target ${currencyFormatterPrecise.format(g.targetAmount)}`;
    el.amountUpdateLabel.textContent = 'Current Progress (₹)';
    el.amountUpdateInput.value = g.currentAmount;
    el.amountUpdateModal.hidden = false;
    el.amountUpdateInput.focus();
  }

  function renderGoals() {
    el.goalsEmptyState.classList.toggle('is-visible', state.goals.length === 0);
    el.goalsGrid.innerHTML = state.goals.map(g => {
      const pct = g.targetAmount > 0 ? Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100)) : 0;
      const achieved = !!g.achievedDate;
      return `
        <article class="goal-card ${achieved ? 'is-achieved' : ''}" data-id="${g.id}">
          <div class="goal-card__header">
            <span class="goal-card__name">${achieved ? `<span class="inline-icon">${svgIcon('trophy')}</span>` : ''}${escapeHtml(g.name)}</span>
            <span class="goal-card__percent">${pct}%</span>
          </div>
          <div class="goal-card__bar-track"><div class="goal-card__bar-fill" style="width:${pct}%;"></div></div>
          <div class="goal-card__meta">
            <span>${currencyFormatterPrecise.format(g.currentAmount)} of ${currencyFormatterPrecise.format(g.targetAmount)}</span>
            <span>${g.targetDate ? `by ${formatDateDisplay(g.targetDate)}` : ''}</span>
          </div>
          <div class="goal-card__actions">
            <button type="button" class="row-action-btn" data-goal-action="progress" title="Update progress">₹</button>
            <button type="button" class="row-action-btn edit" data-goal-action="edit" aria-label="Edit goal">✎</button>
            <button type="button" class="row-action-btn delete" data-goal-action="delete" aria-label="Delete goal">🗑</button>
          </div>
        </article>
      `;
    }).join('');
  }

  /* ------------------------------------------------------------------
     EMERGENCY FUND TRACKER
     ------------------------------------------------------------------ */
  function renderEmergencyFundInputs() {
    el.efTarget.value = state.emergencyFund.targetAmount || '';
    el.efCurrent.value = state.emergencyFund.currentAmount || '';
    renderEmergencyFundProgress();
  }

  function handleSaveEmergencyFund() {
    state.emergencyFund.targetAmount = parseFloat(el.efTarget.value) || 0;
    state.emergencyFund.currentAmount = parseFloat(el.efCurrent.value) || 0;
    saveState();
    renderEmergencyFundProgress();
    showToast('Emergency fund updated.');
  }

  function renderEmergencyFundProgress() {
    const { targetAmount, currentAmount } = state.emergencyFund;
    const pct = targetAmount > 0 ? Math.min(100, Math.round((currentAmount / targetAmount) * 100)) : 0;
    el.efProgressPercent.textContent = `${pct}%`;
    el.efProgressFill.style.width = `${pct}%`;
    el.efAmountsLabel.textContent = `${currencyFormatter.format(currentAmount)} of ${currencyFormatter.format(targetAmount)}`;
  }

  /* ------------------------------------------------------------------
     FINANCIAL HEALTH SCORE
     ------------------------------------------------------------------ */
  /** Composite 0-100 score from savings rate, debt level, income
   *  stability, and goal progress. Each sub-score is 0-25. */
  function computeHealthScore() {
    const data = getActiveMonthData();
    const monthlyIncome = sumAmounts(data.income);
    const monthlyExpense = sumAmounts(data.expense);

    // Savings rate sub-score (0-25): 20%+ savings rate maxes it out
    const savingsRate = monthlyIncome > 0 ? (monthlyIncome - monthlyExpense) / monthlyIncome : 0;
    const savingsScore = Math.max(0, Math.min(25, (savingsRate / 0.2) * 25));

    // Debt level sub-score (0-25): total EMI as a share of income.
    // 0% of income in EMI = full score, 50%+ = zero.
    const totalEmi = getTotalMonthlyEmi();
    const emiRatio = monthlyIncome > 0 ? totalEmi / monthlyIncome : (totalEmi > 0 ? 1 : 0);
    const debtScore = Math.max(0, Math.min(25, 25 - (emiRatio / 0.5) * 25));

    // Income stability sub-score (0-25): based on how many of the last 3
    // recorded months had income greater than zero.
    const monthKeys = Object.keys(state.months).sort().slice(-3);
    const monthsWithIncome = monthKeys.filter(k => sumAmounts(state.months[k].income) > 0).length;
    const stabilityScore = monthKeys.length > 0 ? (monthsWithIncome / monthKeys.length) * 25 : 12.5;

    // Goal progress sub-score (0-25): average completion across all goals
    const goalScore = state.goals.length > 0
      ? Math.min(25, (state.goals.reduce((sum, g) => sum + Math.min(1, g.currentAmount / (g.targetAmount || 1)), 0) / state.goals.length) * 25)
      : 12.5; // neutral if no goals set yet

    const total = Math.round(savingsScore + debtScore + stabilityScore + goalScore);
    return Math.max(0, Math.min(100, total));
  }

  function getHealthScoreBand(score) {
    if (score < 40) return { label: 'Poor', cls: 'is-poor' };
    if (score < 60) return { label: 'Average', cls: 'is-average' };
    if (score < 80) return { label: 'Good', cls: 'is-good' };
    return { label: 'Excellent', cls: 'is-excellent' };
  }

  function getHealthScoreSuggestions(score) {
    const suggestions = [];
    const data = getActiveMonthData();
    const monthlyIncome = sumAmounts(data.income);
    const monthlyExpense = sumAmounts(data.expense);
    const savingsRate = monthlyIncome > 0 ? (monthlyIncome - monthlyExpense) / monthlyIncome : 0;
    const totalEmi = getTotalMonthlyEmi();
    const emiRatio = monthlyIncome > 0 ? totalEmi / monthlyIncome : 0;

    if (savingsRate < 0.2) suggestions.push('Aim to save at least 20% of your income each month.');
    if (emiRatio > 0.4) suggestions.push('Your EMIs take up a large share of income — consider the extra-payment planner to close loans faster.');
    if (state.goals.length === 0) suggestions.push('Set a financial goal to give your savings a clear target.');
    if (state.emergencyFund.targetAmount === 0) suggestions.push('Start an emergency fund target, even a small one.');
    if (suggestions.length === 0) suggestions.push('Keep going — your habits are paying off.');
    return suggestions.slice(0, 3);
  }

  function renderHealthScore() {
    const score = computeHealthScore();
    const band = getHealthScoreBand(score);

    el.healthScoreValue.textContent = score;
    el.healthScoreRing.style.setProperty('--score-pct', score);
    el.healthScoreBadge.textContent = band.label;
    el.healthScoreBadge.className = `health-score-badge ${band.cls}`;
    el.healthScoreSuggestions.innerHTML = getHealthScoreSuggestions(score).map(s => `<li>${escapeHtml(s)}</li>`).join('');

    recordHealthScoreSnapshot(score);
    return score;
  }

  /** Records one health-score data point per calendar month (keyed by
   *  state.activeMonth) inside netWorth.history piggy-backed data isn't
   *  ideal, so we keep a dedicated lightweight log on achievements. */
  function recordHealthScoreSnapshot(score) {
    if (!Array.isArray(state.achievements.healthScoreHistory)) state.achievements.healthScoreHistory = [];
    const key = state.activeMonth;
    const existingIdx = state.achievements.healthScoreHistory.findIndex(h => h.month === key);
    if (existingIdx >= 0) {
      state.achievements.healthScoreHistory[existingIdx].score = score;
    } else {
      state.achievements.healthScoreHistory.push({ month: key, score });
    }
    saveState();
  }

  /* ------------------------------------------------------------------
     SMART INSIGHTS
     ------------------------------------------------------------------ */
  function renderSmartInsights() {
    const insights = [];
    const data = getActiveMonthData();

    // Highest expense category (active month)
    if (data.expense.length > 0) {
      const byCategory = {};
      data.expense.forEach(e => { byCategory[e.category] = (byCategory[e.category] || 0) + Number(e.amount); });
      const [topCategory, topAmount] = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];
      insights.push({ icon: svgIcon('food'), label: 'Highest Expense Category', value: `${topCategory} — ${currencyFormatter.format(topAmount)}` });
    }

    // Loan closest to closure
    const active = getActiveLoans();
    if (active.length > 0) {
      const closest = active.reduce((min, l) => Number(l.outstandingAmount) < Number(min.outstandingAmount) ? l : min, active[0]);
      insights.push({ icon: svgIcon('flag'), label: 'Loan Closest to Closure', value: `${closest.name} — ${currencyFormatter.format(closest.outstandingAmount)} left` });

      const largest = active.reduce((max, l) => Number(l.outstandingAmount) > Number(max.outstandingAmount) ? l : max, active[0]);
      insights.push({ icon: svgIcon('warning'), label: 'Largest Debt', value: `${largest.name} — ${currencyFormatter.format(largest.outstandingAmount)}` });
    }

    // Total debt reduced this year
    const currentYear = new Date().getFullYear();
    const reducedThisYear = state.loans.reduce((sum, loan) => {
      const yearReductions = (loan.history || [])
        .filter(h => new Date(h.date).getFullYear() === currentYear)
        .reduce((s, h) => s + Math.max(0, Number(h.reducedBy) || 0), 0);
      return sum + yearReductions;
    }, 0);
    insights.push({ icon: svgIcon('trendDown'), label: `Debt Reduced in ${currentYear}`, value: currencyFormatter.format(reducedThisYear) });

    // Total receivables pending
    insights.push({ icon: svgIcon('wallet'), label: 'Receivables Pending', value: currencyFormatter.format(getTotalReceivables()) });

    // Goal nearest completion
    if (state.goals.length > 0) {
      const incomplete = state.goals.filter(g => !g.achievedDate);
      if (incomplete.length > 0) {
        const nearest = incomplete.reduce((max, g) => {
          const pct = g.currentAmount / (g.targetAmount || 1);
          const maxPct = max.currentAmount / (max.targetAmount || 1);
          return pct > maxPct ? g : max;
        }, incomplete[0]);
        const pct = Math.round((nearest.currentAmount / (nearest.targetAmount || 1)) * 100);
        insights.push({ icon: svgIcon('target'), label: 'Goal Nearest Completion', value: `${nearest.name} — ${pct}%` });
      }
    }

    // Current savings rate
    const monthlyIncome = sumAmounts(data.income);
    const monthlyExpense = sumAmounts(data.expense);
    const rate = monthlyIncome > 0 ? Math.round(((monthlyIncome - monthlyExpense) / monthlyIncome) * 100) : 0;
    insights.push({ icon: svgIcon('pulse'), label: 'Current Savings Rate', value: `${rate}%` });

    el.smartInsightsGrid.innerHTML = insights.map((insight, idx) => `
      <article class="insight-card" style="animation-delay: ${idx * 0.04}s">
        <span class="insight-card__icon" aria-hidden="true">${insight.icon}</span>
        <span class="insight-card__label">${escapeHtml(insight.label)}</span>
        <span class="insight-card__value">${escapeHtml(insight.value)}</span>
      </article>
    `).join('');
  }

  /* ------------------------------------------------------------------
     ADVANCED ANALYTICS CHARTS
     ------------------------------------------------------------------ */
  function renderAdvancedAnalytics() {
    if (typeof Chart === 'undefined') {
      [el.netWorthTrendEmptyState, el.receivablesBreakdownEmptyState, el.healthScoreTrendEmptyState].forEach(e => {
        if (e) { e.textContent = 'Charts unavailable (Chart.js failed to load).'; e.style.display = 'flex'; }
      });
      return;
    }
    try {
      renderNetWorthTrendChart();
      renderDebtVsAssetsChart();
      renderReceivablesBreakdownChart();
      renderHealthScoreTrendChart();
    } catch (err) {
      console.error('Ledger: advanced analytics chart rendering failed.', err);
    }
  }

  function renderNetWorthTrendChart() {
    const history = state.netWorth.history;
    el.netWorthTrendEmptyState.style.display = history.length === 0 ? 'flex' : 'none';
    el.netWorthTrendChart.style.display = history.length === 0 ? 'none' : 'block';
    if (netWorthTrendChartInstance) netWorthTrendChartInstance.destroy();
    if (history.length === 0) return;

    const sorted = [...history].sort((a, b) => new Date(a.date) - new Date(b.date));
    netWorthTrendChartInstance = new Chart(el.netWorthTrendChart, {
      type: 'line',
      data: {
        labels: sorted.map(h => formatDateDisplay(h.date)),
        datasets: [{
          label: 'Net Worth',
          data: sorted.map(h => h.netWorth),
          borderColor: getCssVar('--savings'),
          backgroundColor: getCssVar('--savings-bg'),
          fill: true,
          tension: 0.3,
          pointRadius: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10.5 } }, grid: { display: false } },
          y: { ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10 }, callback: v => currencyFormatter.format(v) }, grid: { color: getCssVar('--hairline') } }
        },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${currencyFormatterPrecise.format(ctx.parsed.y)}` } } }
      }
    });
  }

  function renderDebtVsAssetsChart() {
    if (debtVsAssetsChartInstance) debtVsAssetsChartInstance.destroy();
    const assets = getTotalAssets();
    const liabilities = getTotalLiabilities();

    debtVsAssetsChartInstance = new Chart(el.debtVsAssetsChart, {
      type: 'bar',
      data: {
        labels: ['Assets', 'Liabilities'],
        datasets: [{
          data: [assets, liabilities],
          backgroundColor: [getCssVar('--income'), getCssVar('--expense')],
          borderRadius: 6,
          maxBarThickness: 80
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 12 } }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10.5 }, callback: v => currencyFormatter.format(v) }, grid: { color: getCssVar('--hairline') } }
        },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${currencyFormatterPrecise.format(ctx.parsed.y)}` } } }
      }
    });
  }

  function renderReceivablesBreakdownChart() {
    const active = state.receivables.filter(r => (Number(r.amount) - Number(r.returnedAmount || 0)) > 0);
    el.receivablesBreakdownEmptyState.style.display = active.length === 0 ? 'flex' : 'none';
    el.receivablesBreakdownChart.style.display = active.length === 0 ? 'none' : 'block';
    if (receivablesBreakdownChartInstance) receivablesBreakdownChartInstance.destroy();
    if (active.length === 0) return;

    const palette = ['#D9A441', '#82C46B', '#7C8FD6', '#6FA8C9', '#E07AA0', '#C77DC2', '#5FB89C', '#A39C8E'];
    receivablesBreakdownChartInstance = new Chart(el.receivablesBreakdownChart, {
      type: 'pie',
      data: {
        labels: active.map(r => r.person),
        datasets: [{
          data: active.map(r => Number(r.amount) - Number(r.returnedAmount || 0)),
          backgroundColor: active.map((_, i) => palette[i % palette.length]),
          borderColor: getCssVar('--bg-elevated'),
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'right', labels: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 11 }, boxWidth: 10, padding: 8 } },
          tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${currencyFormatterPrecise.format(ctx.parsed)}` } }
        }
      }
    });
  }

  function renderHealthScoreTrendChart() {
    const history = (state.achievements.healthScoreHistory || []).slice().sort((a, b) => a.month.localeCompare(b.month));
    el.healthScoreTrendEmptyState.style.display = history.length < 2 ? 'flex' : 'none';
    el.healthScoreTrendChart.style.display = history.length < 2 ? 'none' : 'block';
    if (healthScoreTrendChartInstance) healthScoreTrendChartInstance.destroy();
    if (history.length < 2) return;

    healthScoreTrendChartInstance = new Chart(el.healthScoreTrendChart, {
      type: 'line',
      data: {
        labels: history.map(h => monthLabel(h.month)),
        datasets: [{
          label: 'Health Score',
          data: history.map(h => h.score),
          borderColor: getCssVar('--accent'),
          backgroundColor: getCssVar('--expense-bg'),
          fill: true,
          tension: 0.3,
          pointRadius: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10.5 } }, grid: { display: false } },
          y: { min: 0, max: 100, ticks: { color: getCssVar('--ink-soft'), font: { family: 'Poppins', size: 10 } }, grid: { color: getCssVar('--hairline') } }
        },
        plugins: { legend: { display: false } }
      }
    });
  }

  /* ------------------------------------------------------------------
     EXPORT / IMPORT / MONTHLY REPORT
     ------------------------------------------------------------------ */
  function exportAllDataJson() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Full backup downloaded.');
  }

  let pendingImportData = null;

  function handleImportFileSelected(evt) {
    const file = evt.target.files && evt.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || typeof parsed !== 'object' || !parsed.months) {
          showToast('That file doesn\u2019t look like a Ledger backup.');
          return;
        }
        pendingImportData = parsed;
        el.importConfirmModal.hidden = false;
      } catch (err) {
        showToast('Could not read that file as JSON.');
      }
    };
    reader.readAsText(file);
    el.importJsonInput.value = '';
  }

  function confirmImport() {
    if (!pendingImportData) { el.importConfirmModal.hidden = true; return; }
    state = loadStateFromObject(pendingImportData);
    saveState();
    pendingImportData = null;
    el.importConfirmModal.hidden = true;
    showToast('Backup imported. Reloading your data…');
    renderAll();
    if (!el.loansView.hidden) renderLoansView();
    if (!el.planningView.hidden) renderPlanningView();
    if (!el.achievementsView.hidden) renderAchievementsView();
  }

  /** Applies the same migration safety-net used at load time to an
   *  imported object, so importing an older backup never crashes the v3 views. */
  function loadStateFromObject(parsed) {
    if (!Array.isArray(parsed.loans)) parsed.loans = [];
    if (!parsed.emiPayments || typeof parsed.emiPayments !== 'object') parsed.emiPayments = {};
    if (!parsed.activeLoanView) parsed.activeLoanView = 'add';
    if (typeof parsed.extraMonthlyPayment !== 'number') parsed.extraMonthlyPayment = 0;
    if (!Array.isArray(parsed.scenarioExtras)) parsed.scenarioExtras = [0, 5000, 10000];
    if (!Array.isArray(parsed.receivables)) parsed.receivables = [];
    if (!Array.isArray(parsed.borrowings)) parsed.borrowings = [];
    if (!parsed.netWorth || typeof parsed.netWorth !== 'object') parsed.netWorth = { cashSavings: 0, bankBalance: 0, mutualFunds: 0, investments: 0, history: [] };
    if (!Array.isArray(parsed.netWorth.history)) parsed.netWorth.history = [];
    if (!Array.isArray(parsed.goals)) parsed.goals = [];
    if (!parsed.emergencyFund || typeof parsed.emergencyFund !== 'object') parsed.emergencyFund = { targetAmount: 0, currentAmount: 0 };
    if (!parsed.achievements || typeof parsed.achievements !== 'object') {
      parsed.achievements = { badges: [], timeline: [], streaks: { savings: { current: 0, best: 0, lastQualifyingMonth: null }, emiOnTime: { current: 0, best: 0, lastQualifyingMonth: null } }, journeyStartDate: null };
    }
    if (!Array.isArray(parsed.achievements.badges)) parsed.achievements.badges = [];
    if (!Array.isArray(parsed.achievements.timeline)) parsed.achievements.timeline = [];
    if (!parsed.achievements.streaks) parsed.achievements.streaks = { savings: { current: 0, best: 0, lastQualifyingMonth: null }, emiOnTime: { current: 0, best: 0, lastQualifyingMonth: null } };
    if (!Array.isArray(parsed.achievements.healthScoreHistory)) parsed.achievements.healthScoreHistory = [];
    if (!parsed.activeAppView) parsed.activeAppView = 'finance';
    return parsed;
  }

  function downloadMonthlyReport() {
    const data = getActiveMonthData();
    const monthlyIncome = sumAmounts(data.income);
    const monthlyExpenses = sumAmounts(data.expense);
    const monthlyEmis = getTotalMonthlyEmi();
    const surplus = monthlyIncome - monthlyExpenses - monthlyEmis;

    const lines = [
      `LEDGER — MONTHLY REPORT`,
      `Month: ${monthLabel(state.activeMonth)}`,
      ``,
      `Income: ${currencyFormatterPrecise.format(monthlyIncome)}`,
      `Expenses: ${currencyFormatterPrecise.format(monthlyExpenses)}`,
      `EMIs: ${currencyFormatterPrecise.format(monthlyEmis)}`,
      `Surplus: ${currencyFormatterPrecise.format(surplus)}`,
      ``,
      `Total Outstanding Debt: ${currencyFormatterPrecise.format(getTotalOutstandingDebt())}`,
      `Total Receivables: ${currencyFormatterPrecise.format(getTotalReceivables())}`,
      `Total Borrowings: ${currencyFormatterPrecise.format(getTotalBorrowings())}`,
      `Net Worth: ${currencyFormatterPrecise.format(getNetWorth())}`,
      `Financial Health Score: ${computeHealthScore()}/100`,
      ``,
      `-- Income Entries --`,
      ...data.income.map(e => `${e.date}  ${e.source}  ${currencyFormatterPrecise.format(e.amount)}  ${e.notes || ''}`),
      ``,
      `-- Expense Entries --`,
      ...data.expense.map(e => `${e.date}  ${e.category}  ${currencyFormatterPrecise.format(e.amount)}  ${e.notes || ''}`)
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-report-${state.activeMonth}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Monthly report downloaded.');
  }

  /* ------------------------------------------------------------------
     GENERIC AMOUNT-UPDATE MODAL (Receivables return amount / Borrowings
     repaid amount / Goal progress) — shared so we don't triplicate markup
     ------------------------------------------------------------------ */
  function openReceivableAmountUpdate(id) {
    const r = findReceivable(id);
    if (!r) return;
    pendingAmountUpdate = { kind: 'receivable', id };
    el.amountUpdateTitle.textContent = 'Update Returned Amount';
    el.amountUpdateSubtext.textContent = `${r.person} — lent ${currencyFormatterPrecise.format(r.amount)}`;
    el.amountUpdateLabel.textContent = 'Amount Returned So Far (₹)';
    el.amountUpdateInput.value = r.returnedAmount || 0;
    el.amountUpdateModal.hidden = false;
    el.amountUpdateInput.focus();
  }

  function openBorrowingAmountUpdate(id) {
    const b = findBorrowing(id);
    if (!b) return;
    pendingAmountUpdate = { kind: 'borrowing', id };
    el.amountUpdateTitle.textContent = 'Update Repaid Amount';
    el.amountUpdateSubtext.textContent = `${b.person} — borrowed ${currencyFormatterPrecise.format(b.amount)}`;
    el.amountUpdateLabel.textContent = 'Amount Repaid So Far (₹)';
    el.amountUpdateInput.value = b.repaidAmount || 0;
    el.amountUpdateModal.hidden = false;
    el.amountUpdateInput.focus();
  }

  function closeAmountUpdateModal() {
    el.amountUpdateModal.hidden = true;
    pendingAmountUpdate = { kind: null, id: null };
  }

  function confirmAmountUpdate() {
    const { kind, id } = pendingAmountUpdate;
    const value = parseFloat(el.amountUpdateInput.value);
    if (isNaN(value) || value < 0) {
      showToast('Please enter a valid amount.');
      return;
    }

    if (kind === 'receivable') {
      const r = findReceivable(id);
      if (!r) return closeAmountUpdateModal();
      r.returnedAmount = Math.min(value, r.amount);
      r.status = r.returnedAmount >= r.amount ? 'returned' : (r.returnedAmount > 0 ? 'partial' : 'pending');
      saveState();
      renderReceivables();
      renderPlanningSecondaryModules();
      showToast('Receivable updated.');
    } else if (kind === 'borrowing') {
      const b = findBorrowing(id);
      if (!b) return closeAmountUpdateModal();
      b.repaidAmount = Math.min(value, b.amount);
      b.status = b.repaidAmount >= b.amount ? 'repaid' : (b.repaidAmount > 0 ? 'partial' : 'pending');
      saveState();
      renderBorrowings();
      renderPlanningSecondaryModules();
      showToast('Borrowing updated.');
    } else if (kind === 'goal') {
      const g = findGoal(id);
      if (!g) return closeAmountUpdateModal();
      g.currentAmount = Math.min(value, g.targetAmount);
      if (g.currentAmount >= g.targetAmount && !g.achievedDate) {
        g.achievedDate = new Date().toISOString().slice(0, 10);
        addTimelineEvent(g.achievedDate, `Achieved goal: ${g.name}`, 'goal');
        showToast(`🎉 Goal achieved: ${g.name}!`);
      } else {
        showToast('Goal progress updated.');
      }
      saveState();
      renderGoals();
    }

    closeAmountUpdateModal();
  }

  /** Re-renders the modules whose numbers depend on receivables/borrowings
   *  (net worth + smart insights + analytics), without re-rendering the
   *  whole Planning view (keeps form focus intact while typing/searching). */
  function renderPlanningSecondaryModules() {
    renderNetWorthBreakdown();
    renderSmartInsights();
    renderAdvancedAnalytics();
  }

  /* ====================================================================
     ===========================  ACHIEVEMENTS  ==========================
     ==================================================================== */

  /* ------------------------------------------------------------------
     TIMELINE
     ------------------------------------------------------------------ */
  function addTimelineEvent(date, label, type) {
    if (!Array.isArray(state.achievements.timeline)) state.achievements.timeline = [];
    state.achievements.timeline.push({ id: generateId(), date: date || new Date().toISOString().slice(0, 10), label, type: type || 'event' });
    if (!state.achievements.journeyStartDate) {
      state.achievements.journeyStartDate = date || new Date().toISOString().slice(0, 10);
      state.achievements.timeline.unshift({ id: generateId(), date: state.achievements.journeyStartDate, label: 'Started Debt-Free Journey', type: 'start' });
    }
    saveState();
  }

  function renderJourneyTimeline() {
    const events = [...(state.achievements.timeline || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
    el.timelineEmptyState.classList.toggle('is-visible', events.length === 0);
    el.journeyTimeline.innerHTML = events.map(ev => `
      <div class="timeline-item">
        <span class="timeline-item__dot ${ev.type === 'closure' ? 'is-closure' : ev.type === 'milestone' ? 'is-milestone' : ''}"></span>
        <div class="timeline-item__content">
          <span class="timeline-item__date">${formatDateDisplay(ev.date)}</span>
          <span class="timeline-item__label">${escapeHtml(ev.label)}</span>
        </div>
      </div>
    `).join('');
  }

  /* ------------------------------------------------------------------
     DEBT REDUCTION MILESTONES
     ------------------------------------------------------------------ */
  function getTotalDebtReducedAllTime() {
    return state.loans.reduce((sum, loan) =>
      sum + (loan.history || []).reduce((s, h) => s + Math.max(0, Number(h.reducedBy) || 0), 0), 0);
  }

  function checkDebtMilestones() {
    const totalReduced = getTotalDebtReducedAllTime();
    const earnedAmounts = new Set((state.achievements.badges || []).map(b => b.milestoneAmount));
    let newlyEarned = null;

    DEBT_MILESTONES.forEach(milestone => {
      if (totalReduced >= milestone && !earnedAmounts.has(milestone)) {
        const today = new Date().toISOString().slice(0, 10);
        state.achievements.badges.push({ id: generateId(), milestoneAmount: milestone, dateEarned: today });
        addTimelineEvent(today, `Reached ${currencyFormatter.format(milestone)} debt reduction`, 'milestone');
        newlyEarned = milestone; // if multiple are crossed at once, show the modal for the highest later
      }
    });

    if (newlyEarned !== null) {
      saveState();
      showMilestoneModal(newlyEarned);
    }
  }

  function renderMilestoneBadges() {
    const earned = state.achievements.badges || [];
    const earnedMap = {};
    earned.forEach(b => { earnedMap[b.milestoneAmount] = b; });
    const totalReduced = getTotalDebtReducedAllTime();

    el.badgesGrid.innerHTML = DEBT_MILESTONES.map(milestone => {
      const badge = earnedMap[milestone];
      const isEarned = !!badge;
      const pct = Math.min(100, Math.round((totalReduced / milestone) * 100));
      return `
        <article class="badge-card ${isEarned ? 'is-earned' : 'is-locked'}">
          <span class="badge-card__icon">${svgIcon('medal')}</span>
          <span class="badge-card__title">First ${currencyFormatter.format(milestone)} Cleared</span>
          <span class="badge-card__date">${isEarned ? `Earned ${formatDateDisplay(badge.dateEarned)}` : `${pct}% there`}</span>
        </article>
      `;
    }).join('');
  }

  /* ------------------------------------------------------------------
     STREAKS
     ------------------------------------------------------------------ */
  /** Re-derives both streaks from the full months/emiPayments history every
   *  render, rather than incrementally mutating counters — far less prone
   *  to drift if the person edits old data. */
  function computeStreaks() {
    const monthKeys = Object.keys(state.months).sort();

    let savingsCurrent = 0, savingsBest = 0;
    let emiCurrent = 0, emiBest = 0;

    monthKeys.forEach(key => {
      const data = state.months[key];
      const income = sumAmounts(data.income);
      const expense = sumAmounts(data.expense);
      const positiveSavings = income > expense && income > 0;

      if (positiveSavings) { savingsCurrent++; savingsBest = Math.max(savingsBest, savingsCurrent); }
      else { savingsCurrent = 0; }

      // EMI on-time: all active-at-that-time loans marked paid for that month.
      // Approximation: checks against loans that existed (had a history entry
      // or were created) on/before that month; if there were no loans yet,
      // the month doesn't break the streak either way.
      const loansToCheck = state.loans.filter(l => l.startDate && l.startDate.slice(0, 7) <= key);
      if (loansToCheck.length > 0) {
        const monthPayments = state.emiPayments[key] || {};
        const allPaid = loansToCheck.every(l => monthPayments[l.id] === 'paid');
        if (allPaid) { emiCurrent++; emiBest = Math.max(emiBest, emiCurrent); }
        else { emiCurrent = 0; }
      }
    });

    return {
      savings: { current: savingsCurrent, best: savingsBest },
      emiOnTime: { current: emiCurrent, best: emiBest }
    };
  }

  function renderStreaks() {
    const streaks = computeStreaks();
    el.streaksGrid.innerHTML = `
      <article class="streak-card">
        <span class="streak-card__icon">${svgIcon('savings')}</span>
        <div>
          <span class="streak-card__label">Savings Streak</span><br/>
          <span class="streak-card__current">${streaks.savings.current} ${pluralize(streaks.savings.current, 'month', 'months')}</span><br/>
          <span class="streak-card__best">Best: ${streaks.savings.best} ${pluralize(streaks.savings.best, 'month', 'months')}</span>
        </div>
      </article>
      <article class="streak-card">
        <span class="streak-card__icon">${svgIcon('checkCircle')}</span>
        <div>
          <span class="streak-card__label">EMI On-Time Streak</span><br/>
          <span class="streak-card__current">${streaks.emiOnTime.current} ${pluralize(streaks.emiOnTime.current, 'month', 'months')}</span><br/>
          <span class="streak-card__best">Best: ${streaks.emiOnTime.best} ${pluralize(streaks.emiOnTime.best, 'month', 'months')}</span>
        </div>
      </article>
    `;
  }

  /* ------------------------------------------------------------------
     MONTHLY VICTORY CARD
     ------------------------------------------------------------------ */
  function renderVictoryCard() {
    const data = getActiveMonthData();
    const income = sumAmounts(data.income);
    const expense = sumAmounts(data.expense);
    const savings = income - expense;

    const wins = [];
    if (savings > 0) wins.push(`Saved ${currencyFormatter.format(savings)} this month`);

    const debtReducedThisMonth = state.loans.reduce((sum, loan) =>
      sum + (loan.history || [])
        .filter(h => h.date.slice(0, 7) === state.activeMonth)
        .reduce((s, h) => s + Math.max(0, Number(h.reducedBy) || 0), 0), 0);
    if (debtReducedThisMonth > 0) wins.push(`Reduced debt by ${currencyFormatter.format(debtReducedThisMonth)}`);

    const activeLoansThisMonth = state.loans.filter(l => l.startDate && l.startDate.slice(0, 7) <= state.activeMonth);
    const monthPayments = state.emiPayments[state.activeMonth] || {};
    const allEmisPaid = activeLoansThisMonth.length > 0 && activeLoansThisMonth.every(l => monthPayments[l.id] === 'paid');
    if (allEmisPaid) wins.push('Paid all EMIs on time');

    const closuresThisMonth = state.loans.filter(l => l.status === 'closed' && l.closedDate && l.closedDate.slice(0, 7) === state.activeMonth);
    closuresThisMonth.forEach(l => wins.push(`Closed ${l.name} completely`));

    el.victoryMonthLabel.textContent = `— ${monthLabel(state.activeMonth)}`;
    if (wins.length === 0) {
      el.victoryList.innerHTML = `<li class="is-neutral">No wins recorded yet this month — log some entries to see your progress.</li>`;
    } else {
      el.victoryList.innerHTML = wins.map(w => `<li><span class="inline-icon">${svgIcon('paid')}</span>${escapeHtml(w)}</li>`).join('');
    }
  }

  /* ------------------------------------------------------------------
     FINANCIAL FREEDOM COUNTDOWN
     ------------------------------------------------------------------ */
  function renderCountdown() {
    const debt = getTotalOutstandingDebt();
    const emi = getTotalMonthlyEmi();
    const extra = state.extraMonthlyPayment || 0;
    const totalMonthly = emi + extra;
    const totalOriginal = getTotalOriginalDebt();

    if (debt <= 0 && totalOriginal <= 0) {
      el.countdownDateLabel.textContent = 'Add loans and an extra payment in Planning to see your projection.';
      el.countdownDays.textContent = '—';
      el.countdownMonths.textContent = '—';
      el.countdownPercent.textContent = '0%';
      return;
    }

    if (debt <= 0) {
      el.countdownDateLabel.textContent = 'You\u2019re already debt-free. 🎉';
      el.countdownDays.textContent = '0';
      el.countdownMonths.textContent = '0';
      el.countdownPercent.textContent = '100%';
      return;
    }

    const months = monthsToPayOff(debt, totalMonthly);
    const freeDate = isFinite(months) ? addMonthsToDate(new Date(), months) : null;
    const days = freeDate ? Math.max(0, Math.round((freeDate - new Date()) / 86400000)) : null;
    const pctComplete = totalOriginal > 0 ? Math.round(((totalOriginal - debt) / totalOriginal) * 100) : 0;

    el.countdownDateLabel.textContent = freeDate
      ? `Projected debt-free date: ${freeDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`
      : 'Add an extra monthly payment in Planning to get a projected date.';
    el.countdownDays.textContent = days != null ? days.toLocaleString('en-IN') : '—';
    el.countdownMonths.textContent = isFinite(months) ? months : '—';
    el.countdownPercent.textContent = `${pctComplete}%`;
  }

  /* ------------------------------------------------------------------
     PROGRESS MOTIVATION
     ------------------------------------------------------------------ */
  function renderMotivationBanner() {
    const totalReduced = getTotalDebtReducedAllTime();
    const remaining = getTotalOutstandingDebt();
    const totalOriginal = getTotalOriginalDebt();
    const pct = totalOriginal > 0 ? Math.round((totalReduced / totalOriginal) * 100) : 0;

    const lines = [];
    if (totalReduced > 0) lines.push(`You have already cleared ${currencyFormatter.format(totalReduced)} of debt.`);
    if (remaining > 0) lines.push(`Only ${currencyFormatter.format(remaining)} remaining.`);
    if (totalOriginal > 0) lines.push(`You are ${pct}% closer to becoming debt-free.`);
    lines.push('Keep going. Every payment brings you closer to financial freedom.');

    el.motivationBanner.innerHTML = lines.map(l => `<p class="motivation-line">${escapeHtml(l)}</p>`).join('');
  }

  /* ------------------------------------------------------------------
     PERSONAL FINANCE SCOREBOARD
     ------------------------------------------------------------------ */
  function renderScoreboard() {
    const data = getActiveMonthData();
    const savings = sumAmounts(data.income) - sumAmounts(data.expense);
    const netWorth = getNetWorth();
    const score = computeHealthScore();

    const tiles = [
      { label: 'Current Savings', value: currencyFormatter.format(savings) },
      { label: 'Debt Cleared', value: currencyFormatter.format(getTotalDebtReducedAllTime()) },
      { label: 'Active Loans', value: `${getActiveLoans().length}` },
      { label: 'Closed Loans', value: `${getClosedLoans().length}` },
      { label: 'Receivables', value: currencyFormatter.format(getTotalReceivables()) },
      { label: 'Net Worth', value: `${netWorth < 0 ? '-' : ''}${currencyFormatter.format(Math.abs(netWorth))}` },
      { label: 'Health Score', value: `${score}/100` }
    ];

    el.scoreboardGrid.innerHTML = tiles.map((t, i) => `
      <article class="scoreboard-tile" style="animation-delay:${i * 0.04}s">
        <span class="scoreboard-tile__label">${escapeHtml(t.label)}</span>
        <span class="scoreboard-tile__value">${t.value}</span>
      </article>
    `).join('');
  }

  /* ------------------------------------------------------------------
     YEAR-END REVIEW
     ------------------------------------------------------------------ */
  function getAvailableReviewYears() {
    const years = new Set(Object.keys(state.months).map(k => Number(k.slice(0, 4))));
    state.loans.forEach(l => (l.history || []).forEach(h => years.add(new Date(h.date).getFullYear())));
    if (years.size === 0) years.add(new Date().getFullYear());
    return [...years].sort((a, b) => b - a);
  }

  function renderYearReviewSelector() {
    const years = getAvailableReviewYears();
    const current = el.yearReviewSelector.value || String(years[0]);
    el.yearReviewSelector.innerHTML = years.map(y => `<option value="${y}" ${String(y) === current ? 'selected' : ''}>${y}</option>`).join('');
  }

  function renderYearReview() {
    renderYearReviewSelector();
    const year = Number(el.yearReviewSelector.value) || new Date().getFullYear();

    const monthKeysInYear = Object.keys(state.months).filter(k => k.startsWith(String(year)));
    let totalIncome = 0, totalExpense = 0;
    monthKeysInYear.forEach(k => {
      totalIncome += sumAmounts(state.months[k].income);
      totalExpense += sumAmounts(state.months[k].expense);
    });

    const debtClearedThisYear = state.loans.reduce((sum, loan) =>
      sum + (loan.history || []).filter(h => new Date(h.date).getFullYear() === year)
        .reduce((s, h) => s + Math.max(0, Number(h.reducedBy) || 0), 0), 0);

    const loansClosedThisYear = state.loans.filter(l => l.closedDate && new Date(l.closedDate).getFullYear() === year).length;

    const nwHistoryInYear = state.netWorth.history.filter(h => new Date(h.date).getFullYear() === year).sort((a, b) => new Date(a.date) - new Date(b.date));
    const netWorthChange = nwHistoryInYear.length >= 2
      ? nwHistoryInYear[nwHistoryInYear.length - 1].netWorth - nwHistoryInYear[0].netWorth
      : null;

    const savingsGenerated = totalIncome - totalExpense;

    const tiles = [
      { label: 'Total Income Earned', value: currencyFormatter.format(totalIncome) },
      { label: 'Total Expenses', value: currencyFormatter.format(totalExpense) },
      { label: 'Total Debt Cleared', value: currencyFormatter.format(debtClearedThisYear) },
      { label: 'Loans Closed', value: `${loansClosedThisYear}` },
      { label: 'Savings Generated', value: currencyFormatter.format(savingsGenerated) },
      { label: 'Net Worth Change', value: netWorthChange == null ? 'Not enough data' : `${netWorthChange < 0 ? '-' : '+'}${currencyFormatter.format(Math.abs(netWorthChange))}` }
    ];

    el.yearReviewGrid.innerHTML = tiles.map(t => `
      <div class="report-card__tile">
        <span class="report-card__tile-label">${escapeHtml(t.label)}</span>
        <span class="report-card__tile-value">${t.value}</span>
      </div>
    `).join('');

    // Biggest achievement: prefer a loan closure, then a milestone, then savings
    let achievement = 'Keep building momentum into next year.';
    const closedLoanThisYear = state.loans.find(l => l.closedDate && new Date(l.closedDate).getFullYear() === year);
    const milestoneThisYear = (state.achievements.badges || []).find(b => new Date(b.dateEarned).getFullYear() === year);
    if (closedLoanThisYear) {
      achievement = `🏆 Biggest Achievement: Closing ${closedLoanThisYear.name} completely.`;
    } else if (milestoneThisYear) {
      achievement = `🏆 Biggest Achievement: Crossing ${currencyFormatter.format(milestoneThisYear.milestoneAmount)} in total debt reduction.`;
    } else if (savingsGenerated > 0) {
      achievement = `🏆 Biggest Achievement: Generating ${currencyFormatter.format(savingsGenerated)} in net savings.`;
    }
    el.yearReviewAchievement.textContent = achievement;
  }

  /* ------------------------------------------------------------------
     CELEBRATION & MILESTONE MODALS (confetti)
     ------------------------------------------------------------------ */
  function spawnConfetti(container) {
    const colors = [getCssVar('--income'), getCssVar('--savings'), getCssVar('--accent'), '#D9A441', '#82C46B'];
    container.innerHTML = '';
    for (let i = 0; i < 40; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece';
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${Math.random() * 0.4}s`;
      piece.style.animationDuration = `${1.4 + Math.random() * 0.8}s`;
      container.appendChild(piece);
    }
  }

  function showCelebrationModal(loan) {
    el.celebrationLoanName.textContent = `${loan.name} Closed`;
    el.celebrationAmount.textContent = currencyFormatterPrecise.format(loan.originalAmount);
    el.celebrationDate.textContent = formatDateDisplay(loan.closedDate);
    el.celebrationModal.hidden = false;
    spawnConfetti(el.celebrationConfetti);
  }

  function closeCelebrationModal() {
    el.celebrationModal.hidden = true;
    el.celebrationConfetti.innerHTML = '';

    // If a milestone was crossed in the same update that closed this loan,
    // show it now rather than stacking both modals at once.
    if (pendingMilestoneAfterCelebration !== null) {
      const amount = pendingMilestoneAfterCelebration;
      pendingMilestoneAfterCelebration = null;
      showMilestoneModal(amount);
    }
  }

  function showMilestoneModal(milestoneAmount) {
    // If the loan-closure celebration is already showing, queue this milestone
    // modal to appear right after it's dismissed instead of stacking both at once.
    if (el.celebrationModal && !el.celebrationModal.hidden) {
      pendingMilestoneAfterCelebration = milestoneAmount;
      return;
    }
    el.milestoneText.textContent = `First ${currencyFormatter.format(milestoneAmount)} of debt cleared!`;
    el.milestoneModal.hidden = false;
    spawnConfetti(el.milestoneConfetti);
  }

  function closeMilestoneModal() {
    el.milestoneModal.hidden = true;
    el.milestoneConfetti.innerHTML = '';
  }

  /* ------------------------------------------------------------------
     MASTER RENDER for the Planning view
     ------------------------------------------------------------------ */
  function renderPlanningView() {
    renderDebtFreePlanner();
    renderScenarioSimulator();
    renderReceivables();
    renderBorrowings();
    renderNetWorthInputs();
    renderNetWorthBreakdown();
    renderGoals();
    renderEmergencyFundInputs();
    renderHealthScore();
    renderSmartInsights();
    renderAdvancedAnalytics();
  }

  /* ------------------------------------------------------------------
     MASTER RENDER for the Achievements view
     ------------------------------------------------------------------ */
  function renderAchievementsView() {
    renderCountdown();
    renderMotivationBanner();
    renderScoreboard();
    renderStreaks();
    renderMilestoneBadges();
    renderVictoryCard();
    renderJourneyTimeline();
    renderYearReview();
  }

  /* ====================================================================
     ==================  END PLANNING & ACHIEVEMENTS  ====================
     ==================================================================== */


  /* ------------------------------------------------------------------
     MASTER RENDER — call after any state mutation
     ------------------------------------------------------------------ */
  function renderAll() {
    renderMonthSelector();
    renderSummary();
    renderCharts();      // self-guarded against Chart.js load failures (see above)
    renderHistoryTable();
    renderMonthlyFinancialSummary(); // EMI total depends on loans, kept in sync whenever finance data changes
  }

  /* ------------------------------------------------------------------
     INCOME: ADD / EDIT / DELETE
     ------------------------------------------------------------------ */
  function handleIncomeSubmit(evt) {
    evt.preventDefault();
    const data = getActiveMonthData();

    const entry = {
      id: el.incomeEditId.value || generateId(),
      date: el.incomeDate.value,
      source: el.incomeSource.value,
      amount: parseFloat(el.incomeAmount.value),
      notes: el.incomeNotes.value.trim()
    };

    if (!entry.date || !entry.source || isNaN(entry.amount) || entry.amount < 0) {
      showToast('Please fill in date, source and a valid amount.');
      return;
    }

    if (el.incomeEditId.value) {
      const idx = data.income.findIndex(e => e.id === entry.id);
      if (idx !== -1) data.income[idx] = entry;
      showToast('Income entry updated.');
    } else {
      data.income.push(entry);
      showToast('Income added.');
    }

    saveState();
    resetIncomeForm();
    renderAll();
  }

  function startEditIncome(id) {
    const data = getActiveMonthData();
    const entry = data.income.find(e => e.id === id);
    if (!entry) return;

    switchFormTab('income');
    el.incomeEditId.value = entry.id;
    el.incomeDate.value = entry.date;
    el.incomeSource.value = entry.source;
    el.incomeAmount.value = entry.amount;
    el.incomeNotes.value = entry.notes || '';

    el.incomeSubmitBtn.textContent = 'Save Changes';
    el.incomeCancelBtn.hidden = false;
    el.incomeForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function resetIncomeForm() {
    el.incomeForm.reset();
    el.incomeEditId.value = '';
    el.incomeSubmitBtn.textContent = 'Add Income';
    el.incomeCancelBtn.hidden = true;
  }

  /* ------------------------------------------------------------------
     EXPENSE: ADD / EDIT / DELETE
     ------------------------------------------------------------------ */
  function handleExpenseSubmit(evt) {
    evt.preventDefault();
    const data = getActiveMonthData();

    const entry = {
      id: el.expenseEditId.value || generateId(),
      date: el.expenseDate.value,
      category: el.expenseCategory.value,
      amount: parseFloat(el.expenseAmount.value),
      notes: el.expenseDescription.value.trim()
    };

    if (!entry.date || !entry.category || isNaN(entry.amount) || entry.amount < 0) {
      showToast('Please fill in date, category and a valid amount.');
      return;
    }

    if (el.expenseEditId.value) {
      const idx = data.expense.findIndex(e => e.id === entry.id);
      if (idx !== -1) data.expense[idx] = entry;
      showToast('Expense entry updated.');
    } else {
      data.expense.push(entry);
      showToast('Expense added.');
    }

    saveState();
    resetExpenseForm();
    renderAll();
  }

  function startEditExpense(id) {
    const data = getActiveMonthData();
    const entry = data.expense.find(e => e.id === id);
    if (!entry) return;

    switchFormTab('expense');
    el.expenseEditId.value = entry.id;
    el.expenseDate.value = entry.date;
    el.expenseCategory.value = entry.category;
    el.expenseAmount.value = entry.amount;
    el.expenseDescription.value = entry.notes || '';

    el.expenseSubmitBtn.textContent = 'Save Changes';
    el.expenseCancelBtn.hidden = false;
    el.expenseForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function resetExpenseForm() {
    el.expenseForm.reset();
    el.expenseEditId.value = '';
    el.expenseSubmitBtn.textContent = 'Add Expense';
    el.expenseCancelBtn.hidden = true;
  }

  /* ------------------------------------------------------------------
     DELETE (shared confirmation modal for income + expense)
     ------------------------------------------------------------------ */
  function requestDelete(type, id) {
    ui.pendingDelete = { type, id };
    const data = getActiveMonthData();
    const entry = (type === 'income' ? data.income : data.expense).find(e => e.id === id);
    if (!entry) return;

    const label = type === 'income' ? entry.source : entry.category;
    el.confirmModalText.textContent = `Delete the ${type} entry "${label}" (${currencyFormatterPrecise.format(entry.amount)})? This action can't be undone.`;
    el.confirmModal.hidden = false;
  }

  function confirmDelete() {
    const { type, id } = ui.pendingDelete;
    if (!type || !id) return closeConfirmModal();

    if (type === 'loan') {
      // Loan deletion: remove the loan and its EMI payment records across all months
      state.loans = state.loans.filter(l => l.id !== id);
      Object.values(state.emiPayments).forEach(monthPayments => {
        delete monthPayments[id];
      });
      saveState();
      closeConfirmModal();
      showToast('Loan deleted.');
      renderLoansView();
      return;
    }

    if (type === 'receivable') {
      state.receivables = state.receivables.filter(r => r.id !== id);
      saveState();
      closeConfirmModal();
      showToast('Receivable deleted.');
      renderReceivables();
      renderPlanningSecondaryModules();
      return;
    }

    if (type === 'borrowing') {
      state.borrowings = state.borrowings.filter(b => b.id !== id);
      saveState();
      closeConfirmModal();
      showToast('Borrowing deleted.');
      renderBorrowings();
      renderPlanningSecondaryModules();
      return;
    }

    if (type === 'goal') {
      state.goals = state.goals.filter(g => g.id !== id);
      saveState();
      closeConfirmModal();
      showToast('Goal deleted.');
      renderGoals();
      return;
    }

    const data = getActiveMonthData();
    if (type === 'income') {
      data.income = data.income.filter(e => e.id !== id);
    } else {
      data.expense = data.expense.filter(e => e.id !== id);
    }

    saveState();
    closeConfirmModal();
    showToast('Entry deleted.');
    renderAll();
  }

  function closeConfirmModal() {
    el.confirmModal.hidden = true;
    ui.pendingDelete = { type: null, id: null };
  }

  /* ------------------------------------------------------------------
     FORM TAB SWITCHING (Income / Expense)
     ------------------------------------------------------------------ */
  function switchFormTab(tab) {
    ui.activeFormTab = tab;
    el.entryTabs.forEach(btn => btn.classList.toggle('is-active', btn.dataset.tab === tab));
    el.incomeForm.classList.toggle('is-active', tab === 'income');
    el.expenseForm.classList.toggle('is-active', tab === 'expense');
  }

  /* ------------------------------------------------------------------
     MONTH MANAGEMENT
     ------------------------------------------------------------------ */
  function switchToMonth(key) {
    ensureMonth(key);
    state.activeMonth = key;
    saveState();
    resetIncomeForm();
    resetExpenseForm();
    ui.search = '';
    el.searchInput.value = '';
    renderAll();
    // If the user switched months while the loan view is open, keep its
    // monthly summary in sync too (it shows the active month's income/expense)
    if (!el.loansView.hidden) renderMonthlyFinancialSummary();
  }

  function stepMonth(direction) {
    const keys = Object.keys(state.months).sort();
    const idx = keys.indexOf(state.activeMonth);
    const newIdx = idx + direction;
    if (newIdx >= 0 && newIdx < keys.length) {
      switchToMonth(keys[newIdx]);
    }
  }

  function openAddMonthModal() {
    // Default the picker to one month after the latest existing month
    const keys = Object.keys(state.months).sort();
    const latest = keys[keys.length - 1];
    const [y, m] = latest.split('-').map(Number);
    const next = new Date(y, m, 1); // m is already 1-based "next month" index here
    const suggested = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    el.newMonthInput.value = suggested;
    el.addMonthModal.hidden = false;
  }

  function confirmAddMonth() {
    const val = el.newMonthInput.value; // "YYYY-MM" from <input type="month">
    if (!val) {
      showToast('Please choose a month.');
      return;
    }
    ensureMonth(val);
    state.activeMonth = val;
    saveState();
    el.addMonthModal.hidden = true;
    renderAll();
    showToast(`${monthLabel(val)} added.`);
  }

  /* ------------------------------------------------------------------
     THEME (dark mode)
     ------------------------------------------------------------------ */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState();
    renderCharts();       // finance charts re-read CSS color vars on theme change
    renderDebtCharts();   // loan charts do the same
  }

  /* ------------------------------------------------------------------
     TOAST NOTIFICATIONS
     ------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2600);
  }

  /* ------------------------------------------------------------------
     EXPORT BACKUP
     ------------------------------------------------------------------ */
  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup downloaded.');
  }

  /* ------------------------------------------------------------------
     MOBILE NAV DRAWER (v5 addition)
     ------------------------------------------------------------------ */
  function openNavDrawer() {
    el.navDrawer.classList.add('is-open');
    el.navDrawerBackdrop.hidden = false;
    // Force a reflow before adding the opacity-transition class so the
    // backdrop actually fades in rather than snapping to visible.
    requestAnimationFrame(() => el.navDrawerBackdrop.classList.add('is-open'));
    el.navDrawer.setAttribute('aria-hidden', 'false');
    el.hamburgerBtn.setAttribute('aria-expanded', 'true');
    document.body.classList.add('nav-drawer-open');
  }

  function closeNavDrawer() {
    el.navDrawer.classList.remove('is-open');
    el.navDrawerBackdrop.classList.remove('is-open');
    el.navDrawer.setAttribute('aria-hidden', 'true');
    el.hamburgerBtn.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('nav-drawer-open');
    // Wait for the slide-out transition before fully hiding the backdrop
    // from the accessibility tree / removing it from layout.
    setTimeout(() => {
      if (!el.navDrawer.classList.contains('is-open')) el.navDrawerBackdrop.hidden = true;
    }, 350);
  }

  function toggleNavDrawer() {
    if (el.navDrawer.classList.contains('is-open')) closeNavDrawer();
    else openNavDrawer();
  }

  /* ------------------------------------------------------------------
     EVENT WIRING
     ------------------------------------------------------------------ */
  function wireEvents() {
    // Month controls
    el.monthSelector.addEventListener('change', () => switchToMonth(el.monthSelector.value));
    el.prevMonthBtn.addEventListener('click', () => stepMonth(-1));
    el.nextMonthBtn.addEventListener('click', () => stepMonth(1));

    // v5: mobile nav drawer
    el.hamburgerBtn.addEventListener('click', toggleNavDrawer);
    el.navDrawerCloseBtn.addEventListener('click', closeNavDrawer);
    el.navDrawerBackdrop.addEventListener('click', closeNavDrawer);

    // Drawer's mirrored view-switcher links — same switchAppView() call as
    // the desktop tabs, then close the drawer so the choice feels immediate
    el.drawerViewFinanceBtn.addEventListener('click', () => { switchAppView('finance'); closeNavDrawer(); });
    el.drawerViewLoansBtn.addEventListener('click', () => { switchAppView('loans'); closeNavDrawer(); });
    el.drawerViewPlanningBtn.addEventListener('click', () => { switchAppView('planning'); closeNavDrawer(); });
    el.drawerViewAchievementsBtn.addEventListener('click', () => { switchAppView('achievements'); closeNavDrawer(); });

    // Drawer's mirrored month control
    el.drawerMonthSelector.addEventListener('change', () => switchToMonth(el.drawerMonthSelector.value));
    el.drawerPrevMonthBtn.addEventListener('click', () => stepMonth(-1));
    el.drawerNextMonthBtn.addEventListener('click', () => stepMonth(1));
    el.drawerAddMonthBtn.addEventListener('click', () => { openAddMonthModal(); closeNavDrawer(); });
    el.drawerExportBtn.addEventListener('click', () => { exportData(); closeNavDrawer(); });

    // v5: footer quick links jump to the corresponding top-level view
    el.footerViewBtns.forEach(btn => {
      btn.addEventListener('click', () => switchAppView(btn.dataset.footerView));
    });
    el.addMonthBtn.addEventListener('click', openAddMonthModal);
    el.addMonthCancelBtn.addEventListener('click', () => { el.addMonthModal.hidden = true; });
    el.addMonthConfirmBtn.addEventListener('click', confirmAddMonth);

    // Theme
    el.themeToggle.addEventListener('click', toggleTheme);

    // Entry tabs (Finance view: Income / Expense)
    el.entryTabs.forEach(btn => btn.addEventListener('click', () => switchFormTab(btn.dataset.tab)));

    // Forms (Finance view)
    el.incomeForm.addEventListener('submit', handleIncomeSubmit);
    el.expenseForm.addEventListener('submit', handleExpenseSubmit);
    el.incomeCancelBtn.addEventListener('click', resetIncomeForm);
    el.expenseCancelBtn.addEventListener('click', resetExpenseForm);

    // History controls (Finance view)
    el.searchInput.addEventListener('input', () => {
      ui.search = el.searchInput.value;
      renderHistoryTable();
    });
    el.filterType.addEventListener('change', () => {
      ui.filterType = el.filterType.value;
      renderHistoryTable();
    });
    el.filterCategory.addEventListener('change', () => {
      ui.filterCategory = el.filterCategory.value;
      renderHistoryTable();
    });
    el.sortDateBtn.addEventListener('click', () => {
      ui.sortDir = ui.sortDir === 'asc' ? 'desc' : 'asc';
      el.sortIcon.textContent = ui.sortDir === 'asc' ? '↑' : '↓';
      renderHistoryTable();
    });

    // Row-level edit/delete (Finance view) via event delegation
    el.historyTableBody.addEventListener('click', (evt) => {
      const btn = evt.target.closest('button[data-action]');
      if (!btn) return;
      const row = evt.target.closest('tr');
      const { id } = row.dataset;
      const { type } = row.dataset;

      if (btn.dataset.action === 'edit') {
        type === 'income' ? startEditIncome(id) : startEditExpense(id);
      } else if (btn.dataset.action === 'delete') {
        requestDelete(type, id);
      }
    });

    // Confirm-delete modal (shared by finance entries and loans)
    el.confirmCancelBtn.addEventListener('click', closeConfirmModal);
    el.confirmDeleteBtn.addEventListener('click', confirmDelete);
    el.confirmModal.addEventListener('click', (evt) => {
      if (evt.target === el.confirmModal) closeConfirmModal();
    });
    el.addMonthModal.addEventListener('click', (evt) => {
      if (evt.target === el.addMonthModal) el.addMonthModal.hidden = true;
    });

    // ----------------------------------------------------------------
    // Loan Management events (v2 addition)
    // ----------------------------------------------------------------

    // Top-level view switcher
    el.viewFinanceBtn.addEventListener('click', () => switchAppView('finance'));
    el.viewLoansBtn.addEventListener('click', () => switchAppView('loans'));
    el.viewPlanningBtn.addEventListener('click', () => switchAppView('planning'));
    el.viewAchievementsBtn.addEventListener('click', () => switchAppView('achievements'));

    // Loan entry tab switcher (Add Loan / Track EMIs)
    el.loanTabs.forEach(btn => btn.addEventListener('click', () => switchLoanTab(btn.dataset.loanTab)));

    // Loan form submit + cancel
    el.loanForm.addEventListener('submit', handleLoanSubmit);
    el.loanCancelBtn.addEventListener('click', () => { resetLoanForm(); });

    // Loan table row-level actions via event delegation on the active-loans tbody
    el.loansTableBody.addEventListener('click', (evt) => {
      const btn = evt.target.closest('button[data-loan-action]');
      if (!btn) return;
      const row = evt.target.closest('tr');
      const loanId = row.dataset.loanId;
      const action = btn.dataset.loanAction;

      if (action === 'edit') {
        startEditLoan(loanId);
      } else if (action === 'delete') {
        requestDeleteLoan(loanId);
      } else if (action === 'update-outstanding') {
        openUpdateOutstandingModal(loanId);
      }
    });

    // EMI toggle via event delegation on the emi-list container
    el.emiList.addEventListener('click', (evt) => {
      const btn = evt.target.closest('button[data-emi-toggle]');
      if (!btn) return;
      toggleEmiStatus(btn.dataset.emiToggle);
    });

    // Update Outstanding Balance modal
    el.updateOutstandingCancelBtn.addEventListener('click', closeUpdateOutstandingModal);
    el.updateOutstandingConfirmBtn.addEventListener('click', confirmUpdateOutstanding);
    el.updateOutstandingModal.addEventListener('click', (evt) => {
      if (evt.target === el.updateOutstandingModal) closeUpdateOutstandingModal();
    });
    // Allow pressing Enter in the outstanding input to confirm
    el.newOutstandingInput.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter') { evt.preventDefault(); confirmUpdateOutstanding(); }
    });

    // Export (always available in both views)
    el.exportDataBtn.addEventListener('click', exportData);

    // ----------------------------------------------------------------
    // Planning & Achievements events (v3 addition)
    // ----------------------------------------------------------------

    // Debt-Free Planner: any input change recomputes the projection + scenarios + countdown
    [el.plannerTotalDebt, el.plannerMonthlyEmi, el.plannerExtraPayment].forEach(input => {
      input.addEventListener('input', handlePlannerInputChange);
    });

    // Receivables
    el.receivableForm.addEventListener('submit', handleReceivableSubmit);
    el.receivableCancelBtn.addEventListener('click', resetReceivableForm);
    el.receivableSearchInput.addEventListener('input', renderReceivables);
    el.receivablesTableBody.addEventListener('click', (evt) => {
      const btn = evt.target.closest('button[data-action]');
      if (!btn) return;
      const row = evt.target.closest('tr');
      const id = row.dataset.id;
      if (btn.dataset.action === 'edit') startEditReceivable(id);
      else if (btn.dataset.action === 'delete') requestDeleteReceivable(id);
    });
    // Double-click on a receivable's status cell opens the returned-amount modal
    el.receivablesTableBody.addEventListener('dblclick', (evt) => {
      const row = evt.target.closest('tr');
      if (row) openReceivableAmountUpdate(row.dataset.id);
    });

    // Borrowings
    el.borrowingForm.addEventListener('submit', handleBorrowingSubmit);
    el.borrowingCancelBtn.addEventListener('click', resetBorrowingForm);
    el.borrowingSearchInput.addEventListener('input', renderBorrowings);
    el.borrowingsTableBody.addEventListener('click', (evt) => {
      const btn = evt.target.closest('button[data-action]');
      if (!btn) return;
      const row = evt.target.closest('tr');
      const id = row.dataset.id;
      if (btn.dataset.action === 'edit') startEditBorrowing(id);
      else if (btn.dataset.action === 'delete') requestDeleteBorrowing(id);
    });
    el.borrowingsTableBody.addEventListener('dblclick', (evt) => {
      const row = evt.target.closest('tr');
      if (row) openBorrowingAmountUpdate(row.dataset.id);
    });

    // Net Worth
    el.nwSaveBtn.addEventListener('click', handleSaveNetWorth);

    // Goals
    el.goalForm.addEventListener('submit', handleGoalSubmit);
    el.goalCancelBtn.addEventListener('click', resetGoalForm);
    el.goalsGrid.addEventListener('click', (evt) => {
      const btn = evt.target.closest('button[data-goal-action]');
      if (!btn) return;
      const card = evt.target.closest('.goal-card');
      const id = card.dataset.id;
      const action = btn.dataset.goalAction;
      if (action === 'edit') startEditGoal(id);
      else if (action === 'delete') requestDeleteGoal(id);
      else if (action === 'progress') openGoalProgressUpdate(id);
    });

    // Emergency Fund
    el.efSaveBtn.addEventListener('click', handleSaveEmergencyFund);

    // Generic amount-update modal (receivables / borrowings / goal progress)
    el.amountUpdateCancelBtn.addEventListener('click', closeAmountUpdateModal);
    el.amountUpdateConfirmBtn.addEventListener('click', confirmAmountUpdate);
    el.amountUpdateModal.addEventListener('click', (evt) => {
      if (evt.target === el.amountUpdateModal) closeAmountUpdateModal();
    });
    el.amountUpdateInput.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter') { evt.preventDefault(); confirmAmountUpdate(); }
    });

    // Export / Import / Monthly report
    el.exportJsonBtn.addEventListener('click', exportAllDataJson);
    el.importJsonBtn.addEventListener('click', () => el.importJsonInput.click());
    el.importJsonInput.addEventListener('change', handleImportFileSelected);
    el.importConfirmCancelBtn.addEventListener('click', () => { el.importConfirmModal.hidden = true; pendingImportData = null; });
    el.importConfirmProceedBtn.addEventListener('click', confirmImport);
    el.importConfirmModal.addEventListener('click', (evt) => {
      if (evt.target === el.importConfirmModal) { el.importConfirmModal.hidden = true; pendingImportData = null; }
    });
    el.downloadMonthlyReportBtn.addEventListener('click', downloadMonthlyReport);

    // Year-end review year selector
    el.yearReviewSelector.addEventListener('change', renderYearReview);

    // Celebration / milestone modals
    el.celebrationCloseBtn.addEventListener('click', closeCelebrationModal);
    el.celebrationModal.addEventListener('click', (evt) => {
      if (evt.target === el.celebrationModal) closeCelebrationModal();
    });
    el.milestoneCloseBtn.addEventListener('click', closeMilestoneModal);
    el.milestoneModal.addEventListener('click', (evt) => {
      if (evt.target === el.milestoneModal) closeMilestoneModal();
    });

    // Escape key closes any open modal (extended to include all v3 modals and the v5 nav drawer)
    document.addEventListener('keydown', (evt) => {
      if (evt.key === 'Escape') {
        closeConfirmModal();
        el.addMonthModal.hidden = true;
        closeUpdateOutstandingModal();
        closeAmountUpdateModal();
        el.importConfirmModal.hidden = true;
        closeCelebrationModal();
        closeMilestoneModal();
        closeNavDrawer();
      }
    });
  }

  /* ------------------------------------------------------------------
     INIT
     ------------------------------------------------------------------ */
  function hideLoadingOverlay() {
    if (!el.loadingOverlay || el.loadingOverlay.hidden) return;
    el.loadingOverlay.classList.add('is-hidden');
    setTimeout(() => { el.loadingOverlay.hidden = true; }, 450);
  }

  function init() {
    // v5 safety net: no matter what happens below, the loading overlay
    // must disappear within 4s. A thrown error elsewhere in init() should
    // never leave the person staring at a spinner forever.
    const forceHideTimer = setTimeout(hideLoadingOverlay, 4000);

    try {
      applyTheme();
      wireEvents();

      // v5: footer copyright year
      if (el.footerYear) el.footerYear.textContent = new Date().getFullYear();

      // Default date inputs to today for convenience
      const todayIso = new Date().toISOString().slice(0, 10);
      el.incomeDate.value = todayIso;
      el.expenseDate.value = todayIso;
      el.loanStartDate.value = todayIso;
      el.receivableDateGiven.value = todayIso;
      el.borrowingDateBorrowed.value = todayIso;

      // Restore the active view (finance or loans) — default to finance
      // We start with both views configured correctly via HTML (financeView
      // has is-active, loansView has hidden) so just need to force the
      // correct initial tab state for the loan view tabs without triggering
      // a full renderLoansView() unnecessarily on startup.
      switchLoanTab(state.activeLoanView || 'add');

      // Ensure month/addMonth controls are hidden if somehow loans view was
      // the last-used view (edge case after hot-reload during dev)
      const todayMonth = monthKey(new Date().getFullYear(), new Date().getMonth());
      if (!state.activeMonth || !state.months[state.activeMonth]) {
        state.activeMonth = todayMonth;
      }

      renderAll(); // renders the finance view (always the start view)

      // v3: restore whichever top-level view was open last, if it wasn't finance.
      // switchAppView() re-renders the target view and persists the choice,
      // so this is safe to call unconditionally after the finance render above.
      if (state.activeAppView && state.activeAppView !== 'finance') {
        switchAppView(state.activeAppView);
      }
    } catch (err) {
      console.error('Ledger: init() failed.', err);
    }

    // v5: everything is rendered (or init failed safely) — dismiss the
    // loading overlay. A short minimum-display floor avoids an unpleasant
    // flash on fast connections while still feeling instant.
    clearTimeout(forceHideTimer);
    const MIN_VISIBLE_MS = 300;
    setTimeout(hideLoadingOverlay, MIN_VISIBLE_MS);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
