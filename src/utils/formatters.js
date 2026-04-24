/**
 * formatters.js — Currency, date, period, and string utilities
 */

const Fmt = (() => {
    const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

    function currency(n) {
        if (n === null || n === undefined || isNaN(n)) return '—';
        return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function compactNum(n) {
        if (n === null || n === undefined || isNaN(n)) return '—';
        const abs = Math.abs(n);
        const sign = n < 0 ? '-' : '';
        if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + 'Cr';
        if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + 'L';
        if (abs === 0) return '₹0';
        return sign + '₹' + abs.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    }

    function displayPeriod(p) {
        if (!p || p.length < 6) return p || '—';
        const mm = parseInt(p.slice(0, 2), 10) - 1;
        const yyyy = p.slice(2);
        return `${MONTH_NAMES[mm] || p.slice(0, 2)} ${yyyy}`;
    }

    function parseDate(d) {
        if (!d) return '';
        if (d instanceof Date) return d.toISOString().split('T')[0];
        const s = String(d).trim();
        const m1 = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
        if (m1) return `${m1[3]}-${m1[2]}-${m1[1]}`;
        const m2 = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (m2) return `${m2[3]}-${m2[2]}-${m2[1]}`;
        return s;
    }

    function normalizeInvoiceNo(n) {
        return String(n == null ? '' : n)
            .trim()                                   // trim hidden leading/trailing whitespace & line breaks first
            .toUpperCase()
            .replace(/\s+/g, '')                      // remove any remaining internal whitespace
            .replace(/(^|[^0-9])0+([0-9])/g, '$1$2') // strip leading zeros from each numeric segment
            .replace(/(^|[^0-9])0+([0-9])/g, '$1$2') // second pass for cases like /00178
            .replace(/[^A-Z0-9]/g, '');              // strip special chars (/, -, \, . etc.)
    }

    function normalizeGstin(g) {
        return String(g == null ? '' : g).trim().toUpperCase().replace(/\s+/g, '');
    }

    function getReturnPeriods(count = 36) {
        const periods = [];
        const now = new Date();
        for (let i = 0; i < count; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const yyyy = d.getFullYear();
            periods.push({ value: `${mm}${yyyy}`, label: `${MONTH_NAMES[d.getMonth()]} ${yyyy}` });
        }
        return periods;
    }

    function truncate(s, len = 20) {
        if (!s) return '';
        return s.length > len ? s.slice(0, len) + '…' : s;
    }

    function escHtml(str) {
        const d = document.createElement('div');
        d.textContent = str || '';
        return d.innerHTML;
    }

    function diffClass(v) {
        if (v > 0.5) return 'diff-pos';
        if (v < -0.5) return 'diff-neg';
        return 'diff-zero';
    }

    function diffCell(v) {
        if (v === null || v === undefined || isNaN(v)) return '<td class="num">—</td>';
        const cls = diffClass(v);
        const sign = v > 0 ? '+' : '';
        return `<td class="num ${cls}">${sign}${currency(v)}</td>`;
    }

    return { currency, compactNum, displayPeriod, parseDate, normalizeInvoiceNo, normalizeGstin, getReturnPeriods, truncate, escHtml, diffClass, diffCell };
})();
