/**
 * reconcile.js — Main Reconciliation Page
 *
 * GSTIN-level table with CGST/SGST/IGST split.
 * Each row expands to show invoice-level detail.
 * Status: Matched | Mismatch in Amounts | Not in Books | Not in 2B
 */

const ReconcilePage = (() => {
    let currentResults = null;
    let expandedGstins = new Set();
    let searchQuery = '';
    let filterStatus = '';
    let gstinCorrections = {};   // { wrongGstin: correctGstin } — applied before reconciliation

    // Previous Year 2B state
    let prevYear2BRecords     = [];   // flat list of parsed prev-year 2B invoice records
    let prevYear2BResults     = null; // { found: [...], notFound: [...] }
    let prevYear2BFileHeaders = [];
    let prevYear2BFileRows    = [];
    let prevYear2BMapping     = {};   // column mapping for Excel uploads
    let prevYear2BApplied     = false; // whether effect has been committed to GSTIN summary

    // ── Reconciliation Wizard ─────────────────────────────────────────────────
    // State for the wizard
    let wizardPeriodFrom = '';
    let wizardPeriodTo   = '';
    let wizardMode       = 'single';   // 'single' | 'range' | 'annual'
    let wizardStep       = 1;
    // Import state
    let wizardImport2BData    = [];  // IMPG/IMPGSEZ rows from 2B file
    let wizardImportBooksData = [];  // Import PR rows after mapping
    let wizardImportFileHeaders = [];
    let wizardImportFileRows    = [];
    let wizardImportMapping   = {};  // { boeNo: colName, igst: colName, ... }
    let importResults         = null;
    let importTagMap          = {};
    let activeReconTab        = 'b2b';

    // 2B mapping state (for Excel/CSV uploads) — one parsed result per sheet
    let wizard2BParsed         = { b2b: null, b2ba: null, cdnr: null, cdnra: null, impg: null, impgsez: null };
    let wizard2BSelectedSheets = {};   // { b2b: true, b2ba: false, ... }
    let wizard2BActiveTab      = 'b2b';

    // PR mapping state
    let wizardPRFileHeaders = [];
    let wizardPRFileRows    = [];

    function showWizard(container, companyId) {
        wizardPeriodFrom      = '';
        wizardPeriodTo        = '';
        wizardMode            = 'single';
        wizardStep            = 1;
        wizardImport2BData    = [];
        wizardImportBooksData = [];
        wizardImportFileHeaders = [];
        wizardImportFileRows    = [];
        wizardImportMapping   = {};
        importResults         = null;
        importTagMap          = {};
        activeReconTab        = 'b2b';
        wizard2BParsed         = { b2b: null, b2ba: null, cdnr: null, cdnra: null, impg: null, impgsez: null };
        wizard2BSelectedSheets = {};
        wizard2BActiveTab      = 'b2b';
        wizardPRFileHeaders   = [];
        wizardPRFileRows      = [];
        prevYear2BRecords     = [];
        prevYear2BResults     = null;
        prevYear2BFileHeaders = [];
        prevYear2BFileRows    = [];
        prevYear2BMapping     = {};
        prevYear2BApplied     = false;
        App.setPeriodBadge('');
        renderWizard(container, companyId);
        // Load prepared reconciliations in the background
        if (companyId) loadPreparedRecons(companyId);
    }

    async function loadPreparedRecons(companyId) {
        try {
            const el = document.getElementById('prepared-recons-body');
            if (!el) return;

            // Load history first; only fetch raw distinct periods if history is empty
            var histEntries = [], rawPeriods = [];
            try { histEntries = await GSTDb.history.getByCompany(companyId) || []; } catch(_) {}
            if (histEntries.length === 0) {
                try { rawPeriods = await GSTDb.getDistinctPeriods(companyId) || []; } catch(_) {}
            }

            // Deduplicate history: keep most recent per (mode + periodFrom + periodTo)
            var seen = {};
            var histUnique = [];
            histEntries.forEach(function(e) {
                var key = (e.mode || 'monthly') + '|' + (e.periodFrom || '') + '|' + (e.periodTo || '');
                if (!seen[key]) { seen[key] = true; histUnique.push(e); }
            });

            // Collect all individual months already covered by a history entry
            var coveredPeriods = new Set();
            histUnique.forEach(function(e) {
                if (!e.periodFrom || !e.periodTo) return;
                try {
                    expandPeriodRange(e.periodFrom, e.periodTo).forEach(function(p) { coveredPeriods.add(p); });
                } catch(_) { coveredPeriods.add(e.periodFrom); }
            });

            // Uncovered raw periods = data exists but no history entry (old reconciliations)
            var uncovered = rawPeriods.filter(function(p) { return !coveredPeriods.has(p); });

            var rows = [];

            // History entries — sorted most-recent first
            histUnique.sort(function(a, b) { return (b.savedAt || '').localeCompare(a.savedAt || ''); });
            histUnique.forEach(function(e) {
                var label = e.periodLabel || e.fyLabel || Fmt.displayPeriod(e.periodFrom || '');
                var modeBadge = e.mode === 'annual'
                    ? '<span class="badge badge-muted" style="font-size:0.7rem;margin-left:6px">Annual</span>'
                    : '';
                var from = encodeURIComponent(e.periodFrom || '');
                var to   = encodeURIComponent(e.periodTo   || '');
                var mode = encodeURIComponent(e.mode       || 'monthly');
                rows.push('<tr>' +
                    '<td style="font-weight:500">' + Fmt.escHtml(label) + modeBadge + '</td>' +
                    '<td style="color:var(--text-muted);font-size:0.8rem">' +
                        (e.summary && e.summary.total ? e.summary.total + ' invoices' : '') +
                    '</td>' +
                    '<td style="text-align:right">' +
                        '<button class="btn btn-primary btn-sm" onclick="ReconcilePage.openPrepared(\'' +
                            companyId + '\',\'' + from + '\',\'' + to + '\',\'' + mode + '\')">' +
                            'Open' +
                        '</button>' +
                    '</td>' +
                '</tr>');
            });

            // Uncovered raw periods — sorted desc by YYYYMM
            uncovered.sort(function(a, b) {
                return toComparableYM(b).localeCompare(toComparableYM(a));
            });
            uncovered.forEach(function(p) {
                var from = encodeURIComponent(p);
                rows.push('<tr>' +
                    '<td style="font-weight:500">' + Fmt.displayPeriod(p) + '</td>' +
                    '<td style="color:var(--text-muted);font-size:0.8rem">data available</td>' +
                    '<td style="text-align:right">' +
                        '<button class="btn btn-primary btn-sm" onclick="ReconcilePage.openPrepared(\'' +
                            companyId + '\',\'' + from + '\',\'' + from + '\',\'monthly\')">' +
                            'Open' +
                        '</button>' +
                    '</td>' +
                '</tr>');
            });

            if (rows.length === 0) {
                el.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:20px;color:var(--text-muted)">No previous reconciliations found.</td></tr>';
                return;
            }
            el.innerHTML = rows.join('');
            document.getElementById('prepared-recons-section').classList.remove('hidden');
        } catch(e) { console.error('loadPreparedRecons:', e); }
    }

    function openPrepared(companyId, from, to, mode) {
        from = decodeURIComponent(from || '');
        to   = decodeURIComponent(to   || from);
        mode = decodeURIComponent(mode || 'monthly');
        wizardPeriodFrom = from;
        wizardPeriodTo   = to;
        wizardMode       = mode === 'annual' ? 'annual' : (from !== to ? 'range' : 'single');
        render(document.getElementById('page-content'), companyId, from, to, mode === 'annual' ? 'annual' : 'monthly');
    }

    function renderWizard(container, companyId) {
        const periodOpts = Fmt.getReturnPeriods()
            .map(p => `<option value="${p.value}">${p.label}</option>`).join('');
        const fyOpts = buildFyOpts();

        container.innerHTML = `
        <div style="max-width:680px;margin:40px auto;padding:0 16px">

            <!-- Prepared Reconciliations (hidden until loaded) -->
            <div id="prepared-recons-section" class="card mb-4 hidden">
                <div class="card-header" style="padding-bottom:8px">
                    <div class="card-title" style="font-size:0.95rem">Prepared Reconciliations</div>
                    <div class="card-subtitle">Previously uploaded periods — click Open to view</div>
                </div>
                <div class="table-container">
                    <table>
                        <thead><tr>
                            <th>Period</th>
                            <th></th>
                            <th style="text-align:right">Action</th>
                        </tr></thead>
                        <tbody id="prepared-recons-body">
                            <tr><td colspan="3" style="text-align:center;padding:20px;color:var(--text-muted)">
                                <div class="spinner" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:8px"></div>Loading…
                            </td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Step indicators -->
            <div class="steps mb-4" style="justify-content:center">
                <div class="step ${wizardStep >= 1 ? 'active' : ''}">
                    <div class="step-num">1</div><span>Select Period</span>
                </div>
                <div class="step-line"></div>
                <div class="step ${wizardStep >= 2 ? 'active' : ''}">
                    <div class="step-num">2</div><span>Upload GSTR 2B</span>
                </div>
                <div class="step-line"></div>
                <div class="step ${wizardStep >= 3 ? 'active' : ''}">
                    <div class="step-num">3</div><span>Upload Books (PR)</span>
                </div>
                <div class="step-line"></div>
                <div class="step ${wizardStep >= 4 ? 'active' : ''}">
                    <div class="step-num">4</div><span>Import PR</span>
                </div>
                <div class="step-line"></div>
                <div class="step ${wizardStep >= 5 ? 'active' : ''}">
                    <div class="step-num">5</div><span>Reconcile</span>
                </div>
            </div>

            <!-- Step 1: Period Selection -->
            <div id="wiz-step-1" class="card ${wizardStep !== 1 ? 'hidden' : ''}">
                <div class="card-header">
                    <div class="card-title">Select Reconciliation Period</div>
                    <div class="card-subtitle">Choose the period you want to reconcile</div>
                </div>

                <!-- Period type tabs -->
                <div class="mode-toggle mb-4" style="width:fit-content">
                    <button class="mode-btn ${wizardMode==='single'?'active':''}"
                        onclick="ReconcilePage.setWizardMode('single', '${companyId}')">Single Month</button>
                    <button class="mode-btn ${wizardMode==='range'?'active':''}"
                        onclick="ReconcilePage.setWizardMode('range', '${companyId}')">Month Range</button>
                    <button class="mode-btn ${wizardMode==='annual'?'active':''}"
                        onclick="ReconcilePage.setWizardMode('annual', '${companyId}')">Financial Year</button>
                </div>

                <!-- Single month -->
                <div id="wiz-single" class="${wizardMode!=='single'?'hidden':''}">
                    <div class="form-group" style="max-width:260px">
                        <label class="form-label">Month</label>
                        <select class="form-select" id="wiz-month">
                            <option value="">— Select Month —</option>
                            ${periodOpts}
                        </select>
                    </div>
                </div>

                <!-- Month range -->
                <div id="wiz-range" class="${wizardMode!=='range'?'hidden':''}">
                    <div class="form-row">
                        <div class="form-group">
                            <label class="form-label">From Month</label>
                            <select class="form-select" id="wiz-from">
                                <option value="">— Select —</option>
                                ${periodOpts}
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">To Month</label>
                            <select class="form-select" id="wiz-to">
                                <option value="">— Select —</option>
                                ${periodOpts}
                            </select>
                        </div>
                    </div>
                </div>

                <!-- Financial Year -->
                <div id="wiz-annual" class="${wizardMode!=='annual'?'hidden':''}">
                    <div class="form-group" style="max-width:260px">
                        <label class="form-label">Financial Year</label>
                        <select class="form-select" id="wiz-fy">
                            <option value="">— Select FY —</option>
                            ${fyOpts}
                        </select>
                    </div>
                </div>

                <div id="wiz-period-preview" style="margin-top:16px;font-size:0.85rem;color:var(--accent);font-weight:500;min-height:20px"></div>

                <div class="flex gap-sm mt-4">
                    <button class="btn btn-primary" onclick="ReconcilePage.wizardNext1('${companyId}')">
                        Next: Upload GSTR 2B →
                    </button>
                </div>
            </div>

            <!-- Step 2: Upload GSTR 2B -->
            <div id="wiz-step-2" class="card ${wizardStep !== 2 ? 'hidden' : ''}">
                <div class="card-header">
                    <div class="card-title">Upload GSTR 2B</div>
                    <div class="card-subtitle" id="wiz-2b-subtitle">For the selected period</div>
                </div>
                <div id="wiz-2b-existing" class="mb-3"></div>

                <!-- State A: Drop zone -->
                <div class="drop-zone" id="wiz-dz-2b">
                    <input type="file" id="wiz-fi-2b" accept=".json,.xlsx,.xls,.csv" style="display:none">
                    <div class="drop-zone-icon">
                        <svg width="40" height="40" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M8 32v6a4 4 0 004 4h24a4 4 0 004-4v-6M24 6v24M16 14l8-8 8 8"/>
                        </svg>
                    </div>
                    <div class="drop-zone-text">Drop GSTR 2B file here</div>
                    <div class="drop-zone-hint">JSON (GST Portal) · Excel · CSV</div>
                    <button class="btn btn-secondary mt-2" onclick="document.getElementById('wiz-fi-2b').click()">Browse File</button>
                </div>

                <!-- State B: Sheet selection checklist (populated by JS after file load) -->
                <div id="wiz-2b-sheet-select" class="hidden" style="margin-top:14px"></div>

                <!-- State C: Column mapping tabs (populated by JS after sheet selection confirmed) -->
                <div id="wiz-2b-mapping" class="hidden" style="margin-top:14px">
                    <div id="twob-tab-bar" class="recon-tabs" style="border-bottom:1px solid var(--border);padding-bottom:0;margin-bottom:14px"></div>
                    <div id="twob-tab-b2b"    class="hidden"></div>
                    <div id="twob-tab-b2ba"   class="hidden"></div>
                    <div id="twob-tab-cdnr"   class="hidden"></div>
                    <div id="twob-tab-cdnra"  class="hidden"></div>
                    <div id="twob-tab-impg"   class="hidden"></div>
                    <div id="twob-tab-impgsez" class="hidden"></div>
                    <div class="flex gap-sm mt-3" style="align-items:center">
                        <button class="btn btn-primary" id="wiz-2b-import" onclick="ReconcilePage.apply2BMapping('${companyId}')">
                            Import Selected Sheets
                        </button>
                        <button class="btn btn-secondary" onclick="ReconcilePage.reset2BToSheetSelect()">
                            ← Back to Sheet Selection
                        </button>
                    </div>
                </div>

                <div id="wiz-2b-status" style="margin-top:12px;font-size:0.85rem"></div>
                <div class="flex gap-sm mt-4">
                    <button class="btn btn-secondary" onclick="ReconcilePage.wizardBack(1,'${companyId}')">← Back</button>
                    <button class="btn btn-primary" id="wiz-2b-next" onclick="ReconcilePage.wizardNext2('${companyId}')">
                        Next: Upload Books →
                    </button>
                </div>
            </div>

            <!-- Step 3: Upload Books (PR) -->
            <div id="wiz-step-3" class="card ${wizardStep !== 3 ? 'hidden' : ''}">
                <div class="card-header">
                    <div class="card-title">Upload Books (Purchase Register)</div>
                    <div class="card-subtitle" id="wiz-pr-subtitle">For the selected period</div>
                </div>
                <div id="wiz-pr-existing" class="mb-3"></div>
                <div class="drop-zone" id="wiz-dz-pr">
                    <input type="file" id="wiz-fi-pr" accept=".xlsx,.xls,.csv" style="display:none">
                    <div class="drop-zone-icon">
                        <svg width="40" height="40" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M9 12l8-8h22a4 4 0 014 4v36a4 4 0 01-4 4H13a4 4 0 01-4-4V12zM9 12h12V4"/>
                            <path d="M20 28l4 4 8-8"/>
                        </svg>
                    </div>
                    <div class="drop-zone-text">Drop Purchase Register file here</div>
                    <div class="drop-zone-hint">Excel · CSV</div>
                    <button class="btn btn-secondary mt-2" onclick="document.getElementById('wiz-fi-pr').click()">Browse File</button>
                </div>
                <!-- Column mapping (shown after file load) -->
                <div id="wiz-pr-mapping" class="hidden mb-3" style="margin-top:14px">
                    <div style="font-size:0.85rem;font-weight:600;margin-bottom:10px">Map columns from your file to Books (PR) fields:</div>
                    <div class="import-mapping-grid" id="pr-mapping-selects"></div>
                    <button class="btn btn-primary mt-3" id="wiz-pr-import" onclick="ReconcilePage.applyPRMapping('${companyId}')">
                        Import Books
                    </button>
                </div>
                <div id="wiz-pr-status" style="margin-top:12px;font-size:0.85rem"></div>
                <div class="flex gap-sm mt-4">
                    <button class="btn btn-secondary" onclick="ReconcilePage.wizardBack(2,'${companyId}')">← Back</button>
                    <button class="btn btn-primary" id="wiz-pr-next" onclick="ReconcilePage.wizardNext3('${companyId}')">
                        Next: Import PR →
                    </button>
                </div>
            </div>

            <!-- Step 4: Upload Import Purchase Register (Optional) -->
            <div id="wiz-step-4" class="card ${wizardStep !== 4 ? 'hidden' : ''}">
                <div class="card-header">
                    <div class="card-title">
                        Upload Import Purchase Register
                        <span class="badge badge-muted" style="margin-left:8px;font-size:0.72rem">Optional</span>
                    </div>
                    <div class="card-subtitle">
                        BOE-based reconciliation for Import of Goods (IMPG / IMPGSEZ)
                        ${wizardImport2BData.length > 0
                            ? `<span style="color:#22c55e;margin-left:8px">✓ ${wizardImport2BData.length} IMPG records found in your 2B file</span>`
                            : '<span style="color:var(--text-muted);margin-left:8px">No IMPG data detected in your 2B file</span>'}
                    </div>
                </div>
                <div id="wiz-impb-existing" class="mb-3"></div>

                <!-- Column mapping (shown after file upload) -->
                <div id="wiz-impb-mapping" class="hidden mb-3">
                    <div style="font-size:0.85rem;font-weight:600;margin-bottom:10px">Map columns from your file to Import fields:</div>
                    <div class="import-mapping-grid" id="impb-mapping-selects"></div>
                    <button class="btn btn-primary mt-3" id="wiz-impb-import" onclick="ReconcilePage.applyImportMapping('${companyId}')">
                        Import Records
                    </button>
                </div>

                <div class="drop-zone" id="wiz-dz-impb">
                    <input type="file" id="wiz-fi-impb" accept=".xlsx,.xls,.csv" style="display:none">
                    <div class="drop-zone-icon">
                        <svg width="40" height="40" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M4 26l10-10 8 8 12-16 10 8"/>
                            <rect x="4" y="4" width="40" height="40" rx="4"/>
                        </svg>
                    </div>
                    <div class="drop-zone-text">Drop Import Purchase Register here</div>
                    <div class="drop-zone-hint">Excel · CSV — must have BOE Number and IGST columns</div>
                    <button class="btn btn-secondary mt-2" onclick="document.getElementById('wiz-fi-impb').click()">Browse File</button>
                </div>
                <div id="wiz-impb-status" style="margin-top:12px;font-size:0.85rem"></div>
                <div class="flex gap-sm mt-4" style="align-items:center">
                    <button class="btn btn-secondary" onclick="ReconcilePage.wizardBack(3,'${companyId}')">← Back</button>
                    <button class="btn btn-primary" onclick="ReconcilePage.wizardNext4('${companyId}')">
                        Run Reconciliation →
                    </button>
                    <span style="font-size:0.8rem;color:var(--text-muted);margin-left:4px">
                        (skip this step if no import purchases)
                    </span>
                </div>
            </div>

        </div>`;

        setupWizardPeriodLive();
        // Setup upload handlers AFTER DOM renders — one call only per step
        setTimeout(function() {
            if (wizardStep === 2) setupWizardUpload2B(companyId);
            if (wizardStep === 3) setupWizardUploadPR(companyId);
            if (wizardStep === 4) setupWizardUploadImportPR(companyId);
        }, 0);
    }

    function buildFyOpts() {
        const cur = new Date().getFullYear();
        const opts = [];
        for (let y = cur + 1; y >= 2019; y--) {
            const from  = '04' + y;
            const to    = '03' + (y + 1);
            opts.push(`<option value="${from}|${to}">FY ${y}-${String(y+1).slice(-2)}</option>`);
        }
        return opts.join('');
    }

    function setupWizardPeriodLive() {
        // Update preview label as user changes selects
        ['wiz-month','wiz-from','wiz-to','wiz-fy'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', updateWizardPeriodPreview);
        });
    }

    function updateWizardPeriodPreview() {
        const el = document.getElementById('wiz-period-preview');
        if (!el) return;
        const { from, to, label } = getWizardPeriod();
        el.textContent = label ? `Selected: ${label}` : '';
    }

    function getWizardPeriod() {
        if (wizardMode === 'single') {
            const m = document.getElementById('wiz-month')?.value || '';
            return { from: m, to: m, label: m ? Fmt.displayPeriod(m) : '' };
        }
        if (wizardMode === 'range') {
            const from = document.getElementById('wiz-from')?.value || '';
            const to   = document.getElementById('wiz-to')?.value   || '';
            const label = from && to
                ? (from === to ? Fmt.displayPeriod(from) : `${Fmt.displayPeriod(from)} – ${Fmt.displayPeriod(to)}`)
                : from ? Fmt.displayPeriod(from) : '';
            return { from, to, label };
        }
        if (wizardMode === 'annual') {
            const val = document.getElementById('wiz-fy')?.value || '';
            if (!val) return { from: '', to: '', label: '' };
            const [from, to] = val.split('|');
            const fyText = document.getElementById('wiz-fy')?.options[document.getElementById('wiz-fy').selectedIndex]?.text || '';
            return { from, to, label: fyText };
        }
        return { from: '', to: '', label: '' };
    }

    // Collect all MMYYYY periods in [from..to] range
    function expandPeriodRange(from, to) {
        const periods = [];
        let mm   = parseInt(from.slice(0, 2), 10);
        let yyyy = parseInt(from.slice(2), 10);
        const toMm   = parseInt(to.slice(0, 2), 10);
        const toYyyy = parseInt(to.slice(2), 10);
        for (let i = 0; i < 36; i++) {
            periods.push(String(mm).padStart(2, '0') + yyyy);
            if (mm === toMm && yyyy === toYyyy) break;
            mm++;
            if (mm > 12) { mm = 1; yyyy++; }
        }
        return periods;
    }

    function setWizardMode(mode, companyId) {
        wizardMode = mode;
        renderWizard(document.getElementById('page-content'), companyId);
    }

    // Convert MMYYYY → YYYYMM for correct chronological string comparison
    function toComparableYM(mmyyyy) {
        return mmyyyy.slice(2) + mmyyyy.slice(0, 2); // e.g. 042025 → 202504
    }

    function wizardNext1(companyId) {
        const { from, to, label } = getWizardPeriod();
        if (!from) { App.toast('Please select a period', 'warning'); return; }
        if (wizardMode === 'range' && !to) { App.toast('Please select a To month', 'warning'); return; }
        if (wizardMode === 'range' && toComparableYM(from) > toComparableYM(to)) {
            App.toast('From month must be before To month', 'warning'); return;
        }
        wizardPeriodFrom = from;
        wizardPeriodTo   = to;
        wizardStep = 2;
        renderWizard(document.getElementById('page-content'), companyId);
    }

    function wizardBack(toStep, companyId) {
        wizardStep = toStep;
        renderWizard(document.getElementById('page-content'), companyId);
    }

    function wizardNext2(companyId) {
        wizardStep = 3;
        renderWizard(document.getElementById('page-content'), companyId);
    }

    function wizardNext3(companyId) {
        wizardStep = 4;
        renderWizard(document.getElementById('page-content'), companyId);
    }

    async function wizardNext4(companyId) {
        const mode = wizardMode === 'annual' ? 'annual' : 'monthly';
        render(document.getElementById('page-content'), companyId, wizardPeriodFrom, wizardPeriodTo, mode, true);
    }

    // ── Wizard Upload: GSTR 2B ────────────────────────────────────────────────

    // Reads a GSTR-2B Excel file and extracts all relevant sheets independently.
    // Handles: B2B, B2BA (amended), CDNR, CDNRA (amended), IMPG, IMPGSEZ.
    // Each sheet gets portal-aware header-row detection and unit-annotation stripping.
    // Returns { b2b, b2ba, cdnr, cdnra, impg, impgsez } — null for missing/empty sheets.
    async function read2BAllSheets(file) {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array', cellDates: true });

        function extractSheet(namePatterns) {
            var sheetName = null;
            for (var pi = 0; pi < namePatterns.length; pi++) {
                sheetName = wb.SheetNames.find(function(n) {
                    return namePatterns[pi].test(n.trim());
                });
                if (sheetName) break;
            }
            if (!sheetName) return null;

            var ws = wb.Sheets[sheetName];
            var rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
            if (rawRows.length === 0) return null;

            // Find the real header row — portal exports have title rows above actual column headers
            var headerRowIdx = 0;
            var keywords = ['gstin', 'invoice', 'note', 'boe', 'bill', 'entry', 'number', 'date', 'tax'];
            for (var i = 0; i < Math.min(rawRows.length, 15); i++) {
                var rowStr = rawRows[i].join('|').toLowerCase();
                if (keywords.some(function(kw) { return rowStr.includes(kw); })) {
                    headerRowIdx = i;
                    break;
                }
            }

            // Strip unit annotations like "(₹)", "(%)" from header names
            var headers = rawRows[headerRowIdx].map(function(h) {
                return String(h || '').trim().replace(/\s*\(.*?\)/g, '').trim();
            }).filter(function(h) { return h; });

            if (headers.length === 0) return null;

            var rows = rawRows.slice(headerRowIdx + 1).map(function(row) {
                var obj = {};
                headers.forEach(function(h, idx) {
                    var val = row[idx];
                    if (val instanceof Date) val = val.toISOString().split('T')[0];
                    obj[h] = (val !== undefined && val !== null) ? val : '';
                });
                return obj;
            }).filter(function(r) {
                return Object.values(r).some(function(v) { return String(v).trim(); });
            });

            if (rows.length === 0) return null;
            return { headers: headers, rows: rows, sheetName: sheetName };
        }

        // Log actual sheet names for debugging when running in dev
        if (window.__debug2B) console.log('[2B sheets]', wb.SheetNames);

        // Patterns: exact match first, then partial — portal sheets may have spaces,
        // prefixes like "sec_4A_B2B", or suffixes like "(4A)"
        // IMPGSEZ must be matched before IMPG so the IMPG pattern doesn't capture it first
        var impgsez= extractSheet([/^impgsez$/i, /\bimpgsez\b/i, /sez.*import/i, /impgsez/i]);
        var b2b    = extractSheet([/^b2b$/i,    /\bb2b\b/i,    /sec.*b2b/i]);
        var b2ba   = extractSheet([/^b2ba$/i,   /\bb2ba\b/i,   /sec.*b2ba/i]);
        var cdnr   = extractSheet([/^cdnr$/i,   /\bcdnr\b/i,   /sec.*cdnr/i,  /credit.*debit/i, /cdnr/i]);
        var cdnra  = extractSheet([/^cdnra$/i,  /\bcdnra\b/i,  /sec.*cdnra/i, /cdnra/i]);
        var impg   = extractSheet([/^impg$/i,   /\bimpg\b/i,   /import.*goods/i, /impg/i]);

        // Fallback for CSV or single-sheet workbooks with no recognisable sheet name
        if (!b2b && !b2ba && !cdnr && !cdnra && !impg && !impgsez && wb.SheetNames.length === 1) {
            b2b = extractSheet([/.*/]);
        }

        return { b2b: b2b, b2ba: b2ba, cdnr: cdnr, cdnra: cdnra, impg: impg, impgsez: impgsez, _sheetNames: wb.SheetNames };
    }

    async function setupWizardUpload2B(companyId) {
        const subtitle = document.getElementById('wiz-2b-subtitle');
        const existing = document.getElementById('wiz-2b-existing');
        const periodLabel = getPeriodLabel();
        if (subtitle) subtitle.textContent = `Period: ${periodLabel}`;

        // Show existing record count
        if (existing) {
            const all = await GSTDb.gstr2b.getByCompany(companyId);
            const inRange = all.filter(r => inPeriod(r.returnPeriod));
            if (inRange.length > 0) {
                existing.innerHTML = `<div style="background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);border-radius:6px;padding:10px 14px;font-size:0.85rem;color:#22c55e">
                    ✓ ${inRange.length.toLocaleString()} GSTR 2B records already uploaded for ${periodLabel}.
                    You can upload a new file to replace, or click <strong>Next</strong> to continue.
                </div>`;
            } else {
                existing.innerHTML = `<div style="font-size:0.83rem;color:var(--text-muted);margin-bottom:4px">No 2B data found for ${periodLabel} yet.</div>`;
            }
        }

        // File input
        const dz = document.getElementById('wiz-dz-2b');
        const fi = document.getElementById('wiz-fi-2b');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => { if (fi.files[0]) handleWizardFile2B(fi.files[0], companyId); });
        dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', e => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) handleWizardFile2B(e.dataTransfer.files[0], companyId);
        });
    }

    async function handleWizardFile2B(file, companyId) {
        const statusEl = document.getElementById('wiz-2b-status');
        const nextBtn  = document.getElementById('wiz-2b-next');
        if (statusEl) statusEl.innerHTML = '<span style="color:var(--text-muted)">Parsing file…</span>';
        if (nextBtn) nextBtn.disabled = true;

        const ext = file.name.split('.').pop().toLowerCase();

        try {
            // JSON: parse directly via GSTParser (portal format, no mapping needed)
            if (ext === 'json') {
                const parsed = await GSTParser.parse2B(file);
                const records = parsed.records || [];
                if (records.length === 0) throw new Error('No valid records found');
                // Separate IMPG/IMPGSEZ from domestic records
                const impgRecs = records.filter(r => r.invoiceType === 'IMPG' || r.invoiceType === 'IMPGSEZ');
                const domRecs  = records.filter(r => r.invoiceType !== 'IMPG' && r.invoiceType !== 'IMPGSEZ');
                wizardImport2BData = impgRecs;
                await save2BRecords(companyId, domRecs, impgRecs);
                // Count by type for display
                const b2bCnt  = domRecs.filter(r => r.invoiceType === 'B2B').length;
                const cdnrCnt = domRecs.filter(r => r.invoiceType === 'Credit Note' || r.invoiceType === 'Debit Note').length;
                const impgCnt = impgRecs.length;
                const parts = [];
                if (b2bCnt)  parts.push(b2bCnt + ' B2B');
                if (cdnrCnt) parts.push(cdnrCnt + ' CDNR');
                if (impgCnt) parts.push(impgCnt + ' IMPG');
                const summary = parts.join(', ') || records.length + ' records';
                if (statusEl) statusEl.innerHTML = `<span style="color:#22c55e">✓ Imported: ${summary}</span>`;
                if (nextBtn) nextBtn.disabled = false;
                App.toast(`GSTR 2B imported: ${summary}`, 'success');
                return;
            }

            // Excel/CSV: extract all sheets, then show the sheet selection checklist
            const parsed = await read2BAllSheets(file);
            wizard2BParsed = parsed;

            var anyFound = parsed.b2b || parsed.b2ba || parsed.cdnr || parsed.cdnra || parsed.impg || parsed.impgsez;
            if (!anyFound) throw new Error('No recognisable GSTR-2B sheets found. Sheet names in file: ' + (parsed._sheetNames || []).join(', '));
            wizard2BParsed._sheetNames = parsed._sheetNames;

            show2BSheetSelector(file.name);
            document.getElementById('wiz-dz-2b').classList.add('hidden');
            if (statusEl) statusEl.innerHTML = '';
            if (nextBtn) nextBtn.disabled = true;

        } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#ef4444">✗ ${Fmt.escHtml(err.message)}</span>`;
            if (nextBtn) nextBtn.disabled = false;
            App.toast(`2B import failed: ${err.message}`, 'error');
        }
    }

    async function save2BRecords(companyId, records, impgRecords) {
        const periods = expandPeriodRange(wizardPeriodFrom, wizardPeriodTo);
        let imported = 0;
        if (periods.length === 1) {
            await GSTDb.gstr2b.deleteByPeriod(companyId, periods[0]);
            imported = await GSTDb.gstr2b.addRecords(companyId, periods[0], records);
        } else {
            const grouped = {};
            for (const r of records) {
                const p = r.returnPeriod && periods.includes(r.returnPeriod)
                    ? r.returnPeriod : periods[0];
                if (!grouped[p]) grouped[p] = [];
                grouped[p].push(r);
            }
            for (const p of Object.keys(grouped)) {
                await GSTDb.gstr2b.deleteByPeriod(companyId, p);
                imported += await GSTDb.gstr2b.addRecords(companyId, p, grouped[p]);
            }
        }
        // Save IMPG records tagged so they can be filtered separately
        if (impgRecords.length > 0) {
            if (periods.length === 1) {
                await GSTDb.gstr2b.addRecords(companyId, periods[0], impgRecords);
            } else {
                for (const p of periods) {
                    await GSTDb.gstr2b.addRecords(companyId, p, impgRecords);
                }
            }
        }
        return imported;
    }

    // ── Sheet selector helpers ────────────────────────────────────────────────

    // Sheet metadata: id, label, description, pipeline badge, field spec
    var SHEET_DEFS = [
        { id: 'b2b',    label: 'B2B',    desc: 'Regular B2B invoices',          pipeline: 'Regular',  pipelineClass: 'badge-matched'   },
        { id: 'b2ba',   label: 'B2BA',   desc: 'Amended B2B invoices',           pipeline: 'Regular',  pipelineClass: 'badge-matched'   },
        { id: 'cdnr',   label: 'CDNR',   desc: 'Credit & Debit notes',           pipeline: 'Regular',  pipelineClass: 'badge-matched'   },
        { id: 'cdnra',  label: 'CDNRA',  desc: 'Amended Credit & Debit notes',   pipeline: 'Regular',  pipelineClass: 'badge-matched'   },
        { id: 'impg',   label: 'IMPG',   desc: 'Import of Goods (BOE)',          pipeline: 'Import',   pipelineClass: 'badge-not-in-2b' },
        { id: 'impgsez','label': 'IMPGSEZ', desc: 'Import from SEZ',             pipeline: 'Import',   pipelineClass: 'badge-not-in-2b' },
    ];

    function show2BSheetSelector(fileName) {
        var selDiv = document.getElementById('wiz-2b-sheet-select');
        if (!selDiv) return;

        // Default selection: all detected non-empty sheets
        wizard2BSelectedSheets = {};
        SHEET_DEFS.forEach(function(def) {
            wizard2BSelectedSheets[def.id] = !!(wizard2BParsed[def.id]);
        });

        var allSheetNames = wizard2BParsed._sheetNames || [];
        var sheetOpts = '<option value="">— skip —</option>' +
            allSheetNames.map(function(n) { return '<option value="' + Fmt.escHtml(n) + '">' + Fmt.escHtml(n) + '</option>'; }).join('');

        var rows = SHEET_DEFS.map(function(def) {
            var parsed = wizard2BParsed[def.id];
            var count  = parsed ? parsed.rows.length : 0;
            var empty  = !parsed;
            var checked = wizard2BSelectedSheets[def.id] ? 'checked' : '';
            var disabled = empty ? 'disabled' : '';
            var opacity  = empty ? 'opacity:0.4;' : '';
            // For "not found" sheets, show a dropdown so user can manually assign a sheet
            var manualPicker = empty && allSheetNames.length > 0
                ? ' <select class="form-select form-select-sm" style="display:inline-block;width:auto;font-size:0.75rem;margin-left:6px" ' +
                  'onchange="ReconcilePage.manualAssign2BSheet(\'' + def.id + '\', this.value)">' +
                  sheetOpts + '</select>'
                : '';
            return '<label class="sheet-check-row" style="' + opacity + 'align-items:center">' +
                '<input type="checkbox" id="2b-sel-' + def.id + '" ' + checked + ' ' + disabled +
                ' onchange="ReconcilePage.toggle2BSheet(\'' + def.id + '\', this.checked)">' +
                '<span class="sheet-check-info">' +
                    '<span class="sheet-check-name">' + def.label + '</span>' +
                    '<span class="sheet-check-desc">' + def.desc + '</span>' +
                '</span>' +
                '<span class="badge ' + def.pipelineClass + '" style="font-size:0.7rem;padding:2px 7px">' + def.pipeline + '</span>' +
                '<span class="tab-count' + (empty ? ' tab-count-muted' : '') + '">' +
                    (empty ? 'not found' + manualPicker : count + ' rows') +
                '</span>' +
            '</label>';
        }).join('');

        selDiv.innerHTML =
            '<div style="font-size:0.85rem;font-weight:600;margin-bottom:12px">Sheets detected in <em>' + Fmt.escHtml(fileName) + '</em> — select which to import:</div>' +
            '<div class="sheet-checklist">' + rows + '</div>' +
            '<div class="flex gap-sm mt-3">' +
                '<button class="btn btn-primary" onclick="ReconcilePage.confirm2BSheetSelection()">Map Columns →</button>' +
                '<button class="btn btn-secondary" onclick="ReconcilePage.reset2BToDropZone()">Upload Different File</button>' +
            '</div>';

        selDiv.classList.remove('hidden');
    }

    function toggle2BSheet(id, checked) {
        wizard2BSelectedSheets[id] = checked;
    }

    async function manualAssign2BSheet(defId, sheetName) {
        if (!sheetName) {
            wizard2BParsed[defId] = null;
            wizard2BSelectedSheets[defId] = false;
            return;
        }
        // Re-read the workbook and extract the user-selected sheet for this def
        // wizard2BParsed._rawWb holds the workbook if we stored it, otherwise re-read
        try {
            var fi = document.getElementById('wiz-fi-2b');
            if (!fi || !fi.files[0]) { App.toast('File no longer available — please re-upload', 'warning'); return; }
            var data = await fi.files[0].arrayBuffer();
            var wb = XLSX.read(data, { type: 'array', cellDates: true });
            var ws = wb.Sheets[sheetName];
            if (!ws) { App.toast('Sheet not found: ' + sheetName, 'error'); return; }
            var rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
            // Find header row
            var headerRowIdx = 0;
            var keywords = ['gstin', 'invoice', 'note', 'boe', 'bill', 'entry', 'number', 'date', 'tax'];
            for (var i = 0; i < Math.min(rawRows.length, 15); i++) {
                if (keywords.some(function(kw) { return rawRows[i].join('|').toLowerCase().includes(kw); })) {
                    headerRowIdx = i; break;
                }
            }
            var headers = rawRows[headerRowIdx].map(function(h) {
                return String(h || '').trim().replace(/\s*\(.*?\)/g, '').trim();
            }).filter(function(h) { return h; });
            var rows = rawRows.slice(headerRowIdx + 1).map(function(row) {
                var obj = {};
                headers.forEach(function(h, idx) {
                    var val = row[idx];
                    if (val instanceof Date) val = val.toISOString().split('T')[0];
                    obj[h] = (val !== undefined && val !== null) ? val : '';
                });
                return obj;
            }).filter(function(r) { return Object.values(r).some(function(v) { return String(v).trim(); }); });
            if (rows.length === 0) { App.toast('Sheet "' + sheetName + '" appears to be empty', 'warning'); return; }
            wizard2BParsed[defId] = { headers: headers, rows: rows, sheetName: sheetName };
            wizard2BSelectedSheets[defId] = true;
            // Update the checkbox and count without full re-render
            var cb = document.getElementById('2b-sel-' + defId);
            if (cb) { cb.disabled = false; cb.checked = true; }
            App.toast('Assigned "' + sheetName + '" → ' + defId.toUpperCase() + ' (' + rows.length + ' rows)', 'success');
            // Re-render the selector to show the new count
            show2BSheetSelector(fi.files[0].name);
        } catch(e) {
            App.toast('Error reading sheet: ' + e.message, 'error');
        }
    }

    function reset2BToDropZone() {
        document.getElementById('wiz-dz-2b').classList.remove('hidden');
        document.getElementById('wiz-2b-sheet-select').classList.add('hidden');
        document.getElementById('wiz-2b-mapping').classList.add('hidden');
        var fi = document.getElementById('wiz-fi-2b');
        if (fi) fi.value = '';
        wizard2BParsed = { b2b: null, b2ba: null, cdnr: null, cdnra: null, impg: null, impgsez: null };
        wizard2BSelectedSheets = {};
    }

    function reset2BToSheetSelect() {
        document.getElementById('wiz-2b-mapping').classList.add('hidden');
        document.getElementById('wiz-2b-sheet-select').classList.remove('hidden');
    }

    function confirm2BSheetSelection() {
        var anySelected = SHEET_DEFS.some(function(def) { return wizard2BSelectedSheets[def.id]; });
        if (!anySelected) { App.toast('Please select at least one sheet to import', 'warning'); return; }

        // Build mapping tabs for selected sheets only
        var selectedDefs = SHEET_DEFS.filter(function(def) { return wizard2BSelectedSheets[def.id]; });
        wizard2BActiveTab = selectedDefs[0].id;

        document.getElementById('twob-tab-bar').innerHTML = selectedDefs.map(function(def) {
            var active = def.id === wizard2BActiveTab ? ' active' : '';
            var parsed = wizard2BParsed[def.id];
            var count  = parsed ? parsed.rows.length : 0;
            return '<button class="recon-tab' + active + '" id="twob-tabbtn-' + def.id + '"' +
                ' onclick="ReconcilePage.switch2BTab(\'' + def.id + '\')">' +
                def.label + ' <span class="tab-count">' + count + '</span>' +
            '</button>';
        }).join('');

        selectedDefs.forEach(function(def) {
            var panelEl = document.getElementById('twob-tab-' + def.id);
            if (!panelEl) return;
            var parsed = wizard2BParsed[def.id];
            if (!parsed) return;

            var notice = '';
            if (def.id === 'cdnr' || def.id === 'cdnra') {
                notice =
                    '<div style="background:rgba(251,191,36,0.1);border:1px solid rgba(251,191,36,0.3);border-radius:8px;padding:12px 14px;font-size:0.82rem;color:#d97706;margin-bottom:14px">' +
                    '<div style="font-weight:600;margin-bottom:8px">&#9432; How should tax amounts be applied?</div>' +
                    '<div style="display:flex;flex-direction:column;gap:6px">' +
                        '<label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer">' +
                            '<input type="radio" name="cdnr-sign-' + def.id + '" id="cdnr-sign-auto-' + def.id + '" value="auto" checked style="margin-top:2px">' +
                            '<span><strong>Auto-detect by Note Type column</strong> — Credit Notes are negated (reduce ITC), Debit Notes are positive (add ITC). Recommended.</span>' +
                        '</label>' +
                        '<label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer">' +
                            '<input type="radio" name="cdnr-sign-' + def.id + '" id="cdnr-sign-positive-' + def.id + '" value="positive" style="margin-top:2px">' +
                            '<span><strong>Keep all amounts positive</strong> — use if your file already has negative values for credit notes.</span>' +
                        '</label>' +
                        '<label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer">' +
                            '<input type="radio" name="cdnr-sign-' + def.id + '" id="cdnr-sign-negative-' + def.id + '" value="negative" style="margin-top:2px">' +
                            '<span><strong>Negate all amounts</strong> — treat every row as a credit note (reduces ITC).</span>' +
                        '</label>' +
                    '</div>' +
                    '</div>';
            } else if (def.id === 'impg' || def.id === 'impgsez') {
                notice = '<div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);border-radius:6px;padding:8px 12px;font-size:0.8rem;color:#3b82f6;margin-bottom:12px">' +
                    '&#9432; Routed exclusively to the Import Reconciliation engine — not matched against domestic B2B.' +
                    '</div>';
            }

            panelEl.innerHTML = notice + buildMappingGrid(parsed.headers, def.id, sheetFieldDefs(def.id));
        });

        // Hide all non-selected tab panels, show selected
        SHEET_DEFS.forEach(function(def) {
            var panel = document.getElementById('twob-tab-' + def.id);
            if (panel) panel.classList.add('hidden');
        });

        switch2BTab(wizard2BActiveTab);

        document.getElementById('wiz-2b-sheet-select').classList.add('hidden');
        document.getElementById('wiz-2b-mapping').classList.remove('hidden');
    }

    // Field specs for each sheet type (id is used as select element ID suffix)
    function sheetFieldDefs(sheetId) {
        if (sheetId === 'b2b' || sheetId === 'b2ba') {
            return [
                { id:'gstin', label:'Supplier GSTIN',  required:true,  patterns:[/gstin/i, /gst\s*no/i, /ctin/i, /supplier.*gstin/i] },
                { id:'name',  label:'Supplier Name',   required:false, patterns:[/trade.*legal/i, /supplier.*name/i, /trade.*name/i, /vendor.*name/i, /trdnm/i] },
                { id:'invno', label:'Invoice Number',  required:false, patterns:[/invoice.*num/i, /invoice.*no/i, /inv.*no/i, /bill.*no/i, /inum/i] },
                { id:'invdt', label:'Invoice Date',    required:false, patterns:[/invoice.*date/i, /inv.*date/i, /^date$/i] },
                { id:'type',  label:'Invoice Type',    required:false, patterns:[/invoice.*type/i, /supply.*type/i, /^type$/i] },
                { id:'tax',   label:'Taxable Value',   required:false, patterns:[/taxable.*val/i, /taxable.*amt/i, /txval/i, /^taxable$/i, /assessable/i] },
                { id:'igst',  label:'IGST',            required:false, patterns:[/^igst$/i, /integrated.*tax/i, /iamt/i] },
                { id:'cgst',  label:'CGST',            required:false, patterns:[/^cgst$/i, /central.*tax/i, /camt/i] },
                { id:'sgst',  label:'SGST/UTGST',      required:false, patterns:[/^sgst$/i, /state.*tax/i, /ut.*tax/i, /samt/i, /utgst/i] },
                { id:'cess',  label:'CESS',             required:false, patterns:[/^cess$/i, /csamt/i] },
                { id:'val',   label:'Invoice Value',   required:false, patterns:[/invoice.*val/i, /total.*val/i, /^amount$/i] },
            ];
        }
        if (sheetId === 'cdnr' || sheetId === 'cdnra') {
            return [
                { id:'gstin',   label:'Supplier GSTIN',              required:true,  patterns:[/gstin/i, /gst\s*no/i, /ctin/i] },
                { id:'name',    label:'Supplier Name',                required:false, patterns:[/trade.*legal/i, /supplier.*name/i, /trade.*name/i, /trdnm/i] },
                { id:'noteno',  label:'Note Number',                  required:false, patterns:[/note.*num/i, /note.*no/i, /nt.*num/i, /nt_num/i, /credit.*no/i, /debit.*no/i] },
                { id:'notedt',  label:'Note Date',                    required:false, patterns:[/note.*date/i, /nt.*date/i, /nt_dt/i, /^date$/i] },
                { id:'type',    label:'Note Type (C=Credit, D=Debit)',required:false, patterns:[/note.*type/i, /ntty/i, /^type$/i] },
                { id:'originv', label:'Original Invoice No (optional)',required:false, patterns:[/orig.*inv/i, /original.*inv/i] },
                { id:'tax',     label:'Taxable Value',                required:false, patterns:[/taxable.*val/i, /txval/i, /^taxable$/i] },
                { id:'igst',    label:'IGST',                         required:false, patterns:[/^igst$/i, /integrated/i, /iamt/i] },
                { id:'cgst',    label:'CGST',                         required:false, patterns:[/^cgst$/i, /central/i, /camt/i] },
                { id:'sgst',    label:'SGST/UTGST',                   required:false, patterns:[/^sgst$/i, /state/i, /ut.*tax/i, /samt/i, /utgst/i] },
                { id:'cess',    label:'CESS',                         required:false, patterns:[/^cess$/i, /csamt/i] },
            ];
        }
        if (sheetId === 'impg' || sheetId === 'impgsez') {
            var fields = [
                { id:'boe',  label:'BOE Number',                 required:true,  patterns:[/bill.*entry.*no/i, /boe.*no/i, /b\/e.*no/i, /entry.*no/i, /boe/i] },
                { id:'date', label:'BOE Date',                   required:false, patterns:[/bill.*entry.*date/i, /boe.*date/i, /b\/e.*date/i, /entry.*date/i, /date/i] },
                { id:'port', label:'Port Code',                  required:false, patterns:[/port.*code/i, /port/i] },
                { id:'tax',  label:'Taxable / Assessable Value', required:false, patterns:[/taxable/i, /assessable/i, /gross.*val/i] },
                { id:'igst', label:'IGST Amount',                required:true,  patterns:[/^igst$/i, /integrated/i, /iamt/i] },
                { id:'cess', label:'CESS',                       required:false, patterns:[/^cess$/i, /csamt/i] },
            ];
            if (sheetId === 'impgsez') {
                fields.unshift({ id:'sezgstin', label:'SEZ Supplier GSTIN', required:false, patterns:[/gstin/i, /sez.*gstin/i] });
            }
            return fields;
        }
        return [];
    }

    // Build a mapping grid HTML string.
    // Select element IDs are: '{sheetId}-col-{field.id}'
    function buildMappingGrid(hdrs, sheetId, fields) {
        var opts = hdrs.map(function(h) {
            return '<option value="' + Fmt.escHtml(h) + '">' + Fmt.escHtml(h) + '</option>';
        }).join('');
        var blank = '<option value="">— Not mapped —</option>';

        function selOpts(def) {
            if (!def) return blank + opts;
            return blank + opts.replace('value="' + Fmt.escHtml(def) + '"',
                'value="' + Fmt.escHtml(def) + '" selected');
        }
        function det(patterns) {
            return hdrs.find(function(h) {
                return patterns.some(function(p) { return p.test(h); });
            }) || '';
        }

        return fields.map(function(f) {
            var def = det(f.patterns);
            var elId = sheetId + '-col-' + f.id;
            return '<div class="import-mapping-row">' +
                '<label class="import-mapping-label" for="' + elId + '">' + f.label +
                (f.required ? ' <span style="color:#ef4444">*</span>' : '') + '</label>' +
                '<select class="form-select" id="' + elId + '">' + selOpts(def) + '</select>' +
            '</div>';
        }).join('');
    }

    function switch2BTab(tab) {
        wizard2BActiveTab = tab;
        ['b2b','b2ba','cdnr','cdnra','impg','impgsez'].forEach(function(t) {
            var panel = document.getElementById('twob-tab-' + t);
            var btn   = document.getElementById('twob-tabbtn-' + t);
            if (panel) panel.classList.toggle('hidden', t !== tab);
            if (btn)   btn.classList.toggle('active', t === tab);
        });
    }

    function colVal(id) {
        var el = document.getElementById(id);
        return el ? el.value : '';
    }

    async function apply2BMapping(companyId) {
        const statusEl  = document.getElementById('wiz-2b-status');
        const importBtn = document.getElementById('wiz-2b-import');
        const nextBtn   = document.getElementById('wiz-2b-next');

        if (importBtn) importBtn.disabled = true;
        if (statusEl)  statusEl.innerHTML = '<span style="color:var(--text-muted)">Importing…</span>';

        var parseN = function(v) { return parseFloat(String(v || '').replace(/,/g,'').replace(/[₹\s]/g,'')) || 0; };
        // Read select value by DOM ID: '{sheetId}-col-{fieldId}'
        var cv = function(sheetId, fieldId) { return colVal(sheetId + '-col-' + fieldId); };

        try {
            var totals = { b2b: 0, b2ba: 0, cdnr: 0, cdnra: 0, impg: 0, impgsez: 0 };
            var allImpgRecords = [];
            // Collect all domestic records (B2B/B2BA/CDNR/CDNRA) into one array;
            // delete existing records for this period ONCE, then insert once.
            var allDomesticRecs = [];

            // ── B2B (and B2BA — same structure, just different invoiceType label)
            for (var bsi = 0; bsi < ['b2b','b2ba'].length; bsi++) {
                var sid = ['b2b','b2ba'][bsi];
                if (!wizard2BSelectedSheets[sid] || !wizard2BParsed[sid]) continue;
                var gstinCol = cv(sid, 'gstin');
                if (!gstinCol) throw new Error('Please map Supplier GSTIN in the ' + sid.toUpperCase() + ' tab');
                var recs = wizard2BParsed[sid].rows.map(function(row) {
                    var typeRaw = String(row[cv(sid,'type')] || '').trim() || (sid === 'b2ba' ? 'B2BA' : 'B2B');
                    return {
                        supplierGstin: String(row[gstinCol] || '').toUpperCase().trim(),
                        supplierName:  String(row[cv(sid,'name')]  || ''),
                        invoiceNo:     String(row[cv(sid,'invno')] || '').trim(),
                        invoiceDate:   String(row[cv(sid,'invdt')] || ''),
                        invoiceType:   typeRaw,
                        taxableValue:  parseN(row[cv(sid,'tax')]),
                        igst:          parseN(row[cv(sid,'igst')]),
                        cgst:          parseN(row[cv(sid,'cgst')]),
                        sgst:          parseN(row[cv(sid,'sgst')]),
                        cess:          parseN(row[cv(sid,'cess')]),
                        invoiceValue:  parseN(row[cv(sid,'val')]),
                        itcAvailable:  'Yes',
                    };
                }).filter(function(r) { return r.supplierGstin && r.supplierGstin.length >= 10; });
                if (!recs.length) throw new Error('No valid records in ' + sid.toUpperCase() + ' — check GSTIN mapping');
                totals[sid] = recs.length;
                allDomesticRecs = allDomesticRecs.concat(recs);
            }

            // ── CDNR and CDNRA — credit/debit notes routed to domestic pipeline
            for (var csi = 0; csi < ['cdnr','cdnra'].length; csi++) {
                var csid = ['cdnr','cdnra'][csi];
                if (!wizard2BSelectedSheets[csid] || !wizard2BParsed[csid]) continue;
                var cgstinCol = cv(csid, 'gstin');
                // Read user's sign choice
                var signMode = 'auto';
                var signRadio = document.querySelector('input[name="cdnr-sign-' + csid + '"]:checked');
                if (signRadio) signMode = signRadio.value;
                var crecs = wizard2BParsed[csid].rows.map(function(row) {
                    var ntType = String(row[cv(csid,'type')] || '').trim().toUpperCase();
                    var isCredit = !ntType || ntType.charAt(0) !== 'D'; // default to Credit
                    var sign;
                    if (signMode === 'positive')      sign = 1;
                    else if (signMode === 'negative') sign = -1;
                    else sign = isCredit ? -1 : 1;  // auto
                    return {
                        supplierGstin: cgstinCol ? String(row[cgstinCol] || '').toUpperCase().trim() : '',
                        supplierName:  String(row[cv(csid,'name')]    || ''),
                        invoiceNo:     String(row[cv(csid,'noteno')]  || '').trim(),
                        invoiceDate:   String(row[cv(csid,'notedt')]  || ''),
                        invoiceType:   isCredit ? 'Credit Note' : 'Debit Note',
                        taxableValue:  sign * parseN(row[cv(csid,'tax')]),
                        igst:          sign * parseN(row[cv(csid,'igst')]),
                        cgst:          sign * parseN(row[cv(csid,'cgst')]),
                        sgst:          sign * parseN(row[cv(csid,'sgst')]),
                        cess:          sign * parseN(row[cv(csid,'cess')]),
                        invoiceValue:  0,
                        itcAvailable:  'Yes',
                    };
                }).filter(function(r) { return r.supplierGstin && r.supplierGstin.length >= 10; });
                totals[csid] = crecs.length;
                allDomesticRecs = allDomesticRecs.concat(crecs);
            }

            // ── IMPG and IMPGSEZ — routed to Import pipeline, stored in gstr2b
            for (var isi = 0; isi < ['impg','impgsez'].length; isi++) {
                var isid = ['impg','impgsez'][isi];
                if (!wizard2BSelectedSheets[isid] || !wizard2BParsed[isid]) continue;
                var boeCol = cv(isid, 'boe');
                if (!boeCol) throw new Error('Please map BOE Number in the ' + isid.toUpperCase() + ' tab');
                var irecs = wizard2BParsed[isid].rows.map(function(row) {
                    return {
                        boeNo:         String(row[boeCol] || '').trim(),
                        boeDate:       String(row[cv(isid,'date')] || ''),
                        portCode:      String(row[cv(isid,'port')] || '').trim(),
                        taxableValue:  parseN(row[cv(isid,'tax')]),
                        igst:          parseN(row[cv(isid,'igst')]),
                        cess:          parseN(row[cv(isid,'cess')]),
                        supplierGstin: isid === 'impgsez' ? String(row[cv(isid,'sezgstin')] || '').toUpperCase().trim() || 'IMPORT' : 'IMPORT',
                        invoiceNo:     String(row[boeCol] || '').trim(),
                        invoiceType:   isid.toUpperCase(),
                        sourceSheet:   isid.toUpperCase(),
                    };
                }).filter(function(r) { return r.boeNo && r.boeNo !== '0'; });
                totals[isid] = irecs.length;
                allImpgRecords = allImpgRecords.concat(irecs);
                allDomesticRecs = allDomesticRecs.concat(irecs);
            }

            // Delete from ALL periods in range (clears any previously duplicated data), then insert once
            const allPeriods = expandPeriodRange(wizardPeriodFrom, wizardPeriodTo);
            for (const p of allPeriods) {
                try { await GSTDb.gstr2b.deleteByPeriod(companyId, p); } catch(_) {}
            }
            if (allDomesticRecs.length > 0) {
                await GSTDb.gstr2b.addRecords(companyId, wizardPeriodFrom, allDomesticRecs);
            }

            // Expose IMPG records for step 4 display
            wizardImport2BData = allImpgRecords;

            // Build summary message
            var parts = [];
            if (totals.b2b)    parts.push(totals.b2b    + ' B2B');
            if (totals.b2ba)   parts.push(totals.b2ba   + ' B2BA');
            if (totals.cdnr)   parts.push(totals.cdnr   + ' CDNR');
            if (totals.cdnra)  parts.push(totals.cdnra  + ' CDNRA');
            if (totals.impg)   parts.push(totals.impg   + ' IMPG');
            if (totals.impgsez)parts.push(totals.impgsez+ ' IMPGSEZ');
            var summary = parts.length ? parts.join(', ') + ' records imported' : 'No records imported';

            if (statusEl) statusEl.innerHTML = '<span style="color:#22c55e">✓ ' + summary + '</span>';
            if (nextBtn)   nextBtn.disabled = false;
            if (importBtn) importBtn.disabled = false;
            App.toast('GSTR 2B: ' + summary, 'success');

        } catch (err) {
            if (statusEl) statusEl.innerHTML = '<span style="color:#ef4444">✗ ' + Fmt.escHtml(err.message) + '</span>';
            if (importBtn) importBtn.disabled = false;
            App.toast('2B import failed: ' + err.message, 'error');
        }
    }

    // ── Wizard Upload: Books (PR) ─────────────────────────────────────────────

    async function setupWizardUploadPR(companyId) {
        const subtitle = document.getElementById('wiz-pr-subtitle');
        const existing = document.getElementById('wiz-pr-existing');
        const periodLabel = getPeriodLabel();
        if (subtitle) subtitle.textContent = `Period: ${periodLabel}`;

        if (existing) {
            const all = await GSTDb.pr.getByCompany(companyId);
            const inRange = all.filter(r => inPeriod(r.period));
            if (inRange.length > 0) {
                existing.innerHTML = `<div style="background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);border-radius:6px;padding:10px 14px;font-size:0.85rem;color:#22c55e">
                    ✓ ${inRange.length.toLocaleString()} Books records already uploaded for ${periodLabel}.
                    You can upload a new file to replace, or click <strong>Run Reconciliation</strong>.
                </div>`;
            } else {
                existing.innerHTML = `<div style="font-size:0.83rem;color:var(--text-muted);margin-bottom:4px">No Books data found for ${periodLabel} yet.</div>`;
            }
        }

        const dz = document.getElementById('wiz-dz-pr');
        const fi = document.getElementById('wiz-fi-pr');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => { if (fi.files[0]) handleWizardFilePR(fi.files[0], companyId); });
        dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', e => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) handleWizardFilePR(e.dataTransfer.files[0], companyId);
        });
    }

    async function handleWizardFilePR(file, companyId) {
        const statusEl = document.getElementById('wiz-pr-status');
        const nextBtn  = document.getElementById('wiz-pr-next');
        if (statusEl) statusEl.innerHTML = '<span style="color:var(--text-muted)">Reading file…</span>';
        if (nextBtn) nextBtn.disabled = true;

        try {
            const result = await ExcelUtil.readFile(file);
            wizardPRFileHeaders = result.headers || [];
            wizardPRFileRows    = result.rows    || [];

            if (wizardPRFileRows.length === 0) throw new Error('No data rows found in file');

            const mapDiv  = document.getElementById('wiz-pr-mapping');
            const selects = document.getElementById('pr-mapping-selects');
            if (!mapDiv || !selects) return;

            const hdrs = wizardPRFileHeaders;
            const det = function(patterns) { return hdrs.find(function(h) { return patterns.some(function(p) { return p.test(h); }); }) || ''; };
            const opts = hdrs.map(function(h) { return '<option value="' + Fmt.escHtml(h) + '">' + Fmt.escHtml(h) + '</option>'; }).join('');
            const blankOpt = '<option value="">— Not mapped —</option>';
            const selOpts = function(def) { return blankOpt + opts.replace('value="' + Fmt.escHtml(def) + '"', 'value="' + Fmt.escHtml(def) + '" selected'); };

            const defGstin = det([/gstin/i, /gst\s*no/i, /ctin/i, /vendor.*gstin/i, /party.*gstin/i]);
            const defName  = det([/supplier.*name/i, /vendor.*name/i, /party.*name/i, /trade.*name/i]);
            const defInvNo = det([/invoice.*no/i, /inv.*no/i, /bill.*no/i, /voucher.*no/i]);
            const defInvDt = det([/invoice.*date/i, /inv.*date/i, /^date$/i, /voucher.*date/i]);
            const defTax   = det([/taxable.*val/i, /taxable/i, /txval/i, /assessable/i]);
            const defIgst  = det([/^igst$/i, /integrated/i, /iamt/i]);
            const defCgst  = det([/^cgst$/i, /central/i, /camt/i]);
            const defSgst  = det([/^sgst$/i, /state/i, /utgst/i, /samt/i]);
            const defCess  = det([/^cess$/i, /csamt/i]);

            selects.innerHTML = `
            <div class="import-mapping-row">
                <label class="import-mapping-label">Supplier GSTIN <span style="color:#ef4444">*</span></label>
                <select class="form-select" id="pr-col-gstin">${selOpts(defGstin)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">Supplier Name</label>
                <select class="form-select" id="pr-col-name">${selOpts(defName)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">Invoice Number</label>
                <select class="form-select" id="pr-col-invno">${selOpts(defInvNo)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">Invoice Date</label>
                <select class="form-select" id="pr-col-invdt">${selOpts(defInvDt)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">Taxable Value</label>
                <select class="form-select" id="pr-col-tax">${selOpts(defTax)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">IGST</label>
                <select class="form-select" id="pr-col-igst">${selOpts(defIgst)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">CGST</label>
                <select class="form-select" id="pr-col-cgst">${selOpts(defCgst)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">SGST/UTGST</label>
                <select class="form-select" id="pr-col-sgst">${selOpts(defSgst)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">CESS</label>
                <select class="form-select" id="pr-col-cess">${selOpts(defCess)}</select>
            </div>`;

            mapDiv.classList.remove('hidden');
            document.getElementById('wiz-dz-pr').classList.add('hidden');
            if (statusEl) statusEl.innerHTML = `<span style="color:var(--text-muted)">${wizardPRFileRows.length} rows loaded — verify column mapping above</span>`;

        } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#ef4444">✗ ${Fmt.escHtml(err.message)}</span>`;
            if (nextBtn) nextBtn.disabled = false;
            App.toast(`Books import failed: ${err.message}`, 'error');
        }
    }

    async function applyPRMapping(companyId) {
        const statusEl  = document.getElementById('wiz-pr-status');
        const importBtn = document.getElementById('wiz-pr-import');
        const nextBtn   = document.getElementById('wiz-pr-next');

        const gstinCol = document.getElementById('pr-col-gstin')?.value;
        if (!gstinCol) { App.toast('Please map the Supplier GSTIN column', 'warning'); return; }

        if (importBtn) importBtn.disabled = true;
        if (statusEl)  statusEl.innerHTML = '<span style="color:var(--text-muted)">Importing…</span>';

        try {
            const parseN = function(v) { return parseFloat(String(v || '').replace(/,/g,'').replace(/[₹\s]/g,'')) || 0; };
            const records = wizardPRFileRows.map(function(row) {
                const gstin = String(row[gstinCol] || '').toUpperCase().trim();
                return {
                    supplierGstin: gstin,
                    supplierName:  String(row[document.getElementById('pr-col-name')?.value  || ''] || ''),
                    invoiceNo:     String(row[document.getElementById('pr-col-invno')?.value || ''] || '').trim(),
                    invoiceDate:   String(row[document.getElementById('pr-col-invdt')?.value || ''] || ''),
                    taxableValue:  parseN(row[document.getElementById('pr-col-tax')?.value   || '']),
                    igst:          parseN(row[document.getElementById('pr-col-igst')?.value  || '']),
                    cgst:          parseN(row[document.getElementById('pr-col-cgst')?.value  || '']),
                    sgst:          parseN(row[document.getElementById('pr-col-sgst')?.value  || '']),
                    cess:          parseN(row[document.getElementById('pr-col-cess')?.value  || '']),
                };
            }).filter(function(r) { return r.supplierGstin && r.supplierGstin.length >= 10; });

            if (records.length === 0) throw new Error('No valid records found after mapping — check GSTIN column');

            const periods = expandPeriodRange(wizardPeriodFrom, wizardPeriodTo);
            let imported = 0;
            if (periods.length === 1) {
                await GSTDb.pr.deleteByPeriod(companyId, periods[0]);
                imported = await GSTDb.pr.addRecords(companyId, periods[0], records);
            } else {
                await GSTDb.pr.deleteByPeriod(companyId, periods[0]);
                imported = await GSTDb.pr.addRecords(companyId, periods[0], records);
            }

            if (statusEl) statusEl.innerHTML = `<span style="color:#22c55e">✓ ${imported} records imported successfully</span>`;
            if (nextBtn) nextBtn.disabled = false;
            if (importBtn) importBtn.disabled = false;
            App.toast(`Books: ${imported} records imported`, 'success');

        } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#ef4444">✗ ${Fmt.escHtml(err.message)}</span>`;
            if (importBtn) importBtn.disabled = false;
            App.toast(`Books import failed: ${err.message}`, 'error');
        }
    }

    // ── Wizard Upload: Import Purchase Register ───────────────────────────────

    async function setupWizardUploadImportPR(companyId) {
        const existing = document.getElementById('wiz-impb-existing');
        const periodLabel = getPeriodLabel();

        if (existing) {
            const all = await GSTDb.importPr.getByCompany(companyId);
            const inRange = all.filter(r => inPeriod(r.period));
            if (inRange.length > 0) {
                existing.innerHTML = `<div style="background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);border-radius:6px;padding:10px 14px;font-size:0.85rem;color:#22c55e">
                    ✓ ${inRange.length.toLocaleString()} Import PR records already uploaded for ${periodLabel}.
                    You can upload a new file to replace, or click <strong>Run Reconciliation</strong>.
                </div>`;
            }
        }

        const dz = document.getElementById('wiz-dz-impb');
        const fi = document.getElementById('wiz-fi-impb');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => { if (fi.files[0]) handleWizardFileImportPR(fi.files[0], companyId); });
        dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', e => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) handleWizardFileImportPR(e.dataTransfer.files[0], companyId);
        });
    }

    async function handleWizardFileImportPR(file, companyId) {
        const statusEl = document.getElementById('wiz-impb-status');
        if (statusEl) statusEl.innerHTML = '<span style="color:var(--text-muted)">Reading file…</span>';

        try {
            const result = await ExcelUtil.readFile(file);
            wizardImportFileHeaders = result.headers || [];
            wizardImportFileRows    = result.rows    || [];

            if (wizardImportFileRows.length === 0) throw new Error('No data rows found in file');

            // Show column mapping UI
            const mapDiv  = document.getElementById('wiz-impb-mapping');
            const selects = document.getElementById('impb-mapping-selects');
            if (!mapDiv || !selects) return;

            const opts = wizardImportFileHeaders.map(h => `<option value="${Fmt.escHtml(h)}">${Fmt.escHtml(h)}</option>`).join('');
            const blankOpt = '<option value="">— Not mapped —</option>';

            // Auto-detect columns
            const hdrs = wizardImportFileHeaders;
            const det = (patterns) => hdrs.find(h => patterns.some(p => p.test(h))) || '';
            const defBoe  = det([/bill.*entry.*no/i, /boe.*no/i, /b\/e.*no/i, /entry.*no/i, /boe/i]);
            const defIgst = det([/^igst$/i, /integrated/i, /iamt/i]);
            const defDate = det([/bill.*entry.*date/i, /boe.*date/i, /date/i]);
            const defPort = det([/port.*code/i, /port/i]);
            const defTax  = det([/taxable/i, /assessable/i, /gross.*val/i]);
            const defCess = det([/^cess$/i, /csamt/i]);

            const selOpts = (def) => blankOpt + opts.replace(`value="${Fmt.escHtml(def)}"`, `value="${Fmt.escHtml(def)}" selected`);

            selects.innerHTML = `
            <div class="import-mapping-row">
                <label class="import-mapping-label">BOE Number <span style="color:#ef4444">*</span></label>
                <select class="form-select" id="imp-col-boe">${selOpts(defBoe)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">IGST Amount <span style="color:#ef4444">*</span></label>
                <select class="form-select" id="imp-col-igst">${selOpts(defIgst)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">BOE Date</label>
                <select class="form-select" id="imp-col-date">${selOpts(defDate)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">Port Code</label>
                <select class="form-select" id="imp-col-port">${selOpts(defPort)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">Taxable / Assessable Value</label>
                <select class="form-select" id="imp-col-tax">${selOpts(defTax)}</select>
            </div>
            <div class="import-mapping-row">
                <label class="import-mapping-label">CESS</label>
                <select class="form-select" id="imp-col-cess">${selOpts(defCess)}</select>
            </div>`;

            mapDiv.classList.remove('hidden');
            document.getElementById('wiz-dz-impb').classList.add('hidden');
            if (statusEl) statusEl.innerHTML = `<span style="color:var(--text-muted)">${wizardImportFileRows.length} rows loaded — verify column mapping above</span>`;

        } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#ef4444">✗ ${Fmt.escHtml(err.message)}</span>`;
        }
    }

    async function applyImportMapping(companyId) {
        const statusEl = document.getElementById('wiz-impb-status');
        const importBtn = document.getElementById('wiz-impb-import');

        const boeCol  = document.getElementById('imp-col-boe')?.value;
        const igstCol = document.getElementById('imp-col-igst')?.value;
        if (!boeCol)  { App.toast('Please map the BOE Number column', 'warning'); return; }
        if (!igstCol) { App.toast('Please map the IGST Amount column', 'warning'); return; }

        const dateCol = document.getElementById('imp-col-date')?.value;
        const portCol = document.getElementById('imp-col-port')?.value;
        const taxCol  = document.getElementById('imp-col-tax')?.value;
        const cessCol = document.getElementById('imp-col-cess')?.value;

        if (importBtn) importBtn.disabled = true;
        if (statusEl)  statusEl.innerHTML = '<span style="color:var(--text-muted)">Importing…</span>';

        try {
            const records = wizardImportFileRows.map(row => ({
                boeNo:       String(row[boeCol]  || '').trim(),
                igst:        parseFloat(String(row[igstCol] || '').replace(/,/g,'')) || 0,
                boeDate:     dateCol ? String(row[dateCol] || '') : '',
                portCode:    portCol ? String(row[portCol] || '').trim() : '',
                taxableValue: taxCol ? parseFloat(String(row[taxCol] || '').replace(/,/g,'')) || 0 : 0,
                cess:        cessCol ? parseFloat(String(row[cessCol] || '').replace(/,/g,'')) || 0 : 0,
            })).filter(r => r.boeNo);

            if (records.length === 0) throw new Error('No valid BOE records found');

            // Delete from ALL periods in range (clears any previously duplicated data)
            const allPeriods = expandPeriodRange(wizardPeriodFrom, wizardPeriodTo);
            for (const p of allPeriods) {
                try { await GSTDb.importPr.deleteByPeriod(companyId, p); } catch(_) {}
            }
            await GSTDb.importPr.addRecords(companyId, wizardPeriodFrom, records);

            wizardImportBooksData = records;
            if (statusEl) statusEl.innerHTML = `<span style="color:#22c55e">✓ ${records.length} Import PR records ready</span>`;
            App.toast(`Import PR: ${records.length} records imported`, 'success');
            if (importBtn) importBtn.disabled = false;

        } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#ef4444">✗ ${Fmt.escHtml(err.message)}</span>`;
            if (importBtn) importBtn.disabled = false;
        }
    }

    // ── Wizard helpers ────────────────────────────────────────────────────────

    function getPeriodLabel() {
        if (wizardPeriodFrom === wizardPeriodTo) return Fmt.displayPeriod(wizardPeriodFrom);
        return `${Fmt.displayPeriod(wizardPeriodFrom)} – ${Fmt.displayPeriod(wizardPeriodTo)}`;
    }

    function inPeriod(p) {
        if (!p) return false;
        const c = toComparableYM(p);
        return c >= toComparableYM(wizardPeriodFrom) && c <= toComparableYM(wizardPeriodTo);
    }

    function autoDetect2B(hdrs) {
        return autoDetectFields(hdrs, {
            supplierGstin: [/gstin/i, /gst\s*no/i, /ctin/i],
            supplierName:  [/supplier.*name/i, /trade.*name/i, /vendor.*name/i, /trdnm/i],
            invoiceNo:     [/invoice.*no/i, /inv.*no/i, /bill.*no/i, /inum/i],
            invoiceDate:   [/invoice.*date/i, /inv.*date/i, /^date$/i],
            invoiceType:   [/invoice.*type/i, /^type$/i],
            taxableValue:  [/taxable.*val/i, /txval/i, /taxable/i],
            igst:          [/^igst$/i, /iamt/i],
            cgst:          [/^cgst$/i, /camt/i],
            sgst:          [/^sgst$/i, /samt/i, /utgst/i],
            cess:          [/^cess$/i, /csamt/i],
        });
    }

    function autoDetectPR(hdrs) {
        return autoDetectFields(hdrs, {
            supplierGstin: [/gstin/i, /gst\s*no/i, /ctin/i, /vendor.*gstin/i, /party.*gstin/i],
            supplierName:  [/supplier.*name/i, /vendor.*name/i, /party.*name/i],
            invoiceNo:     [/invoice.*no/i, /inv.*no/i, /bill.*no/i, /voucher.*no/i],
            invoiceDate:   [/invoice.*date/i, /inv.*date/i, /^date$/i, /voucher.*date/i],
            taxableValue:  [/taxable.*val/i, /taxable/i, /txval/i],
            igst:          [/^igst$/i, /integrated/i],
            cgst:          [/^cgst$/i, /central/i],
            sgst:          [/^sgst$/i, /state/i, /utgst/i],
            cess:          [/^cess$/i],
        });
    }

    function autoDetectFields(hdrs, patterns) {
        const map = {};
        for (const [field, list] of Object.entries(patterns)) {
            for (const re of list) {
                const found = hdrs.find(h => re.test(h));
                if (found) { map[field] = found; break; }
            }
        }
        return map;
    }

    const STATUS_LABELS = {
        matched:        'Matched',
        mismatch:       'Mismatch in Amounts',
        not_in_books:   'Not in Books',
        not_in_2b:      'Not in 2B',
        gstin_mismatch: 'GSTIN Mismatch',
        prev_year_2b:   'Matched in Last Year 2B',
    };

    const STATUS_CLASS = {
        matched:        'badge-matched',
        mismatch:       'badge-mismatch',
        not_in_books:   'badge-not-in-books',
        not_in_2b:      'badge-not-in-2b',
        gstin_mismatch: 'badge-warning',
        prev_year_2b:   'badge-matched',
    };

    async function render(container, companyId, periodFrom, periodTo, mode, autoSave) {
        if (!companyId) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-title">No Company Selected</div>
                <div class="empty-state-text">Select a company from the sidebar to view reconciliation.</div>
                <button class="btn btn-primary" onclick="App.navigate('companies')">Manage Companies</button></div>`;
            return;
        }

        expandedGstins.clear();
        searchQuery = '';
        filterStatus = '';
        // Show wizard if no period selected yet
        if (!periodFrom && !periodTo) {
            showWizard(container, companyId);
            return;
        }

        container.innerHTML = '<div class="flex-center" style="padding: 64px"><div class="spinner"></div><span style="margin-left:12px;color:var(--text-muted)">Running reconciliation...</span></div>';

        try {
            let [b2bAll, prAll, g3b, impPrAll, importTagsAll] = await Promise.all([
                GSTDb.gstr2b.getByCompany(companyId),
                GSTDb.pr.getByCompany(companyId),
                GSTDb.gstr3b.getByCompany(companyId),
                GSTDb.importPr.getByCompany(companyId),
                GSTDb.importTags.getByCompany(companyId),
            ]);

            // Filter by period range if specified (convert MMYYYY → YYYYMM for correct sort)
            if (periodFrom || periodTo) {
                const cFrom = periodFrom ? toComparableYM(periodFrom) : '';
                const cTo   = periodTo   ? toComparableYM(periodTo)   : '';
                const inRange = r => {
                    const p = r.returnPeriod || r.period || '';
                    if (!p) return false;
                    const cp = toComparableYM(p);
                    if (cFrom && cp < cFrom) return false;
                    if (cTo   && cp > cTo)   return false;
                    return true;
                };
                b2bAll   = b2bAll.filter(inRange);
                prAll    = prAll.filter(inRange);
                impPrAll = impPrAll.filter(inRange);
                importTagsAll = importTagsAll.filter(t => {
                    const p = (t.id || '').split('|')[1] || '';
                    if (!p) return true;
                    const cp = toComparableYM(p);
                    if (cFrom && cp < cFrom) return false;
                    if (cTo   && cp > cTo)   return false;
                    return true;
                });
            }

            // Separate IMPG records from domestic B2B
            const impg2BAll = b2bAll.filter(r => r.invoiceType === 'IMPG' || r.invoiceType === 'IMPGSEZ');
            b2bAll = b2bAll.filter(r => r.invoiceType !== 'IMPG' && r.invoiceType !== 'IMPGSEZ');

            // Build import tag lookup
            importTagMap = {};
            for (const t of importTagsAll) { importTagMap[t.id] = t; }

            // Run import reconciliation
            if (impg2BAll.length > 0 || impPrAll.length > 0) {
                importResults = ImportReconciliationEngine.reconcile(impg2BAll, impPrAll);
            } else {
                importResults = null;
            }

            // Build period label for display
            const periodLabel = periodFrom && periodTo && periodFrom === periodTo
                ? Fmt.displayPeriod(periodFrom)
                : periodFrom && periodTo
                    ? `${Fmt.displayPeriod(periodFrom)} – ${Fmt.displayPeriod(periodTo)}`
                    : periodFrom ? `From ${Fmt.displayPeriod(periodFrom)}`
                    : periodTo   ? `Up to ${Fmt.displayPeriod(periodTo)}`
                    : 'All Periods';

            if (b2bAll.length === 0 && prAll.length === 0) {
                container.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state-icon"><svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M18 4a14 14 0 100 28 14 14 0 000-28zM38 38l14 14"/></svg></div>
                    <div class="empty-state-title">No Data for ${Fmt.escHtml(periodLabel)}</div>
                    <div class="empty-state-text">No 2B or Books data found for the selected period.</div>
                    <div class="flex gap-sm" style="justify-content:center;margin-top:16px">
                        <button class="btn btn-primary" onclick="ReconcilePage.startNew('${companyId}')">← Change Period / Upload Data</button>
                    </div>
                </div>`;
                return;
            }

            // Apply any GSTIN corrections the user has confirmed in the resolution panel
            if (Object.keys(gstinCorrections).length > 0) {
                const applyCorrection = r => {
                    const correct = gstinCorrections[Fmt.normalizeGstin(r.supplierGstin)];
                    return correct ? Object.assign({}, r, { supplierGstin: correct }) : r;
                };
                b2bAll = b2bAll.map(applyCorrection);
                prAll  = prAll.map(applyCorrection);
            }

            currentResults = ReconciliationEngine.reconcile(b2bAll, prAll, g3b);

            // Load carry-forward queue (only in monthly mode with a specific period selected)
            let cfQueue = [];
            const isSinglePeriod = periodFrom && periodTo && periodFrom === periodTo;
            const targetPeriod   = isSinglePeriod ? periodFrom : (periodFrom && !periodTo ? periodFrom : '');
            if (targetPeriod && mode !== 'annual') {
                const allCF = await GSTDb.tags.getCarryForwardQueue(companyId);
                // Only show CF from periods BEFORE the current target period
                cfQueue = allCF.filter(t => t.period < targetPeriod);
                // Enrich with 2B record data
                const allB2B = await GSTDb.gstr2b.getByCompany(companyId);
                const b2bById = {};
                allB2B.forEach(r => { b2bById[r.id] = r; });
                cfQueue = cfQueue.map(t => {
                    // Find the original 2B record for this invoice
                    const b2bRec = allB2B.find(r =>
                        r.supplierGstin === t.supplierGstin &&
                        Fmt.normalizeInvoiceNo(r.invoiceNo) === Fmt.normalizeInvoiceNo(t.invoiceNo) &&
                        r.returnPeriod === t.period
                    ) || {};
                    return { ...t, ...b2bRec, _tagId: t.id, _originalPeriod: t.period };
                });
            }

            renderResults(container, periodLabel, targetPeriod, cfQueue, companyId, autoSave);

        } catch (err) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-title text-error">Error</div><div class="empty-state-text">${Fmt.escHtml(err.message)}</div></div>`;
            console.error(err);
        }
    }

    function renderResults(container, periodLabel, singlePeriod, cfQueue, companyId, autoSave) {
        const s = currentResults.summary;
        const sourcePeriod = singlePeriod || null;

        var reconMode = wizardMode === 'annual' ? 'annual' : 'monthly';
        App.setPeriodBadge(periodLabel, reconMode);
        // Only save snapshot on fresh wizard runs — not when re-opening existing reconciliations
        if (autoSave) {
            App.saveReconSnapshot(currentResults, periodLabel, wizardPeriodFrom, wizardPeriodTo, reconMode);
        }

        const hasImport = importResults !== null;
        const importBadge = hasImport
            ? `<span class="tab-count ${importResults.summary.mismatches + importResults.summary.notInBooks > 0 ? 'tab-count-warn' : ''}">${importResults.summary.total}</span>`
            : '<span class="tab-count tab-count-muted">—</span>';

        container.innerHTML = `
        <!-- Source Documents (injected after render) -->
        <div id="source-docs-container"></div>

        <!-- Tab switcher -->
        <div class="recon-tabs mb-3">
            <button class="recon-tab ${activeReconTab === 'b2b' ? 'active' : ''}" id="tab-b2b-btn" onclick="ReconcilePage.switchTab('b2b')">
                B2B Reconciliation
                <span class="tab-count">${s.totalInvoices2B}</span>
            </button>
            <button class="recon-tab ${activeReconTab === 'import' ? 'active' : ''}" id="tab-import-btn" onclick="ReconcilePage.switchTab('import')">
                Import Reconciliation (BOE)
                ${importBadge}
            </button>
        </div>

        <!-- B2B tab content -->
        <div id="recon-tab-b2b" class="${activeReconTab !== 'b2b' ? 'hidden' : ''}">

        <!-- Summary cards -->
        <div class="stats-grid">
            <div class="stat-card blue">
                <div class="stat-label">2B Invoices</div><div class="stat-value">${s.totalInvoices2B.toLocaleString()}</div>
            </div>
            <div class="stat-card purple">
                <div class="stat-label">Books Invoices</div><div class="stat-value">${s.totalInvoicesPR.toLocaleString()}</div>
            </div>
            <div class="stat-card green">
                <div class="stat-label">Matched</div><div class="stat-value">${s.matched.toLocaleString()}</div>
                <div class="stat-detail">${s.matchPercentage}% match rate</div>
            </div>
            <div class="stat-card orange">
                <div class="stat-label">Mismatch in Amounts</div><div class="stat-value">${s.mismatches.toLocaleString()}</div>
            </div>
            <div class="stat-card red">
                <div class="stat-label">Not in Books</div><div class="stat-value">${s.notInBooks.toLocaleString()}</div>
            </div>
            <div class="stat-card yellow">
                <div class="stat-label">Not in 2B</div><div class="stat-value">${s.notIn2B.toLocaleString()}</div>
            </div>
        </div>

        <!-- ITC Summary row -->
        <div class="card mb-3">
            <div class="card-header"><div class="card-title">ITC Summary</div></div>
            <div class="table-container">
                <table>
                    <thead><tr>
                        <th></th>
                        <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total</th>
                    </tr></thead>
                    <tbody>
                        <tr>
                            <td><strong>2B (Auto-drafted)</strong></td>
                            <td class="num">${Fmt.currency(s.b2b_cgst)}</td>
                            <td class="num">${Fmt.currency(s.b2b_sgst)}</td>
                            <td class="num">${Fmt.currency(s.b2b_igst)}</td>
                            <td class="num"><strong>${Fmt.currency(s.b2b_total)}</strong></td>
                        </tr>
                        <tr>
                            <td><strong>Books (Purchase Register)</strong></td>
                            <td class="num">${Fmt.currency(s.pr_cgst)}</td>
                            <td class="num">${Fmt.currency(s.pr_sgst)}</td>
                            <td class="num">${Fmt.currency(s.pr_igst)}</td>
                            <td class="num"><strong>${Fmt.currency(s.pr_total)}</strong></td>
                        </tr>
                        <tr class="diff-row">
                            <td><strong>Difference (2B − Books)</strong></td>
                            ${Fmt.diffCell(s.diff_cgst)}${Fmt.diffCell(s.diff_sgst)}${Fmt.diffCell(s.diff_igst)}${Fmt.diffCell(s.diff_total)}
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>

        <!-- GSTIN Mismatch Resolution Panel (rendered after HTML is set) -->
        <div id="gstin-mismatch-panel"></div>

        <!-- Filter & Search toolbar -->
        <div class="toolbar mb-2">
            <input class="form-input" id="recon-search" placeholder="Search by GSTIN or Supplier name…" style="max-width: 320px;"
                oninput="ReconcilePage.onSearch(this.value)">
            <select class="form-select" id="recon-filter" style="max-width: 220px;" onchange="ReconcilePage.onFilter(this.value)">
                <option value="">All Statuses</option>
                <option value="mismatch">Mismatch in Amounts</option>
                <option value="not_in_books">Not in Books</option>
                <option value="not_in_2b">Not in 2B</option>
                <option value="gstin_mismatch">GSTIN Mismatch</option>
                <option value="matched">Matched</option>
                <option value="inv_variance">Matched (w/ Invoice Variance)</option>
            </select>
            <span class="toolbar-count" id="gstin-count"></span>
        </div>

        <!-- GSTIN Table -->
        <div class="card">
            <div class="table-container recon-table-wrap">
                <table id="recon-table" class="recon-table">
                    <thead>
                        <tr>
                            <th class="col-expand"></th>
                            <th>GSTIN</th>
                            <th>Supplier</th>
                            <th class="num">2B CGST</th>
                            <th class="num">2B SGST</th>
                            <th class="num">2B IGST</th>
                            <th class="num">Books CGST</th>
                            <th class="num">Books SGST</th>
                            <th class="num">Books IGST</th>
                            <th class="num">Diff CGST</th>
                            <th class="num">Diff SGST</th>
                            <th class="num">Diff IGST</th>
                            <th>Status</th>
                            <th title="Invoice-level differences exist but net out at GSTIN level">Inv. Variance</th>
                        </tr>
                    </thead>
                    <tbody id="recon-tbody"></tbody>
                </table>
            </div>
        </div>

        ${currentResults.gstr3bComparison.length > 0 ? render3BSection() : ''}

        <!-- Carry-Forward Credits panel (only shown when single period selected + CF credits exist) -->
        <div id="cf-panel-container"></div>

        <!-- Previous Year 2B Check panel -->
        <div id="prev-year-2b-panel" class="mt-3"></div>

        <!-- Save snapshot -->
        <div class="flex gap-sm mt-3" style="justify-content:flex-end">
            <button class="btn btn-secondary btn-sm" onclick="ReconcilePage.startNew('${companyId}')">
                ← New Reconciliation
            </button>
            <button class="btn btn-secondary btn-sm" onclick="ReconcilePage.saveSnapshot('${Fmt.escHtml(periodLabel)}')">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 10v2a1 1 0 001 1h8a1 1 0 001-1v-2M7 1v8M4 6l3 3 3-3"/></svg>
                Save Snapshot to History
            </button>
        </div>

        </div><!-- /recon-tab-b2b -->

        <!-- Import tab content (lazy-rendered on tab click) -->
        <div id="recon-tab-import" class="${activeReconTab !== 'import' ? 'hidden' : ''}"></div>
        `;

        renderGSTINRows();
        renderGstinMismatchPanel(companyId, wizardPeriodFrom, wizardPeriodTo, wizardMode || 'monthly');

        // Render source docs widget (only for a specific period)
        if (sourcePeriod) {
            const sdContainer = document.getElementById('source-docs-container');
            if (sdContainer) SourceDocs.render(sdContainer, companyId, sourcePeriod);
        }

        // Render carry-forward panel
        const cfContainer = document.getElementById('cf-panel-container');
        if (cfContainer && cfQueue && cfQueue.length > 0 && singlePeriod) {
            renderCFPanel(cfContainer, cfQueue, singlePeriod, companyId);
        }

        // Restore Previous Year 2B state from localStorage (survives page reload)
        restorePrevYear2B(companyId);

        // Render previous year 2B panel
        renderPrevYear2BPanel(companyId);
    }

    function renderGSTINRows() {
        const tbody = document.getElementById('recon-tbody');
        if (!tbody) return;

        const query = searchQuery.toLowerCase();
        const filtered = currentResults.gstinSummary.filter(g => {
            if (query && !g.gstin.toLowerCase().includes(query) && !g.name.toLowerCase().includes(query)) return false;
            if (filterStatus === 'inv_variance') {
                if (!g.invoiceLevelVariance) return false;
            } else if (filterStatus && !g.statusList.includes(filterStatus)) {
                return false;
            }
            return true;
        });

        const countEl = document.getElementById('gstin-count');
        if (countEl) countEl.textContent = `${filtered.length} of ${currentResults.gstinSummary.length} suppliers`;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="14" style="text-align:center; padding: 32px; color: var(--text-muted);">No records match the current filter.</td></tr>`;
            return;
        }

        const rows = filtered.map(g => buildGSTINRow(g)).join('');
        tbody.innerHTML = rows;

        // Re-expand any previously expanded rows
        for (const gstin of expandedGstins) {
            const row = document.getElementById(`expand-${sanitize(gstin)}`);
            if (row) row.classList.remove('hidden');
        }
    }

    function buildGSTINRow(g) {
        const sid = sanitize(g.gstin);
        const isExpanded = expandedGstins.has(g.gstin);

        const statusBadges = g.statusList.map(s =>
            `<span class="badge ${STATUS_CLASS[s] || ''}">${STATUS_LABELS[s] || s}</span>`
        ).join(' ');

        return `
        <tr class="gstin-row" id="row-${sid}">
            <td class="col-expand">
                <button class="expand-btn ${isExpanded ? 'open' : ''}" onclick="ReconcilePage.toggleExpand('${g.gstin}')" title="Show invoices">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 5l4 4 4-4"/>
                    </svg>
                </button>
            </td>
            <td class="mono">${Fmt.escHtml(g.gstin)}</td>
            <td title="${Fmt.escHtml(g.name)}">${Fmt.escHtml(Fmt.truncate(g.name, 22))}</td>
            <td class="num">${Fmt.currency(g.b2b_cgst)}</td>
            <td class="num">${Fmt.currency(g.b2b_sgst)}</td>
            <td class="num">${Fmt.currency(g.b2b_igst)}</td>
            <td class="num">${Fmt.currency(g.books_cgst)}</td>
            <td class="num">${Fmt.currency(g.books_sgst)}</td>
            <td class="num">${Fmt.currency(g.books_igst)}</td>
            ${Fmt.diffCell(g.diff_cgst)}
            ${Fmt.diffCell(g.diff_sgst)}
            ${Fmt.diffCell(g.diff_igst)}
            <td>${statusBadges}</td>
            <td style="text-align:center">${g.invoiceLevelVariance ? '<span class="badge badge-warning" title="Invoice-level differences exist but net out at GSTIN level">⚠ Yes</span>' : ''}</td>
        </tr>
        <tr class="expand-row ${isExpanded ? '' : 'hidden'}" id="expand-${sid}">
            <td colspan="14" class="expand-cell">
                ${buildInvoiceTable(g)}
            </td>
        </tr>`;
    }

    function buildInvoiceTable(g) {
        if (!g.invoices || g.invoices.length === 0) return '<p class="empty-expand">No invoices.</p>';

        const rows = g.invoices.map(inv => {
            const sc = inv.prevYear2BMatch ? 'badge-matched' : (STATUS_CLASS[inv.status] || '');
            const sl = inv.prevYear2BMatch
                ? `Matched in Last Year 2B${inv.prevYear2BPeriod ? ' (' + Fmt.displayPeriod(inv.prevYear2BPeriod) + ')' : ''}`
                : (STATUS_LABELS[inv.status] || inv.status);
            const showBothNos = inv.invoiceNo2B && inv.invoiceNoPR && inv.invoiceNo2B !== inv.invoiceNoPR;
            const fuzzyBadge = inv.fuzzyMatch
                ? ` <span class="badge badge-warning" style="font-size:0.68rem" title="Matched by fuzzy invoice number + amount">Fuzzy</span>`
                : '';
            const invNoHtml = showBothNos
                ? `<span>${Fmt.escHtml(inv.invoiceNo2B)}</span>${fuzzyBadge}<br><span style="font-size:0.75rem;color:var(--text-muted)">↳ Books: ${Fmt.escHtml(inv.invoiceNoPR)}</span>`
                : Fmt.escHtml(inv.invoiceNo) + fuzzyBadge;
            const gstinNote = inv.status === 'gstin_mismatch' && inv.matchedGstin
                ? `<br><span style="font-size:0.72rem;color:var(--orange)" title="Matched to a different GSTIN in ${inv.matchedGstin === (g && g.gstin) ? 'Books' : '2B'}">⚠ GSTIN: ${Fmt.escHtml(inv.matchedGstin)}</span>`
                : '';
            return `<tr class="inv-row inv-${inv.status}${inv.prevYear2BMatch ? ' inv-prev-year-matched' : ''}">
                <td>${invNoHtml}${gstinNote}</td>
                <td>${inv.invoiceDate || '—'}</td>
                <td>${Fmt.escHtml(inv.invoiceType || '')}</td>
                <td class="num">${inv.b2b_cgst !== null ? Fmt.currency(inv.b2b_cgst) : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.b2b_sgst !== null ? Fmt.currency(inv.b2b_sgst) : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.b2b_igst !== null ? Fmt.currency(inv.b2b_igst) : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.books_cgst !== null ? Fmt.currency(inv.books_cgst) : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.books_sgst !== null ? Fmt.currency(inv.books_sgst) : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.books_igst !== null ? Fmt.currency(inv.books_igst) : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.diff_cgst !== null ? `<span class="${Fmt.diffClass(inv.diff_cgst)}">${inv.diff_cgst > 0 ? '+' : ''}${Fmt.currency(inv.diff_cgst)}</span>` : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.diff_sgst !== null ? `<span class="${Fmt.diffClass(inv.diff_sgst)}">${inv.diff_sgst > 0 ? '+' : ''}${Fmt.currency(inv.diff_sgst)}</span>` : '<span class="text-muted">—</span>'}</td>
                <td class="num">${inv.diff_igst !== null ? `<span class="${Fmt.diffClass(inv.diff_igst)}">${inv.diff_igst > 0 ? '+' : ''}${Fmt.currency(inv.diff_igst)}</span>` : '<span class="text-muted">—</span>'}</td>
                <td><span class="badge ${sc}">${sl}</span></td>
            </tr>`;
        }).join('');

        return `
        <table class="invoice-detail-table">
            <thead><tr>
                <th>Invoice No</th><th>Date</th><th>Type</th>
                <th class="num">2B CGST</th><th class="num">2B SGST</th><th class="num">2B IGST</th>
                <th class="num">Books CGST</th><th class="num">Books SGST</th><th class="num">Books IGST</th>
                <th class="num">Diff CGST</th><th class="num">Diff SGST</th><th class="num">Diff IGST</th>
                <th>Status</th>
            </tr></thead>
            <tbody>${rows}</tbody>
        </table>`;
    }

    function render3BSection() {
        const rows = currentResults.gstr3bComparison.map(r => `<tr>
            <td>${Fmt.displayPeriod(r.period)}</td>
            <td class="num">${Fmt.currency(r.g3b.cgst)}</td>
            <td class="num">${Fmt.currency(r.g3b.sgst)}</td>
            <td class="num">${Fmt.currency(r.g3b.igst)}</td>
            <td class="num">${Fmt.currency(r.b2b.cgst)}</td>
            <td class="num">${Fmt.currency(r.b2b.sgst)}</td>
            <td class="num">${Fmt.currency(r.b2b.igst)}</td>
            <td class="num">${Fmt.currency(r.books.cgst)}</td>
            <td class="num">${Fmt.currency(r.books.sgst)}</td>
            <td class="num">${Fmt.currency(r.books.igst)}</td>
            ${Fmt.diffCell(r.diff_3b_vs_2b.cgst)}${Fmt.diffCell(r.diff_3b_vs_2b.sgst)}${Fmt.diffCell(r.diff_3b_vs_2b.igst)}
            ${Fmt.diffCell(r.diff_3b_vs_books.cgst)}${Fmt.diffCell(r.diff_3b_vs_books.sgst)}${Fmt.diffCell(r.diff_3b_vs_books.igst)}
        </tr>`).join('');

        return `
        <div class="card mt-3">
            <div class="card-header">
                <div class="card-title">GSTR 3B Comparison</div>
                <div class="card-subtitle">3B claimed ITC vs 2B available vs Books</div>
            </div>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th rowspan="2">Period</th>
                            <th colspan="3" class="group-header">3B (Claimed)</th>
                            <th colspan="3" class="group-header">2B (Available)</th>
                            <th colspan="3" class="group-header">Books</th>
                            <th colspan="3" class="group-header">3B vs 2B</th>
                            <th colspan="3" class="group-header">3B vs Books</th>
                        </tr>
                        <tr>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        </div>`;
    }

    function toggleExpand(gstin) {
        const sid = sanitize(gstin);
        const expandRow = document.getElementById(`expand-${sid}`);
        const btn = document.querySelector(`#row-${sid} .expand-btn`);

        if (!expandRow) return;

        const isHidden = expandRow.classList.contains('hidden');
        if (isHidden) {
            expandRow.classList.remove('hidden');
            expandedGstins.add(gstin);
            if (btn) btn.classList.add('open');
        } else {
            expandRow.classList.add('hidden');
            expandedGstins.delete(gstin);
            if (btn) btn.classList.remove('open');
        }
    }

    function renderGstinMismatchPanel(companyId, periodFrom, periodTo, mode) {
        const panel = document.getElementById('gstin-mismatch-panel');
        if (!panel || !currentResults) return;

        // Collect unique GSTIN mismatch pairs from the 2B side (b2bId !== null)
        const pairsMap = new Map(); // canonical key → { b2bGstin, booksGstin, name, count }
        for (const g of currentResults.gstinSummary) {
            for (const inv of g.invoices) {
                if (inv.status !== 'gstin_mismatch') continue;
                if (!inv.b2bId) continue; // only process 2B side to avoid duplicate pairs
                const b2bG   = g.gstin;
                const booksG = inv.matchedGstin || '';
                const key    = [b2bG, booksG].sort().join('|||');
                if (!pairsMap.has(key)) {
                    pairsMap.set(key, { b2bGstin: b2bG, booksGstin: booksG, name: g.name, count: 0 });
                }
                pairsMap.get(key).count++;
            }
        }

        if (pairsMap.size === 0) { panel.innerHTML = ''; return; }

        const rows = Array.from(pairsMap.values()).map((p, idx) => {
            const prefilledCorrection = gstinCorrections[Fmt.normalizeGstin(p.b2bGstin)]
                || gstinCorrections[Fmt.normalizeGstin(p.booksGstin)]
                || p.b2bGstin; // default: suggest 2B GSTIN (govt source)
            return `<tr>
                <td><strong>${Fmt.escHtml(p.name || '—')}</strong></td>
                <td class="mono" style="color:var(--blue)">${Fmt.escHtml(p.b2bGstin)}<br>
                    <span style="font-size:0.72rem;color:var(--text-muted)">2B (Govt)</span></td>
                <td class="mono" style="color:var(--orange)">${Fmt.escHtml(p.booksGstin)}<br>
                    <span style="font-size:0.72rem;color:var(--text-muted)">Books</span></td>
                <td style="text-align:center">${p.count}</td>
                <td>
                    <input class="form-input mono gstin-correction-input"
                        style="font-size:0.82rem;max-width:220px"
                        data-b2b="${Fmt.escHtml(p.b2bGstin)}"
                        data-books="${Fmt.escHtml(p.booksGstin)}"
                        value="${Fmt.escHtml(prefilledCorrection)}"
                        placeholder="Enter correct GSTIN…">
                </td>
            </tr>`;
        }).join('');

        panel.innerHTML = `
        <div class="card mb-3" style="border-left:3px solid var(--orange)">
            <div class="card-header" style="display:flex;justify-content:space-between;align-items:center">
                <div>
                    <div class="card-title" style="color:var(--orange)">⚠ GSTIN Mismatch Resolution</div>
                    <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px">
                        These invoices matched by Invoice No + Amount but GSTINs differ.
                        Enter the correct GSTIN for each party and click Apply.
                    </div>
                </div>
                <button class="btn btn-primary btn-sm" onclick="ReconcilePage.applyGstinCorrections('${companyId}')">
                    Apply &amp; Re-Reconcile
                </button>
            </div>
            <div class="table-container">
                <table>
                    <thead><tr>
                        <th>Party Name</th>
                        <th>2B GSTIN</th>
                        <th>Books GSTIN</th>
                        <th style="text-align:center">Invoices</th>
                        <th>Corrected GSTIN</th>
                    </tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        </div>`;
    }

    // ── Previous Year 2B Check ────────────────────────────────────────────────

    function py2bKey(companyId) { return 'gst_v2_py2b_' + companyId; }

    function savePrevYear2B(companyId) {
        if (!companyId) return;
        try {
            localStorage.setItem(py2bKey(companyId), JSON.stringify({
                records: prevYear2BRecords,
                mapping: prevYear2BMapping,
                applied: prevYear2BApplied,
            }));
        } catch (_) {}
    }

    function clearPrevYear2B(companyId) {
        if (companyId) localStorage.removeItem(py2bKey(companyId));
    }

    // Called after currentResults is set; re-applies tags so the UI + export are correct
    function restorePrevYear2B(companyId) {
        if (!companyId || !currentResults) return;
        // If module vars already populated (same session, no reload), do nothing
        if (prevYear2BRecords.length > 0 || prevYear2BResults) return;

        let saved;
        try { saved = JSON.parse(localStorage.getItem(py2bKey(companyId))); } catch (_) {}
        if (!saved || !saved.records || saved.records.length === 0) return;

        prevYear2BRecords = saved.records;
        prevYear2BMapping = saved.mapping || {};
        prevYear2BApplied = !!saved.applied;

        // Re-run the match against the freshly computed currentResults
        const lookup = new Map();
        for (const r of prevYear2BRecords) {
            const key = Fmt.normalizeGstin(r.supplierGstin) + '|' + Fmt.normalizeInvoiceNo(r.invoiceNo);
            if (!lookup.has(key)) lookup.set(key, r);
        }
        const found = [], notFound = [];
        for (const g of currentResults.gstinSummary) {
            for (const inv of g.invoices) {
                if (inv.status !== 'not_in_2b') continue;
                const invNo = inv.invoiceNoPR || inv.invoiceNo || '';
                const key   = Fmt.normalizeGstin(g.gstin) + '|' + Fmt.normalizeInvoiceNo(invNo);
                const match = lookup.get(key);
                if (match) {
                    inv.prevYear2BMatch  = true;
                    inv.prevYear2BPeriod = match.returnPeriod;
                    inv.py2b_cgst = match.cgst || 0;
                    inv.py2b_sgst = match.sgst || 0;
                    inv.py2b_igst = match.igst || 0;
                    found.push({ gstin: g.gstin, name: g.name, inv, matchPeriod: Fmt.displayPeriod(match.returnPeriod) });
                } else {
                    inv.prevYear2BMatch = false;
                    notFound.push({ gstin: g.gstin, name: g.name, inv });
                }
            }
        }
        prevYear2BResults = { found, notFound };

        // If the user had previously applied, re-apply the GSTIN statusList updates
        if (prevYear2BApplied) {
            for (const g of currentResults.gstinSummary) {
                const ni2bInvs = g.invoices.filter(inv => inv.status === 'not_in_2b');
                if (ni2bInvs.length === 0) continue;
                const anyMatched = ni2bInvs.some(inv => inv.prevYear2BMatch);
                const allMatched = ni2bInvs.every(inv => inv.prevYear2BMatch);
                if (anyMatched && !g.statusList.includes('prev_year_2b')) g.statusList.push('prev_year_2b');
                if (allMatched) g.statusList = g.statusList.filter(s => s !== 'not_in_2b');
            }
        }
    }

    function renderPrevYear2BPanel(companyId) {
        const panel = document.getElementById('prev-year-2b-panel');
        if (!panel || !currentResults) return;

        // Count Not-in-2B invoices
        let ni2bCount = 0;
        for (const g of currentResults.gstinSummary) {
            for (const inv of g.invoices) {
                if (inv.status === 'not_in_2b') ni2bCount++;
            }
        }
        if (ni2bCount === 0) { panel.innerHTML = ''; return; }

        // If we already have results, render the results view
        if (prevYear2BResults) {
            renderPrevYear2BResults(panel, companyId, ni2bCount);
            return;
        }

        // Determine which sub-view to show
        const hasFileHeaders = prevYear2BFileHeaders.length > 0;
        const hasRecords     = prevYear2BRecords.length > 0;

        // Sub-view: drop zone
        const dropZoneHtml = `
            <div class="drop-zone" id="prev2b-drop-zone"
                 style="padding:28px;text-align:center;border:2px dashed var(--border);border-radius:8px;cursor:pointer"
                 onclick="document.getElementById('prev2b-file-input').click()"
                 ondragover="event.preventDefault()"
                 ondrop="ReconcilePage.handlePrevYear2BDrop(event,'${companyId}')">
                <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="var(--text-muted)" stroke-width="1.5"><path d="M16 4v18M8 14l8-8 8 8"/><path d="M4 26h24"/></svg>
                <div style="margin-top:8px;color:var(--text-muted);font-size:0.85rem">
                    Drop Previous Year GSTR-2B here<br>
                    <span style="font-size:0.78rem">JSON (portal download) · Excel · CSV</span>
                </div>
                <input type="file" id="prev2b-file-input" accept=".json,.xlsx,.xls,.csv" style="display:none"
                       onchange="ReconcilePage.handlePrevYear2BFile(this.files[0],'${companyId}')">
            </div>`;

        const bodyHtml = hasRecords
            // JSON already parsed — show Run button (auto-runs immediately, this is just a fallback)
            ? `<div style="padding:4px 0;color:var(--text-muted);font-size:0.85rem">${prevYear2BRecords.length} records loaded. Running check…</div>`
            : hasFileHeaders
            // Excel/CSV uploaded — show column mapping
            ? `<div style="font-size:0.85rem;font-weight:600;color:var(--text-secondary);margin-bottom:10px">Map columns from your file:</div>
               ${renderPrevYear2BMapping(companyId)}`
            // Nothing uploaded yet — show drop zone
            : dropZoneHtml;

        panel.innerHTML = `
        <div class="card mb-3" style="border-left:3px solid var(--blue)">
            <div class="card-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <div>
                    <div class="card-title" style="color:var(--blue)">
                        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-2px;margin-right:4px"><path d="M8 2v9M5 8l3 3 3-3"/><rect x="2" y="12" width="12" height="2" rx="1"/></svg>
                        Previous Year 2B Check
                    </div>
                    <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px">
                        ${ni2bCount} Not-in-2B invoice${ni2bCount !== 1 ? 's' : ''} found.
                        Upload a previous year GSTR-2B to see if any were reported late by your suppliers.
                    </div>
                </div>
                ${hasFileHeaders && !hasRecords ? `<button class="btn btn-secondary btn-sm" onclick="ReconcilePage.resetPrevYear2B('${companyId}')">✕ Reset</button>` : ''}
            </div>
            <div style="padding:16px">${bodyHtml}</div>
        </div>`;
    }

    function renderPrevYear2BMapping(companyId) {
        const fields = [
            { key: 'supplierGstin', label: 'Supplier GSTIN *' },
            { key: 'invoiceNo',     label: 'Invoice No *' },
            { key: 'returnPeriod',  label: 'Return Period' },
            { key: 'igst',          label: 'IGST' },
            { key: 'cgst',          label: 'CGST' },
            { key: 'sgst',          label: 'SGST' },
        ];
        const rows = fields.map(f => {
            // Pre-select best matching header
            const saved = prevYear2BMapping[f.key] || '';
            const auto  = saved || prevYear2BFileHeaders.find(h =>
                h.toLowerCase().replace(/\W/g,'').includes(f.key.toLowerCase().replace(/\W/g,''))
            ) || '';
            const opts = prevYear2BFileHeaders.map(h =>
                `<option value="${Fmt.escHtml(h)}" ${h === auto ? 'selected' : ''}>${Fmt.escHtml(h)}</option>`
            ).join('');
            const sel = `<select class="form-select form-select-sm" id="py2b-map-${f.key}"><option value="" ${!auto ? 'selected' : ''}>— skip —</option>${opts}</select>`;
            return `<div class="form-row" style="margin-bottom:6px">
                <label class="form-label" style="width:140px;flex-shrink:0">${f.label}</label>
                ${sel}
            </div>`;
        }).join('');
        return `<div>${rows}
            <div class="flex gap-sm" style="margin-top:10px">
                <button class="btn btn-primary btn-sm" onclick="ReconcilePage.applyPrevYear2BMapping('${companyId}')">Apply Mapping &amp; Run Check</button>
                <button class="btn btn-secondary btn-sm" onclick="ReconcilePage.resetPrevYear2B('${companyId}')">Reset</button>
            </div>
        </div>`;
    }

    function renderPrevYear2BResults(panel, companyId, ni2bCount) {
        const { found, notFound } = prevYear2BResults;
        const foundRows = found.map((item, i) => {
            const inv = item.inv;
            const bg = i % 2 === 0 ? '' : 'background:var(--bg-alt)';
            const dIgst = ((inv.books_igst || 0) - (inv.py2b_igst || 0));
            const dCgst = ((inv.books_cgst || 0) - (inv.py2b_cgst || 0));
            const dSgst = ((inv.books_sgst || 0) - (inv.py2b_sgst || 0));
            const diffColor = (dIgst + dCgst + dSgst) > 0.01 ? 'color:var(--red)' : (dIgst + dCgst + dSgst) < -0.01 ? 'color:var(--green)' : '';
            return `<tr style="${bg}">
                <td>${Fmt.escHtml(item.gstin)}</td>
                <td>${Fmt.escHtml(item.name)}</td>
                <td>${Fmt.escHtml(inv.invoiceNoPR || inv.invoiceNo || '')}</td>
                <td class="num">${Fmt.currency(inv.books_cgst)}</td>
                <td class="num">${Fmt.currency(inv.books_sgst)}</td>
                <td class="num">${Fmt.currency(inv.books_igst)}</td>
                <td class="num">${Fmt.currency(inv.py2b_cgst)}</td>
                <td class="num">${Fmt.currency(inv.py2b_sgst)}</td>
                <td class="num">${Fmt.currency(inv.py2b_igst)}</td>
                <td class="num" style="${diffColor}">${dCgst >= 0 ? '+' : ''}${Fmt.currency(dCgst)}</td>
                <td class="num" style="${diffColor}">${dSgst >= 0 ? '+' : ''}${Fmt.currency(dSgst)}</td>
                <td class="num" style="${diffColor}">${dIgst >= 0 ? '+' : ''}${Fmt.currency(dIgst)}</td>
                <td>${Fmt.escHtml(item.matchPeriod || '')}</td>
                <td><span class="badge badge-success">Found in Prev Year 2B</span></td>
            </tr>`;
        }).join('');

        const applyBtn = found.length > 0
            ? prevYear2BApplied
                ? `<span class="badge badge-matched" style="padding:6px 12px;font-size:0.82rem">✓ Applied to Reconciliation</span>`
                : `<button class="btn btn-primary btn-sm" onclick="ReconcilePage.applyPrevYear2BToRecon('${companyId}')">
                       <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-2px;margin-right:4px"><path d="M2 8l4 4 8-8"/></svg>
                       Apply to Reconciliation &amp; Export
                   </button>`
            : '';

        panel.innerHTML = `
        <div class="card mb-3" style="border-left:3px solid ${prevYear2BApplied ? 'var(--green)' : 'var(--blue)'}">
            <div class="card-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <div>
                    <div class="card-title" style="color:${prevYear2BApplied ? 'var(--green)' : 'var(--blue)'}">
                        Previous Year 2B Check — Results
                    </div>
                    <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px">
                        Checked ${ni2bCount} Not-in-2B invoices against ${prevYear2BRecords.length} previous year 2B records
                    </div>
                </div>
                <div class="flex gap-sm">
                    ${applyBtn}
                    <button class="btn btn-secondary btn-sm" onclick="ReconcilePage.resetPrevYear2B('${companyId}')">Reset</button>
                </div>
            </div>

            <!-- Summary badges -->
            <div class="flex gap-sm" style="padding:12px 16px;flex-wrap:wrap">
                <div class="stat-card" style="min-width:140px">
                    <div class="stat-value" style="color:var(--green)">${found.length}</div>
                    <div class="stat-label">Found in Prev Year 2B</div>
                </div>
                <div class="stat-card" style="min-width:140px">
                    <div class="stat-value" style="color:var(--orange)">${notFound.length}</div>
                    <div class="stat-label">Still Not Found</div>
                </div>
            </div>

            ${found.length === 0 ? `
            <div style="padding:16px;color:var(--text-muted);font-size:0.88rem">
                None of the Not-in-2B invoices were found in the previous year 2B.
            </div>` : `
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th rowspan="2">GSTIN</th><th rowspan="2">Supplier</th><th rowspan="2">Invoice No</th>
                            <th colspan="3" class="num" style="text-align:center;background:rgba(34,197,94,0.12)">Books (Current Year)</th>
                            <th colspan="3" class="num" style="text-align:center;background:rgba(59,130,246,0.12)">Previous Year 2B</th>
                            <th colspan="3" class="num" style="text-align:center;background:rgba(251,191,36,0.12)">Difference</th>
                            <th rowspan="2">Found in Period</th><th rowspan="2">Status</th>
                        </tr>
                        <tr>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                            <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                        </tr>
                    </thead>
                    <tbody>${foundRows}</tbody>
                </table>
            </div>`}
        </div>`;
    }

    async function handlePrevYear2BDrop(event, companyId) {
        event.preventDefault();
        const file = event.dataTransfer && event.dataTransfer.files[0];
        if (file) await handlePrevYear2BFile(file, companyId);
    }

    async function handlePrevYear2BFile(file, companyId) {
        if (!file) return;
        const zone = document.getElementById('prev2b-drop-zone');
        if (zone) zone.innerHTML = '<div style="padding:16px;color:var(--text-muted)">Parsing file…</div>';

        try {
            if (file.name.endsWith('.json')) {
                const text = await file.text();
                const json = JSON.parse(text);
                prevYear2BRecords = parsePrevYear2BJSON(json);
                prevYear2BFileHeaders = [];
                prevYear2BFileRows = [];
                prevYear2BMapping = {};
                if (prevYear2BRecords.length === 0) throw new Error('No B2B invoices found in JSON file.');
                App.toast(`Loaded ${prevYear2BRecords.length} records from previous year 2B`, 'success');
                runPrevYear2BMatch(companyId);
            } else {
                // Excel / CSV — need column mapping
                const { headers, rows } = await ExcelUtil.readFile(file);
                prevYear2BFileHeaders = headers;
                prevYear2BFileRows = rows;
                prevYear2BRecords = [];
                prevYear2BMapping = {};
                renderPrevYear2BPanel(companyId);
                // Auto-select dropdowns after render
                setTimeout(() => autoPrevYear2BMapping(), 50);
            }
        } catch (err) {
            App.toast('Error reading file: ' + err.message, 'error');
            renderPrevYear2BPanel(companyId);
        }
    }

    function parsePrevYear2BJSON(json) {
        // Support portal JSON (data.docdata.b2b), older portal (data.b2b), and raw array
        const records = [];
        const data = json.data || json;
        const sections = (data.docdata && data.docdata.b2b) || data.b2b || [];
        for (const supplier of sections) {
            const gstin = (supplier.ctin || supplier.gstin || '').trim().toUpperCase();
            const name  = supplier.tradeName || supplier.name || '';
            for (const inv of (supplier.inv || [])) {
                const period = inv.idt ? mmyyyyFromDate(inv.idt) : (inv.dt ? mmyyyyFromDate(inv.dt) : '');
                records.push({
                    supplierGstin: gstin,
                    supplierName:  name,
                    invoiceNo:     inv.inum || inv.invoiceNo || '',
                    returnPeriod:  inv.rtnprd || period || '',
                    cgst: sumItems(inv.itms, 'cgst'),
                    sgst: sumItems(inv.itms, 'sgst'),
                    igst: sumItems(inv.itms, 'igst'),
                });
            }
        }
        return records;
    }

    function sumItems(itms, field) {
        if (!Array.isArray(itms)) return 0;
        return itms.reduce((s, item) => s + ((item.itm_det && item.itm_det[field]) || 0), 0);
    }

    function mmyyyyFromDate(d) {
        // d could be "25-04-2024" or "2024-04-25"
        if (!d) return '';
        const parts = String(d).split(/[-/]/);
        if (parts.length < 3) return '';
        if (parts[0].length === 4) return parts[1].padStart(2,'0') + parts[0]; // YYYY-MM-DD
        return parts[1].padStart(2,'0') + parts[2]; // DD-MM-YYYY → MMYYYY
    }

    function autoPrevYear2BMapping() {
        const fields = ['supplierGstin','invoiceNo','returnPeriod','igst','cgst','sgst'];
        fields.forEach(f => {
            const sel = document.getElementById('py2b-map-' + f);
            if (!sel) return;
            const match = prevYear2BFileHeaders.find(h =>
                h.toLowerCase().replace(/[\s_\-]/g,'').includes(f.toLowerCase().replace(/[\s_\-]/g,''))
            );
            if (match) sel.value = match;
        });
    }

    function applyPrevYear2BMapping(companyId) {
        const fields = ['supplierGstin','invoiceNo','returnPeriod','igst','cgst','sgst'];
        const mapping = {};
        fields.forEach(f => {
            const sel = document.getElementById('py2b-map-' + f);
            if (sel && sel.value) mapping[f] = sel.value;
        });
        if (!mapping.supplierGstin || !mapping.invoiceNo) {
            App.toast('Please map at least Supplier GSTIN and Invoice No', 'warning');
            return;
        }
        prevYear2BMapping = mapping;
        prevYear2BRecords = prevYear2BFileRows.map(row => {
            const r = {};
            fields.forEach(f => { r[f] = mapping[f] ? (row[mapping[f]] || '') : ''; });
            r.supplierGstin = String(r.supplierGstin).trim().toUpperCase();
            r.invoiceNo     = String(r.invoiceNo).trim();
            r.igst  = parseFloat(r.igst)  || 0;
            r.cgst  = parseFloat(r.cgst)  || 0;
            r.sgst  = parseFloat(r.sgst)  || 0;
            return r;
        }).filter(r => r.supplierGstin || r.invoiceNo);
        runPrevYear2BMatch(companyId);
    }

    function runPrevYear2BMatch(companyId) {
        if (!currentResults || prevYear2BRecords.length === 0) return;

        // Build lookup: normalizedGstin|normalizedInvNo → record
        const lookup = new Map();
        for (const r of prevYear2BRecords) {
            const key = Fmt.normalizeGstin(r.supplierGstin) + '|' + Fmt.normalizeInvoiceNo(r.invoiceNo);
            if (!lookup.has(key)) lookup.set(key, r);
        }

        const found = [], notFound = [];
        for (const g of currentResults.gstinSummary) {
            for (const inv of g.invoices) {
                if (inv.status !== 'not_in_2b') continue;
                const invNo = inv.invoiceNoPR || inv.invoiceNo || '';
                const key   = Fmt.normalizeGstin(g.gstin) + '|' + Fmt.normalizeInvoiceNo(invNo);
                const match = lookup.get(key);
                if (match) {
                    inv.prevYear2BMatch  = true;
                    inv.prevYear2BPeriod = match.returnPeriod;
                    inv.py2b_cgst = match.cgst || 0;
                    inv.py2b_sgst = match.sgst || 0;
                    inv.py2b_igst = match.igst || 0;
                    found.push({ gstin: g.gstin, name: g.name, inv, matchPeriod: Fmt.displayPeriod(match.returnPeriod) });
                } else {
                    inv.prevYear2BMatch = false;
                    notFound.push({ gstin: g.gstin, name: g.name, inv });
                }
            }
        }

        prevYear2BResults = { found, notFound };
        savePrevYear2B(companyId);

        // Re-render GSTIN rows so expanded invoice rows show the updated status
        renderGSTINRows();

        const panel = document.getElementById('prev-year-2b-panel');
        if (panel) {
            const ni2bCount = found.length + notFound.length;
            renderPrevYear2BResults(panel, companyId, ni2bCount);
        }
        App.toast(`Previous Year 2B Check: ${found.length} matched, ${notFound.length} still not found`, found.length > 0 ? 'success' : 'info');
    }

    function resetPrevYear2B(companyId) {
        // Reverse any applied effects on GSTIN statusLists
        if (prevYear2BApplied && currentResults) {
            for (const g of currentResults.gstinSummary) {
                g.statusList = g.statusList.filter(s => s !== 'prev_year_2b');
                for (const inv of g.invoices) {
                    if (inv.prevYear2BMatch) {
                        inv.prevYear2BMatch  = false;
                        inv.prevYear2BPeriod = '';
                        inv.py2b_cgst = undefined;
                        inv.py2b_sgst = undefined;
                        inv.py2b_igst = undefined;
                        if (!g.statusList.includes('not_in_2b')) g.statusList.push('not_in_2b');
                    }
                }
            }
        }
        prevYear2BRecords     = [];
        prevYear2BResults     = null;
        prevYear2BFileHeaders = [];
        prevYear2BFileRows    = [];
        prevYear2BMapping     = {};
        prevYear2BApplied     = false;
        clearPrevYear2B(companyId);
        renderGSTINRows();
        renderPrevYear2BPanel(companyId);
    }

    function applyPrevYear2BToRecon(companyId) {
        if (!prevYear2BResults || prevYear2BResults.found.length === 0) {
            App.toast('No matched invoices to apply', 'warning');
            return;
        }
        if (prevYear2BApplied) {
            App.toast('Already applied to reconciliation', 'info');
            return;
        }

        // Update each GSTIN's statusList based on whether its not_in_2b invoices are all matched
        for (const g of currentResults.gstinSummary) {
            const ni2bInvs = g.invoices.filter(inv => inv.status === 'not_in_2b');
            if (ni2bInvs.length === 0) continue;
            const allMatched = ni2bInvs.every(inv => inv.prevYear2BMatch);
            const anyMatched = ni2bInvs.some(inv => inv.prevYear2BMatch);
            if (anyMatched) {
                if (!g.statusList.includes('prev_year_2b')) g.statusList.push('prev_year_2b');
            }
            if (allMatched) {
                // All not_in_2b for this GSTIN are accounted for — remove not_in_2b badge
                g.statusList = g.statusList.filter(s => s !== 'not_in_2b');
            }
        }

        prevYear2BApplied = true;
        savePrevYear2B(companyId);
        renderGSTINRows();

        // Re-render the results panel to show applied state
        const panel = document.getElementById('prev-year-2b-panel');
        if (panel) {
            const ni2bCount = prevYear2BResults.found.length + prevYear2BResults.notFound.length;
            renderPrevYear2BResults(panel, companyId, ni2bCount);
        }
        App.toast(`Applied: ${prevYear2BResults.found.length} invoices marked as Matched in Last Year 2B`, 'success');
    }

    // ── GSTIN Mismatch Resolution ─────────────────────────────────────────────

    function applyGstinCorrections(companyId) {
        const inputs = document.querySelectorAll('.gstin-correction-input');
        let count = 0;
        inputs.forEach(inp => {
            const corrected = inp.value.trim().toUpperCase();
            if (!corrected) return;
            const b2bG   = Fmt.normalizeGstin(inp.dataset.b2b);
            const booksG = Fmt.normalizeGstin(inp.dataset.books);
            if (corrected !== b2bG)   { gstinCorrections[b2bG]   = corrected; count++; }
            if (corrected !== booksG) { gstinCorrections[booksG] = corrected; count++; }
        });
        if (count === 0) {
            App.toast('No corrections to apply — the input already matches the pre-filled GSTIN', 'warning');
            return;
        }
        // Use module-level wizard state as authoritative period source
        const pFrom = wizardPeriodFrom;
        const pTo   = wizardPeriodTo;
        const pMode = wizardMode === 'annual' ? 'annual' : 'monthly';
        if (!pFrom && !pTo) {
            App.toast('Period not set — please re-run the reconciliation wizard first', 'warning');
            return;
        }
        App.toast('Applying GSTIN corrections and re-running reconciliation…', 'info', 2500);
        render(document.getElementById('page-content'), companyId, pFrom, pTo, pMode, false);
    }

    function onSearch(val) {
        searchQuery = val;
        renderGSTINRows();
    }

    function onFilter(val) {
        filterStatus = val;
        renderGSTINRows();
    }

    function sanitize(s) {
        return String(s).replace(/[^a-zA-Z0-9]/g, '_');
    }

    // ── Tab Switching ─────────────────────────────────────────────────────────

    function switchTab(tab) {
        activeReconTab = tab;
        const b2bBtn    = document.getElementById('tab-b2b-btn');
        const importBtn = document.getElementById('tab-import-btn');
        const b2bDiv    = document.getElementById('recon-tab-b2b');
        const importDiv = document.getElementById('recon-tab-import');
        if (!b2bDiv || !importDiv) return;

        if (tab === 'b2b') {
            b2bDiv.classList.remove('hidden');
            importDiv.classList.add('hidden');
            if (b2bBtn)    b2bBtn.classList.add('active');
            if (importBtn) importBtn.classList.remove('active');
        } else {
            b2bDiv.classList.add('hidden');
            importDiv.classList.remove('hidden');
            if (b2bBtn)    b2bBtn.classList.remove('active');
            if (importBtn) importBtn.classList.add('active');
            // Lazy render
            if (!importDiv.dataset.rendered) {
                renderImportTab(importDiv);
                importDiv.dataset.rendered = '1';
            }
        }
    }

    // ── Import Reconciliation Tab ─────────────────────────────────────────────

    function renderImportTab(container) {
        if (!importResults) {
            container.innerHTML = `
            <div class="empty-state" style="padding:48px">
                <div class="empty-state-icon">
                    <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5">
                        <rect x="4" y="4" width="48" height="48" rx="8"/>
                        <path d="M14 28h28M28 14v28"/>
                    </svg>
                </div>
                <div class="empty-state-title">No Import Data</div>
                <div class="empty-state-text">No IMPG / IMPGSEZ records were found in the uploaded GSTR-2B file, and no Import Purchase Register was uploaded.</div>
                <button class="btn btn-primary" onclick="ReconcilePage.startNew(App.getActiveCompany())">← Upload Import Data</button>
            </div>`;
            return;
        }

        const s = importResults.summary;
        let importFilter = '';
        let importSearch = '';

        const STATUS_LABELS_IMP = {
            matched:      'Matched',
            mismatch:     'Mismatch in IGST',
            not_in_books: 'Not in Books',
            not_in_2b:    'Not in 2B',
        };
        const STATUS_CLASS_IMP = {
            matched:      'badge-matched',
            mismatch:     'badge-mismatch',
            not_in_books: 'badge-not-in-books',
            not_in_2b:    'badge-not-in-2b',
        };

        const renderImportRows = () => {
            const tbody = document.getElementById('import-tbody');
            if (!tbody) return;
            const q = importSearch.toLowerCase();
            const filtered = importResults.rows.filter(r => {
                if (importFilter && r.status !== importFilter) return false;
                if (q && !r.boeNo.toLowerCase().includes(q) && !r.portCode.toLowerCase().includes(q)) return false;
                return true;
            });
            const countEl = document.getElementById('import-count');
            if (countEl) countEl.textContent = `${filtered.length} of ${importResults.rows.length} BOEs`;

            if (filtered.length === 0) {
                tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text-muted)">No records match the filter.</td></tr>`;
                return;
            }

            tbody.innerHTML = filtered.map(r => {
                const tagId   = GSTDb.importTags.tagId(App.getActiveCompany(), wizardPeriodFrom || '', r.boeNo);
                const tagRec  = importTagMap[tagId];
                const curTag  = tagRec ? tagRec.tag : '';

                const IMPORT_TAGS = [
                    { value: '',                  label: '— Untagged —' },
                    { value: 'goods_in_transit',  label: 'Goods in Transit' },
                    { value: 'further_months',    label: 'Taken in Further Months' },
                    { value: 'ineligible',        label: 'Ineligible' },
                    { value: 'not_to_be_taken',   label: 'Not to be Taken' },
                ];
                const IMPORT_TAG_BADGE = {
                    goods_in_transit: 'badge-info',
                    further_months:   'badge-warning',
                    ineligible:       'badge-danger',
                    not_to_be_taken:  'badge-muted',
                };

                const showTag = r.status === 'not_in_books' || r.status === 'not_in_2b' || r.status === 'mismatch';
                const tagCell = showTag
                    ? `<select class="form-select tag-select" style="font-size:0.78rem"
                            data-boe="${Fmt.escHtml(r.boeNo)}"
                            onchange="ReconcilePage.saveImportTag(this,'${App.getActiveCompany()}','${wizardPeriodFrom || ''}')">
                            ${IMPORT_TAGS.map(t => `<option value="${t.value}" ${curTag===t.value?'selected':''}>${t.label}</option>`).join('')}
                        </select>`
                    : `<span class="badge badge-matched" style="font-size:0.72rem">—</span>`;

                return `<tr class="inv-row inv-${r.status}">
                    <td class="mono">${Fmt.escHtml(r.boeNo)}</td>
                    <td>${r.boeDate || '—'}</td>
                    <td>${Fmt.escHtml(r.portCode || '—')}</td>
                    <td><span class="badge" style="font-size:0.7rem;background:rgba(99,102,241,0.15);color:#818cf8">${Fmt.escHtml(r.sourceSheet || 'IMPG')}</span></td>
                    <td class="num">${r.b2b_igst !== null ? Fmt.currency(r.b2b_igst) : '<span class="text-muted">—</span>'}</td>
                    <td class="num">${r.books_igst !== null ? Fmt.currency(r.books_igst) : '<span class="text-muted">—</span>'}</td>
                    ${r.diff_igst !== null ? Fmt.diffCell(r.diff_igst) : '<td class="num text-muted">—</td>'}
                    <td><span class="badge ${STATUS_CLASS_IMP[r.status]||''}">${STATUS_LABELS_IMP[r.status]||r.status}</span></td>
                    <td>${tagCell}</td>
                </tr>`;
            }).join('');
        };

        container.innerHTML = `
        <!-- Import summary -->
        <div class="stats-grid" style="grid-template-columns:repeat(5,1fr);margin-bottom:16px">
            <div class="stat-card blue"><div class="stat-label">Total BOEs</div><div class="stat-value">${s.total}</div></div>
            <div class="stat-card green"><div class="stat-label">Matched</div><div class="stat-value">${s.matched}</div><div class="stat-detail">${s.matchPct}%</div></div>
            <div class="stat-card orange"><div class="stat-label">IGST Mismatch</div><div class="stat-value">${s.mismatches}</div></div>
            <div class="stat-card red"><div class="stat-label">Not in Books</div><div class="stat-value">${s.notInBooks}</div></div>
            <div class="stat-card yellow"><div class="stat-label">Not in 2B</div><div class="stat-value">${s.notIn2B}</div></div>
        </div>

        <!-- IGST Summary row -->
        <div class="card mb-3">
            <div class="table-container">
                <table>
                    <thead><tr>
                        <th></th>
                        <th class="num">IGST (from 2B)</th>
                        <th class="num">IGST (Books)</th>
                        <th class="num">Difference</th>
                    </tr></thead>
                    <tbody>
                        <tr>
                            <td><strong>Import of Goods (BOE)</strong></td>
                            <td class="num">${Fmt.currency(s.b2b_igst)}</td>
                            <td class="num">${Fmt.currency(s.books_igst)}</td>
                            ${Fmt.diffCell(s.diff_igst)}
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>

        <!-- Filter toolbar -->
        <div class="toolbar mb-2">
            <input class="form-input" id="import-search" placeholder="Search BOE No or Port Code…" style="max-width:280px"
                oninput="ReconcilePage.onImportSearch(this.value)">
            <select class="form-select" id="import-filter" style="max-width:200px"
                onchange="ReconcilePage.onImportFilter(this.value)">
                <option value="">All Statuses</option>
                <option value="mismatch">IGST Mismatch</option>
                <option value="not_in_books">Not in Books</option>
                <option value="not_in_2b">Not in 2B</option>
                <option value="matched">Matched</option>
            </select>
            <span class="toolbar-count" id="import-count"></span>
        </div>

        <!-- BOE Table -->
        <div class="card">
            <div class="table-container">
                <table id="import-table">
                    <thead><tr>
                        <th>BOE Number</th>
                        <th>BOE Date</th>
                        <th>Port Code</th>
                        <th>Source</th>
                        <th class="num">2B IGST</th>
                        <th class="num">Books IGST</th>
                        <th class="num">Diff IGST</th>
                        <th>Status</th>
                        <th style="min-width:200px">Tag (Pending)</th>
                    </tr></thead>
                    <tbody id="import-tbody"></tbody>
                </table>
            </div>
        </div>`;

        renderImportRows();

        // Store renderImportRows for the search/filter handlers
        container._renderRows = renderImportRows;
        container._setFilter = (v) => { importFilter = v; renderImportRows(); };
        container._setSearch = (v) => { importSearch = v; renderImportRows(); };
    }

    function onImportSearch(val) {
        const d = document.getElementById('recon-tab-import');
        if (d && d._setSearch) d._setSearch(val);
    }

    function onImportFilter(val) {
        const d = document.getElementById('recon-tab-import');
        if (d && d._setFilter) d._setFilter(val);
    }

    async function saveImportTag(selectEl, companyId, period) {
        const boeNo = selectEl.dataset.boe;
        const tag   = selectEl.value;
        try {
            if (tag) {
                const rec = await GSTDb.importTags.save(companyId, period, boeNo, tag, '');
                importTagMap[rec.id] = rec;
            } else {
                await GSTDb.importTags.remove(companyId, period, boeNo);
                const tagId = GSTDb.importTags.tagId(companyId, period, boeNo);
                delete importTagMap[tagId];
            }
            selectEl.style.background = tag ? 'var(--bg-card)' : 'var(--bg-main)';
            App.toast('Tag saved', 'success', 1500);
        } catch (err) {
            App.toast('Tag save failed: ' + err.message, 'error');
        }
    }

    // ── Carry-Forward Credits Panel ────────────────────────────────────────

    function renderCFPanel(container, cfQueue, targetPeriod, companyId) {
        const totalCGST = cfQueue.reduce((s, i) => s + (i.cgst || 0), 0);
        const totalSGST = cfQueue.reduce((s, i) => s + (i.sgst || 0), 0);
        const totalIGST = cfQueue.reduce((s, i) => s + (i.igst || 0), 0);

        container.innerHTML = `
        <div class="card mt-3 cf-panel">
            <div class="card-header">
                <div>
                    <div class="card-title">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-2px;margin-right:6px">
                            <path d="M2 8h9M8 5l3 3-3 3"/><circle cx="4" cy="4" r="2"/>
                        </svg>
                        Available Carried-Forward Credits
                    </div>
                    <div class="card-subtitle">${cfQueue.length} invoice(s) from prior months tagged "To be Taken in Further Months" — claim them into ${Fmt.displayPeriod(targetPeriod)}</div>
                </div>
                <div class="flex gap-sm">
                    <div style="font-size:0.8rem;color:var(--text-muted)">
                        CGST ${Fmt.currency(totalCGST)} &nbsp;|&nbsp; SGST ${Fmt.currency(totalSGST)} &nbsp;|&nbsp; IGST ${Fmt.currency(totalIGST)}
                    </div>
                    <button class="btn btn-primary btn-sm" onclick="ReconcilePage.claimAll('${companyId}', '${targetPeriod}')">Claim All</button>
                </div>
            </div>
            <div class="table-container">
                <table id="cf-table">
                    <thead><tr>
                        <th>Orig. Period</th>
                        <th>GSTIN</th>
                        <th>Supplier</th>
                        <th>Invoice No</th>
                        <th>Date</th>
                        <th class="num">CGST</th>
                        <th class="num">SGST</th>
                        <th class="num">IGST</th>
                        <th>Action</th>
                    </tr></thead>
                    <tbody>
                        ${cfQueue.map(inv => `
                        <tr id="cf-row-${sanitize(inv._tagId)}">
                            <td><span class="badge badge-info">${Fmt.displayPeriod(inv._originalPeriod)}</span></td>
                            <td class="mono">${Fmt.escHtml(inv.supplierGstin || '')}</td>
                            <td>${Fmt.escHtml(Fmt.truncate(inv.supplierName || '', 20))}</td>
                            <td>${Fmt.escHtml(inv.invoiceNo || '')}</td>
                            <td>${inv.invoiceDate || '—'}</td>
                            <td class="num">${Fmt.currency(inv.cgst)}</td>
                            <td class="num">${Fmt.currency(inv.sgst)}</td>
                            <td class="num">${Fmt.currency(inv.igst)}</td>
                            <td>
                                <button class="btn btn-primary btn-sm"
                                    onclick="ReconcilePage.claimOne('${companyId}', '${targetPeriod}', '${Fmt.escHtml(inv._tagId)}', '${Fmt.escHtml(inv._originalPeriod)}', '${Fmt.escHtml(inv.supplierGstin)}', '${Fmt.escHtml(inv.invoiceNo)}', this)">
                                    Claim
                                </button>
                            </td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
    }

    async function claimOne(companyId, targetPeriod, tagId, originalPeriod, gstin, invoiceNo, btn) {
        if (btn) { btn.disabled = true; btn.textContent = '…'; }
        try {
            await GSTDb.tags.claim(companyId, originalPeriod, gstin, invoiceNo, targetPeriod);
            // Remove row from CF panel
            const row = document.getElementById(`cf-row-${sanitize(tagId)}`);
            if (row) row.remove();
            App.toast(`Invoice ${invoiceNo} claimed into ${Fmt.displayPeriod(targetPeriod)}`, 'success');
        } catch (err) {
            App.toast(`Claim failed: ${err.message}`, 'error');
            if (btn) { btn.disabled = false; btn.textContent = 'Claim'; }
        }
    }

    async function claimAll(companyId, targetPeriod) {
        const rows = document.querySelectorAll('#cf-table tbody tr');
        if (rows.length === 0) return;
        if (!confirm(`Claim all ${rows.length} invoice(s) into ${Fmt.displayPeriod(targetPeriod)}?`)) return;

        // Extract data from DOM
        const btns = document.querySelectorAll('#cf-table tbody tr button');
        btns.forEach(b => { b.disabled = true; b.textContent = '…'; });

        const queue = await GSTDb.tags.getCarryForwardQueue(companyId);
        const targets = queue.filter(t => t.period < targetPeriod);
        let claimed = 0;
        for (const t of targets) {
            try {
                await GSTDb.tags.claim(companyId, t.period, t.supplierGstin, t.invoiceNo, targetPeriod);
                claimed++;
            } catch(e) {}
        }

        App.toast(`${claimed} invoice(s) claimed into ${Fmt.displayPeriod(targetPeriod)}`, 'success');

        // Hide CF panel
        const panel = document.getElementById('cf-panel-container');
        if (panel) panel.innerHTML = `<div class="card mt-3" style="padding:16px;color:var(--green)">✓ All carried-forward credits claimed into ${Fmt.displayPeriod(targetPeriod)}</div>`;
    }

    function saveSnapshot(periodLabel) {
        if (!currentResults) { App.toast('No reconciliation data to save', 'warning'); return; }
        var mode = wizardMode === 'annual' ? 'annual' : 'monthly';
        App.saveReconSnapshot(currentResults, periodLabel, wizardPeriodFrom, wizardPeriodTo, mode, true);
    }

    function startNew(companyId) {
        showWizard(document.getElementById('page-content'), companyId);
    }

    return {
        render, toggleExpand, onSearch, onFilter, applyGstinCorrections,
        getGstinCorrections: () => gstinCorrections,
        claimOne, claimAll, saveSnapshot,
        // Wizard
        startNew, setWizardMode, openPrepared,
        wizardNext1, wizardNext2, wizardNext3, wizardNext4, wizardBack,
        apply2BMapping, switch2BTab,
        toggle2BSheet, manualAssign2BSheet, confirm2BSheetSelection, reset2BToDropZone, reset2BToSheetSelect,
        applyPRMapping, applyImportMapping,
        // Import tab
        switchTab, onImportSearch, onImportFilter, saveImportTag,
        // Previous Year 2B Check
        handlePrevYear2BDrop, handlePrevYear2BFile, applyPrevYear2BMapping,
        runPrevYear2BMatch, resetPrevYear2B, applyPrevYear2BToRecon,
        getPrevYear2BState: () => ({ records: prevYear2BRecords, applied: prevYear2BApplied }),
    };
})();
