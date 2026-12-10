import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readingAuditPolicy,readingAuditScenarios} from './lib/reading-audit-policy.mjs'

test('reader audit enumerates both notations and both actual reading policies',()=>{
 assert.equal(readingAuditPolicy(),undefined)
 assert.equal(readingAuditScenarios({matrix:true}).length,4)
 for(const {readerMode} of readingAuditScenarios({matrix:true})){
  const policy=readingAuditPolicy(readerMode)
  assert.equal(policy.widthRange.step,10)
  assert.equal(policy.widthRange.maximum,readerMode==='compact'?720:640)
  assert.deepEqual(policy.fontCostRange,{minimum:540,maximum:720})
  assert.equal(policy.spacingTiers.numbered.length,2)
  assert.equal(policy.spacingTiers.staff.length,2)
 }
 assert.throws(()=>readingAuditPolicy('unknown'),/Invalid reader mode/)
 assert.deepEqual(readingAuditScenarios({staff:true,mode:'compact'}),[{notation:'staff',readerMode:'compact'}])
})

test('matrix summaries distinguish page savings from same-page type size and ignore unmatched inputs',async()=>{
 const {summarizeReadingAudit}=await import('./lib/reading-audit-policy.mjs')
 const entries=[]
 for(const [file,pages,width] of [['a',2,540],['b',1,600],['c',1,540]])entries.push({file,notation:'numbered',readerMode:'comfortable',pages,width})
 for(const [file,pages,width] of [['a',1,700],['b',1,540],['c',1,550],['unpaired',1,540]])entries.push({file,notation:'numbered',readerMode:'compact',pages,width})
 assert.deepEqual(summarizeReadingAudit(entries).comparisons,[{notation:'numbered',pairedScores:3,fewerPages:1,morePages:0,samePagesLargerFont:1,samePagesSmallerFont:1,samePagesSameFont:0,savedPages:1}])
})

test('alternate aggregation summary separates tier changes, width changes and page savings',async()=>{
 const {summarizeAggregationAudit}=await import('./lib/reading-audit-policy.mjs')
 const entry=(pages,width,otherPages,otherWidth,tier=false)=>({notation:'staff',readerMode:'compact',pages,width,
  aggregation:{intervalWinner:{pages,width},rowWinner:{pages:otherPages,width:otherWidth},changedWidth:width!==otherWidth,changedTier:tier}})
 assert.deepEqual(summarizeAggregationAudit([entry(2,600,1,640),entry(1,600,1,540),entry(1,580,1,610),entry(1,540,1,540,true)]),[
  {notation:'staff',readerMode:'compact',scores:4,changedWidth:3,changedTier:1,fewerPages:1,morePages:0,savedPages:1,samePagesLargerFont:1,samePagesSmallerFont:1}])
})
