import { Document, Page, View, Text, Image, Svg, Path, StyleSheet, Font } from '@react-pdf/renderer';
import { CHECK_GROUPS, MEN_READINGS } from '../../data/checklist';
import { DECLARATION_TEXT, DECLARATION_BOLD } from '../../data/declaration';
import { formatDate, formatCents, formatTime12 } from '../../lib/format';
import { LABOUR_LINES } from '../../lib/pricing';
import { shortName } from '../../lib/jobModel';

const FONT_BASE = typeof window !== 'undefined' ? `${window.location.origin}/fonts` : '/fonts';
Font.register({
  family: 'DejaVu',
  fonts: [
    { src: `${FONT_BASE}/DejaVuSansCondensed.ttf` },
    { src: `${FONT_BASE}/DejaVuSansCondensed-Bold.ttf`, fontWeight: 'bold' },
    { src: `${FONT_BASE}/DejaVuSansCondensed-Oblique.ttf`, fontStyle: 'italic' },
    { src: `${FONT_BASE}/DejaVuSansCondensed-BoldOblique.ttf`, fontWeight: 'bold', fontStyle: 'italic' },
  ],
});
Font.registerHyphenationCallback(word => [word]); // never hyphenate names/addresses

const INK = '#111111';
const GREY = '#6b6b6b';
const LINE = '#8a8a8a';
const GOLD = '#b8892c';
const BAND = '#4a4a4a';

// Line heights are given in points: this PDF library spaces lines far too
// widely when given a plain multiplier (e.g. 1.45).
const s = StyleSheet.create({
  page: { fontFamily: 'DejaVu', fontSize: 8.5, color: INK, paddingTop: 26, paddingBottom: 34, paddingLeft: 58, paddingRight: 28 },
  page2: { paddingLeft: 32 },
  sidebar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 50 },
  sidebarText: { position: 'absolute', left: -332, top: 405, width: 700, transform: 'rotate(-90deg)', fontSize: 25, color: '#9a9a9a', textAlign: 'center' },
  sidebarStrong: { color: INK },
  sidebarSmall: { position: 'absolute', left: -306, top: 413, width: 700, transform: 'rotate(-90deg)', fontSize: 6.5, color: GREY, letterSpacing: 0.6, textAlign: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  brand: { flexDirection: 'row', alignItems: 'center' },
  invoiceBox: { marginLeft: 12, borderWidth: 1, borderColor: INK, paddingHorizontal: 6, paddingVertical: 3, minWidth: 110 },
  invoiceLabel: { fontSize: 6.5, color: GREY, letterSpacing: 0.8 },
  invoiceValue: { fontSize: 10, fontWeight: 'bold', marginTop: 1 },
  jobMeta: { alignItems: 'flex-end' },
  jobMetaTitle: { fontSize: 11, fontWeight: 'bold', letterSpacing: 1.5 },
  jobMetaLine: { fontSize: 7.5, color: GREY, marginTop: 2 },
  goldRule: { height: 1.5, backgroundColor: GOLD, marginBottom: 10 },

  fieldRow: { flexDirection: 'row', marginBottom: 6 },
  fieldHalf: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 7.5, color: '#333', marginRight: 5, textTransform: 'uppercase' },
  box: { flex: 1, borderWidth: 1, borderColor: INK, minHeight: 17, paddingHorizontal: 4, paddingVertical: 3, justifyContent: 'center', marginRight: 10 },
  underlineValue: { flex: 1, borderBottomWidth: 0.75, borderColor: INK, paddingBottom: 2, minHeight: 12 },

  labourTable: { borderWidth: 1, borderColor: INK, marginTop: 6, marginBottom: 8 },
  labourRow: { flexDirection: 'row', borderBottomWidth: 0.75, borderColor: LINE, minHeight: 13 },
  labourHead: { width: 70, fontWeight: 'bold', textAlign: 'right', paddingRight: 4, paddingVertical: 2, borderRightWidth: 1, borderColor: INK, fontSize: 7.5 },
  labourCell: { flex: 1, paddingHorizontal: 3, paddingVertical: 2, borderRightWidth: 0.75, borderColor: LINE },

  descWrap: { marginBottom: 8 },
  descText: { borderBottomWidth: 0.75, borderColor: INK, minHeight: 34, paddingBottom: 2, lineHeight: '11pt' },

  table: { borderWidth: 1, borderColor: INK },
  tr: { flexDirection: 'row', borderBottomWidth: 0.75, borderColor: LINE, minHeight: 13 },
  th: { fontWeight: 'bold', textAlign: 'center', paddingVertical: 3, paddingHorizontal: 2, borderRightWidth: 0.75, borderColor: INK, fontSize: 7.5 },
  td: { paddingVertical: 2, paddingHorizontal: 3, borderRightWidth: 0.75, borderColor: LINE },
  cQty: { width: 42 }, cDesc: { flex: 1 }, cSup: { width: 82 }, cCost: { width: 62, textAlign: 'right' }, cEx: { width: 70, textAlign: 'right' },
  chargeLabel: { fontWeight: 'bold', fontSize: 8.5 },

  totals: { alignSelf: 'flex-end', width: 190, borderWidth: 1, borderTopWidth: 0, borderColor: INK, marginBottom: 6 },
  totalRow: { flexDirection: 'row', borderBottomWidth: 0.75, borderColor: LINE, paddingVertical: 2.5, paddingHorizontal: 4 },
  totalLabel: { flex: 1 },
  totalValue: { width: 70, textAlign: 'right' },

  emailRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 8 },

  declBox: { borderWidth: 1, borderColor: INK, padding: 7 },
  declText: { fontSize: 6.8, lineHeight: '9.2pt' },
  declBold: { fontWeight: 'bold', fontStyle: 'italic' },
  signRow: { flexDirection: 'row', marginTop: 8 },
  signCol: { flex: 1, paddingRight: 14 },
  signTitle: { fontWeight: 'bold', fontSize: 7.5, marginBottom: 2 },
  signLine: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 4 },
  signLabel: { width: 58, fontSize: 7.5 },
  signValue: { flex: 1, borderBottomWidth: 0.75, borderColor: INK, minHeight: 11, paddingBottom: 1 },
  sigImageBox: { flex: 1, height: 34, borderBottomWidth: 0.75, borderColor: INK, justifyContent: 'flex-end' },
  sigImage: { height: 32, objectFit: 'contain', objectPositionX: 0 },

  title2: { fontSize: 13, textAlign: 'center', textDecoration: 'underline', marginBottom: 8 },
  cRow: { flexDirection: 'row', borderBottomWidth: 0.75, borderColor: LINE, minHeight: 13.5, alignItems: 'center' },
  cText: { flex: 1, paddingHorizontal: 4, paddingVertical: 2, borderRightWidth: 0.75, borderColor: INK, flexDirection: 'row', justifyContent: 'space-between' },
  cBoxCol: { width: 38, alignItems: 'center', justifyContent: 'center', borderRightWidth: 0.75, borderColor: INK, paddingVertical: 2 },
  groupRow: { flexDirection: 'row', backgroundColor: BAND, minHeight: 13 },
  groupText: { flex: 1, color: '#ffffff', paddingHorizontal: 4, paddingVertical: 2 },
  groupHead: { width: 38, color: '#ffffff', textAlign: 'center', paddingVertical: 2, fontSize: 7.5 },
  reading: { color: '#333', fontSize: 7.8 },
  readingVal: { fontWeight: 'bold', color: INK },
  commentsBox: { minHeight: 44, paddingHorizontal: 4, paddingVertical: 3, lineHeight: '11.5pt' },
  mapBox: { borderWidth: 1, borderColor: INK, marginTop: 14, padding: 6, height: 190 },
  mapLabel: { fontWeight: 'bold', fontSize: 9, fontStyle: 'italic' },
  mapImage: { flex: 1, objectFit: 'contain', marginTop: 4 },

  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  photoCell: { width: '49%', marginBottom: 10 },
  photo: { width: '100%', height: 200, objectFit: 'contain', backgroundColor: '#f2f2f2' },
  caption: { fontSize: 7.5, color: GREY, marginTop: 3 },
  sectionTitle: { fontSize: 12, fontWeight: 'bold', marginBottom: 8 },

  footer: { position: 'absolute', bottom: 14, left: 32, right: 28, flexDirection: 'row', justifyContent: 'space-between', fontSize: 6.5, color: GREY },
  watermark: { position: 'absolute', top: 360, left: 40, right: 0, textAlign: 'center', fontSize: 90, color: '#ececec', transform: 'rotate(-30deg)', fontWeight: 'bold' },
});

function Logo({ size = 44 }) {
  return (
    <Svg width={size} height={size * (80 / 120)} viewBox="0 0 120 80">
      <Path d="M58 6H38A28 34 0 0 0 38 74H58Z" stroke="#9c9c9c" strokeWidth={8} fill="none" />
      <Path d="M112 6H67V74H112M67 40H106" stroke={GOLD} strokeWidth={8} fill="none" />
    </Svg>
  );
}

function Tick({ on }) {
  return (
    <View style={{ width: 8.5, height: 8.5, borderWidth: 0.8, borderColor: INK }}>
      {on && (
        <Svg width={8.5} height={8.5} viewBox="0 0 10 10" style={{ position: 'absolute', top: -0.8, left: -0.8 }}>
          <Path d="M1.6 5.2 L4 7.6 L8.6 2.2" stroke={INK} strokeWidth={1.6} fill="none" />
        </Svg>
      )}
    </View>
  );
}

const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out.length ? out : [[]];
};

function Footer({ invoice, label }) {
  return (
    <View style={s.footer} fixed>
      <Text>{[invoice && `Invoice ${invoice}`, label].filter(Boolean).join(' · ')}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

/**
 * The paper job sheet reproduced as a PDF.
 * images: { map, photos: {id: dataUrl}, denham, client } – data URLs
 * totals: result of computeTotals() for the priced (administrator) version, else null
 */
export default function JobSheetDocument({ job, settings = {}, images = {}, totals = null, variantLabel = '', watermark = '' }) {
  const d = job.details;
  const r = job.checks.readings;
  const labourCols = 5;
  const labourBlocks = chunk(job.labour, labourCols);
  const sundries = job.sundries || [];
  const filled = job.materials.length + sundries.length;
  const blankRows = Array(Math.max(0, 10 - filled)).fill(null);
  const price = id => totals?.materialLines.find(l => l.id === id);
  const sundryPrice = id => totals?.sundryLines.find(l => l.id === id);
  const company = settings.company_name || 'Denham Electrical Pty Ltd';
  const licence = settings.licence_number || 'EC15143';

  return (
    <Document title={`Job sheet ${totals?.invoiceNumber || job.details.clientOrder || ''}`.trim()} author={company} subject="Job sheet and installation check" creator="Denham Electrical job sheet app">
      {/* ------------------------------ PAGE 1 ------------------------------ */}
      <Page size="A4" style={s.page}>
        {watermark ? <Text style={s.watermark} fixed>{watermark}</Text> : null}
        <View style={s.sidebar} fixed>
          <Text style={s.sidebarText}>
            <Text style={s.sidebarStrong}>Jobsheet- </Text>Denham Electrical Pty. Ltd.
          </Text>
          <Text style={s.sidebarSmall}>
            {`ELECTRICAL LIC. Nº ${licence}${settings.abn ? `   ·   ABN ${settings.abn}` : ''}`}
          </Text>
        </View>

        <View style={s.header}>
          <View style={s.brand}>
            <Logo />
            {totals?.invoiceNumber ? (
              <View style={s.invoiceBox}>
                <Text style={s.invoiceLabel}>INVOICE #</Text>
                <Text style={s.invoiceValue}>{totals.invoiceNumber}</Text>
              </View>
            ) : null}
          </View>
          <View style={s.jobMeta}>
            <Text style={s.jobMetaTitle}>JOB SHEET</Text>
            {d.jobDate ? <Text style={s.jobMetaLine}>Job date {formatDate(d.jobDate)}</Text> : null}
          </View>
        </View>
        <View style={s.goldRule} />

        <View style={s.fieldRow}>
          <View style={s.fieldHalf}><Text style={s.label}>Meter # -</Text><View style={s.box}><Text>{d.meterNumber}</Text></View></View>
          <View style={s.fieldHalf}><Text style={s.label}>Client name/order #</Text><View style={s.box}><Text>{d.clientOrder}</Text></View></View>
        </View>
        <View style={s.fieldRow}>
          <View style={s.fieldHalf}><Text style={s.label}>Tradesman</Text><View style={s.box}><Text>{d.tradesperson}</Text></View></View>
          <View style={s.fieldHalf}><Text style={s.label}>Elect. safety cert. # -</Text><View style={s.box}><Text>{d.safetyCertificate}</Text></View></View>
        </View>
        <View style={[s.fieldRow, { alignItems: 'flex-end' }]}>
          <Text style={s.label}>Job address -</Text>
          <View style={s.underlineValue}><Text>{d.address}</Text></View>
        </View>

        {labourBlocks.map((block, bi) => (
          <View style={s.labourTable} key={bi} wrap={false}>
            {[
              ['DATE', l => formatDate(l.date)],
              ['NAME', l => shortName(l.name)],
              ['START', l => formatTime12(l.start)],
              ['FINISH', l => formatTime12(l.finish)],
              ['TRAVEL', l => l.travel],
              ['TOTAL HRS', l => l.totalHours],
            ].map(([head, get], ri) => (
              <View style={[s.labourRow, ri === 5 && { borderBottomWidth: 0 }]} key={head}>
                <Text style={s.labourHead}>{head}</Text>
                {Array.from({ length: labourCols }).map((_, ci) => (
                  <Text key={ci} style={[s.labourCell, ci === labourCols - 1 && { borderRightWidth: 0 }]}>
                    {block[ci] ? get(block[ci]) : ''}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        ))}

        <View style={s.descWrap}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <Text style={s.label}>Job description:</Text>
            <View style={{ flex: 1 }}><Text style={s.descText}>{d.description}</Text></View>
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.tr, { borderBottomWidth: 1, borderColor: INK }]} fixed={false}>
            <Text style={[s.th, s.cQty]}>QTY.</Text>
            <Text style={[s.th, s.cDesc]}>MATERIALS USED</Text>
            <Text style={[s.th, s.cSup]}>SUPPLIER</Text>
            <Text style={[s.th, s.cCost, { textAlign: 'center' }]}>$ EACH EXC. GST</Text>
            <Text style={[s.th, s.cEx, { textAlign: 'center', borderRightWidth: 0 }]}>$ TOTAL EXC. GST</Text>
          </View>
          {job.materials.map(m => (
            <View style={s.tr} key={m.id} wrap={false}>
              <Text style={[s.td, s.cQty]}>{m.quantity || ''}</Text>
              <Text style={[s.td, s.cDesc]}>{m.description || ''}</Text>
              <Text style={[s.td, s.cSup]}>{m.supplier || ''}</Text>
              <Text style={[s.td, s.cCost]}>{totals ? formatCents(price(m.id)?.unitCents) : ''}</Text>
              <Text style={[s.td, s.cEx, { borderRightWidth: 0 }]}>{totals ? formatCents(price(m.id)?.exCents) : ''}</Text>
            </View>
          ))}
          {sundries.map(x => (
            <View style={s.tr} key={x.id} wrap={false}>
              <Text style={[s.td, s.cQty]} />
              <Text style={[s.td, s.cDesc]}>{x.description ? `Sundries – ${x.description}` : 'Sundries'}</Text>
              <Text style={[s.td, s.cSup]} />
              <Text style={[s.td, s.cCost]} />
              <Text style={[s.td, s.cEx, { borderRightWidth: 0 }]}>{totals ? formatCents(sundryPrice(x.id)?.amountCents) : (x.amount ? formatCents(Math.round(Number(x.amount) * 100)) : '')}</Text>
            </View>
          ))}
          {blankRows.map((_, i) => (
            <View style={s.tr} key={`blank-${i}`} wrap={false}>
              <Text style={[s.td, s.cQty]} /><Text style={[s.td, s.cDesc]} /><Text style={[s.td, s.cSup]} />
              <Text style={[s.td, s.cCost]} /><Text style={[s.td, s.cEx, { borderRightWidth: 0 }]} />
            </View>
          ))}
          {LABOUR_LINES.map(({ key, label }, i) => {
            const line = totals?.labour.find(l => l.key === key);
            const used = Number(job.hours[key]) > 0;
            return (
              <View style={[s.tr, i === 2 && { borderBottomWidth: 0 }]} key={key} wrap={false}>
                <Text style={[s.td, s.cQty, { fontWeight: 'bold' }]}>{used ? `${job.hours[key]} HR` : ''}</Text>
                <Text style={[s.td, s.cDesc, s.chargeLabel]}>{label}</Text>
                <Text style={[s.td, s.cSup]} />
                <Text style={[s.td, s.cCost]}>{line?.rateCents != null ? `${formatCents(line.rateCents)}/hr` : ''}</Text>
                <Text style={[s.td, s.cEx, { borderRightWidth: 0 }]}>{line?.amountCents != null ? formatCents(line.amountCents) : ''}</Text>
              </View>
            );
          })}
        </View>
        <View style={s.totals} wrap={false}>
          <View style={s.totalRow}><Text style={s.totalLabel}>Total exc GST $</Text><Text style={s.totalValue}>{totals ? formatCents(totals.totalExGstCents) : ''}</Text></View>
          <View style={s.totalRow}><Text style={s.totalLabel}>GST $</Text><Text style={s.totalValue}>{totals ? formatCents(totals.gstCents) : ''}</Text></View>
          <View style={[s.totalRow, { borderBottomWidth: 0 }]}><Text style={[s.totalLabel, { fontWeight: 'bold' }]}>Total inc GST $</Text><Text style={[s.totalValue, { fontWeight: 'bold' }]}>{totals ? formatCents(totals.totalIncGstCents) : ''}</Text></View>
        </View>

        <View style={s.emailRow}>
          <Text style={s.label}>Email -</Text>
          <View style={s.underlineValue}><Text>{d.email}</Text></View>
        </View>

        <View style={s.declBox} wrap={false}>
          <Text style={s.declText}>
            {DECLARATION_TEXT} <Text style={s.declBold}>{DECLARATION_BOLD}</Text>
          </Text>
          <View style={s.signRow}>
            {[['denham', 'DENHAM TO SIGN'], ['client', 'CLIENT TO SIGN']].map(([k, title]) => (
              <View style={s.signCol} key={k}>
                <Text style={s.signTitle}>{title}</Text>
                <View style={s.signLine}>
                  <Text style={s.signLabel}>SIGNED:</Text>
                  <View style={s.sigImageBox}>{images[k] ? <Image src={images[k]} style={s.sigImage} /> : null}</View>
                </View>
                <View style={s.signLine}><Text style={s.signLabel}>Name/Position:</Text><View style={s.signValue}><Text>{job.signatures[k].namePosition}</Text></View></View>
                <View style={s.signLine}><Text style={s.signLabel}>Date:</Text><View style={s.signValue}><Text>{formatDate(job.signatures[k].date)}</Text></View></View>
              </View>
            ))}
          </View>
        </View>
        <Footer invoice={totals?.invoiceNumber} label={variantLabel} />
      </Page>

      {/* ------------------------------ PAGE 2 ------------------------------ */}
      <Page size="A4" style={[s.page, s.page2]}>
        {watermark ? <Text style={s.watermark} fixed>{watermark}</Text> : null}
        <Text style={s.title2}>Compulsory Installation Check and Test Sheet</Text>
        <View style={s.table}>
          {CHECK_GROUPS.map((g, gi) => (
            <View key={g.id}>
              <View style={s.groupRow} wrap={false}>
                <Text style={s.groupText}>{g.title}</Text>
                <Text style={s.groupHead}>{gi === 0 ? 'OK' : ''}</Text>
                <Text style={s.groupHead}>{gi === 0 ? 'N/A' : ''}</Text>
              </View>
              {g.items.map(item => {
                const v = job.checks.results[item.id];
                return (
                  <View style={s.cRow} key={item.id} wrap={false}>
                    <View style={s.cText}>
                      <Text style={item.bold ? { fontWeight: 'bold' } : undefined}>
                        {item.text}
                      </Text>
                      {item.men ? (
                        <Text style={s.reading}>
                          {MEN_READINGS.map((m, i) => (
                            <Text key={m.key}>{i ? '     ' : ''}({m.label.replace('–', '-')} <Text style={s.readingVal}>{r[m.key] || '      '}</Text> v)</Text>
                          ))}
                        </Text>
                      ) : null}
                      {item.reading ? (
                        <Text style={s.reading}>
                          {item.reading.label}: <Text style={s.readingVal}>{r[item.reading.key] || ''}</Text>
                          {r[item.reading.key] && !/[a-zΩ]/i.test(r[item.reading.key]) ? ` ${item.reading.unit}` : ''}
                        </Text>
                      ) : null}
                    </View>
                    <View style={s.cBoxCol}><Tick on={v === 'OK'} /></View>
                    <View style={[s.cBoxCol, { borderRightWidth: 0 }]}><Tick on={v === 'N/A'} /></View>
                  </View>
                );
              })}
            </View>
          ))}
          <View style={s.groupRow} wrap={false}>
            <Text style={s.groupText}>Comments</Text>
          </View>
          <View style={s.commentsBox}><Text>{job.checks.comments}</Text></View>
        </View>

        <View style={s.mapBox} wrap={false}>
          <Text style={s.mapLabel}>Map</Text>
          {job.map.notes ? <Text style={{ fontSize: 7.5, marginTop: 2 }}>{job.map.notes}</Text> : null}
          {images.map ? <Image src={images.map} style={s.mapImage} /> : null}
        </View>
        <Footer invoice={totals?.invoiceNumber} label={variantLabel} />
      </Page>

      {/* ----------------------------- PHOTOS ------------------------------ */}
      {job.photos.length > 0 && (
        <Page size="A4" style={[s.page, s.page2]}>
          <Text style={s.sectionTitle}>Photos</Text>
          <View style={s.photoGrid}>
            {job.photos.map((p, i) => (
              <View style={s.photoCell} key={p.id} wrap={false}>
                {images.photos?.[p.id] ? <Image src={images.photos[p.id]} style={s.photo} /> : <View style={s.photo} />}
                <Text style={s.caption}>{`Photo ${i + 1}${p.caption ? ` – ${p.caption}` : ''}`}</Text>
              </View>
            ))}
          </View>
          <Footer invoice={totals?.invoiceNumber} label={variantLabel} />
        </Page>
      )}

      {/* ---------------------- TERMS AND CONDITIONS ----------------------- */}
      {settings.terms_text ? (
        <Page size="A4" style={[s.page, s.page2]}>
          <Text style={s.sectionTitle}>Terms and Conditions of Trade – {company}</Text>
          <Text style={{ fontSize: 7.5, lineHeight: '10.5pt' }}>{settings.terms_text}</Text>
          <Footer invoice={totals?.invoiceNumber} label={variantLabel} />
        </Page>
      ) : null}
    </Document>
  );
}
