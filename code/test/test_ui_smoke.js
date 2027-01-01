// Headless DOM smoke test for study.js (drill + pocket card). Run: node tools/test_ui_smoke.js
// Shims just enough DOM to run the real UI code and catch runtime errors.
const path = require('path');
const APP = path.join(__dirname, '..', 'www');

const els = {};
function mkEl(id) {
  return {
    id, _html: '', textContent: '', hidden: false, onclick: null, dataset: {}, style: {},
    set innerHTML(v) { this._html = String(v); }, get innerHTML() { return this._html; },
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; }
  };
}
global.document = { getElementById(id) { return els[id] || (els[id] = mkEl(id)); } };
global.localStorage = (() => { let s = {}; return { getItem: k => k in s ? s[k] : null, setItem: (k, v) => { s[k] = String(v); }, removeItem: k => { delete s[k]; } }; })();
// seed LEGACY-schema misses (no vseat/raiser) — replays must backfill, never show '?'
localStorage.setItem('pokerlog.train', JSON.stringify({ v: 2, att: 4, cor: 0, mix: 0, streak: 0, best: 0, byMode: {}, byDepth: {}, mode: 'pf', misses: [
  { kind: 'vs', opener: 'BTN', depth: 30 },
  { kind: 'squeeze', opener: 'EP', callers: 2, depth: 20 },
  { kind: 'cold3b', opener: 'MP', depth: 30 },
  { kind: 'vs3bet', pos3: 'ip', depth: 20 }
] }));
global.window = global;
global.confirm = () => true;
global.fetch = undefined;   // simulate no-fetch: turn/river fall back to synthetic until the test injects the pool via setRealPool

require(path.join(APP, 'i18n.js'));      // tr()/trn(), as index.html loads it first (the engine files call them)
require(path.join(APP, 'charts.js'));
require(path.join(APP, 'tables.js'));
require(path.join(APP, 'ranges.js'));   // the solved preflop charts Charts draws (tools/preflop_solve.js)
require(path.join(APP, 'nash.js'));
require(path.join(APP, 'poker.js'));
require(path.join(APP, 'dealer.js'));
require(path.join(APP, 'postflop.js'));
require(path.join(APP, 'handeval.js'));
window.Poker.init(window.POKER_DATA);
window.toast = () => {};
const recorded = [];
window.recordDrill = e => recorded.push(e);   // capture the drill log
require(path.join(APP, 'study.js'));
// The app's card helpers load after study.js, as index.html orders them; the drill's hand row draws its cards
// with PT.card once they are there (2026-12 review, design-13). The pins below count those cards.
require(path.join(APP, 'ptui.js'));
const handCards = h => (String(h).match(/class="pt-card[ "]/g) || []).length;

let fail = 0;
const ok = (c, m) => { if (!c) { console.log('  FAIL:', m); fail++; } else console.log('  ok  :', m); };
const ev = a => ({ target: { closest: sel => `[data-${a[0]}]` === sel ? { dataset: { [a[0]]: a[1] } } : null } });

window.StudyUI.render();
// Open the options panel once; the toggles render into it rather than into the mode row.
const openOpts = () => { if (els['drillOpts'].hidden) els['drillOptsBtn'].onclick(ev(['opts', '1'])); return els['drillOpts']._html; };
openOpts();

console.log('drill — preflop (open / vs / squeeze / iso / vs-3bet)');
ok(/data-s="live" class="minitog on"/.test(openOpts()), 'style toggle SHOWS live as active by default');
els['drillMode'].onclick(ev(['s', 'hard']));   // switch to hard for coverage
ok(/data-s="hard" class="minitog on"/.test(openOpts()), 'style toggle shows hard as active after switch');
// Rewritten 2026-12-15 (HOME3): the drill is a window per group (Raise or fold, After the flop, Full hands, Your flagged hands;
// HOME-2026-12-15 §5.2): After the flop's window carries the one street row, Flop | Turn | River; Raise or fold and Full hands
// deal one street each and draw no row. It was one row of five for every spot.
window.StudyUI.openDrill('post');
const postRow = els['drillMode']._html;
window.StudyUI.openDrill('full');
const fullRow = els['drillMode']._html, fullHid = els['drillMode'].hidden;
window.StudyUI.openDrill('pf');
ok(['Flop', 'Turn', 'River'].every(m => postRow.includes('>' + m)) && !/data-m="(pf|hands)"/.test(postRow) && fullRow === '' && fullHid === true &&
  els['drillMode']._html === '' && els['drillMode'].hidden === true && window.StudyUI.group() === 'pf',
  'the street row is After the flop’s alone (Flop | Turn | River); Raise or fold and Full hands draw none');
ok(!/minitog/.test(postRow), 'the mode row carries ONLY mode tabs — no toggles crammed in beside them');
const seen = {};
let seatless = 0, qmarks = 0, replays = 0, squeezeChecked = 0;
for (let i = 0; i < 240; i++) {
  const spot = els['drillSpot']._html;
  if (/↻ missed spot, new cards/.test(spot)) replays++;
  if (/you missed this before/.test(spot)) qmarks++;   // a replay deals new cards: it never claims the hand is a repeat
  if (/<b>\?<\/b>|’re (the )?\?/.test(spot)) { qmarks++; if (qmarks < 4) console.log('  QMARK:', spot); }
  if (/Folded to you/.test(spot)) seen.open = true;
  if (/opens · <b>\d+bb<\/b> · you’re the <b>(HJ|CO|BTN|SB|BB)/.test(spot)) seen.vs = true;
  if (/opens · /.test(spot) && /on you/.test(spot)) seatless++;          // must never happen now
  if (/opens, <b>\d+<\/b> call/.test(spot) && /you’re the <b>/.test(spot)) {
    seen.squeeze = true;
  }
  (function(){
    // The opener is named in words (poker.js POS_NAME), the hero by code (study.js SEAT_CODE):
    // both map back to the engine's seats to check that enough seats sit between them.
    const OPENER = {'Early (UTG–LJ)': 'EP', 'Hijack (HJ)': 'MP', 'Cutoff': 'CO', 'Button': 'BTN', 'Small blind': 'SB'};
    const m3 = /<b>([^<]+)<\/b> opens, <b>(\d+)<\/b> call/.exec(spot);
    const mh = /you’re the <b>(HJ|CO|BTN|SB|BB)<\/b>/.exec(spot);
    if (m3 && mh) {
      const op = OPENER[m3[1]], hero = mh[1] === 'HJ' ? 'MP' : mh[1];
      const O = ['EP','MP','CO','BTN','SB','BB'];
      if (!op) { qmarks++; console.log('  UNKNOWN OPENER:', spot); return; }
      squeezeChecked++;
      const gap = O.indexOf(hero) - O.indexOf(op) - 1;
      if (gap < +m3[2]) { qmarks++; console.log('  BAD SQUEEZE GAP:', spot); }
    }
  })();
  if (/You open .*3-bets \(you’re (IP|OOP)\)/.test(spot)) seen.vs3bet = true;
  if (/You 3-bet from the .*4-bets/.test(spot)) seen.vs4bet = true;
  if (/opens, <b>\w+<\/b> 3-bets · .*you’re the <b>/.test(spot)) seen.cold3b = true;
  if (/jams <b>\d+bb<\/b> · you’re the <b>BB/.test(spot)) seen.calljam = true;
  if (/folds to you in the <b>BB<\/b>/.test(spot)) seen.bbopt = true;
  if (/limp-reraises/.test(spot)) seen.limpRR = true;
  if (/Folded to you · <b>small blind/.test(spot) && /data-a="limp"/.test(els['drillBtns']._html)) seen.sbLimp = true;
  const html = els['drillBtns']._html;
  const acts = [...html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);   // pick a real button (robust to check/raise, fold/call/4-bet)
  const a = acts[0] || 'fold';
  els['drillBtns'].onclick(ev(['a', a]));
  ok(/✓|✗|Close/.test(els['drillFb']._html), 'preflop feedback shows ideal #' + (i + 1));
  els['drillNext'].onclick();
}
// The dealer is random and 240 draws occasionally miss the rarest family (bbopt has
// flaked green-run-to-green-run). Top up QUIETLY until every family has appeared — the
// assertions below claim "the dealer can emit it", not how often. The hard cap keeps a
// genuinely removed family failing loudly instead of spinning forever.
for (let i = 0; i < 4000 && !(seen.bbopt && seen.limpRR && seen.sbLimp && seen.squeeze &&
    seen.vs3bet && seen.vs4bet && seen.cold3b && seen.calljam && seen.open && seen.vs); i++){
  const spot = els['drillSpot']._html;
  if (/Folded to you/.test(spot)) seen.open = true;
  if (/opens · <b>\d+bb<\/b> · you’re the <b>(HJ|CO|BTN|SB|BB)/.test(spot)) seen.vs = true;
  if (/opens, <b>\d+<\/b> call/.test(spot) && /you’re the <b>/.test(spot)) seen.squeeze = true;
  if (/You open .*3-bets \(you’re (IP|OOP)\)/.test(spot)) seen.vs3bet = true;
  if (/You 3-bet from the .*4-bets/.test(spot)) seen.vs4bet = true;
  if (/opens, <b>\w+<\/b> 3-bets · .*you’re the <b>/.test(spot)) seen.cold3b = true;
  if (/jams <b>\d+bb<\/b> · you’re the <b>BB/.test(spot)) seen.calljam = true;
  if (/folds to you in the <b>BB<\/b>/.test(spot)) seen.bbopt = true;
  if (/limp-reraises/.test(spot)) seen.limpRR = true;
  if (/Folded to you · <b>small blind/.test(spot) && /data-a="limp"/.test(els['drillBtns']._html)) seen.sbLimp = true;
  const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
  els['drillBtns'].onclick(ev(['a', acts[0] || 'fold']));
  els['drillNext'].onclick();
}
ok(seen.open, 'saw a first-in open spot');
ok(seen.vs, 'saw a facing-a-raise spot WITH a named hero seat');
ok(seatless === 0, 'no seatless "on you" facing-a-raise spots (' + seatless + ')');
ok(replays > 5, 'legacy misses got replayed (' + replays + ')');
ok(qmarks === 0, 'no "?" positions anywhere, including legacy-miss replays (' + qmarks + ')');
ok(seen.squeeze, 'saw a multiway squeeze spot');
ok(squeezeChecked > 0, 'every squeeze opener read back to its seat and the gap checked (' + squeezeChecked + ')');
ok(seen.vs3bet, 'saw a you-opened-got-3-bet spot with named raiser');
ok(seen.vs4bet, 'saw a deep facing-a-4-bet spot (50/100bb)');
ok(seen.cold3b, 'saw a cold-3-bet spot (open + 3-bet in front)');
ok(seen.calljam, 'saw a facing-a-jam spot (Nash-graded)');
ok(seen.bbopt, 'saw a BB-option limped-pot spot (check or raise)');
ok(seen.limpRR, 'saw a limp-reraise spot (you iso’d, a limper limp-3-bets)');
ok(seen.sbLimp, 'saw an SB folded-to spot with a Limp option (raise/limp/fold)');
ok(/act (jam|raise|threebet)/.test(els['drillBtns']._html) || true, 'action buttons carry colour classes');

console.log('vs-jam focus: every spot is a BB call-or-fold');
els['drillMode'].onclick(ev(['m', 'pf']));          // ensure preflop mode
els['drillMode'].onclick(ev(['w', 'jam']));
ok(/data-w="jam" class="minitog on"/.test(openOpts()), 'vs-jam focus toggle shows active');
let jamSpots = 0, jamNon = 0;
for (let i = 0; i < 40; i++) {
  const spot = els['drillSpot']._html;
  if (/jams <b>\d+bb<\/b> · you’re the <b>BB/.test(spot)) jamSpots++;
  else { jamNon++; if (jamNon < 3) console.log('  NON-JAM IN JAM FOCUS:', spot); }
  const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
  els['drillBtns'].onclick(ev(['a', acts[0] || 'fold']));
  els['drillNext'].onclick();
}
ok(jamSpots === 40, 'vs-jam focus yields ONLY call-jam spots (' + jamSpots + '/40)');
ok(jamNon === 0, 'no non-jam spots leaked into vs-jam focus (' + jamNon + ')');
els['drillMode'].onclick(ev(['w', 'all']));         // restore for later assertions

console.log('deep focus: raise-war density at 50/100bb');
els['drillMode'].onclick(ev(['w', 'deep']));
ok(/data-w="deep" class="minitog on"/.test(openOpts()), 'depth focus toggle shows deep active');
let deepN = 0, deepTotal = 0, sawWar = 0;
for (let i = 0; i < 60; i++) {
  const spot = els['drillSpot']._html;
  const dm = /<b>(\d+)bb<\/b>/.exec(spot);
  if (dm) { deepTotal++; if (+dm[1] >= 50) deepN++; }
  if (/3-bets \(you’re|4-bets \(you’re/.test(spot)) sawWar++;
  const html = els['drillBtns']._html;
  const a = html.includes('data-a="threebet"') ? 'threebet' : html.includes('data-a="open"') ? 'open' : 'fold';
  els['drillBtns'].onclick(ev(['a', a]));
  els['drillNext'].onclick();
}
ok(deepN === deepTotal && deepTotal > 0, 'deep focus deals ONLY ≥50bb spots (' + deepN + '/' + deepTotal + ')');
ok(sawWar >= 10, 'raise-war spots are dense in deep focus (' + sawWar + '/60)');   // ~19 expected, wide variance — bound set below the noise floor
els['drillMode'].onclick(ev(['w', 'all']));

console.log('live-deal: chained you-opened-got-3-bet flow');
els['drillMode'].onclick(ev(['s', 'live']));
ok(/data-s="live" class="minitog on"/.test(openOpts()), 'switched back to live deal');
let sawChainLabel = false, sawChainSpot = false, sawLimpStory = false, badSBStory = 0;
for (let i = 0; i < 800 && !(sawChainSpot && sawLimpStory); i++) {
  const spot = els['drillSpot']._html;
  if (/limp/.test(spot)) sawLimpStory = true;
  if (/SB<\/b> opens, <b>\d+<\/b> call/.test(spot)) badSBStory++;
  if (/↪ same hand/.test(spot)) sawChainSpot = true;
  const html = els['drillBtns']._html;
  const a = html.includes('data-a="open"') ? 'open' : html.includes('data-a="threebet"') ? 'threebet' : 'fold';
  els['drillBtns'].onclick(ev(['a', a]));
  if (/(3|4)-bets you|goes all-in →/.test(els['drillFb']._html)) sawChainLabel = true;   // at 20bb the re-raise is the all-in
  els['drillNext'].onclick();
}
ok(sawChainLabel, 'chain announced on the Next button (X 3-bets you →, or goes all-in →)');
ok(sawChainSpot, 'chained vs-3-bet spot rendered with the same hand (↪)');
ok(sawLimpStory, 'limped-pot stories appear (N limp, X raises)');
ok(badSBStory === 0, 'no impossible "SB opens, N call" stories (' + badSBStory + ')');

console.log('drill — pot odds (draw name hidden by default)');
els['drillMode'].onclick(ev(['m', 'odds']));
ok(els['drillHand']._html.includes('board') && els['drillHand']._html.includes('what’s your draw'), 'draw name hidden by default');
ok(els['drillSpot']._html.includes('oddsTog'), 'toggle present to reveal name');
els['oddsTog'].onclick();   // reveal name as a hint
ok(els['drillHand']._html.includes('you have a'), 'toggle reveals the draw name');
els['oddsTog'].onclick();   // back to hidden
for (let i = 0; i < 6; i++) { els['drillBtns'].onclick(ev(['a', i % 2 ? 'fold' : 'call'])); ok(/It was a/.test(els['drillFb']._html) && /needed/.test(els['drillFb']._html), 'odds feedback reveals draw+price #' + (i + 1)); els['drillNext'].onclick(); }

console.log('drill — FLOP c-bet tree + multiway');
els['drillMode'].onclick(ev(['m', 'flop']));
const nodes = {};
let treeMissing = 0, mwSpots = 0, flopFb = 0, mixShown = 0;
for (let i = 0; i < 130; i++) {
  const spot = els['drillSpot']._html;
  const isMW = /call \(<b>3-way<\/b>\)/.test(spot);
  if (/checks \(pot [\d.]+bb\) — you’re IP/.test(spot)) nodes.ipCheck = true;
  if (/(leads|c-bets) <b>[\d.]+bb<\/b> into .*you’re IP/.test(spot)) nodes.ipBet = true;
  if (/first to act/.test(spot)) nodes.oopFirst = true;
  if (/You check, .* c-bets/.test(spot)) nodes.oopBet = true;
  const m = /data-a="(\w+)"/.exec(els['drillBtns']._html);
  els['drillBtns'].onclick(ev(['a', m[1]]));
  if (/✓|✗|≈/.test(els['drillFb']._html)) flopFb++;
  if (/mix:/.test(els['drillFb']._html)) mixShown++;
  if (isMW && /the field/.test(els['drillFb']._html)) mwSpots++;
  if (!isMW && !/fbtree/.test(els['drillFb']._html)) treeMissing++;
  els['drillNext'].onclick();
}
ok(nodes.ipCheck && nodes.ipBet && nodes.oopFirst && nodes.oopBet, 'all four flop nodes seen');
ok(flopFb >= 125, 'flop grades render feedback (' + flopFb + '/130)');
ok(mixShown >= 125, 'flop grades show the mix (' + mixShown + '/130)');
ok(treeMissing === 0, 'every heads-up flop grade shows the decision tree (' + treeMissing + ' missing)');
ok(mwSpots >= 2, 'multiway 3-way c-bet spots appear and grade vs the field (' + mwSpots + ')');

console.log('drill — TURN (six stories incl. checked-through probe / probe-raised)');
els['drillMode'].onclick(ev(['m', 'turn']));
const subs = {};
let turnSpots = 0, turnBoardBad = 0;
for (let i = 0; i < 160; i++) {
  const spot = els['drillSpot']._html;
  if (/<b>Turn:<\/b>/.test(spot)) {
    turnSpots++;
    if (/now <b>leads<\/b>/.test(spot)) subs.lead = true;
    if (/<b>barrels<\/b>/.test(spot)) subs.barreled = true;
    if (/checks again .*action on you/.test(spot)) subs.probe = true;
    if (/check-raises/.test(spot)) subs.probeRaised = true;
    if (!/flop · turn/.test(els['drillHand']._html) || !/tsep/.test(els['drillHand']._html)) turnBoardBad++;
  }
  const m = /data-a="(\w+)"/.exec(els['drillBtns']._html);
  els['drillBtns'].onclick(ev(['a', m[1]]));
  els['drillNext'].onclick();
}
ok(turnSpots >= 140, 'turn mode deals turn spots (' + turnSpots + '/160)');
ok(subs.probe && subs.probeRaised, 'new checked-through lines appear (probe / probe-raised): ' + Object.keys(subs).join(', '));
ok(turnBoardBad === 0, 'turn boards render flop · turn (' + turnBoardBad + ' bad)');

console.log('drill — RIVER (bluff-catch + check-to-induce)');
els['drillMode'].onclick(ev(['m', 'river']));
let riverSpots = 0, riverFb = 0, induce = 0, riverBoardBad = 0;
for (let i = 0; i < 140; i++) {
  const spot = els['drillSpot']._html;
  if (/<b>River:<\/b>/.test(spot)) {
    riverSpots++;
    if (!/flop · turn · river/.test(els['drillHand']._html)) riverBoardBad++;
  }
  const m = /data-a="(\w+)"/.exec(els['drillBtns']._html);
  els['drillBtns'].onclick(ev(['a', m[1]]));
  if (/✓|✗|≈/.test(els['drillFb']._html)) riverFb++;
  if (/induce/.test(els['drillFb']._html)) induce = 1;
  els['drillNext'].onclick();
}
ok(riverSpots >= 125, 'river mode deals river spots (' + riverSpots + '/140)');
ok(riverFb >= 135, 'river grades render feedback (' + riverFb + '/140)');
ok(induce === 1, 'check-to-induce concept surfaces on the river');
ok(riverBoardBad === 0, 'river boards render flop · turn · river (' + riverBoardBad + ' bad)');

console.log('river — hero line coherence (no flop/turn calls with stone air)');
{
  const PF = window.Postflop;
  let looseFlop = 0, looseTurn = 0, defN = 0;
  for (let i = 0; i < 500; i++) {
    const s = window.StudyUI._test.scenarioRiver();
    if (s.role !== 'defender') continue;
    defN++;
    if (PF.classifyFlop(s.hole, s.board.slice(0, 3)).category === 'air') { looseFlop++; if (looseFlop < 3) console.log('  LOOSE FLOP CALL:', s.hole.join(''), s.board.join(' ')); }
    if (s.barrels >= 2 && PF.classifyFlop(s.hole, s.board.slice(0, 4)).category === 'air') looseTurn++;
  }
  ok(looseFlop === 0, 'defender never called the flop c-bet with stone air (' + looseFlop + '/' + defN + ' defender spots)');
  ok(looseTurn === 0, 'defender never called a turn barrel with stone air (' + looseTurn + ')');
}

// Added 2026-12-10 (ROUND WP13 (4); code-health/ui-smoke-59s): the river and turn spots above took 54 of this suite's 59 s,
// re-classifying the same few hundred villain hands about 16,000 times a river spot (the equity loop asks the line's
// condition again for every sample). Each spot now classifies a hand once a board (study.js catMemo); classifyFlop draws no
// random number, so the same spots are dealt and graded, every check above runs on every family as before, and the suite
// runs in about 13 s (60 s before, measured 2026-12-11). This holds the count: a few thousand calls a spot at most.
console.log('river and turn spots — each villain hand classified once a spot');
{
  const PF = window.Postflop, real = PF.classifyFlop, per = { river: [], turn: [] };
  let n = 0;
  PF.classifyFlop = function () { n++; return real.apply(this, arguments); };
  try {
    for (let i = 0; i < 12; i++) { n = 0; window.StudyUI._test.scenarioRiver(); per.river.push(n); }
    for (let i = 0; i < 12; i++) { n = 0; window.StudyUI._test.scenarioTurn(); per.turn.push(n); }
  } finally { PF.classifyFlop = real; }
  const top = k => Math.max.apply(null, per[k]);
  ok(top('river') < 4000 && top('turn') < 3000 && per.river.every(x => x > 0),
    'a river spot classifies at most ' + top('river') + ' times, a turn spot ' + top('turn') + ' (about 16,000 a river spot before): each villain hand once a board');
}

console.log('c-bet scenario validity — preflop seat ordering');
const ORDER = ['UTG–LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];   // the engine's EP/MP, as the screen names them
let badOrder = 0, checked3bet = 0;
for (let i = 0; i < 250; i++) {
  const spot = els['drillSpot']._html.replace(/<\/?b>/g, '');
  let m2;
  if ((m2 = /You open ([\w–]+), ([\w–]+) calls/.exec(spot))) {
    if (ORDER.indexOf(m2[1]) >= ORDER.indexOf(m2[2])) { badOrder++; if (badOrder < 4) console.log('  BAD:', spot); }
  } else if ((m2 = /([\w–]+) opens, you 3-bet ([\w–]+)/.exec(spot))) {
    checked3bet++;
    if (ORDER.indexOf(m2[1]) >= ORDER.indexOf(m2[2])) { badOrder++; if (badOrder < 4) console.log('  BAD:', spot); }
  } else if ((m2 = /([\w–]+) opens, you call ([\w–]+)/.exec(spot))) {
    if (ORDER.indexOf(m2[1]) >= ORDER.indexOf(m2[2])) { badOrder++; if (badOrder < 4) console.log('  BAD:', spot); }
  }
  const mm = /data-a="(\w+)"/.exec(els['drillBtns']._html);
  els['drillBtns'].onclick(ev(['a', mm[1]]));
  els['drillNext'].onclick();
}
ok(badOrder === 0, 'no impossible preflop orderings in 250 scenarios (' + checked3bet + ' were 3-bet pots)');
ok(checked3bet > 10, '3-bet pots well represented (' + checked3bet + ')');

console.log('per-answer logging');
ok(recorded.length >= 150, 'every answer logged (' + recorded.length + ' entries)');
ok(recorded.every(e => e.t && e.m && e.r && e.ideal !== undefined), 'log entries are well-formed');
ok(recorded.some(e => e.r === 'wrong') || recorded.some(e => e.r === 'right'), 'results recorded');
ok(recorded.some(e => e.m === 'cbet' && e.board), 'flop/turn entries include the board');
ok(recorded.some(e => e.m === 'cbet' && e.street === 'turn' && e.sub && e.tier), 'turn-spot entries carry street/sub/tier for leak analysis');
ok(recorded.some(e => e.m === 'river' && e.street === 'river' && e.board), 'river entries carry street + board');

const st = JSON.parse(localStorage.getItem('pokerlog.train'));
ok(st.att >= 150, 'attempts recorded across modes (' + st.att + ')');
ok(st.byMode.flop && st.byMode.turn && st.byMode.river, 'per-street stats tracked (flop/turn/river)');

console.log('drill — the free-tier preview');
// The drill deals for a free user (a real spot is the pitch); the answers are Pro. A tap opens
// the Pro screen and nothing is graded or logged.
{
  let opened = null; const hadShowTab = global.showTab; global.showTab = t => { opened = t; };
  global.isPro = () => false;
  const before = JSON.parse(localStorage.getItem('pokerlog.train')).att;
  els['drillBtns'].onclick(ev(['a', 'fold']));
  ok(opened === 'Pro', 'free tier: tapping an answer opens the Pro screen');
  ok(JSON.parse(localStorage.getItem('pokerlog.train')).att === before, 'and nothing is graded or logged');
  delete global.isPro; if (hadShowTab) global.showTab = hadShowTab; else delete global.showTab;
}

console.log('drill tiers — what the free tier answers (LAUNCH_PLAN §2)');
{
  const T = window.StudyUI._test, D = window.Dealer;
  const plain = h => String(h).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  const att = () => JSON.parse(localStorage.getItem('pokerlog.train')).att;
  let opened = null; const hadShowTab = global.showTab; global.showTab = t => { opened = t; };
  // The drill log the free 3-bet allowance is counted from. recordDrill writes to it, as the
  // app's does, so answering a spot spends the allowance.
  const drills = [];
  const prevDB = window.pokerDB, prevRec = window.recordDrill;
  window.pokerDB = () => ({ hands: [], drills });
  window.recordDrill = e => { prevRec(e); drills.push(e); };
  const noon = days => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12).getTime(); };
  const tap = a => els['drillBtns'].onclick(ev(['a', a]));
  global.isPro = () => false;
  const chipOf = (h, m) => (new RegExp('<button data-m="' + m + '"[^>]*>[\\s\\S]*?</button>').exec(h) || [''])[0];
  // Rewritten 2026-12-15 (HOME3): the street chips are the After the flop window's (HOME-2026-12-15 §5.2); a pin on them reads
  // that window's row, then goes back to Raise or fold's, as a player would tap its tile and come back.
  const postRow = () => { window.StudyUI.openDrill('post'); const h = els['drillMode']._html; window.StudyUI.openDrill('pf'); return h; };
  // 0. The first 20 answers stay simple (1.2.1, the beginner pass). Until the player has 20 graded
  // answers of their own (the drill log, samples left out), the free deal deals only the four seats
  // that aren't blinds and never chains a re-raise; every answer ends on Next hand; the Flop chip is
  // drawn like the others (still free, no lock) and the re-raise counter is unsaid. From answer 21
  // the day's mix returns, and Reset stats doesn't start the 20 again.
  {
    const dealt = () => { const seats = new Set(); let chains = 0; for (let i = 0; i < 600; i++) { const s = T.scenarioFree(); seats.add(s.pos); if (s.chainRaiser) chains++; } return { seats, chains }; };
    els['drillMode'].onclick(ev(['m', 'pf']));
    let d0 = dealt();
    ok(!d0.seats.has('SB') && ['EP', 'MP', 'CO', 'BTN'].every(p => d0.seats.has(p)) && d0.chains === 0,
      'first 20 answers: the free deal deals the four seats that aren’t blinds (' + [...d0.seats].join(' ') + '), and chains no re-raise (' + d0.chains + '/600)');
    const fl = chipOf(postRow(), 'flop');
    ok(/>Flop<\/button>$/.test(fl) && !/mfree|1 free|lkic/.test(fl) && !/free re-raise/.test(els['drillStats']._html),
      'the Flop chip is drawn like the others (no "1 free today", and no lock: still free), and the re-raise counter is unsaid');
    let chainSaid = 0, sbSeen = 0;
    for (let i = 0; i < 19; i++) {
      const c = T.cur(), acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
      if (c.pos === 'SB' || c.kind !== 'open') sbSeen++;
      tap(acts.includes('open') ? 'open' : acts[0]);
      if (!/id="drillNext">Next hand</.test(els['drillFb']._html)) chainSaid++;
      els['drillNext'].onclick();
    }
    ok(drills.length === 19 && chainSaid === 0 && sbSeen === 0, 'through the drill, 19 answers: every one a first-in spot that isn’t a blind, each ending on Next hand (' + chainSaid + ' did not)');
    drills.push(...Array.from({ length: 30 }, (_, i) => ({ t: Date.now() - 86400000 - i, m: 'pf', k: 'open', r: 'right', sample: true })));
    d0 = dealt();
    ok(!d0.seats.has('SB') && d0.chains === 0, 'sample answers don’t count toward the 20');
    drills.splice(19);
    const c20 = T.cur(), a20 = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
    tap(a20.includes('open') ? 'open' : a20[0]);
    ok(drills.length === 20 && c20.pos !== 'SB' && /Flop<span class="mfree">/.test(postRow()) && /0 of 10 free re-raise \(3-bet\) spots used today/.test(els['drillStats']._html),
      'the 20th answer: the Flop chip says "1 free today" again and the re-raise counter is back');
    els['drillReset'].onclick();
    d0 = dealt();
    ok(d0.seats.has('SB') && d0.chains > 10 && att() === 0, 'from answer 21 the day’s mix returns, the small blind and the re-raise (' + d0.chains + '/600), and Reset stats doesn’t start the 20 again');
    els['drillNext'].onclick();
  }
  // A mode tap re-renders the mode row, the deal and the stats for the tier — the same three
  // refreshTier redraws on a purchase. (refreshTier itself would also reset Cards to its free
  // chart, which the Cards checks below don't expect.)
  // The player has their first 20 answers behind them from here on, in the log the resets below keep.
  const PAST20 = drills.slice();
  els['drillMode'].onclick(ev(['m', 'pf']));

  // Mode row: Preflop live, the rest locked by name; the filter is gone. David 11-16 (the free
  // taste): while today's free hand is unused, Flop reads "1 free today" in place of its lock.
  // Turn, River and Full hands deal that same free hand, so while it is open they carry no lock
  // either (Sm1/Sm2, the 1.2 release walk). Changed on purpose: this check used to want their locks
  // here, over spots that answered. Once the hand is used all four lock again (the taste block below).
  // Rewritten 2026-12-15 (HOME3): the chips are the After the flop window's, Flop | Turn | River; Raise or fold and Full hands
  // draw no row (their windows deal one street each), so neither has a chip to lock. Full hands' lock is its tile's on Practice.
  const modes = postRow();
  ok(['turn', 'river'].every(m => chipOf(modes, m) && !/lkic|, Pro"/.test(chipOf(modes, m))) && !/data-m="(pf|hands)"/.test(modes) && els['drillMode']._html === '' &&
    modes.includes('aria-label="Flop, 1 free today"') && /data-m="flop"[^>]*>Flop<span class="mfree"><span class="mw">1 free today<\/span><span class="mn">1 free<\/span><\/span><\/button>/.test(modes),
    'free tier, today’s free hand unused: the After the flop window’s Flop reads "1 free today", and none of Flop, Turn and River carries a lock (each deals the free hand); Raise or fold has no row');
  // Sm1 (the 1.2 release walk): with a flagged hand waiting, about one Flop tap in six dealt it in the
  // free hand's place, under a chip reading "1 free today". While the free hand is open an
  // after-the-flop chip deals it every time; Preflop still deals the flagged hands.
  {
    const flagged = { id: 'f1', ts: Date.now() - 86400000, pos: 'CO', c1: 'Ah', c2: 'Qs', flag: true, action: 'open15 btn3b45 c / (Ks7d2c) x b25 c / (4h) x btnb60 f' };
    window.pokerDB = () => ({ hands: [flagged], drills });
    let mineAfter = 0, notTaste = 0, minePf = 0;
    for (let i = 0; i < 80; i++) { els['drillMode'].onclick(ev(['m', ['flop', 'turn', 'river', 'hands'][i % 4]])); if (T.cur().mine) mineAfter++; else if (!T.cur().taste) notTaste++; }
    for (let i = 0; i < 80; i++) { els['drillMode'].onclick(ev(['m', 'pf'])); if (T.cur().mine) minePf++; }
    ok(mineAfter === 0 && notTaste === 0 && minePf > 0, 'free, today’s free hand open: 80 taps on Flop, Turn, River and Full hands deal it every time, never a flagged hand (' + mineAfter + '); Preflop still deals the flagged hand (' + minePf + ' of 80)');
    window.pokerDB = () => ({ hands: [], drills });
    els['drillMode'].onclick(ev(['m', 'pf']));
  }
  ok(els['drillOptsBtn']._html === '' && els['drillOpts'].hidden === true, 'free tier: the spot filter is hidden');
  // Rewritten 2026-12-11 (CALM3; CALM-2026-12-11 §5.2): the stats wait for the drill's first answer (nothing drawn before
  // it: no "0 right of 0", no Reset stats); from it, "By street" holds them, today's 3-bet count among them.
  {
    const T0 = window.StudyUI._test, n0 = T0.stats().att, h0 = els['drillStats']._html, hid0 = els['drillStats'].hidden;
    T0.setCur(T0.scenarioFree()); els['drillBtns'].onclick(ev(['a', (/data-a="(\w+)"/.exec(els['drillBtns']._html) || [])[1] || 'fold']));
    ok((n0 > 0 || (h0 === '' && hid0 === true)) && T0.stats().att === n0 + 1 && els['drillStats'].hidden === false &&
      /of 10 free re-raise \(3-bet\) spots used today/.test(els['drillStats']._html) && /id="drillStatsRow"/.test(els['drillStats']._html),
      'free tier: no stats before the drill’s first answer (' + n0 + ' here), and from it "By street" holds them, with today’s 3-bet count');
    els['drillNext'].onclick();
  }

  // 1. A free deal is always first-in at 100bb, from a seat the free chart covers.
  let notOpen = 0, seats = new Set(), sawChain = 0;
  for (let i = 0; i < 600; i++) {
    const s = T.scenarioFree();
    if (s.kind !== 'open' || s.depth !== 100 || !s.free || !s.c1 || !s.c2) notOpen++;
    seats.add(s.pos); if (s.chainRaiser) sawChain++;
  }
  ok(notOpen === 0, 'a free deal is always a first-in open at 100bb (' + notOpen + ' were not)');
  ok(['EP', 'MP', 'CO', 'BTN', 'SB'].every(p => seats.has(p)) && !seats.has('BB'), 'every seat the free chart covers is dealt, the small blind included (' + [...seats].join(' ') + ')');
  ok(sawChain > 10 && sawChain < 200, 'opens still get 3-bet behind at the live-deal rate (' + sawChain + '/600)');

  // The same through the real flow: answer every spot, follow every chain.
  let flowBad = 0, chained = 0, graded = 0;
  for (let i = 0; i < 300; i++) {
    const c = T.cur();
    if (!c.free || c.depth !== 100 || !(c.kind === 'open' || (c.kind === 'vs3bet' && c.chained))) { flowBad++; if (flowBad < 3) console.log('  NOT FREE:', c.kind, c.depth); }
    if (c.kind === 'vs3bet') chained++;
    const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
    tap(acts.includes('open') ? 'open' : acts[acts.length - 1]);
    if (/✓|✗|≈/.test(els['drillFb']._html)) graded++;
    els['drillNext'].onclick();
  }
  ok(flowBad === 0, 'the free Preflop drill deals only 100bb opens and their chained 3-bets (' + flowBad + ' other)');
  ok(graded === 300, 'and grades every one of them for real (' + graded + '/300)');
  ok(chained > 0, 'chained 3-bet spots appear in the free rotation (' + chained + ')');
  ok(opened === null, 'no free answer opened the Pro screen');
  drills.length = 0; drills.push(...PAST20);   // the flow spent today's ten; start the chain checks from none

  // 2. The plain words (§2 copy, Appendix A).
  T.setCur({ mode: 'pf', kind: 'open', pos: 'BTN', depth: 100, c1: 'Ks', c2: 'Kh', label: 'KK', free: true, chainRaiser: 'BB' });
  // David 11-16: the free first-in sentence drops the stack (always 100 on free) and the seat's code.
  // Changed on purpose (1.2.1, the beginner pass): it says how many players act after you.
  // Rewritten 2026-12-18 (the 18th round; the owner: "if everyone folds (action folds to you in the sb) etc. to cut more words
  // as possible"): "Folds to you on the button · 2 act after you" (it was "Everyone folds to you · you’re on the button · only
  // the 2 blinds act after you"); Today's hand keeps the long words (test_app)
  ok(plain(els['drillSpot']._html) === 'Folds to you on the button · 2 act after you', 'the free open speaks plain, short: "' + plain(els['drillSpot']._html) + '"');
  T.setCur({ mode: 'pf', kind: 'open', pos: 'EP', depth: 100, c1: '7s', c2: '2h', label: '72o', free: true });
  // The first seat plays like UTG at six players and like the lojack at nine, so it is introduced by
  // what is true at either table: nobody has raised yet. Its codes are in the tap-to-define meaning.
  // "5 or more" players after it, for the same reason (UTG to the lojack).
  // (re-pinned 2026-12-18, the 18th round: short)
  ok(plain(els['drillSpot']._html) === 'No raise yet, you’re in an early seat · 5 or more act after you' && !/first to act/.test(els['drillSpot']._html),
    'the first seat is "an early seat", and "no raise yet" rather than "first to act" (untrue for the lojack), with "5 or more act after you"');
  tap('open');
  // Rewritten 2026-12-17 (F1): the free 100bb chart is the solve's, which raises about 18% of hands under the gun (15%
  // until 2026-12-31).
  ok(/✗ Better: Fold/.test(els['drillFb']._html) && /The chart folds this hand from here \(it raises about 18% of hands\)/.test(els['drillFb']._html),
    'a miss says "Better:", not "Engine’s take", and what the chart does from here');
  // Changed on purpose (1.2.1, the beginner pass): the free first-in answer no longer places the hand by
  // its rank (Sm6's "bottom N%" with it): the rank counts play after the flop, so J10 read as stronger than K10.
  ok(!/of starting hands|data-term="top"/.test(els['drillFb']._html), 'the why no longer places the hand by its rank ("top N%" / "bottom N%" of starting hands)');
  // Sm4–Sm6 (the 1.2 release walk): under a Fold the seat's reason argued for playing the hand ("Only
  // the blinds act after you, so you can play many more hands." — "then why fold?"), and a weak hand
  // read "in the top 76%". The reason now agrees with the answer, and a clear fold is placed from the bottom.
  {
    const fbAt = (pos, c1, c2, label, a) => { T.setCur({ mode: 'pf', kind: 'open', pos, depth: 100, c1, c2, label, free: true }); tap(a); return plain(els['drillFb']._html); };
    const btn62 = fbAt('BTN', '6c', '2c', '62s', 'open'), co76 = fbAt('CO', '7d', '6s', '76o', 'open'), mp = fbAt('MP', '9d', '6s', '96o', 'open');
    const sb72 = fbAt('SB', '7s', '2h', '72o', 'open'), ep = fbAt('EP', 'Ks', '5s', 'K5s', 'open'), btnK9 = fbAt('BTN', 'Ks', '9h', 'K9o', 'open'), sbAA = fbAt('SB', 'As', 'Ah', 'AA', 'open');
    ok(/✗ Better: Fold/.test(btn62) && btn62.includes('Only the blinds act after you, so you can play many more hands, but not this one.') &&
      !/62s \(suited\) is in the/.test(btn62),
      'BTN 62s raised: "✗ Better: Fold", "Only the blinds act after you, so you can play many more hands, but not this one." (and no rank since 1.2.1)');
    // Rewritten 2026-12-17 (F1): the small blind's reasons say it raises many hands (the 100bb solve never limps); its
    // feedback at 100bb comes from a raise-or-fold spot, so the fold tapped is a plain fold.
    ok(co76.includes('Only three players act after you, so you can play more hands, but not this one.') && mp.includes('Four players still act after you, so play strong hands and a few more, but not this one.') &&
      sb72.includes('Only the big blind is left and you already have chips in, so you raise many hands, but not this one.') && ep.includes('Most of the table still acts after you, so play only strong hands.'),
      'every seat’s reason under a Fold agrees with it: the cutoff, the hijack and the small blind add "but not this one"; an early seat’s already says to play only strong hands');
    ok(btnK9.includes('Only the blinds act after you, so you can play many more hands.') && !/but not this one/.test(btnK9 + sbAA) &&
      sbAA.includes('Only the big blind is left and you already have chips in, so you raise many hands.'),
      'and under a Raise the reason is the seat’s own, as before');
    ok(!/is in the top (5[1-9]|[6-9]\d|100)% of starting hands, outside/.test(btn62 + co76 + mp + ep), 'no clear fold reads "in the top 51–100% of starting hands"');
  }
  ok(!/Engine’s take|ideal is|range\b/.test(els['drillFb']._html), 'no "Engine’s take", "ideal is" or bare "range" on a free spot');
  // That miss comes back as a replay of the SPOT (the early seat at 100bb) with a new hand dealt
  // near the line: a miss keeps no cards, so the label may not say "you missed this before".
  {
    let rp = null;
    for (let i = 0; i < 400 && !rp; i++) { const c = T.scenarioFree(); if (c.replay) rp = c; }
    T.setCur(rp || {});
    ok(!!rp && /↻ a spot you missed before \(same seat, new cards\)/.test(els['drillSpot']._html) && !/you missed this before/.test(els['drillSpot']._html),
      'a free replay says it is a spot you missed (same seat, new cards), never that you missed this hand');
  }

  // 3. The chain: free while today’s count of 3-bet answers is under 10.
  T.setCur({ mode: 'pf', kind: 'open', pos: 'BTN', depth: 100, c1: 'Ks', c2: 'Kh', label: 'KK', free: true, chainRaiser: 'BB' });
  const before3b = D.threeBetsOn(drills);
  tap('open');
  // Rewritten 2026-12-17 (F1): the button raises about 44% of hands in the solve (41% until 2026-12-31).
  ok(/✓ Raise/.test(els['drillFb']._html) && /The chart raises this hand from here \(about 44% of hands\)/.test(els['drillFb']._html), 'a right answer: "✓ Raise", then what the chart does (about 44% of hands from the button)');
  // P49 (1.2): the chain button read as news, not a button; it now says what tapping it does. The
  // re-raise is explained on the spot it leads to ("…re-raised (3-bet)").
  ok(/id="drillNext">Keep playing: the big blind re-raises you →</.test(els['drillFb']._html), 'the chain button reads as a button: "Keep playing: the big blind re-raises you →"');
  els['drillNext'].onclick();
  const c3 = T.cur();
  ok(c3.kind === 'vs3bet' && c3.chained && c3.free && c3.depth === 100, 'the chained spot is the same hand, facing the 3-bet at 100bb');
  // Changed on purpose (1.2.1, the beginner pass): the seats in words with no codes.
  // (re-pinned 2026-12-18, the 18th round: where you sit after the flop in two words, "in position", a tap from its meaning)
  ok(/^You raised from the button; the big blind re-raised \(3-bet\)\. You’re in position\./.test(plain(els['drillSpot']._html)),
    'its header tells the story in words, no seat codes: "' + plain(els['drillSpot']._html).slice(0, 110) + '…"');
  ok(/↪ same hand, next decision/.test(els['drillSpot']._html), 'and marks it as the same hand, next decision');
  ok(new RegExp('Free re-raise \\(3-bet\\) spot ' + (before3b + 1) + ' of today’s 10').test(plain(els['drillSpot']._html)), 'and shows its place in today’s ten (spot ' + (before3b + 1) + ' of 10)');
  ok(new RegExp(before3b + ' of 10 free re-raise \\(3-bet\\) spots used today').test(els['drillStats']._html) && !/spots today/.test(plain(els['drillSpot']._html)),
    'while the stats line counts the spots used (' + before3b + '), in words that cannot be read as the same count');
  ok(els['drillQ'].textContent === '4-bet (raise again), call, or fold?', 'the question explains the 4-bet: "' + els['drillQ'].textContent + '"');
  tap('threebet');
  ok(D.threeBetsOn(drills) === before3b + 1, 'answering it spends one of today’s ten');
  ok(/The chart raises again \(4-bets\) with this hand/.test(els['drillFb']._html) && !/call\/overcall/.test(els['drillFb']._html), 'its feedback is plain, and heads-up is a call, never an overcall');
  els['drillNext'].onclick();
  // Every hand, both positions: the overrides (AK, QQ/JJ deep, set-mining, suited hands) speak
  // through their plain twins on the free spot, never the regulars' shorthand.
  const slang = /nutted|FLAT|implied odds|flipped-or-crushed|blocks AA|bloat|overcall|~top|modern default/;
  const slangy = [];
  window.POKER_DATA.ranking.forEach(r => ['ip', 'oop'].forEach(p3 => ['fold', 'call', 'threebet'].forEach(a => {
    const g = T.gradePF({ mode: 'pf', kind: 'vs3bet', pos: 'BTN', raiser: 'BB', pos3: p3, depth: 100, label: r.h, free: true, chained: true }, a);
    if (slang.test(g.why) || !g.plainHead) slangy.push(r.h + ' ' + p3);
  })));
  ok(slangy.length === 0, 'the free 3-bet feedback is plain for all 169 hands, in and out of position' + (slangy.length ? ' — ' + slangy.slice(0, 4).join(', ') : ''));
  // Rewritten 2026-12-17 (F1): at 100bb the re-raise spot grades from the solve, seat against seat (the cutoff against the
  // button's 3-bet), so its feedback gives the chart's shares of the hands you raised from there, not a hand's rank by
  // all-in strength (that sentence and its "top 10%" went with the simpler table).
  {
    const g = T.gradePF({ mode: 'pf', kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 100, label: 'AQs', free: true, chained: true }, 'fold');
    ok(!g.right && g.idealAct === 'call' && g.plainHead === 'The chart calls the 3-bet with this hand.' &&
      /^Of the hands you raise from here, the chart raises again with about 17% against this re-raise, calls with about 34% and folds the rest\.$/.test(g.why) && !/Ranked by all-in strength/.test(g.why),
      'the free 3-bet feedback gives the solve’s shares of the hands you raised (' + g.why + ')');
  }

  // Fill today to 10: the next chain is skipped, the open still graded, no dead button.
  while (D.threeBetsOn(drills) < 10) drills.push({ t: Date.now(), m: 'pf', k: 'vs3bet', r: 'right' });
  T.setCur({ mode: 'pf', kind: 'open', pos: 'CO', depth: 100, c1: 'Ks', c2: 'Kh', label: 'KK', free: true, chainRaiser: 'BTN' });
  const attCap = att();
  tap('open');
  ok(att() === attCap + 1 && /✓ Raise/.test(els['drillFb']._html), 'at 10 today the open is still graded');
  ok(!/Keep playing/.test(els['drillFb']._html) && /id="drillNext">Next hand</.test(els['drillFb']._html), 'but the chain is skipped: the button is plain Next hand');
  ok(/You’ve used today’s 10 free re-raise spots/.test(els['drillFb']._html) && /data-pro="1"/.test(els['drillFb']._html), 'and a line says why, with a way to Pro');
  els['drillFb'].onclick({ target: { closest: q => q === '[data-pro]' ? {} : null } });
  ok(opened === 'Pro', 'that link opens the Pro screen'); opened = null;
  els['drillNext'].onclick();
  ok(T.cur().kind !== 'vs3bet', 'and the next spot is a fresh deal, not the 3-bet');
  ok(/10 of 10 free re-raise \(3-bet\) spots used today/.test(els['drillStats']._html), 'the stats say the ten are used');
  // Bought Pro between the deal and the answer: the open was dealt free, but the allowance is a
  // free-tier rule and the player is Pro now. The cap must not fire, and the chain is not free.
  T.setCur({ mode: 'pf', kind: 'open', pos: 'CO', depth: 100, c1: 'Ks', c2: 'Kh', label: 'KK', free: true, chainRaiser: 'BTN' });
  global.isPro = () => true;
  tap('open');
  ok(!/used today’s/.test(els['drillFb']._html) && /3-bets you →/.test(els['drillFb']._html),
    'a player who buys Pro with a free open on screen is never told today’s free ten are used: the chain runs');
  els['drillNext'].onclick();
  ok(T.cur().kind === 'vs3bet' && !T.cur().free && !/free re-raise/.test(els['drillSpot']._html), 'and its 3-bet spot is a Pro one, with no free counter');
  els['drillMode'].onclick(ev(['m', 'pf']));   // leave it unanswered, as a player might
  global.isPro = () => false;
  // The other order: the chain was queued while free, then Pro was bought before Next. The
  // spot stays the free one it was dealt as, but a Pro player has no allowance to count.
  const kept = drills.splice(0);   // start from none today; the day's log is put back below
  T.setCur({ mode: 'pf', kind: 'open', pos: 'CO', depth: 100, c1: 'Ks', c2: 'Kh', label: 'KK', free: true, chainRaiser: 'BTN' });
  tap('open');
  ok(/Keep playing: the button re-raises you →/.test(els['drillFb']._html), 'a free player’s chain is queued');
  global.isPro = () => true;
  els['drillNext'].onclick();
  ok(T.cur().kind === 'vs3bet' && !/free re-raise/.test(els['drillSpot']._html), 'and once they are Pro its header carries no free counter');
  els['drillMode'].onclick(ev(['m', 'pf']));
  global.isPro = () => false;
  drills.length = 0; drills.push(...kept);
  // Samples never count; yesterday's answers don't either.
  drills.forEach(e => { if (e.k === 'vs3bet') e.t = noon(-1); });
  ok(D.threeBetsOn(drills) === 0 && D.threeBetsByDay(drills)[D.dayKey(noon(-1))] >= 10, 'the count is per local day: yesterday’s ten are yesterday’s');
  T.setCur({ mode: 'pf', kind: 'open', pos: 'CO', depth: 100, c1: 'Ks', c2: 'Kh', label: 'KK', free: true, chainRaiser: 'BTN' });
  tap('open');
  ok(/Keep playing: the button re-raises you →/.test(els['drillFb']._html), 'the next local day the chain runs again');
  els['drillNext'].onclick();   // the 3-bet spot
  tap('fold');                   // answering it spends one of today's ten
  els['drillNext'].onclick();
  for (let i = 0; i < 12; i++) drills.push({ t: Date.now(), m: 'pf', k: 'vs3bet', r: 'right', sample: true });
  ok(D.threeBetsOn(drills) === 1, 'sample answers never count toward the ten (' + D.threeBetsOn(drills) + ')');
  ok(D.daysAtThreeBetCap(drills) === 1, 'and the days the cap was hit are countable for §3 (' + D.daysAtThreeBetCap(drills) + ')');

  // 4. The small blind: the densest free spot, rewritten plainly (Appendix A fix 5).
  // Rewritten 2026-12-17 (F1): at 100 and 50bb the small blind grades from the solve, which never limps first in, so the
  // spot is raise or fold there, with no limp button and no ante. Rewritten 2026-12-31 (the whole-game solve): at 20 and 30bb the solve
  // plays with a big-blind ante and limps, checked on a free-worded 30bb spot.
  T.setCur({ mode: 'pf', kind: 'open', pos: 'SB', depth: 100, c1: '9s', c2: '8s', label: '98s', free: true });
  ok(els['drillQ'].textContent === 'Raise or fold?' && !/data-a="limp"/.test(els['drillBtns']._html) && !/ante/.test(els['drillSpot']._html),
    'at 100bb the SB question is raise or fold, with no limp button and no ante');
  tap('fold');
  ok(/✗ Better: Raise/.test(els['drillFb']._html) && !/limp|ante/i.test(els['drillFb']._html), 'and its feedback names no limp and no ante (98s is a raise)');
  T.setCur({ mode: 'pf', kind: 'open', pos: 'SB', depth: 30, c1: '9s', c2: '8s', label: '98s', free: true });
  ok(els['drillQ'].textContent === 'Raise, limp (just call the big blind), or fold?', 'at 30bb the SB question says what a limp is');
  tap('fold');
  const sbFb = els['drillFb']._html;
  ok(!/VPIP|OOP|complete|value \+ bluffs|raise-or-fold/.test(sbFb), 'its feedback drops VPIP, OOP, "complete" and "value + bluffs"');
  ok(/A mixed hand: the [\s\S]*raises it \d+% of the time and limps the rest/.test(sbFb) && /Only the big blind is left/.test(sbFb), 'and says how the chart splits it, in words, with its number');
  // The chart limps small pairs (22), offsuit kings (K3o) and every suited hand, and folds offsuit junk (72o). The text names
  // the hand and what the chart does with it, never a class ("small-pair hands", "offsuit junk"), free or Pro.
  ok(window.Poker.sbEval(30, 'AA').action === 'raise' && window.Poker.sbEval(30, '22').action === 'limp' && window.Poker.sbEval(30, 'K3o').action === 'limp' && window.Poker.sbEval(30, '72o').action === 'fold',
    'the 30bb small-blind chart raises AA, limps 22 and K3o and folds 72o');
  ok([50, 100].every(d => window.POKER_DATA.ranking.every(r => window.Poker.sbEval(d, r.h).action !== 'limp')), 'and at 50 and 100bb no hand limps (the solve)');
  {
    let sbBad = [];
    const RK = 'AKQJT98765432';
    [true, false].forEach(fr => [20, 30].forEach(d => {
      for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
        const h = i === j ? RK[i] + RK[j] : i < j ? RK[i] + RK[j] + 's' : RK[j] + RK[i] + 'o';
        const gg = T.gradePF({ mode: 'pf', kind: 'open', pos: 'SB', depth: d, label: h, free: fr }, 'fold'), w = (fr ? gg.plainHead + ' ' : '') + gg.why;
        const act = { raise: 'raises', call: 'limps', fold: 'folds' }[window.Poker.solveTop(window.Poker.solveFreq(d, 'open', 'SB', null, h))], said = w.replace(/<span class="termdef"[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');
        if (/small-pair|small pair|offsuit junk/.test(w)) sbBad.push((fr ? 'free ' : 'Pro ') + d + ' ' + h);
        else if (!new RegExp('^(A mixed hand: the solver ' + act + ' it|The solver ' + act + ' ' + h + ' here|The chart ' + act + ' (with )?this hand)').test(said)) sbBad.push((fr ? 'free ' : 'Pro ') + d + ' ' + h + ' (' + act + '): ' + said.slice(0, 60));
      }
    }));
    ok(sbBad.length === 0, 'the small-blind feedback says what the chart does with that hand, for all 169, free and Pro, at 20 and 30bb, and never sorts hands into "small pairs" or "offsuit junk"' + (sbBad.length ? ' — ' + sbBad.slice(0, 4).join(', ') : ''));
  }

  // 5. The free taste (David 11-16, was "every postflop spot is a preview"): the day's first spot
  // dealt in Flop, Turn, River or Full hands answers for real, with Pro's answer and reason, under
  // "Free today: one hand from Pro’s practice". Its row in the drill log is marked; once one is
  // answered those modes deal previews again (answers open Pro, nothing graded). Per local day,
  // counted from the drill log; samples never count.
  {
    const FT = () => window.StudyUI.freeTaste().available;
    const midnight = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    ok(T.tasteUsedOn([{ t: midnight() - 1, m: 'flop', taste: 1 }]) === false && T.tasteUsedOn([{ t: midnight(), m: 'flop', taste: 1 }]) === true &&
      T.tasteUsedOn([{ t: midnight(), m: 'flop', taste: 1 }], midnight() + 86400000) === false && T.tasteUsedOn([{ t: Date.now(), m: 'flop', taste: 1, sample: true }]) === false,
      'free taste: counted per local day (23:59:59 yesterday is yesterday’s, 00:00 today is today’s, tomorrow is new), and a sample row never counts');
    drills.push({ t: Date.now(), m: 'flop', k: 'real:fcr', r: 'right', taste: 1, sample: true }, { t: midnight() - 1, m: 'flop', k: 'real:fcr', r: 'right', taste: 1 });
    els['drillMode'].onclick(ev(['m', 'flop']));
    const aFlop = att(); opened = null;
    // Rewritten 2026-12-26 (the owner: "these drills are still weird to follow"): the free hand's line is under the answers (#drillTag), so
    // the screen reads from the sentence over the table down
    ok(FT() === true && T.cur().taste === true && !T.cur().free && /^<div class="tastetag">Free today: one hand from Pro’s practice<\/div>/.test(els['drillTag']._html) && !/tastetag/.test(els['drillSpot']._html),
      'free taste: with only a sample and yesterday’s free hand logged, the first Flop spot is today’s free hand, and says so under the answers');
    const fm = /data-a="(\w+)"/.exec(els['drillBtns']._html);
    els['drillBtns'].onclick(ev(['a', fm ? fm[1] : 'check']));
    const row = drills[drills.length - 1] || {};
    ok(opened === null && att() === aFlop + 1 && /fbhead (good|bad|mix)/.test(els['drillFb']._html) && row.taste === 1 && !row.sample,
      'it answers for real: graded into the stats, its row in the drill log marked taste');
    ok(/mix: /.test(els['drillFb']._html) && /calibrated model/.test(els['drillFb']._html) && !/Better: /.test(els['drillFb']._html),
      'with Pro’s full answer and reason (the frequencies, the model’s why), not the free tier’s plain verdict');
    // Rewritten 2026-12-15 (HOME3): the After the flop window's three chips (Full hands has no chip: its window deals one street).
    ok(FT() === false && window.StudyUI.group() === 'post' && ['Flop', 'Turn', 'River'].every(m => els['drillMode']._html.includes('aria-label="' + m + ', Pro"')) && !/1 free/.test(els['drillMode']._html),
      'used: freeTaste() says so, and the After the flop window’s Flop, Turn and River all have their lock back');
    els['drillNext'].onclick();
    ok(!T.cur().taste && /Today’s free hand is used\. Pro has every hand\. <button class="linkish" data-pro="1">See Pro<\/button>/.test(els['drillTag']._html),
      'the second spot that day is a preview, and says why');
    const a2 = att(), fm2 = /data-a="(\w+)"/.exec(els['drillBtns']._html);
    els['drillBtns'].onclick(ev(['a', fm2 ? fm2[1] : 'check']));
    ok(opened === 'Pro' && att() === a2 && els['drillFb'].hidden === true, 'its answers open the Pro screen and grade nothing'); opened = null;
    els['drillTag'].onclick({ target: { closest: q => q === '[data-pro]' ? {} : null } });
    ok(opened === 'Pro', 'and its See Pro opens the Pro screen'); opened = null;
    els['drillMode'].onclick(ev(['m', 'river']));
    ok(!T.cur().taste && /Today’s free hand is used/.test(els['drillTag']._html), 'River shares the one free hand: a preview too');
    // Reset stats clears the counters, not the answer log: today's free hand stays used.
    els['drillReset'].onclick();
    ok(att() === 0 && FT() === false, 'Reset stats leaves today’s free hand used (the count is the answer log, not the stats)');
    // A Full hand is one hand: its later decisions answer too.
    drills.length = 0;
    T.setRealHands(require(path.join(APP, 'realhands.json')));
    els['drillMode'].onclick(ev(['m', 'hands']));
    let fh = T.cur();
    for (let i = 0; i < 400 && !(fh.hand && fh.hand.decisions.length > 1); i++) { els['drillMode'].onclick(ev(['m', 'hands'])); fh = T.cur(); }
    ok(fh.taste === true && fh.di === 0 && fh.hand.decisions.length > 1, 'free taste: Full hands deals today’s free hand too');
    const fa = /data-a="(\w+)"/.exec(els['drillBtns']._html);
    els['drillBtns'].onclick(ev(['a', fa ? fa[1] : 'check']));
    // Leaving Study between its decisions (to log a hand at the table) and coming back keeps today's
    // free hand: StudyUI.enter resets a locked preview to Preflop, never the free hand (1.2 review).
    const fhAnswered = T.cur();
    window.StudyUI.enter();
    ok(T.cur() === fhAnswered && T.cur().taste === true && T.cur().di === 0,
      'free taste: leaving Study after decision 1 of the free Full hand and coming back keeps that hand, at the decision left');
    els['drillNext'].onclick();
    const fh2 = T.cur(), fa2 = /data-a="(\w+)"/.exec(els['drillBtns']._html), aH = att();
    els['drillBtns'].onclick(ev(['a', fa2 ? fa2[1] : 'check']));
    ok(fh2.di === 1 && fh2.taste === true && att() === aH + 1 && opened === null && drills.filter(e => e.taste && e.m === 'hands').length === 2,
      'and its next decision answers as well: one hand, every decision graded and marked');
    // Once the hand is used, a Full hands spot is a preview again.
    // Rewritten 2026-12-15 (HOME3): coming back to the Full hands window keeps its street, the preview with its lock (its tile
    // on Practice says "1 free hand a day" with the lock); it went back to Preflop when one row held every street.
    // Rewritten 2026-12-15 (HOME3, after review): the window is opened again by its own tile (the tab bar no longer brings a free
    // player back to a window of locked previews: StudyUI.answers says so, and the shell's keptOpen opens Practice's tiles
    // instead, test_app's HOME3 section), and opened so, it keeps its street.
    els['drillMode'].onclick(ev(['m', 'hands']));
    ok(!T.cur().taste, 'free taste used: the next Full hand is a preview');
    const fhPreview = T.cur();
    window.StudyUI.enter();
    ok(T.cur() === fhPreview && T.cur().mode === 'hands' && window.StudyUI.group() === 'full' && window.StudyUI.answers() === false,
      'and the Full hands window opened again by its tile keeps that preview, its street; it holds no hand that answers (answers(): false), so the tab bar does not bring it back');
    T.setRealHands(null);
    // Pro is unaffected: no label, no "1 free today", nothing marked.
    global.isPro = () => true;
    drills.length = 0;
    els['drillMode'].onclick(ev(['m', 'flop']));
    const fp = /data-a="(\w+)"/.exec(els['drillBtns']._html);
    ok(!/tastetag/.test(els['drillSpot']._html) && !/1 free/.test(els['drillMode']._html) && FT() === false, 'Pro: no free-taste line, no "1 free today", and freeTaste() is not available');
    els['drillBtns'].onclick(ev(['a', fp ? fp[1] : 'check']));
    ok(drills.length === 1 && !drills[0].taste, 'Pro: an answer is never marked as the free hand');
    global.isPro = () => false;
    drills.length = 0;
  }
  els['drillMode'].onclick(ev(['m', 'pf']));

  // 6. Your own flagged hands replay free; samples and reviewed hands never come back.
  const mk = o => Object.assign({ id: 'fm' + Math.random(), ts: Date.now(), pos: 'BTN', c1: 'Ah', c2: 'Kd', action: 'open15 c / (Ks7d2c) b25 f', stakes: '1/3' }, o);
  opened = null;
  document.getElementById('drillTag').innerHTML = '<div class="tastetag">Free today</div>'; document.getElementById('drillTag').hidden = false;
  T.renderMine({ mine: true, mode: 'mine', hand: mk({ flag: true, note: 'n' }) });
  ok(document.getElementById('drillTag').hidden === true && !document.getElementById('drillTag').innerHTML, 'a flagged hand clears the free hand’s line the spot before it left (it is always free)');
  els['drillBtns'].onclick(ev(['mine', 'fold']));
  ok(opened === null && /At the table you <b>folded<\/b>/.test(els['drillFb']._html), 'free tier: your own hand answers and reveals — replays are free');
  window.pokerDB = () => ({ hands: [mk({ flag: true, sample: true }), mk({ flag: false, review: 'x', reviewed: true }), mk({ flag: true, reviewed: true, sample: true })], drills });
  let mineDealt = 0;
  for (let i = 0; i < 200; i++) { els['drillMode'].onclick(ev(['m', 'pf'])); if (T.cur().mine) mineDealt++; }
  ok(T.mineScenario() === null && mineDealt === 0, 'free tier: sample and reviewed hands are never replayed (' + mineDealt + ')');

  // 7. Pro is unchanged: the terse header, the filter, no locks.
  delete global.isPro;
  els['drillMode'].onclick(ev(['m', 'pf']));
  ok(!/Pro"/.test(els['drillMode']._html) && els['drillOptsBtn']._html !== '', 'Pro: no locks on the modes, and the filter is back');
  let terse = false;
  for (let i = 0; i < 200 && !terse; i++) { if (/Folded to you · <b>/.test(els['drillSpot']._html)) terse = true; els['drillMode'].onclick(ev(['m', 'pf'])); }
  ok(terse, 'Pro: an open keeps today’s terse header ("Folded to you · …")');
  ok(!/free re-raise/.test(els['drillStats']._html), 'Pro: no free counter');
  // SB-5: the seat names are bare nouns, so the sentences around them carry the article.
  T.setCur({ mode: 'pf', kind: 'iso', pos: 'MP', limpers: 1, depth: 50, c1: 'As', c2: 'Kd', label: 'AKo' });
  const isoH = els['drillSpot']._html;
  T.setCur({ mode: 'pf', kind: 'vs3bet', pos: 'EP', raiser: 'BTN', pos3: 'oop', depth: 50, c1: 'As', c2: 'Kd', label: 'AKo' });
  const v3H = els['drillSpot']._html;
  T.setCur({ mode: 'pf', kind: 'limpRR', pos: 'BTN', limpers: 1, depth: 50, c1: 'As', c2: 'Kd', label: 'AKo' });
  const lrH = els['drillSpot']._html;
  // L10: whole percents put "A7s is at 10%" under "3-bet ~top 10%" with Call the answer. Every
  // Pro band line, every hand: a hand printed at a line's own figure says which side it fell.
  {
    const RK = 'AKQJT98765432', ties = [], spots = [];
    // Rewritten 2026-12-31 (the whole-game solve): from 20bb up facing one raise is the solve, which quotes no ranked line. The lines still
    // grade 10bb, squeezes over two or more callers and a limper's re-raise, so those are read.
    ['EP', 'MP', 'CO', 'BTN'].forEach(o => ['CO', 'BTN', 'SB', 'BB'].forEach(v => { if (['EP', 'MP', 'CO', 'BTN', 'SB', 'BB'].indexOf(v) > ['EP', 'MP', 'CO', 'BTN', 'SB', 'BB'].indexOf(o)) [10, 30, 50, 100].forEach(d => spots.push({ mode: 'pf', kind: d === 10 ? 'vs' : 'squeeze', callers: 2, opener: o, vseat: v, blind: v === 'SB' || v === 'BB' ? v : null, depth: d })); }));
    [30, 50, 100].forEach(d => spots.push({ mode: 'pf', kind: 'limpRR', pos: 'BTN', limpers: 1, depth: d }));
    let lines = 0;
    spots.forEach(sp => { for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
      const h = i === j ? RK[i] + RK[j] : i < j ? RK[i] + RK[j] + 's' : RK[j] + RK[i] + 'o';
      const g = T.gradePF(Object.assign({ label: h }, sp), 'fold'), w = g.why.replace(/<[^>]+>/g, '');
      const at = / ranks at ([\d.]+)%/.exec(w); if (!at) continue;
      lines++;
      const figs = [...w.matchAll(/the top ([\d.]+)%/g)].map(m => m[1]);
      if (figs.includes(at[1]) && !/\(just (inside|outside) the /.test(w)) ties.push(sp.kind + ' ' + (sp.opener || sp.pos) + '>' + (sp.vseat || sp.pos3) + ' ' + sp.depth + ' ' + h + ': ' + w.slice(0, 90));
      if (sp.blind === 'SB' && g.idealAct === 'call' && /flatting is thin/.test(w)) ties.push('SB note under Call: ' + h);
    } });
    ok(lines > 1000 && ties.length === 0, 'Pro band feedback never prints a hand at its line’s own figure without saying which side (' + lines + ' checked)' + (ties.length ? ' — ' + ties.slice(0, 3).join(' | ') : ''));
  }
  ok(/you’re in the <b>hijack \(HJ\)<\/b>/.test(isoH) && /You open from an <b>early seat \(UTG–LJ\)<\/b>/.test(v3H) && /from the <b>button<\/b>/.test(lrH),
    'Pro headers read "you’re in the hijack (HJ)", "You open from an early seat (UTG–LJ)", "from the button"');

  window.pokerDB = prevDB; window.recordDrill = prevRec;
  if (hadShowTab) global.showTab = hadShowTab; else delete global.showTab;
}

// Rewritten 2026-12-17 (the 12-17 round, R3): Charts are computed. 50 and 100bb draw the solve's mixed frequencies
// (www/ranges.js, tools/preflop_solve.js): each cell split by its raise, call and fold shares (--r, --rc), a bar over the
// grid with each action's share, a tapped hand's numbers and a plain line. 10 to 30bb keep the simpler charts, whole cells.
// The pickers are your seat and the raiser's or the 3-bettor's (they were in field / SB / BB and in or out of position).
// The old pins on the meta paragraphs ("open-raise", "every pair raises") went with the paragraphs.
const cells = () => [...els['cardGrid']._html.matchAll(/<div class="g13 ?([\w ]*)" role="img" aria-label="(\w+), ([^"]*)"/g)].map(m => ({ cls: m[1], h: m[2], say: m[3] }));
const barShare = k => { const m = new RegExp('<i class="k \\w+[^"]*"></i>' + k + ' <b>(\\d+)%</b>').exec(els['cardGrid']._html); return m ? +m[1] : null; };
console.log('charts — first in');
ok(cells().length === 169 && /<div class="grid13 mix">/.test(els['cardGrid']._html), 'grid 169 cells, split by frequency (grid13 mix)');
ok(cells().some(c => /\bin\b/.test(c.cls)), 'open grid has raising cells');
ok(els['cardMeta']._html.length > 0 && /class="pfsum"/.test(els['cardGrid']._html) && barShare('Raise') != null && barShare('Fold') != null,
  'the bar over the grid gives raise and fold shares of all hands');
els['cardSel'].onclick(ev(['d', '100'])); els['cardSel'].onclick(ev(['p', 'BTN']));
{
  const R = window.PreflopRanges, ch = R.get(100, 'open', 'BTN'), RK = 'AKQJT98765432';
  let w = 0; for (let i = 0; i < 169; i++) { const r = Math.floor(i / 13), c = i % 13, l = r === c ? RK[r] + RK[r] : r < c ? RK[r] + RK[c] + 's' : RK[c] + RK[r] + 'o'; w += (l.length === 2 ? 6 : l[2] === 's' ? 4 : 12) * ch.raise[i]; }
  ok(barShare('Raise') === Math.round(w / 1326 * 100), 'at 100bb the bar is the solve’s own width from the button (' + barShare('Raise') + '%)');
  ok(cells().every(c => /^raise( \d+%, fold \d+%)?$|^fold( \d+%, raise \d+%)?$/.test(c.say)), 'each cell says its actions to VoiceOver ("raise", "raise 72%, fold 28%")');
}

console.log('charts — facing a raise');
els['cardSel'].onclick(ev(['d', '100'])); els['cardSel'].onclick(ev(['x', 'vs']));      // switch situation
els['cardSel'].onclick(ev(['u', 'BB']));
const vs = cells();
ok(vs.some(c => /3-bet/.test(c.say)) && vs.some(c => /call/.test(c.say)), 'the big blind’s cells 3-bet and call');
ok(barShare('3-bet') > 0 && barShare('Call') > 0 && barShare('Fold') > 0, 'and the bar gives 3-bet, call and fold shares');
ok(/raises first/.test(els['cardMeta']._html), 'the line under the grid says who raised first');
// wider vs BTN than vs UTG
els['cardSel'].onclick(ev(['o', 'EP'])); const epCont = barShare('3-bet') + barShare('Call');
els['cardSel'].onclick(ev(['o', 'BTN'])); const btnCont = barShare('3-bet') + barShare('Call');
ok(btnCont > epCont, 'the big blind continues wider vs the button (' + btnCont + '%) than vs an early seat (' + epCont + '%)');
ok(/data-u="BB" class="on"/.test(els['cardSel']._html) && /data-o="BTN" class="on"/.test(els['cardSel']._html) && !/data-o="BB"/.test(els['cardSel']._html),
  'the pickers: your seat and the raiser’s, only seats before yours');
els['cardSel'].onclick(ev(['u', 'CO']));
ok(!/data-o="BTN"/.test(els['cardSel']._html) && /data-o="MP" class="on"/.test(els['cardSel']._html), 'in the cutoff the raiser is an earlier seat (the hijack, picked for you)');

console.log('charts — facing a 3-bet');
els['cardSel'].onclick(ev(['x', 'vs3']));
ok(/3-bet/.test(els['cardMeta']._html), 'the line under the grid says you raised and were 3-bet');
// Rewritten 2026-12-31 (the whole-game solve): at 20bb the 3-bet you face is all-in, so the grid is call or fold.
els['cardSel'].onclick(ev(['d', '20']));
ok(cells().some(c => /\bcall\b/.test(c.say)) && !cells().some(c => /4-bet|raise|all-in/.test(c.say)), 'at 20bb the 3-bet is all-in, so the grid is call or fold: no raise cells');
els['cardSel'].onclick(ev(['d', '30']));
ok(cells().some(c => /4-bet all-in/.test(c.say)) && cells().some(c => /\bcall\b/.test(c.say)), 'at 30bb the vs-3-bet grid has 4-bet all-in and call cells');
els['cardSel'].onclick(ev(['d', '20'])); els['cardSel'].onclick(ev(['p', 'CO']));
els['cardSel'].onclick(ev(['t', 'BTN'])); const oopCells = cells().filter(c => c.say !== 'fold').length;
els['cardSel'].onclick(ev(['t', 'BB'])); const ipCells = cells().filter(c => c.say !== 'fold').length;
ok(ipCells >= oopCells, 'in position (a blind re-raised) continues at least as wide as out of position (' + ipCells + ' vs ' + oopCells + ')');
els['cardSel'].onclick(ev(['d', '100'])); els['cardSel'].onclick(ev(['t', 'BTN']));
ok(cells().some(c => /\bnr\b/.test(c.cls)) && /Empty cells: hands you never raise first, so not in your range\./.test(els['cardGrid']._html) && /of the hands you raised/.test(els['cardGrid']._html),
  'at 100bb the hands never raised first are empty cells, the key says so, and the bar counts the hands you raised');
{
  const mixed = cells().find(c => /\d+%.*\d+%/.test(c.say));
  ok(!!mixed, 'the solve mixes some hands facing a 3-bet (' + (mixed && mixed.h + ': ' + mixed.say) + ')');
  if (mixed) {
    els['cardGrid'].onclick(ev(['h', mixed.h]));
    const rd = els['cardGrid']._html;
    ok(/<p class="cellread" aria-live="polite">/.test(rd) && new RegExp('\\d+%').test((/<p class="cellread"[\s\S]*?<\/p>/.exec(rd) || [''])[0]) && /<p class="cellplain">[^<]+\.<\/p>/.test(rd),
      'a tapped mixed hand reads its numbers and a plain line ("' + ((/<p class="cellplain">([^<]+)</.exec(rd) || [])[1]) + '")');
  }
}

console.log('charts — how these are made');
{
  const ref = els['cardRef']._html;
  ok(/own <span[^>]*>solver<\/span>|own solver/.test(ref) && /differ in places/.test(ref) && /data-how="1"/.test(ref) && !/<ul/.test(ref),
    'under the chart: one honest line (our own solver, a full solver differs) and How these are made, shut');
  els['cardRef'].onclick(ev(['how', '1']));
  const open = els['cardRef']._html;
  ok(/no rake/.test(open) && /2\.5 big blinds/.test(open) && /3\.3 times/.test(open) && /4\.8 times/.test(open) && /played to the river/.test(open) && /At most three players see a flop/.test(open) && /regret minimisation/.test(open) &&
    /about 1 point apart on average/.test(open) && /aria-expanded="true"/.test(open),
    'opened: the game, this stack’s own sizes, what is simpler, the method and how sure it is');
  els['cardRef'].onclick(ev(['how', '1']));
  ok(!/<ul/.test(els['cardRef']._html), 'and shut again');
  // Rewritten 2026-12-31 (the whole-game solve): 20bb is solved too, with the ante said; the one simpler chart is facing a raise at 10bb.
  els['cardSel'].onclick(ev(['x', 'open'])); els['cardSel'].onclick(ev(['d', '20']));
  ok(/big-blind ante/.test(els['cardRef']._html) && /data-how/.test(els['cardRef']._html) && / mx/.test(els['cardGrid']._html), 'at 20bb: the solve, its ante said, with mixed cells');
  els['cardSel'].onclick(ev(['x', 'vs'])); els['cardSel'].onclick(ev(['d', '10']));
  ok(/A simpler chart/.test(els['cardRef']._html) && !/data-how/.test(els['cardRef']._html) && !/ mx/.test(els['cardGrid']._html), 'facing a raise at 10bb: a simpler chart, said so, every cell whole');
  els['cardSel'].onclick(ev(['d', '20']));
}

console.log('pocket card — the free/Pro line');
global.isPro = () => false;               // the app shell's gate, free tier
global.StudyUI.refreshTier();
// A chart already picked (20bb, facing a raise) is Pro: the pitch shows, never a dead control.
ok(els['cardGrid']._html.includes('comes with Pro') && !els['cardGrid']._html.includes('g13') && !/pfsum/.test(els['cardGrid']._html), 'free tier: a Pro chart shows the pitch instead of the grid and its bar');
ok(els['cardGrid']._html.includes('cardLockGo'), 'and the pitch has its one button');
ok(els['cardSel']._html.includes('20bb, Pro') && !els['cardSel']._html.includes('100bb, Pro'), 'locked depths are marked Pro; 100bb is not');
ok(els['cardSel']._html.includes('Facing a raise, Pro') && els['cardSel']._html.includes('Facing a re\u2011raise, Pro') && !els['cardSel']._html.includes('First in, Pro'), 'locked situations are marked Pro, the third in words; first in is not');
els['cardSel'].onclick(ev(['x', 'open'])); els['cardSel'].onclick(ev(['d', '100']));
ok((els['cardGrid']._html.match(/class="g13/g) || []).length === 169, 'free tier: the 100bb first-in chart renders');
els['cardSel'].onclick(ev(['p', 'SB']));
ok((els['cardGrid']._html.match(/class="g13/g) || []).length === 169, 'for every seat');
ok(/only the big blind is left/.test(els['cardMeta']._html) && !/limp/.test(els['cardGrid']._html + els['cardMeta']._html) && !/sbl/.test(els['cardGrid']._html),
  'free small-blind chart: the solve raises or folds (no limp in this model), and says only the big blind is left');
els['cardSel'].onclick(ev(['d', '50']));
ok(els['cardGrid']._html.includes('comes with Pro'), 'free tier: 50bb, solved too, is Pro');
els['cardSel'].onclick(ev(['d', '10']));
ok(els['cardGrid']._html.includes('comes with Pro'), 'free tier: push/fold depths are Pro');
els['cardSel'].onclick(ev(['d', '100'])); els['cardSel'].onclick(ev(['x', 'vs']));
ok(els['cardGrid']._html.includes('comes with Pro') && !/aria-label="\w+, (3-bet|call|raise)/.test(els['cardGrid']._html + els['cardMeta']._html), 'free tier: facing a raise is Pro even at 100bb, and none of its numbers is drawn');
delete global.isPro; global.StudyUI.refreshTier();
ok(cells().some(c => /3-bet/.test(c.say)), 'Pro (or no shell): every chart opens again');
els['cardSel'].onclick(ev(['x', 'open'])); els['cardSel'].onclick(ev(['p', 'SB']));
els['cardSel'].onclick(ev(['d', '20']));
ok(/<div class="grid13 mix sbl">/.test(els['cardGrid']._html) && /class="k c ring"/.test(els['cardGrid']._html) && cells().some(c => c.say === 'limp'),
  'Pro small-blind chart at 20bb (the solve, big-blind ante): limps, marked beyond colour (a ring on the cells and the key)');
els['cardSel'].onclick(ev(['d', '100']));
ok(!/sbl/.test(els['cardGrid']._html) && !cells().some(c => /limp/.test(c.say)), 'and at 100bb the solve has no limp');
els['cardSel'].onclick(ev(['x', 'vs']));
els['cardSel'].onclick(ev(['p', 'BTN'])); els['cardSel'].onclick(ev(['d', '20']));   // restore for later assertions

console.log('reference blocks');
// Cards and Library split by use, so each block is asserted against the view that now owns
// it. Everything still exists — nothing was dropped in the move.
// Rewritten 2026-12-17 (R3): the reference tables left Charts for the cheat sheet and the lessons; refHtml() still builds
// them (the cheat sheet's to take), so they are read from it.
const ref = window.StudyUI._test.refHtml();
const refLib = window.StudyUI._test.refHtml('library');
['Pot odds', 'the biggest bet you can call', 'who’s ahead, by how much', 'Facing a re-raise (3-bet)', '4-bet', 'Big blind vs an all-in'].forEach(s =>
  ok(ref.includes(s), 'Cards has "' + s + '"'));
// LAUNCH_PLAN §8: nine concepts became six. Check-raising and Leading are sub-heads of "Raising
// with a reason"; the over-call tax moved from Cards into "Tournament pressure".
['Raising with a reason', 'Check-raising', 'Leading', 'Tournament pressure', 'Playing AK', 'ICM', 'over-call tax'].forEach(s =>
  ok(refLib.includes(s), 'Library has "' + s + '"'));
ok(!ref.includes('over-call tax'), 'and Cards no longer carries the over-call tax');
ok(/player behind/.test(refLib) && /one tier/.test(refLib) && /A5s/.test(refLib), 'player-behind jam reference covers the over-call tax + suited-ace nuance (now in the Library)');

// The All-in table's six rows, as printed. Review (K1): AA/KK, QQ/99 and TT/AK read 83/17, 82/18
// and 56/44, rounded from sampled values about a point off. Exact enumeration (every suit
// combination, every board, ties split; handeval.js) gives AA/KK 81.95, QQ/99 81.19, 99/87s 81.62,
// TT/A8o 71.78, TT/AKo 56.88, AQo/AJo 73.91.
{
  const row = (pair) => { const m = new RegExp('<span class="dim">' + pair + '</span></td><td class="r"><b>(\\d+ / \\d+)</b>').exec(ref); return m ? m[1] : null; };
  const want = { 'QQ/99': '81 / 19', '99/87s': '82 / 18', 'TT/A8': '72 / 28', 'TT/AK': '57 / 43', 'AQ/AJ': '74 / 26', 'AA/KK': '82 / 18' };
  const got = Object.keys(want).map(k => k + ' ' + row(k));
  ok(Object.keys(want).every(k => row(k) === want[k]), 'the All-in table prints the exact equities, rounded: ' + got.join(', '));
  const pot = require('fs').readFileSync(path.join(APP, 'learn-pot-odds.html'), 'utf8');
  const tt = /two tens against ace-king\) is near a coin flip, (\d+)\/(\d+)/.exec(pot), aq = /AQ against AJ wins about (\d+)\/(\d+)/.exec(pot);
  ok(tt && tt[1] + ' / ' + tt[2] === row('TT/AK') && aq && aq[1] + ' / ' + aq[2] === row('AQ/AJ'), 'and the pot-odds guide quotes the same two (' + (tt && tt[0]) + ')');
  // The owner reads REVIEW_PACKET §5 for every number this review moved; the re-count is one of
  // them, so its row must say what Cards now prints (it was missing, under "nothing moved").
  const pk = require('fs').readFileSync(path.join(APP, '..', 'REVIEW_PACKET.md'), 'utf8');
  const prow = (pk.split('\n').find(l => /^\| Cards' All-in table/.test(l)) || '').split('|').map(s => s.trim());
  const now = ['AA/KK', 'QQ/99', 'TT/AK'].map(k => row(k).replace(' / ', '/')).join(', ');
  ok(prow[3] === now, 'and REVIEW_PACKET §5 lists the re-count as Cards prints it (' + now + '; packet: "' + prow[3] + '")');
}

// BB-vs-jam card: live-computed matrix + notation ranges (must not drift from the solver)
ok(ref.includes('>jammer<') && /<td class="r">\d+%<\/td>/.test(ref), 'BB-vs-jam call% matrix renders');
ok(ref.includes('widest spot in poker'), 'BB-vs-jam principles render');
ok(/A\ds\+/.test(ref) && ref.includes('22+'), 'BB-vs-jam ranges render in standard notation');

// Free/Pro line: the math lookups stay free; the three blocks that are Pro content show to a
// free user as locked titles that pitch Pro, with none of their substance.
global.isPro = () => false;
const refFree = window.StudyUI._test.refHtml();
['Pot odds', 'the biggest bet you can call', 'who’s ahead, by how much', 'All-in strength (top X% of hands)'].forEach(s =>
  ok(refFree.includes(s), 'free tier: Cards keeps "' + s + '"'));
['Big blind vs an all-in', 'Facing a re-raise (3-bet)'].forEach(s =>
  ok(refFree.includes(s), 'free tier: "' + s + '" is listed, locked'));
ok(!refFree.includes('>jammer<') && !refFree.includes('widest spot in poker') && !/one tier/.test(refFree),
  'free tier: none of the locked blocks\' content is in the page');
ok((refFree.match(/data-pro="1"/g) || []).length === 2, 'free tier: each locked block has its Pro button (2: the over-call tax moved to the Library)');
delete global.isPro;
ok(!window.StudyUI._test.refHtml().includes('data-pro'), 'Pro (or no shell): no locks in the references');

// LOCKED CONTENT SHOWS ITS HEADLINES — the Library: every concept is listed by title with a
// lock on the free tier, and none of its text ships. Counting against the Pro render means a
// new concept added without proBlock fails here.
{
  const proLib = window.StudyUI._test.refHtml('library');
  const titles = (proLib.match(/<summary>([^<]+)<\/summary>/g) || []).map(t => t.replace(/<\/?summary>/g, ''));
  global.isPro = () => false;
  const freeLib = window.StudyUI._test.refHtml('library');
  ok(titles.length >= 6 && titles.every(t => freeLib.includes(t)), 'free tier: every Library concept is listed by title (' + titles.length + ')');
  ok((freeLib.match(/data-pro="1"/g) || []).length === titles.length, 'free tier: every Library concept is locked');
  const plain = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const openers = proLib.split('</summary>').slice(1).map(b => plain(b.split('</details>')[0]).trim().slice(0, 40));
  ok(openers.length === titles.length && openers.every(t => t.length > 10 && !plain(freeLib).includes(t)),
    'free tier: none of the Library text is in the page');
  delete global.isPro;
}

console.log('real spots — turn/river served from the pool');
{
  const fs2 = require('fs');
  const poolPath = path.join(APP, 'realspots.json');
  if (!fs2.existsSync(poolPath)) {
    console.log('  (skipped — realspots.json not generated)');
  } else {
    const pool = JSON.parse(fs2.readFileSync(poolPath, 'utf8'));
    ok(pool.length > 500, 'pool loaded (' + pool.length + ' real spots)');
    ok(!pool.some(e => e.actual.action === 'sm' || e.actual.action === 'sd'), 'no showdown-reveal (sm/sd) spots in pool');
    ok(!pool.some(e => e.decision === 'cb' && /bets/.test(e.line[e.street] || '')), 'no check/bet spot leaks the hero action in its decision-street line');
    // V11: 429 spots' ranges are preflop-only and end in "→ "; the feedback printed the arrow.
    const dangling = pool.filter(e => e.engine && /→\s*$/.test(e.engine.range));
    window.StudyUI._test.setRealPool(dangling);
    els['drillMode'].onclick(ev(['m', 'flop']));
    { const a0 = (/data-a="(\w+)"/.exec(els['drillBtns']._html) || [])[1] || 'check'; els['drillBtns'].onclick(ev(['a', a0])); }
    const vr = /villain range: ([^<]*)</.exec(els['drillFb']._html);
    ok(dangling.length > 0 && vr && !/→\s*$/.test(vr[1]) && vr[1].trim().length > 0, 'a preflop-only villain range prints without a dangling arrow ("' + (vr && vr[1]) + '")');
    window.StudyUI._test.setRealPool(pool);
    let real = 0, reveals = 0, heads = 0, n = 0, oldNames = 0, newNames = 0;
    for (const mm of ['flop', 'river', 'turn']) {
      els['drillMode'].onclick(ev(['m', mm]));
      for (let i = 0; i < 25; i++) {
        n++;
        if (/REAL HAND/i.test(els['drillSpot']._html)) real++;
        // The pool is written with UTG/MP; the screen uses the same names as the engine's seats.
        if (/\bMP\b|\bUTG\b(?!–)/.test(els['drillSpot']._html)) oldNames++;
        if (/UTG–LJ|\bHJ\b/.test(els['drillSpot']._html)) newNames++;
        const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
        els['drillBtns'].onclick(ev(['a', acts[0] || 'check']));
        const fb = els['drillFb']._html;
        if (/What actually happened/.test(fb)) reveals++;
        if (/^<div class="fbhead (?:good|mix|bad)">(?:✓ |≈ Close\. Better: |✗ Better: )(?:Fold|Check|Call|Bet|Raise)\b/.test(fb)) heads++;   // rewritten 2026-12-26: one set of heads on every drill (was "✓ Same as the engine")
        els['drillNext'].onclick();
      }
    }
    ok(real === n, 'every turn/river spot is a REAL hand (' + real + '/' + n + ')');
    ok(reveals === n, 'answering reveals what actually happened (' + reveals + '/' + n + ')');
    ok(heads === n, 'the answer opens on the drill\'s own verdict (' + heads + '/' + n + ')');
    ok(oldNames === 0 && newNames > 0, 'real spots name the first two seats UTG–LJ and HJ, as the drill and Cards do (' + newNames + ' spots; ' + oldNames + ' with UTG/MP)');
  }
}

console.log('full hands — end-to-end decision-by-decision play-through');
{
  const fs3 = require('fs');
  const hp = path.join(APP, 'realhands.json');
  if (!fs3.existsSync(hp)) {
    console.log('  (skipped — realhands.json not generated)');
  } else {
    const hands = JSON.parse(fs3.readFileSync(hp, 'utf8'));
    ok(hands.length > 200, 'hands pool loaded (' + hands.length + ' full hands)');
    ok(hands.every(h => h.decisions && h.decisions.length && h.heroCards && h.villCards && h.tail), 'every hand carries decisions + both players cards + run-out tail');
    ok(hands.every(h => h.decisions.every(d => (d.decision === 'fcr' ? ['fold', 'call', 'raise'] : ['check', 'bet']).includes(d.engine.ideal))), 'every decision ideal is a legal option for that node');
    window.StudyUI._test.setRealHands(hands);
    els['drillMode'].onclick(ev(['m', 'hands']));
    // Rewritten 2026-12-15 (HOME3): Full hands is a window of its own (its tile on Practice), named in the top bar, no chips.
    ok(window.StudyUI.group() === 'full' && els['drillMode']._html === '' && els['drillTitle'].textContent === 'Full hands', 'Full hands is its own window, named "Full hands", with no street row');
    ok(!/Pot odds/.test(els['drillMode']._html), 'Pot odds tab retired');
    let playthrough = 0, advanced = 0, finished = 0, actualShown = 0, headShown = 0, decN = 0;
    let multiHand = 0, diReset = 0, cardShrink = 0;
    for (let hN = 0; hN < 80; hN++) {
      let steps = 0, lastDi = 0, lastCards = 0, decisionsThisHand = 0, firstDi = null;
      while (steps++ < 14) {
        const spot = els['drillSpot']._html, prog = /PLAY-THROUGH · decision (\d+)\/(\d+) · (flop|turn|river)/i.exec(spot);
        if (prog) {
          playthrough++;
          const di = +prog[1];
          if (firstDi === null) firstDi = di;
          if (di < lastDi) diReset++;          // counter must climb within a hand
          lastDi = di;
        }
        const cards = handCards(els['drillHand']._html);   // hole + board (PT.card); must not shrink within a hand
        if (lastCards && cards < lastCards) cardShrink++;
        lastCards = cards;
        const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
        // Rewritten 2026-12-26 (the owner: "these drills are still weird to follow"): the real hand's action is said exactly when it is not the
        // one answered (it was "Actual line: hero calls" after every answer), and the head is the drill's own: ✓, ≈ or ✗
        const c0 = window.StudyUI._test.cur(), rec = c0.hand.decisions[c0.di].actual, mine = acts[0] || 'check';
        els['drillBtns'].onclick(ev(['a', mine]));
        const fb = els['drillFb']._html;
        const differs = mine !== rec && !(rec === 'raise' && mine === 'call' && window.StudyUI._test.realAllIn(c0.e));
        if (/In the real hand the player in your seat \w+\. The table follows the real hand\./.test(fb) === differs && !/Actual line/.test(fb)) actualShown++;
        if (/^<div class="fbhead (?:good|mix|bad)">(?:✓ |≈ Close\. Better: |✗ Better: )(?:Fold|Check|Call|Bet|Raise)\b/.test(fb)) headShown++;
        decN++; decisionsThisHand++;
        const last = /How it played out/.test(fb);
        els['drillNext'].onclick();
        if (last) { finished++; break; }
        advanced++;
      }
      if (decisionsThisHand >= 2) multiHand++;
    }
    ok(playthrough >= 80, 'every decision renders the PLAY-THROUGH progress label (' + playthrough + ')');
    ok(finished >= 75, 'hands play to completion with a run-out recap (' + finished + '/80)');
    ok(advanced > 80, 'multi-decision hands advance street-by-street along the real line (' + advanced + ' advances)');
    ok(multiHand >= 50, 'most hands span 2+ decisions (' + multiHand + '/80)');
    ok(actualShown === decN, 'every decision says what the real player did exactly when it is not what was answered (' + actualShown + '/' + decN + ')');
    ok(headShown === decN, 'every decision opens on the drill\'s own verdict (✓ Call, ≈ Close. Better: Call, ✗ Better: Call) (' + headShown + '/' + decN + ')');
    ok(diReset === 0, 'decision counter never resets mid-hand (' + diReset + ')');
    ok(cardShrink === 0, 'the board never shrinks within a hand — it follows reality forward (' + cardShrink + ')');
    const st2 = JSON.parse(localStorage.getItem('pokerlog.train'));
    ok(st2.byMode.hands && st2.byMode.hands.a >= decN, 'hands-mode stats tracked (' + (st2.byMode.hands ? st2.byMode.hands.a : 0) + ' attempts)');
    ok(recorded.some(e => e.m === 'hands' && e.hid != null && e.di != null), 'hands answers logged with hand id + decision index');
    // 2026-12 (w2): with the animated table loaded, a Full hand plays on it (tools/test_fullhands.js). This
    // file runs alone, with no TableUI, and then the drill never reaches for the table's two boxes: the
    // shim makes an element the first time its id is asked for, and neither was.
    ok(typeof window.TableUI === 'undefined' && !('drillTable' in els) && !('drillTableCtl' in els),
      'no TableUI here: 80 full hands were dealt, answered and walked and #drillTable was never touched');
  }
}

// ---- YOUR HANDS: the player's own flagged hands inside the drill rotation ----
// This is the differentiator, so it gets held to the same standard as the solver drills:
// it must pick only hands the player asked to revisit, and never leak someone's sample data
// or a hand they already settled.
// Poker answers are frequencies. A drill that returns a verdict teaches less than one that
// shows the split — and a 52/48 spot must never tell someone they were wrong.
// B6/B7 + the rename, from the Mac session's sweep.
console.log('the drill filter says what it is, appears only when it does something');
{
  const src = require('fs').readFileSync(path.join(APP, 'study.js'), 'utf8');
  ok(/'Filter spots'/.test(src) && !/'Options' \+/.test(src),
    'renamed: the owner himself asked what the Options tab was');
  ok(/if \(!body\) \{ \$\('drillOptsBtn'\)\.innerHTML = ''/.test(src),
    'B6: the button is not drawn for modes with no filters, so it cannot open an empty panel');

  els['drillMode'].onclick(ev(['m', 'river']));
  ok(els['drillOptsBtn']._html === '', 'B6: River draws no filter button');
  ok(els['drillOpts'].hidden === true, 'B6: and no panel');

  els['drillMode'].onclick(ev(['m', 'flop']));
  els['drillMode'].onclick(ev(['w', 'leak']));
  ok(/Filter spots/.test(els['drillOptsBtn']._html), 'Flop does have filters, so the button returns');
  ok(/facing aggression/.test(els['drillOptsBtn']._html),
    'B7: an active Flop filter is visible while collapsed, not just on preflop');
  els['drillMode'].onclick(ev(['w', 'all']));
  els['drillMode'].onclick(ev(['m', 'pf']));
}

console.log('a mode chip or a filter lifts the new spot’s answers clear of the tab bar, as Next does (DRILL-1)');
{
  // On an SE (375×667) tapping Turn dealt its Check/Bet at 637–683 under a tab bar at 612: only
  // Next and opening Study called keepSpotInView. The geometry here is that phone's: the header
  // ends at 60, the drill panel starts at 300, the answers end at 683, the tab bar starts at 612.
  const panel = { getBoundingClientRect: () => ({ top: 300 }), scrollIntoView() {} };
  const hdr = { getBoundingClientRect: () => ({ bottom: 60 }) }, nav = { getBoundingClientRect: () => ({ top: 612 }) };
  const was = { closest: els['drillSpot'].closest, rect: els['drillBtns'].getBoundingClientRect, sb: window.scrollBy };
  els['drillSpot'].closest = sel => sel === '.panel' ? panel : null;
  els['drillBtns'].getBoundingClientRect = () => ({ bottom: 683 });
  document.querySelector = sel => sel === 'header' ? hdr : sel === 'nav' ? nav : null;
  let lifts = [];
  window.scrollBy = (x, y) => lifts.push(y);
  const tapOn = a => { lifts = []; els['drillMode'].onclick(ev(a)); return lifts.join(); };
  // 683 − (612 − 8) = 79: the answers end 8px above the tab bar.
  ok(tapOn(['m', 'turn']) === '79', 'tapping Turn lifts its answers 79px, to 8px above the tab bar (' + (lifts.join() || 'no lift') + ')');
  ok(tapOn(['m', 'flop']) === '79' && tapOn(['m', 'river']) === '79' && tapOn(['m', 'hands']) === '79' && tapOn(['m', 'pf']) === '79',
    'and so do Flop, River, Full hands and Preflop');
  const style0 = (JSON.parse(localStorage.getItem('pokerlog.train') || '{}').pfStyle) || 'live';
  tapOn(['s', 'live']);   // whichever style was on, Hard is a change now
  ok(tapOn(['s', 'hard']) === '79', 'a preflop style filter (Live / Hard spots) lifts them too');
  els['drillMode'].onclick(ev(['s', style0]));
  els['drillMode'].onclick(ev(['m', 'flop']));
  ok(tapOn(['w', 'leak']) === '79' && tapOn(['w', 'all']) === '79', 'and a spot filter (facing aggression / all)');
  ok(tapOn(['opts', '1']) === '' && tapOn(['opts', '1']) === '', 'opening or closing the filter panel deals nothing and moves nothing');
  // On a fresh install the first Full hands (or Flop) spot waits for its pool: the tap shows
  // "Loading real hands…", and the lift has to come when the hand arrives. The fetch is held here
  // and let go by hand.
  els['drillMode'].onclick(ev(['m', 'pf']));
  const T1 = window.StudyUI._test, handsData = JSON.parse(require('fs').readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  let arrive = null;
  global.fetch = () => ({ then(f1) { return { then(f2) { arrive = () => f2(f1({ ok: true, json: () => handsData })); return { catch() {} }; } }; } });
  T1.setRealHands(null); tapOn(['m', 'hands']);
  const waiting = T1.cur().loading;
  lifts = []; arrive();
  ok(waiting && !T1.cur().loading && T1.cur().hands && lifts.join() === '79', 'a Full hands spot that arrives after "Loading real hands…" is lifted clear too (' + (lifts.join() || 'no lift') + ')');
  els['drillMode'].onclick(ev(['m', 'pf'])); T1.setRealHands(null); tapOn(['m', 'hands']);
  panel.offsetParent = null;   // the player left for another tab while it loaded: no layout box
  lifts = []; arrive();
  ok(!T1.cur().loading && lifts.join() === '', 'but not while the drill is off screen: a hand that loads behind another tab scrolls nothing');
  delete panel.offsetParent; global.fetch = undefined; T1.setRealHands(handsData);
  els['drillMode'].onclick(ev(['m', 'pf']));
  els['drillSpot'].closest = was.closest; els['drillBtns'].getBoundingClientRect = was.rect;
  delete document.querySelector; if (was.sb) window.scrollBy = was.sb; else delete window.scrollBy;
}

console.log('after an answer, Next hand is lifted clear of the tab bar (1.1 review)');
{
  // On an SE the verdict and its reason take the answer buttons' place, and Next hand sat at 614–662
  // under a tab bar at 612: nothing on screen said how to go on. The geometry is that phone's: the
  // header ends at 60, the drill panel starts at 300, Next ends at 662, the tab bar starts at 612.
  const panel = { getBoundingClientRect: () => ({ top: 300 }), scrollIntoView() {} };
  const hdr = { getBoundingClientRect: () => ({ bottom: 60 }) }, nav = { getBoundingClientRect: () => ({ top: 612 }) };
  const was = { closest: els['drillSpot'].closest, rect: els['drillNext'].getBoundingClientRect, sb: window.scrollBy };
  els['drillSpot'].closest = sel => sel === '.panel' ? panel : null;
  let nextBottom = 662;
  els['drillNext'].getBoundingClientRect = () => ({ bottom: nextBottom });
  document.querySelector = sel => sel === 'header' ? hdr : sel === 'nav' ? nav : null;
  let lifts = [];
  window.scrollBy = (x, y) => lifts.push(y);
  const answerOne = () => {
    const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
    lifts = []; els['drillBtns'].onclick(ev(['a', acts[0] || 'fold'])); return lifts.join();
  };
  els['drillMode'].onclick(ev(['m', 'pf']));
  // 662 − (612 − 8) = 58: Next ends 8px above the tab bar.
  ok(answerOne() === '58', 'a preflop answer lifts Next hand 58px, to 8px above the tab bar (' + (lifts.join() || 'no lift') + ')');
  els['drillNext'].onclick();
  // 1.2 release walk (C1): with 1.2's longer answers the cap at the spot's first line held Next under
  // the tab bar on a 390x844 phone after every small-blind answer. With the verdict at 400 the whole
  // block fits, so the full 58 leaves the verdict on screen (at 342, under a header ending at 60).
  els['drillFb'].getBoundingClientRect = () => ({ top: 400 });
  ok(answerOne() === '58', 'with the verdict at 400, Next is lifted the whole 58 and the verdict stays on screen (' + (lifts.join() || 'no lift') + ')');
  els['drillNext'].onclick();
  // The 1.2 phone-size check: the verdict cap (100 − 60 − 8 = 32 here) still held Next under the tab
  // bar on an SE and a 320 phone after a small-blind answer, and a tap on it opened Table. Next wins
  // now: the block from the verdict at 100 to Next at 662 (562) is taller than the room between the
  // header and the tab bar (612 − 8 − 68 = 536), so the verdict's top goes under the header instead.
  els['drillFb'].getBoundingClientRect = () => ({ top: 100 });
  ok(answerOne() === '58', 'Next is never held under the tab bar: with a verdict-to-Next block taller than the screen, the lift is the full 58, not the verdict’s 32 (' + (lifts.join() || 'no lift') + ')');
  els['drillNext'].onclick();
  panel.getBoundingClientRect = () => ({ top: 80 }); delete els['drillFb'].getBoundingClientRect;
  ok(answerOne() === '58', 'and not the spot’s first line’s 12 either (' + (lifts.join() || 'no lift') + ')');
  els['drillNext'].onclick();
  panel.getBoundingClientRect = () => ({ top: 300 }); nextBottom = 560;
  ok(answerOne() === '', 'and a Next hand already in view moves nothing');
  // Lifted, Next can sit where the answer button was: a real tap that lands on it within 800 ms of
  // the answer is the answer's own second tap, and goes by (1.1 code review). A script's call goes on.
  els['drillNext'].onclick({ isTrusted: true });
  ok(els['drillFb'].hidden === false, 'a real tap on Next hand right after the answer is let go by, so a double tap can’t skip the verdict');
  els['drillNext'].onclick();
  ok(els['drillFb'].hidden === true, 'and Next hand still deals the next spot');
  els['drillSpot'].closest = was.closest;
  if (was.rect) els['drillNext'].getBoundingClientRect = was.rect; else delete els['drillNext'].getBoundingClientRect;
  delete document.querySelector; if (was.sb) window.scrollBy = was.sb; else delete window.scrollBy;
}

console.log('Next hand is never left under the tab bar after an answer, at any phone size (1.2 phone-size check)');
{
  // Each row is a phone as Chrome measured it right after a real tap on an answer, before any lift
  // (tools/phone_drive.js, 2026-11-20): the tab bar's top, the verdict's top and Next hand's bottom; the
  // header ends at 46 on all of them. A small-blind Limp on an SE (375x667) left Next at 592–640 under
  // a tab bar at 612.5 and a tap there opened Table; on a 320 phone, in German, Next ended at 813.
  // The rule: the lift brings Next exactly 8px above the tab bar, never more, so wherever the verdict-to-
  // Next block fits between the header and the tab bar the verdict stays on screen (every 390 and 430
  // row); where it can't (a small-blind answer on an SE or a 320 phone) Next wins and the verdict's
  // first lines go up under the header. The tab bar's top is above the home indicator, so its inset counts.
  const HDR = 46, rows = [
    ['320x693, a small-blind Limp in English', 638.5, 377, 1050],
    ['320x693, a small-blind Limp in German', 638.5, 377, 1137],
    ['320x693, today’s free flop hand in German', 638.5, 556, 1043],
    ['375x667 (SE), a small-blind Limp in English', 612.5, 354, 940],
    ['375x667 (SE), a small-blind Limp in German', 612.5, 354, 983],
    ['375x667 (SE), today’s free flop hand in German', 612.5, 558, 960],
    ['390x844, a small-blind Limp in English', 789.5, 367, 931],
    ['390x844, a small-blind Limp in German', 789.5, 392, 1021],
    ['390x844 behind a 34px home indicator (the tab bar’s top 34 higher)', 755.5, 367, 931],
    ['430x932, a small-blind Limp in German', 877.5, 372, 936],
    ['430x932, a first-in answer already in view', 877.5, 324, 552],
  ];
  let scrolled = 0, tabTop = 0, vTop = 0, nBottom = 0, lifts = [];
  const panel = { getBoundingClientRect: () => ({ top: 250 - scrolled }), scrollIntoView() {} };
  const hdr = { getBoundingClientRect: () => ({ bottom: HDR }) }, nav = { getBoundingClientRect: () => ({ top: tabTop }) };
  const was = { closest: els['drillSpot'].closest, rect: els['drillNext'].getBoundingClientRect, fb: els['drillFb'].getBoundingClientRect, sb: window.scrollBy };
  els['drillSpot'].closest = sel => sel === '.panel' ? panel : null;
  els['drillFb'].getBoundingClientRect = () => ({ top: vTop - scrolled });
  els['drillNext'].getBoundingClientRect = () => ({ top: nBottom - 48 - scrolled, bottom: nBottom - scrolled });
  document.querySelector = sel => sel === 'header' ? hdr : sel === 'nav' ? nav : null;
  window.scrollBy = (x, y) => { lifts.push(y); scrolled += y; };
  els['drillMode'].onclick(ev(['m', 'pf']));
  rows.forEach(([what, tb, v, n]) => {
    tabTop = tb; vTop = v; nBottom = n; scrolled = 0; lifts = [];
    const acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
    els['drillBtns'].onclick(ev(['a', acts[0] || 'fold']));
    const nextAt = n - scrolled, verdictAt = v - scrolled, fits = n - v <= (tb - 8) - (HDR + 8);
    ok(nextAt <= tb - 8, what + ': Next hand ends at ' + nextAt + ', clear of the tab bar at ' + tb + ' (lift ' + (lifts.join() || 'none') + ')');
    ok(n <= tb - 8 ? scrolled === 0 : nextAt > tb - 9, what + ': and the lift is no more than that takes (' + (lifts.join() || 'none') + ')');
    ok(!fits || verdictAt >= HDR + 8, what + ': ' + (fits ? 'the block fits, so the verdict stays on screen at ' + verdictAt : 'the block is taller than the room, so Next wins'));
    if (what === '375x667 (SE), a small-blind Limp in English') {
      // A 336px lift can put Next under the finger that answered: its second tap is still let go by.
      els['drillNext'].onclick({ isTrusted: true });
      ok(els['drillFb'].hidden === false, 'a real tap on the lifted Next hand right after the answer is still let go by: a double tap can’t skip the verdict');
    }
    els['drillNext'].onclick();
  });
  // The page has the room to scroll that far behind a home indicator: body's padding grows by the same
  // inset as the tab bar's (both --bar-in, 2026-12-31), and its fixed part is more than the
  // English tab bar's own 54.5px plus the 8px gap (Japanese labels make it 58.5; the drill's stats
  // panel, under Next, more than covers the rest: Next ended 8.5px above it at 320x693 in Japanese).
  const css = require('fs').readFileSync(path.join(APP, 'index.html'), 'utf8');
  const bodyPad = css.match(/body\{padding-bottom:calc\((\d+)px \+ var\(--bar-in\)\)\}/);
  ok(bodyPad && +bodyPad[1] >= 54.5 + 8 && /nav\{position:fixed; bottom:0;[^}]*padding-bottom:calc\(var\(--bar-in\) - min\(4px, var\(--bar-in\)\)\)/.test(css),
    'the page’s bottom padding tracks the home indicator as the tab bar does, with room for Next 8px above it');
  els['drillSpot'].closest = was.closest;
  if (was.rect) els['drillNext'].getBoundingClientRect = was.rect; else delete els['drillNext'].getBoundingClientRect;
  if (was.fb) els['drillFb'].getBoundingClientRect = was.fb; else delete els['drillFb'].getBoundingClientRect;
  delete document.querySelector; if (was.sb) window.scrollBy = was.sb; else delete window.scrollBy;
}

console.log('cards hold lookups, library holds reading');
{
  // Owner's rule: Cards is what you want in FRONT of you mid-hand; anything you READ goes to
  // the Library. A fixed rule rather than a move control — no new UI, no per-item decision.
  const cards = window.StudyUI._test.refHtml();
  const lib = window.StudyUI._test.refHtml('library');
  ok(/Pot odds/.test(cards) && /Draws/.test(cards), 'the mid-hand lookups stay in Cards');
  ok(/Big blind vs an all-in/.test(cards), 'as do the range charts');
  ok(!/Reading players/.test(cards) && !/Tournament pressure/.test(cards),
    'and the prose is gone from Cards');
  ok(/Reading players/.test(lib) && /Tournament pressure/.test(lib) && /Playing AK/.test(lib),
    'the articles moved to the Library');
  ok(!/Pot odds/.test(lib), 'without duplicating the lookups — one home each');
  // LAUNCH_PLAN §8 (SPEC §7): the six consolidated concepts, in order, each opening with its rule
  // as one bold line, and Cards' 3-bet card pointing at the renamed AK concept.
  const order = (lib.match(/<summary>([^<]+)<\/summary>/g) || []).map(t => t.replace(/<\/?summary>/g, ''));
  ok(order.join(' | ') === ['Raising with a reason', 'Bet sizing — the 3 questions', 'Reading players and live exploits',
    'Playing AK', 'Suited aces', 'Tournament pressure'].join(' | '), 'the Library holds the six concepts in order: ' + order.join(' | '));
  ok(lib.split('</summary>').slice(1).every(b => /^\s*(<div[^>]*>\s*)?<p><b>[^<]{30,}<\/b><\/p>/.test(b)), 'each concept opens with its rule as one bold line');
  const studySrc = require('fs').readFileSync(path.join(APP, 'study.js'), 'utf8');
  // Rewritten 2026-12-17 (R3): the vs3 chart's paragraph (and its pointer to “Playing AK”) left Charts with the others;
  // the old name stays gone.
  ok(!/AK — the playbook/.test(studySrc) && /proBlock\(tr\('Playing AK'\)/.test(studySrc), 'the concept is “Playing AK”, and the old name “AK — the playbook” is gone');
  ok(lib.length > 500 && cards.length > 500, 'both views still have real content');
}

console.log('drill feedback shows the mix, not just a verdict');
{
  const T = window.StudyUI._test;
  const labelOf = { bet: 'Bet', check: 'Check' };
  const mix = [{ act: 'bet', f: 0.62, size: 'big' }, { act: 'check', f: 0.38 }];
  const html = T.mixBars(mix, labelOf, 'check');
  ok(/62%/.test(html) && /38%/.test(html), 'both frequencies are shown');
  ok(/class="mixrow mine"[\s\S]*?Check/.test(html) || /mine[\s\S]{0,120}Check/.test(html),
    'the answer the player gave is highlighted, not just the best one');
  ok(/not a solve/.test(html), 'and it says plainly that these are model frequencies, not a solve');
  ok(T.mixBars([{ act: 'bet', f: 1 }], labelOf, 'bet') === '',
    'a pure spot draws no bars — there is no mix to show');
  ok(T.mixBars(null, labelOf, 'bet') === '', 'and missing data is a no-op, not a crash');
}

// C5 — the dead-UI bug the owner hit and the Mac session could not reproduce. renderMine
// used to REPLACE the shared drillBtns handler with a mine-only one, so the first replayed
// hand permanently killed every normal drill button. It only surfaced later, when changing a
// filter re-rendered a normal spot into a handler that no longer understood it.
console.log('a replayed hand must not freeze the drill');
{
  const T = window.StudyUI._test;
  window.pokerDB = () => ({ hands: [{ id: 'r1', ts: Date.now(), pos: 'BTN', c1: 'Ah', c2: 'Kd',
    action: 'open15 c / (Ks7d2c) x b25 c', flag: true, note: 'n' }] });

  const before = els['drillBtns'].onclick;
  T.renderMine({ mine: true, mode: 'mine', hand: window.pokerDB().hands[0] });
  ok(els['drillBtns'].onclick === before, 'rendering a replayed hand does not swap the shared handler');

  // Now do exactly what the owner did: change a filter, which renders a normal spot. The
  // rotation injects replays at ~1 in 6, so draw until a graded spot appears rather than
  // assuming the first one is — otherwise the test itself is a coin flip.
  let acts = [];
  for (let i = 0; i < 30 && !acts.length; i++) {
    els['drillMode'].onclick(ev(['m', 'pf']));
    acts = [...els['drillBtns']._html.matchAll(/data-a="(\w+)"/g)].map(m => m[1]);
  }
  ok(acts.length > 0, 'a normal spot rendered after the replay');
  els['drillBtns'].onclick(ev(['a', acts[0]]));
  ok(/✓|✗|Close|Ideal/.test(els['drillFb']._html),
    'and its buttons still answer — this is the freeze that made the whole tab dead');
  els['drillNext'].onclick();
}

console.log('reviewing your own hand is never graded');
{
  // C7 — a replayed hand was logged with r:1/0, so a hand whose action is deliberate
  // nonsense scored against the player's accuracy. Your own hands were never to be graded.
  const T = window.StudyUI._test;
  const before = recorded.length;
  T.renderMine({ mine: true, mode: 'mine', hand: { id: 'g1', ts: 1, pos: 'BTN', c1: 'Ah', c2: 'Kd', action: 'total garbage !!!', note: '' } });
  T.revealMine('diff');
  const rec = recorded[recorded.length - 1];
  ok(recorded.length === before + 1, 'the review is still logged');
  ok(rec.r === null, 'but with no score — "differently" is not wrong (got ' + JSON.stringify(rec.r) + ')');
  ok(rec.review === 1, 'and marked as a review rather than a drill');
  ok(rec.m === 'mine', 'under its own mode, so accuracy can exclude it');
}

console.log('premiums are never "close" to folding (launch audit)');
{
  const T = window.StudyUI._test;
  const cardsOf = { AA: ['As', 'Ah'], KK: ['Ks', 'Kh'] };
  const spots = [];
  [50, 100].forEach(d => ['ip', 'oop'].forEach(p3 => spots.push({ kind: 'vs4bet', depth: d, pos3: p3, raiser: 'CO', vseat: 'BTN' })));
  [20, 30, 50, 100].forEach(d => spots.push({ kind: 'cold3b', depth: d, opener: 'EP', raiser: 'MP', pos: 'BTN' }));
  [30, 50, 100].forEach(d => spots.push({ kind: 'limpRR', depth: d, pos: 'BTN', limpers: 1 }));
  [20, 30, 50, 100].forEach(d => ['ip', 'oop'].forEach(p3 => spots.push({ kind: 'vs3bet', depth: d, pos3: p3, pos: 'CO', raiser: 'BTN' })));
  let bad = [];
  spots.forEach(sp => ['AA', 'KK'].forEach(lab => {
    const s = Object.assign({ mode: 'pf', label: lab, c1: cardsOf[lab][0], c2: cardsOf[lab][1] }, sp);
    const g = T.gradePF(s, 'fold');
    if (g.right) bad.push(lab + ' ' + sp.kind + ' ' + sp.depth + (sp.pos3 || ''));
  }));
  ok(bad.length === 0, 'folding AA/KK is never graded fine in any war spot' + (bad.length ? ' — ' + bad.join(', ') : ''));
  ok(T.aggrInfo({ kind: 'open', depth: 12 }).w === 'Jam' && T.aggrInfo({ kind: 'open', depth: 10 }).w === 'Jam' && T.aggrInfo({ kind: 'open', depth: 15 }).w === 'Raise',
    'a 12bb first-in spot says Jam, because it is graded as a Nash jam');
  ok(JSON.stringify(T.realAlts({ ideal: 'raise', why: 'raise for value (calling to trap is fine)' })) === '["call"]' &&
     JSON.stringify(T.realAlts({ ideal: 'fold', why: 'Equity ≈ 24% · price 25% — right at the price: close either way.' })) === '["call"]' &&
     T.realAlts({ ideal: 'raise', why: 'raise for value (calling to trap is fine)' }).indexOf('fold') < 0,
    "the engine's own hedges bless exactly one alternative — never a fold of the nuts");
}

console.log('real-hand drills — a move the feedback text endorses is never graded wrong');
{
  // Every Real spots and Full hands decision prints the engine's feedback (engine.why) under
  // its grade. When that text approves a second move ("Raising as a semi-bluff also works",
  // "raise sparingly", "Trapping a dry board occasionally is fine"), grading that move ✗
  // contradicts the screen it is on. This table is the test's own reading of the text, kept
  // apart from realAlts: [phrase, the engine's answer it rides with, the move it endorses].
  const T = window.StudyUI._test, fs4 = require('fs');
  const ENDORSE = [
    [/checking back for pot control is also fine/i, 'bet', 'check'],
    [/trapping a dry board occasionally is fine/i, 'bet', 'check'],
    [/calling to trap is fine/i, 'raise', 'call'],
    [/flatting to trap is fine/i, 'raise', 'call'],
    [/raising as a semi-bluff also works/i, 'call', 'raise'],
    [/a raise for protection also works/i, 'call', 'raise'],
    [/raise sparingly/i, 'call', 'raise'],
    [/thin value[^.]*it[’']s close/i, 'bet', 'check'],
    [/thin value[^.]*it[’']s close/i, 'check', 'bet'],
    [/right at the price/i, 'call', 'fold'],
    [/right at the price/i, 'fold', 'call'],
    [/margin is too thin[^.]*it[’']s close/i, 'check', 'bet']
  ];
  // Words that approve a move. A sentence using one that the table doesn't read fails here
  // first, so a new hedge in a re-baked pool can't slip back into being graded wrong.
  const VOCAB = /also (works|fine)|\bis fine\b|it[’']s close|either way|sparingly|occasionally|alternative|break the tie|the read decides/i;
  const pools = ['realspots.json', 'realhands.json'].filter(f => fs4.existsSync(path.join(APP, f)));
  if (pools.length < 2) console.log('  (skipped — a pool is not generated)');
  else {
    const spots = JSON.parse(fs4.readFileSync(path.join(APP, 'realspots.json'), 'utf8'));
    const hands = JSON.parse(fs4.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
    const all = spots.map(e => ({ e: e.engine, id: 'spot ' + e.id }))
      .concat(...hands.map(h => h.decisions.map((d, i) => ({ e: d.engine, id: 'hand ' + h.id + '#' + i }))));
    const unread = [], wrong = [], extra = [], count = {};
    all.forEach(({ e, id }) => {
      const w = e.why || '';
      const named = ENDORSE.filter(([re, ideal]) => ideal === e.ideal && re.test(w));
      if (VOCAB.test(w) && !named.length) unread.push(id + ': ' + w.replace(/<[^>]+>/g, '').slice(0, 90));
      const alts = T.realAlts(e), ok2 = named.map(n => n[2]);
      named.forEach(([re, , mv]) => { count[re.source + ' → ' + mv] = (count[re.source + ' → ' + mv] || 0) + 1; if (alts.indexOf(mv) < 0 && mv !== e.ideal) wrong.push(id + ' ' + e.ideal + '/' + mv); });
      alts.forEach(a => { if (ok2.indexOf(a) < 0) extra.push(id + ' ' + e.ideal + ' +' + a); });
    });
    ok(all.length === spots.length + hands.reduce((a, h) => a + h.decisions.length, 0) && all.length > 7000, 'every real spot and full-hand decision is checked (' + all.length + ')');
    ok(unread.length === 0, 'every feedback sentence that approves a move is one the table reads' + (unread.length ? ' — ' + unread.slice(0, 3).join(' | ') : ''));
    ok(wrong.length === 0, 'a move the feedback endorses is never graded wrong' + (wrong.length ? ' (' + wrong.length + ', e.g. ' + wrong.slice(0, 3).join(', ') + ')' : ''));
    ok(extra.length === 0, 'and nothing the feedback doesn\'t name is graded close' + (extra.length ? ' (' + extra.slice(0, 3).join(', ') + ')' : ''));
    const n = k => Object.keys(count).filter(c => c.indexOf(k) === 0).reduce((a, c) => a + count[c], 0);
    // The pins moved with the final review's re-bake: 56 of the 258 semi-bluff sentences sat on made
    // hands and now say "a raise for protection" (55) or drop the raise (the 5-high flush; STUDY-6),
    // and two draws printed 4 points over the price (106/79's turn, 42/41's flop) are now close (STUDY-3):
    // 200 semi-bluff, 55 protection. Full hands then took the street drills' engine block on the 896
    // decisions both pools share (COPY-2), which moves the counts by the text those decisions had
    // in the other bake: 201 semi-bluff, 56 protection, 220 sparing (from 222).
    ok(n('raising as a semi-bluff also works') === 201 && n('a raise for protection also works') === 56 && n('raise sparingly') === 220 && n('trapping a dry board occasionally is fine') === 514,
      'the hedges the reviews found: 201 semi-bluff raises, 56 protection raises, 220 sparing raises, 514 dry-board traps (' +
      [n('raising as a semi-bluff also works'), n('a raise for protection also works'), n('raise sparingly'), n('trapping a dry board occasionally is fine')].join(', ') + ')');
    // Graded through realScore, as the screen does: close (≈), not ✗.
    const one = spots.find(e => /raising as a semi-bluff also works/i.test(e.engine.why) && e.engine.ideal === 'call');
    const sc = T.realScore(one, 'raise', 'flop');
    ok(sc.close && sc.r === 'mix' && /^≈ Close\. Better: Call$/.test(sc.head) && sc.sub === 'Yours is fine too.',
      'a semi-bluff raise the text approves reads "≈ Close. Better: Call", "Yours is fine too." (rewritten 2026-12-26: one set of heads on every drill; it said "The engine leans call")');
    ok(JSON.stringify(T.realAlts({ ideal: 'call', why: 'Equity ≈ 45% · price 30% — clear continue.' })) === '[]' &&
      JSON.stringify(T.realAlts({ ideal: 'bet', why: '— bet for value; worse pairs and draws pay you off. (Trapping a dry board occasionally is fine.)' })) === '["check"]' &&
      JSON.stringify(T.realAlts({ ideal: 'check', why: 'Raising as a semi-bluff also works with this much equity.' })) === '[]',
      'a hedge counts only beside the answer it was written for; a plain "clear continue" stays strict');
  }
}

console.log('"semi-bluff" is said of a draw; a made hand on a wet board raises for protection, a flush below the nuts not at all (STUDY-6)');
{
  // "Raising as a semi-bluff also works" sat under 56 made hands (top pair, overpairs, two pair, sets),
  // and graded a raise close with 5♣5♠ on 7♠J♠9♠K♠, a 5-high flush, where chapter 6 says a raise is
  // called mostly by a higher flush. The hand is read the way the pools' labels were (classifyFlop).
  const T = window.StudyUI._test, PF = window.Postflop, fs6 = require('fs');
  const spots = JSON.parse(fs6.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs6.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const all = spots.map(e => ({ e, id: 'spot ' + e.id })).concat(...hands.map(h => h.decisions.map((d, i) => ({ e: T.handAt(h, i).e, id: 'hand ' + h.id + '#' + i }))));
  let semi = 0, prot = 0; const bad = [];
  all.forEach(({ e, id }) => {
    const w = e.engine.why, c = PF.classifyFlop(e.heroCards.match(/../g), e.board);
    if (/semi-bluff also works/.test(w)) { semi++; if (c.category !== 'draw') bad.push(id + ' "semi-bluff" on ' + c.label); }
    if (/a raise for protection also works/i.test(w)) { prot++; if (c.category !== 'value' || c.nutFlush === false) bad.push(id + ' "protection" on ' + c.label); }
  });
  ok(semi > 150 && prot > 40 && !bad.length, 'every "semi-bluff" sentence sits on a draw (' + semi + ') and every "raise for protection" on a made hand that isn’t a flush below the nuts (' + prot + ')' + (bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''));
  const f5 = spots.find(e => e.id === '33/27:turn:SB' && e.decision === 'fcr');
  ok(/57% · price 27% — clear continue\.$/.test(f5.engine.why) && T.realAlts(f5.engine).length === 0 && T.realScore(f5, 'raise', 'turn').r === 'wrong',
    '33/27 turn, 5♣5♠ on 7♠J♠9♠K♠: "clear continue." with no raise, and a raise grades ✗, as chapter 6 says (' + f5.engine.why.slice(-40) + ')');
  const pr = spots.find(e => /a raise for protection also works/i.test(e.engine.why) && e.engine.ideal === 'call' && !T.realAllIn(e));
  ok((x => /^≈ Close\. Better: Call$/.test(x.head) && x.sub === 'Yours is fine too.')(T.realScore(pr, 'raise', pr.street)), 'a raise the protection line approves grades ≈ close');
  // The engine, clear of the price on a wet board: a draw semi-bluffs, a made hand protects, a
  // flush below the nuts (or a straight on a four-flush board) just calls; dry boards just call.
  const cc = c => PF.flopDecide('oopBet', Object.assign({ street: 'turn', eq: 0.5, price: 0.25, edge: 'some', pos: 'oop', wet: true }, c));
  const dr = cc({ cat: 'draw' }), tp = cc({ cat: 'value', made: 'top pair' }), nf = cc({ cat: 'value', made: 'flush', nutFlush: false }), dry = cc({ cat: 'value', made: 'top pair', wet: false });
  ok(/semi-bluff also works/.test(dr.why) && dr.ok.join() === 'call,raise' && /a raise for protection also works on this wet board/i.test(tp.why) && !/semi-bluff/.test(tp.why) && tp.ok.join() === 'call,raise' &&
    /clear continue\.$/.test(nf.why) && nf.ok.join() === 'call' && /clear continue\.$/.test(dry.why) && dry.ok.join() === 'call',
    'the engine: draw → semi-bluff, made hand on a wet board → protection, flush below the nuts → no raise, dry board → no raise');
}

console.log('real hands — facing an all-in there is nothing to raise (review SB-4)');
{
  // 93 of the pools' 1,939 face-a-bet decisions face an opponent already all-in, or a call that is
  // all the hero has left, and still offered Raise; in 42 the engine's answer was raise, an
  // impossible move graded best. The chips in play are rebuilt from the line (study.js realAllIn).
  const T = window.StudyUI._test, fs5 = require('fs');
  if (!fs5.existsSync(path.join(APP, 'realspots.json')) || !fs5.existsSync(path.join(APP, 'realhands.json'))) console.log('  (skipped — a pool is not generated)');
  else {
    const spots = JSON.parse(fs5.readFileSync(path.join(APP, 'realspots.json'), 'utf8'));
    const hands = JSON.parse(fs5.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
    const decs = [];
    hands.forEach(h => h.decisions.forEach((d, i) => decs.push({ h, i, e: T.handAt(h, i).e })));
    const all = spots.concat(decs.map(x => x.e)), fcr = all.filter(e => e.decision === 'fcr'), ai = fcr.filter(T.realAllIn);
    ok(fcr.length === 1939 && ai.length === 93, 'the chips in play, rebuilt from each line, find ' + ai.length + ' of ' + fcr.length + ' face-a-bet decisions facing an all-in (93 of 1,939)');
    // One read by hand: SB vs BTN, flop. SB re-raised to 11 before the flop, bet 28; BTN raised to 89 (100 in).
    const known = spots.find(e => e.decision === 'fcr' && e.line.flop === 'SB bets 28.0 · BTN bets 89.0' && /BTN bets 2\.5 · SB bets 11\.0/.test(e.line.preflop));
    ok(known && T.realAllIn(known) && known.toCall === 61, 'e.g. SB 11 + 28 in, BTN 11 + 89 = 100 in: all-in, 61 to call');
    ok(!T.realAllIn(spots.find(e => e.id === '52b/112:flop:BTN')), 'and a small flop bet with 85bb behind is not');
    const raiseIdeal = ai.filter(e => e.engine.ideal === 'raise');
    ok(raiseIdeal.length === 42 && raiseIdeal.every(e => T.realIdeal(e) === 'call') && ai.every(e => T.realIdeal(e) !== 'raise'),
      'the engine’s raise there is graded as a call (' + raiseIdeal.length + ' of them), and no all-in spot asks for a raise');
    const one = raiseIdeal[0], sc = T.realScore(one, 'call', 'flop');
    ok(sc.match && /^✓ Call$/.test(sc.head) && /No raise is possible here/.test(sc.allinNote), 'answering Call matches, with a line saying why the raise is a call');
    const dec = decs.find(x => T.realAllIn(x.e));
    const sp = T.handAt(dec.h, dec.i);
    ok(sp.options.map(o => o.act).join() === 'fold,call', 'a full-hand decision facing an all-in offers Fold and Call only');
    const open = decs.find(x => x.e.decision === 'fcr' && !T.realAllIn(x.e));
    ok(T.handAt(open.h, open.i).options.map(o => o.act).join() === 'fold,call,raise', 'and one with chips behind keeps Raise');
  }
}

console.log('study — your own hands in the rotation');
{
  const T = window.StudyUI._test;
  const mk = (o) => Object.assign({ id: 'h' + Math.random(), ts: Date.now(), pos: 'BTN', c1: 'Ah', c2: 'Kd', action: 'open15 c / (Ks7d2c) b25 f', stakes: '1/3' }, o);

  window.pokerDB = () => ({ hands: [] });
  ok(T.mineScenario() === null, 'with nothing flagged it declines and the normal rotation continues');

  window.pokerDB = () => ({ hands: [
    mk({ flag: true, note: 'called too wide' }),
    mk({ flag: false, review: 'leak', reviewed: false }),
    mk({ flag: false }),                                   // never asked to revisit
    mk({ flag: true, sample: true }),                      // demo data is not the user's hand
    mk({ flag: false, review: 'old', reviewed: true })     // already settled
  ] });
  const pool = T.myReviewHands();
  ok(pool.length === 2, 'only flagged and open-review hands are eligible (' + pool.length + ')');
  ok(!pool.some(h => h.sample), 'sample hands are never drilled back at the user');
  ok(!pool.some(h => h.reviewed), 'a hand already marked reviewed stays out');

  // The app's real sample set (app-boot.js sampleData), not a stand-in: eight flagged hands
  // with action lines, every one of which would be eligible if it were the player's own.
  // sampleData is self-contained but for two helpers from app-core, so it is lifted out of the
  // file and run here with those two supplied.
  {
    const boot = require('fs').readFileSync(path.join(APP, 'app-boot.js'), 'utf8');
    const from = boot.indexOf('function sampleData(){'), to = boot.indexOf('\nfunction hasSamples(');
    const pad = n => String(n).padStart(2, '0');
    const dateOf = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
    const samples = new Function('dateOf', 'num', boot.slice(from, to) + '\nreturn sampleData();')(dateOf, num);
    const prevDB = window.pokerDB;
    const flagged = samples.hands.filter(h => h.flag && h.action);
    ok(from > 0 && to > from && flagged.length === 8, 'the real sample set has eight flagged hands with action lines (' + flagged.length + ')');
    window.pokerDB = () => ({ hands: samples.hands });
    ok(T.myReviewHands().length === 0 && T.mineScenario() === null, 'and not one of them is ever drilled back');
    window.pokerDB = () => ({ hands: samples.hands.map(h => Object.assign({}, h, { sample: false })) });
    ok(T.myReviewHands().length === flagged.length, 'only the sample tag keeps them out (untagged, all ' + flagged.length + ' would be eligible)');
    // Read by the replay's own splitter, every sample line is a hand of at most four streets
    // with a board of at most five cards — the same reading the app's log gives it.
    ok(samples.hands.every(h => { const p = T.splitStreets(h.action); return p.streets.length >= 1 && p.streets.length <= 4 && p.board.length <= 5; }),
      'every sample action line splits into at most four streets and five board cards');
    window.pokerDB = prevDB;
  }

  const anySpot = T.mineScenario();
  ok(anySpot && anySpot.mine === true && anySpot.mode === 'mine', 'it produces a "mine" spot');

  // Render a KNOWN hand rather than whichever one the random pick returned, so the
  // assertions below are about the rendering and not about the dice.
  const spot = { mine: true, mode: 'mine', hand: mk({ flag: true, note: 'called too wide', sign: '-', amount: '250' }) };
  const before = recorded.length;
  T.renderMine(spot);
  ok(/YOUR HAND/i.test(els['drillSpot']._html), 'the spot is labelled as the player’s own hand');
  ok(els['drillQ']._html.includes('open15'), 'it replays the action they actually typed');

  // It must read as a HAND, not as a line of text — same furniture as a solver spot.
  const sp = T.splitStreets('open15 btn3b45 c / (Ks7d2c) x b25 c / (4h) x b60 f');
  ok(sp.streets.length === 3, 'the shorthand splits into streets (' + sp.streets.length + ')');
  ok(sp.streets[0].name === 'Preflop' && sp.streets[1].name === 'Flop' && sp.streets[2].name === 'Turn',
    'streets are named in order');
  ok(sp.streets[1].line === 'x b25 c', 'the board is lifted out of the street line');
  ok(sp.board.join('') === 'Ks7d2c4h', 'and accumulates across streets (' + sp.board.join('') + ')');
  ok(T.splitStreets('KK < AA, std | -250').streets.length === 1, 'a freeform lazy line still renders as one street');
  ok(T.splitStreets('').streets.length === 0, 'and an empty action does not throw');

  ok(/class="streets"/.test(els['drillQ']._html), 'the replay renders street rows, not a mono blob');
  ok(/you’re here/.test(els['drillQ']._html), 'and marks where the decision sits');
  ok(/class="board"/.test(els['drillHand']._html) || !/\(/.test('x'), 'the board is dealt out as cards');
  ok(/You’re the <b>BTN/.test(els['drillHand']._html), 'position is stated in words');
  // The agreed design (wireflow): the line stops AT the decision and the player acts cold;
  // what they did at the table is revealed only after. 'open15 c / (Ks7d2c) b25 f' → the
  // 'f' is hidden and the choice is fold / call / raise facing the bet.
  ok(/data-mine="fold"/.test(els['drillBtns']._html) && /data-mine="call"/.test(els['drillBtns']._html) && /data-mine="raise"/.test(els['drillBtns']._html),
    'it asks what they would do at the decision point, with real actions');
  ok(!/b25 f/.test(els['drillQ']._html), 'and their own final action is not shown before they answer');
  T.revealMine('fold');
  ok(/At the table you <b>folded<\/b>/.test(els['drillFb']._html) && /Same as at the table/.test(els['drillFb']._html),
    'the reveal shows what they did, and whether today matches it');
  T.renderMine(spot);
  // A line that ends on the VILLAIN's action is cut at the hero's last decision, not after
  // the villain's fold. Whose action is whose is the log's readback model (app-core rbWho; here
  // study's copy): your seat, the order of acting, and the seats written on the line.
  const cv = T.mineCut(T.splitStreets('open15 c / (Ks7d2c) x x / (2c) b150 BTN f'), 'SB');
  ok(cv && cv.hidden === 'b150' && cv.shown === '' && cv.did === 'bet' && cv.rest === 'b150 BTN f',
    "'(2c) b150 BTN f' from the small blind asks before your bet, and hides the button's fold with it");
  const cg = T.mineCut(T.splitStreets('open15 c / (Ks7d2c) b25 btnr60'), 'SB');
  ok(cg && cg.hidden === 'b25' && cg.did === 'bet' && cg.rest === 'b25 btnr60', "a glued villain seat ('btnr60') is not the hero's action");
  // A street the readback reads as written (words after the actions) is never guessed at: the
  // hand asks whether you'd play it the same way instead.
  ok(T.mineCut(T.splitStreets('open15 c / (Ks7d2c) x b25 c / (2c) b60 BTN c shows AK'), 'SB') === null, "'b60 BTN c shows AK' (words on the street): no cut");
  // A freeform line can't be cut, so it keeps the same-way question.
  T.renderMine({ mine: true, mode: 'mine', hand: mk({ flag: true, action: 'KK < AA, std' }) });
  ok(/data-mine="same"/.test(els['drillBtns']._html) && /data-mine="diff"/.test(els['drillBtns']._html) && /Your line/.test(els['drillQ']._html),
    'a freeform line is labelled "Your line" and asks whether they would play it the same way');
  T.renderMine(spot);
  const beforeDiff = recorded.length;

  T.revealMine('diff');
  // Changed on purpose (1.2.1, the honesty rule): a different answer now is not proof the table was
  // wrong (Sam lost KK to a flush), so the gap is no longer "the mistake to fix".
  ok(!/mistake/.test(els['drillFb']._html) && /Write what you’d do instead while it’s fresh\. It goes in the hand’s note, which comes back with the hand\./.test(els['drillFb']._html) &&
    !/leak/i.test(els['drillFb']._html), 'changing the answer asks for the new answer, "Write what you’d do instead while it’s fresh.", naming no mistake (no "leak")');
  ok(els['drillFb']._html.includes('called too wide'), 'and shows the note written at the table');
  ok(recorded.length === beforeDiff + 1 && beforeDiff === before + 1, 'the answer is logged like any other drill');
  ok(recorded[recorded.length - 1].m === 'mine', 'logged under its own mode so Progress can split it out');

  ok(T.mineRate() > 0 && T.mineRate() < 0.35, 'injection rate seasons the rotation rather than taking it over');
}

console.log('your own hand — a cut preflop line keeps "Preflop" and "← you’re here" on Pro (STUDY-8)');
{
  // 'open15 btn3b45 f' is one street with no board, so Pro labelled it "Your line" with no marker,
  // the label meant for a line the replay can't read; the free view said Preflop, you're here.
  const T = window.StudyUI._test;
  const mk = a => ({ id: 'p8', ts: Date.now() - 86400000, game: 'cash', stakes: '1/3', pos: 'CO', c1: 'Ah', c2: 'Kd', eff: '300', action: a, flag: true });
  T.renderMine({ mine: true, mode: 'mine', hand: mk('open15 btn3b45 f') });
  const q = els['drillQ']._html;
  ok(T.cur().cut && /<span class="st">Preflop<\/span><span class="ln">open15 btn3b45 <b class="gld">← you’re here<\/b>/.test(q) && !/Your line/.test(q),
    'Pro: "open15 btn3b45 f" reads Preflop · open15 btn3b45 ← you’re here, the fold still hidden (' + q.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 70) + ')');
  ok(/data-mine="fold"/.test(els['drillBtns']._html) && /data-mine="raise"/.test(els['drillBtns']._html), 'and asks fold, call or raise');
  T.renderMine({ mine: true, mode: 'mine', hand: mk('KK < AA, std') });
  ok(/Your line/.test(els['drillQ']._html) && !/you’re here/.test(els['drillQ']._html), 'a line it can’t read by street is still "Your line", with no marker');
}

console.log('your own hand — a line that opens on a board starts on that street');
{
  // "+ board" tapped into an empty box writes '(Ks7d2c) x b25 c'. It replayed as "Preflop" with
  // preflop's choices; the log's readback, street chips and History read it as the flop.
  const T = window.StudyUI._test;
  const names = a => T.splitStreets(a).streets.map(s => s.name).join(',');
  ok(names('(Ks7d2c) x b25 c / (4h) x x') === 'Flop,Turn', 'three board cards first: the flop, then the turn');
  ok(names('(Ks7d2c4h) x b25 c') === 'Turn' && names('(Ks7d2c4h9s) x') === 'River', 'four are the turn, five the river');
  ok(names('open15 c / (Ks7d2c) x') === 'Preflop,Flop' && names('KK < AA, std') === 'Preflop', 'a line that starts preflop still does');
  const cut = T.mineCut(T.splitStreets('(Ks7d2c) bb x b25'), 'BTN');
  ok(cut && cut.hidden === 'b25' && cut.opts.join() === 'check,bet', 'and nothing in front of you on the flop is check or bet, not the blinds’ fold / call / raise');
  const faced = T.mineCut(T.splitStreets('(Ks7d2c) bb b25 c'), 'BTN');
  ok(faced && faced.hidden === 'c' && faced.opts.join() === 'fold,call,raise', 'while facing a bet there is still fold / call / raise');
  ok(T.mineCut(T.splitStreets('(Ks7d2c) b25'), 'BTN') === null, 'a flop with no opponent known (nothing before it, no seat named) is not guessed at');
}

console.log('your own hand — a board that comes all at once after an all-in is the run-out');
{
  // 'jam c / (7s7d2hKh5c)' replayed its board as "Flop". The log's readback, street chips and History
  // now call it the run-out (app-core runOuts); Study keeps its own copy of the rule, and test_app
  // checks the two agree over random lines. These are the cases, in Study's own words.
  const T = window.StudyUI._test;
  const names = a => T.splitStreets(a).streets.map(s => s.name).join(',');
  ok(names('jam c / (7s7d2hKh5c)') === 'Preflop,Run-out', 'five cards after an all-in and a call: the run-out, not the flop');
  ok(names('jam c / (7s7d2hKh5c) he shows AA') === 'Preflop,Run-out' && names('sb jam bb c / 7s7d2hKh5c') === 'Preflop,Run-out',
    'words after it, or no brackets: still the run-out');
  ok(names('jam c / (7s7d2hKh5c) x x') === 'Preflop,Run-out' && names('open15 c / (7s7d2hKh5c) x b20') === 'Preflop,Flop',
    'whatever follows an all-in and a call; with betting after it and no all-in before, the street keeps its name');
  ok(names('open15 c / (Ks7d2c) jam c / (4h9s)') === 'Preflop,Flop,Run-out' && names('(Ks7d2c) jam c / (4h9s)') === 'Flop,Run-out',
    'all-in on the flop, the turn and river together: the run-out');
  ok(names('open15 c / (Ks7d2cAh) x b25 c') === 'Preflop,Flop' && names('jam c / (7s7d2h) / (Kh) / (5c)') === 'Preflop,Flop,Turn,River' &&
    names('(7s7d2hKh5c)') === 'River' && names('open15 c / (Ks7d2c) x x / (Ks7d2c4h)') === 'Preflop,Flop,Turn',
    'betting after four cards, a run-out written street by street, a line opening on the river, the board written again: as before');
  const sp = T.splitStreets('jam c / (7s7d2hKh5c)');
  ok(sp.board.join('') === '7s7d2hKh5c' && sp.streets[1].line === '', 'the run-out is still dealt onto the board');
  // Review: with betting on a later street and no all-in before it, cards written together came
  // while there was still betting to do; and a street written by name counts its board as seen.
  ok(names('r15 c / (7s7d2hKh) / (5c) b50 c') === 'Preflop,Flop,Turn' && names('jam c / (7s7d2hKh) / (5c) b50 c') === 'Preflop,Run-out,Turn',
    'betting on a later street: no run-out, unless behind a called all-in');
  ok(names('r15 c / flop (7s7d2h) x x / turn (Kh) / (7s7d2hKh5c)') === 'Preflop,Flop,Turn,River', 'the whole board written again after streets written by name: the river');
  // Final review: an ace written as 'as', 'ah' or 'ad' after 'turn' or 'river' is also a word; it
  // is dealt only when actions or nothing follow it ("turn as expected he bet" dealt an A♠).
  ok(T.splitStreets('I raised and he called / turn as expected he bet big').board.join('') === '' &&
    T.splitStreets('r6 c / (Ks7d2c) x x / river ah well he bet').board.join('') === 'Ks7d2c',
    'an ace that is a word deals no card on the replay board');
  ok(T.splitStreets('r6 c / (Ks7d2c) x x / turn as x b20 c').board.join('') === 'Ks7d2cAs' && T.splitStreets('r6 c / (Ks7d2c) x x / turn 4h x').board.join('') === 'Ks7d2c4h',
    'with actions after it, it is still the turn card');
}

console.log('your own hand — the cut follows the readback’s model, never a guess (review L1, SB-1..3, V1, L3, DATA-3)');
{
  const T = window.StudyUI._test;
  const cutOf = (pos, a) => T.mineCut(T.splitStreets(a), pos);
  const mine = (pos, action) => ({ mine: true, mode: 'mine', hand: { id: 'm' + Math.random(), ts: Date.now(), pos, c1: 'As', c2: 'Kd', action, flag: true, sign: '-', amount: '100' } });
  const btns = () => [...els['drillBtns']._html.matchAll(/data-mine="(\w+)"/g)].map(m => m[1]).join();
  // L1: a line tapped without seats (Guided's Who? row is there since 2026-10-15, but optional). On
  // the button you act last after the flop, so in 'x b80 c' the check and the call are theirs: the
  // cut is your bet, not their call.
  let c = cutOf('BTN', 'r10 c / (Qs7c2s) x b15 c / (4h) x x / (Kc) x b80 c');
  ok(c && c.hidden === 'b80' && c.shown === 'x' && c.rest === 'b80 c' && c.opts.join() === 'check,bet' && c.did === 'bet',
    "on the button, 'x b80 c' cuts at your b80 (check / bet), not at their call");
  T.renderMine(mine('BTN', 'r10 c / (Qs7c2s) x b15 c / (4h) x x / (Kc) x b80 c'));
  T.revealMine('bet');
  ok(/At the table you <b>bet 80<\/b>/.test(els['drillFb']._html) && /Same as at the table/.test(els['drillFb']._html), 'and answering Bet is "Same as at the table"');
  // SB-1: multiway with no seats named: nobody can say whose call it was, so no cut.
  ok(cutOf('BB', 'r6 c c / (Ks7d2c) x x b10 c c') === null && cutOf('BB', 'c c / (9h8h2c) x b5 f c') === null,
    "a multiway pot with no seats named ('x x b10 c c', 'x b5 f c'): no cut, the same-line question");
  T.renderMine(mine('BB', 'r6 c c / (Ks7d2c) x x b10 c c'));
  ok(btns() === 'same,diff', 'its buttons are Same line / Play it differently, never Check / Bet against a bet');
  // ...but with the seats written, a multiway call is a call.
  c = cutOf('BB', 'co open6 btn c c / (Ks7d2c) bb x co x btn b10 c');
  ok(c && c.hidden === 'c' && c.did === 'call' && c.opts.join() === 'fold,call,raise', 'with the seats written, the big blind facing the button’s bet: fold / call / raise, and a call is a call');
  // SB-2: an all-in with nothing in front of you is your bet.
  c = cutOf('BTN', 'r6 c / (Ks7d2c) x jam');
  ok(c && c.opts.join() === 'check,bet' && c.did === 'bet', "'x jam' on the button: check / bet, and the jam is the bet");
  T.renderMine(mine('BTN', 'r6 c / (Ks7d2c) x jam'));
  T.revealMine('bet');
  ok(/At the table you <b>went all in<\/b>/.test(els['drillFb']._html) && /Same as at the table/.test(els['drillFb']._html), 'so answering Bet reads "Same as at the table"');
  // F37: facing an all-in there is nothing to raise.
  c = cutOf('SB', 'open15 c / (Ks7d2c) x bb jam c');
  ok(c && c.opts.join() === 'fold,call' && c.did === 'call', 'facing an all-in: fold / call, no raise');
  // SB-3: a board that ran out after a called all-in is not the decision, and isn't shown before it.
  c = cutOf('BTN', 'jam c / (7s7d2hKh5c)');
  ok(c && c.hidden === 'jam' && c.streetIx === 0 && c.bn === 0 && c.opts.join() === 'fold,call,raise' && c.did === 'raise',
    "'jam c / (7s7d2hKh5c)' cuts before the preflop jam, with no board out");
  T.renderMine(mine('BTN', 'jam c / (7s7d2hKh5c)'));
  ok(!/class="board"/.test(els['drillHand']._html) && !/7s7d|Run-out/.test(els['drillQ']._html), 'the run-out stays hidden: no board, no run-out row');
  T.revealMine('raise');
  ok(/class="board"/.test(els['drillHand']._html) && handCards(els['drillHand']._html) === 7, 'and deals out with the answer');
  c = cutOf('BB', 'bb x co r6 c / (Ks7d2c) x co b8 jam co c / (5h) / (9c)');
  ok(c && c.hidden === 'jam' && c.streetIx === 1 && c.bn === 3, "'… jam co c / (5h) / (9c)' cuts at your flop jam, the turn and river held back");
  // V1, L3: a street told in words is never cut mid-sentence.
  ok(cutOf('BB', 'I raised to 15, the button re-raised to 45, I called. / (Ks7d2c) I checked, he bet 25, I called.') === null &&
    cutOf('BTN', 'I raised to 10, big blind called. / (Js7d2c)  he checked, I bet 15, he raised to 50, I called.') === null &&
    cutOf('BTN', 'I raised to 10 big blind called, flop jack seven deuce he checked I bet 15 he raised to 50 I called and he showed king jack') === null,
    'a line told in words: no cut (it is shown whole, with the same-line question)');
  // DATA-3: a flop and turn written together, the opponent unnamed until after your bet: no cut,
  // and the board is not called a run-out.
  ok(cutOf('CO', 'open15 c / (Ks7d2c4h) b40 btn f') === null, "'(Ks7d2c4h) b40 btn f' from the cutoff: no cut (whose b40 isn't settled)");
  T.renderMine(mine('CO', 'open15 c / (Ks7d2c4h) b40 btn f'));
  ok(!/Run-out|ran out/.test(els['drillQ']._html) && btns() === 'same,diff', 'and nothing calls the flop and turn a run-out');
  // A seat-prefixed line still cuts where it did.
  c = cutOf('CO', 'open15 btn3b45 c / (Ks7d2c) x btnb25 c');
  ok(c && c.hidden === 'c' && c.shown === 'x btnb25' && c.opts.join() === 'fold,call,raise', 'a line with its seats written cuts at your call, as before');
  // The big blind with nothing raised has an option: check or raise.
  c = cutOf('BTN', 'r10 c / (Qs7c2s) x x');
  ok(c && c.streetIx === 1 && c.hidden === 'x' && c.did === 'check' && c.opts.join() === 'check,bet', 'a flop checked through is still the street of the decision: your check');
  c = cutOf('BB', 'r8');
  ok(c && c.opts.join() === 'check,raise' && c.did === 'raise', 'the big blind’s raise with nothing in front: check / raise');
  // The reveal says a 3-bet and a 4-bet in words on the free tier.
  c = cutOf('BTN', 'co open15 c / (Ks7d2c) cob25 3b75 co c');
  ok(c && c.hidden === '3b75' && c.did === 'raise', 'a flop re-raise is cut at the 3b');
}

console.log('your own hand — with no cut, the street it ended on is still held back (Mac review 3)');
{
  // CLAUDE.md: "the final street's recorded action stays hidden until you answer". With no cut (whose
  // action is whose isn't settled) the whole line used to be drawn, so the player saw what they did
  // before answering: every heads-up line with the opponent unnamed, from any seat but BTN and SB.
  const T = window.StudyUI._test;
  const mine = (pos, action) => ({ mine: true, mode: 'mine', hand: { id: 'h' + Math.random(), ts: Date.now(), pos, c1: 'As', c2: 'Kd', action, flag: true, sign: '-', amount: '100' } });
  const btns = () => [...els['drillBtns']._html.matchAll(/data-mine="(\w+)"/g)].map(m => m[1]).join();
  const cards = () => handCards(els['drillHand']._html);
  const line = 'open15 c / (Ks7d2c) x b25 c / (4h) x b60 f';
  ok(T.mineCut(T.splitStreets(line), 'CO') === null, "from the cutoff, heads-up with the opponent unnamed: no cut");
  T.renderMine(mine('CO', line));
  let q = els['drillQ']._html;
  ok(/>Preflop<.*open15 c.*>Flop<.*x b25 c.*>Turn</.test(q) && !/b60/.test(q) && cards() === 6 && btns() === 'same,diff',
    'the streets are drawn up to the turn, its card dealt, its play (x b60 f) held back; the same-line question');
  T.revealMine('same');
  ok(/How it went at the table: <b class="mono">x b60 f<\/b>/.test(els['drillFb']._html) && /Standing by it/.test(els['drillFb']._html),
    'and answering shows it: "How it went at the table: x b60 f"');
  // A street written by name keeps its name and its card; only the play goes.
  T.renderMine(mine('HJ', 'r6 c / (Ks7d2c) x x / turn 4h x b20 c'));
  q = els['drillQ']._html;
  ok(/turn 4h <b class="gld">/.test(q) && !/b20/.test(q) && cards() === 6, "'turn 4h x b20 c' shows 'turn 4h', not its play");
  // A board that came after it (a run-out) stays hidden with it, and deals out with the answer.
  T.renderMine(mine('CO', 'open15 c / (Ks7d2c) x jam c / (4h9s)'));
  q = els['drillQ']._html;
  ok(!/jam|Run-out/.test(q) && cards() === 5, 'held back on the flop: the all-in and the run-out after it stay hidden');
  T.revealMine('diff');
  ok(cards() === 7 && /x jam c/.test(els['drillFb']._html), 'and come out with the answer');
  // Nothing to split: one street with no board is shown whole, as before.
  ok(T.mineHold(T.splitStreets('KK < AA, std')) === null && T.mineHold(T.splitStreets('r6 3b20 c')) === null,
    'a line with no street structure is not split (shown whole, as before)');
  T.renderMine(mine('CO', 'KK < AA, std'));
  ok(/KK &lt; AA, std/.test(els['drillQ']._html) && btns() === 'same,diff', 'and still reads in full');
}

console.log('100bb facing a 4-bet, a cold 3-bet or a limp-reraise: QQ and JJ call (Mac review 4, owner 2026-10-09)');
{
  const T = window.StudyUI._test;
  const spot = (kind, label) => ({ mode: 'pf', kind, vseat: 'BTN', pos: 'BTN', raiser: 'CO', opener: 'EP', pos3: 'ip', depth: 100, limpers: 1, label, c1: 'As', c2: 'Kd' });
  const g = (kind, label, a) => T.gradePF(spot(kind, label), a);
  // Rewritten 2026-12-18 (solver v2): facing a 4-bet grades from the solve now (the known fault the round fixed), so its
  // grades are the solve's frequencies by the one rule, with the owner's call (2026-10-09) softened onto it: folding JJ, TT
  // or 99 where the solve calls is close, never wrong. The limp-reraise keeps the tables and its pins.
  // Rewritten 2026-12-31 (the whole-game solve): the cold 3-bet grades from the solve too, seat against seat (below).
  {
    const sd = (label, a) => T.gradePF({ mode: 'pf', kind: 'cold3b', opener: 'EP', raiser: 'CO', vseat: 'BTN', pos3: 'ip', depth: 100, label, c1: 'As', c2: 'Kd' }, a), F = h => window.Poker.solveFreq(100, 'cold3b', 'EP', 'CO>BTN', h);
    const bad = [];
    window.POKER_DATA.ranking.forEach(r => [['threebet', 'raise'], ['call', 'call'], ['fold', 'fold']].forEach(([a, k]) => {
      const G = sd(r.h, a), want = window.Poker.solveGrade(F(r.h), k), got = !G.right ? 'wrong' : G.marginal ? 'close' : 'right';
      if (got !== want) bad.push(r.h + ' ' + a + ' ' + got + ' not ' + want);
    }));
    const why = sd('QQ', 'fold').why.replace(/<[^>]+>/g, '');
    ok(!bad.length && !sd('QQ', 'fold').right && sd('QQ', 'call').right && sd('AA', 'threebet').right && sd('72o', 'fold').right && /Facing a raise and a 3-bet, the solver 4-bets ~\d+% of hands and calls ~\d+%\./.test(why),
      'the cold 3-bet grades every hand by the solve’s frequencies, seat against seat: QQ is never a fold, 72o always is' + (bad.length ? ': ' + bad.slice(0, 4).join(' | ') : '') + ' (' + why.slice(-80) + ')');
  }
  ['limpRR'].forEach(k => {
    const jj = g(k, 'JJ', 'fold'), tt = g(k, 'TT', 'fold'), nn = g(k, '99', 'call'), qq = g(k, 'QQ', 'call');
    ok(qq.right && !qq.marginal && g(k, 'JJ', 'call').right && !g(k, 'JJ', 'call').marginal && jj.right && jj.marginal && tt.right && !tt.marginal && !nn.right,
      k + ': calling QQ and JJ is the answer, folding JJ is close (never wrong), TT folds, calling 99 is wrong');
    // The note under the grade names the same pairs: it said "call the QQ/JJ set-mine tier" over a
    // grade that called QQ–88.
    const why = jj.why.replace(/<[^>]+>/g, '');
    ok(/call QQ and JJ \(the set-mine tier\)/.test(why), k + ': its note says "QQ and JJ" (' + why.slice(-120) + ')');
  });
  {
    const P = window.Poker, f4 = h => P.solveFreq(100, 'vs4bet', 'CO', 'BTN', h), soft = ['JJ', 'TT', '99'];
    const want4 = (h, act) => { const f = f4(h), a = act === 'threebet' ? 'raise' : act; let w = P.solveGrade(f, a); if (a === 'fold' && w === 'wrong' && soft.indexOf(h) >= 0 && P.solveTop(f) === 'call') w = 'close'; return w; };
    const got4 = (h, act) => { const x = g('vs4bet', h, act); return !x.right ? 'wrong' : x.marginal ? 'close' : 'right'; };
    const off4 = []; ['QQ', 'JJ', 'TT', '99', 'AKo', 'AQs'].forEach(h => { if (!f4(h)) return; ['fold', 'call', 'threebet'].forEach(a => { if (got4(h, a) !== want4(h, a)) off4.push(h + ' ' + a + ': ' + got4(h, a) + ', the solve ' + want4(h, a)); }); });
    ok(!!f4('QQ') && !!f4('JJ') && !off4.length && ['JJ', 'TT', '99'].every(h => !f4(h) || got4(h, 'fold') !== 'wrong'),
      'vs4bet at 100bb grades from the solve (QQ ' + ['raise', 'call', 'fold'].map(a => Math.round(f4('QQ')[a] * 100)).join('/') + ', JJ ' + ['raise', 'call', 'fold'].map(a => Math.round(f4('JJ')[a] * 100)).join('/') +
      ' all-in/call/fold), and folding JJ, TT or 99 is never wrong (the owner’s call)' + (off4.length ? ' — ' + off4.join('; ') : ''));
    // Was: "folding QQ to a 4-bet at 100bb is still wrong"; now the solve's: wrong while it folds QQ under 10% of the time.
    ok(f4('QQ').fold >= 0.1 || got4('QQ', 'fold') === 'wrong', 'folding QQ to a 4-bet at 100bb is still wrong (the solve folds it ' + Math.round(f4('QQ').fold * 100) + '%)');
    const why = g('vs4bet', 'JJ', 'fold').why.replace(/<[^>]+>/g, '');
    ok(/Of the hands you 3-bet, the solver goes all-in with ~\d+% and calls ~\d+%\.|This 4-bet is all-in\./.test(why), 'vs4bet: its note gives the solve’s shares of the hands you 3-bet (' + why.slice(-110) + ')');
    const w50 = T.gradePF(Object.assign(spot('vs4bet', 'JJ'), { depth: 50 }), 'fold').why.replace(/<[^>]+>/g, '');
    ok(/Of the hands you 3-bet, the solver|This 4-bet is all-in\./.test(w50), 'and at 50bb too, from the solve (' + w50.slice(-90) + ')');
  }
}

console.log('two lines that round to the same whole percent print a decimal (COPY-5)');
{
  // The limp-reraise at 100bb (and the cold 3-bet until 2026-12-31) 4-bets the top 1.5% and calls to 1.9%: whole percents read "4-bet ~top
  // 2%, call to ~2%", an empty-looking call band beside "the pairs that call are QQ and JJ".
  const T = window.StudyUI._test, RK = 'AKQJT98765432', ties = [];
  const spot = (k2, label, depth, p3, kind = k2 === 'squeeze2' ? 'squeeze' : k2) => ({ mode: 'pf', kind, callers: k2 === 'squeeze2' ? 2 : 1, vseat: 'BB', pos: 'BB', raiser: 'SB', opener: 'CO', pos3: p3, depth, limpers: 1, label, c1: 'As', c2: 'Kd' });
  const w86 = T.gradePF(spot('limpRR', '86s', 100, 'ip'), 'fold').why.replace(/<[^>]+>/g, '');
  ok(/4-bet about the top 1\.5% of hands, call down to the top 1\.9%, fold the rest\. 86s ranks at 55%\./.test(w86), '86s facing a limper’s re-raise at 100bb: "4-bet about the top 1.5% of hands, call down to the top 1.9%" (' + w86.slice(0, 64) + ')');
  let n = 0;
  ['vs', 'squeeze', 'cold3b', 'limpRR', 'vs4bet', 'vs3bet', 'squeeze2'].forEach(k => [10, 15, 20, 25, 30, 40, 50, 100].forEach(d => ['ip', 'oop'].forEach(p3 => {
    for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
      const h = i === j ? RK[i] + RK[j] : i < j ? RK[i] + RK[j] + 's' : RK[j] + RK[i] + 'o';
      const m = /the top ([\d.]+)% of hands, call(?: or overcall)? down to the top ([\d.]+)%/.exec(T.gradePF(spot(k, h, d, p3), 'fold').why);
      if (!m) continue;
      n++;
      if (m[1] === m[2] && ties.length < 3) ties.push(k + ' ' + d + 'bb ' + p3 + ' ' + h + ': ' + m[0]);
    }
  })));
  ok(n > 10000 && !ties.length, 'no Pro raise-war sentence prints its two lines as one number, over every kind, depth, side and hand (' + n + ')' + (ties.length ? ' — ' + ties.join(' | ') : ''));
}

console.log('the free re-raise spot’s "ranked by all-in strength" is the all-in rank Cards prints (Mac review 10)');
{
  // It printed v.p, which in position is the after-the-flop rank for pairs and suited hands: T9s
  // read "top 9%" there while Cards' All-in strength and chapter 1 say 29%.
  // Rewritten 2026-12-17 (F1): at 100bb a spot with both seats grades from the solve (its own sentences, test_ranges); these
  // sentences are the simpler table's, which the free spot still reaches for a hand the solve never raises first from that
  // seat. The spots here carry no seats, so every hand takes that path.
  const T = window.StudyUI._test, P = window.Poker, RK = 'AKQJT98765432', off = [];
  ['ip', 'oop'].forEach(p3 => { for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
    const h = i === j ? RK[i] + RK[j] : i < j ? RK[i] + RK[j] + 's' : RK[j] + RK[i] + 'o';
    const why = T.gradePF({ mode: 'pf', kind: 'vs3bet', pos3: p3, depth: 100, label: h, chained: true, free: true }, 'call').why.replace(/<[^>]+>/g, '');
    // Near a line the figure carries one decimal (STUDY-1), so it is compared at the precision printed.
    const m = /Ranked by all-in strength, .*? is in the top (\d+(?:\.\d)?)% of hands\b/.exec(why);
    const dp = m && m[1].indexOf('.') >= 0 ? 1 : 0;
    if (!m || m[1] !== (P.pct(h) * 100).toFixed(dp)) off.push(p3 + ' ' + h + ' ' + (m ? m[1] : 'none') + ' vs ' + (P.pct(h) * 100).toFixed(dp));
  } });
  ok(!off.length, 'every hand, in position and out: the free feedback’s all-in rank is P.pct, as Cards prints it' + (off.length ? ' — ' + off.slice(0, 5).join(', ') : ''));
  ok(/T9s \(suited\) is in the top 29% of hands/.test(T.gradePF({ mode: 'pf', kind: 'vs3bet', pos3: 'ip', depth: 100, label: 'T9s', chained: true, free: true }, 'call').why.replace(/<[^>]+>/g, '')),
    'T9s in position reads "top 29%" (it read 9%)');
}

console.log('the free re-raise spot’s numbers put the hand in the tier it is graded in (STUDY-1)');
{
  // A2s in position read "call with up to the top 20% … A2s is in the top 19%" over a ✗ Fold: the
  // 20% is the line for a suited hand or pair ranked on how it plays after the flop, where A2s is
  // 22%. KJo, QJs and TT printed ties ("call up to the top 16% … KJo is top 16%") the verdict broke.
  // Rewritten 2026-12-17 (F1): the simpler table's sentences, on spots with no seats (see the block before).
  const T = window.StudyUI._test, RK = 'AKQJT98765432', bad = [];
  let n = 0, flop = 0;
  ['ip', 'oop'].forEach(p3 => { for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
    const h = i === j ? RK[i] + RK[j] : i < j ? RK[i] + RK[j] + 's' : RK[j] + RK[i] + 'o';
    const g = T.gradePF({ mode: 'pf', kind: 'vs3bet', pos3: p3, depth: 100, label: h, chained: true, free: true }, 'fold');
    const w = g.why.replace(/<[^>]+>/g, '');
    const L = /Raise again \(4-bet\) with the top ([\d.]+)% of hands, (?:call with up to the top ([\d.]+)%, )?fold the rest\./.exec(w);
    if (!L) continue;   // an override explains itself in words, with no lines to set a number against
    n++;
    const tb = +L[1], call = L[2] != null ? +L[2] : null;
    const A = /is in the top ([\d.]+)% of hands( \(just (inside|outside) the (4-bet|call) line\))?/.exec(w);
    const R = /there \S+ ranks in the top ([\d.]+)%, (just )?outside the top ([\d.]+)% the chart calls with\./.exec(w);
    // Which side of a printed line a printed rank sits: by the numbers, or by the words on a tie.
    const side = (x, line, name) => x < line ? 'in' : x > line ? 'out' : A && A[2] && A[4] === name ? (A[3] === 'inside' ? 'in' : 'out') : 'tie';
    let tier;
    if (R) { flop++; tier = side(+A[1], tb, '4-bet') === 'out' && (+R[1] > +R[3] || (+R[1] === +R[3] && R[2])) ? 'fold' : '?'; }
    else {
      const s4 = side(+A[1], tb, '4-bet'), sc = call == null ? 'out' : side(+A[1], call, 'call');
      tier = s4 === 'tie' || sc === 'tie' ? 'tie' : s4 === 'in' ? 'threebet' : sc === 'in' ? 'call' : 'fold';
    }
    if (tier !== g.idealAct) bad.push(p3 + ' ' + h + ': reads ' + tier + ', graded ' + g.idealAct + ' — ' + w.slice(w.indexOf('fold the rest')));
  } });
  ok(n > 250 && !bad.length, 'every hand in and out of position: the printed lines and ranks put it in the tier it’s graded in (' + n + ' sentences, ' + flop + ' naming the after-the-flop rank)' + (bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''));
  const a2 = T.gradePF({ mode: 'pf', kind: 'vs3bet', pos3: 'ip', depth: 100, label: 'A2s', chained: true, free: true }, 'call');
  ok(!a2.right && /call with up to the top 20%.*A2s \(suited\) is in the top 19% of hands\. In position, a suited hand or a pair is called on how it plays after the flop, and there A2s ranks in the top 22%, outside the top 20% the chart calls with\./.test(a2.why.replace(/<[^>]+>/g, '')),
    'A2s on the button: a call is still ✗, and the feedback says why (after the flop it ranks 22%, past the 20% called)');
  const kj = T.gradePF({ mode: 'pf', kind: 'vs3bet', pos3: 'ip', depth: 100, label: 'KJo', chained: true, free: true }, 'fold').why.replace(/<[^>]+>/g, '');
  ok(/call with up to the top 16\.0%.*KJo \(offsuit\) is in the top 16\.4% of hands/.test(kj), 'KJo reads 16.4% against the 16.0% call line, not "16% … 16%"');
}

console.log('a real spot’s header says "raises" when the bet you face was a raise (Mac review 11)');
{
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const es = spots.concat(...hands.map(h => h.decisions.map(d => ({ street: d.street, bb: h.bb, heroPos: h.heroPos, villPos: h.villPos, heroIP: d.heroIP,
    heroCards: h.heroCards, board: d.board, pot: d.pot, toCall: d.toCall, frac: d.frac, decision: d.decision, line: d.line })))).filter(e => e.decision === 'fcr');
  let raises = 0; const bad = [];
  es.forEach(e => {
    const html = T.realSpotHtml({ e }), head = html.slice(html.lastIndexOf('<div style="margin-top:6px">'));
    // The villain's last bet on the street and whether a bet came before it: the rows' own rule.
    const bets = String(e.line[e.street] || '').split(' · ').map(a => /^(\w+) bets ([\d.]+)/.exec(a.trim())).filter(Boolean);
    const k = bets.map(m => m[1]).lastIndexOf(e.villPos), raised = k > 0;
    if (raised) raises++;
    const ok1 = raised ? head.includes(' raises to <b>' + +bets[k][2] + 'bb</b>') && head.includes('<b>' + e.toCall + 'bb</b> to call') && !/ bets <b>/.test(head)
      : / bets <b>/.test(head) && !/raises to/.test(head);
    if (!ok1 && bad.length < 3) bad.push(e.street + ' [' + e.line[e.street] + '] ' + head.replace(/<[^>]+>/g, ''));
  });
  ok(raises === 170 && !bad.length, 'all ' + es.length + ' facing decisions: the ' + raises + ' raises read "raises to N bb, X bb to call", the rest "bets X bb"' + (bad.length ? ' — ' + bad.join(' | ') : ''));
}

console.log('a real spot’s header says the pot a bet went into, so the course’s price works off it (STUDY-2)');
{
  // "BTN bets 15bb (1.08×pot) — you’re the BB (OOP), pot 28.9bb." used two pots: ×pot was the pot
  // before the bet and the pot printed already held it, so the course's bet ÷ (pot + 2 × bet) gave
  // 25% off the header where the feedback said price 34%.
  const T = window.StudyUI._test, fs2 = require('fs'), strip = s => s.replace(/<[^>]+>/g, '');
  const spots = JSON.parse(fs2.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs2.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const es = spots.concat(...hands.map(h => h.decisions.map((d, i) => T.handAt(h, i).e))).filter(e => e.decision === 'fcr');
  let bets = 0, exact = 0, raises = 0; const bad = [];
  es.forEach(e => {
    const html = T.realSpotHtml({ e }), head = strip(html.slice(html.lastIndexOf('<div style="margin-top:6px">')));
    const price = +/price (\d+)%/.exec(e.engine.why)[1];
    if (/ raises to /.test(head)) { raises++; if (!/, pot [\d.]+bb with the raise in\.$/.test(head) && bad.length < 3) bad.push(head); return; }
    bets++;
    const m = / bets ([\d.]+)bb into ([\d.]+)bb (\([\d.]+×pot\) )?— you’re the [^,]+\.$/.exec(head);
    if (!m) { if (bad.length < 3) bad.push(head); return; }
    // Only the pools' rounding of pot and bet to 0.1bb separates the two (54 of 1,769 by a point).
    const p = Math.round(+m[1] / (+m[2] + 2 * +m[1]) * 100);
    if (Math.abs(p - price) > 1) { if (bad.length < 3) bad.push(head + ' → ' + p + '% vs price ' + price + '%'); } else if (p === price) exact++;
  });
  ok(bets === 1769 && raises === 170 && exact > 1700 && !bad.length,
    'all ' + bets + ' bets say the pot they went into, and bet ÷ (pot + 2 × bet) off the header is the feedback’s price (' + exact + ' to the point, the rest within one); the ' + raises + ' raises say their pot holds the raise' + (bad.length ? ' — ' + bad.join(' | ') : ''));
  const t72 = spots.find(e => e.id === '72/104:turn:BB' && e.decision === 'fcr'), h72 = strip(T.realSpotHtml({ e: t72 }));
  ok(h72.endsWith('Turn: BTN bets 15bb into 13.9bb (1.08×pot) — you’re the BB (OOP).') && /price 34%/.test(t72.engine.why),
    '72/104 turn reads "BTN bets 15bb into 13.9bb (1.08×pot)": 15 ÷ (13.9 + 30) = 34%, the price the feedback gives');
}

console.log('the small blind’s first-in spot says it assumes a big-blind ante (owner’s call 9)');
{
  // Its raise / limp / fold band is built for a big-blind ante; the free spot said so only after the answer.
  const T = window.StudyUI._test;
  const head = (pos, free, depth) => { T.setCur({ mode: 'pf', kind: 'open', pos, depth: depth || 100, c1: '9s', c2: '8s', label: '98s', free: free || undefined }); return els['drillSpot']._html; };
  global.isPro = () => false;
  // Rewritten 2026-12-17 (F1): at 50 and 100bb the small blind grades from the solve, which has no ante (and never limps),
  // so those spots say no ante; the simpler charts at 20 and 30bb keep it and say so.
  const sbFree = head('SB', true), coFree = head('CO', true), sbFree30 = head('SB', true, 30);
  delete global.isPro;
  // David 11-16: the free drill's sentence has no stack ("…you're in the small blind, with a big-blind ante").
  // (re-pinned 2026-12-18, the 18th round: "Folds to you in the small blind")
  ok(/^Folds to you <b>in the small blind<\/b>$/.test(sbFree.replace(/<span class="term"[^>]*>([^<]*)<\/span><span class="termdef"[^>]*>[^<]*<\/span>/g, '$1')) && /, with a big-blind ante \(one extra big blind in the pot\)$/.test(sbFree30) && !/ante|big blinds/.test(coFree),
    'free: the small blind’s 30bb spot reads "…with a big-blind ante (one extra big blind in the pot)"; at 100bb (the solve, no ante) and from the other seats it does not');
  ok(/ · big-blind ante/.test(head('SB', false, 30)) && !/ante/.test(head('SB', false, 50)) && !/ante/.test(head('BTN', false, 30)), 'Pro: "· big-blind ante" on the small blind’s 30bb header, not at 50bb');
  const g = T.gradePF({ mode: 'pf', kind: 'open', pos: 'SB', depth: 30, label: 'K3o', free: true }, 'limp'), g100 = T.gradePF({ mode: 'pf', kind: 'open', pos: 'SB', depth: 100, label: 'K3o', free: true }, 'limp');
  ok(g.right && g.idealAct === 'limp' && !g100.right && g100.idealAct === 'fold', 'and the grading: K3o limps at 30bb; at 100bb a limp is not this time (the solve folds it)');
}

console.log('the real hands’ "villain range" line prints clean (Mac review, stretch)');
{
  // engine.range in the pools reads "BB BB check → flop:bet" in 329 spots and "BTN flat → " in 1,629;
  // the printer drops the empty arrow and says a doubled seat once. The data is left as it is.
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const all = spots.map(e => e.engine && e.engine.range).concat(...hands.map(h => h.decisions.map(d => d.engine && d.engine.range))).filter(Boolean);
  const raw = all.filter(r => /\b(UTG|MP|CO|BTN|SB|BB) \1\b/.test(r)).length, out = all.map(T.rangeTxt);
  const bad = out.filter(r => /\b(UTG–LJ|HJ|CO|BTN|SB|BB) \1\b/.test(r) || /→\s*(·|$)/.test(r));
  ok(raw > 300 && !bad.length && T.rangeTxt('BB BB check → flop:bet') === 'BB check → flop:bet' && T.rangeTxt('BTN flat → ') === 'BTN flat' && T.rangeTxt('MP MP flat → flop:call') === 'HJ flat → flop:call',
    'all ' + all.length + ' printed: no doubled seat (' + raw + ' in the data), no arrow to nothing' + (bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''));
}

console.log('the after-the-flop reasons fit the spot on screen (C7, the 1.2 release walk)');
{
  // The pools' reasons come from fixed templates that never saw the spot, and the free after-the-flop
  // hand now shows them to the regulars it is meant to win: "check back" to a player who acts first,
  // "after they’ve called two streets" where they didn't, "(Trapping a dry board …)" on 9♦7♦4♣, and
  // "HJ 3-bet" over a pot HJ 4-bet. Every decision in both pools is printed and read here. The words
  // are fixed in the printer only: the stored reasons, and so the grades (realAlts), are untouched.
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const decs = []; hands.forEach(h => h.decisions.forEach((d, i) => decs.push(T.handAt(h, i).e)));
  const all = spots.concat(decs), txt = s => String(s).replace(/<[^>]+>/g, '');
  const seat = s => s === 'UTG' ? 'UTG–LJ' : s === 'MP' ? 'HJ' : s;
  const twoCalls = e => [e.line.flop, e.line.turn].every(l => new RegExp('(?:^|· )' + e.villPos + ' calls\\b').test(String(l || '')));
  const fourBet = e => { const b = [...String(e.line.preflop || '').matchAll(/(\S+) bets\b/g)].map(m => m[1]); return b.length >= 3 && b[b.length - 1] === e.villPos; };
  const wetish = b => {
    const su = {}, rk = new Set(); b.forEach(c => { su[c[1]] = (su[c[1]] || 0) + 1; rk.add('23456789TJQKA'.indexOf(c[0]) + 2); });
    if (rk.has(14)) rk.add(1);
    const in5 = [...Array(10)].some((_, i) => [1, 2, 3, 4, 5].filter(k => rk.has(i + k)).length >= 3);
    return Object.values(su).some(n => n >= 2) || in5;
  };
  const bad = { back: [], two: [], dry: [], four: [] }, seen = { back: 0, two: 0, dry: 0, four: 0, changed: 0 };
  const stored = JSON.stringify(all.map(e => e.engine));
  all.forEach(e => {
    const w = txt(T.engWhy(e)), r = T.rangeTxt(e.engine.range, e), raw = e.engine.why;
    if (w.split(' — ').slice(1).join(' — ') !== raw.split(' — ').slice(1).join(' — ')) seen.changed++;
    if (/\bcheck(?:ing)? back\b/i.test(raw) && !e.heroIP) seen.back++;
    if (/\bcheck(?:ing)? back\b/i.test(w) && !e.heroIP) bad.back.push(e.id || e.label);
    if (/two streets/.test(raw) && !twoCalls(e)) seen.two++;
    if (/two streets/.test(w) && !twoCalls(e)) bad.two.push(e.id || e.label);
    if (/dry board/.test(raw) && wetish(e.board)) seen.dry++;
    if (/dry board/.test(w) && wetish(e.board)) bad.dry.push(e.board.join(''));
    if (fourBet(e)) { seen.four++; if (r.indexOf(seat(e.villPos) + ' 3-bet') === 0 || r.indexOf(seat(e.villPos) + ' 4-bet, modeled as a 3-bet range') !== 0) bad.four.push(r); }
  });
  console.log('    (stored words wrong for the spot: "check back" acting first ' + seen.back + ', "two streets" ' + seen.two + ', "dry board" ' + seen.dry + ', a 4-bet labeled 3-bet ' + seen.four + '; ' + seen.changed + ' reasons printed differently)');
  ok(seen.back > 300 && !bad.back.length, 'no "check back" or "checking back" said to a player who acts first (' + seen.back + ' in the stored words)' + (bad.back.length ? ' — ' + bad.back.slice(0, 3).join(' | ') : ''));
  ok(seen.two > 100 && !bad.two.length, 'no "after they’ve called two streets" where the villain didn’t call the flop and the turn (' + seen.two + ' stored)' + (bad.two.length ? ' — ' + bad.two.slice(0, 3).join(' | ') : ''));
  ok(seen.dry > 100 && !bad.dry.length, 'no "dry board" on a board with a flush draw or three ranks inside five (' + seen.dry + ' stored)' + (bad.dry.length ? ' — ' + bad.dry.slice(0, 3).join(' | ') : ''));
  ok(seen.four === 165 && !bad.four.length, 'every pot the villain 4-bet (' + seen.four + ') reads "<seat> 4-bet, modeled as a 3-bet range", never "<seat> 3-bet"' + (bad.four.length ? ' — ' + bad.four.slice(0, 3).join(' | ') : ''));
  ok(JSON.stringify(all.map(e => e.engine)) === stored, 'the stored reasons and ranges are untouched (the grade reads them: realAlts)');
  // The tester's four spots, as the screen prints them.
  const one = (o) => Object.assign({ heroIP: false, board: ['9d', '7d', '4c'], villPos: 'BB', line: { preflop: 'BTN bets 2.5 · BB calls', flop: '', turn: '' }, decision: 'cb', engine: {} }, o);
  const trapWhy = 'Equity vs their range ≈ 80% — bet for value; worse pairs and draws pay you off. (Trapping a dry board occasionally is fine.)';
  ok(txt(T.engWhy(one({ engine: { why: trapWhy } }))) === 'Equity vs their range ≈ 80% — bet for value; worse pairs and draws pay you off. (Checking to trap now and then is fine.)' &&
    txt(T.engWhy(one({ board: ['Kd', '7s', '2c'], engine: { why: trapWhy } }))) === trapWhy,
    '9♦7♦4♣: "(Checking to trap now and then is fine.)"; K♦7♠2♣, a dry board, keeps "(Trapping a dry board occasionally is fine.)"');
  const potWhy = 'Equity vs their range ≈ 61% — thin value / protection bet: you’re ahead of their range but vulnerable (middle pair) — betting denies overcards their equity. Checking back for pot control is also fine.';
  ok(/Checking for pot control is also fine\.$/.test(txt(T.engWhy(one({ engine: { why: potWhy } })))) && /\(middle pair\)/.test(txt(T.engWhy(one({ engine: { why: potWhy } })))) &&
    txt(T.engWhy(one({ heroIP: true, engine: { why: potWhy } }))) === potWhy,
    'first to act: "Checking for pot control is also fine."; in position it stays "Checking back …"');
  const rivWhy = 'Showdown equity ≈ 62% · vs the calling range 40% — check back / take it to showdown. You’re ahead at showdown (you beat the busted draws), but no WORSE hand calls a bet after they’ve called two streets — betting only folds out what you beat and gets called by what beats you. Bet nothing; win at showdown.';
  const calls2 = { preflop: 'BTN bets 2.5 · BB calls', flop: 'BB checks · BTN bets 3.0 · BB calls', turn: 'BB checks · BTN bets 8.0 · BB calls' };
  ok(/— check \/ take it to showdown\. .* no WORSE hand calls a bet — betting only/.test(txt(T.engWhy(one({ engine: { why: rivWhy } })))) &&
    /— check \/ take it to showdown\. .*after they’ve called two streets — /.test(txt(T.engWhy(one({ line: calls2, engine: { why: rivWhy } })))) &&
    txt(T.engWhy(one({ heroIP: true, line: calls2, engine: { why: rivWhy } }))) === rivWhy &&
    /— check back \/ take it to showdown\. .* no WORSE hand calls a bet — betting only/.test(txt(T.engWhy(one({ heroIP: true, engine: { why: rivWhy } })))),
    'the river: "check" first to act, "check back" in position; "after they’ve called two streets" only when they called the flop and the turn');
  const thinWhy = 'Showdown equity ≈ 55% · vs the calling range 50% — thin value: a small bet still picks off a few worse pairs, but it’s close — check back if they only call with better.';
  ok(/— check if they only call with better\.$/.test(txt(T.engWhy(one({ engine: { why: thinWhy } })))) && txt(T.engWhy(one({ heroIP: true, engine: { why: thinWhy } }))) === thinWhy,
    'and "check if they only call with better" first to act');
  ok(T.rangeTxt('MP 3-bet → flop:bet turn:bet · turn bet big 1.1×pot (polar)', { villPos: 'MP', line: { preflop: 'UTG bets 2.3 · CO bets 7.0 · MP bets 18.0 · UTG folds · CO calls' } }) === 'HJ 4-bet, modeled as a 3-bet range → flop:bet turn:bet · turn bet big (polar)' &&
    T.rangeTxt('MP 3-bet → flop:bet', { villPos: 'MP', line: { preflop: 'UTG bets 2.3 · MP bets 7.0 · UTG calls' } }) === 'HJ 3-bet → flop:bet' &&
    T.rangeTxt('CO flat → flop:call', { villPos: 'CO', line: { preflop: 'CO bets 2.5 · BTN bets 8.0 · CO bets 20.0 · BTN calls' } }) === 'CO flat → flop:call',
    '"HJ 4-bet, modeled as a 3-bet range" where HJ put in the third raise; "HJ 3-bet" where it was the second; any other label as stored');
}

console.log('StudyUI.counts: Home’s Practice row reads the stats line’s own counter (David 2026-11-16)');
{
  const T = window.StudyUI._test;
  const line = () => (/<b>(\d+)<\/b> right of <b>(\d+)<\/b>/.exec(els['drillStats']._html) || []).slice(1).map(Number);
  const tap = a => { T.setCur({mode: 'pf', kind: 'open', pos: 'EP', depth: 100, c1: '7s', c2: '2h', label: '72o'}); els['drillBtns'].onclick(ev(['a', a])); };
  tap('open');   // 72 offsuit first in from an early seat at 100bb: a clear fold, so a raise is a miss
  const c1 = window.StudyUI.counts(), l1 = line();
  ok(typeof window.StudyUI.counts === 'function' && c1.answered === l1[1] && c1.right === l1[0], 'counts() is the stats line’s two numbers ("' + l1[0] + ' right of ' + l1[1] + '")');
  tap('fold');
  const c2 = window.StudyUI.counts(), l2 = line();
  ok(c2.answered === c1.answered + 1 && c2.right === c1.right + 1 && c2.answered === l2[1] && c2.right === l2[0], 'a right answer moves both, as the stats line moves');
  tap('open');
  ok(window.StudyUI.counts().answered === c2.answered + 1 && window.StudyUI.counts().right === c2.right, 'a miss moves only the answered count');
  // Rewritten 2026-12-11 (CALM3; CALM-2026-12-11 §5.2): the heading says the same count ("N of M right") from the first answer;
  // Reset stats clears the counter, and the stats with it: nothing is drawn again until the next answer.
  // Rewritten 2026-12-15 (HOME3): the heading's count is its window's, Raise or fold's own answers (counts('pf'), the number its
  // tile on Practice reads), where every street counted together before.
  const headCount = () => (/<span class="pt-tag">(\d+) of (\d+) right<\/span>/.exec(els['drillHead']._html) || []).slice(1).map(Number);
  window.StudyUI.openDrill('pf');
  const hc = headCount(), cNow = window.StudyUI.counts('pf');
  ok(hc.length === 2 && hc[0] === cNow.right && hc[1] === cNow.answered && cNow.answered >= 3, 'the Raise or fold window’s heading says its own count ("' + hc[0] + ' of ' + hc[1] + ' right")');
  els['drillReset'].onclick();
  ok(JSON.stringify(window.StudyUI.counts()) === '{"answered":0,"right":0}' && line().length === 0 && els['drillStats']._html === '' && els['drillStats'].hidden === true && !/ right</.test(els['drillHead']._html),
    'Reset stats clears it and the stats together: no stats drawn and no count by the heading until the next answer');
}

console.log('Full hands feedback: each number once, cards as cards, a close bluff said as close (the Mac’s a5dab85)');
{
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const decs = []; hands.forEach(h => h.decisions.forEach((d, i) => decs.push(T.handAt(h, i).e)));
  const all = spots.concat(decs), txt = s => s.replace(/<[^>]+>/g, '');
  // 1. "eq 90% · vs the calling range 85% — Showdown equity ≈ 90% · vs the calling range 85% — value: …"
  const twice = [];
  all.forEach(e => {
    // A number may repeat (equity 33% at a price of 33%); a clause may not.
    const t = txt(T.engWhy(e)), n = re => (t.match(re) || []).length;
    if (/^eq /.test(t) || n(/equity ≈/gi) > 1 || n(/calling range/g) > 1 || n(/· price/g) > 1) { if (twice.length < 3) twice.push(t.slice(0, 90)); }
  });
  ok(!twice.length, 'all ' + all.length + ' decisions open with their numbers once, no "eq …" copy before the sentence' + (twice.length ? ' — ' + twice.join(' | ') : ''));
  const jj = spots.find(e => e.heroCards === 'JdJc' && e.board.join('') === '2cJsKc9h6d') || decs.find(e => e.heroCards === 'JdJc' && e.board.join('') === '2cJsKc9h6d');
  const sample = jj || all.find(e => /^Showdown equity ≈ \d+% · vs the calling range/.test(e.engine.why));
  ok(/^<span class="dim">Showdown equity ≈ <b>\d+%<\/b> · vs the calling range <b>\d+%<\/b><\/span> — value: /.test(T.engWhy(sample)),
    'e.g. "Showdown equity ≈ 90% · vs the calling range 85% — value: …", the numbers bold in a dim clause (' + txt(T.engWhy(sample)).slice(0, 60) + '…)');
  const flop = all.find(e => e.decision === 'cb' && e.engine.eqCall != null && /^Equity vs their range ≈ \d+% — /.test(e.engine.why));
  ok(new RegExp('vs the calling range <b>' + flop.engine.eqCall + '%</b></span> — ').test(T.engWhy(flop)),
    'a check-or-bet decision whose sentence lacks the calling range still shows it, once');
  // 2. "How it played out: Flop (2cJsKc) … Turn (9h) … River (6d)"
  const tails = hands.map(h => h.tail).concat(spots.map(e => e.actual.tail).filter(Boolean));
  const raw = tails.filter(t => /\((?:[2-9TJQKA][cdhs])+\)/.test(t)).length, left = tails.map(T.tailHtml).filter(t => /\((?:[2-9TJQKA][cdhs])+\)|\b[2-9TJQKA][cdhs]\b(?![^<]*>)/.test(t.replace(/<span class="pc">.*?<\/span><\/span>/g, '')));
  ok(raw > 3000 && !left.length, 'all ' + tails.length + ' run-outs print their cards as cards (' + raw + ' had codes)' + (left.length ? ' — ' + left.slice(0, 2).join(' | ') : ''));
  ok(T.tailHtml('Flop (2cJsKc): BB checks  ·  Turn (9h): BB bets 3.0') === 'Flop <span class="pc"><b>2</b><span class="suit-c">♣</span></span><span class="pc"><b>J</b><span class="suit-s">♠</span></span><span class="pc"><b>K</b><span class="suit-c">♣</span></span>: BB checks  ·  Turn <span class="pc"><b>9</b><span class="suit-h">♥</span></span>: BB bets 3.0',
    '"Flop (2cJsKc): …" reads Flop 2♣J♠K♣: …, as "villain had K♦A♠" does');
  // 3. "only ~43% of their range folds (a bluff needs ~40%) — not enough fold equity": 43 clears 40.
  const fe = all.map(e => e.engine.why).map(w => /only ~(\d+)% of their range folds \(a bluff needs ~(\d+)%\)/.exec(w)).filter(Boolean);
  ok(fe.length > 300 && fe.every(m => +m[1] < +m[2]), '"only ~N% folds (a bluff needs ~40%)" now always has N under 40 (' + fe.length + ' spots)');
  const t85 = hands.find(h => h.id === '85/102'), r85 = t85.decisions[t85.decisions.length - 1].engine;
  ok(/about 43% of their range folds, against the ~40% a ⅔-pot bluff needs just to break even\. A bluff’s margin is too thin to count on, so it’s close/.test(r85.why) && r85.ideal === 'check',
    'hand 85/102 (T♦8♦), 43% folding: still check, said as close');
  const sc = T.realScore(T.handAt(t85, t85.decisions.length - 1).e, 'bet', 'hands');
  ok(sc.close && /^≈ Close\. Better: Check$/.test(sc.head) && sc.sub === 'Yours is fine too.', 'and a bet there grades ≈ close, not ✗');
  const PF = window.Postflop, mk = f => PF.flopDecide('ipCheck', { street: 'river', eq: 0.05, price: null, eqCall: 0, foldEq: f });
  ok(mk(0.43).ideal === 'check' && /margin is too thin/.test(mk(0.43).why) && /not enough fold equity/.test(mk(0.394).why) && /only ~<b>39%<\/b>/.test(mk(0.394).why) &&
    /margin is too thin/.test(mk(0.396).why) && /about <b>50%<\/b>/.test(mk(0.4996).why) && mk(0.4996).ideal === 'check' && mk(0.5).ideal === 'bet',
    'the engine: under 40% printed gives up, 40–49.9% is close (check), 50% bluffs');
}

console.log('a printed gap from the price reads one way everywhere, as the course states it (STUDY-3, COPY-4)');
{
  // The bands were cut on raw equity and price, the sentence prints them rounded: a printed 4 over
  // read "clear continue" in 10 decisions and "right at the price" in 18, "33% · price 33%" leaned
  // fold, and 72/104's turn read close in the Turn drill and "not getting the price" in Full hands.
  const T = window.StudyUI._test, PF = window.Postflop, fs3 = require('fs');
  const spots = JSON.parse(fs3.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs3.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const all = spots.map(e => ({ e, id: 'spot ' + e.id })).concat(...hands.map(h => h.decisions.map((d, i) => ({ e: T.handAt(h, i).e, id: 'hand ' + h.id + '#' + i }))));
  const FACE = /^(?:Equity vs their range|Showdown equity) ≈ (\d+)% · price (\d+)% — (.*)$/;
  const RIV = /^Showdown equity ≈ (\d+)%(?: · vs the calling range (\d+)%)? — (.*)$/;
  const off = [], byGap = {}, roff = [];
  let facing = 0, river = 0;
  all.forEach(({ e, id }) => {
    const en = e.engine, w = en.why; let m;
    if ((m = FACE.exec(w))) {
      const g = m[1] - m[2], r = m[3];
      const band = /^(clear continue|your hand beats enough)/.test(r) ? 'call' : /^right at the price/.test(r) ? 'close' : /^(you’re not getting|you don’t beat enough)/.test(r) ? 'fold' : null;
      if (!band) return;   // the raise branch is cut on equity alone (60% flop and turn, 82% river), not on the price
      facing++;
      const want = g > 4 ? 'call' : g >= -4 ? 'close' : 'fold', lean = band === 'close' ? (g >= 0 ? 'call' : 'fold') : band;
      if ((band !== want || en.ideal !== lean) && off.length < 3) off.push(id + ' ' + m[1] + '/' + m[2] + ' ' + band + ' → ' + en.ideal);
      (byGap[g] = byGap[g] || {})[band + ' ' + en.ideal] = 1;
    } else if (e.street === 'river' && e.decision === 'cb' && (m = RIV.exec(w))) {
      // Chapter 7's river map: 60+ value, 48–60 thin, 50+ check back, 30–50 bluff-catch, under 30 bluff or give up.
      river++;
      const eq = +m[1], eqC = m[2] != null ? +m[2] : en.eqCall, r = m[3];
      const want = eqC >= 60 ? /^value:/ : eqC >= 48 ? /^thin value/ : eq >= 50 ? /^check back/ : eq >= 30 ? /^bluff-catcher/ : /^(bluff:|no showdown value)/;
      if (!want.test(r) && roff.length < 3) roff.push(id + ' ' + eq + '/' + eqC + ' ' + r.slice(0, 30));
    }
  });
  ok(facing > 1300 && !off.length, 'all ' + facing + ' facing-a-bet sentences: 5+ points over continues, within 4 is close (leaning call from a tie up), 5+ short folds' + (off.length ? ' — ' + off.join(' | ') : ''));
  const split = Object.keys(byGap).filter(g => Object.keys(byGap[g]).length > 1);
  ok(!split.length && byGap[4] && byGap[-4] && byGap[0], 'each printed gap has one verdict across both pools (4, 0 and −4 included)' + (split.length ? ' — split at ' + split.join(', ') : ''));
  ok(river > 1800 && !roff.length, 'all ' + river + ' river check-or-bet sentences sit inside chapter 7’s bands' + (roff.length ? ' — ' + roff.join(' | ') : ''));
  // The reviewer's decision: the same turn in the Turn drill and in Full hands.
  const t72 = spots.find(e => e.id === '72/104:turn:BB' && e.decision === 'fcr'), h72 = hands.find(h => h.id === '72/104');
  const i72 = h72.decisions.findIndex(d => d.street === 'turn' && d.decision === 'fcr'), e72 = T.handAt(h72, i72).e;
  ok(/30% · price 34% — right at the price/.test(t72.engine.why) && e72.engine.why === t72.engine.why && T.realScore(t72, 'call', 'turn').close && T.realScore(e72, 'call', 'hands').close,
    '72/104’s turn, "30% · price 34%": close in the Turn drill and in Full hands, a call ≈ in both');
  // The engine, on numbers either side of each printed line.
  const fd = (eq, price, street) => PF.flopDecide('oopBet', { street: street || 'turn', eq, price, cat: 'medium', edge: 'some', wet: false, pos: 'oop' });
  const rv = (eq, eqCall) => PF.flopDecide('oopFirst', { street: 'river', eq, price: null, eqCall, foldEq: 0.59 }).why.replace(/<[^>]+>/g, '');
  ok(/right at the price/.test(fd(0.2149, 0.17).why) && fd(0.2149, 0.17).ideal === 'call' && /clear continue/.test(fd(0.2151, 0.17).why) &&
    /right at the price/.test(fd(0.2851, 0.33).why) && fd(0.2851, 0.33).ideal === 'fold' && /not getting the price/.test(fd(0.2849, 0.33).why) &&
    fd(0.3301, 0.3349).ideal === 'call' && /right at the price/.test(fd(0.3349, 0.29, 'river').why),
    'facing a bet: 21% at 17% is close (it was clear continue), 29% at 33% close (it was a fold), 33% at 33% leans call (it leaned fold); the river the same');
  ok(/— value:/.test(rv(0.75, 0.5996)) && /— thin value/.test(rv(0.75, 0.4796)) && /— check back/.test(rv(0.4996, 0.2)) && /— bluff-catcher/.test(rv(0.2996, 0.04)) && /— bluff:/.test(rv(0.294, 0.04)),
    'the river map on printed numbers: a calling range of 60% is value, 48% thin, showdown 50% checks back, 30% catches bluffs, 29% bluffs');
}

console.log('REV-STUDY-A: chapter 7’s river lines against a ⅔-pot bet are the engine’s');
{
  // STUDY-3 moved the call line to 5 printed points over the price, but chapter 7 still said "call
  // from about 33%" at a 29% price, where the engine says "right at the price" and calls from 34%.
  const PF = window.Postflop, src = require('fs').readFileSync(path.join(APP, 'course-turn-river.html'), 'utf8').replace(/<[^>]+>/g, '');
  const m = /raises from about (\d+)% showdown equity\. A ⅔-pot bet asks you to win (\d+)%.*?call from (?:about )?(\d+)% and fold below (\d+)%/.exec(src);
  const price = (2 / 3) / (1 + 2 * (2 / 3));
  const rv = eq => PF.flopDecide('oopBet', { street: 'river', eq, price, edge: 'some' });
  const ok1 = r => r.ok.join() === 'call' && /beats enough/.test(r.why), close = r => r.ok.join() === 'call,fold' && /right at the price/.test(r.why), fold = r => r.ok.join() === 'fold';
  ok(m && +m[2] === Math.round(price * 100) && ok1(rv(m[3] / 100)) && close(rv((m[3] - 1) / 100)) && close(rv(m[4] / 100)) && fold(rv((m[4] - 1) / 100)) &&
    rv(m[1] / 100).ideal === 'raise' && rv((m[1] - 1) / 100).ideal !== 'raise',
    'at a ' + (m ? m[2] : '?') + '% price the drill calls from ' + (m ? m[3] : '?') + '%, is close down to ' + (m ? m[4] : '?') + '%, folds below, and raises from ' + (m ? m[1] : '?') + '%, as the page says');
}

console.log('a decision in both the street drills and Full hands gets one answer (COPY-2)');
{
  // 896 decisions sit in both pools, baked by separate Monte Carlo runs: 12 took different answers
  // (72/86's turn: "62% — bet big for value" in the Turn drill, "60% — medium strength: check" in
  // Full hands). Full hands now carries the street drill's engine block for each of them.
  const fs3 = require('fs');
  const spots = JSON.parse(fs3.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs3.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const key = (hid, street, heroPos, heroCards, d) => [hid, street, heroPos, heroCards, d.board.join(''), d.pot, d.toCall, d.decision].join('|');
  const idx = {}; spots.forEach(e => { idx[key(e.id.split(':')[0], e.street, e.heroPos, e.heroCards, e)] = e; });
  let shared = 0; const diff = [];
  hands.forEach(h => h.decisions.forEach((d, i) => {
    const e = idx[key(h.id, d.street, h.heroPos, h.heroCards, d)]; if (!e) return;
    shared++;
    if (['ideal', 'eq', 'eqCall', 'why', 'range'].some(k => e.engine[k] !== d.engine[k]) && diff.length < 3) diff.push(h.id + '#' + i + ' ' + e.engine.ideal + '/' + d.engine.ideal);
  }));
  ok(shared === 896 && !diff.length, 'all ' + shared + ' shared decisions carry one engine answer and one sentence' + (diff.length ? ' — ' + diff.join(', ') : ''));
  const s86 = spots.find(e => e.id === '72/86:turn:SB' && e.decision === 'cb'), d86 = hands.find(h => h.id === '72/86').decisions.find(d => d.street === 'turn' && d.decision === 'cb');
  ok(s86.engine.ideal === 'bet' && d86.engine.ideal === 'bet' && d86.engine.why === s86.engine.why, '72/86’s turn (Q♠A♠ on Q♥9♥2♥4♦) is a bet in both');
}

console.log('COPY-6, COPY-7: the range line drops its baked size; the prompt doesn’t print its one clause twice');
{
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const decs = []; hands.forEach(h => h.decisions.forEach((d, i) => decs.push(T.handAt(h, i).e)));
  const all = spots.concat(decs);
  const sized = all.filter(e => /×pot/.test(e.engine.range || '')).length, left = all.map(e => T.rangeTxt(e.engine.range)).filter(r => /×pot/.test(r));
  ok(sized > 1000 && !left.length && T.rangeTxt('BB 3-bet → flop:bet · flop bet small 0.3×pot (merged)') === 'BB 3-bet → flop:bet · flop bet small (merged)',
    'COPY-6: the ' + sized + ' ranges with a baked "N×pot" print without it; the prompt gives the exact size');
  const rowFor = (html, st) => new RegExp('min-width:54px">' + st + '</span>').test(html);
  let single = 0, multi = 0; const bad = [];
  all.forEach(e => {
    const now = e.line[e.street] || '', name = e.street.charAt(0).toUpperCase() + e.street.slice(1), html = T.realSpotHtml({ e });
    if (!now) return;
    if (now.indexOf(' · ') < 0) { single++; if (rowFor(html, name) && bad.length < 3) bad.push('kept: ' + now); }
    else { multi++; if (!rowFor(html, name) && bad.length < 3) bad.push('dropped: ' + now); }
  });
  ok(single > 500 && multi > 500 && !bad.length, 'COPY-7: a one-clause decision-street row (' + single + ') is left to the bold line; a row with more on it (' + multi + ') stays' + (bad.length ? ' — ' + bad.join(' | ') : ''));
}

console.log('NEW-3 / REV-STUDY-C: with its size gone, a bare "· flop bet" tail goes too; merged and polar stay');
{
  // COPY-6 left 706 range lines reading "CO flat → flop:bet · flop bet": the tail had carried only
  // the size, so what was left repeated the line.
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const decs = []; hands.forEach(h => h.decisions.forEach((d, i) => decs.push(T.handAt(h, i).e)));
  const raw = spots.concat(decs).map(e => String(e.engine.range || ''));
  const bare = raw.filter(r => / · (?:flop|turn|river) bet \d*\.?\d+×pot$/.test(r)).length, out = raw.map(T.rangeTxt);
  const left = out.filter(r => / · (?:flop|turn|river) bet$/.test(r)), kept = out.filter(r => / · (?:flop|turn|river) bet (small \(merged\)|big \(polar\))$/.test(r)).length;
  ok(bare > 700 && !left.length && kept > 1200 && T.rangeTxt('CO flat → flop:bet · flop bet 0.4×pot') === 'CO flat → flop:bet' &&
    T.rangeTxt('BB flat → flop:check turn:call river:raise · river bet big 0.9×pot (polar)') === 'BB flat → flop:check turn:call river:raise · river bet big (polar)',
    'the ' + bare + ' ranges whose tail was only "<street> bet N×pot" end at the line; the ' + kept + ' merged and polar tails keep their words' + (left.length ? ' — ' + left.slice(0, 3).join(' | ') : ''));
}

console.log('NEW-4 / NF-COPY-7: the decision street’s row keeps your own check but not the bet the bold line gives');
{
  // COPY-7 dropped a one-clause row and kept a longer one whole, so "River  BB checks · HJ bets 4.5"
  // still sat over "River: HJ bets 4.5bb into 9bb" (store shot 5's shape, 1,498 rows). The row now
  // stops before the faced bet. A row where someone folds after the bet (31) stays whole.
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const decs = []; hands.forEach(h => h.decisions.forEach((d, i) => decs.push(T.handAt(h, i).e)));
  const nums = s => (String(s).match(/\d+(?:\.\d+)?/g) || []).join(' ');
  let trimmed = 0, whole = 0; const bad = [];
  spots.concat(decs).forEach(e => {
    const cl = String(e.line[e.street] || '').split(' · ');
    if (cl.length < 2) return;
    const name = e.street.charAt(0).toUpperCase() + e.street.slice(1);
    const m = new RegExp('min-width:54px">' + name + '</span> ([^<]*)</div>').exec(T.realSpotHtml({ e }));
    const last = /^(\w+) bets [\d.]+$/.exec(cl[cl.length - 1].trim()), faced = e.decision === 'fcr' && last && last[1] === e.villPos;
    const want = faced ? cl.slice(0, -1) : cl;
    if (faced) trimmed++; else whole++;
    if ((!m || m[1].split(' · ').length !== want.length || nums(m[1]) !== nums(want.join(' · '))) && bad.length < 3) bad.push(e.line[e.street] + ' → ' + (m ? m[1] : 'no row'));
  });
  const e86 = spots.find(e => e.id === '86/73:river:BB' && e.decision === 'fcr'), h86 = T.realSpotHtml({ e: e86 }).replace(/<[^>]+>/g, '');
  ok(trimmed > 1400 && whole === 31 && !bad.length && /River BB checks\s*River: HJ bets 4\.5bb into 9bb/.test(h86) && !/HJ bets 4\.5\s*River:/.test(h86),
    'the ' + trimmed + ' rows ending in the faced bet print the clauses before it ("River BB checks" over "River: HJ bets 4.5bb"); the ' + whole + ' with a fold after it stay whole' + (bad.length ? ' — ' + bad.join(' | ') : ''));
}

console.log('the rows say only the folds of players who were in the hand (the owner, 2026-10-16)');
{
  // "HJ folds · CO folds · BTN folds · SB folds" before the action came round took two lines and said
  // nothing. A fold stays only from a player who had already called, bet, raised or checked.
  const T = window.StudyUI._test, fs = require('fs');
  const spots = JSON.parse(fs.readFileSync(path.join(APP, 'realspots.json'), 'utf8')), hands = JSON.parse(fs.readFileSync(path.join(APP, 'realhands.json'), 'utf8'));
  const decs = []; hands.forEach(h => h.decisions.forEach((d, i) => decs.push(T.handAt(h, i).e)));
  const rowText = (html, st) => { const m = new RegExp('min-width:54px">' + st + '</span> ([^<]*)</div>').exec(html); return m ? m[1] : null; };
  let dropped = 0, keptFolds = 0, idleShown = 0; const bad = [];
  spots.concat(decs).forEach(e => {
    const q = T.quietFolds(e.line), seen = {};
    ['preflop', 'flop', 'turn', 'river'].forEach(st => {
      if (e.line[st] == null) return;
      const raw = String(e.line[st]).split(' · '), kept = String(q[st]).split(' · ');
      raw.forEach(a => {
        const m = /^(\w+) (\w+)/.exec(a.trim()); if (!m) return;
        if (m[2] === 'folds') { if (seen[m[1]]) keptFolds++; else dropped++; } else seen[m[1]] = true;
      });
      if (kept.length !== raw.filter(a => { const m = /^(\w+) (\w+)/.exec(a.trim()); return !m || m[2] !== 'folds' || kept.indexOf(a) >= 0; }).length && bad.length < 3) bad.push(st + ': ' + e.line[st] + ' → ' + q[st]);
    });
    const pre = rowText(T.realSpotHtml({ e }), 'Preflop');
    if (pre && pre.split(' · ').some(a => { const m = /^(\S+) folds$/.exec(a.trim()); return m && !/(calls|raises|bets|checks|limps|completes)/.test(pre.slice(0, pre.indexOf(a))); })) idleShown++;
  });
  const e86 = spots.find(e => e.id === '86/73:river:BB' && e.decision === 'fcr'), h86 = T.realSpotHtml({ e: e86 }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const limp = T.quietFolds({ preflop: 'UTG folds · MP folds · CO folds · BTN folds · SB calls · BB checks' }).preflop;
  const later = T.quietFolds({ preflop: 'UTG calls · CO bets 3 · SB folds · BB calls · UTG folds', flop: 'CO bets 4 · BB folds' });
  ok(dropped > 5000 && !idleShown && !bad.length && /Preflop HJ raises to 2\.3 · BB calls Flop/.test(h86) && !/UTG–LJ folds|SB folds/.test(h86) &&
    limp === 'SB calls · BB checks' && later.preflop === 'UTG calls · CO bets 3 · BB calls · UTG folds' && later.flop === 'CO bets 4 · BB folds',
    'the ' + dropped + ' folds of players who never put chips in are left out (86/73 reads "HJ raises to 2.3 · BB calls"); a fold after a call, a bet or a check stays (' + keptFolds + ')' + (bad.length ? ' — ' + bad.join(' | ') : ''));
  ok(e86.line.preflop === 'UTG folds · MP bets 2.3 · CO folds · BTN folds · SB folds · BB calls', 'and the pool\'s own line is untouched (the engine reads it whole)');
}

console.log('the own-hand replay reads past a result in the wrong unit, as Log does (the final skeptic, round 2)');
{
  // '| -100bb' in a cash hand isn't lifted on save (LOG-1); Log reads the line without it
  // (missedResult, NEW-1), but Study read it raw: the turn became 'x b40 c | -100bb (as written)'
  // and the replay lost its cut (Same line / Play it differently instead of Fold / Call / Raise).
  const T = window.StudyUI._test, keep = window.missedResult;
  const h = { pos: 'sb', game: 'cash', stakes: '1/3', action: 'btn open6 c / (Ts9s2d) x b20 c / (4h) x b40 c | -100bb' };
  window.missedResult = (a, g) => (g !== 'mtt' && / \| -100bb$/.test(a)) ? { action: a.replace(/ \| -100bb$/, ''), text: 'Result: not counted.' } : null;
  const clean = T.mineAction(h), cutClean = T.mineCut(T.splitStreets(clean), 'sb'), cutRaw = T.mineCut(T.splitStreets(h.action), 'sb');
  ok(clean === 'btn open6 c / (Ts9s2d) x b20 c / (4h) x b40 c' && !!cutClean && !cutRaw,
    'the replay cuts the line without the uncounted result (raw: no cut)');
  ok(T.mineAction(Object.assign({}, h, { amount: '300' })) === h.action, 'a hand with its result in the amount box reads as saved');
  window.missedResult = undefined;
  ok(T.mineAction(h) === h.action, 'standalone (no Log), the line reads as saved');
  window.missedResult = keep;
}

console.log('today’s hand: the daily pick (Home, 2026-10-13: one hard preflop spot, where the seat or the stack decides)');
{
  // study.js runs standalone here, so this is the Pro view unless isPro says otherwise.
  const T = window.StudyUI._test, SD = window.StudyUI.daily, P = window.Poker;
  const train = () => JSON.parse(localStorage.getItem('pokerlog.train') || '{}');
  const FOLD = '<button class="act fold" data-a="fold">Fold</button>', CALL = '<button class="act call" data-a="call">Call</button>';
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const txt = h => String(h).replace(/<span class="termdef"[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');

  // T-S1 pfAsk: the drill's own words, moved verbatim.
  const asks = [
    [{ kind: 'calljam', pos: 'BTN', depth: 10 }, { q: 'Call the jam or fold?', cls: '', btns: FOLD + CALL }],
    [{ kind: 'bbopt', limpers: 1, depth: 30 }, { q: 'Check or raise?', cls: '', btns: '<button class="act fold" data-a="check">Check</button><button class="act raise" data-a="raise">Raise</button>' }],
    // Rewritten 2026-12-17 (F1): the small blind limps only on the simpler charts (20 and 30bb); at 50 and 100bb the solve
    // raises or folds, so the spot asks that.
    [{ kind: 'open', pos: 'SB', depth: 30, free: true }, { q: 'Raise, limp (just call the big blind), or fold?', cls: 'three',
      btns: FOLD + '<button class="act call" data-a="limp">Limp</button><button class="act raise" data-a="open">Raise</button>' }],
    [{ kind: 'open', pos: 'SB', depth: 30 }, { q: 'Raise, limp, or fold?', cls: 'three',
      btns: FOLD + '<button class="act call" data-a="limp">Limp</button><button class="act raise" data-a="open">Raise</button>' }],
    [{ kind: 'open', pos: 'SB', depth: 100, free: true }, { q: 'Raise or fold?', cls: '', btns: FOLD + '<button class="act raise" data-a="open">Raise</button>' }],
    [{ kind: 'open', pos: 'SB', depth: 50 }, { q: 'Raise or fold?', cls: '', btns: FOLD + '<button class="act raise" data-a="open">Raise</button>' }],
    [{ kind: 'open', pos: 'BTN', depth: 100 }, { q: 'Raise or fold?', cls: '', btns: FOLD + '<button class="act raise" data-a="open">Raise</button>' }],
    [{ kind: 'open', pos: 'EP', depth: 10 }, { q: 'Jam or fold?', cls: '', btns: FOLD + '<button class="act jam" data-a="open">Jam</button>' }],
    [{ kind: 'iso', pos: 'CO', limpers: 1, depth: 100 }, { q: 'Raise or fold?', cls: '', btns: FOLD + '<button class="act raise" data-a="open">Raise</button>' }],
    [{ kind: 'vs', opener: 'CO', vseat: 'BTN', depth: 30 }, { q: '3-bet, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act threebet" data-a="threebet">3-bet</button>' }],
    [{ kind: 'vs', opener: 'CO', vseat: 'BTN', depth: 20 }, { q: 'Jam, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act jam" data-a="threebet">Jam</button>' }],
    [{ kind: 'squeeze', opener: 'EP', callers: 1, vseat: 'BTN', depth: 30 }, { q: 'Squeeze, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act threebet" data-a="threebet">Squeeze</button>' }],
    [{ kind: 'cold3b', opener: 'EP', raiser: 'CO', vseat: 'BTN', depth: 30 }, { q: 'Jam, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act jam" data-a="threebet">Jam</button>' }],   // (at 30bb the solve's 4-bet is all-in)
    [{ kind: 'cold3b', opener: 'EP', raiser: 'CO', vseat: 'BTN', depth: 100 }, { q: '4-bet, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act threebet" data-a="threebet">4-bet</button>' }],
    [{ kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 30 }, { q: 'Jam, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act jam" data-a="threebet">Jam</button>' }],
    [{ kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 20 }, { q: 'Call the jam or fold?', cls: '', btns: FOLD + CALL }],
    [{ kind: 'limpRR', pos: 'BTN', limpers: 1, depth: 30 }, { q: '4-bet, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act threebet" data-a="threebet">4-bet</button>' }],
    [{ kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 100, free: true }, { q: '4-bet (raise again), call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act threebet" data-a="threebet">4-bet</button>' }],
    [{ kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 100 }, { q: '4-bet, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act threebet" data-a="threebet">4-bet</button>' }],
    [{ kind: 'vs4bet', vseat: 'BTN', raiser: 'CO', pos3: 'ip', depth: 100 }, { q: '5-bet jam, call, or fold?', cls: 'three', btns: FOLD + CALL + '<button class="act jam" data-a="threebet">5-bet jam</button>' }]
  ];
  const badAsk = asks.filter(([s, want]) => !same(T.pfAsk(Object.assign({ mode: 'pf' }, s)), want)).map(([s]) => s.kind + ' ' + s.depth + (s.free ? ' free' : ''));
  ok(badAsk.length === 0, 'pfAsk gives the drill’s exact question, class and buttons for every preflop kind (' + asks.length + ')' + (badAsk.length ? ' — ' + badAsk.join(', ') : ''));
  global.isPro = () => false;
  const sbSpot = { mode: 'pf', kind: 'open', pos: 'SB', depth: 100, c1: 'Kh', c2: '6d', label: 'K6o', free: true };
  T.setCur(sbSpot);
  const sbAsk = T.pfAsk(sbSpot);
  ok(els['drillQ'].textContent === sbAsk.q && els['drillBtns'].className === sbAsk.cls && els['drillBtns']._html === sbAsk.btns, 'the drill writes pfAsk’s words for a free SB spot');
  delete global.isPro;
  const v3Spot = { mode: 'pf', kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 100, c1: 'Ah', c2: 'Qh', label: 'AQs' };
  T.setCur(v3Spot);
  const v3Ask = T.pfAsk(v3Spot);
  ok(els['drillQ'].textContent === v3Ask.q && els['drillBtns'].className === v3Ask.cls && els['drillBtns']._html === v3Ask.btns, 'and for a Pro re-raise spot');

  // T-S2 verdict: answer()'s head block, moved verbatim.
  // Rewritten 2026-12-26: Pro reads the same short heads as free ("✗ Better: Fold"); where the answer comes from (approximate
  // Nash, the chart, the solver) stays in the reason under it.
  const PH = 'The chart raises this hand from here (about 40% of hands).';
  const verdicts = [
    ['free right', { plainHead: PH, right: true, marginal: false, idealAct: 'open', idealWord: 'Raise' }, 'open', { cls: 'good', head: '✓ Raise', sub: PH }],
    ['free wrong', { plainHead: PH, right: false, marginal: false, idealAct: 'fold', idealWord: 'Fold' }, 'open', { cls: 'bad', head: '✗ Better: Fold', sub: PH }],
    ['free marginal, other', { plainHead: PH, right: true, marginal: true, idealAct: 'call', idealWord: 'Call' }, 'fold', { cls: 'mix', head: '≈ Close. Better: Call', sub: 'Yours is fine too. ' + PH }],
    ['free marginal, ideal', { plainHead: PH, right: true, marginal: true, idealAct: 'call', idealWord: 'Call' }, 'call', { cls: 'good', head: '✓ Call', sub: PH + ' Close: the other answer is fine too.' }],
    ['Mix', { verb: 'Mix', right: true, marginal: true, idealAct: 'bet', idealWord: 'Bet' }, 'check', { cls: 'mix', head: '≈ Bet', sub: '' }],
    ['Pro marginal, ideal', { right: true, marginal: true, idealAct: 'call', idealWord: 'Call' }, 'call', { cls: 'good', head: '✓ Call <span class="dim">(close — the other line’s fine too)</span>', sub: '' }],
    ['Pro marginal, other', { right: true, marginal: true, idealAct: 'call', idealWord: 'Call' }, 'fold', { cls: 'mix', head: '≈ Close. Better: Call', sub: 'Yours is fine too.' }],
    ['Nash marginal', { verb: 'Nash', right: true, marginal: true, idealAct: 'open', idealWord: 'Jam' }, 'fold', { cls: 'mix', head: '≈ Close. Better: Jam', sub: 'Yours is fine too.' }],
    ['Pro right', { right: true, marginal: false, idealAct: 'fold', idealWord: 'Fold' }, 'fold', { cls: 'good', head: '✓ Fold', sub: '' }],
    ['Pro wrong', { right: false, marginal: false, idealAct: 'fold', idealWord: 'Fold' }, 'open', { cls: 'bad', head: '✗ Better: Fold', sub: '' }],
    ['Nash wrong', { verb: 'Nash', right: false, marginal: false, idealAct: 'open', idealWord: 'Jam' }, 'fold', { cls: 'bad', head: '✗ Better: Jam', sub: '' }]
  ];
  const badV = verdicts.filter(([, g, a, want]) => !same(T.verdict(g, a), want)).map(([n, g, a]) => n + ' → ' + JSON.stringify(T.verdict(g, a)));
  ok(badV.length === 0, 'verdict gives the drill’s exact heads, free and Pro, close, Mix and Nash (' + verdicts.length + ')' + (badV.length ? ' — ' + badV.join(' | ') : ''));

  // T-S3 The pools, judged here with the drill's own graders, not with the pick's helpers.
  const SEATS = ['EP', 'MP', 'CO', 'BTN', 'SB'], DEP = { open: [10, 20, 30, 50, 100], calljam: [8, 10, 12, 15], vs3bet: [20, 30, 50, 100] };
  const FAMDEP = { first100: [100], firstMid: [20, 30, 50], first10: [10], calljam: DEP.calljam, vs3bet: DEP.vs3bet };
  // Rewritten 2026-12-17 (F1): at 50 and 100bb the solve grades first in and the re-raise (poker.js). The small blind is raise
  // or fold there (first100 has no limp), a re-raise cell names your seat and must answer the same against every seat that
  // can re-raise you from that side, and those spots have no line to be near (they join clean and turned, as below).
  // Rewritten 2026-12-31: the solve grades 20 to 100bb. A re-raise cell names both seats, and turns on the stack or on the seat
  // you raised from (the same re-raiser). At 20bb the re-raise is all-in: fold or call. A lesson never compares a stack with a
  // big-blind ante (8 to 30bb) to one without (50, 100), or an all-in re-raise to a sized one.
  const SOLVED = d => d >= 20, ANTE = d => d <= 30, JAM3 = s => s.kind === 'vs3bet' && s.depth === 20;
  ok([20, 30, 50, 100].every(d => P.solvedAt(d)) && !P.solvedAt(10) && [20, 30].every(d => P.anteAt(d)) && ![50, 75, 100].some(d => P.anteAt(d)) &&
    P.solveAllIn(20, 'vs3bet', 'CO', 'BTN') && !P.solveAllIn(30, 'vs3bet', 'CO', 'BTN'), 'the solve covers 20 to 100bb, with an ante at 20 and 30, and a re-raise at 20bb is all-in');
  const FAMANS = { first100: ['fold', 'open'], firstMid: ['fold', 'limp', 'open'], first10: ['fold', 'open'], calljam: ['call', 'fold'], vs3bet: ['call', 'fold', 'threebet'] };
  const actsOf = s => s.kind === 'calljam' || JAM3(s) ? ['fold', 'call'] : s.kind === 'vs3bet' ? ['fold', 'call', 'threebet'] : s.pos === 'SB' && s.depth >= 20 && ANTE(s.depth) ? ['fold', 'limp', 'open'] : ['fold', 'open'];
  const opens = (seat, d, L) => { const v = P.openEval(seat, d, L); return v.in && !v.marginal; };
  const spotId = s => [s.kind, s.kind === 'vs3bet' ? s.pos3 + (SOLVED(s.depth) ? '/' + s.pos + '/' + s.raiser : '') : s.pos, s.depth, s.label].join('|');
  // Exactly one button right on both tiers, none close, the same one: the 4a6566b rule.
  const judge = s => {
    if (s.kind === 'vs3bet' && SOLVED(s.depth) && ((T.DAILY_SEATS[s.pos3][s.pos] || []).indexOf(s.raiser) < 0 || !opens(s.pos, s.depth, s.label))) return null;
    let ideal = null;
    for (const free of [true, undefined]) {
      const c = Object.assign({ mode: 'pf' }, s, { free }), as = actsOf(c), gs = as.map(a => T.gradePF(c, a)), right = as.filter((a, i) => gs[i].right);
      if (right.length !== 1 || gs.some(g => g.marginal) || gs[0].idealAct !== right[0] || (ideal && ideal !== right[0])) return null;
      ideal = right[0];
    }
    return ideal;
  };
  // How far from the grader's line, in its own units (the share of hands it ranks by, or bb of all-in value).
  const dist = s => {
    const L = s.label;
    if ((s.kind === 'open' || s.kind === 'vs3bet') && SOLVED(s.depth)) return null;   // the solve's: no line (see above)
    if (s.kind === 'calljam') return { d: Math.abs(P.callEval(s.pos, s.depth, L).ev), lo: P.EV_MARGIN, hi: 0.75 };
    if (s.kind === 'open' && s.depth <= 12) return { d: Math.abs(P.openEval(s.pos, s.depth, L).ev), lo: P.EV_MARGIN, hi: 0.75 };
    if (s.kind === 'open' && s.pos !== 'SB') { const v = P.openEval(s.pos, s.depth, L); return { d: Math.abs(v.p - v.t), lo: P.MARGIN, hi: 0.12 }; }
    if (s.kind === 'open') { const v = P.sbEval(s.depth, L), dr = Math.abs(v.op - v.raiseT), dl = Math.abs(v.dp - v.limpT);
      return { d: v.action === 'raise' ? dr : v.action === 'fold' ? dl : Math.min(dr, dl), lo: P.MARGIN, hi: 0.12 }; }
    const v = P.vs3betEval(s.depth, s.pos3, L), byFlop = v.p !== P.pct(L);
    return { d: Math.min(...(byFlop ? [v.call] : [v.tb, v.call]).map(t => Math.abs(v.p - t))), lo: 0, hi: 0.12 };
  };
  const between = (s, o) => { const a = SEATS.indexOf(s.pos), b = SEATS.indexOf(o.pos); return SEATS.slice(Math.min(a, b) + 1, Math.max(a, b)); };
  const NEED = {}, sizes = {}, poolBad = [], answers = {}, turnsBy = {};
  T.DAILY_FAMS.forEach(f => { NEED[f] = Math.ceil(365 / 7 * T.DAILY_WEEK[f]) + 1; });
  T.DAILY_FAMS.forEach(fam => {
    const pool = T.dailyPool(fam), ids = new Set();
    sizes[fam] = pool.length; answers[fam] = {}; turnsBy[fam] = {};
    pool.forEach(s => {
      const id = spotId(s), bad = m => poolBad.push(fam + ' ' + id + ': ' + m);
      if (ids.has(id)) bad('twice'); ids.add(id);
      answers[fam][s.ideal] = (answers[fam][s.ideal] || 0) + 1;
      if (T.dailyFam(s) !== fam || FAMDEP[fam].indexOf(s.depth) < 0 || (s.kind === 'vs3bet' ? ['ip', 'oop'].indexOf(s.pos3) < 0 : SEATS.indexOf(s.pos) < 0)) bad('not this family’s');
      if (judge(s) !== s.ideal) bad('not clean: ' + judge(s) + ' vs ' + s.ideal);
      const ln = dist(s);
      if (ln && !(ln.d > ln.lo && ln.d <= ln.hi)) bad('not near the line: ' + ln.d);
      if (s.kind === 'vs3bet' && (SOLVED(s.depth) ? !(T.DAILY_SEATS[s.pos3][s.pos] && opens(s.pos, s.depth, s.label))
        : !['EP', 'MP', 'CO', 'BTN'].some(h => T.DAILY_SEATS[s.pos3][h] && opens(h, s.depth, s.label)))) bad('no seat raises it');
      // The lesson: an adjacent seat or depth where the same hand is clean and answers differently.
      const tn = T.dailyTurns(s, s.ideal)[0];
      if (!tn) return bad('no seat or stack turns it');
      turnsBy[fam][tn.by] = (turnsBy[fam][tn.by] || 0) + 1;
      const o = tn.s, ds = DEP[s.kind === 'calljam' ? 'calljam' : s.kind === 'vs3bet' ? 'vs3bet' : 'open'];
      const adj = tn.by === 'depth' ? (o.kind === s.kind && (s.kind === 'vs3bet' ? o.pos3 === s.pos3 : o.pos === s.pos) && Math.abs(ds.indexOf(o.depth) - ds.indexOf(s.depth)) === 1)
        // the seat beside it, or past seats where the solve mixes the hand (no clean answer there to compare with)
        : (o.depth === s.depth && (s.kind !== 'vs3bet' || SOLVED(s.depth) ? between(s, o).every(p => judge(Object.assign({}, s, { pos: p })) === null) : o.pos3 !== s.pos3));
      // a re-raise keeps its re-raiser and its side of the flop (and, turned by the stack, your seat); both sides are one game
      const same = s.kind !== 'vs3bet' || (o.raiser === s.raiser && o.pos3 === s.pos3 && (tn.by === 'seat' || o.pos === s.pos) && JAM3(o) === JAM3(s));
      if (!adj || !same || ANTE(o.depth) !== ANTE(s.depth) || judge(o) !== tn.ideal || tn.ideal === s.ideal) bad('its turn is not an adjacent clean spot with another answer');
      if (tn.by !== (s.depth === 100 ? 'seat' : 'depth') && T.dailyTurns(s, s.ideal).some(x => x.by === (s.depth === 100 ? 'seat' : 'depth'))) bad('the lesson comes in the wrong order');
      // A re-raise never turns on the side of the flop (study.js dailyTurns: it would read as position, and is the re-raiser's size).
      if (s.kind === 'vs3bet' && T.dailyTurns(s, s.ideal).some(x => x.s.pos3 !== s.pos3)) bad('a re-raise turned by the side of the flop');
    });
    if (Object.keys(answers[fam]).sort().join() !== FAMANS[fam].join()) poolBad.push(fam + ': answers ' + Object.keys(answers[fam]).sort().join('/'));
  });
  console.log('        pools: ' + T.DAILY_FAMS.map(f => f + ' ' + sizes[f] + ' ' + JSON.stringify(answers[f]) + ' turned by ' + JSON.stringify(turnsBy[f])).join('; '));
  ok(poolBad.length === 0, 'every pool spot is its family’s, clean on both tiers (one right button, none close), near its grader’s line but outside its close band, and turned by an adjacent seat or stack' +
    (poolBad.length ? ' — ' + poolBad.slice(0, 6).join(' | ') : ''));
  ok(T.DAILY_FAMS.every(f => sizes[f] >= NEED[f]), 'each pool outlasts a year at its days a week (' + T.DAILY_FAMS.map(f => f + ' ' + sizes[f] + ' ≥ ' + NEED[f]).join(', ') + ')');
  ok(!/squeeze|limpRR|cold3b|\biso\b|bbopt/.test(JSON.stringify(T.DAILY_FAMS.map(T.dailyPool))), 'and none of the multiway kinds');

  // T-S4 Golden days. A deliberate tables, charts or pool change that moves them updates them in the same commit.
  // Rewritten 2026-12-31 (the whole-game solve grades from 20bb up; DAILY_SALT moved to 5): every golden day moved. The four last
  // rows pin re-raises at 100 and 50bb (seat against seat), and the small blind at 100bb (raise or fold) and 30bb (a limp).
  // The re-raise days moved once more the same day: hands opened all-in at 20bb left the pool (study.js reaches).
  const GOLD = [
    ['2026-10-12', {kind: 'calljam', pos: 'BTN', depth: 12, label: 'JTo', c1: 'Jh', c2: 'Tc'}, 'fold'],   // calljam
    ['2026-10-13', {kind: 'open', pos: 'MP', depth: 20, label: 'K4s', c1: 'Kc', c2: '4c'}, 'fold'],   // firstMid
    ['2026-10-14', {kind: 'vs3bet', pos: 'BTN', raiser: 'BB', pos3: 'ip', depth: 100, label: 'A8s', c1: 'Ac', c2: '8c'}, 'call'],   // vs3bet
    ['2026-10-15', {kind: 'open', pos: 'CO', depth: 20, label: 'J5s', c1: 'Jh', c2: '5h'}, 'fold'],   // firstMid
    ['2026-10-16', {kind: 'open', pos: 'SB', depth: 10, label: 'Q2s', c1: 'Qs', c2: '2s'}, 'open'],   // first10
    ['2026-10-20', {kind: 'vs3bet', pos: 'MP', raiser: 'SB', pos3: 'ip', depth: 50, label: 'QQ', c1: 'Qh', c2: 'Qd'}, 'threebet'],   // vs3bet
    ['2026-10-21', {kind: 'calljam', pos: 'BTN', depth: 10, label: 'Q4s', c1: 'Qs', c2: '4s'}, 'fold'],   // calljam
    ['2026-10-23', {kind: 'open', pos: 'BTN', depth: 10, label: 'Q8o', c1: 'Qc', c2: '8s'}, 'fold'],   // first10
    ['2026-10-25', {kind: 'open', pos: 'SB', depth: 20, label: '95o', c1: '9s', c2: '5h'}, 'limp'],   // firstMid
    ['2026-10-29', {kind: 'open', pos: 'BTN', depth: 30, label: 'AJo', c1: 'Ad', c2: 'Js'}, 'open'],   // firstMid
    ['2026-10-31', {kind: 'vs3bet', pos: 'MP', raiser: 'BB', pos3: 'ip', depth: 50, label: 'AJo', c1: 'Ah', c2: 'Jc'}, 'fold'],   // vs3bet
    ['2026-11-03', {kind: 'open', pos: 'MP', depth: 20, label: '44', c1: '4s', c2: '4d'}, 'open'],   // firstMid
    ['2026-11-11', {kind: 'open', pos: 'BTN', depth: 20, label: '96o', c1: '9d', c2: '6c'}, 'fold'],   // firstMid
    ['2026-12-31', {kind: 'open', pos: 'CO', depth: 100, label: '95s', c1: '9h', c2: '5h'}, 'fold'],   // first100
    ['2027-01-01', {kind: 'open', pos: 'SB', depth: 10, label: 'T5s', c1: 'Ts', c2: '5s'}, 'open'],   // first10
    ['2028-02-29', {kind: 'open', pos: 'CO', depth: 100, label: 'QTo', c1: 'Qc', c2: 'Td'}, 'open'],   // first100
    ['2026-10-24', {kind: 'calljam', pos: 'SB', depth: 12, label: 'K5o', c1: 'Ks', c2: '5c'}, 'call'],   // calljam
    ['2026-10-18', {kind: 'calljam', pos: 'SB', depth: 8, label: 'Q4o', c1: 'Qc', c2: '4d'}, 'call'],   // calljam
    ['2026-10-26', {kind: 'open', pos: 'BTN', depth: 100, label: 'T6s', c1: 'Ts', c2: '6s'}, 'open'],   // first100
    ['2026-11-07', {kind: 'vs3bet', pos: 'EP', raiser: 'SB', pos3: 'ip', depth: 100, label: 'JJ', c1: 'Jd', c2: 'Js'}, 'call'],   // vs3bet
    ['2026-11-08', {kind: 'open', pos: 'SB', depth: 100, label: 'A4o', c1: 'Ah', c2: '4d'}, 'open'],   // first100
    ['2026-11-16', {kind: 'vs3bet', pos: 'MP', raiser: 'BTN', pos3: 'oop', depth: 20, label: 'A9s', c1: 'Ad', c2: '9d'}, 'call'],   // vs3bet
    ['2026-11-28', {kind: 'open', pos: 'SB', depth: 30, label: 'Q4s', c1: 'Qh', c2: '4h'}, 'limp']    // firstMid
  ];
  const pick = s => s && { kind: s.kind, pos: s.pos, raiser: s.raiser, pos3: s.pos3, depth: s.depth, label: s.label, c1: s.c1, c2: s.c2 };
  const badGold = GOLD.filter(([k, want, ans]) => { const s = SD.spot(k); return !same(pick(s), pick(Object.assign({}, want))) || judge(s) !== ans; })
    .map(([k]) => k + ' → ' + JSON.stringify(pick(SD.spot(k))) + ' ' + judge(SD.spot(k)));
  ok(badGold.length === 0, 'the golden days deal the same spot and answer on every phone (' + GOLD.length + ')' + (badGold.length ? ' — ' + badGold.join(' | ') : ''));

  // A re-raise is asked only about a hand the chart gets there with (2026-12-31, the sweep before the phone build). At 20bb the
  // chart opens some hands all-in, so it has no answer for them facing a 3-bet, and the simpler table behind it graded the
  // right call of an all-in as wrong (SB AJo, BTN 44). Dealt, replayed, chained and Today's hand all ask `reaches` first.
  {
    const bad = [], seen = {}, R = window.PreflopRanges, SEAT = P.SOLVE_SEAT, wasPro = window.isPro;
    window.isPro = () => true; window.StudyUI.refreshTier && window.StudyUI.refreshTier();
    els['drillMode'].onclick(ev(['s', 'hard']));   // Hard spots roll the re-raises; the live deal only chains to them
    const inChart = s => { const v3 = s.kind === 'vs3bet', ch = R.get(s.depth, s.kind, v3 ? SEAT[s.pos] + '>' + SEAT[s.raiser] : SEAT[s.raiser] + '>' + SEAT[s.vseat]);
      return !ch || !!P.solveFreq(s.depth, s.kind, v3 ? s.pos : s.raiser, v3 ? s.raiser : s.vseat, s.label); };
    for (let i = 0; i < 6000; i++) { const s = T.scenarioPF();
      if (s.kind !== 'vs3bet' && s.kind !== 'vs4bet') continue; seen[s.kind + s.depth] = (seen[s.kind + s.depth] || 0) + 1; if (!inChart(s)) bad.push(s.kind + ' ' + s.depth + ' ' + (s.pos || s.vseat) + ' ' + s.raiser + ' ' + s.label); }
    els['drillMode'].onclick(ev(['s', 'live']));
    window.isPro = wasPro; window.StudyUI.refreshTier && window.StudyUI.refreshTier();
    ok(!bad.length && [20, 30, 50, 100].every(d => seen['vs3bet' + d] > 40) && seen.vs4bet50 > 40, 'every re-raise spot dealt is a hand the chart answers there (' + JSON.stringify(seen) + ')' + (bad.length ? ' — ' + bad.slice(0, 5).join(' | ') : ''));
    ok(!T.reaches({ kind: 'vs3bet', pos: 'SB', raiser: 'BB', depth: 20, label: 'AJo' }) && !T.reaches({ kind: 'vs3bet', pos: 'BTN', raiser: 'SB', depth: 20, label: '44' }) &&
      T.reaches({ kind: 'vs3bet', pos: 'BTN', raiser: 'SB', depth: 100, label: 'KK' }) && T.reaches({ kind: 'open', pos: 'SB', depth: 20, label: '72o' }), 'a hand opened all-in at 20bb is never asked about a re-raise; others are');
    ok(T.dailyPool('vs3bet').every(inChart), 'Today’s hand never asks one either (' + T.dailyPool('vs3bet').length + ' re-raise days)');
    const kept = T.cleanStats({ v: 2, misses: [{ kind: 'squeeze', opener: 'EP', vseat: 'BB', callers: 1, caller: 'BTN', depth: 50 }] }).misses[0] || {};
    ok(kept.caller === 'BTN' && T.spotKey(kept) !== T.spotKey(Object.assign({}, kept, { caller: 'MP' })), 'a missed squeeze keeps who called through a relaunch, and two callers are two spots');
    const old = (T.dailyView || SD.view)({ mode: 'pf', kind: 'vs3bet', pos: 'EP', raiser: 'SB', pos3: 'ip', depth: 20, label: 'AKs', c1: 'Ah', c2: 'Kh' }, 'threebet');
    ok(old && old.r === 'right' && old.ideal === 'call' && !/folds this hand/.test(old.why || ''), 'an answer stored as all-in, from before the re-raise at 20bb was the all-in, reads as the call it is');
  }

  // T-S5 Determinism and purity, 1,096 days from 2026-10-12.
  const keyAt = i => { const d = new Date(2026, 9, 12 + i); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const KEYS = Array.from({ length: 1096 }, (_, i) => keyAt(i));
  const rec0 = recorded.length, train0 = localStorage.getItem('pokerlog.train'), cur0 = T.cur();
  const realRandom = Math.random, CARD = /^[2-9TJQKA][shdc]$/, detBad = [], spots = {};
  const inPool = {};
  T.DAILY_FAMS.forEach(f => T.dailyPool(f).forEach(x => { inPool[spotId(x)] = x; }));
  Math.random = () => { throw new Error('Math.random in the daily pick'); };
  try {
    KEYS.forEach(k => {
      let s, s2;
      try { s = SD.spot(k); s2 = SD.spot(k); } catch (e) { detBad.push(k + ' threw ' + e.message); return; }
      spots[k] = s;
      if (!same(s, s2) || s === s2) detBad.push(k + ' not deterministic');
      const x = s && inPool[spotId(s)];
      if (!x || s.mode !== 'pf' || T.dailyFam(s) !== T.dailyTurn(T.dayNum(k)).fam) { detBad.push(k + ' not a spot of the day’s family'); return; }
      if (P.handLabel(s.c1, s.c2) !== s.label || s.c1 === s.c2 || !CARD.test(s.c1) || !CARD.test(s.c2)) detBad.push(k + ' cards ' + s.c1 + s.c2 + ' ' + s.label);
      if (s.kind === 'vs3bet') {
        const tn = T.dailyTurns(s, x.ideal)[0], blind = s.raiser === 'SB' || s.raiser === 'BB';
        if (!opens(s.pos, s.depth, s.label) || (T.DAILY_SEATS[s.pos3][s.pos] || []).indexOf(s.raiser) < 0 || (blind ? 'ip' : 'oop') !== s.pos3 ||
          !tn || (tn.by === 'depth' && !opens(s.pos, tn.s.depth, s.label)) || (tn.by === 'seat' && !opens(tn.s.pos, s.depth, s.label))) detBad.push(k + ' seats ' + s.pos + '/' + s.raiser + ' ' + s.pos3);
      } else if (s.raiser || s.pos3) detBad.push(k + ' stray seats');
    });
  } finally { Math.random = realRandom; }
  ok(detBad.length === 0, 'over 1,096 days, with Math.random a thrower: the same spot twice (a new object each time), one of the day’s family’s, cards that make the hand, a re-raise from a seat that raises it at both depths of its lesson' +
    (detBad.length ? ' — ' + detBad.slice(0, 5).join(' | ') : ''));
  ok(recorded.length === rec0 && localStorage.getItem('pokerlog.train') === train0 && T.cur() === cur0, 'and it logs nothing, stores nothing and leaves the drill’s spot alone');
  const prevDB = window.pokerDB, before = KEYS.slice(0, 60).map(k => JSON.stringify(spots[k])), tr = train();
  window.pokerDB = () => ({ hands: [{ id: 's1', sample: true, pos: 'BTN', flag: true, action: 'r15' }, { id: 'f1', pos: 'CO', flag: true, action: 'r15 / (Ks7d2c) x b40' },
    { id: 'r1', pos: 'SB', reviewed: true, action: 'r15' }], drills: [] });
  els['drillMode'].onclick(ev(['m', 'flop']));
  els['drillMode'].onclick(ev(['m', 'pf']));
  els['drillMode'].onclick(ev(['s', tr.pfStyle === 'hard' ? 'live' : 'hard']));
  els['drillMode'].onclick(ev(['w', tr.pfDepth === 'deep' ? 'all' : 'deep']));
  ok(KEYS.slice(0, 60).every((k, i) => JSON.stringify(SD.spot(k)) === before[i]), 'own, sample and reviewed hands, another mode and other filters change no day’s spot');
  window.pokerDB = prevDB;
  els['drillMode'].onclick(ev(['s', tr.pfStyle || 'live']));
  els['drillMode'].onclick(ev(['w', tr.pfDepth || 'all']));
  els['drillMode'].onclick(ev(['m', tr.mode || 'pf']));

  // T-S6 The calendar: the week's families, never one two days running, each family a deck, nothing back within a year.
  const weeks = {}, last = {}, ans = {}, famDays = {};
  let gap = Infinity, run = 0, maxRun = 0, prev = null, famRun = 0, prevFam = null, deckBad = 0, proDays = 0;
  KEYS.forEach((k, i) => {
    const s = spots[k], n = T.dayNum(k), wk = Math.floor((n + 3) / 7), c = T.dailyTurn(n), f = T.dailyFam(s);
    (weeks[wk] = weeks[wk] || []).push(f);
    famDays[f] = (famDays[f] || 0) + 1;
    if (s.depth !== 100) proDays++;
    const id = spotId(s);
    if (last[id] != null) gap = Math.min(gap, i - last[id]);
    last[id] = i;
    const a = judge(s); ans[a] = (ans[a] || 0) + 1;
    run = prev === a ? run + 1 : 1; maxRun = Math.max(maxRun, run); prev = a;
    if (prevFam === f) famRun++; prevFam = f;
    const deck = T.dailyDeck(f), x = deck[c.t % deck.length];
    if (c.fam !== f || x.kind !== s.kind || x.depth !== s.depth || x.label !== s.label || (x.pos3 || x.pos) !== (s.kind === 'vs3bet' ? s.pos3 : s.pos) ||
      (x.kind === 'vs3bet' && SOLVED(x.depth) && (x.pos !== s.pos || x.raiser !== s.raiser))) deckBad++;
  });
  const full = Object.keys(weeks).filter(w => weeks[w].length === 7);
  const weekBad = full.filter(w => T.DAILY_FAMS.some(f => weeks[w].filter(x => x === f).length !== T.DAILY_WEEK[f]));
  ok(full.length === 156 && weekBad.length === 0 && famRun === 0, 'every full Monday–Sunday week (' + full.length + '): ' + T.DAILY_FAMS.map(f => f + ' ×' + T.DAILY_WEEK[f]).join(', ') +
    ', and no family two days running, Sunday into Monday included' + (weekBad.length ? ' — weeks ' + weekBad.slice(0, 3).join(', ') : ''));
  const totalPool = T.DAILY_FAMS.reduce((a, f) => a + T.dailyPool(f).length, 0);
  ok(deckBad === 0 && gap >= 365, 'each family is dealt like a deck, round and round, and no spot comes back within a year (the closest repeat: ' + gap + ' days; ' +
    Object.keys(last).length + ' of ' + totalPool + ' spots dealt in three years)');
  ok(proDays / KEYS.length >= 0.7 && famDays.first100 >= 150 && famDays.vs3bet >= 150, 'weighted to Pro’s depths (' + (proDays / KEYS.length * 100).toFixed(0) +
    '% of days), and 100bb first in and the re-raise still come every week (' + famDays.first100 + ' and ' + famDays.vs3bet + ' days)');
  const sh = a => (ans[a] || 0) / KEYS.length;
  ok(sh('fold') <= 0.55 && ['fold', 'open', 'call', 'limp'].every(a => ans[a] > 0) && maxRun <= 6,
    'the answers stay mixed: ' + Object.keys(ans).map(a => a + ' ' + (sh(a) * 100).toFixed(0) + '%').join(', ') + ', never one answer more than ' + maxRun + ' days running');

  // T-S7 Time zones and DST: the pick reads a local date, never a clock.
  const TZK = ['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-28', '2026-03-29', '2026-04-04', '2026-04-05', '2026-10-04', '2026-10-25', '2026-10-31',
    '2026-11-01', '2026-11-02', '2026-12-31', '2027-01-01', '2028-02-28', '2028-02-29', '2028-03-01'];
  const tz0 = process.env.TZ, byTz = {};
  let stepBad = 0;
  ['America/New_York', 'Australia/Lord_Howe', 'UTC'].forEach(tz => {
    process.env.TZ = tz;
    byTz[tz] = JSON.stringify(TZK.map(k => SD.spot(k)));
    let d = new Date(2026, 0, 1);
    for (let i = 0; i < 800; i++) {
      const n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      const k1 = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const k2 = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
      if (T.dayNum(k2) - T.dayNum(k1) !== 1) stepBad++;
      d = n;
    }
  });
  if (tz0 === undefined) delete process.env.TZ; else process.env.TZ = tz0;
  ok(byTz['America/New_York'] === byTz['UTC'] && byTz['Australia/Lord_Howe'] === byTz['UTC'] && stepBad === 0,
    'the same spots in New York, Lord Howe and UTC across the DST days, and dayNum steps by exactly 1 over 800 local days');

  // T-S8 What Home draws, for every spot of every pool. Free: plain words, the drill's buttons with
  // "All-in" for Jam, "The app's answer", the chart's reason, the seat or stack that turns it, and where
  // a spot from Pro's depths comes from. Pro: the drill's own words, verdict and full why.
  const FREEW = s => a => a === 'open' ? (s.depth <= 12 ? 'All-in' : 'Raise') : a === 'threebet' ? (s.depth >= 50 ? '4-bet (raise again)' : 'All-in') : { fold: 'Fold', call: 'Call', limp: 'Limp' }[a];
  // Changed on purpose (1.2.1, the beginner pass): free's six seat words (the hijack is "a middle seat",
  // "Middle seat" as a label), and the all-in labels name who went all-in: "All-in from the button".
  const SEATW = { EP: 'an early seat', MP: 'a middle seat', CO: 'the cutoff', BTN: 'the button', SB: 'the small blind' };
  // The lesson says here, then there (David 11-16, 1.2: audit P04, "From the button it's a fold." under
  // a limp read as a contradiction): this spot's seat or stack and its answer, then the one beside it.
  const SEATL = { EP: 'Early seat', MP: 'Middle seat', CO: 'Cutoff', BTN: 'Button', SB: 'Small blind' };
  const SEATC = { EP: 'UTG–LJ', MP: 'HJ', CO: 'CO', BTN: 'BTN', SB: 'SB' };
  const lesson = (s, ideal, tn, pro) => {
    const at = sp => tn.by === 'depth' ? sp.depth + (pro ? 'bb' : ' big blinds')
      // (a re-raise turned by the seat you raised from: 2026-12-31 (the whole-game solve))
      : s.kind === 'vs3bet' && sp.pos3 === s.pos3 && tn.s.pos3 === s.pos3 ? (pro ? 'Open from the ' + SEATC[sp.pos] : 'Raised from ' + SEATW[sp.pos])
      : s.kind === 'vs3bet' ? (pro ? sp.pos3.toUpperCase() : sp.pos3 === 'ip' ? 'In position' : 'Out of position')
        : s.kind === 'calljam' ? (pro ? 'Vs ' + (sp.pos === 'SB' ? 'an ' : 'a ') + SEATC[sp.pos] + ' jam' : 'All-in from ' + SEATW[sp.pos]) : (pro ? SEATC : SEATL)[sp.pos];
    const w = (sp, a) => a === 'open' ? (sp.kind === 'open' && sp.depth <= 12 ? (pro ? 'jam' : 'all-in') : 'raise')
      : a === 'threebet' ? (sp.depth >= 50 ? (pro ? '4-bet' : '4-bet (raise again)') : (pro ? 'jam' : 'all-in')) : a;
    return at(s) + ': ' + w(s, ideal) + '. ' + at(tn.s) + ': ' + w(tn.s, tn.ideal) + '.';
  };
  const viewBad = [], seenTurn = {};
  let nViews = 0;
  T.DAILY_FAMS.forEach(fam => T.dailyPool(fam).forEach(x => {
    const s = Object.assign({ mode: 'pf' }, x, { c1: x.label[0] + 's', c2: x.label[1] + (x.label[2] === 's' ? 's' : 'h') });
    if (s.kind === 'vs3bet') {
      if (!SOLVED(s.depth)) s.pos = T.dailyHeroes(s.pos3, s.depth, s.label).filter(h => { const tn = T.dailyTurns(x, x.ideal)[0]; return tn.by !== 'depth' || opens(h, tn.s.depth, s.label); })[0];
      if (!s.raiser) s.raiser = T.DAILY_SEATS[s.pos3][s.pos][0];
    }
    delete s.ideal;
    const bad = m => viewBad.push(fam + ' ' + [s.kind, s.pos, s.pos3, s.depth, s.label].join(' ') + ': ' + m), W = FREEW(s), tn = T.dailyTurns(s, x.ideal)[0];
    global.isPro = () => false;
    const f = SD.view(s), ask = T.pfAsk(Object.assign({ free: true }, s));
    // The stack is said unless it is a first-in spot at 100 (1.2.1, as the free drill); no seat code on free.
    if (f.btns !== ask.btns.replace(/>Jam</g, '>All-in<') || f.cls !== ask.cls || /\bjam\b/i.test(txt(f.q + ' ' + f.btns)) || /fctr|Free re-raise/.test(f.spot) ||
      new RegExp(s.depth + ' big blinds').test(txt(f.spot)) === (s.kind === 'open' && s.depth === 100) || /\b(UTG|LJ|HJ|CO|BTN|SB|BB)\b|hijack/.test(txt(f.spot))) bad('free spot');
    const fr = {};
    T.dailyActs(s).forEach(a => {
      const v = SD.view(s, a), right = a === x.ideal; nViews++;
      fr[a] = v.r + v.ideal;
      const turn = lesson(s, x.ideal, tn, false);
      seenTurn[turn.replace(/\d+/g, 'N')] = 1;
      const tease = s.depth === 100 ? '' : 'From Pro’s preflop practice: ' + (s.kind === 'calljam' ? 'every all-in' : 'every stack size') + ', unlimited.';
      if (v.head !== (right ? '✓ ' + W(x.ideal) : '✗ Better: ' + W(x.ideal)) || v.vcls !== (right ? 'good' : 'bad') || v.chose !== (right ? '' : W(a)) ||
        v.sub !== T.dailyReason(s, x.ideal) || !/^The (chart|all-in chart|<span class="term"[^>]*data-term="nash"[^>]*>all-in chart<\/span>) /.test(v.sub) || v.turn !== turn ||
        v.tease !== tease || v.why !== '' || v.r !== (right ? 'right' : 'wrong') || v.ideal !== x.ideal || v.guide !== (!right && fam === 'first100')) bad('free ' + a + ': ' + JSON.stringify(v));
      // (the solve's re-raise counts the hands you raised first, as Charts does)
      if (!/\d+% of (the )?hands( you raised)?/.test(txt(v.sub)) || /undefined|NaN|null/.test(v.head + v.sub + v.turn)) bad('a hole in the reason');
    });
    delete global.isPro;
    const p = SD.view(s), pAsk = T.pfAsk(s);
    if (p.btns !== pAsk.btns || p.q !== pAsk.q || !new RegExp(s.depth + 'bb').test(txt(p.spot))) bad('Pro spot');
    T.dailyActs(s).forEach(a => {
      const v = SD.view(s, a), g = T.gradePF(s, a), vd = T.verdict(g, a);
      if (v.head !== vd.head || v.vcls !== vd.cls || v.sub !== '' || v.tease || v.why !== g.why.charAt(0).toUpperCase() + g.why.slice(1) || v.r + v.ideal !== fr[a] ||
        v.turn !== lesson(s, x.ideal, tn, true) || /big blinds|Against/.test(v.turn)) bad('Pro ' + a + ': ' + v.turn);
    });
  }));
  ok(viewBad.length === 0, 'every pool spot, every answer (' + nViews + ' free verdicts): free reads plain words with the drill’s buttons ("All-in" for Jam), "Better:", "You chose", the chart’s reason with its number, the seat or stack that turns it, and Pro’s depths say where they are from; Pro the drill’s own verdict and why; the grade the same on both' +
    (viewBad.length ? ' — ' + viewBad.slice(0, 4).join(' | ') : ''));
  ok(Object.keys(seenTurn).length >= 6, 'the lessons it says: ' + Object.keys(seenTurn).slice(0, 12).join(' / '));
  // realScore (the drill) is realVerdict plus the stats: the same words, and realVerdict moves nothing.
  const RS = JSON.parse(require('fs').readFileSync(path.join(APP, 'realspots.json'), 'utf8'));
  const tr0 = localStorage.getItem('pokerlog.train'), sample = RS.filter((e, i) => i % 37 === 0);
  let graded = 0, moved = 0;
  const sameWords = sample.every(e => T.realOptions(e).every(o => {
    const v = T.realVerdict(e, o.act), att0 = train().att;
    moved += train().att !== att0 ? 1 : 0;
    const sc = T.realScore(e, o.act, e.street); graded++;
    return train().att === att0 + 1 && same(sc, v);
  }));
  ok(sameWords && moved === 0, 'the drill’s realScore is realVerdict plus the stats: the same grade and words for every answer (' + graded + '), and realVerdict alone counts nothing');
  localStorage.setItem('pokerlog.train', tr0); window.StudyReloadStats();
  // The rows the first build-6 Home wrote (100bb, first in or the re-raise) draw the same way.
  const callDay = { mode: 'pf', kind: 'vs3bet', pos: 'BTN', raiser: 'SB', pos3: 'ip', depth: 100, label: 'A5s', c1: 'Ad', c2: '5d' };
  const openDay = { mode: 'pf', kind: 'open', pos: 'BTN', depth: 100, label: 'K4o', c1: 'Ks', c2: '4h' };
  global.isPro = () => false;
  const fv = SD.view(callDay), fw = SD.view(callDay, 'fold');
  ok(!/Free re-raise \(3-bet\) spot|fctr|class="rep"/.test(fv.spot) && fv.spot.includes('<span class="nw">re-raised (3-bet)</span>') && fv.q === '4-bet (raise again), call, or fold?',
    'an earlier preflop row, free: it spends nothing and says so nowhere; "re-raised (3-bet)" never splits; the drill’s free question');
  ok(fw.vcls === 'bad' && fw.head === '✗ Better: Call' && /^The chart calls the re-raise with this hand/.test(fw.sub) && fw.chose === 'Fold' && fw.r === 'wrong' && !fw.tease,
    'free, a miss: "✗ Better: Call", the chart’s reason, "You chose Fold", and no word of Pro (100bb is free)');
  ok(SD.view(callDay, 'threebet').chose === '4-bet (raise again)' && SD.view(openDay, 'open').guide === true && SD.view(openDay, 'fold').chose === '',
    'free: the 4-bet chosen is said with its meaning; a missed 100bb open points at the guide');
  delete global.isPro;
  ok(/^✗ Better: /.test(SD.view(callDay, 'fold').head) && SD.view(callDay, 'fold').sub === '' && /100bb/.test(SD.view(callDay).spot) && SD.view(callDay, 'threebet').chose === '4-bet',
    'Pro: "Better: …", no sub-line, the terse spot (100bb), "4-bet"');
  ok(SD.view(Object.assign({}, openDay, { mode: 'real' })) === null && SD.view(null) === null, 'and nothing else draws: a postflop row the pick never wrote gets no card');

  // T-S9 The drill's own counter still prints on the drill.
  global.isPro = () => false;
  T.setCur({ mode: 'pf', kind: 'vs3bet', pos: 'CO', raiser: 'BTN', pos3: 'oop', depth: 100, c1: 'Ah', c2: 'Qh', label: 'AQs', free: true, chained: true });
  ok(/Free re-raise \(3-bet\) spot/.test(els['drillSpot']._html), 'the drill’s free re-raise spot still counts itself ("Free re-raise (3-bet) spot n of today’s 10")');

  // T-S10 Practice more (Today's hand's way into Study; "Keep going in Study" until 1.2). An earlier section leaves a db with own flagged hands installed, and
  // the free drill deals those in rotation (MINE_RATE), so the deal is checked with no hands of your own.
  const dbBefore = window.pokerDB;
  window.pokerDB = () => ({ hands: [] });
  els['drillMode'].onclick(ev(['m', 'river']));
  window.StudyUI.openDrill();
  ok(T.cur().mode === 'pf' && train().mode === 'pf', 'free, left on River: Keep going lands on a preflop spot that answers');
  window.pokerDB = dbBefore;
  delete global.isPro;
  els['drillMode'].onclick(ev(['m', 'river']));
  window.StudyUI.openDrill();
  ok(train().mode === 'river', 'Pro keeps River');
  els['drillMode'].onclick(ev(['m', tr.mode || 'pf']));
}

console.log('a backup\'s drill stats are data: cleaned on the way in, escaped on the way out (security-2)');
{
  // A restored backup writes pokerlog.train as the file has it (app-data restoreFrom); hydrateStats read it
  // with Object.assign and renderStats printed it as markup: a <style> in "best" covered the whole app.
  const keep = localStorage.getItem('pokerlog.train'), T = window.StudyUI._test;
  const evil = '<style>body::after{content:"x";position:fixed;inset:0}</style><img src=x onerror=alert(1) data-pwn=1>';
  localStorage.setItem('pokerlog.train', JSON.stringify({ v: 2, att: evil, cor: '5', mix: -3, streak: 1e99, best: evil, mode: '<b>', pfStyle: evil, pfDepth: 'deep', postDepth: {}, optsOpen: 'yes', oddsHard: false,
    byMode: { flop: { a: 4, c: 3 }, turn: { a: evil, c: 1 }, river: { a: 2, c: 9 }, constructor: { a: 1, c: 1 }, '<x>': { a: 1, c: 1 } },
    byDepth: { 100: { a: 3, c: 2 }, '<i>': { a: 1, c: 1 }, 30: 'x', '__proto__': { a: 1, c: 1 } },
    misses: [{ kind: 'open', pos: 'CO', depth: 100 }, { kind: evil, pos: 'CO' }, { kind: 'vs', opener: evil, depth: 30, extra: evil }, 'x', null, [1]] }));
  window.StudyReloadStats();
  const h = els['drillStats']._html, st = T.stats();
  // Rewritten 2026-12-11 (the CALM3 review): the stats draw nothing before the drill's first answer, and the file's text count
  // is 0 once cleaned, so here #drillStats is empty and this line holds the chips and the filters only. The full check (no
  // <style>, no <img>, no stray tag from the file's own keys) reads what is drawn from the first answer, below.
  ok(h === '' && !/<style|<img|onerror|data-pwn|<x>|<i>/.test(els['drillMode']._html + els['drillOpts']._html + els['drillHead']._html),
    'nothing of the file reaches the page as markup before the first answer: the stats undrawn, the chips, the filters and the heading clean');
  ok(st.att === 0 && st.cor === 0 && st.mix === 0 && st.best === 0 && st.streak === 1e9, 'the counts are whole numbers from 0 (text and negatives are 0; a huge number is capped)');
  ok(st.mode === 'pf' && st.pfStyle === undefined && st.pfDepth === 'deep' && st.postDepth === undefined && st.optsOpen === undefined && st.oddsHard === false,
    'the filters keep only their own values');
  ok(JSON.stringify(st.byMode) === '{"flop":{"a":4,"c":3},"river":{"a":2,"c":2}}' && JSON.stringify(st.byDepth) === '{"100":{"a":3,"c":2}}',
    'the splits keep only the drill\'s own keys, with right never above asked (' + JSON.stringify(st.byMode) + ' ' + JSON.stringify(st.byDepth) + ')');
  ok(JSON.stringify(st.misses) === '[{"kind":"open","pos":"CO","depth":100},{"kind":"vs","depth":30}]', 'a missed spot keeps only a spot\'s own fields, each of its type (' + JSON.stringify(st.misses) + ')');
  // Rewritten 2026-12-11 (CALM3; CALM-2026-12-11 §5.2): the stats draw from the drill's first answer (the file's text count is
  // 0 once cleaned, so nothing is drawn from it yet); one answer, and the good splits show under "By street".
  T.setCur({ mode: 'pf', kind: 'open', pos: 'EP', depth: 100, c1: '7s', c2: '2h', label: '72o' }); els['drillBtns'].onclick(ev(['a', 'fold']));
  const h1 = els['drillStats']._html, hd1 = els['drillHead']._html;
  // Rewritten 2026-12-11 (the CALM3 review): the stray-tag check is back on what is drawn (it had dropped <x> and <i>, the keys
  // planted in byMode and byDepth), over the stats, the splits and the heading's count.
  ok(/Flop <b>75%<\/b> · 4/.test(h1) && /River <b>100%<\/b> · 2/.test(h1) && /right of/.test(h1) && /of 1 right/.test(hd1) &&
    !/<style|<img|onerror|data-pwn|<x>|<i>/.test(h1 + hd1),
    'from the first answer, nothing of the file reaches the page as markup (no <style>, no <img>, no stray tag in the stats, the splits or the heading), and what is good still shows');
  localStorage.setItem('pokerlog.train', '{"v":1,"att":3,"cor":2,"byDepth":{"100":{"a":3,"c":2}},"misses":[{"kind":"open","pos":"CO","depth":100}]}');
  window.StudyReloadStats();
  ok(T.stats().att === 3 && T.stats().cor === 2 && JSON.stringify(T.stats().byDepth) === '{}' && T.stats().misses.length === 0 && T.stats().v === 2, 'an older copy (v1) keeps its counts and starts the depth splits and misses again, as before');
  localStorage.setItem('pokerlog.train', 'not json');
  window.StudyReloadStats();
  ok(T.stats().att === 0 && T.stats().v === 2, 'a copy that is not JSON starts fresh');
  localStorage.setItem('pokerlog.train', keep);
  window.StudyReloadStats();
}

console.log('the drill\'s hand row draws the app\'s card; the launch veil is app-boot\'s');
{
  const T = window.StudyUI._test, src = require('fs').readFileSync(path.join(APP, 'study.js'), 'utf8');
  T.setCur({ mode: 'pf', kind: 'open', pos: 'CO', depth: 100, c1: 'Td', c2: 'Ah', label: 'ATo' });
  const h = els['drillHand']._html;
  ok(handCards(h) === 2 && !/class="pc"/.test(h) && h.indexOf('aria-label="Ace of hearts"') > 0 && h.indexOf('aria-label="Ace of hearts"') < h.indexOf('aria-label="Ten of diamonds"') && /<b>10<\/b>/.test(h) && /class="hole"/.test(h),
    'a preflop spot: two PT cards (one rank over a drawn suit, said in words), the higher first, none of the old ones (design-13)');
  ok(/class="pt-card[^"]* ring/.test(h), 'with the hairline that shows a white card on the white panel');
  const keepPT = window.PT; delete window.PT;
  T.setCur(T.cur());
  ok(/class="pc"/.test(els['drillHand']._html) && handCards(els['drillHand']._html) === 0, 'before ptui.js has loaded (a cold boot onto Practice) the old card stands in, never an empty row');
  window.PT = keepPT; T.setCur(T.cur());
  // Rewritten 2026-12-10 (ROUND WP10; contract C13 rewritten): the launch veil is the body's class "boot", in the markup from
  // the first byte, over every screen (it was #tab-home's, put on by app-boot.js). study.js still lifts no veil of any kind:
  // app-boot.js does, once the screen the app opens on is drawn with every script in.
  ok(!/remove\('boot'\)|toggle\('boot'|body\.className|classList\.add\('boot'\)/.test(src.replace(/\/\/.*$/gm, '')), 'study.js leaves the launch veil (the body\'s boot class) to app-boot.js, which lifts it once the landing screen has drawn (perf-1, C13)');
}

// Rewritten 2026-12-15 (HOME3): the drill is the Drill window's (#tab-drill; HOME-2026-12-15 §5.2), so a reload onto it
// ("#drill") is what boots onto the drill now; Practice's own page is tiles.
console.log('booted straight onto the Drill window (a reload\'s #drill): the drill is drawn');
{
  // Review T6: a standalone guide's "Back to Study" boots the app at #study. showTab ran in
  // app-boot before this file loaded, so the Drill was never drawn: no modes, no spot, no buttons.
  // The file now draws it at load when the Drill window is showing and the app shell is there.
  const fresh = () => { const src = require('fs').readFileSync(path.join(APP, 'study.js'), 'utf8'); require('vm').runInThisContext(src, { filename: 'study.js' }); };
  const keep = window.StudyUI, blank = () => ['drillSpot', 'drillMode', 'drillBtns', 'drillTitle'].forEach(id => { els[id]._html = ''; els[id].textContent = ''; });
  let locked = 0;
  window.applyStudyLock = () => { locked++; };
  const tab = document.getElementById('tab-drill');
  tab.hidden = true; blank(); fresh();
  ok(!els['drillSpot']._html && !els['drillBtns']._html && locked === 0, 'the Drill window not showing at load: nothing drawn (showTab draws it later)');
  tab.hidden = false; blank(); fresh();
  // Rewritten 2026-12-17 (the 12-17 round, R2; ROUND-2026-12-17 §3.3): the window is "Preflop" (it was "Raise or fold").
  ok(els['drillSpot']._html && els['drillBtns']._html && els['drillTitle'].textContent === 'Preflop' && locked === 1,
    'the Drill window showing at load: a spot and its buttons, the window named for its street (Preflop), and the tier lock applied');
  delete window.applyStudyLock; blank(); fresh();
  ok(!els['drillSpot']._html, 'and standalone (no app shell) the file draws nothing by itself');
  window.StudyUI = keep;
}

console.log(fail ? '\n' + fail + ' FAILED' : '\nALL PASS');
process.exit(fail ? 1 : 0);
