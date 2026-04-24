/**
 * pending-credit.js — Pending Credit Section
 *
 * Shows 2B invoices that are NOT in Books (missing_in_books).
 * Each invoice can be tagged: Ineligible | Restricted | Not to be Taken | Further Months
 * Tags are saved to IndexedDB automatically on change.
 * Export to Excel includes tags.
 */

const PendingCreditPage = (() => {
    let currentInvoices = [];
    let tagMap = {};   // id → tag record
    let searchQuery = '';
    let filterTag = '';
    const PAGE_SIZE = 200;
    let visibleCount = PAGE_SIZE;

    const TAG_OPTIONS = [
        { value: '',               label: '— Untagged —' },
        { value: 'ineligible',     label: 'Ineligible' },
        { value: 'restricted',     label: 'Restricted' },
        { value: 'not_to_be_taken',label: 'Not to be Taken' },
        { value: 'further_months', label: 'To be Taken in Further Months' },
    ];

    const IMPORT_TAG_OPTIONS = [
        { value: '',                 label: '— Untagged —' },
        { value: 'goods_in_transit', label: 'Goods in Transit' },
        { value: 'further_months',   label: 'Taken in Further Months' },
        { value: 'ineligible',       label: 'Ineligible' },
        { value: 'not_to_be_taken',  label: 'Not to be Taken' },
    ];

    const TAG_BADGE = {
        ineligible:       'badge-danger',
        restricted:       'badge-warning',
        not_to_be_taken:  'badge-muted',
        further_months:   'badge-info',
        goods_in_transit: 'badge-purple',
    };

    async function render(container, companyId, periodFrom, periodTo, activeMode) {
        if (activeMode === 'annual') {
            container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">
                    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5">
                        <circle cx="32" cy="32" r="28"/>
                        <path d="M32 20v16M32 44v2"/>
                    </svg>
                </div>
                <div class="empty-state-title">Not Available in Annual Mode</div>
                <div class="empty-state-text">Pending Credit tracking works month-by-month. Switch to Monthly mode to view and tag pending credit items.</div>
                <button class="btn btn-primary" onclick="App.setMode('monthly')">Switch to Monthly Mode</button>
            </div>`;
            return;
        }

        if (!companyId) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-title">No Company Selected</div>
                <div class="empty-state-text">Please select a company from the sidebar.</div>
                <button class="btn btn-primary" onclick="App.navigate('companies')">Manage Companies</button></div>`;
            return;
        }

        container.innerHTML = '<div class="flex-center" style="padding: 64px"><div class="spinner"></div><span style="margin-left:12px;color:var(--text-muted)">Loading...</span></div>';
        visibleCount = PAGE_SIZE;

        try {
            // Run reconciliation to find "not in books"
            let [b2bAll, prAll, savedTags, importPrAll, importSavedTags] = await Promise.all([
                GSTDb.gstr2b.getByCompany(companyId),
                GSTDb.pr.getByCompany(companyId),
                GSTDb.tags.getByCompany(companyId),
                GSTDb.importPr.getByCompany(companyId),
                GSTDb.importTags.getByCompany(companyId),
            ]);

            // Convert MMYYYY → YYYYMM for correct cross-year comparison
            const toYM = p => p ? p.slice(2) + p.slice(0, 2) : '';
            // Filter by period range if specified
            if (periodFrom || periodTo) {
                const cFrom = toYM(periodFrom), cTo = toYM(periodTo);
                const inRange = r => {
                    const p = r.returnPeriod || r.period || '';
                    if (!p) return false;
                    const cp = toYM(p);
                    if (cFrom && cp < cFrom) return false;
                    if (cTo   && cp > cTo)   return false;
                    return true;
                };
                const tagInRange = t => {
                    const p = (t.id || '').split('|')[1] || '';
                    if (!p) return true;
                    const cp = toYM(p);
                    if (cFrom && cp < cFrom) return false;
                    if (cTo   && cp > cTo)   return false;
                    return true;
                };
                b2bAll       = b2bAll.filter(inRange);
                prAll        = prAll.filter(inRange);
                importPrAll  = importPrAll.filter(inRange);
                savedTags       = savedTags.filter(tagInRange);
                importSavedTags = importSavedTags.filter(tagInRange);
            }

            // Separate domestic B2B from IMPG
            const impg2B = b2bAll.filter(r => r.invoiceType === 'IMPG' || r.invoiceType === 'IMPGSEZ');
            const b2b = b2bAll.filter(r => r.invoiceType !== 'IMPG' && r.invoiceType !== 'IMPGSEZ');
            const pr = prAll;

            // Build tag lookup: tagId → tag record
            tagMap = {};
            for (const t of savedTags) tagMap[t.id] = t;

            // Get "not in books" invoices from reconciliation
            const b2bById = new Map(b2b.map(r => [r.id, r]));
            const results = ReconciliationEngine.reconcile(b2b, pr, []);
            currentInvoices = [];
            for (const g of results.gstinSummary) {
                for (const inv of g.invoices) {
                    if (inv.status !== 'not_in_books') continue;
                    const b2bRec = b2bById.get(inv.b2bId) || {};
                    const invPeriod = b2bRec.returnPeriod || '';
                    const tagId = GSTDb.tags.tagId(companyId, invPeriod, g.gstin, inv.invoiceNo);
                    currentInvoices.push({
                        ...b2bRec,
                        supplierGstin: g.gstin,
                        supplierName:  g.name,
                        invoiceNo:     inv.invoiceNo,
                        invoiceDate:   inv.invoiceDate,
                        invoiceType:   inv.invoiceType,
                        cgst:          inv.b2b_cgst,
                        sgst:          inv.b2b_sgst,
                        igst:          inv.b2b_igst,
                        taxableValue:  inv.b2b_taxable,
                        _tagId:        tagId,
                        _period:       invPeriod,
                        _companyId:    companyId,
                    });
                }
            }

            // Build import pending items (BOEs not in books or not in 2B)
            const importTagLookup = {};
            for (const t of importSavedTags) importTagLookup[t.id] = t;

            const importPending = [];
            if (impg2B.length > 0 || importPrAll.length > 0) {
                const impg2BByBoe = new Map(impg2B.map(r => [r.boeNo || r.invoiceNo, r]));
                const impRecon = ImportReconciliationEngine.reconcile(impg2B, importPrAll);
                for (const row of impRecon.rows) {
                    if (row.status === 'matched') continue;
                    const boeNo   = row.boeNo;
                    const period  = (impg2BByBoe.get(row.boeNoRaw) || {}).returnPeriod || (periodFrom || '');
                    const tagId   = GSTDb.importTags.tagId(companyId, period, boeNo);
                    importPending.push({
                        boeNo,
                        boeDate:   row.boeDate,
                        portCode:  row.portCode,
                        sourceSheet: row.sourceSheet,
                        igst:      row.b2b_igst !== null ? row.b2b_igst : row.books_igst,
                        status:    row.status,
                        diff_igst: row.diff_igst,
                        _tagId:    tagId,
                        _period:   period,
                        _companyId: companyId,
                        _isImport: true,
                    });
                }
            }

            renderPage(container, companyId, importPending, importTagLookup);

        } catch (err) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-title text-error">Error</div>
                <div class="empty-state-text">${Fmt.escHtml(err.message)}</div></div>`;
        }
    }

    function renderPage(container, companyId, importPending, importTagLookup) {
        importPending   = importPending   || [];
        importTagLookup = importTagLookup || {};
        const totalCGST = currentInvoices.reduce((s, i) => s + (i.cgst || 0), 0);
        const totalSGST = currentInvoices.reduce((s, i) => s + (i.sgst || 0), 0);
        const totalIGST = currentInvoices.reduce((s, i) => s + (i.igst || 0), 0);

        const tagCounts = {};
        for (const inv of currentInvoices) {
            const t = tagMap[inv._tagId]?.tag || '';
            tagCounts[t] = (tagCounts[t] || 0) + 1;
        }

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Pending Credit</div>
                <div class="section-subtitle">2B invoices not found in Books — tag each for follow-up action</div>
            </div>
        </div>

        <!-- Summary -->
        <div class="stats-grid" style="grid-template-columns: repeat(4, 1fr)">
            <div class="stat-card blue">
                <div class="stat-label">Total Pending</div>
                <div class="stat-value">${currentInvoices.length}</div>
            </div>
            <div class="stat-card purple">
                <div class="stat-label">Total CGST</div>
                <div class="stat-value">${Fmt.compactNum(totalCGST)}</div>
            </div>
            <div class="stat-card orange">
                <div class="stat-label">Total SGST</div>
                <div class="stat-value">${Fmt.compactNum(totalSGST)}</div>
            </div>
            <div class="stat-card green">
                <div class="stat-label">Total IGST</div>
                <div class="stat-value">${Fmt.compactNum(totalIGST)}</div>
            </div>
        </div>

        <!-- Tag summary -->
        <div class="tag-summary mb-3">
            ${TAG_OPTIONS.filter(o => o.value).map(o => `
            <div class="tag-summary-item">
                <span class="badge ${TAG_BADGE[o.value] || ''}">${o.label}</span>
                <span class="tag-count">${tagCounts[o.value] || 0}</span>
            </div>`).join('')}
            <div class="tag-summary-item">
                <span class="badge badge-neutral">Untagged</span>
                <span class="tag-count">${tagCounts[''] || 0}</span>
            </div>
        </div>

        ${currentInvoices.length === 0 ? `
        <div class="empty-state">
            <div class="empty-state-icon"><svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M32 8a24 24 0 100 48 24 24 0 000-48zM24 32h16M32 24v16"/></svg></div>
            <div class="empty-state-title">No Pending Credit</div>
            <div class="empty-state-text">All 2B invoices are present in Books. Great reconciliation!</div>
        </div>` : `

        <!-- Filter toolbar -->
        <div class="toolbar mb-2">
            <input class="form-input" id="pc-search" placeholder="Search GSTIN or Invoice No…" style="max-width: 280px;"
                oninput="PendingCreditPage.onSearch(this.value)" value="${Fmt.escHtml(searchQuery)}">
            <select class="form-select" id="pc-filter-tag" style="max-width: 220px;"
                onchange="PendingCreditPage.onFilterTag(this.value)">
                <option value="">All Tags</option>
                ${TAG_OPTIONS.filter(o => o.value).map(o => `<option value="${o.value}" ${o.value === filterTag ? 'selected' : ''}>${o.label}</option>`).join('')}
                <option value="_untagged" ${filterTag === '_untagged' ? 'selected' : ''}>Untagged only</option>
            </select>
            <span class="toolbar-count" id="pc-count"></span>
        </div>

        <!-- Domestic table -->
        <div class="card">
            <div class="table-container pending-table-wrap">
                <table id="pc-table">
                    <thead><tr>
                        <th>GSTIN</th>
                        <th>Supplier</th>
                        <th>Invoice No</th>
                        <th>Date</th>
                        <th>Type</th>
                        <th class="num">CGST</th>
                        <th class="num">SGST</th>
                        <th class="num">IGST</th>
                        <th class="num">Taxable Value</th>
                        <th style="min-width: 220px;">Tag</th>
                    </tr></thead>
                    <tbody id="pc-tbody"></tbody>
                </table>
            </div>
            <div style="text-align:center;padding:12px 0" id="pc-load-more-wrap">
                <button id="pc-load-more" class="btn btn-secondary" onclick="PendingCreditPage.loadMore()" style="display:none">Load more</button>
            </div>
        </div>

        ${importPending.length > 0 ? `
        <!-- Import Pending (BOE) section -->
        <div class="section-header mt-4" style="padding-top:8px;border-top:1px solid var(--border)">
            <div>
                <div class="section-title" style="font-size:1rem">Import Pending Credit (BOE)</div>
                <div class="section-subtitle">IMPG / IMPGSEZ entries not fully reconciled — tag each for follow-up</div>
            </div>
        </div>
        <div class="card">
            <div class="table-container">
                <table id="import-pending-table">
                    <thead><tr>
                        <th>BOE Number</th>
                        <th>BOE Date</th>
                        <th>Port Code</th>
                        <th>Source</th>
                        <th class="num">IGST</th>
                        <th class="num">Diff IGST</th>
                        <th>Status</th>
                        <th style="min-width:220px">Tag</th>
                    </tr></thead>
                    <tbody>
                        ${importPending.map(inv => {
                            const curTag = (importTagLookup[inv._tagId] || {}).tag || '';
                            const STATUS_LABELS_IMP = { mismatch:'Mismatch in IGST', not_in_books:'Not in Books', not_in_2b:'Not in 2B' };
                            const STATUS_CLASS_IMP  = { mismatch:'badge-mismatch', not_in_books:'badge-not-in-books', not_in_2b:'badge-not-in-2b' };
                            return `<tr>
                                <td class="mono">${Fmt.escHtml(inv.boeNo)}</td>
                                <td>${inv.boeDate || '—'}</td>
                                <td>${Fmt.escHtml(inv.portCode || '—')}</td>
                                <td><span class="badge" style="font-size:0.7rem;background:rgba(99,102,241,0.15);color:#818cf8">${Fmt.escHtml(inv.sourceSheet||'IMPG')}</span></td>
                                <td class="num">${Fmt.currency(inv.igst)}</td>
                                <td class="num">${inv.diff_igst !== null ? Fmt.currency(inv.diff_igst) : '—'}</td>
                                <td><span class="badge ${STATUS_CLASS_IMP[inv.status]||''}">${STATUS_LABELS_IMP[inv.status]||inv.status}</span></td>
                                <td>
                                    <select class="form-select tag-select"
                                        data-tag-id="${Fmt.escHtml(inv._tagId)}"
                                        data-boe="${Fmt.escHtml(inv.boeNo)}"
                                        data-company="${Fmt.escHtml(inv._companyId)}"
                                        data-period="${Fmt.escHtml(inv._period)}"
                                        onchange="PendingCreditPage.saveImportTag(this)"
                                        style="background: ${curTag ? 'var(--bg-card)' : 'var(--bg-main)'}">
                                        ${IMPORT_TAG_OPTIONS.map(o => `<option value="${o.value}" ${curTag===o.value?'selected':''}>${o.label}</option>`).join('')}
                                    </select>
                                </td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>` : ''}
        `}`;

        renderRows(companyId);
    }

    function renderRows(companyId) {
        const tbody = document.getElementById('pc-tbody');
        if (!tbody) return;

        const query = searchQuery.toLowerCase();
        const filtered = currentInvoices.filter(inv => {
            if (query && !inv.supplierGstin.toLowerCase().includes(query) &&
                !inv.invoiceNo.toLowerCase().includes(query) &&
                !inv.supplierName.toLowerCase().includes(query)) return false;
            const currentTag = tagMap[inv._tagId]?.tag || '';
            if (filterTag === '_untagged' && currentTag !== '') return false;
            if (filterTag && filterTag !== '_untagged' && currentTag !== filterTag) return false;
            return true;
        });

        const countEl = document.getElementById('pc-count');
        if (countEl) countEl.textContent = `${filtered.length} of ${currentInvoices.length} invoices`;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:32px;color:var(--text-muted)">No invoices match the filter.</td></tr>`;
            const moreBtn = document.getElementById('pc-load-more');
            if (moreBtn) moreBtn.style.display = 'none';
            return;
        }

        const page = filtered.slice(0, visibleCount);
        tbody.innerHTML = page.map(inv => {
            const currentTag = tagMap[inv._tagId]?.tag || '';
            const tagBadge = currentTag ? `<span class="badge ${TAG_BADGE[currentTag] || ''}" style="margin-right:6px">${TAG_OPTIONS.find(o => o.value === currentTag)?.label || ''}</span>` : '';

            return `<tr class="${currentTag ? 'tagged-row' : ''}">
                <td class="mono">${Fmt.escHtml(inv.supplierGstin)}</td>
                <td title="${Fmt.escHtml(inv.supplierName)}">${Fmt.escHtml(Fmt.truncate(inv.supplierName, 22))}</td>
                <td>${Fmt.escHtml(inv.invoiceNo)}</td>
                <td>${inv.invoiceDate || '—'}</td>
                <td>${Fmt.escHtml(inv.invoiceType || 'B2B')}</td>
                <td class="num">${Fmt.currency(inv.cgst)}</td>
                <td class="num">${Fmt.currency(inv.sgst)}</td>
                <td class="num">${Fmt.currency(inv.igst)}</td>
                <td class="num">${Fmt.currency(inv.taxableValue)}</td>
                <td>
                    <select class="form-select tag-select"
                        data-tag-id="${Fmt.escHtml(inv._tagId)}"
                        data-company="${Fmt.escHtml(inv._companyId)}"
                        data-period="${Fmt.escHtml(inv._period)}"
                        data-gstin="${Fmt.escHtml(inv.supplierGstin)}"
                        data-invoice="${Fmt.escHtml(inv.invoiceNo)}"
                        onchange="PendingCreditPage.saveTag(this)"
                        style="background: ${currentTag ? 'var(--bg-card)' : 'var(--bg-main)'}">
                        ${TAG_OPTIONS.map(o =>
                            `<option value="${o.value}" ${currentTag === o.value ? 'selected' : ''}>${o.label}</option>`
                        ).join('')}
                    </select>
                </td>
            </tr>`;
        }).join('');

        const moreBtn = document.getElementById('pc-load-more');
        if (moreBtn) moreBtn.style.display = filtered.length > visibleCount ? '' : 'none';
    }

    function loadMore() {
        visibleCount += PAGE_SIZE;
        renderRows(App.getActiveCompany());
    }

    async function saveTag(selectEl) {
        const { tagId, company, period, gstin, invoice } = selectEl.dataset;
        const tag = selectEl.value;

        try {
            if (tag) {
                const rec = await GSTDb.tags.save(company, period, gstin, invoice, tag);
                tagMap[rec.id] = rec;
            } else {
                await GSTDb.tags.remove(company, period, gstin, invoice);
                delete tagMap[tagId];
            }
            // Update row style
            const row = selectEl.closest('tr');
            if (row) row.classList.toggle('tagged-row', !!tag);
            selectEl.style.background = tag ? 'var(--bg-card)' : 'var(--bg-main)';
            App.toast('Tag saved', 'success', 1500);
        } catch (err) {
            App.toast(`Failed to save tag: ${err.message}`, 'error');
        }
    }

    async function saveImportTag(selectEl) {
        const { boe, company, period } = selectEl.dataset;
        const tag = selectEl.value;
        try {
            if (tag) {
                await GSTDb.importTags.save(company, period, boe, tag, '');
            } else {
                await GSTDb.importTags.remove(company, period, boe);
            }
            selectEl.style.background = tag ? 'var(--bg-card)' : 'var(--bg-main)';
            App.toast('Tag saved', 'success', 1500);
        } catch (err) {
            App.toast('Tag save failed: ' + err.message, 'error');
        }
    }

    function onSearch(val) {
        searchQuery = val;
        renderRows(App.getActiveCompany());
    }

    function onFilterTag(val) {
        filterTag = val;
        renderRows(App.getActiveCompany());
    }

    async function exportToExcel(companyId, periodFrom, periodTo, company) {
        const exportData = currentInvoices.map(inv => ({
            ...inv,
            tag: tagMap[inv._tagId]?.tag || '',
            tagNotes: tagMap[inv._tagId]?.notes || '',
        }));
        const periodLabel = periodFrom && periodTo ? `${periodFrom}_to_${periodTo}` : periodFrom || periodTo || 'All';
        return ExcelUtil.exportPendingCredit(exportData, company, periodLabel);
    }

    return { render, saveTag, saveImportTag, onSearch, onFilterTag, exportToExcel, loadMore };
})();
