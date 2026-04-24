/**
 * recon-history.js — Reconciliation History Page
 *
 * Lists all saved reconciliation snapshots for the active company.
 * Each entry shows mode, period, saved date, and key summary stats.
 */

const ReconHistoryPage = (() => {

    async function render(container, companyId) {
        if (!companyId) {
            container.innerHTML = `<div class="empty-state">
                <div class="empty-state-title">No Company Selected</div>
                <div class="empty-state-text">Select a company from the sidebar.</div>
                <button class="btn btn-primary" onclick="App.navigate('companies')">Manage Companies</button>
            </div>`;
            return;
        }

        container.innerHTML = '<div class="flex-center" style="padding:64px"><div class="spinner"></div></div>';

        const raw = await GSTDb.history.getByCompany(companyId);
        // newest first (guard against missing savedAt on old entries)
        raw.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
        // Deduplicate: keep only the latest entry per (periodFrom, periodTo, mode)
        const seen = new Set();
        const snapshots = raw.filter(s => {
            const key = `${s.mode}|${s.periodFrom}|${s.periodTo}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        if (snapshots.length === 0) {
            container.innerHTML = `
            <div class="section-header">
                <div class="section-title">Reconciliation History</div>
                <div class="section-subtitle">Saved snapshots of completed reconciliations</div>
            </div>
            <div class="empty-state">
                <div class="empty-state-icon">
                    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="32" cy="32" r="24"/><path d="M32 20v12l8 8"/>
                    </svg>
                </div>
                <div class="empty-state-title">No Saved Reconciliations</div>
                <div class="empty-state-text">Run a reconciliation and click "Save Snapshot" to build your history.</div>
                <button class="btn btn-primary" onclick="App.navigate('reconcile')">Go to Reconciliation</button>
            </div>`;
            return;
        }

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Reconciliation History</div>
                <div class="section-subtitle">${snapshots.length} saved snapshot(s) — click a row to view details</div>
            </div>
        </div>
        <div class="card">
            <div class="table-container">
                <table>
                    <thead><tr>
                        <th>Mode</th>
                        <th>Period / FY</th>
                        <th>Saved On</th>
                        <th class="num">2B Invoices</th>
                        <th class="num">Books Invoices</th>
                        <th class="num">Matched</th>
                        <th class="num">Mismatch</th>
                        <th class="num">Not in Books</th>
                        <th class="num">2B ITC Total</th>
                        <th>Actions</th>
                    </tr></thead>
                    <tbody>
                        ${snapshots.map(snap => buildRow(snap)).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
    }

    function buildRow(snap) {
        const s = snap.summary || {};
        const modeBadge = snap.mode === 'annual'
            ? '<span class="badge badge-info">Annual</span>'
            : '<span class="badge badge-matched">Monthly</span>';
        const savedDate = snap.savedAt ? new Date(snap.savedAt).toLocaleString('en-IN', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '—';

        return `<tr>
            <td>${modeBadge}</td>
            <td><strong>${Fmt.escHtml(snap.periodLabel || snap.fyLabel || snap.periodFrom || 'All')}</strong></td>
            <td style="color:var(--text-muted);font-size:0.82rem">${savedDate}</td>
            <td class="num">${(s.totalInvoices2B || 0).toLocaleString()}</td>
            <td class="num">${(s.totalInvoicesPR || 0).toLocaleString()}</td>
            <td class="num" style="color:var(--green)">${(s.matched || 0).toLocaleString()}</td>
            <td class="num" style="color:var(--orange)">${(s.mismatches || 0).toLocaleString()}</td>
            <td class="num" style="color:var(--red)">${(s.notInBooks || 0).toLocaleString()}</td>
            <td class="num">${Fmt.currency((s.b2b_total || 0))}</td>
            <td>
                <button class="btn btn-danger btn-sm" onclick="ReconHistoryPage.deleteSnapshot('${snap.id}')">Delete</button>
            </td>
        </tr>`;
    }

    async function deleteSnapshot(id) {
        if (!confirm('Delete this reconciliation snapshot?')) return;
        await GSTDb.history.remove(id);
        App.toast('Snapshot deleted', 'info');
        render(document.getElementById('page-content'), App.getActiveCompany());
    }

    return { render, deleteSnapshot };
})();
