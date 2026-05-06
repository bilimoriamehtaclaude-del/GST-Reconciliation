/**
 * companies.js — Company Management Gateway (Section 1)
 *
 * Card-based entry point. Clicking a company card sets it active and
 * navigates directly to the Reconciliation wizard (Section 2).
 */

const CompaniesPage = (() => {

    async function render(container) {
        const companies = await GSTDb.companies.getAll();

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Select Company</div>
                <div class="section-subtitle">Choose a company to start reconciliation, or add a new one below</div>
            </div>
        </div>

        ${companies.length === 0 ? '' : `
        <div class="company-card-grid" id="company-card-grid">
            ${companies.map(c => `
            <div class="company-card" tabindex="0" role="button"
                 onclick="CompaniesPage.selectCompany('${c.id}')"
                 onkeydown="if(event.key==='Enter'||event.key===' ')CompaniesPage.selectCompany('${c.id}')">
                <div class="company-card-icon">
                    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5">
                        <rect x="4" y="10" width="24" height="18" rx="3"/>
                        <path d="M11 10V8a5 5 0 0110 0v2"/>
                        <circle cx="16" cy="19" r="2.5"/>
                    </svg>
                </div>
                <div class="company-card-body">
                    <div class="company-card-name">${Fmt.escHtml(c.name)}</div>
                    ${c.gstin ? `<div class="company-card-gstin mono">${Fmt.escHtml(c.gstin)}</div>` : ''}
                    ${c.state ? `<div class="company-card-state">${Fmt.escHtml(c.state)}</div>` : ''}
                </div>
                <div class="company-card-cta">
                    Start Reconciliation
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <path d="M2 7h10M7 2l5 5-5 5"/>
                    </svg>
                </div>
                <div class="company-card-actions" onclick="event.stopPropagation()">
                    <button class="btn btn-secondary btn-xs" onclick="CompaniesPage.editCompany('${c.id}')">Edit</button>
                    <button class="btn btn-danger btn-xs" onclick="CompaniesPage.deleteCompany('${c.id}', '${Fmt.escHtml(c.name).replace(/'/g, "\\'")}')">Delete</button>
                </div>
            </div>`).join('')}
        </div>
        `}

        <!-- Add Company card / form -->
        <div class="add-company-section">
            <div class="add-company-header" id="add-company-toggle" onclick="CompaniesPage.toggleAddForm()" role="button" tabindex="0"
                 onkeydown="if(event.key==='Enter'||event.key===' ')CompaniesPage.toggleAddForm()">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 3v12M3 9h12"/>
                </svg>
                <span>${companies.length === 0 ? 'Add Your First Company' : 'Add New Company'}</span>
            </div>
            <div id="add-company-form-wrap" class="hidden">
                <form id="add-company-form" class="add-company-form">
                    <div class="form-row">
                        <div class="form-group" style="flex:2">
                            <label class="form-label">Company Name *</label>
                            <input class="form-input" id="ac-name" placeholder="e.g., ABC Traders Pvt Ltd" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">GSTIN</label>
                            <input class="form-input mono" id="ac-gstin" placeholder="27AABCU9603R1ZP" maxlength="15" style="text-transform:uppercase">
                        </div>
                        <div class="form-group">
                            <label class="form-label">State</label>
                            <input class="form-input" id="ac-state" placeholder="Maharashtra">
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Address <span style="font-weight:400;color:var(--text-muted)">(optional)</span></label>
                        <input class="form-input" id="ac-address" placeholder="Office address">
                    </div>
                    <div class="flex gap-sm" style="margin-top:4px">
                        <button type="submit" class="btn btn-primary">
                            <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" stroke-width="2"><path d="M7.5 2v11M2 7.5h11"/></svg>
                            Add &amp; Start Reconciliation
                        </button>
                        <button type="button" class="btn btn-secondary" onclick="CompaniesPage.toggleAddForm()">Cancel</button>
                    </div>
                </form>
            </div>
        </div>

        <!-- Import Company from Backup -->
        <div class="add-company-section" style="margin-top:8px">
            <div class="add-company-header" onclick="CompaniesPage.toggleImportForm()" role="button" tabindex="0"
                 onkeydown="if(event.key==='Enter'||event.key===' ')CompaniesPage.toggleImportForm()"
                 style="color:var(--text-secondary)">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M3 10v4a2 2 0 002 2h8a2 2 0 002-2v-4M9 2v9M6 8l3 3 3-3"/>
                </svg>
                <span>Open Backup File</span>
                <span style="font-size:0.78rem;font-weight:400;margin-left:8px;color:var(--text-muted)">Import a company from a .json backup — creates a new copy</span>
            </div>
            <div id="import-company-form-wrap" class="hidden">
                <div style="padding:16px 0 4px">
                    <div class="drop-zone" id="dz-import">
                        <input type="file" id="fi-import" accept=".json" style="display:none">
                        <div class="drop-zone-icon">
                            <svg width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.5">
                                <path d="M5 25v5a3 3 0 003 3h20a3 3 0 003-3v-5M18 4v18M11 15l7 7 7-7"/>
                            </svg>
                        </div>
                        <div class="drop-zone-text" style="font-size:0.88rem">Drop GST Recon backup (.json) here</div>
                        <button class="btn btn-secondary mt-2" onclick="document.getElementById('fi-import').click()">Browse File</button>
                    </div>
                    <div id="import-preview" class="hidden" style="margin-top:12px"></div>
                </div>
            </div>
        </div>`;

        // Auto-expand form if no companies yet
        if (companies.length === 0) {
            document.getElementById('add-company-form-wrap').classList.remove('hidden');
        }

        document.getElementById('add-company-form').addEventListener('submit', handleAddSubmit);
        setupImportZone();
    }

    async function handleAddSubmit(e) {
        e.preventDefault();
        const data = {
            name:    document.getElementById('ac-name').value.trim(),
            gstin:   document.getElementById('ac-gstin').value.trim().toUpperCase(),
            state:   document.getElementById('ac-state').value.trim(),
            address: document.getElementById('ac-address').value.trim(),
        };
        if (!data.name) { App.toast('Company name is required', 'error'); return; }
        try {
            const c = await GSTDb.companies.create(data);
            App.toast('Company added', 'success');
            await App.refreshCompanySelector();
            // Immediately select and navigate to reconcile wizard
            selectCompany(c.id);
        } catch (err) {
            App.toast(err.message, 'error');
        }
    }

    function toggleAddForm() {
        const wrap = document.getElementById('add-company-form-wrap');
        if (wrap) wrap.classList.toggle('hidden');
    }

    function selectCompany(id) {
        App.setActiveCompany(id);
        App.navigate('reconcile');
    }

    function showCompanyModal(company) {
        const isEdit = !!company;
        const modal = document.getElementById('modal-content');
        modal.innerHTML = `
        <div class="modal-header">
            <h2 class="modal-title">${isEdit ? 'Edit Company' : 'Add Company'}</h2>
            <button class="modal-close" onclick="App.closeModal()">&times;</button>
        </div>
        <form id="company-form" style="padding: 0 24px 8px;">
            <div class="form-group">
                <label class="form-label">Company Name *</label>
                <input class="form-input" id="c-name" value="${isEdit ? Fmt.escHtml(company.name) : ''}" placeholder="e.g., ABC Traders Pvt Ltd" required>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label class="form-label">GSTIN</label>
                    <input class="form-input mono" id="c-gstin" value="${isEdit ? Fmt.escHtml(company.gstin || '') : ''}" placeholder="e.g., 27AABCU9603R1ZP" maxlength="15" style="text-transform:uppercase">
                </div>
                <div class="form-group">
                    <label class="form-label">State</label>
                    <input class="form-input" id="c-state" value="${isEdit ? Fmt.escHtml(company.state || '') : ''}" placeholder="e.g., Maharashtra">
                </div>
            </div>
            <div class="form-group">
                <label class="form-label">Address</label>
                <input class="form-input" id="c-address" value="${isEdit ? Fmt.escHtml(company.address || '') : ''}" placeholder="Office address (optional)">
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancel</button>
                <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Company'}</button>
            </div>
        </form>`;

        document.getElementById('modal-overlay').classList.remove('hidden');

        document.getElementById('company-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const data = {
                name:    document.getElementById('c-name').value.trim(),
                gstin:   document.getElementById('c-gstin').value.trim().toUpperCase(),
                state:   document.getElementById('c-state').value.trim(),
                address: document.getElementById('c-address').value.trim(),
            };
            if (!data.name) { App.toast('Company name is required', 'error'); return; }
            try {
                if (isEdit) {
                    await GSTDb.companies.update(company.id, data);
                    App.toast('Company updated', 'success');
                } else {
                    const c = await GSTDb.companies.create(data);
                    App.toast('Company added', 'success');
                    App.setActiveCompany(c.id);
                }
                App.closeModal();
                await App.refreshCompanySelector();
                render(document.getElementById('page-content'));
            } catch (err) {
                App.toast(err.message, 'error');
            }
        });
    }

    async function editCompany(id) {
        const company = await GSTDb.companies.get(id);
        if (company) showCompanyModal(company);
    }

    async function deleteCompany(id, name) {
        if (!confirm('Delete "' + name + '"?\n\nThis will permanently remove all uploaded data for this company.')) return;
        try {
            await GSTDb.companies.remove(id);
            if (App.getActiveCompany() === id) App.setActiveCompany('');
            await App.refreshCompanySelector();
            App.toast('Company deleted', 'success');
            render(document.getElementById('page-content'));
        } catch (err) {
            App.toast(err.message, 'error');
        }
    }

    // ── Import Company from Backup ────────────────────────────────────────────

    let _importBackup     = null; // parsed backup JSON
    let _importSelection  = null; // index into backup.companies chosen by user

    function toggleImportForm() {
        const wrap = document.getElementById('import-company-form-wrap');
        if (wrap) wrap.classList.toggle('hidden');
    }

    function setupImportZone() {
        const dz = document.getElementById('dz-import');
        const fi = document.getElementById('fi-import');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => { if (fi.files[0]) loadImportPreview(fi.files[0]); });
        dz.addEventListener('click',    (e) => { if (e.target.tagName !== 'BUTTON') fi.click(); });
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', (e) => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) loadImportPreview(e.dataTransfer.files[0]);
        });
    }

    async function loadImportPreview(file) {
        const el = document.getElementById('import-preview');
        try {
            const text   = await file.text();
            const backup = JSON.parse(text);

            if (backup._app !== 'gst-recon-v2') {
                App.toast('This file is not a valid GST Recon v2 backup', 'error'); return;
            }
            if (!backup.companies || backup.companies.length === 0) {
                App.toast('Backup contains no company data', 'error'); return;
            }

            _importBackup    = backup;
            _importSelection = 0;

            const exportedDate = backup._exportedAt
                ? new Date(backup._exportedAt).toLocaleString('en-IN')
                : 'Unknown';

            let companiesHtml;
            if (backup.companies.length === 1) {
                const e = backup.companies[0];
                companiesHtml = `
                <div style="font-size:0.85rem;color:var(--text-secondary);padding:12px;background:var(--bg-secondary);border-radius:8px">
                    <strong>${Fmt.escHtml(e.company.name || 'Unnamed')}</strong>
                    ${e.company.gstin ? `<span class="mono" style="margin-left:8px;color:var(--text-muted)">${Fmt.escHtml(e.company.gstin)}</span>` : ''}
                    <span style="margin-left:auto;color:var(--text-muted);float:right">
                        ${(e.b2b||[]).length} 2B · ${(e.pr||[]).length} Books records
                    </span>
                </div>`;
            } else {
                companiesHtml = `
                <div class="form-group">
                    <label class="form-label">Select Company to Import</label>
                    <select class="form-input" id="import-company-select" onchange="CompaniesPage._setImportSelection(parseInt(this.value))">
                        ${backup.companies.map((e, i) => `
                        <option value="${i}">${Fmt.escHtml(e.company.name || 'Unnamed')}
                            ${e.company.gstin ? ' — ' + Fmt.escHtml(e.company.gstin) : ''}
                            (${(e.b2b||[]).length} 2B, ${(e.pr||[]).length} Books)
                        </option>`).join('')}
                    </select>
                </div>`;
            }

            el.innerHTML = `
            <div style="padding:12px;background:var(--bg-secondary);border-radius:8px;margin-bottom:12px;font-size:0.82rem;color:var(--text-secondary)">
                <table style="border-collapse:collapse;width:100%">
                    <tr><td style="padding:3px 12px 3px 0;color:var(--text-muted)">Backup date</td><td><strong>${exportedDate}</strong></td></tr>
                    <tr><td style="padding:3px 12px 3px 0;color:var(--text-muted)">Companies in file</td><td><strong>${backup.companies.length}</strong></td></tr>
                </table>
            </div>
            ${companiesHtml}
            <p style="font-size:0.8rem;color:var(--text-muted);margin:8px 0 12px">
                A <strong>new company</strong> will be created so your existing data is not overwritten.
                The app will switch to it automatically after import.
            </p>
            <button class="btn btn-primary" id="btn-do-import">
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 5v-2a1 1 0 011-1h9a1 1 0 011 1v2M7.5 13V5M5 7l2.5-2.5L10 7"/></svg>
                Import &amp; Switch
            </button>`;

            el.classList.remove('hidden');
            document.getElementById('btn-do-import').addEventListener('click', doImportCompany);

        } catch(err) {
            App.toast(`Cannot read file: ${err.message}`, 'error');
        }
    }

    async function doImportCompany() {
        if (!_importBackup) return;
        const idx  = typeof _importSelection === 'number' ? _importSelection : 0;
        const entry = _importBackup.companies[idx];
        if (!entry) { App.toast('No company selected', 'error'); return; }

        const btn = document.getElementById('btn-do-import');
        if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }

        try {
            // Create a fresh company (new ID — no collision risk)
            const newCompany = await GSTDb.companies.create({
                name:    entry.company.name  || 'Imported Company',
                gstin:   entry.company.gstin || '',
                state:   entry.company.state || '',
                address: entry.company.address || '',
            });
            const cid = newCompany.id;

            // Import 2B records grouped by period
            const b2b = entry.b2b || [];
            if (b2b.length > 0) {
                const byPeriod = {};
                for (const r of b2b) { const p = r.returnPeriod || r.period || '000000'; (byPeriod[p] = byPeriod[p] || []).push(r); }
                for (const [period, records] of Object.entries(byPeriod))
                    await GSTDb.gstr2b.addRecords(cid, period, records);
            }

            // Import Purchase Register
            const pr = entry.pr || [];
            if (pr.length > 0) {
                const byPeriod = {};
                for (const r of pr) { const p = r.period || '000000'; (byPeriod[p] = byPeriod[p] || []).push(r); }
                for (const [period, records] of Object.entries(byPeriod))
                    await GSTDb.pr.addRecords(cid, period, records);
            }

            // Import GSTR-3B
            for (const r of (entry.g3b || [])) {
                await GSTDb.gstr3b.upsert(cid, r.period, r);
            }

            // Import tags
            for (const t of (entry.tags || [])) {
                await GSTDb.tags.save(cid, t.period, t.supplierGstin, t.invoiceNo, t.tag, t.tagNotes || t.notes || '', t.claimedPeriod || '');
            }

            // Import column mappings
            for (const m of (entry.mappings || [])) {
                await GSTDb.mappings.save(cid, m);
            }

            // Import history
            for (const h of (entry.history || [])) {
                await GSTDb.history.save(cid, h);
            }

            App.toast(`Imported "${newCompany.name}" — ${b2b.length} 2B + ${pr.length} Books records`, 'success');

            await App.refreshCompanySelector();
            App.setActiveCompany(cid);
            App.navigate('reconcile');

        } catch(err) {
            App.toast(`Import failed: ${err.message}`, 'error');
            if (btn) { btn.disabled = false; btn.textContent = 'Import & Switch'; }
        }
    }

    function _setImportSelection(idx) { _importSelection = idx; }

    return { render, selectCompany, editCompany, deleteCompany, toggleAddForm, toggleImportForm, _setImportSelection };
})();
