import { useEffect, useState } from 'react';
import { getPricingSettings, savePricingSettings, saveAppSettings, importLegacyJobs } from '../../api/admin';
import { getAppSettings } from '../../api/jobs';
import { friendlyError } from '../../api/errors';
import { Section, Field, Button, Spinner } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { sanitizeDecimal } from '../../lib/format';
import NotificationsCard from './NotificationsCard';
import StorageCard from './StorageCard';
import SaveFolderCard from './SaveFolderCard';
import { useAuth } from '../../auth/AuthProvider';

const str = v => (v === null || v === undefined ? '' : String(v));

export default function SettingsPage() {
  const toast = useToast();
  const { canSeePricing } = useAuth();
  const [rates, setRates] = useState(null);
  const [company, setCompany] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (canSeePricing) getPricingSettings().then(r => setRates({
      tradesman_rate: str(r.tradesman_rate), senior_apprentice_rate: str(r.senior_apprentice_rate),
      apprentice_rate: str(r.apprentice_rate),
      gst_pct: str(Math.round(Number(r.gst_rate) * 10000) / 100),
    })).catch(e => toast.error(friendlyError(e)));
    getAppSettings().then(setCompany).catch(() => {});
  }, [toast, canSeePricing]);

  const n = v => (v === '' ? 0 : Number(v));

  async function saveRates() {
    setBusy('rates');
    try {
      await savePricingSettings({
        tradesman_rate: n(rates.tradesman_rate), senior_apprentice_rate: n(rates.senior_apprentice_rate),
        apprentice_rate: n(rates.apprentice_rate),
        gst_rate: n(rates.gst_pct) / 100,
      });
      toast.success('Hourly rates saved.');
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

  if ((canSeePricing && !rates) || !company) return <Spinner />;
  const setR = k => v => setRates(r => ({ ...r, [k]: sanitizeDecimal(v) }));
  const setC = k => v => setCompany(c => ({ ...c, [k]: v }));

  return (
    <div className="page-narrow">
      <div className="page-head-main"><div><p className="eyebrow">Administration</p><h1>Settings</h1></div></div>

      <NotificationsCard />

      <StorageCard />

      <SaveFolderCard />

      {canSeePricing && (
        <Section title="Hourly rates" subtitle="Filled in automatically when pricing every job (you can still change them on a job). Only administrators can see these.">
          <div className="form-grid form-grid-3">
            <Field label="Tradesman ($/hr ex GST)" value={rates.tradesman_rate} onChange={setR('tradesman_rate')} inputMode="decimal" />
            <Field label="Senior apprentice ($/hr ex GST)" value={rates.senior_apprentice_rate} onChange={setR('senior_apprentice_rate')} inputMode="decimal" />
            <Field label="Junior apprentice ($/hr ex GST)" value={rates.apprentice_rate} onChange={setR('apprentice_rate')} inputMode="decimal" />
            <Field label="GST (%)" value={rates.gst_pct} onChange={setR('gst_pct')} inputMode="decimal" />
          </div>
          <div className="toolbar end"><Button variant="primary" onClick={saveRates} loading={busy === 'rates'}>Save rates</Button></div>
        </Section>
      )}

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
