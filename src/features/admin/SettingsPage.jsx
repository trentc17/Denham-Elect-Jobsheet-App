import { useEffect, useState } from 'react';
import { getPricingSettings, savePricingSettings, saveAppSettings, importLegacyJobs, storageUsage } from '../../api/admin';
import { getAppSettings } from '../../api/jobs';
import { friendlyError } from '../../api/errors';
import { Section, Field, Button, Spinner } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { sanitizeDecimal, formatBytes } from '../../lib/format';
import { Link } from 'react-router-dom';

// Supabase Free plan file storage allowance. Change if the plan changes.
const STORAGE_ALLOWANCE = 1024 ** 3;

const str = v => (v === null || v === undefined ? '' : String(v));

export default function SettingsPage() {
  const toast = useToast();
  const [rates, setRates] = useState(null);
  const [company, setCompany] = useState(null);
  const [busy, setBusy] = useState('');
  const [usage, setUsage] = useState(null);

  useEffect(() => {
    getPricingSettings().then(r => setRates({
      tradesman_rate: str(r.tradesman_rate), senior_apprentice_rate: str(r.senior_apprentice_rate),
      apprentice_rate: str(r.apprentice_rate), disposal_fee: str(r.disposal_fee),
      gst_pct: str(Math.round(Number(r.gst_rate) * 10000) / 100),
    })).catch(e => toast.error(friendlyError(e)));
    getAppSettings().then(setCompany).catch(() => {});
    storageUsage().then(setUsage).catch(() => {});
  }, [toast]);

  const n = v => (v === '' ? 0 : Number(v));

  async function saveRates() {
    setBusy('rates');
    try {
      await savePricingSettings({
        tradesman_rate: n(rates.tradesman_rate), senior_apprentice_rate: n(rates.senior_apprentice_rate),
        apprentice_rate: n(rates.apprentice_rate), disposal_fee: n(rates.disposal_fee),
        gst_rate: n(rates.gst_pct) / 100,
      });
      toast.success('Standard rates saved.');
    } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(''); }
  }

  async function saveCompany() {
    setBusy('company');
    try {
      await saveAppSettings({ company_name: company.company_name, licence_number: company.licence_number, abn: company.abn, terms_text: company.terms_text });
      toast.success('Company details saved.');
    } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(''); }
  }

  async function runImport() {
    setBusy('import');
    try {
      const count = await importLegacyJobs();
      toast.success(count ? `Imported ${count} job${count === 1 ? '' : 's'} from the earlier version.` : 'Nothing to import.');
    } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(''); }
  }

  if (!rates || !company) return <Spinner />;
  const setR = k => v => setRates(r => ({ ...r, [k]: sanitizeDecimal(v) }));
  const setC = k => v => setCompany(c => ({ ...c, [k]: v }));

  return (
    <div className="page-narrow">
      <div className="page-head-main"><div><p className="eyebrow">Administration</p><h1>Settings</h1></div></div>

      {usage && (() => {
        const pct = Math.min(100, (usage.totalBytes / STORAGE_ALLOWANCE) * 100);
        const tone = pct >= 85 ? 'danger' : pct >= 65 ? 'warn' : 'ok';
        return (
          <Section title="Cloud storage" subtitle="Photos, signatures, site maps and PDFs. The Supabase Free plan includes 1 GB.">
            <div className={`usage usage-${tone}`}>
              <div className="progress"><div className="progress-bar" style={{ width: `${Math.max(pct, 1)}%` }} /></div>
              <p><strong>{formatBytes(usage.totalBytes)}</strong> of 1 GB used ({pct.toFixed(pct < 10 ? 1 : 0)}%) · {usage.fileCount} files</p>
            </div>
            {usage.freeableJobs > 0 ? (
              <p className="small">
                {formatBytes(usage.freeableBytes)} can be freed from {usage.freeableJobs} approved or completed job{usage.freeableJobs === 1 ? '' : 's'}.
                Open a job from <Link to="/admin?status=completed">Completed</Link> or <Link to="/admin?status=approved">Approved</Link> and use <em>Free up space</em> once its PDF is saved on the office computer.
              </p>
            ) : <p className="muted small">Nothing to free up at the moment.</p>}
            {tone !== 'ok' && <p className="small"><strong>Storage is getting full.</strong> Free up space on finished jobs, or move to the Supabase Pro plan (100 GB).</p>}
          </Section>
        );
      })()}

      <Section title="Standard rates" subtitle="Used as the starting point when pricing a job. Only administrators can see these.">
        <div className="form-grid form-grid-3">
          <Field label="Tradesman ($/hr ex GST)" value={rates.tradesman_rate} onChange={setR('tradesman_rate')} inputMode="decimal" />
          <Field label="Senior apprentice ($/hr ex GST)" value={rates.senior_apprentice_rate} onChange={setR('senior_apprentice_rate')} inputMode="decimal" />
          <Field label="Apprentice ($/hr ex GST)" value={rates.apprentice_rate} onChange={setR('apprentice_rate')} inputMode="decimal" />
          <Field label="Standard disposal fee ($ ex GST)" value={rates.disposal_fee} onChange={setR('disposal_fee')} inputMode="decimal" />
          <Field label="GST (%)" value={rates.gst_pct} onChange={setR('gst_pct')} inputMode="decimal" />
        </div>
        <div className="toolbar end"><Button variant="primary" onClick={saveRates} loading={busy === 'rates'}>Save rates</Button></div>
      </Section>

      <Section title="Company details" subtitle="Printed on every job sheet PDF.">
        <div className="form-grid">
          <Field label="Company name" value={company.company_name} onChange={setC('company_name')} />
          <Field label="Electrical licence number" value={company.licence_number} onChange={setC('licence_number')} />
          <Field label="ABN" value={company.abn} onChange={setC('abn')} />
        </div>
        <Field label="Terms and Conditions of Trade" multiline rows={10} value={company.terms_text} onChange={setC('terms_text')}
          hint="Shown to clients before they sign and printed as an extra page on the PDF. Leave blank if supplied separately." />
        <div className="toolbar end"><Button variant="primary" onClick={saveCompany} loading={busy === 'company'}>Save company details</Button></div>
      </Section>

      <Section title="Earlier version" subtitle="Bring across job sheets saved by the first version of this app (drawn maps from that version are not carried over).">
        <Button onClick={runImport} loading={busy === 'import'}>Import earlier jobs</Button>
      </Section>
    </div>
  );
}
