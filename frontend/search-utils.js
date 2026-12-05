const romajiMap = {
  'a':'あ','i':'い','u':'う','e':'え','o':'お',
  'ka':'か','ki':'き','ku':'く','ke':'け','ko':'こ',
  'sa':'さ','shi':'し','su':'す','se':'せ','so':'そ',
  'ta':'た','chi':'ち','tsu':'つ','te':'て','to':'と',
  'na':'な','ni':'に','nu':'ぬ','ne':'ね','no':'の',
  'ha':'は','hi':'ひ','fu':'ふ','he':'へ','ho':'ほ',
  'ma':'ま','mi':'み','mu':'む','me':'め','mo':'も',
  'ya':'や','yu':'ゆ','yo':'よ',
  'ra':'ら','ri':'り','ru':'る','re':'れ','ro':'ろ',
  'wa':'わ','wo':'を','n':'ん',
  'ga':'が','gi':'ぎ','gu':'ぐ','ge':'げ','go':'ご',
  'za':'ざ','ji':'じ','zu':'ず','ze':'ぜ','zo':'ぞ',
  'da':'だ','di':'ぢ','du':'づ','de':'で','do':'ど',
  'ba':'ば','bi':'び','bu':'ぶ','be':'べ','bo':'ぼ',
  'pa':'ぱ','pi':'ぴ','pu':'ぷ','pe':'ぺ','po':'ぽ',
  'kya':'きゃ','kyu':'きゅ','kyo':'きょ',
  'sha':'しゃ','shu':'しゅ','sho':'しょ',
  'cha':'ちゃ','chu':'ちゅ','cho':'ちょ',
  'nya':'にゃ','nyu':'にゅ','nyo':'にょ',
  'hya':'ひゃ','hyu':'ひゅ','hyo':'ひょ',
  'mya':'みゃ','myu':'みゅ','myo':'みょ',
  'rya':'りゃ','ryu':'りゅ','ryo':'りょ',
  'gya':'ぎゃ','gyu':'ぎゅ','gyo':'ぎょ',
  'ja':'じゃ','ju':'じゅ','jo':'じょ',
  'bya':'びゃ','byu':'びゅ','byo':'びょ',
  'pya':'ぴゃ','pyu':'ぴゅ','pyo':'ぴょ',
  'ti':'てぃ','thi':'てぃ','dhi':'でぃ','tu':'とぅ','twu':'とぅ','dwu':'どぅ',
  'tyu':'てゅ','thyu':'てゅ','dhyu':'でゅ','she':'しぇ','che':'ちぇ','je':'じぇ',
  'fa':'ふぁ','fi':'ふぃ','fe':'ふぇ','fo':'ふぉ','fyu':'ふゅ',
  'va':'ゔぁ','vi':'ゔぃ','vu':'ゔ','ve':'ゔぇ','vo':'ゔぉ','vyu':'ゔゅ',
  'wi':'うぃ','we':'うぇ','who':'うぉ','ye':'いぇ',
  'tsa':'つぁ','tsi':'つぃ','tse':'つぇ','tso':'つぉ',
  'xa':'ぁ','xi':'ぃ','xu':'ぅ','xe':'ぇ','xo':'ぉ',
  'la':'ぁ','li':'ぃ','lu':'ぅ','le':'ぇ','lo':'ぉ',
  'xya':'ゃ','xyu':'ゅ','xyo':'ょ','lya':'ゃ','lyu':'ゅ','lyo':'ょ',
  'xtsu':'っ','ltsu':'っ'
};
const ROMAJI_KEYS = Object.keys(romajiMap).sort((a, b) => b.length - a.length);
const LOANWORD_READINGS = { di: 'でぃ', du: 'どぅ', wo: 'うぉ' };
const LONG_VOWELS = { 'ā':'aー', 'ī':'iー', 'ū':'uー', 'ē':'eー', 'ō':'oー' };
function romajiToHiragana(text, loanwords = false) {
  const input = searchKey(text).replace(/[āīūēō]/g, ch => LONG_VOWELS[ch]);
  let result = '';
  for (let i = 0; i < input.length;) {
    const doubled = input[i] === input[i + 1] && /[bcdfghjklmpqrstvwxyz]/.test(input[i] || '') && input[i] !== 'n';
    if (doubled) {result += 'っ'; i += 1; continue;}
    const match = ROMAJI_KEYS.find(romaji => input.startsWith(romaji, i));
    if (match) {result += (loanwords && LOANWORD_READINGS[match]) || romajiMap[match]; i += match.length;}
    else {result += input[i]; i += 1;}
  }
  return result.replace(/([ぁ-ゖ])-/g, '$1ー');
}
function searchKey(text) {
  return Array.from(String(text).normalize('NFKC').toLocaleLowerCase(), char => {
    const code = char.codePointAt(0);
    return code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : char;
  }).join('');
}
const KANA_VOWELS = new Map();
for (const [vowel, kana] of Object.entries({
  'あ':'あぁかがさざただなはばぱまやゃらわゎゕ', 'い':'いぃきぎしじちぢにひびぴみりゐ',
  'う':'うぅくぐすずつづぬふぶぷむゆゅるゔ', 'え':'えぇけげせぜてでねへべぺめれゑゖ',
  'お':'おぉこごそぞとどのほぼぽもよょろを',
})) for (const ch of kana) KANA_VOWELS.set(ch, vowel);

// Expanded keys stay the same length. For omitted marks, keep source indices for highlighting.
function longSoundForms(key, allowOmission, trackOffsets = false) {
  const forms = [{ key }];
  if (!key.includes('ー')) return forms;
  const expanded = key.replace(/([ぁ-ゖ])(ー+)/g, (s, ch, marks) =>
    KANA_VOWELS.has(ch) ? ch + KANA_VOWELS.get(ch).repeat(marks.length) : s);
  if (expanded === key) return forms;
  forms.push({ key: expanded });
  if (allowOmission) {
    let short = '';
    const indices = trackOffsets ? [] : null;
    for (let i = 0; i < key.length; i++) {
      if (key[i] === 'ー' && expanded[i] !== 'ー') continue;
      indices?.push(i);
      short += key[i];
    }
    indices?.push(key.length);
    forms.push({ key: short, indices });
  }
  return forms;
}

function fieldSearchKey(value) {
  return hanSearchKey(searchKey(value));
}

function querySearchKeys(term) {
  const direct = fieldSearchKey(term);
  const readings = [direct];
  if (/[a-zāīūēō]/.test(direct)) {
    readings.push(romajiToHiragana(direct));
    if (/di|du|wo/.test(direct)) readings.push(romajiToHiragana(direct, true));
  }
  return [...new Set(readings.flatMap(key => longSoundForms(key, false).map(f => f.key)))];
}

function highlightSearchText(value, query) {
  const original = String(value ?? ''), terms = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!original || !terms.length) return esc(original);
  const keys = [...new Set(terms.flatMap(querySearchKeys))];
  let normalized = '';
  const offsets = [];
  for (const match of original.matchAll(/.[\p{M}ﾞﾟ]*/gsu)) {
    const chunk = fieldSearchKey(match[0]);
    normalized += chunk;
    for (let i = 0; i < chunk.length; i++) offsets.push([match.index, match.index + match[0].length]);
  }
  const ranges = [];
  for (const form of longSoundForms(normalized, true, true)) {
    for (const key of keys) {
      for (let i = form.key.indexOf(key); i >= 0; i = form.key.indexOf(key, i + 1)) {
        const start = form.indices ? form.indices[i] : i;
        const end = form.indices ? form.indices[i + key.length] : i + key.length;
        ranges.push([offsets[start][0], offsets[end - 1][1]]);
      }
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
    else merged.push(range.slice());
  }
  let result = '', cursor = 0;
  for (const [start, end] of merged) {
    result += `${esc(original.slice(cursor, start))}<mark class="search-match">${esc(original.slice(start, end))}</mark>`;
    cursor = end;
  }
  return result + esc(original.slice(cursor));
}

// Offline Han variant equivalences loaded from /data/han_variants.json
// (generated by data/build_han_search.py from OpenCC 1.1.9 jp2t + t2s).
let HAN_VARIANTS = new Map();
let _hanVariantsPromise = null;
function loadHanVariants() {
  if (_hanVariantsPromise) return _hanVariantsPromise;
  _hanVariantsPromise = fetch('./data/han_variants.json')
    .then(res => (res.ok ? res.json() : null))
    .then(data => {
      if (!data?.keys || !data?.values) return HAN_VARIANTS;
      const keys = Array.from(data.keys);
      const values = Array.from(data.values);
      HAN_VARIANTS = new Map(keys.map((char, i) => [char, values[i]]));
      return HAN_VARIANTS;
    })
    .catch(() => HAN_VARIANTS);
  return _hanVariantsPromise;
}

// Only used for fallback search: keep the displayed/stored spellings intact.
function hanSearchKey(text) {
  if (!HAN_VARIANTS.size) return String(text || '').normalize('NFKC');
  return Array.from(String(text || '').normalize('NFKC'), char => HAN_VARIANTS.get(char) || char).join('');
}
