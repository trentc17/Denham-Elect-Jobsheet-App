// Compulsory Installation Check and Test Sheet — wording and order exactly as
// printed on the paper job sheet (page 2). Item ids are stable keys stored in
// the database; never renumber them.
export const CHECK_GROUPS = [
  {
    id: 'int',
    title: 'Visual checks – internal',
    items: [
      { id: 'int-1', text: 'Cables in the roof space are properly terminated and enclosed' },
      { id: 'int-2', text: 'There are no exposed live terminals on fittings, appliances or accessories' },
      { id: 'int-3', text: 'All fittings and accessories are properly secured' },
      { id: 'int-4', text: 'All restricted zones have been checked for compliance' },
      { id: 'int-5', text: 'Roof insulation is prevented from covering downlights and LV canopies installed where required' },
    ],
  },
  {
    id: 'ext',
    title: 'Visual checks – external',
    items: [
      { id: 'ext-1', text: 'Equipotential bonds are in place where required' },
      { id: 'ext-2', text: 'The earth stake is installed in a location exposed to the weather and fitted with a main earth label' },
      { id: 'ext-3', text: 'All earth connections have been painted with galvanising paint' },
    ],
  },
  {
    id: 'swb',
    title: 'Switchboard',
    items: [
      { id: 'swb-1', text: 'RCDs have been installed on all new light and power circuits' },
      { id: 'swb-2', text: 'All switchboard mounted equipment is correctly rated and terminations tightened' },
      { id: 'swb-3', text: 'All cable entries have been sealed' },
      { id: 'swb-4', text: 'All circuits not connected and tagged' },
      { id: 'swb-5', text: 'MEN connection is installed' },
      { id: 'swb-6', text: 'All metal parts of the enclosure are earthed' },
      { id: 'swb-7', text: 'Circuit schedules have been provided and site map of underground services' },
    ],
  },
  {
    id: 'test',
    title: 'Testing',
    items: [
      { id: 'test-1', text: 'Earth continuity of all exposed metal parts and earth connections' },
      { id: 'test-2', text: 'Earth resistance of the main earth conductor (must be <0.5Ω)', reading: { key: 'earthResistance', label: 'Result', unit: 'Ω' } },
      { id: 'test-3', text: 'Compliance with earth fault loop impedance requirements (per table 8.1/8.2)', reading: { key: 'earthFaultLoop', label: 'Result', unit: 'Ω' } },
      { id: 'test-4', text: 'All socket outlets and switches checked for polarity' },
      { id: 'test-5', text: 'Consumer mains checked for correct polarity and phase rotation' },
      { id: 'test-6', text: 'Submains checked for correct polarity and phase rotation' },
      { id: 'test-7', text: 'RCDs checked for correct operation and tripping', reading: { key: 'rcdTripTime', label: 'Trip time', unit: 'ms' } },
      { id: 'test-8', text: 'All earth conductors checked for continuity' },
      { id: 'test-9', text: 'All apparatus checked for correct functionality' },
      { id: 'test-10', text: 'All cabling checked for insulation resistance test (>1MΩ)' },
      { id: 'test-11', text: 'MEN Removed Test', bold: true, men: true },
      { id: 'test-12', text: 'MEN reinstated on conclusion of all tests', bold: true },
      { id: 'test-13', text: 'All works comply with AS/NZS3000, WAER and any other relevant standards', bold: true },
    ],
  },
];

export const ALL_CHECK_ITEMS = CHECK_GROUPS.flatMap(g => g.items);
export const TOTAL_CHECKS = ALL_CHECK_ITEMS.length; // 28

export const MEN_READINGS = [
  { key: 'menAN', label: 'A–N' },
  { key: 'menAE', label: 'A–E' },
  { key: 'menNE', label: 'N–E' },
];
