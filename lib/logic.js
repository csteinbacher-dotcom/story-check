const { parse } = require('./csv'), C = require('./config');

// What a story can credit to us. `col` is the column in the centers file.
const FEATURES = {
  video: { label: 'Live video from the caller', col: 'video_on', also: 'video_streaming_on', words: /\b(live video|video (?:chat|call|link|feed|stream)|video-to-911|video to 911|streaming video)\b/i },
  text: { label: 'Texting with the caller', col: 'text_on', words: /\b(text(?:ed|ing)?|text message)\b/i },
  translation: { label: 'Live translation', col: 'translation_on', words: /\btranslat/i },
  transcription: { label: 'Live transcription', col: 'transcription_on', words: /\btranscri/i },
  location: { label: 'Caller location', col: 'location_on', partial: true, words: /\b(location|locate|pinpoint|coordinates)\b/i },
  other: { label: 'Something else, or not clear', col: null }
};
const COLS = Object.values(FEATURES).flatMap(f => [f.col, f.also]).filter(Boolean);
const STATES = { Alabama:'AL',Alaska:'AK',Arizona:'AZ',Arkansas:'AR',California:'CA',Colorado:'CO',Connecticut:'CT',Delaware:'DE',Florida:'FL',Georgia:'GA',Hawaii:'HI',Idaho:'ID',Illinois:'IL',Indiana:'IN',Iowa:'IA',Kansas:'KS',Kentucky:'KY',Louisiana:'LA',Maine:'ME',Maryland:'MD',Massachusetts:'MA',Michigan:'MI',Minnesota:'MN',Mississippi:'MS',Missouri:'MO',Montana:'MT',Nebraska:'NE',Nevada:'NV','New Hampshire':'NH','New Jersey':'NJ','New Mexico':'NM','New York':'NY','North Carolina':'NC','North Dakota':'ND',Ohio:'OH',Oklahoma:'OK',Oregon:'OR',Pennsylvania:'PA','Rhode Island':'RI','South Carolina':'SC','South Dakota':'SD',Tennessee:'TN',Texas:'TX',Utah:'UT',Vermont:'VT','Virginia':'VA',Washington:'WA','West Virginia':'WV',Wisconsin:'WI',Wyoming:'WY','District of Columbia':'DC' };
const AP = { 'Ala.':'AL','Ariz.':'AZ','Ark.':'AR','Calif.':'CA','Colo.':'CO','Conn.':'CT','Del.':'DE','Fla.':'FL','Ga.':'GA','Ill.':'IL','Ind.':'IN','Kan.':'KS','Ky.':'KY','La.':'LA','Md.':'MD','Mass.':'MA','Mich.':'MI','Minn.':'MN','Miss.':'MS','Mo.':'MO','Mont.':'MT','Neb.':'NE','Nev.':'NV','N.H.':'NH','N.J.':'NJ','N.M.':'NM','N.Y.':'NY','N.C.':'NC','N.D.':'ND','Okla.':'OK','Ore.':'OR','Pa.':'PA','R.I.':'RI','S.C.':'SC','S.D.':'SD','Tenn.':'TN','Tex.':'TX','Vt.':'VT','Va.':'VA','Wash.':'WA','W.Va.':'WV','Wis.':'WI','Wyo.':'WY' };
const US = new RegExp(C.us_pattern, 'i'), RIVALS = C.others.map(o => [o.name, new RegExp(o.pattern)]);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Plain rules, no AI. The person sees and can correct every field.
function readStory(text) {
  const t = String(text || ''), out = { state: '', county: '', feature: 'other', names_us: US.test(t), rivals: RIVALS.filter(r => r[1].test(t)).map(r => r[0]), says: '' };
  const dateline = t.match(/\b[A-Z][A-Z .'-]{2,30},\s*([A-Z][\w.]+(?: [A-Z][a-z]+)?)/);
  if (dateline) { const d = dateline[1]; out.state = AP[d] || STATES[d] || AP[d + '.'] || (Object.values(STATES).includes(d) ? d : ''); }
  if (!out.state) {
    const n = Object.entries(STATES).map(([k, v]) => [v, (t.match(new RegExp('(?<!West )\\b' + esc(k) + '\\b(?! County| Post| Street| Avenue)', 'g')) || []).length]).sort((a, b) => b[1] - a[1]);
    if (n[0][1] && n[0][1] > n[1][1]) out.state = n[0][0];
  }
  const c = {}; for (const m of t.matchAll(/\b((?:(?:St\.|[A-Z][a-z'’-]+)\s){0,2}[A-Z][A-Za-z'’-]+) (?:County|Parish)\b/g)) { const k = m[1].replace(/^(?:The|In|At|From|And|A)\s/, ''); c[k] = (c[k] || 0) + 1; }
  out.county = Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const s = t.split(/(?<=[.!?])\s+|\n+/).find(x => US.test(x) && x.split(/\s+/).length > 4);
  if (s) for (const k of ['video', 'translation', 'transcription', 'text', 'location']) if (FEATURES[k].words.test(s)) { out.feature = k; break; }
  if (s) out.says = s.trim().slice(0, 400);
  return out;
}

const bool = (v, col) => { const s = String(v).trim().toLowerCase(); if (['true', '1', 'yes', 't'].includes(s)) return true; if (['false', '0', 'no', 'f'].includes(s)) return false; if (s === '' || s === 'null') return null; throw new Error(`Column ${col} has "${String(v).slice(0, 30)}". It should be true or false.`); };
const day = v => { const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/); return m && !isNaN(Date.parse(m[1])) ? m[1] : null; };

function readCenters(text) {
  const { head, rows } = parse(text), need = ['account_id', 'ecc_name', 'state', 'as_of', ...COLS], miss = need.filter(n => !head.includes(n));
  if (miss.length) throw new Error('This isn’t the centers file. Missing: ' + miss.join(', ') + '.');
  if (!rows.length) throw new Error('The file has no centers in it.');
  const seen = new Set(), list = rows.map((r, i) => {
    const as_of = day(r.as_of); if (!r.account_id || !r.ecc_name || !as_of) throw new Error(`Row ${i + 2} has no center id, name or date.`);
    if (seen.has(r.account_id)) throw new Error(`${r.account_id} is in the file twice. It needs one row per center.`); seen.add(r.account_id);
    return { id: r.account_id, name: r.ecc_name, state: r.state.toUpperCase(), as_of, on: Object.fromEntries(COLS.map(c => [c, bool(r[c], c)])) };
  });
  return list;
}

function readUsage(text, date, feature, accountId) {
  const { head, rows } = parse(text), miss = ['account_id', 'feature_checked', 'day', 'events'].filter(n => !head.includes(n));
  if (miss.length) throw new Error('This isn’t the usage file. Missing: ' + miss.join(', ') + '.');
  if (!rows.length) throw new Error('The file is empty, so it can’t show anything either way.');
  let total = 0, that = 0, days = new Set();
  rows.forEach((r, i) => {
    if (r.account_id !== accountId) throw new Error(`This file is for ${r.account_id}, not ${accountId}.`);
    if (r.feature_checked !== feature) throw new Error(`This file is about ${r.feature_checked}, not ${feature}.`);
    const d = day(r.day), n = Number(r.events); if (!d || r.events === '' || !Number.isFinite(n) || n < 0) throw new Error(`Row ${i + 2} has no valid day or count.`);
    if (days.has(d)) throw new Error(`${d} is in the file twice.`); days.add(d); total += n; if (d === date) that = n;
  });
  if (!days.has(date)) throw new Error(`The file has no row for ${date}, so it can’t show whether it was used then.`);
  return { date, feature, center: accountId, that_day: that, other_days: total - that, days: days.size };
}

// The one place a result is decided. Only a person at the center can clear a story.
function decide(s, c) {
  const F = FEATURES[s.feature] || FEATURES.other, a = s.answer, nm = c?.name || 'The center';
  const u = s.usage && s.usage.date === s.date && s.usage.feature === s.feature && s.usage.center === s.center_id ? s.usage : null;
  let on = !c || !F.col ? null : c.on[F.col], gap = '';
  // "Off" only counts when nothing else could have done the job: another feature that does the same thing, or a flag that covers part of the feature.
  if (on === false && F.also && c.on[F.also] !== false) { on = null; gap = `${nm} has a different live video feature on, so the video could still be ours.`; }
  if (on === false && F.partial) { on = null; gap = `Our data doesn’t show every way ${nm} could get this.`; }
  const base = { on, used: !u ? 'unknown' : u.that_day > 0 ? 'yes' : u.other_days > 0 ? 'no' : 'untracked' };
  const r = (key, title, why) => ({ ...base, key, title, why });
  if (a?.product === 'other') return r('stop', 'Not us. Don’t post.', `${a.who} at the center said it was ${a.other_name || 'another product'}.`);
  if (a?.product === 'us' && a.ok_to_feature) return r('clear', 'It was us. Clear to post.', `${a.who} confirmed ${C.company} was on screen and is happy to be featured.${on === false || base.used === 'no' ? ' Our own data disagrees, so ask for a screenshot.' : ''}`);
  if (a?.product === 'us') return r('hold', 'It was us, but wait.', `${a.who} confirmed the product. We still need their OK to feature them.`);
  if (a?.product === 'unsure') return r('hold', 'Hold. The center isn’t sure.', `${a.who} couldn’t say which product it was. Ask for a screenshot or the logo.`);
  if (!s.names_us) return r('hold', `Hold. The story doesn’t name ${C.company}.`, 'There’s nothing in it to credit to us yet. Ask the center.');
  if (!c) return r('hold', 'Hold. Choose the 911 center.', 'We need to know who took the call.');
  const stale = !s.date || Date.parse(c.as_of) < Date.parse(s.date) - 3 * 864e5; // it may have been switched on since
  if (on === false && stale && base.used === 'unknown') return r('hold', 'Hold. Our data is too old to say.', `${F.label} was off at ${nm} as of ${c.as_of}, but ${s.date ? `the story is from ${s.date}` : 'we need the day it happened'}. ${s.date ? 'Load newer data or ask the center.' : 'Add it below.'}`);
  if (on === false && base.used !== 'yes') return r('stop', 'Don’t post. It wasn’t switched on.', `${F.label} was off at ${nm} as of ${c.as_of}.`);
  if (base.used === 'no') return r('stop', 'Don’t post. No use logged that day.', `${nm} used this on other days, but nothing was logged on ${s.date}. It was probably another product.`);
  if (base.used === 'yes') return r('hold', 'Looks like us. Now confirm it.', `${nm} used this on ${s.date}. That doesn’t prove it was this call, so ask the center.`);
  if (base.used === 'untracked') return r('hold', 'Hold. Our data can’t settle this.', `No use of this was logged at ${nm} on any day we checked, so it may not be tracked there. Ask the center.`);
  if (on) return r('hold', 'Hold. They have it, but did they use it?', `${F.label} was switched on at ${nm} as of ${c.as_of}. Having it isn’t using it. Check that day next.`);
  return r('hold', 'Hold. Our data can’t settle this.', `${gap || `We have nothing on whether ${nm} has this.`} Check that day, then ask the center.`);
}

// The wording of both requests is private, so it comes from the config.
const centersRequest = () => C.centers_request;
function usageRequest(s, c) {
  const events = C.usage_events[s.feature]; if (!c || !s.date || !events || !/^[\w-]+$/.test(c.id)) return null;
  const v = { center: c.id, date: s.date, feature: s.feature, events };
  return C.usage_request.replace(/\{(center|date|feature|events)\}/g, (_, k) => v[k]);
}
module.exports = { FEATURES, COLS, STATES, readStory, readCenters, readUsage, decide, centersRequest, usageRequest, day };
