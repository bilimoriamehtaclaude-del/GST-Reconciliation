/**
 * upload-3b.js — GSTR 3B Upload / Manual Entry Page
 */

const Upload3BPage = (() => {

    async function render(container, companyId) {
        if (!companyId) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-title">No Company Selected</div>
                <div class="empty-state-text">Please select a company first.</div>
                <button class="btn btn-primary" onclick="App.navigate('companies')">Manage Companies</button></div>`;
            return;
        }

        const existing = await GSTDb.gstr3b.getByCompany(companyId);
        existing.sort((a, b) => b.period.localeCompare(a.period));

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Upload GSTR 3B</div>
                <div class="section-subtitle">Enter or update ITC claimed in GSTR 3B — Table 4A(5)</div>
            </div>
        </div>

        <!-- Existing entries -->
        ${existing.length > 0 ? `
        <div class="card mb-3">
            <div class="card-header"><div class="card-title">Uploaded 3B Data</div></div>
            <div class="table-container">
                <table>
                    <thead><tr>
                        <th>Period</th>
                        <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">CESS</th><th class="num">Total ITC</th>
                        <th>Actions</th>
                    </tr></thead>
                    <tbody>
                        ${existing.map(r => `<tr>
                            <td>${Fmt.displayPeriod(r.period)}</td>
                            <td class="num">${Fmt.currency(r.cgst)}</td>
                            <td class="num">${Fmt.currency(r.sgst)}</td>
                            <td class="num">${Fmt.currency(r.igst)}</td>
                            <td class="num">${Fmt.currency(r.cess)}</td>
                            <td class="num"><strong>${Fmt.currency(r.cgst + r.sgst + r.igst + r.cess)}</strong></td>
                            <td>
                                <div class="flex gap-sm">
                                    <button class="btn btn-secondary btn-sm" onclick="Upload3BPage.edit('${companyId}', '${r.period}')">Edit</button>
                                    <button class="btn btn-danger btn-sm" onclick="Upload3BPage.deleteEntry('${companyId}', '${r.period}')">Delete</button>
                                </div>
                            </td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>
        </div>` : ''}

        <!-- Entry Form -->
        <div class="card">
            <div class="card-header">
                <div class="card-title">Add / Update 3B Entry</div>
                <div class="card-subtitle">Enter ITC values as per GSTR 3B Table 4A(5)</div>
            </div>
            <form id="form-3b" style="padding: 0 24px 24px;">
                <div class="form-group" style="max-width: 280px;">
                    <label class="form-label">Return Period *</label>
                    <select class="form-select" id="3b-period">
                        ${Fmt.getReturnPeriods().map(p => `<option value="${p.value}">${p.label}</option>`).join('')}
                    </select>
                </div>
                <div class="form-grid-4 mt-3">
                    <div class="form-group">
                        <label class="form-label">CGST (₹)</label>
                        <input class="form-input num-input" id="3b-cgst" type="number" step="0.01" min="0" placeholder="0.00" value="0">
                    </div>
                    <div class="form-group">
                        <label class="form-label">SGST (₹)</label>
                        <input class="form-input num-input" id="3b-sgst" type="number" step="0.01" min="0" placeholder="0.00" value="0">
                    </div>
                    <div class="form-group">
                        <label class="form-label">IGST (₹)</label>
                        <input class="form-input num-input" id="3b-igst" type="number" step="0.01" min="0" placeholder="0.00" value="0">
                    </div>
                    <div class="form-group">
                        <label class="form-label">CESS (₹)</label>
                        <input class="form-input num-input" id="3b-cess" type="number" step="0.01" min="0" placeholder="0.00" value="0">
                    </div>
                </div>
                <div id="3b-total-preview" class="total-preview mt-2" style="display:none; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; padding: 12px 16px; font-size: 0.9rem; color: var(--text-secondary);">
                    Total ITC: <strong id="3b-total-val">₹0.00</strong>
                </div>
                <div class="flex gap-sm mt-3">
                    <button type="submit" class="btn btn-primary">Save Entry</button>
                    <button type="button" class="btn btn-secondary" onclick="Upload3BPage.clearForm()">Clear</button>
                </div>
            </form>
        </div>`;

        // Live total preview
        ['3b-cgst', '3b-sgst', '3b-igst', '3b-cess'].forEach(id => {
            document.getElementById(id)?.addEventListener('input', updateTotalPreview);
        });

        document.getElementById('form-3b')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const period = document.getElementById('3b-period').value;
            const data = {
                cgst: parseFloat(document.getElementById('3b-cgst').value) || 0,
                sgst: parseFloat(document.getElementById('3b-sgst').value) || 0,
                igst: parseFloat(document.getElementById('3b-igst').value) || 0,
                cess: parseFloat(document.getElementById('3b-cess').value) || 0,
            };
            try {
                await GSTDb.gstr3b.upsert(companyId, period, data);
                await App.refreshPeriods();
                App.toast(`3B data saved for ${Fmt.displayPeriod(period)}`, 'success');
                render(document.getElementById('page-content'), companyId);
            } catch (err) {
                App.toast(err.message, 'error');
            }
        });
    }

    function updateTotalPreview() {
        const vals = ['3b-cgst', '3b-sgst', '3b-igst', '3b-cess'].map(id => parseFloat(document.getElementById(id)?.value) || 0);
        const total = vals.reduce((a, b) => a + b, 0);
        const preview = document.getElementById('3b-total-preview');
        const valEl = document.getElementById('3b-total-val');
        if (preview && valEl) {
            preview.style.display = total > 0 ? 'block' : 'none';
            valEl.textContent = Fmt.currency(total);
        }
    }

    async function edit(companyId, period) {
        const rec = await GSTDb.gstr3b.getByPeriod(companyId, period);
        if (!rec) return;
        const sel = document.getElementById('3b-period');
        if (sel) sel.value = period;
        document.getElementById('3b-cgst').value = rec.cgst;
        document.getElementById('3b-sgst').value = rec.sgst;
        document.getElementById('3b-igst').value = rec.igst;
        document.getElementById('3b-cess').value = rec.cess;
        updateTotalPreview();
        document.querySelector('#form-3b button[type=submit]')?.scrollIntoView({ behavior: 'smooth' });
    }

    async function deleteEntry(companyId, period) {
        if (!confirm(`Delete 3B entry for ${Fmt.displayPeriod(period)}?`)) return;
        await GSTDb.gstr3b.deleteByPeriod(companyId, period);
        await App.refreshPeriods();
        App.toast(`3B entry deleted for ${Fmt.displayPeriod(period)}`, 'info');
        render(document.getElementById('page-content'), companyId);
    }

    function clearForm() {
        ['3b-cgst', '3b-sgst', '3b-igst', '3b-cess'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '0';
        });
        updateTotalPreview();
    }

    return { render, edit, deleteEntry, clearForm };
})();
