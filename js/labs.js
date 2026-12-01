// Laboratory reference ranges for the quiz's Lab values panel (#20). DOM-free.
//
// Values are taken from the NBME Laboratory Reference Values sheet
// (https://www.nbme.org/wp-content/uploads/2026/04/NBME_Laboratory_Reference_Values.pdf).
// The grouping, ordering and test names here are this app's own.
//
// LAB_GROUPS = [{ section, name, rows: [{ test, conventional, si, aliases? }] }]
// `aliases` are extra search words (abbreviations people type), never shown.

const g = (section, name, rows) => ({ section, name, rows });
const r = (test, conventional, si, aliases) => (aliases ? { test, conventional, si, aliases } : { test, conventional, si });

export const LAB_GROUPS = [
  g('Serum', 'Electrolytes', [
    r('Sodium (Na⁺)', '136–146 mEq/L', '136–146 mmol/L'),
    r('Potassium (K⁺)', '3.5–5.0 mEq/L', '3.5–5.0 mmol/L'),
    r('Chloride (Cl⁻)', '95–105 mEq/L', '95–105 mmol/L'),
    r('Bicarbonate (HCO₃⁻)', '22–28 mEq/L', '22–28 mmol/L', ['bicarb']),
    r('Calcium', '8.4–10.2 mg/dL', '2.1–2.6 mmol/L', ['Ca']),
    r('Magnesium (Mg²⁺)', '1.5–2.0 mg/dL', '0.75–1.0 mmol/L'),
    r('Phosphorus, inorganic', '3.0–4.5 mg/dL', '1.0–1.5 mmol/L', ['phosphate', 'phos']),
  ]),
  g('Serum', 'General chemistry', [
    r('Urea nitrogen', '7–18 mg/dL', '2.5–6.4 mmol/L', ['BUN']),
    r('Creatinine', '0.6–1.2 mg/dL', '53–106 µmol/L', ['Cr']),
    r('Creatinine clearance, male', '97–137 mL/min', '97–137 mL/min', ['CrCl', 'GFR']),
    r('Creatinine clearance, female', '88–128 mL/min', '88–128 mL/min', ['CrCl', 'GFR']),
    r('Glucose, fasting', '70–100 mg/dL', '3.8–5.6 mmol/L', ['sugar']),
    r('Glucose, random (non-fasting)', '<140 mg/dL', '<7.77 mmol/L', ['sugar']),
    r('Osmolality', '275–295 mOsmol/kg H₂O', '275–295 mOsmol/kg H₂O', ['osm']),
    r('Uric acid', '3.0–8.2 mg/dL', '0.18–0.48 mmol/L', ['urate']),
    r('Amylase', '25–125 U/L', '25–125 U/L'),
    r('Lipase', '13–60 U/L', '13–60 U/L'),
    r('Creatine kinase, male', '25–90 U/L', '25–90 U/L', ['CK', 'CPK']),
    r('Creatine kinase, female', '10–70 U/L', '10–70 U/L', ['CK', 'CPK']),
    r('Lactate dehydrogenase', '45–200 U/L', '45–200 U/L', ['LDH']),
    r('Troponin I', '≤0.04 ng/mL', '≤0.04 µg/L', ['cTnI']),
  ]),
  g('Serum', 'Liver', [
    r('Alanine aminotransferase (ALT)', '10–40 U/L', '10–40 U/L', ['SGPT', 'LFT']),
    r('Aspartate aminotransferase (AST)', '12–38 U/L', '12–38 U/L', ['SGOT', 'LFT']),
    r('Alkaline phosphatase', '25–100 U/L', '25–100 U/L', ['ALP', 'alk phos', 'LFT']),
    r('Bilirubin, total', '0.1–1.0 mg/dL', '2–17 µmol/L', ['LFT']),
    r('Bilirubin, direct', '0.0–0.3 mg/dL', '0–5 µmol/L', ['conjugated', 'LFT']),
    r('Protein, total', '6.0–7.8 g/dL', '60–78 g/L'),
    r('Albumin', '3.5–5.5 g/dL', '35–55 g/L'),
    r('Globulin', '2.3–3.5 g/dL', '23–35 g/L'),
  ]),
  g('Serum', 'Lipids', [
    r('Cholesterol, total: normal', '<200 mg/dL', '<5.2 mmol/L', ['TC']),
    r('Cholesterol, total: high', '>240 mg/dL', '>6.2 mmol/L', ['TC']),
    r('HDL cholesterol', '40–60 mg/dL', '1.0–1.6 mmol/L'),
    r('LDL cholesterol', '<160 mg/dL', '<4.2 mmol/L'),
    r('Triglycerides: normal', '<150 mg/dL', '<1.70 mmol/L', ['TG']),
    r('Triglycerides: borderline', '151–199 mg/dL', '1.71–2.25 mmol/L', ['TG']),
  ]),
  g('Serum', 'Endocrine', [
    r('Thyroid-stimulating hormone (TSH)', '0.4–4.0 µU/mL', '0.4–4.0 mIU/L', ['thyrotropin']),
    r('Thyroxine (T₄)', '5–12 µg/dL', '64–155 nmol/L'),
    r('Free T₄', '0.9–1.7 ng/dL', '12.0–21.9 pmol/L', ['FT4']),
    r('Triiodothyronine (T₃), RIA', '100–200 ng/dL', '1.5–3.1 nmol/L'),
    r('T₃ resin uptake', '25%–35%', '0.25–0.35', ['T3RU']),
    r('Thyroidal iodine (¹²³I) uptake', '8%–30% of administered dose/24 h', '0.08–0.30/24 h', ['RAIU', '123I']),
    r('Parathyroid hormone (PTH), intact', '10–60 pg/mL', '10–60 ng/L'),
    r('Cortisol, 0800 h', '5–23 µg/dL', '138–635 nmol/L', ['morning']),
    r('Cortisol, 1600 h', '3–15 µg/dL', '82–413 nmol/L', ['afternoon']),
    r('Cortisol, 2000 h', '<50% of the 0800 h value', '<0.50 of the 0800 h value', ['evening']),
    r('Prolactin (hPRL), male', '<17 ng/mL', '<17 µg/L', ['PRL']),
    r('Prolactin (hPRL), female', '<25 ng/mL', '<25 µg/L', ['PRL']),
    r('Growth hormone, fasting (arginine stimulation)', '<5 ng/mL', '<5 µg/L', ['GH', 'somatotropin']),
    r('Growth hormone, provocative stimuli (arginine stimulation)', '>7 ng/mL', '>7 µg/L', ['GH', 'somatotropin']),
    r('Follicle-stimulating hormone (FSH), male', '4–25 mIU/mL', '4–25 IU/L'),
    r('FSH, female, premenopausal', '4–30 mIU/mL', '4–30 IU/L', ['follicle-stimulating']),
    r('FSH, female, midcycle peak', '10–90 mIU/mL', '10–90 IU/L', ['follicle-stimulating']),
    r('FSH, female, postmenopausal', '40–250 mIU/mL', '40–250 IU/L', ['follicle-stimulating']),
    r('Luteinizing hormone (LH), male', '6–23 mIU/mL', '6–23 IU/L'),
    r('LH, female, follicular phase', '5–30 mIU/mL', '5–30 IU/L', ['luteinizing']),
    r('LH, female, midcycle', '75–150 mIU/mL', '75–150 IU/L', ['luteinizing']),
    r('LH, female, postmenopausal', '30–200 mIU/mL', '30–200 IU/L', ['luteinizing']),
    r('17-Hydroxycorticosteroids, male', '3.0–10.0 mg/24 h', '8.2–27.6 µmol/24 h', ['17-OHCS']),
    r('17-Hydroxycorticosteroids, female', '2.0–8.0 mg/24 h', '5.5–22.0 µmol/24 h', ['17-OHCS']),
    r('17-Ketosteroids, total, male', '8–20 mg/24 h', '28–70 µmol/24 h', ['17-KS']),
    r('17-Ketosteroids, total, female', '6–15 mg/24 h', '21–52 µmol/24 h', ['17-KS']),
  ]),
  g('Serum', 'Immunoglobulins', [
    r('IgA', '76–390 mg/dL', '0.76–3.90 g/L', ['immunoglobulin A']),
    r('IgE', '0–380 IU/mL', '0–380 kIU/L', ['immunoglobulin E']),
    r('IgG', '650–1500 mg/dL', '6.5–15.0 g/L', ['immunoglobulin G']),
    r('IgM', '50–300 mg/dL', '0.5–3.0 g/L', ['immunoglobulin M']),
  ]),
  g('Hematology', 'Complete blood count', [
    r('Hemoglobin, male', '13.5–17.5 g/dL', '135–175 g/L', ['Hb', 'Hgb']),
    r('Hemoglobin, female', '12.0–16.0 g/dL', '120–160 g/L', ['Hb', 'Hgb']),
    r('Hematocrit, male', '41%–53%', '0.41–0.53', ['Hct']),
    r('Hematocrit, female', '36%–46%', '0.36–0.46', ['Hct']),
    r('Erythrocyte count (RBC), male', '4.3–5.9 million/mm³', '4.3–5.9 × 10¹²/L', ['red cell count']),
    r('Erythrocyte count (RBC), female', '3.5–5.5 million/mm³', '3.5–5.5 × 10¹²/L', ['red cell count']),
    r('Mean corpuscular volume (MCV)', '80–100 µm³', '80–100 fL'),
    r('Mean corpuscular hemoglobin (MCH)', '25–35 pg/cell', '0.39–0.54 fmol/cell'),
    r('Mean corpuscular hemoglobin concentration (MCHC)', '31%–36% Hb/cell', '4.8–5.6 mmol Hb/L'),
    r('Reticulocyte count', '0.5%–1.5%', '0.005–0.015', ['retic']),
    r('Leukocyte count (WBC)', '4500–11,000/mm³', '4.5–11.0 × 10⁹/L', ['white cell count']),
    r('Neutrophils, segmented', '54%–62%', '0.54–0.62', ['differential', 'PMN', 'segs']),
    r('Neutrophils, bands', '3%–5%', '0.03–0.05', ['differential']),
    r('Lymphocytes', '25%–33%', '0.25–0.33', ['differential']),
    r('Monocytes', '3%–7%', '0.03–0.07', ['differential']),
    r('Eosinophils', '1%–3%', '0.01–0.03', ['differential']),
    r('Basophils', '0%–0.75%', '0.00–0.0075', ['differential']),
    r('Platelet count', '150,000–400,000/mm³', '150–400 × 10⁹/L', ['Plt']),
  ]),
  g('Hematology', 'Coagulation', [
    r('Prothrombin time (PT)', '11–15 seconds', '11–15 seconds'),
    r('Partial thromboplastin time, activated (aPTT)', '25–40 seconds', '25–40 seconds', ['PTT']),
    r('D-dimer', '≤250 ng/mL', '≤1.4 nmol/L'),
  ]),
  g('Hematology', 'Iron studies', [
    r('Ferritin, male', '20–250 ng/mL', '20–250 µg/L'),
    r('Ferritin, female', '10–120 ng/mL', '10–120 µg/L'),
    r('Iron, male', '65–175 µg/dL', '11.6–31.3 µmol/L', ['Fe']),
    r('Iron, female', '50–170 µg/dL', '9.0–30.4 µmol/L', ['Fe']),
    r('Total iron-binding capacity (TIBC)', '250–400 µg/dL', '44.8–71.6 µmol/L'),
    r('Transferrin', '200–360 mg/dL', '2.0–3.6 g/L'),
  ]),
  g('Hematology', 'Other', [
    r('Erythrocyte sedimentation rate (Westergren), male', '0–15 mm/h', '0–15 mm/h', ['ESR', 'sed rate']),
    r('Erythrocyte sedimentation rate (Westergren), female', '0–20 mm/h', '0–20 mm/h', ['ESR', 'sed rate']),
    r('CD4⁺ T-lymphocyte count', '≥500/mm³', '≥0.5 × 10⁹/L', ['CD4', 'helper T']),
    r('Hemoglobin A1c', '≤6%', '≤42 mmol/mol', ['HbA1c', 'A1c', 'glycated']),
    r('Plasma volume, male', '25–43 mL/kg', '0.025–0.043 L/kg', ['blood volume']),
    r('Plasma volume, female', '28–45 mL/kg', '0.028–0.045 L/kg', ['blood volume']),
    r('Red cell volume, male', '20–36 mL/kg', '0.020–0.036 L/kg', ['blood volume']),
    r('Red cell volume, female', '19–31 mL/kg', '0.019–0.031 L/kg', ['blood volume']),
  ]),
  g('Blood gases', 'Arterial, room air', [
    r('pH', '7.35–7.45', '[H⁺] 36–44 nmol/L', ['ABG', 'acid']),
    r('Pco₂', '33–45 mm Hg', '4.4–5.9 kPa', ['ABG', 'PaCO2', 'carbon dioxide']),
    r('Po₂', '75–105 mm Hg', '10.0–14.0 kPa', ['ABG', 'PaO2', 'oxygen']),
  ]),
  g('Cerebrospinal fluid', 'CSF', [
    r('Cell count', '0–5/mm³', '0–5 × 10⁶/L', ['WBC']),
    r('Chloride', '118–132 mEq/L', '118–132 mmol/L', ['Cl']),
    r('Gamma globulin', '3%–12% of total protein', '0.03–0.12'),
    r('Glucose', '40–70 mg/dL', '2.2–3.9 mmol/L', ['sugar']),
    r('Opening pressure', '70–180 mm H₂O', '70–180 mm H₂O'),
    r('Protein, total', '<40 mg/dL', '<0.40 g/L'),
  ]),
  g('Urine', 'Urine', [
    r('Calcium', '100–300 mg/24 h', '2.5–7.5 mmol/24 h', ['Ca']),
    r('Osmolality', '50–1200 mOsmol/kg H₂O', '50–1200 mOsmol/kg H₂O', ['osm']),
    r('Oxalate', '8–40 µg/mL', '90–445 µmol/L'),
    r('Protein, total', '<150 mg/24 h', '<0.15 g/24 h', ['proteinuria']),
  ]),
  g('Body mass index', 'BMI', [r('Body mass index (BMI), adult', '19–25 kg/m²', '', ['weight'])]),
];

/** Full label for a group, e.g. "Serum: Electrolytes"; groups named like their section show once. */
export function groupLabel(group) {
  return group.name && group.name !== group.section ? `${group.section}: ${group.name}` : group.section;
}

// NFKC folds ₂ → 2, ⁺ → +, µ → μ, so "pco2" finds "Pco₂".
const words = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Search tokens of a query: lower-case words, punctuation dropped ("Na+" → ["na"]). */
export const queryTokens = (query) => words(query);

/**
 * Rows matching every query token, as a new array of groups (empty groups dropped).
 * A token matches when it starts a word of the test name, its aliases, or the group's
 * section or name, so "na" finds sodium, "bili" both bilirubins and "urine ca" urine calcium.
 * An empty query returns every group. Never mutates `groups`.
 */
export function filterLabGroups(groups, query) {
  const tokens = queryTokens(query);
  if (!tokens.length) return groups.map((grp) => ({ ...grp, rows: grp.rows.slice() }));
  const out = [];
  for (const grp of groups) {
    const groupWords = words(`${grp.section} ${grp.name}`);
    const rows = grp.rows.filter((row) => {
      const hay = [...groupWords, ...words(row.test), ...(row.aliases || []).flatMap(words)];
      return tokens.every((t) => hay.some((w) => w.startsWith(t)));
    });
    if (rows.length) out.push({ ...grp, rows });
  }
  return out;
}

/** Number of rows across groups. */
export const countRows = (groups) => groups.reduce((n, grp) => n + grp.rows.length, 0);
