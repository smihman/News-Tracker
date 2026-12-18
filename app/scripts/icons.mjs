// Génère la police d'icônes de l'app, réduite aux seules icônes utilisées :
// ~10 Ko au lieu des 1,3 Mo de Material Community Icons (et sans embarquer les ~4 Mo
// des autres polices de @expo/vector-icons dans l'APK et le site).
// Ajouter une icône : l'ajouter à NAMES puis `npm run icons` (TypeScript signale tout nom absent).
import fs from 'node:fs';
import subsetFont from 'subset-font';

const NAMES = [
  'alarm-light-outline', 'alert-circle-outline', 'arrow-up', 'bell-ring-outline', 'cellphone-arrow-down',
  'chart-line', 'chart-line-variant', 'chevron-down', 'chevron-right', 'chevron-up', 'clock-outline',
  'clock-time-four', 'clock-time-four-outline', 'close', 'close-circle-outline', 'cog', 'cog-outline',
  'creation', 'creation-outline', 'delete-outline', 'download', 'eye-outline', 'lightning-bolt', 'lock-outline',
  'magnify', 'newspaper-variant', 'newspaper-variant-outline', 'open-in-new', 'playlist-check', 'plus', 'refresh',
  'server-network', 'update', 'wifi-off',
  'tune-variant', 'headphones', 'play', 'stop', 'skip-next', 'check-circle', 'history', 'format-list-bulleted', 'bell-outline',
];

const VENDOR = 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons';
const glyphs = JSON.parse(fs.readFileSync(`${VENDOR}/glyphmaps/MaterialCommunityIcons.json`, 'utf8'));
const map = {};
for (const name of [...new Set(NAMES)].sort()) {
  if (glyphs[name] === undefined) throw new Error(`Icône inconnue : ${name}`);
  map[name] = glyphs[name];
}

const source = fs.readFileSync(`${VENDOR}/Fonts/MaterialCommunityIcons.ttf`);
const text = Object.values(map).map((c) => String.fromCodePoint(c)).join('');
const font = await subsetFont(source, text, { targetFormat: 'truetype' });
fs.writeFileSync('assets/fonts/kiosque-icons.ttf', font);

const ts = `// Fichier généré par scripts/icons.mjs (npm run icons) : ne pas modifier à la main.
// Icônes Material Design (Pictogrammers, licence Apache 2.0), réduites à celles de l'app.
export const GLYPHS = ${JSON.stringify(map, null, 2).replace(/"([a-z0-9-]+)":/g, "'$1':")} as const;
`;
fs.writeFileSync('src/components/iconGlyphs.ts', ts);
console.log(`${Object.keys(map).length} icônes, police ${(font.length / 1024).toFixed(1)} Ko (au lieu de ${(source.length / 1024).toFixed(0)} Ko)`);
