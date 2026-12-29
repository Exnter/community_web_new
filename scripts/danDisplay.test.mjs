// node --experimental-strip-types --test scripts/danDisplay.test.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {danDisplay} from '../src/components/danDisplay.ts'

for (const [mark, client, raw, acc, expected, note, reason] of [
  ['EX-06','Malody V',96,97.60667419433594,96,'dan.checkEligibility'],
  ['EX-04','Malody V',96,96.02156829833984,96,'dan.checkEligibility'],
  ['EX-07','Malody V',96,94.65093994140625,96],
  ['REG-09','Malody V',95,99.72198486328125,95,'dan.checkEligibility'],
  ['REG-10','4.3.7',95,99.74,95,'dan.checkEligibility'],
  ['EX-FINAL','4.3.7',96,95.99,96],
  ['EX-FINAL','Malody V',96,96.49999,96,'dan.checkEligibility'],
  ['REG-06','Malody V',95,99,95,'dan.invalid','INVALID_MOD'],
  ['REG-05','Malody V',95,94,95],
]) {
  test(mark + ' ' + client, () => {
    const record = Object.freeze({status:'FAIL',line:raw,play:{client,acc},failReason:reason})
    assert.deepEqual(danDisplay('v3',mark,record),{line:expected,mismatch:false,note})
  })
}
test('preserve other series, missing play and non-failure states', () => {
  for (const status of ['NONE','PASS','Choke']) {
    const record = {status,line:97}
    assert.equal(danDisplay('v3','EX-06',record).line,97)
    assert.deepEqual(danDisplay('ring','EX-06',{...record,play:{client:'Malody V',acc:99}}),
      {line:97,mismatch:false,note:undefined})
  }
})

import {prepareDan} from '../src/components/danDisplay.ts'
for (const [series,labels] of [['6k',['Start','1st','5th','9th']],['v3',['0th','10th','Ex-1','Ex-9','Ex-Final']],['catch',['0th','9th','10th','Final']]]) {
  test(series+' sorts by level and isolates missing status',()=>{
    const courses=labels.map((label,cid)=>({cid,label,standard:{status:'PASS'}})).reverse()
    const out=prepareDan([{series,courses:[...courses,{cid:999,label:'bad'}]}])
    assert.deepEqual(out.sets[0].courses.map(c=>c.label),labels)
    assert.deepEqual(out.skipped,[999])
  })
}
test('closed series excludes records and rating',()=>{
  const s=prepareDan([{series:'ring',leaderboardOpen:false,courses:[{}],rating:{}}]).sets[0]
  assert.deepEqual(s.courses,[])
  assert.equal(s.rating,undefined)
})
import {danSummary} from '../src/components/danDisplay.ts'
test('diagnostic summary contains counts only',()=>{
  const [out]=danSummary([{series:'v3',courses:[{cid:113081,mark:'EX-06',
    standard:{status:'FAIL',line:96,play:{acc:97.61,client:'Malody V',date:'2025-08-14'}},
    gokou:{status:'PASS',line:96}}]}])
  assert.equal(out.lineMismatch,0)
  assert.equal(out.passWithoutPlay,1)
  assert.equal(out.checkEligibility,1)
  assert.doesNotMatch(JSON.stringify(out),/113081|97\.61|2025-08-14/)
})

test('Gokou-only never copies a score or increments standard passes',()=>{
 const course={cid:113074,label:'9th',standard:{status:'GOKOU_ONLY',play:{acc:99.72}},gokou:{status:'PASS',verifiedSource:{client:'Malody V',judge:'E'}}}
 const result=prepareDan([{series:'v3',courses:[course]}]).sets[0]
 assert.equal(result.courses[0].standard.play,undefined)
 assert.equal(result.courses.filter(c=>c.standard.status==='PASS').length,0)
 assert.equal(danSummary([result])[0].gokouOnly,1)
 assert.equal(prepareDan([{courses:[{...course,gokou:{status:'NONE'}}]}]).skipped.length,1)
})
test('legacy failure and confirmed standard pass preserved',()=>{
 for(const status of ['FAIL','PASS','NONE','Choke']){
  const course={cid:113074,label:'9th',standard:{status},gokou:{status:'PASS'}}
  assert.equal(prepareDan([{courses:[course]}]).sets[0].courses[0].standard.status,status)
 }
})

import {courseView,courseMatches} from '../src/components/danDisplay.ts'
test('PASS union counts each course once and does not copy E into standard',()=>{
 const e={status:'PASS',play:{judge:'E',acc:99.72,mods:[]}}
 const c={status:'PASS',play:{judge:'C',acc:96.57,mods:[]}}
 const rows=[{standard:c},{standard:c,gokou:e},{standard:{status:'GOKOU_ONLY'},gokou:e},{standard:{status:'FAIL',play:e.play},gokou:e}]
 assert.equal(rows.filter(r=>courseMatches(r,'standard','PASS')).length,4)
 assert.equal(rows.filter(r=>courseMatches(r,'standard','gokouPass')).length,3)
 assert.equal(rows.filter(r=>courseMatches(r,'standard','notPassed')).length,0)
 assert.equal(courseView(rows[3],'standard').play,undefined)
 assert.equal(courseView(rows[1],'standard').play.acc,96.57)
 assert.equal(courseView(rows[1],'gokou').play.acc,99.72)
})
test('no award inferred from E without server PASS',()=>{
 const r={standard:{status:'FAIL'},gokou:{status:'FAIL',play:{judge:'E',acc:99.99}}}
 assert.equal(courseMatches(r,'standard','PASS'),false)
})

function fromServer(play,extra={}) {
 const gokou={status:'PASS',line:96,play,...extra}
 const standard={status:'GOKOU_ONLY',line:96}
 return prepareDan([{series:'v3',courses:[{cid:113081,label:'Ex-6',standard,gokou}]}]).sets[0].courses[0]
}
for(const [client,judge,platform,legacy437Overwritten,valid] of [
 ['Malody V','C','pc',false,false],['Malody V','D','mobile',false,false],
 ['Malody V','E','pc',false,true],['PE','E','mobile',false,true],
 ['4.3.7','D','pc',false,true],['4.3.7','E','pc',false,true],
 ['4.3.7','D','pc',true,false],['4.3.7','D','mobile',false,false],
 ['4.3.7','E','mobile',false,true],['4.3.7','D',undefined,undefined,false],
 ['4.3.7','E',undefined,undefined,true],['PC 4.3.7','D',undefined,undefined,true]
]){
 test(JSON.stringify([client,judge,platform,legacy437Overwritten]),()=>{
   const c=fromServer({client,judge,platform,legacy437Overwritten})
   assert.equal(courseMatches(c,'standard','PASS'),!legacy437Overwritten)
   assert.equal(courseMatches(c,'gokou','PASS'),!legacy437Overwritten)
   if(legacy437Overwritten) assert.equal(c.gokou.play,undefined)
   else assert.equal(danDisplay('v3','EX-06',c.gokou,'gokou').note,valid?undefined:'dan.sourceMismatch')
 })
}
test('server PASS without details remains visible; no score invented',()=>{
 const c=fromServer(undefined)
 assert.equal(c.gokou.status,'PASS')
 assert.equal(c.gokou.play,undefined)
 assert.equal(c.standard.status,'GOKOU_ONLY')
 assert.equal(fromServer(undefined,{verifiedSource:{client:'Malody V',judge:'E'}}).gokou.status,'PASS')
})
test('remove stale standard and single scores and stale best separately',()=>{
 const stale={client:'4.3.7',judge:'D',legacy437Overwritten:true}
 const ok={client:'Malody V',judge:'E'}
 const row={status:'PASS',play:stale,line:95}
 const c=fromServer(ok,{best:stale,singles:[{...row,first:row}]})
 assert.equal(c.gokou.best,undefined)
 assert.equal(c.gokou.singles[0].first.status,'NONE')
 assert.equal(c.gokou.singles[0].play,undefined)
 const s=prepareDan([{series:'v3',courses:[{cid:1,label:'1st',standard:{...row,play:{...stale,judge:'B'}}}]}])
 assert.equal(s.sets[0].courses[0].standard.status,'NONE')
})

// Synthetic fixtures for reported display cases; player IDs are anonymised
// (task book §5: do not commit raw player data).
for(const [tag,series,cid,mark,client,judge,acc,line,status,track] of [
 ['case1','v3',113065,'REG-00','Malody V','E',99.74967,95,'FAIL','standard'],
 ['case2','v3',113075,'REG-10','4.3.7','E',98.90073,95,'FAIL','gokou'],
 ['case3','v3',113075,'REG-10','Malody V','C',95.88063,95,'FAIL','standard'],
 ['case4','v3',113078,'EX-03','4.3.7','C',96.44980,96,'FAIL','standard'],
 ['case5','catch',161467,undefined,'4.3.7','E',99.991287,96,'FAIL','standard'],
 ['case6','ring',116548,undefined,'4.3.7','E',99.164007,97,'FAIL','standard'],
 ['case7','ring',116549,undefined,'4.3.7','E',99.155145,97,'PASS','standard'],
 ['case8','6k',116109,undefined,'4.3.7','C',96.91955,96,'PASS','standard']
]) test(`API fixture ${tag}/${cid}/${track}`,()=>{
 const play={client,judge,acc}; const record={status,line,play}
 const course={cid,label:'test',mark,standard:{status:'NONE',line},[track]:record}
 const result=prepareDan([{series,courses:[course]}]).sets[0].courses[0][track]
 assert.equal(result.status,status)
 assert.deepEqual(result.play,play)
 const display=danDisplay(series,mark,result,track)
 assert.equal(display.line,line)
 assert.equal(display.note,status==='FAIL'?'dan.checkEligibility':undefined)
})
test('non-E unknown 4.3.7 failure stays visible without awarding Gokou',()=>{
 const record={status:'FAIL',line:95,play:{client:'4.3.7',judge:'D',acc:99}}
 const c=prepareDan([{series:'v3',courses:[{cid:1,label:'1st',standard:record,gokou:record}]}]).sets[0].courses[0]
 assert.equal(c.gokou.status,'FAIL')
 assert.equal(courseMatches(c,'gokou','PASS'),false)
 assert.equal(danDisplay('v3','REG-01',c.gokou,'gokou').note,'dan.sourceMismatch')
})
for (const [client, platform, judge, line, valid] of [
  ['4.3.7','pc','D',96,true],
  ['4.3.7','pc','E',96,true],
  ['PC 4.3.7',undefined,'D',96,true],
  ['4.3.7',undefined,'D',96,false],
  ['4.3.7',undefined,'E',96,true],
  ['4.3.7','mobile','E',96,true],
  ['Malody V','pc','D',96,false],
  ['Malody V','pc','E',96,true],
  ['Unknown',undefined,'E',96,false],
]) test(`EX-06 gokou ${client} ${platform} ${judge}`, () => {
  for (const pro of [undefined, true, false]) {
    const play = { client, platform, judge, acc: 99, pro }
    assert.deepEqual(danDisplay('v3','EX-06',{status:'PASS',line,play},'gokou'),
      {line, mismatch:false, note:valid ? undefined : 'dan.sourceMismatch'})
  }
})
for(const series of ['v3','v4']) test(series+' PC raw E and summary',()=>{
 const gokou={status:'PASS',line:96,play:{client:'4.3.7',platform:'pc',judge:'E',rawJudge:'E',acc:96,mods:['Death']}}
 assert.deepEqual(danDisplay(series,'EX-06',gokou,'gokou'),{line:96,mismatch:false,note:undefined})
 const record={...gokou,line:96,play:{...gokou.play,client:'Malody V',acc:97}}
 assert.equal(danSummary([{series,courses:[{mark:'EX-06',standard:{status:'NONE',line:96},gokou:record}]}])[0].lineMismatch,0)
})
test('legacy API line is visible and counted exactly once',()=>{
 const standard={status:'PASS',line:96.5}
 assert.equal(danDisplay('v3','EX-06',standard).line,96.5)
 assert.equal(danSummary([{series:'v3',courses:[{mark:'EX-06',standard,gokou:{status:'NONE',line:96}}]}])[0].lineMismatch,1)
})

for(const [series,mark,expected] of [['v3','REG-10',95],['v3','EX-06',96],['v4','REG-10',96],['v4','EX-06',96]])
 test(series+' '+mark+' both tracks',()=>{
  for(const track of ['standard','gokou']){
   assert.equal(danDisplay(series,mark,{status:'NONE'},track).line,expected)
   assert.equal(danDisplay(series,mark,{status:'NONE',line:expected},track).mismatch,false)
   assert.equal(danDisplay(series,mark,{status:'NONE',line:95.5},track).mismatch,true)
  }
 })
test('v3 without mark preserves API line',()=>{
 assert.deepEqual(danDisplay('v3',undefined,{status:'PASS',line:95}),{line:95,mismatch:false,note:undefined})
})
test('malformed v3 mark does not fabricate a line mismatch',()=>{
 for(const mark of ['REG-XX','EX-99','EX-FINAL-X','reg-06'])
  assert.deepEqual(danDisplay('v3',mark,{status:'PASS',line:95.7}),{line:95.7,mismatch:false,note:undefined})
})
