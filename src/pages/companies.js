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
        </div>`;

        // Auto-expand form if no companies yet
        if (companies.length === 0) {
            document.getElementById('add-company-form-wrap').classList.remove('hidden');
        }

        document.getElementById('add-company-form').addEventListener('submit', handleAddSubmit);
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

    return { render, selectCompany, editCompany, deleteCompany, toggleAddForm };
})();
