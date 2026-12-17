import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

const decoded = process.env.FOOTBALL_AGENT_SRC;
let world;
if (decoded) {
  world = JSON.parse(readFileSync('world.json'));
  registerHooks({ resolve(s, c, next) {
    return s.startsWith('football-agent/')
      ? { url: new URL('../src/' + s, import.meta.url).href, shortCircuit: true } : next(s, c);
  } });
} else {
  const html = readFileSync(process.env.FOOTBALL_AGENT_HTML ?? new URL('../index.html', import.meta.url), 'utf8');
  const { imports } = JSON.parse(html.match(/<script type="importmap">\s*(.*?)<\/script>/s)[1]);
  registerHooks({ resolve(s, c, next) {
    return imports[s] ? { url: imports[s], shortCircuit: true } : next(s, c);
  } });
  world = JSON.parse(gunzipSync(Buffer.from(html.match(/id="offline-data">([^<]+)/)[1], 'base64')))['./world.json'];
}
const { newCareer, turn } = await import('football-agent/engine.mjs');
const { advanceClubGovernance, boardOperatingInCrisis, boardPolicy, clubBoardView, clubPolicies } = await import('football-agent/club-governance.mjs');

const membership = new Map(world.ligs.map(l => [l.id, l]));
const stockBoards = career => world.clubs.flatMap(club => {
  const board = career.systems.clubRecords[club.id]?.board;
  return board ? [{ club, board }] : [];
});
const countSport = values => values.filter(({board}) => board.policy === 'compete').length;
function synthetic(nations=['ENG']) {
  const ligs = nations.flatMap((ulke,i)=> [1,2].map((seviye,j)=>({id:9000+i*10+j,tip:1,seviye,ulke,name:ulke+seviye})));
  const clubs = ligs.flatMap(ligue => Array.from({length:12},(_,i) => ({
    id:ligue.id*10+i, name:ligue.name+i, lig:ligue.id, rep:i<=1?4:i<=4?3:i<=8?2:1, ulke:94,
  })));
  return {...world,ligs,clubs};
}
function sporting(w, career, club) {
  const board=clubBoardView(w,career,club);
  board.targetYear=null;
  board.policy='compete';
  return clubBoardView(w,career,club);
}

test('small and lower-tier clubs have a balanced seeded mix, stable after reload', () => {
  for (const seed of [44061,123,610017]) {
    const career = newCareer('Players2',seed);
    advanceClubGovernance(world,career);
    const all=stockBoards(career), lowRep=all.filter(({club})=>club.rep<4);
    const lower=all.filter(({club})=>membership.get(club.lig)?.seviye>1);
    for(const teams of [all,lowRep,lower]) {
      const rate=countSport(teams)/teams.length;
      assert.ok(rate > .24 && rate < .46, rate);
    }
    const saved=JSON.parse(JSON.stringify(career));
    advanceClubGovernance(world,saved);
    for(const {club,board} of all) assert.deepEqual(saved.systems.clubRecords[club.id].board,board);
  }
});
test('targets reflect the actual competition and same-division strength', () => {
  const w = synthetic(['ENG','USA']);
  const c = newCareer('Players2',44061);
  const [eng, lower, usa, usaLower] = w.ligs;
  const clubs = league => w.clubs.filter(club=>club.lig===league.id);
  const direct = sporting(w,c,clubs(lower)[0]);
  const playoff = sporting(w,c,clubs(lower)[2]);
  const climber = sporting(w,c,clubs(lower)[11]);
  assert.deepEqual([direct.targetKind,direct.targetRank],['Doğrudan yükselme',2]);
  assert.deepEqual([playoff.targetKind,playoff.targetRank],['Yükselme play-off hattı',6]);
  assert.deepEqual([climber.targetKind,climber.targetRank],['Üst sıralara tırman',10]);
  assert.match(sporting(w,c,clubs(eng)[0]).targetKind,/Şampiyonluk|Zirve/);
  assert.doesNotMatch(sporting(w,c,clubs(usaLower)[0]).targetKind,/yükselme/i);
});
test('archived same-league form nudges next year without redesignating this season', () => {
  const w=synthetic();
  const c=newCareer('Players2',44061);
  const league=w.ligs[0];
  const team=w.clubs.filter(x=>x.lig===league.id);
  const expected=sporting(w,c,team[7]).targetRank;
  const target=team[7];
  const previous=[target,...team.filter(x=>x.id!==target.id)].map(x=>({id:x.id,played:22}));
  c.systems.competitions={leagueHistory:[{year:c.year,tables:{[league.id]:previous}}]};
  assert.equal(clubBoardView(w,c,target).targetRank,expected);
  c.year++;
  assert.ok(clubBoardView(w,c,target).targetRank < expected);
});
test('financial override suspends sporting posture, not owner/program/season target, and spends nothing', () => {
  const career=newCareer('Players2',44061);
  const club=world.clubs.find(c=>c.id===3076);
  const board=sporting(world,career,club);
  career.systems.chairClub=club.id;
  career.holdings[club.id]=6000;
  const state=career.systems.clubRecords[club.id];
  state.cash=20000;
  state.strategy='expensive';
  state.finance={arrears:45000};
  const target=board.targetRank;
  assert.equal(boardOperatingInCrisis(career,club),true);
  assert.equal(boardPolicy(career,club),clubPolicies.balance);
  advanceClubGovernance(world,career);
  assert.equal(board.policy,'compete');
  assert.equal(board.targetRank,target);
  assert.equal(state.strategy,'expensive');
  assert.equal(state.cash,20000);
  state.finance.arrears=0;
  state.finance.workout={missed:4};
  assert.equal(boardPolicy(career,club),clubPolicies.balance);
  state.finance.workout.missed=0;
  assert.equal(boardPolicy(career,club),clubPolicies.compete);
});
test('legacy policy refresh waves are bounded and leave old identities and chair platform intact', () => {
  const c=newCareer('Players2',44061);
  advanceClubGovernance(world,c);
  const clubs=stockBoards(c);
  const snapshots=new Map(clubs.map(({club,board})=>[club.id, {name:board.name, term:board.termEnd, target:board.targetRank}]));
  for (const {board} of clubs) {
    delete board.styleVersion;
    board.policy='balance';
  }
  const chair=clubs.find(({club})=>club.id===3076);
  c.systems.chairClub=chair.club.id;
  c.holdings[chair.club.id]=6000;
  const delayed=clubs.find(({club})=>club.id===3077);
  c.systems.clubRecords[delayed.club.id].finance={arrears:5000};
  c.week=23;
  advanceClubGovernance(world,c);
  const done=clubs.filter(({board})=>board.styleVersion===2).length;
  assert.ok(done>50 && done<clubs.length/2, done);
  assert.equal(delayed.board.styleVersion,undefined);
  assert.equal(chair.board.policy,'balance');
  for(const {club,board} of clubs) {
    assert.equal(board.name,snapshots.get(club.id).name);
    assert.equal(board.termEnd,snapshots.get(club.id).term);
    assert.equal(board.targetRank,snapshots.get(club.id).target);
  }
  c.systems.clubRecords[delayed.club.id].finance.arrears=0;
  c.year+=1;
  c.week=51;
  advanceClubGovernance(world,c,51);
  assert.ok(countSport(clubs.filter(({club})=>!['ESP','TUR'].includes(membership.get(club.lig)?.ulke)))>600);
  assert.equal(delayed.board.styleVersion,2);
  assert.equal(chair.board.policy,'balance');
});

test('completed shareholder terms allow orderly turnover but do not eject the player owner', () => {
  const c=newCareer('Players2',44061);
  const w=synthetic(['ENG']);
  advanceClubGovernance(w,c);
  const active=w.clubs[0];
  c.systems.chairClub=active.id;c.holdings[active.id]=6000;
  for(const club of w.clubs) {
    const b=c.systems.clubRecords[club.id].board;
    b.termEnd=turn(c)+3*52;
    b.confidence=65;
  }
  c.year+=3;
  advanceClubGovernance(w,c,1);
  const boards=w.clubs.map(club=>c.systems.clubRecords[club.id].board);
  assert.equal(boards[0].seq,0);
  assert.equal(c.systems.chairClub,active.id);
  assert.ok(boards.some(b=>b.seq===1&&b.history[0].reason.includes('Görev süresi')));
  assert.ok(boards.some(b=>b.seq===0));
  assert.ok(boards.every(b=>b.termEnd>turn(c)));
});
