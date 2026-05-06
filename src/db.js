/**
 * db.js — REST API client for GST Reconciliation v3
 * Same public interface as the old IndexedDB version, but backed by SQLite via HTTP.
 */

const GSTDb = (() => {

    // ─── Low-level fetch helpers ──────────────────────────────────────────────

    async function apiFetch(url, opts = {}) {
        const res = await fetch(url, {
            headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
            ...opts,
            body: opts.body !== undefined ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined,
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ error: res.statusText }));
            throw new Error(err.error || `HTTP ${res.status}`);
        }
        return res.json();
    }

    const get_  = (url)          => apiFetch(url);
    const post  = (url, body)    => apiFetch(url, { method: 'POST',   body });
    const put_  = (url, body)    => apiFetch(url, { method: 'PUT',    body });
    const patch = (url, body)    => apiFetch(url, { method: 'PATCH',  body });
    const del_  = (url)          => apiFetch(url, { method: 'DELETE' });

    // Data endpoints
    const dataUrl = (entityId, period, table) => `/api/data/${entityId}/${period}/${table}`;
    const allUrl  = (entityId, table)          => `/api/data/${entityId}/all/${table}`;

    // ─── Open (no-op; kept for interface compatibility) ───────────────────────

    async function open() { return true; }

    // ─── Companies (→ entities on the server) ────────────────────────────────

    const companies = {
        async create(data) {
            return post('/api/entities', {
                name:  String(data.name || '').trim(),
                gstin: String(data.gstin || '').toUpperCase().trim(),
            });
        },
        async update(id, data) {
            return put_(`/api/entities/${id}`, data);
        },
        async remove(id) {
            return del_(`/api/entities/${id}`);
        },
        getAll: () => get_('/api/entities'),
        get:    (id) => get_('/api/entities').then(list => list.find(e => e.id === id) || null),
    };

    // ─── GSTR 2B ─────────────────────────────────────────────────────────────

    const gstr2b = {
        async addRecords(companyId, period, records) {
            await ensureWorkspace(companyId, period);
            const enriched = records.map(r => ({
                supplierGstin: String(r.supplierGstin || '').toUpperCase().trim(),
                supplierName:  r.supplierName  || '',
                invoiceNo:     String(r.invoiceNo || '').trim(),
                invoiceDate:   r.invoiceDate   || '',
                invoiceType:   r.invoiceType   || 'B2B',
                returnPeriod:  period,
                period,
                taxableValue:  parseFloat(r.taxableValue) || 0,
                igst:          parseFloat(r.igst) || 0,
                cgst:          parseFloat(r.cgst) || 0,
                sgst:          parseFloat(r.sgst) || 0,
                cess:          parseFloat(r.cess) || 0,
                sourceSheet:   r.sourceSheet || r.invoiceType || '',
            }));
            const CHUNK = 500;
            let total = 0;
            for (let i = 0; i < enriched.length; i += CHUNK) {
                const res = await post(dataUrl(companyId, period, 'gstr2b') + '/bulk', enriched.slice(i, i + CHUNK));
                total += res.inserted || 0;
            }
            return total;
        },
        async getByCompany(companyId) {
            try { return await get_(allUrl(companyId, 'gstr2b')); }
            catch (_) { return []; }
        },
        async getByPeriod(companyId, period) {
            try { return await get_(dataUrl(companyId, period, 'gstr2b')); }
            catch (_) { return []; }
        },
        async deleteByPeriod(companyId, period) {
            await ensureWorkspace(companyId, period);
            return del_(dataUrl(companyId, period, 'gstr2b'));
        },
        async countForCompany(companyId) {
            const rows = await this.getByCompany(companyId);
            return rows.length;
        },
    };

    // ─── Purchase Register ────────────────────────────────────────────────────

    const pr = {
        async addRecords(companyId, period, records) {
            await ensureWorkspace(companyId, period);
            const enriched = records.map(r => ({
                supplierGstin: String(r.supplierGstin || '').toUpperCase().trim(),
                supplierName:  r.supplierName  || '',
                invoiceNo:     String(r.invoiceNo || '').trim(),
                invoiceDate:   r.invoiceDate   || '',
                invoiceType:   r.invoiceType   || '',
                period,
                taxableValue:  parseFloat(r.taxableValue) || 0,
                igst:          parseFloat(r.igst) || 0,
                cgst:          parseFloat(r.cgst) || 0,
                sgst:          parseFloat(r.sgst) || 0,
                cess:          parseFloat(r.cess) || 0,
                sourceSheet:   r.sourceSheet || '',
            }));
            const res = await post(dataUrl(companyId, period, 'purchase_register') + '/bulk', enriched);
            return res.inserted || 0;
        },
        async getByCompany(companyId) {
            try { return await get_(allUrl(companyId, 'purchase_register')); }
            catch (_) { return []; }
        },
        async getByPeriod(companyId, period) {
            try { return await get_(dataUrl(companyId, period, 'purchase_register')); }
            catch (_) { return []; }
        },
        async deleteByPeriod(companyId, period) {
            await ensureWorkspace(companyId, period);
            return del_(dataUrl(companyId, period, 'purchase_register'));
        },
        async countForCompany(companyId) {
            const rows = await this.getByCompany(companyId);
            return rows.length;
        },
    };

    // ─── GSTR 3B ─────────────────────────────────────────────────────────────

    const gstr3b = {
        async upsert(companyId, period, data) {
            await ensureWorkspace(companyId, period);
            // Delete existing 3B for this period then insert fresh
            await del_(dataUrl(companyId, period, 'gstr3b'));
            const rec = [{
                period,
                igst: parseFloat(data.igst) || 0,
                cgst: parseFloat(data.cgst) || 0,
                sgst: parseFloat(data.sgst) || 0,
                cess: parseFloat(data.cess) || 0,
            }];
            return post(dataUrl(companyId, period, 'gstr3b') + '/bulk', rec);
        },
        async getByCompany(companyId) {
            try { return await get_(allUrl(companyId, 'gstr3b')); }
            catch (_) { return []; }
        },
        async getByPeriod(companyId, period) {
            try {
                const rows = await get_(dataUrl(companyId, period, 'gstr3b'));
                return rows[0] || null;
            } catch (_) { return null; }
        },
        async deleteByPeriod(companyId, period) {
            await ensureWorkspace(companyId, period);
            return del_(dataUrl(companyId, period, 'gstr3b'));
        },
        async countForCompany(companyId) {
            const rows = await this.getByCompany(companyId);
            return rows.length;
        },
    };

    // ─── Pending Credit Tags ──────────────────────────────────────────────────

    const tags = {
        tagId(companyId, period, gstin, invoiceNo) {
            return `${companyId}|${period}|${String(gstin).toUpperCase().trim()}|${Fmt.normalizeInvoiceNo(invoiceNo)}`;
        },
        async save(companyId, period, gstin, invoiceNo, tag, notes = '', claimedPeriod = '') {
            await ensureWorkspace(companyId, period);
            const id = this.tagId(companyId, period, gstin, invoiceNo);
            await put_(dataUrl(companyId, period, 'tags') + '/' + encodeURIComponent(id), {
                period,
                supplierGstin: String(gstin).toUpperCase().trim(),
                invoiceNo:     String(invoiceNo).trim(),
                tag,
                tagNotes:      notes,
                claimedPeriod: claimedPeriod || '',
            });
            return { id, period, companyId, supplierGstin: gstin, invoiceNo, tag, tagNotes: notes, claimedPeriod };
        },
        async claim(companyId, period, gstin, invoiceNo, claimedInPeriod) {
            await ensureWorkspace(companyId, period);
            const id = this.tagId(companyId, period, gstin, invoiceNo);
            return patch(dataUrl(companyId, period, 'tags') + '/' + encodeURIComponent(id), { claimedPeriod: claimedInPeriod });
        },
        async unclaim(companyId, period, gstin, invoiceNo) {
            await ensureWorkspace(companyId, period);
            const id = this.tagId(companyId, period, gstin, invoiceNo);
            return patch(dataUrl(companyId, period, 'tags') + '/' + encodeURIComponent(id), { claimedPeriod: '' });
        },
        async remove(companyId, period, gstin, invoiceNo) {
            try {
                await ensureWorkspace(companyId, period);
                const id = this.tagId(companyId, period, gstin, invoiceNo);
                return del_(dataUrl(companyId, period, 'tags') + '/' + encodeURIComponent(id));
            } catch(_) {}
        },
        async getByPeriod(companyId, period) {
            try {
                await ensureWorkspace(companyId, period);
                return await get_(dataUrl(companyId, period, 'tags'));
            } catch (_) { return []; }
        },
        async getByCompany(companyId) {
            try { return await get_(allUrl(companyId, 'tags')); }
            catch (_) { return []; }
        },
        async getCarryForwardQueue(companyId) {
            const all = await this.getByCompany(companyId);
            return all.filter(t => t.tag === 'further_months' && !t.claimedPeriod);
        },
        async getClaimedInPeriod(companyId, period) {
            const all = await this.getByCompany(companyId);
            return all.filter(t => t.claimedPeriod === period);
        },
    };

    // ─── Column Mappings (per-entity; stored in period "global") ─────────────
    // We use a special period "0000" (a non-month slot) for entity-level config

    const GLOBAL_PERIOD = '000000';

    const mappings = {
        async save(companyId, data) {
            await ensureWorkspace(companyId, GLOBAL_PERIOD);
            return post(dataUrl(companyId, GLOBAL_PERIOD, 'column_mappings'), {
                tableType: data.tableType || data.name || 'default',
                sheetName: data.sheetName || '',
                mapping:   data.mapping,
            });
        },
        async getByCompany(companyId) {
            try {
                await ensureWorkspace(companyId, GLOBAL_PERIOD);
                const rows = await get_(dataUrl(companyId, GLOBAL_PERIOD, 'column_mappings'));
                return rows.map(r => ({
                    id:      r.id,
                    name:    r.tableType,
                    mapping: typeof r.mapping === 'string' ? JSON.parse(r.mapping) : r.mapping,
                }));
            } catch (_) { return []; }
        },
        async remove(id) { /* no individual delete exposed for mappings; skip */ },
    };

    // ─── Reconciliation History (stored in entity-level DB) ──────────────────

    const history = {
        async save(companyId, opts) {
            await ensureWorkspace(companyId, GLOBAL_PERIOD);
            // Just insert — getByCompany deduplicates client-side (keeps most recent per period+mode key)
            const rec = [{
                period:      GLOBAL_PERIOD,
                supplierGstin: '',
                invoiceNo:   opts.periodLabel || '',
                tag:         'history',
                tagNotes:    JSON.stringify({
                    mode:        opts.mode,
                    periodFrom:  opts.periodFrom,
                    periodTo:    opts.periodTo,
                    fyLabel:     opts.fyLabel,
                    periodLabel: opts.periodLabel,
                    summary:     opts.summary,
                    gstinCount:  (opts.gstinSummary || []).length,
                    savedAt:     new Date().toISOString(),
                }),
                claimedPeriod: '',
            }];
            return post(dataUrl(companyId, GLOBAL_PERIOD, 'tags') + '/bulk', rec);
        },
        async getByCompany(companyId) {
            try {
                await ensureWorkspace(companyId, GLOBAL_PERIOD);
                const rows = await get_(dataUrl(companyId, GLOBAL_PERIOD, 'tags'));
                return rows
                    .filter(r => r.tag === 'history')
                    .map(r => {
                        let parsed = {};
                        try { parsed = JSON.parse(r.tagNotes || '{}'); } catch(_) {}
                        return { id: r.id, companyId, ...parsed };
                    })
                    .sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
            } catch (_) { return []; }
        },
        async remove(id) {
            // Can't remove without knowing period — use GLOBAL_PERIOD
            try { return del_(`/api/data/${id.split('|')[0]}/${GLOBAL_PERIOD}/tags/${encodeURIComponent(id)}`); }
            catch(_) {}
        },
    };

    // ─── Workspace cache (avoid redundant ensures) ────────────────────────────

    const _wsCache = new Set();

    async function ensureWorkspace(entityId, period) {
        const key = `${entityId}|${period}`;
        if (_wsCache.has(key)) return;
        await post('/api/workspace/ensure', { entityId, period });
        _wsCache.add(key);
    }

    // ─── Uploaded Files (stub — server handles the filesystem) ───────────────

    const uploadedFiles = {
        async save(data) { return data; },
        async getByPeriod(companyId, period) {
            try { return await get_(`/api/files/${companyId}/${period}`); }
            catch (_) { return []; }
        },
        async getByCompany(companyId) { return []; },
        async remove(id) {},
    };

    // ─── Import Purchase Register (BOE-based) ────────────────────────────────

    const importPr = {
        async addRecords(companyId, period, records) {
            await ensureWorkspace(companyId, period);
            const enriched = records.map(r => ({
                boeNo:        String(r.boeNo || '').trim(),
                boeDate:      r.boeDate   || '',
                portCode:     r.portCode  || '',
                period,
                taxableValue: parseFloat(r.taxableValue) || 0,
                igst:         parseFloat(r.igst) || 0,
                cess:         parseFloat(r.cess) || 0,
            }));
            const res = await post(dataUrl(companyId, period, 'import_pr') + '/bulk', enriched);
            return res.inserted || 0;
        },
        async getByCompany(companyId) {
            try { return await get_(allUrl(companyId, 'import_pr')); }
            catch (_) { return []; }
        },
        async getByPeriod(companyId, period) {
            try { return await get_(dataUrl(companyId, period, 'import_pr')); }
            catch (_) { return []; }
        },
        async deleteByPeriod(companyId, period) {
            await ensureWorkspace(companyId, period);
            return del_(dataUrl(companyId, period, 'import_pr'));
        },
    };

    // ─── Import Pending Tags (use existing tags store; sentinel GSTIN = 'IMPORT') ─
    // Tag ID format: companyId|period|IMPORT|sanitizedBOE
    const importTags = {
        tagId(companyId, period, boeNo) {
            return companyId + '|' + period + '|IMPORT|' + ImportReconciliationEngine.sanitizeBOE(boeNo);
        },
        async save(companyId, period, boeNo, tag, notes) {
            const sanitized = ImportReconciliationEngine.sanitizeBOE(boeNo);
            return tags.save(companyId, period, 'IMPORT', sanitized, tag, notes || '', '');
        },
        async claim(companyId, period, boeNo, claimedInPeriod) {
            const sanitized = ImportReconciliationEngine.sanitizeBOE(boeNo);
            return tags.claim(companyId, period, 'IMPORT', sanitized, claimedInPeriod);
        },
        async remove(companyId, period, boeNo) {
            const sanitized = ImportReconciliationEngine.sanitizeBOE(boeNo);
            return tags.remove(companyId, period, 'IMPORT', sanitized);
        },
        async getByCompany(companyId) {
            const all = await tags.getByCompany(companyId);
            return all.filter(function(t) { return t.supplierGstin === 'IMPORT'; });
        },
        async getCarryForwardQueue(companyId) {
            const all = await this.getByCompany(companyId);
            return all.filter(function(t) { return t.tag === 'further_months' && !t.claimedPeriod; });
        },
    };

    // ─── Distinct Periods ─────────────────────────────────────────────────────

    async function getDistinctPeriods(companyId) {
        try {
            const periods = await get_(`/api/workspace/${companyId}/periods`);
            return periods.filter(p => p !== GLOBAL_PERIOD).sort().reverse();
        } catch (_) { return []; }
    }

    return { open, companies, gstr2b, pr, gstr3b, tags, importPr, importTags, mappings, uploadedFiles, history, getDistinctPeriods };
})();
