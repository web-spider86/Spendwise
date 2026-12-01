import React, { useEffect, useState } from 'react';
import { Download, Upload, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatMoney } from '../utils/currency';
import { PremiumGate } from '../components/PremiumGate';

function parseCsvText(text: string): { headers: string[]; rows: string[][] } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);
  return { headers, rows };
}

interface MonthlyReport {
  month: string;
  total: number;
  count: number;
  byCategory: Array<{ name: string; kind: string; count: number; total: number }>;
  expenses: Array<{ date: string; merchant: string; category_name: string; account_name: string; amount: number; note: string }>;
}

export const ReportsPage: React.FC = () => {
  const { user, accounts, dataVersion, bumpDataVersion, showToast } = useApp();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [report, setReport] = useState<MonthlyReport | null>(null);

  // CSV Import column mapping state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [colDate, setColDate] = useState(0);
  const [colAmount, setColAmount] = useState(1);
  const [colMerchant, setColMerchant] = useState(2);
  const [colNote, setColNote] = useState(-1);
  const [colCategory, setColCategory] = useState(-1);
  const [importAccountId, setImportAccountId] = useState<number>(0);
  const [importing, setImporting] = useState(false);

  const cur = user?.currency || 'USD';

  useEffect(() => {
    if (accounts.length > 0 && !importAccountId) {
      setImportAccountId(accounts[0].id);
    }
  }, [accounts, importAccountId]);

  useEffect(() => {
    if (user?.plan !== 'premium') return;
    api<MonthlyReport>(`/api/reports/monthly?month=${month}`).then(setReport);
  }, [month, dataVersion, user?.plan]);

  if (user?.plan !== 'premium') {
    return <PremiumGate featureName="CSV Import & PDF/CSV Reports" />;
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsvText(String(reader.result || ''));
      setCsvHeaders(parsed.headers);
      setCsvRows(parsed.rows);
      // Guess initial mapping
      const lower = parsed.headers.map((h) => h.toLowerCase());
      setColDate(Math.max(0, lower.findIndex((h) => h.includes('date'))));
      setColAmount(Math.max(0, lower.findIndex((h) => h.includes('amount') || h.includes('price') || h.includes('total'))));
      setColMerchant(Math.max(0, lower.findIndex((h) => h.includes('merchant') || h.includes('desc') || h.includes('name'))));
      setColNote(lower.findIndex((h) => h.includes('note') || h.includes('memo')));
      setColCategory(lower.findIndex((h) => h.includes('cat')));
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async () => {
    const mapped = csvRows
      .map((row) => ({
        date: row[colDate] || new Date().toISOString().slice(0, 10),
        amount: Math.abs(parseFloat((row[colAmount] || '').replace(/[^0-9.-]/g, ''))),
        merchant: colMerchant >= 0 ? row[colMerchant] || '' : '',
        note: colNote >= 0 ? row[colNote] || '' : '',
        category: colCategory >= 0 ? row[colCategory] || '' : '',
      }))
      .filter((r) => !Number.isNaN(r.amount) && r.amount > 0);

    if (mapped.length === 0) {
      showToast('No valid positive amounts found with current column mapping.', 'error');
      return;
    }

    setImporting(true);
    try {
      const res = await api<{ imported: number }>('/api/import-export/csv-import', {
        method: 'POST',
        body: JSON.stringify({ defaultAccountId: importAccountId, rows: mapped }),
      });
      showToast(`Imported ${res.imported} expenses!`, 'success');
      setCsvHeaders([]);
      setCsvRows([]);
      bumpDataVersion();
    } catch (err: any) {
      showToast(err.message || 'Import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handlePdfExport = () => {
    if (!report) return;
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text(`SpendWise Monthly Report — ${report.month}`, 14, 20);
    doc.setFontSize(11);
    doc.text(`Total Spent: ${formatMoney(report.total, cur)} (${report.count} transactions)`, 14, 28);

    autoTable(doc, {
      startY: 35,
      head: [['Category', 'Kind', 'Count', 'Total']],
      body: report.byCategory.map((c) => [c.name, c.kind, String(c.count), formatMoney(c.total, cur)]),
    });

    const afterCatY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 10 : 90;
    autoTable(doc, {
      startY: afterCatY,
      head: [['Date', 'Merchant', 'Category', 'Account', 'Amount']],
      body: report.expenses.slice(0, 60).map((e) => [
        e.date,
        e.merchant || '—',
        e.category_name,
        e.account_name,
        formatMoney(e.amount, cur),
      ]),
    });

    doc.save(`spendwise-report-${report.month}.pdf`);
    showToast('PDF report downloaded!', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Reports, CSV Import & Export</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Import bank CSVs with column mapping or export monthly PDF and CSV reports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
          <a
            href={`/api/import-export/expenses.csv?month=${month}`}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </a>
          <button
            onClick={handlePdfExport}
            disabled={!report}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" /> PDF Report
          </button>
        </div>
      </div>

      {/* CSV Import with Column Mapping */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Upload className="w-4 h-4 text-indigo-600" /> CSV Import with Column Mapping
            </h2>
            <p className="text-xs text-slate-500">Upload any CSV file and map columns before importing.</p>
          </div>
          <label className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer">
            Choose CSV File
            <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>

        {csvHeaders.length > 0 && (
          <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Date Column', val: colDate, set: setColDate, req: true },
                { label: 'Amount Column', val: colAmount, set: setColAmount, req: true },
                { label: 'Merchant Column', val: colMerchant, set: setColMerchant, req: false },
                { label: 'Note Column', val: colNote, set: setColNote, req: false },
                { label: 'Category Column', val: colCategory, set: setColCategory, req: false },
              ].map((m) => (
                <div key={m.label}>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">{m.label}</label>
                  <select
                    value={m.val}
                    onChange={(e) => m.set(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    {!m.req && <option value={-1}>— Skip —</option>}
                    {csvHeaders.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Target Account</label>
                <select
                  value={importAccountId}
                  onChange={(e) => setImportAccountId(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr>
                    {csvHeaders.map((h, i) => (
                      <th key={i} className="px-3 py-2 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {csvRows.slice(0, 4).map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-1.5">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setCsvHeaders([]);
                  setCsvRows([]);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleImportSubmit}
                disabled={importing}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                {importing ? 'Importing...' : `Import ${csvRows.length} Rows`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Monthly Report Preview */}
      {report && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-base">Monthly Summary ({report.month})</h2>
            <div className="text-lg font-bold">{formatMoney(report.total, cur)}</div>
          </div>
          {report.byCategory.length === 0 ? (
            <p className="text-xs text-slate-500">No expenses recorded in {report.month}.</p>
          ) : (
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
              {report.byCategory.map((c) => (
                <div key={c.name} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 flex justify-between text-xs">
                  <span>
                    <strong>{c.name}</strong> ({c.count})
                  </span>
                  <span className="font-semibold">{formatMoney(c.total, cur)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
