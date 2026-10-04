import { Patient, OpdVisit, CertificateRecord } from '../types';

export const COMMON_HOMEOPATHIC_REMEDIES = [
  { name: 'Arsenicum Album', defaultPotency: '200C', indications: 'Anxiety, restlessness, burning pains relieved by heat, midnight aggravation' },
  { name: 'Lycopodium Clavatum', defaultPotency: '200C', indications: 'Digestive issues, right-sided complaints, gas/bloating, 4-8 PM aggravation' },
  { name: 'Nux Vomica', defaultPotency: '30C', indications: 'Irritability, digestive disturbances from rich food/stimulants, chilliness' },
  { name: 'Pulsatilla Nigricans', defaultPotency: '200C', indications: 'Mild, weeping disposition, shifting symptoms, thirstlessness, open air amelioration' },
  { name: 'Natrum Muriaticum', defaultPotency: '200C', indications: 'Grief, headaches, craving for salt, aggravation from sun, reserved nature' },
  { name: 'Sulphur', defaultPotency: '200C', indications: 'Skin eruptions, burning feet at night, untidy, heat intolerance, standing aggravates' },
  { name: 'Calcarea Carbonica', defaultPotency: '1M', indications: 'Sluggish metabolism, easy perspiration on head, cold damp feet, craving boiled eggs' },
  { name: 'Thuja Occidentalis', defaultPotency: '200C', indications: 'Warts, sycotic miasm, vaccination ill-effects, left-sided symptoms' },
  { name: 'Ignatia Amara', defaultPotency: '200C', indications: 'Acute grief, emotional shock, sighing, paradoxical symptoms' },
  { name: 'Sepia Officinalis', defaultPotency: '200C', indications: 'Indifference to family, pelvic heaviness, bearing down, hormonal imbalance' },
  { name: 'Bryonia Alba', defaultPotency: '30C', indications: 'Stitching pains worse for any motion, extreme thirst for large quantities, dry mucous membranes' },
  { name: 'Rhus Toxicodendron', defaultPotency: '200C', indications: 'Joint stiffness worse at rest & first motion, better with continued motion, damp weather aggravation' },
  { name: 'Arnica Montana', defaultPotency: '200C', indications: 'Trauma, bruising, sore lame feeling, says nothing is wrong with him' },
  { name: 'Belladonna', defaultPotency: '200C', indications: 'Sudden high fever, throbbing headache, flushed face, dilated pupils' },
  { name: 'Silicea', defaultPotency: '30C', indications: 'Lack of grit, chilly, abscesses, defective nutrition, offensive foot sweat' },
  { name: 'Phosphorus', defaultPotency: '200C', indications: 'Friendly, bleeding tendency, craving ice-cold drinks, sensitive to weather changes' },
  { name: 'Gelsemium Sempervirens', defaultPotency: '30C', indications: 'Anticipatory anxiety, weakness, trembling, dullness, thirstless' },
  { name: 'Aconitum Napellus', defaultPotency: '200C', indications: 'Sudden onset after exposure to dry cold wind, intense fright, fear of death' },
  { name: 'Causticum', defaultPotency: '200C', indications: 'Injustice intolerant, chronic hoarseness, urinary incontinence, paralysis' },
  { name: 'Berberis Vulgaris Q', defaultPotency: 'Q', indications: 'Radiating renal colic, urinary burning, back pain' },
  { name: 'Crataegus Oxyacantha Q', defaultPotency: 'Q', indications: 'Heart tonic, hypertension, arteriosclerosis' },
  { name: 'Syzygium Jambolanum Q', defaultPotency: 'Q', indications: 'Diabetes mellitus, thirst, weakness, frequent urination' },
];

export const COMMON_POTENCIES = ['6C', '30C', '200C', '1M', '10M', '50M', 'CM', 'Q (Mother Tincture)', 'LM 0/1', 'LM 0/2', 'LM 0/3', '3X', '6X', '12X'];

export const COMMON_LOCATIONS = [
  'Head / Forehead', 'Right Hypochondrium / Liver', 'Epigastrium / Stomach', 'Abdomen / Umbilicus',
  'Chest / Precordium', 'Throat / Pharynx', 'Lower Back / Lumbar', 'Right Knee Joint', 'Left Shoulder',
  'Skin / Flexures', 'Eyes & Vision', 'Nose & Sinuses', 'Urinary Tract', 'Pelvis / Uterus', 'Extremities'
];

export const COMMON_SENSATIONS = [
  'Burning', 'Stitching / Pricking', 'Throbbing / Pulsating', 'Cramping / Spasmodic',
  'Aching & Heaviness', 'Constricting / Squeezing', 'Numbness & Tingling', 'Soreness / Bruised',
  'Empty / Sinking sensation', 'Dryness / Parched', 'Itching with restlessness'
];

export const COMMON_MODALITIES = [
  '< Cold air & cold drinks', '< Warmth & heated rooms', '< Motion & walking', '> Gentle slow motion',
  '< Rest & sitting still', '< 4 PM to 8 PM', '< Midnight to 3 AM', '< Morning on waking',
  '> Open fresh air', '> Hard pressure & lying on painful side', '< Damp rainy weather', '> Warm application'
];

export const COMMON_CONCOMITANTS = [
  'With excessive thirst for cold water', 'With thirstlessness despite dry mouth',
  'With great restlessness and pacing', 'With cold sweat on forehead',
  'With profuse offensive perspiration', 'With irritability and intolerance of noise',
  'With nausea and vomiting', 'With shivering and yawning'
];

export const INITIAL_PATIENTS: Patient[] = [];

export const INITIAL_VISITS: OpdVisit[] = [];

export const INITIAL_CERTIFICATES: CertificateRecord[] = [];
