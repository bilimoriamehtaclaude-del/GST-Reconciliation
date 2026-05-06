/**
 * app.js — Router, company selector, global utilities
 *
 * Period selection is handled entirely by the Reconciliation wizard.
 * The topbar shows only a read-only period badge when results are active.
 */

const App = (() => {
    let activeCompanyId = '';
    let periodFrom = '';
    let periodTo   = '';
    let activeMode = 'monthly';   // 'monthly' | 'annual' — set by wizard
    let currentPage = 'companies';

    const PAGES = {
        'companies':      { title: 'Companies',                       render: (c) => CompaniesPage.render(c) },
        'reconcile':      { title: 'Reconciliation',                  render: (c) => ReconcilePage.render(c, activeCompanyId, periodFrom, periodTo, activeMode) },
        'pending-credit': { title: 'Pending Credit',                  render: (c) => PendingCreditPage.render(c, activeCompanyId, periodFrom, periodTo, activeMode) },
        'recon-history':  { title: 'Reconciliation History',          render: (c) => ReconHistoryPage.render(c, activeCompanyId) },
        'data-backup':    { title: 'Backup & Restore',                render: (c) => DataBackupPage.render(c) },
        // Upload pages kept for direct access from reconcile wizard; not in sidebar
        'upload-2b':      { title: 'Upload GSTR 2B',                  render: (c) => Upload2BPage.render(c, activeCompanyId) },
        'upload-pr':      { title: 'Upload Books (Purchase Register)', render: (c) => UploadPRPage.render(c, activeCompanyId) },
        'upload-3b':      { title: 'Upload GSTR 3B',                  render: (c) => Upload3BPage.render(c, activeCompanyId) },
    };

    async function init() {
        await GSTDb.open();

        // Check if backend storage is configured; redirect to setup if not
        try {
            const cfg = await fetch('/api/config').then(r => r.json());
            if (!cfg.configured) {
                showSetupPage();
                return;
            }
        } catch (_) {
            // Server may not be running; continue as best-effort
        }

        activeCompanyId = localStorage.getItem('gst_v2_activeCompany') || '';
        activeMode = 'monthly';
        periodFrom = '';
        periodTo   = '';

        // Sidebar toggle
        document.getElementById('sidebar-toggle')?.addEventListener('click', () => {
            document.getElementById('sidebar')?.classList.toggle('collapsed');
        });

        // Nav links
        document.querySelectorAll('.nav-item[data-page]').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                navigate(link.dataset.page);
            });
        });

        // Company selector — changing company always goes to reconcile wizard
        document.getElementById('company-selector')?.addEventListener('change', (e) => {
            setActiveCompany(e.target.value);
            navigate('reconcile');
        });

        // Export button
        document.getElementById('btn-export')?.addEventListener('click', handleExport);

        // Modal overlay click
        document.getElementById('modal-overlay')?.addEventListener('click', (e) => {
            if (e.target.id === 'modal-overlay') closeModal();
        });

        // Hash nav
        window.addEventListener('hashchange', () => {
            const page = window.location.hash.replace('#', '') || 'companies';
            if (PAGES[page] && page !== currentPage) navigate(page);
        });

        await refreshCompanySelector();

        const initial = window.location.hash.replace('#', '') || 'companies';
        navigate(PAGES[initial] ? initial : 'companies');
    }

    // ── Setup page ────────────────────────────────────────────────────────

    function showSetupPage() {
        document.getElementById('sidebar')?.classList.add('hidden');
        document.getElementById('page-content').innerHTML = '';
        document.querySelector('.topbar-right')?.style && (document.querySelector('.topbar-right').style.display = 'none');
        document.getElementById('page-title').textContent = 'Initial Setup';
        SetupPage.render(document.getElementById('page-content'));
    }

    // ── Period badge (topbar read-only display) ───────────────────────────

    function setPeriodBadge(text, mode) {
        // mode: 'monthly' | 'annual' — controls pending credit nav visibility
        if (mode) {
            activeMode = mode;
            var pcNav = document.getElementById('nav-pending-credit');
            if (pcNav) pcNav.style.display = mode === 'annual' ? 'none' : '';
        }
        const badge = document.getElementById('topbar-period-badge');
        const exportBtn = document.getElementById('btn-export');
        if (!badge) return;
        if (text) {
            badge.textContent = text;
            badge.classList.remove('hidden');
            if (exportBtn) exportBtn.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
            if (exportBtn) exportBtn.classList.add('hidden');
        }
    }

    // kept for back-compat calls from wizard
    function setMode(mode) {
        activeMode = mode;
        var pcNav = document.getElementById('nav-pending-credit');
        if (pcNav) pcNav.style.display = mode === 'annual' ? 'none' : '';
    }

    // ── Navigation ────────────────────────────────────────────────────────

    function navigate(page) {
        if (!PAGES[page]) page = 'companies';
        currentPage = page;
        window.location.hash = page;

        document.querySelectorAll('.nav-item[data-page]').forEach(el => {
            el.classList.toggle('active', el.dataset.page === page);
        });

        document.getElementById('page-title').textContent = PAGES[page].title;

        // Clear period badge when leaving reconcile results
        if (page !== 'reconcile') setPeriodBadge('');

        const content = document.getElementById('page-content');
        content.scrollTop = 0;
        PAGES[page].render(content);
    }

    // ── Company / Period selectors ────────────────────────────────────────

    async function refreshCompanySelector() {
        const companies = await GSTDb.companies.getAll();
        const sel = document.getElementById('company-selector');
        if (!sel) return;

        sel.innerHTML = '<option value="">— Select Company —</option>' +
            companies.map(c =>
                `<option value="${c.id}" ${c.id === activeCompanyId ? 'selected' : ''}>${escHtml(c.name)}${c.gstin ? ` (${c.gstin})` : ''}</option>`
            ).join('');

        if (activeCompanyId && !companies.find(c => c.id === activeCompanyId)) {
            activeCompanyId = companies.length > 0 ? companies[0].id : '';
            localStorage.setItem('gst_v2_activeCompany', activeCompanyId);
            sel.value = activeCompanyId;
        }
    }

    function setActiveCompany(id) {
        activeCompanyId = id;
        localStorage.setItem('gst_v2_activeCompany', id);
        const sel = document.getElementById('company-selector');
        if (sel) sel.value = id;
        periodFrom = '';
        periodTo   = '';
        setPeriodBadge('');
    }

    function getActiveCompany() { return activeCompanyId; }
    function getActivePeriod()  { return periodFrom; }  // back-compat
    function getPeriodRange()   { return { from: periodFrom, to: periodTo }; }
    function getMode()          { return activeMode; }

    // ── Save reconciliation snapshot ──────────────────────────────────────

    // periodFrom/periodTo/mode can be passed explicitly from the wizard
    // (App-level vars stay '' since the wizard manages its own period state)
    // showToast=false for auto-saves triggered by renderResults
    async function saveReconSnapshot(results, periodLabel, pFrom, pTo, pMode, showToast) {
        if (!activeCompanyId) return;
        var from = pFrom !== undefined ? pFrom : periodFrom;
        var to   = pTo   !== undefined ? pTo   : periodTo;
        var mode = pMode !== undefined ? pMode : activeMode;
        // Keep App state in sync so Export and period badge work correctly
        periodFrom = from;
        periodTo   = to;
        if (mode) { activeMode = mode; }
        try {
            const fyLabel = mode === 'annual' ? periodLabel : '';
            await GSTDb.history.save(activeCompanyId, {
                mode:        mode,
                periodFrom:  from,
                periodTo:    to,
                fyLabel,
                periodLabel,
                summary:     results.summary,
                gstinSummary:results.gstinSummary,
            });
            if (showToast) toast('Reconciliation snapshot saved to History', 'success');
        } catch (err) {
            if (showToast) toast(`Save failed: ${err.message}`, 'error');
        }
    }

    // ── Export ────────────────────────────────────────────────────────────

    async function handleExport() {
        if (!activeCompanyId) { toast('Please select a company first', 'warning'); return; }
        showExportModal(currentPage === 'pending-credit' ? 'pending-credit' : 'reconcile');
    }

    function showExportModal(type) {
        const modal   = document.getElementById('modal-content');
        const overlay = document.getElementById('modal-overlay');

        GSTDb.getDistinctPeriods(activeCompanyId).then(periods => {
            const opts = `<option value="">All</option>` +
                periods.map(p => `<option value="${p}">${Fmt.displayPeriod(p)}</option>`).join('');
            modal.innerHTML = `
            <div class="modal-header">
                <h2 class="modal-title">Export to Excel</h2>
                <button class="modal-close" onclick="App.closeModal()">&times;</button>
            </div>
            <div style="padding: 20px 24px;">
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">From Period</label>
                        <select class="form-select" id="export-period-from">${opts}</select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">To Period</label>
                        <select class="form-select" id="export-period-to">${opts}</select>
                    </div>
                </div>
                <p style="font-size:0.78rem;color:var(--text-muted);margin-top:4px">Leave blank to export all periods.</p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-secondary" onclick="App.closeModal()">Cancel</button>
                <button class="btn btn-primary" id="btn-do-export">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 11v2a1 1 0 001 1h10a1 1 0 001-1v-2M8 2v9M5 8l3 3 3-3"/></svg>
                    Download Excel
                </button>
            </div>`;

            document.getElementById('export-period-from').value = periodFrom;
            document.getElementById('export-period-to').value   = periodTo;
            overlay.classList.remove('hidden');

            document.getElementById('btn-do-export').addEventListener('click', async () => {
                const from = document.getElementById('export-period-from').value;
                const to   = document.getElementById('export-period-to').value;
                closeModal();
                await doExport(type, from, to);
            });
        });
    }

    async function doExport(type, from, to) {
        try {
            toast('Preparing export...', 'info');
            const company = await GSTDb.companies.get(activeCompanyId);
            const rangeLabel = from && to ? `${from}_to_${to}` : from ? `from_${from}` : to ? `to_${to}` : 'All';

            if (type === 'reconcile') {
                let [b2bAll, pr, g3b, importPrAll] = await Promise.all([
                    fetchByRange(GSTDb.gstr2b,    activeCompanyId, from, to),
                    fetchByRange(GSTDb.pr,         activeCompanyId, from, to),
                    GSTDb.gstr3b.getByCompany(activeCompanyId),
                    fetchByRange(GSTDb.importPr,   activeCompanyId, from, to),
                ]);
                if (b2bAll.length === 0 && pr.length === 0) { toast('No data to export', 'warning'); return; }
                // Apply any GSTIN corrections confirmed by the user in the mismatch resolution panel
                const gstinCorrections = ReconcilePage.getGstinCorrections();
                if (Object.keys(gstinCorrections).length > 0) {
                    const fix = r => {
                        const c = gstinCorrections[Fmt.normalizeGstin(r.supplierGstin)];
                        return c ? Object.assign({}, r, { supplierGstin: c }) : r;
                    };
                    b2bAll = b2bAll.map(fix);
                    pr     = pr.map(fix);
                }
                const impg2B = b2bAll.filter(r => r.invoiceType === 'IMPG' || r.invoiceType === 'IMPGSEZ');
                const b2b    = b2bAll.filter(r => r.invoiceType !== 'IMPG' && r.invoiceType !== 'IMPGSEZ');
                const results = ReconciliationEngine.reconcile(b2b, pr, g3b);

                // Re-apply Previous Year 2B tags if user had applied them
                const py2bState = ReconcilePage.getPrevYear2BState();
                if (py2bState.applied && py2bState.records.length > 0) {
                    const lookup = new Map();
                    for (const r of py2bState.records) {
                        const key = Fmt.normalizeGstin(r.supplierGstin) + '|' + Fmt.normalizeInvoiceNo(r.invoiceNo);
                        if (!lookup.has(key)) lookup.set(key, r);
                    }
                    for (const g of results.gstinSummary) {
                        let anyMatched = false, allMatched = true;
                        const ni2bInvs = g.invoices.filter(inv => inv.status === 'not_in_2b');
                        for (const inv of ni2bInvs) {
                            const invNo = inv.invoiceNoPR || inv.invoiceNo || '';
                            const key   = Fmt.normalizeGstin(g.gstin) + '|' + Fmt.normalizeInvoiceNo(invNo);
                            const match = lookup.get(key);
                            if (match) {
                                inv.prevYear2BMatch  = true;
                                inv.prevYear2BPeriod = match.returnPeriod || '';
                                inv.py2b_cgst = match.cgst || 0;
                                inv.py2b_sgst = match.sgst || 0;
                                inv.py2b_igst = match.igst || 0;
                                anyMatched = true;
                            } else {
                                allMatched = false;
                            }
                        }
                        if (ni2bInvs.length > 0 && anyMatched) {
                            if (!g.statusList.includes('prev_year_2b')) g.statusList.push('prev_year_2b');
                            if (allMatched) g.statusList = g.statusList.filter(s => s !== 'not_in_2b');
                        }
                    }
                }

                const importResults = (impg2B.length > 0 || importPrAll.length > 0)
                    ? ImportReconciliationEngine.reconcile(impg2B, importPrAll)
                    : null;
                const py2bRecords = (py2bState.applied && py2bState.records.length > 0) ? py2bState.records : null;
                const fileName = await ExcelUtil.exportReconciliation(results, company, rangeLabel, importResults, b2b, pr, py2bRecords);
                if (fileName) toast(`Exported: ${fileName}`, 'success');

            } else if (type === 'pending-credit') {
                const fileName = await PendingCreditPage.exportToExcel(activeCompanyId, from, to, company);
                if (fileName) toast(`Exported: ${fileName}`, 'success');
            }
        } catch (err) {
            toast(`Export failed: ${err.message}`, 'error');
        }
    }

    async function fetchByRange(store, companyId, from, to) {
        const all = await store.getByCompany(companyId);
        if (!from && !to) return all;
        // MMYYYY is not lexicographically sortable cross-year; convert to YYYYMM
        const toYM = p => p ? p.slice(2) + p.slice(0, 2) : '';
        const cFrom = toYM(from), cTo = toYM(to);
        return all.filter(r => {
            const p = r.returnPeriod || r.period || '';
            if (!p) return false;
            const cp = toYM(p);
            if (cFrom && cp < cFrom) return false;
            if (cTo   && cp > cTo)   return false;
            return true;
        });
    }

    // ── Modal ─────────────────────────────────────────────────────────────

    function openModal(html) {
        document.getElementById('modal-content').innerHTML = html;
        document.getElementById('modal-overlay').classList.remove('hidden');
    }

    function closeModal() {
        document.getElementById('modal-overlay')?.classList.add('hidden');
    }

    // ── Toast ─────────────────────────────────────────────────────────────

    function toast(message, type = 'info', duration = 4000) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const icons = { success: '✓', error: '✗', warning: '!', info: 'i' };
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.innerHTML = `
            <span class="toast-icon">${icons[type] || 'i'}</span>
            <span class="toast-message">${escHtml(message)}</span>
            <button class="toast-close" onclick="this.closest('.toast').remove()">×</button>`;
        container.appendChild(el);
        setTimeout(() => {
            el.classList.add('hiding');
            setTimeout(() => el.remove(), 300);
        }, duration);
    }

    function escHtml(str) {
        const d = document.createElement('div');
        d.textContent = str || '';
        return d.innerHTML;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        navigate, getActiveCompany, getActivePeriod, getPeriodRange, getMode,
        setActiveCompany, setMode, setPeriodBadge,
        refreshCompanySelector,
        saveReconSnapshot,
        openModal, closeModal, toast,
    };
})();
