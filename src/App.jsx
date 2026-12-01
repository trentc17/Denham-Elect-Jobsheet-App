import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import { BRAND, LOGO_DATA_URI } from './brand';

import './App.css';

const checkGroups = [
  { group: 'Visual checks – internal', items: [
    'Cables in the roof space are properly terminated and enclosed',
    'There are no exposed live terminals on fittings, appliances or accessories',
    'All fittings and accessories are properly secured',
    'All restricted zones have been checked for compliance',
    'Roof insulation is prevented from covering downlights and LV canopies installed where required',
  ] },
  { group: 'Visual checks – external', items: [
    'Equipotential bonds are in place where required',
    'The earth stake is installed in a location exposed to the weather and fitted with a main earth label',
    'All earth connections have been painted with galvanising paint',
  ] },
  { group: 'Switchboard', items: [
    'RCDs have been installed on all new light and power circuits',
    'All switchboard mounted equipment is correctly rated and terminations tightened',
    'All cable entries have been sealed',
    'All circuits not connected and tagged',
    'MEN connection is installed',
    'All metal parts of the enclosure are earthed',
    'Circuit schedules have been provided and site map of underground services',
  ] },
  { group: 'Testing', items: [
    'Earth continuity of all exposed metal parts and earth connections',
    'Earth resistance of the main earth conductor (must be <0.5Ω)',
    'Compliance with earth fault loop impedance requirements (per table 8.1/8.2)',
    'All socket outlets and switches checked for polarity',
    'Consumer mains checked for correct polarity and phase rotation',
    'Submains checked for correct polarity and phase rotation',
    'RCDs checked for correct operation and tripping',
    'All earth conductors checked for continuity',
    'All apparatus checked for correct functionality',
    'All cabling checked for insulation resistance test (>1MΩ)',
    'MEN Removed Test',
    'MEN reinstated on conclusion of all tests',
    'All works comply with AS/NZS3000, WAER and any other relevant standards',
  ] },
];

const STORAGE_KEY = 'denham-electrical-job-sheet-draft-v2';
const today = new Date().toISOString().slice(0, 10);
const blankJob = () => ({
  meterNumber: '', tradesperson: '', clientOrder: '', safetyCertificate: '', address: '',
  jobDate: today, description: '', email: '',
  labour: [{ date: today, name: '', start: '', finish: '', travel: '', totalHours: '' }],
  materials: [{ quantity: '', description: '', supplier: '', cost: '', costExGst: '' }],
  disposalFee: '', tradesmanHours: '', tradesmanRate: '', seniorApprenticeHours: '', seniorApprenticeRate: '',
  apprenticeHours: '', apprenticeRate: '', totalExGst: '', gst: '', totalIncGst: '',
  denhamSigned: '', denhamNamePosition: '', denhamDate: '', clientSigned: '', clientNamePosition: '', clientDate: '',
});
const blankChecks = () => ({ results: {}, earthResistance: '', earthFaultLoop: '', rcdTripTime: '', menAN: '', menAE: '', menNE: '', comments: '', mapNotes: '', mapImage: '' });

function loadDraft() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    return JSON.parse(saved);
  } catch { return null; }
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function exportJobPDF(job, checks, checkGroups) {
  const money = value => value ? `$${escapeHtml(value)}` : '';

  const materialRows = job.materials.map(r => `
    <tr>
      <td>${escapeHtml(r.quantity)}</td>
      <td>${escapeHtml(r.description)}</td>
      <td>${escapeHtml(r.supplier)}</td>
      <td>${money(r.cost)}</td>
      <td>${money(r.costExGst)}</td>
    </tr>
  `).join('');

  const chargeRows = [
    ['','Recycle / disposal Fee','','',job.disposalFee],
    ['HR','LABOUR - Tradesman','','',job.tradesmanHours && job.tradesmanRate
      ? `${job.tradesmanHours} hrs @ $${job.tradesmanRate}/hr` : ''],
    ['HR','LABOUR - Senior Apprentice','','',job.seniorApprenticeHours && job.seniorApprenticeRate
      ? `${job.seniorApprenticeHours} hrs @ $${job.seniorApprenticeRate}/hr` : ''],
    ['HR','LABOUR - Apprentice','','',job.apprenticeHours && job.apprenticeRate
      ? `${job.apprenticeHours} hrs @ $${job.apprenticeRate}/hr` : ''],
  ].map(row => `
    <tr class="charge-row">
      <td>${escapeHtml(row[0])}</td>
      <td>${escapeHtml(row[1])}</td>
      <td>${escapeHtml(row[2])}</td>
      <td>${row[3] ? money(row[3]) : ''}</td>
      <td>${row[4] ? money(row[4]) : ''}</td>
    </tr>
  `).join('');

  const checkRows = checkGroups.map((group, gi) => `
    <tr class="group-row">
      <td colspan="4">${escapeHtml(group.group)}</td>
    </tr>
    ${group.items.map((item, ii) => {
      const key = `${gi}-${ii}`;
      let reading = '';

      if (gi === 3 && ii === 1) reading = checks.earthResistance;
      if (gi === 3 && ii === 2) reading = checks.earthFaultLoop;
      if (gi === 3 && ii === 6) reading = checks.rcdTripTime
        ? `${checks.rcdTripTime} (trip time)` : '';

      if (gi === 3 && ii === 10) {
        reading = `A–N: ${checks.menAN || '—'} V   A–E: ${checks.menAE || '—'} V   N–E: ${checks.menNE || '—'} V`;
      }

      return `
        <tr class="check-row">
          <td>${escapeHtml(item)}</td>
          <td class="reading">${escapeHtml(reading)}</td>
          <td class="tick">${checks.results[key] === 'OK' ? '✓' : ''}</td>
          <td class="tick">${checks.results[key] === 'N/A' ? '✓' : ''}</td>
        </tr>
      `;
    }).join('')}
  `).join('');
const formatDate = (date) => {
  if (!date) return '';
  const parts = date.split('-');
  if (parts.length !== 3) return date;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Denham Electrical Job Sheet</title>
      <style>
        @page {
          size: A4;
          margin: 9mm;
        }

        * { box-sizing: border-box; }

        body {
          font-family: Arial, sans-serif;
          color: #111111;
          font-size: 9px;
          margin: 0;
        }

        h1 { font-size: 19px; margin: 0; }
        h2 {
          font-size: 14px;
          border-bottom: 2px solid #d4a448;
          padding-bottom: 4px;
          margin: 10px 0 7px;
        }
        h3 {
          font-size: 10px;
          margin: 9px 0 4px;
        }

        .header {
          background: #111111;
          color: white;
          padding: 10px;
          margin-bottom: 9px;
          border-bottom: 3px solid #d4a448;
          display: flex;
          align-items: center;
          gap: 12px;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }

        .header img { width: 46px; height: auto; display: block; }

        .header h1 { color: #d4a448; letter-spacing: 1.5px; }

        .subtitle { color: #c9c9c9; }

        .subtitle {
          margin-top: 4px;
          font-size: 9px;
        }

        .grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 5px;
        }

        .field {
          border: 1px solid #aaa;
          padding: 5px;
          min-height: 25px;
          overflow-wrap: anywhere;
        }

        .field strong {
          display: block;
          font-size: 8px;
          color: #555;
          margin-bottom: 3px;
        }

        table {
          width: 100%;
          border-collapse: collapse;
          margin: 5px 0 8px;
        }

        th, td {
          border: 1px solid #999;
          padding: 4px;
          text-align: left;
          vertical-align: middle;
        }

        th {
          background: #ededec;
          font-size: 8px;
        }

        .materials-table th:nth-child(1) { width: 8%; }
        .materials-table th:nth-child(2) { width: 43%; }
        .materials-table th:nth-child(3) { width: 16%; }
        .materials-table th:nth-child(4) { width: 15%; }
        .materials-table th:nth-child(5) { width: 18%; }

        .charge-row td {
          font-weight: 600;
          padding-top: 3px;
          padding-bottom: 3px;
        }

        .totals {
          width: 38%;
          margin-left: auto;
          margin-top: -8px;
          margin-bottom: 8px;
        }

        .totals td {
          padding: 4px 6px;
        }

        .totals td:last-child {
          text-align: right;
          width: 35%;
        }

        .grand-total td {
          font-weight: bold;
          border-top: 2px solid #d4a448;
        }

        .section { margin-top: 8px; }

        .signatures {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          margin-top: 12px;
        }

        .signature {
          border: 1px solid #aaa;
          padding: 7px;
          min-height: 75px;
        }

        .signature p {
          margin: 7px 0;
          border-bottom: 1px solid #bbb;
          min-height: 12px;
        }

        .declaration {
          border: 1px solid #aaa;
          padding: 7px;
          margin-top: 10px;
          font-size: 8px;
          line-height: 1.3;
        }

        .page-two {
          page-break-before: always;
          break-before: page;
        }

        .check-table {
          font-size: 8px;
          margin: 4px 0 6px;
        }

        .check-table th,
        .check-table td {
          padding: 2px 3px;
          line-height: 1.15;
        }

        .check-table th:nth-child(1) { width: 66%; }
        .check-table th:nth-child(2) { width: 22%; }
        .check-table th:nth-child(3),
        .check-table th:nth-child(4) { width: 6%; }

        .group-row td {
          background: #ededec;
          font-weight: bold;
          padding: 3px;
        }

        .reading {
          font-size: 7px;
        }

        .tick {
          text-align: center;
          font-size: 10px;
          font-weight: bold;
        }

        .comments {
          border: 1px solid #aaa;
          min-height: 17mm;
          padding: 5px;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .map-box {
          border: 1px solid #aaa;
          height: 43mm;
          padding: 5px;
          overflow: hidden;
          margin-top: 4px;
        }

        .map {
          max-width: 100%;
          max-height: 34mm;
          object-fit: contain;
          display: block;
          margin: 2px auto;
        }

        .map-notes {
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        @media screen {
          body {
            max-width: 190mm;
            margin: 20px auto;
          }
        }

        @media print {
          .page-two {
            page-break-before: always;
          }

          .check-table tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      </style>
    </head>

    <body>
      <div class="header">
        <img src="${LOGO_DATA_URI}" alt="Denham Electrical logo">
        <div>
          <h1>DENHAM ELECTRICAL</h1>
          <div class="subtitle">JOB SHEET & INSTALLATION RECORD</div>
        </div>
      </div>

      <h2>Job Sheet</h2>

      <div class="grid">
        ${[
          ['Meter #', job.meterNumber],
          ['Client name / Order #', job.clientOrder],
          ['Tradesman', job.tradesperson],
          ['Electrical Safety Cert. #', job.safetyCertificate],
          ['Job address', job.address],
          ['Job date', job.jobDate],
          ['Email', job.email],
        ].map(([label, value]) => `
          <div class="field">
            <strong>${label}</strong>
            ${escapeHtml(label === 'Job date' ? formatDate(value) : value)}
          </div>
        `).join('')}
      </div>

      <div class="section">
        <h3>Labour record</h3>
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Name</th><th>Start</th>
              <th>Finish</th><th>Travel</th><th>Total hrs</th>
            </tr>
          </thead>
          <tbody>
            ${job.labour.map(r => `
              <tr>
                <p>Date: ${escapeHtml(formatDate(job.denhamDate))}</p>
                <td>${escapeHtml(r.name)}</td>
                <td>${escapeHtml(r.start)}</td>
                <td>${escapeHtml(r.finish)}</td>
                <td>${escapeHtml(r.travel)}</td>
                <td>${escapeHtml(r.totalHours)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="section">
        <h3>Job description</h3>
        <div class="field">${escapeHtml(job.description)}</div>
      </div>

      <div class="section">
        <h3>Materials and charges</h3>
        <table class="materials-table">
          <thead>
            <tr>
              <th>Qty.</th>
              <th>Materials used</th>
              <th>Supplier</th>
              <th>$ Cost</th>
              <th>$ Cost exc. GST</th>
            </tr>
          </thead>
          <tbody>
            ${materialRows}
            ${chargeRows}
          </tbody>
        </table>

        <table class="totals">
          <tbody>
            <tr>
              <td>Total exc GST $</td>
              <td>${money(job.totalExGst)}</td>
            </tr>
            <tr>
              <td>GST</td>
              <td>${money(job.gst)}</td>
            </tr>
            <tr class="grand-total">
              <td>Total inc GST $</td>
              <td>${money(job.totalIncGst)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="declaration">
        <strong>Declaration</strong>
        <p>
          I certify that the above information is true and correct and that I am authorised to make this application for credit. I have read and understand the TERMS AND CONDITIONS OF TRADE (overleaf or attached) of Denham Electrical Pty Ltd which form part of, and are intended to be read in conjunction with this Job sheet and agree to be bound by those conditions. I authorise the use of my personal information as detailed in the Privacy Act clause therein. I agree that if I am a director or a shareholder (owning at least 15% of the shares) of the Client I shall be personally liable for the performance of the Client's obligations under this contract.
        </p>
      </div>

      <div class="signatures">
        <div class="signature">
          <strong>DENHAM TO SIGN</strong>
          <p>Signed: ${escapeHtml(job.denhamSigned)}</p>
          <p>Name / Position: ${escapeHtml(job.denhamNamePosition)}</p>
          <p>Date: ${escapeHtml(formatDate(job.denhamDate))}</p>
        </div>

        <div class="signature">
          <strong>CLIENT TO SIGN</strong>
          <p>Signed: ${escapeHtml(job.clientSigned)}</p>
          <p>Name / Position: ${escapeHtml(job.clientNamePosition)}</p>
          <p>Date: ${escapeHtml(formatDate(job.clientDate))}</p>
        </div>
      </div>

      <div class="page-two">
        <div class="header">
          <img src="${LOGO_DATA_URI}" alt="Denham Electrical logo">
          <div>
            <h1>DENHAM ELECTRICAL</h1>
            <div class="subtitle">COMPULSORY INSTALLATION CHECK AND TEST SHEET</div>
          </div>
        </div>

        <table class="check-table">
          <thead>
            <tr>
              <th>Installation checks</th>
              <th>Result / readings</th>
              <th>OK</th>
              <th>N/A</th>
            </tr>
          </thead>
          <tbody>
            ${checkRows}
          </tbody>
        </table>

        <h3>Comments</h3>
        <div class="comments">${escapeHtml(checks.comments)}</div>

        <h3>Map</h3>
        <div class="map-box">
          <div class="map-notes">${escapeHtml(checks.mapNotes)}</div>
          ${checks.mapImage
            ? `<img class="map" src="${checks.mapImage}" alt="Site map">`
            : ''}
        </div>
      </div>

      <script>
        window.onload = () => window.print();
      <\/script>
    </body>
    </html>
  `;

  const printWindow = window.open('', '_blank');

  if (!printWindow) {
    alert('Please allow pop-ups for this site to export the PDF.');
    return;
  }

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
function MapDrawingPad({ value, onChange }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (value) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = value;
    }
  }, [value]);

  function getPosition(e) {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();

    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function startDrawing(e) {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const pos = getPosition(e);

    drawing.current = true;
    canvas.setPointerCapture(e.pointerId);

    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = BRAND.black;
  }

  function draw(e) {
    if (!drawing.current) return;

    const ctx = canvasRef.current.getContext('2d');
    const pos = getPosition(e);

    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  }

  function stopDrawing() {
    if (!drawing.current) return;

    drawing.current = false;
    const canvas = canvasRef.current;
    onChange(canvas.toDataURL('image/png'));
  }

  function clearDrawing() {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    onChange('');
  }

  return (
    <div className="map-drawing-section">
      <label className="field-label">Site map / drawing</label>
      <p className="map-drawing-help">
        Draw using your finger or mouse in the area below.
      </p>

      <canvas
        ref={canvasRef}
        width={1200}
        height={500}
        className="map-drawing-canvas"
        onPointerDown={startDrawing}
        onPointerMove={draw}
        onPointerUp={stopDrawing}
        onPointerCancel={stopDrawing}
      />

      <button
        type="button"
        className="secondary-button"
        onClick={clearDrawing}
      >
        Clear drawing
      </button>
    </div>
  );
}
function App() {
  const [session, setSession] = useState(null);
const [authLoading, setAuthLoading] = useState(true);

useEffect(() => {
  supabase.auth.getSession().then(({ data }) => {
    setSession(data.session);
    setAuthLoading(false);
  });

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    setSession(session);
  });

  return () => subscription.unsubscribe();
}, []);

async function handleLogout() {
  await supabase.auth.signOut();
}
  useEffect(() => {
  async function testConnection() {
    const { error } = await supabase
      .from('jobs')
      .select('id')
      .limit(1);

    if (error) {
      console.error('Supabase connection issue:', error.message);
    } else {
      console.log('Supabase connected successfully!');
    }
  }

  testConnection();
}, []);
  const saved = useMemo(loadDraft, []);
  const [step, setStep] = useState(0);
  const [job, setJob] = useState(() => saved?.job || blankJob());
  const [checks, setChecks] = useState(() => saved?.checks || blankChecks());
  const [declaration, setDeclaration] = useState(() => saved?.declaration || false);
  useEffect(() => {
  async function loadCloudDraft() {
    if (!session?.user?.id) return;

    const { data, error } = await supabase
      .from('jobs')
      .select('id, job_data')
      .eq('created_by', session.user.id)
      .eq('status', 'draft')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('Could not load cloud draft:', error.message);
      return;
    }

    if (data) {
      setCloudJobId(data.id);
      setJob(data.job_data.job || blankJob());
      setChecks(data.job_data.checks || blankChecks());
      setDeclaration(data.job_data.declaration || false);

      console.log('Cloud draft loaded successfully');
    }
  }

  async function initialiseCloudDraft() {
    try {
      await loadCloudDraft();
    } finally {
      setCloudDraftLoaded(true);
    }
  }

  if (session?.user?.id) {
    initialiseCloudDraft();
  }
}, [session]);
  const [saveLabel, setSaveLabel] = useState('Draft saves automatically on this device');
const [cloudJobId, setCloudJobId] = useState(null);
const [cloudDraftLoaded, setCloudDraftLoaded] = useState(false);
const [myJobs, setMyJobs] = useState([]);
const [showMyJobs, setShowMyJobs] = useState(false);
const [jobsLoading, setJobsLoading] = useState(false);
const [viewingJob, setViewingJob] = useState(null);
async function loadMyJobs() {
  setJobsLoading(true);

  const { data, error } = await supabase
    .from('jobs')
    .select('id, status, job_data, created_at, updated_at')
    .eq('created_by', session.user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Could not load jobs:', error.message);
    alert('Could not load your previous jobs.');
  } else {
    setMyJobs(data || []);
  }

  setJobsLoading(false);
}
async function saveJobToCloud() {
  if (!session?.user?.id) return;

  const jobData = {
    job,
    checks,
    declaration
  };

  if (cloudJobId) {
    const { error } = await supabase
      .from('jobs')
      .update({ job_data: jobData })
      .eq('id', cloudJobId);

    if (error) {
      console.error('Cloud save failed:', error.message);
      setSaveLabel('Cloud save failed');
      return;
    }
  } else {
    const { data, error } = await supabase
      .from('jobs')
      .insert({
        created_by: session.user.id,
        status: 'draft',
        job_data: jobData
      })
      .select('id')
      .single();

    if (error) {
      console.error('Cloud save failed:', error.message);
      setSaveLabel('Cloud save failed');
      return;
    }

    setCloudJobId(data.id);
  }

  setSaveLabel('Draft saved to cloud');
}
 useEffect(() => {
  // Keep a local backup
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ job, checks, declaration })
    );
    setSaveLabel('Draft saved on this device');
  } catch {
    setSaveLabel('Unable to save draft in this browser');
  }

  // Wait until the cloud draft has finished loading
  if (!session?.user?.id || !cloudDraftLoaded) return;

  // Automatically save to Supabase after 1.5 seconds
  const timer = setTimeout(() => {
    saveJobToCloud();
  }, 1500);

  return () => clearTimeout(timer);

}, [job, checks, declaration, session, cloudDraftLoaded, cloudJobId]);

  const totalChecks = checkGroups.reduce((sum, group) => sum + group.items.length, 0);
  const markedChecks = Object.values(checks.results).filter(value => value === 'OK' || value === 'N/A').length;
  const okCount = Object.values(checks.results).filter(value => value === 'OK').length;
  const naCount = Object.values(checks.results).filter(value => value === 'N/A').length;

  function updateJob(field, value) { setJob(previous => ({ ...previous, [field]: value })); }
  function updateCheck(field, value) { setChecks(previous => ({ ...previous, [field]: value })); }
  function updateRow(section, index, field, value) {
    setJob(previous => ({ ...previous, [section]: previous[section].map((row, i) => i === index ? { ...row, [field]: value } : row) }));
  }
  function addRow(section, row) { setJob(previous => ({ ...previous, [section]: [...previous[section], row] })); }
  function removeRow(section, index) { setJob(previous => ({ ...previous, [section]: previous[section].filter((_, i) => i !== index) })); }
  function setResult(key, value) { setChecks(previous => ({ ...previous, results: { ...previous.results, [key]: previous.results[key] === value ? '' : value } })); }
  function handleMapImage(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => updateCheck('mapImage', reader.result);
    reader.readAsDataURL(file);
  }
if (authLoading) {
  return <p>Loading...</p>;
}

if (!session) {
  return (
    <div className="login-card">
      <img className="brand-logo" src={LOGO_DATA_URI} alt="Denham Electrical logo" />
      <h2>DENHAM ELECTRICAL</h2>
      <p>Please sign in to continue.</p>

      <form onSubmit={async (e) => {
        e.preventDefault();

        const { error } = await supabase.auth.signInWithPassword({
          email: e.target.email.value,
          password: e.target.password.value
        });

        if (error) {
          alert(error.message);
        }
      }}>
        <input
          name="email"
          type="email"
          placeholder="Email address"
          required
        />

        <input
          name="password"
          type="password"
          placeholder="Password"
          required
        />

        <button type="submit" className="primary-button">
          Sign in
        </button>
      </form>
    </div>
  );
}
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><img className="brand-logo" src={LOGO_DATA_URI} alt="Denham Electrical logo" /><div><h1>DENHAM ELECTRICAL</h1><span>JOB SHEET & INSTALLATION RECORD</span></div></div>
        <div className="topbar-status">JOB SHEET</div>
      </header>

      <main className="main-content">
        <div className="page-heading"><div><p className="eyebrow">DENHAM ELECTRICAL</p><h2>Electrical job sheet</h2><p className="subheading">Digital version of the Denham Electrical job sheet and compulsory installation check and test sheet.</p></div></div>
        <div className="save-status">● {saveLabel}</div>



        <div>
  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '15px' }}>
    <button
      type="button"
      className="secondary-button"
      onClick={() => {
        setShowMyJobs(true);
        loadMyJobs();
      }}
    >
      My Jobs
    </button>
  </div>

  {!showMyJobs && (
    <nav className="step-navigation">
      {['Job sheet', 'Installation checks', 'Review'].map((name, index) => (
        <button
          key={name}
          className={`step-button ${step === index ? 'active' : ''} ${step > index ? 'completed' : ''}`}
          onClick={() => setStep(index)}
        >
          <span className="step-number">{step > index ? '✓' : index + 1}</span>
          <span>{name}</span>
        </button>
      ))}
    </nav>
  )}
</div>

        {showMyJobs ? (
  <section className="panel">
    <PanelHeading
      title="My Jobs"
      subtitle="View your previously saved and submitted job sheets."
    />

    <button
      type="button"
      onClick={() => setShowMyJobs(false)}
      style={{ marginBottom: '20px' }}
    >
      Back to job sheet
    </button>

    {viewingJob ? (
  <div>
    <button
      type="button"
      onClick={() => setViewingJob(null)}
      style={{ marginBottom: '15px' }}
    >
      Back to My Jobs
    </button>

    <h3>Job Details</h3>

    <p><strong>Client:</strong> {viewingJob.job_data?.job?.clientOrder}</p>
    <p><strong>Address:</strong> {viewingJob.job_data?.job?.address}</p>
    <p><strong>Tradesman:</strong> {viewingJob.job_data?.job?.tradesperson}</p>
    <p><strong>Meter Number:</strong> {viewingJob.job_data?.job?.meterNumber}</p>
    <p><strong>Safety Certificate:</strong> {viewingJob.job_data?.job?.safetyCertificate}</p>
    <p><strong>Status:</strong> {viewingJob.status}</p>

    <h3>Job Description</h3>
    <p>{viewingJob.job_data?.job?.description || 'No description entered.'}</p>
  </div>
) : jobsLoading ? (
      <p>Loading jobs...</p>
    ) : myJobs.length === 0 ? (
      <p>No previous jobs found.</p>
    ) : (
      <div>
        {myJobs.map(record => (
          <div
            key={record.id}
            style={{
              padding: '15px',
              border: '1px solid #d5dce5',
              borderRadius: '8px',
              marginBottom: '12px'
            }}
          >
            <strong>
              {record.job_data?.job?.clientOrder || 'Unnamed client'}
            </strong>

            <p>{record.job_data?.job?.address || 'No address entered'}</p>

            <p>
              Status: {record.status}
            </p>
            <button
  type="button"
  onClick={() => setViewingJob(record)}
>
  View Job
</button>
          </div>
        ))}
      </div>
    )}
  </section>
) : step === 0 && <>
          <section className="panel">
            <PanelHeading title="Job sheet details" subtitle="Enter the details shown at the top of the paper job sheet." />
            <div className="form-grid">
              <Field label="Meter #" value={job.meterNumber} onChange={v => updateJob('meterNumber', v)} />
              <Field label="Tradesman" value={job.tradesperson} onChange={v => updateJob('tradesperson', v)} />
              <Field label="Client name / Order #" value={job.clientOrder} onChange={v => updateJob('clientOrder', v)} />
              <Field label="Elect. Safety Cert. #" value={job.safetyCertificate} onChange={v => updateJob('safetyCertificate', v)} />
              <Field wide label="Job address" value={job.address} onChange={v => updateJob('address', v)} />
<Field label="Job date" type="date" value={job.jobDate} onChange={v => updateJob('jobDate', v)} />

            </div>
          </section>

          <section className="panel">
            <PanelHeading title="Labour record" subtitle="Record each person's date, name, start, finish, travel and total hours." />
            <div className="table-wrap"><table className="entry-table labour-table"><thead><tr><th>Date</th><th>Name</th><th>Start</th><th>Finish</th><th>Travel</th><th>Total hrs</th><th></th></tr></thead><tbody>
              {job.labour.map((row, i) => <tr key={i}><td><input aria-label="Labour date" type="date" value={row.date} onChange={e => updateRow('labour', i, 'date', e.target.value)} /></td><td><input aria-label="Labour name" value={row.name} onChange={e => updateRow('labour', i, 'name', e.target.value)} /></td><td><input aria-label="Start time" type="time" value={row.start} onChange={e => updateRow('labour', i, 'start', e.target.value)} /></td><td><input aria-label="Finish time" type="time" value={row.finish} onChange={e => updateRow('labour', i, 'finish', e.target.value)} /></td><td><input aria-label="Travel" value={row.travel} onChange={e => updateRow('labour', i, 'travel', e.target.value)} /></td><td><input aria-label="Total hours" value={row.totalHours} onChange={e => updateRow('labour', i, 'totalHours', e.target.value)} /></td><td><button className="icon-button" aria-label="Remove labour row" onClick={() => removeRow('labour', i)}>×</button></td></tr>)}
            </tbody></table></div>
            <button className="secondary-button" onClick={() => addRow('labour', { date: today, name: '', start: '', finish: '', travel: '', totalHours: '' })}>+ Add labour row</button>
          </section>

          <section className="panel"><PanelHeading title="Job description" subtitle="As shown on the paper job sheet." /><Field wide label="Job description" multiline rows={4} value={job.description} onChange={v => updateJob('description', v)} /></section>

          <section className="panel">
            <PanelHeading title="Materials used" subtitle="Record quantity, materials used, supplier, cost and cost excluding GST." />
            <div className="table-wrap"><table className="entry-table materials-table"><thead><tr><th>Qty.</th><th>Materials used</th><th>Supplier</th><th>$ Cost</th><th>$ Cost exc. GST</th><th></th></tr></thead><tbody>
              {job.materials.map((row, i) => <tr key={i}><td><input aria-label="Quantity" value={row.quantity} onChange={e => updateRow('materials', i, 'quantity', e.target.value)} /></td><td><input aria-label="Materials used" value={row.description} onChange={e => updateRow('materials', i, 'description', e.target.value)} /></td><td><input aria-label="Supplier" value={row.supplier} onChange={e => updateRow('materials', i, 'supplier', e.target.value)} /></td><td><input aria-label="Cost including GST" inputMode="decimal" value={row.cost} onChange={e => updateRow('materials', i, 'cost', e.target.value)} /></td><td><input aria-label="Cost excluding GST" inputMode="decimal" value={row.costExGst} onChange={e => updateRow('materials', i, 'costExGst', e.target.value)} /></td><td><button className="icon-button" aria-label="Remove material row" onClick={() => removeRow('materials', i)}>×</button></td></tr>)}
            </tbody></table></div>
            <button className="secondary-button" onClick={() => addRow('materials', { quantity: '', description: '', supplier: '', cost: '', costExGst: '' })}>+ Add material row</button>
          </section>

          <section className="panel">
            <PanelHeading title="Fees, labour and totals" subtitle="Enter the amounts and hours recorded on the paper job sheet." />
            <div className="cost-grid">
              <div className="cost-line"><strong>Recycle / disposal Fee</strong><Field label="$ Amount" value={job.disposalFee} onChange={v => updateJob('disposalFee', v)} inputMode="decimal" /></div>
              <div className="cost-line"><strong>LABOUR – Tradesman</strong><Field label="HR" value={job.tradesmanHours} onChange={v => updateJob('tradesmanHours', v)} /><Field label="$ Rate (optional)" value={job.tradesmanRate} onChange={v => updateJob('tradesmanRate', v)} inputMode="decimal" /></div>
              <div className="cost-line"><strong>LABOUR – Senior Apprentice</strong><Field label="HR" value={job.seniorApprenticeHours} onChange={v => updateJob('seniorApprenticeHours', v)} /><Field label="$ Rate (optional)" value={job.seniorApprenticeRate} onChange={v => updateJob('seniorApprenticeRate', v)} inputMode="decimal" /></div>
              <div className="cost-line"><strong>LABOUR – Apprentice</strong><Field label="HR" value={job.apprenticeHours} onChange={v => updateJob('apprenticeHours', v)} /><Field label="$ Rate (optional)" value={job.apprenticeRate} onChange={v => updateJob('apprenticeRate', v)} inputMode="decimal" /></div>
            </div>
            <div className="totals-grid"><Field label="Total exc GST $" value={job.totalExGst} onChange={v => updateJob('totalExGst', v)} inputMode="decimal" /><Field label="GST $" value={job.gst} onChange={v => updateJob('gst', v)} inputMode="decimal" /><Field label="Total inc GST $" value={job.totalIncGst} onChange={v => updateJob('totalIncGst', v)} inputMode="decimal" /></div>
            <p className="helper-text">These are entry fields only at this stage. Automatic pricing and admin markups will be handled separately in the admin workflow.</p>
          </section>

          <section className="panel"><PanelHeading title="Email and signatures" subtitle="The paper job sheet includes both Denham and client sign-off details." />
            <Field label="Email" value={job.email} onChange={v => updateJob('email', v)} type="email" />
            <div className="signature-grid">
              <div className="signature-card"><h4>Denham to sign</h4><Field label="Signed" value={job.denhamSigned} onChange={v => updateJob('denhamSigned', v)} /><Field label="Name / Position" value={job.denhamNamePosition} onChange={v => updateJob('denhamNamePosition', v)} /><Field label="Date" type="date" value={job.denhamDate} onChange={v => updateJob('denhamDate', v)} /></div>
              <div className="signature-card"><h4>Client to sign</h4><Field label="Signed" value={job.clientSigned} onChange={v => updateJob('clientSigned', v)} /><Field label="Name / Position" value={job.clientNamePosition} onChange={v => updateJob('clientNamePosition', v)} /><Field label="Date" type="date" value={job.clientDate} onChange={v => updateJob('clientDate', v)} /></div>
            </div>
            <div className="terms-text"><strong>Declaration</strong><p>I certify that the above information is true and correct and that I am authorised to make this application for credit. I have read and understand the TERMS AND CONDITIONS OF TRADE (overleaf or attached) of Denham Electrical Pty Ltd which form part of, and are intended to be read in conjunction with this Job sheet and agree to be bound by those conditions. I authorise the use of my personal information as detailed in the Privacy Act clause therein. I agree that if I am a director or a shareholder (owning at least 15% of the shares) of the Client I shall be personally liable for the performance of the Client's obligations under this contract.</p></div>
          </section>
        </>}

        {step === 1 && <section className="panel">
          <PanelHeading title="Compulsory Installation Check and Test Sheet" subtitle="For each item, select OK or N/A as applicable. Leave unmarked if not yet checked." />
          <div className="check-summary"><strong>{markedChecks} / {totalChecks} marked</strong><span>{okCount} OK · {naCount} N/A</span></div>
          {checkGroups.map((group, gi) => <div className="paper-check-group" key={group.group}><h4>{group.group}</h4>{group.items.map((item, ii) => { const key = `${gi}-${ii}`; return <div className="paper-check-row" key={key}><span className="check-description">{item}</span>{(gi === 3 && ii === 1) && <span className="check-result"><label>Result <input value={checks.earthResistance} onChange={e => updateCheck('earthResistance', e.target.value)} /></label></span>}{(gi === 3 && ii === 2) && <span className="check-result"><label>Result <input value={checks.earthFaultLoop} onChange={e => updateCheck('earthFaultLoop', e.target.value)} /></label></span>}{(gi === 3 && ii === 6) && <span className="check-result"><label>Trip time <input value={checks.rcdTripTime} onChange={e => updateCheck('rcdTripTime', e.target.value)} /></label></span>}{gi === 3 && ii === 10 && <div className="men-readings"><Field label="A–N (V)" value={checks.menAN} onChange={v => updateCheck('menAN', v)} /><Field label="A–E (V)" value={checks.menAE} onChange={v => updateCheck('menAE', v)} /><Field label="N–E (V)" value={checks.menNE} onChange={v => updateCheck('menNE', v)} /></div>}<div className="check-options"><label><input type="checkbox" checked={checks.results[key] === 'OK'} onChange={() => setResult(key, 'OK')} /> OK</label><label><input type="checkbox" checked={checks.results[key] === 'N/A'} onChange={() => setResult(key, 'N/A')} /> N/A</label></div></div>; })}</div>)}
          <div className="paper-check-group"><h4>Comments</h4><Field wide label="Comments" multiline rows={4} value={checks.comments} onChange={v => updateCheck('comments', v)} /></div>
          <div className="paper-check-group"><h4>Map</h4><Field
  wide
  label="Map / site drawing notes"
  multiline
  rows={4}
  value={checks.mapNotes}
  onChange={v => updateCheck('mapNotes', v)}
/>

<MapDrawingPad
  value={checks.mapImage}
  onChange={v => updateCheck('mapImage', v)}
/>
       </div>
</section>}

        {step === 2 && <>
          <section className="panel"><PanelHeading title="Review job sheet" subtitle="Review the information entered before completing this draft." />
            <div className="review-grid"><Review label="Meter #" value={job.meterNumber} /><Review label="Tradesman" value={job.tradesperson} /><Review label="Client name / Order #" value={job.clientOrder} /><Review label="Elect. Safety Cert. #" value={job.safetyCertificate} /><Review label="Job address" value={job.address} /><Review label="Email" value={job.email} /></div>
            <ReviewBlock title="Job description" value={job.description} />
            <ReviewBlock title="Labour entries" value={`${job.labour.length} row(s) entered`} />
            <ReviewBlock title="Materials used" value={`${job.materials.length} row(s) entered`} />
            <div className="review-grid"><Review label="Recycle / disposal Fee" value={job.disposalFee} /><Review label="Total exc GST $" value={job.totalExGst} /><Review label="GST $" value={job.gst} /><Review label="Total inc GST $" value={job.totalIncGst} /><Review label="Installation checks marked" value={`${markedChecks} / ${totalChecks}`} /><Review label="Checks OK / N/A" value={`${okCount} OK / ${naCount} N/A`} /></div>
            <ReviewBlock title="Comments" value={checks.comments} /><ReviewBlock title="Map notes" value={checks.mapNotes} />
            {checks.mapImage && <div className="map-preview"><img src={checks.mapImage} alt="Uploaded site map" /></div>}
            <label className="declaration"><button
  className="primary-button"
  onClick={() => exportJobPDF(job, checks, checkGroups)}
>
  Download / Print Job Sheet PDF
</button>
<input type="checkbox" checked={declaration} onChange={e => setDeclaration(e.target.checked)} /> I confirm the information entered is accurate.</label>
          </section>
          <section className="panel"><PanelHeading title="Next stage" subtitle="This version saves a draft in this browser. It does not yet submit to Supabase, create a PDF or apply admin pricing." /><p className="helper-text">The cloud submission, separate admin pricing and final PDF export will be connected in the next development stage.</p></section>
        </>}

        <div className="bottom-navigation"><button className="secondary-button" onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0}>Back</button>{step < 2 && <button className="primary-button" onClick={() => setStep(s => Math.min(2, s + 1))}>{step === 0 ? 'Continue to installation checks' : 'Continue to review'} →</button>}{step === 2 && <button className="primary-button" disabled={!declaration} onClick={() => alert('Draft reviewed. Cloud submission and PDF export are not connected yet.')}>Finish review</button>}</div>
      </main>
      <footer className="footer">DENHAM ELECTRICAL · JOB SHEET</footer>
    </div>
  );
}

function PanelHeading({ title, subtitle }) { return <div className="panel-heading"><h3>{title}</h3><p>{subtitle}</p></div>; }
function Field({ label, value, onChange, type = 'text', multiline = false, wide = false, rows = 3, inputMode }) { return <label className={`field ${wide ? 'wide' : ''}`}><span>{label}</span>{multiline ? <textarea rows={rows} value={value ?? ''} onChange={e => onChange(e.target.value)} /> : <input type={type} inputMode={inputMode} value={value ?? ''} onChange={e => onChange(e.target.value)} />}</label>; }
function Review({ label, value }) { return <div className="review-item"><span>{label}</span><strong>{value || 'Not entered'}</strong></div>; }
function ReviewBlock({ title, value }) { return <div className="review-section"><h4>{title}</h4><p>{value || 'Not entered'}</p></div>; }

export default App;
