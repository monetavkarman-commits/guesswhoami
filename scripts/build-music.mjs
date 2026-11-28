// Builds the "Угадай музыканта" game (item-style, like actors / MMA) from data/raw/music-wd.json (Wikidata, CC0).
// Raw (fetched in the owner's browser from query.wikidata.org, see HANDOFF.md):
//   cand:    { QID: { n: sitelinks, g: 1 if a band / group } }     candidates: groups with 30+ sitelinks, singers / musicians with 40+
//   albums:  [[artist, album, P31 type, P7937 form of work, year]]  one row per album × type × form
//   det:     { QID: { lab:[en], ru:[ru], P569/P570/P571/P576:[dates], P27/P495:[countries], P740c/P19c:[country of the place],
//                     P136:[genres], P18:[file], P106:[occupations], P31:[classes], P21:[sex] } }
//   countries: { QID: [ISO alpha-2, English label] }
//   genres:    { genre QID: [bucket root QIDs it is a subclass of] }
//   genreLabels: { genre QID: English label }
//   node scripts/build-music.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { COUNTRIES } from './countries.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = ROOT + 'data/raw/music-wd.json';
if (!existsSync(RAW)) { console.log('no music raw data'); process.exit(0); }
const raw = JSON.parse(readFileSync(RAW, 'utf8'));
const TOP = 1000;
const now = new Date();
const today = now.toISOString().slice(0, 10);
const BY_ISO = {};
for (const [en, [iso, ru, region]] of Object.entries(COUNTRIES)) if (!BY_ISO[iso]) BY_ISO[iso] = { en, ru, region };
const commonsPath = (file) => {
  const name = decodeURIComponent(String(file)).replace(/ /g, '_');
  if (!/\.(jpe?g|png|webp|gif)$/i.test(name)) return null;
  const md5 = createHash('md5').update(name).digest('hex');
  return `${md5[0]}/${md5.slice(0, 2)}/${name}`;
};

// ---------- albums: studio albums count; when Wikidata marks none as studio, plain albums that are not live / compilations ----------
const STUDIO = 'Q208569', ALBUM = 'Q482994';
const NOT_STUDIO = new Set(['Q209939', 'Q222910', 'Q1366112', 'Q10590726', 'Q24672043', 'Q2635894']); // live, compilation, remix, video, soundtrack, box set
const albums = new Map(); // artist -> Map(album -> {types:Set, forms:Set, year})
for (const [a, al, t, f, y] of raw.albums) {
  if (!albums.has(a)) albums.set(a, new Map());
  const m = albums.get(a);
  const o = m.get(al) || { types: new Set(), forms: new Set(), year: null };
  o.types.add(t); if (f) o.forms.add(f);
  if (y && +y > 1900 && (!o.year || +y < o.year)) o.year = +y;
  m.set(al, o);
}
function albumStats(a) {
  const m = albums.get(a); if (!m) return null;
  const list = [...m.values()].filter((o) => ![...o.types, ...o.forms].some((x) => NOT_STUDIO.has(x)));
  const studio = list.filter((o) => o.types.has(STUDIO) || o.forms.has(STUDIO));
  const use = studio.length ? studio : list.filter((o) => o.types.has(ALBUM));
  const years = use.map((o) => o.year).filter(Boolean);
  if (!use.length || !years.length) return null;
  return { count: use.length, last: Math.max(...years), first: Math.min(...years) };
}

// ---------- genre buckets: every Wikidata genre is mapped to the most specific bucket it belongs to ----------
// order = priority (specific first); [name, family for the yellow "close" hint, root QIDs]
const BUCKETS = [
  ['Метал', 'rock', ['Q38848']], ['Панк', 'rock', ['Q3071']], ['Альтернатива', 'rock', ['Q11366', 'Q183504']],
  ['Хип-хоп', 'urban', ['Q11401']], ['R&B и соул', 'urban', ['Q45981', 'Q850412', 'Q131272', 'Q164444']], ['Регги', 'urban', ['Q9794']],
  ['Латино', 'pop', ['Q18345375', 'Q202930']], ['Кантри', 'trad', ['Q83440']], ['Блюз', 'trad', ['Q9759']], ['Джаз', 'trad', ['Q8341']],
  ['Фолк', 'trad', ['Q43343']], ['Шансон', 'pop', ['Q1062400', 'Q1145212']], ['Классика', 'trad', ['Q9730', 'Q1344']], ['Электроника', 'pop', ['Q9778', 'Q851213']],
  ['Рок', 'rock', ['Q11399']], ['Поп', 'pop', ['Q37073']],
];
const ROOT_TO = new Map(); BUCKETS.forEach(([name], i) => BUCKETS[i][2].forEach((q) => ROOT_TO.set(q, i)));
// a genre votes for every bucket it belongs to (pop rock: half pop, half rock); the rock umbrella is dropped when a rock
// sub-bucket matched (heavy metal is metal, not rock)
const ROCK = BUCKETS.findIndex((b) => b[0] === 'Рок');
const ROCK_KIDS = new Set(['Метал', 'Панк', 'Альтернатива'].map((n) => BUCKETS.findIndex((b) => b[0] === n)));
// the genre's own English name is the most reliable hint for the specific buckets (black metal, gangsta rap, French chanson)
const KEYWORDS = [[/metal|grindcore|deathcore|metalcore/i, 'Метал'], [/punk|hardcore/i, 'Панк'], [/hip.?hop|\brap\b|trap|drill|grime/i, 'Хип-хоп'],
  [/chanson/i, 'Шансон'], [/reggae|dancehall|\bska\b|dub\b/i, 'Регги'], [/reggaeton|latin|salsa|bachata|cumbia|samba|bossa|tango|flamenco|mariachi|ranchera/i, 'Латино'],
  [/\bjazz|swing|bebop/i, 'Джаз'], [/blues/i, 'Блюз'], [/country|bluegrass|americana/i, 'Кантри'], [/\bdisco\b/i, 'Поп'],
  [/\b(soul|funk|r&b|rhythm and blues|motown)\b/i, 'R&B и соул'], [/opera|classical|baroque|symphon|romantic music/i, 'Классика'],
  [/techno|house|trance|dubstep|drum and bass|edm|electronic|electro\b|electronica|eurodance|synth-?pop|ambient/i, 'Электроника'],
  [/folk/i, 'Фолк'], [/indie|alternative|grunge|emo\b|shoegaze|post-rock/i, 'Альтернатива']];
const bucketIdx = (n) => BUCKETS.findIndex((b) => b[0] === n);
const bucketsOf = (g) => {
  const label = raw.genreLabels?.[g] || '';
  const kw = KEYWORDS.find(([re]) => re.test(label));
  if (kw) return [bucketIdx(kw[1])];
  let idx = [...new Set([g, ...(raw.genres[g] || [])].map((r) => ROOT_TO.get(r)).filter((x) => x != null))];
  if (idx.some((i) => ROCK_KIDS.has(i))) idx = idx.filter((i) => i !== ROCK);
  return idx;
};
function mainGenre(gs) {
  const votes = new Map();
  // Wikidata keeps the statement order and the first genre is usually the main one, so it counts twice
  (gs || []).forEach((g, k) => { const b = bucketsOf(g); b.forEach((i) => votes.set(i, (votes.get(i) || 0) + (k ? 1 : 2) / b.length)); });
  if (!votes.size) return null;
  // most votes wins; ties go to the umbrella genres (pop, rock), which is how people usually describe a star
  const best = [...votes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  return BUCKETS[best];
}

// ---------- country ----------
const iso = (q) => raw.countries[q]?.[0] || null;
const known = (q) => iso(q) && BY_ISO[iso(q)];
function countryOf(d, group) {
  const pick = (list) => (list || []).filter(known);
  if (group) return pick(d.P495)[0] || pick(d.P740c)[0] || pick(d.P27)[0] || null;
  const cit = pick(d.P27), born = pick(d.P19c);
  if (cit.length === 1) return cit[0];
  if (cit.length > 1) return cit.find((c) => born.includes(c)) || cit[0];
  return born[0] || null;
}
const missingCountries = new Map();

// ---------- people vs groups ----------
const GROUP_CLASSES = new Set(['Q215380', 'Q5741069', 'Q9212979', 'Q641066', 'Q216337', 'Q2088357', 'Q105543609', 'Q281643']);
const ACTORS = new Set(['Q33999', 'Q10800557', 'Q10798782', 'Q2405480', 'Q2259451']); // actor, film / TV / voice / stage actor
const MUSIC_JOBS = new Set(['Q177220', 'Q639669', 'Q488205', 'Q2252262', 'Q130857', 'Q753110', 'Q855091', 'Q2865819', 'Q183945', 'Q36834', 'Q486748', 'Q386854', 'Q1259917', 'Q806349']);
const year = (d) => (d ? +String(d).slice(0, 4) : null);
const ageOn = (birth, at) => {
  const [y, m, dd] = String(birth).slice(0, 10).split('-').map(Number);
  let a = at.getFullYear() - y;
  if (at.getMonth() + 1 < m || (at.getMonth() + 1 === m && at.getDate() < dd)) a--;
  return a;
};

const items = [], skipped = { albums: 0, country: 0, genre: 0, born: 0, name: 0 };
for (const [q, c] of Object.entries(raw.cand)) {
  const d = raw.det[q]; if (!d) continue;
  const en = d.lab?.[0]; if (!en) { skipped.name++; continue; }
  const group = (d.P31 || []).some((x) => GROUP_CLASSES.has(x)) && !(d.P31 || []).includes('Q5');
  if (!group && !(d.P106 || []).some((x) => MUSIC_JOBS.has(x))) continue;
  const al = albumStats(q); if (!al) { skipped.albums++; continue; }
  // actors who also sang a little (Scarlett Johansson, Johnny Depp): a real recording career has at least 3 albums
  if (!group && al.count < 3 && (d.P106 || []).some((x) => ACTORS.has(x))) { skipped.actors = (skipped.actors || 0) + 1; continue; }
  const cq = countryOf(d, group);
  if (!cq) { skipped.country++; for (const x of [...(d.P27 || []), ...(d.P495 || [])]) if (iso(x) && !BY_ISO[iso(x)]) missingCountries.set(iso(x), raw.countries[x][1]); continue; }
  const g = mainGenre(d.P136); if (!g) { skipped.genre++; continue; }
  // age: a person's age today (or at death), a band's years since it was formed
  const start = group ? d.P571?.sort()[0] : d.P569?.sort()[0];
  if (!start || year(start) < 1850) { skipped.born++; continue; }
  const end = group ? d.P576?.sort().slice(-1)[0] : d.P570?.sort()[0];
  const age = ageOn(start, end && !group && year(end) > year(start) ? new Date(String(end).slice(0, 10)) : now);
  if (age < 5 || age > 110) { skipped.born++; continue; }
  const cn = BY_ISO[iso(cq)];
  const ru = d.ru?.[0];
  const status = group ? (end ? `${year(start)}–${year(end)}` : `с ${year(start)}`) : end ? `${year(start)}–${year(end)}` : `${year(start)} г. р.`;
  items.push({
    id: q, name: en, sub: [cn.ru, group ? 'группа' : null, status, ru && ru !== en ? ru : null].filter(Boolean).join(' · '),
    alias: ru && ru !== en ? [ru] : [], kind: group ? 'Группа' : 'Соло-артист',
    cc: iso(cq), country: cn.ru, region: cn.region || null, last: al.last, albums: al.count, age, ...(end ? { dead: 1 } : {}),
    genre: g[0], gfam: g[1], fame: c.n, url: `https://www.wikidata.org/wiki/${q}`,
    ...(d.P18?.[0] && commonsPath(d.P18[0]) ? { img: commonsPath(d.P18[0]) } : {}),
  });
}
items.sort((a, b) => b.fame - a.fame || a.name.localeCompare(b.name));
// two entries with the same name (e.g. a band and its singer): add the kind so the search tells them apart
const byName = new Map(); items.slice(0, TOP).forEach((x) => byName.set(x.name, (byName.get(x.name) || 0) + 1));
const top = items.slice(0, TOP).map((x) => (byName.get(x.name) > 1 ? { ...x, name: `${x.name} (${x.kind === 'Группа' ? 'band' : 'artist'})` } : x));

const data = {
  modeTitle: 'Угадай музыканта', nameTitle: 'Музыкант', placeholder: 'Имя исполнителя или группы…',
  intro: 'Угадайте исполнителя или группу по году последнего альбома, числу студийных альбомов, стране, возрасту (у ушедших — на момент смерти, у групп — сколько лет с основания), типу (соло-артист или группа) и жанру. Зелёный — совпало, жёлтый — близко (±2 года, ±2 альбома, ±3 года возраста, тот же регион мира, похожий жанр), стрелка — больше или меньше.',
  source: `Wikidata (CC0), ${today}`, pool: 'top', topCount: 300, imgWm: true,
  columns: [
    { key: 'last', title: 'Последний альбом', type: 'num', near: 2 },
    { key: 'albums', title: 'Альбомов', type: 'num', near: 2 },
    { key: 'country', title: 'Страна', type: 'cat', nearKey: 'region', flag: 'cc' },
    { key: 'age', title: 'Возраст', type: 'num', near: 3 },
    { key: 'kind', title: 'Тип', type: 'cat' },
    { key: 'genre', title: 'Жанр', type: 'cat', nearKey: 'gfam' },
  ],
  items: top,
};
writeFileSync(ROOT + 'public/data/music-items.json', JSON.stringify(data));
const genres = {}; top.forEach((x) => { genres[x.genre] = (genres[x.genre] || 0) + 1; });
console.log(`music: ${top.length} of ${items.length} artists (${top.filter((x) => x.kind === 'Группа').length} groups), photos ${top.filter((x) => x.img).length}`);
console.log('skipped', skipped, 'genres', genres);
if (missingCountries.size) console.log('countries missing in countries.mjs:', Object.fromEntries(missingCountries));
