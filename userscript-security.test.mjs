import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import vm from 'node:vm'

const source=await fs.readFile(new URL('./uploader.user.js',import.meta.url),'utf8')
const helper=source.match(/const productionStudioOrigin=.*?function authorizedStudioOrigin\(value\).*?catch\{return ''\}\}/s)?.[0]
assert.ok(helper,'origin authorization helper exists')
const context={URL}
vm.runInNewContext(helper+';this.authorizedStudioOrigin=authorizedStudioOrigin',context)

test('bridge probes only answer explicitly authorized Studio origins',()=>{
  assert.equal(context.authorizedStudioOrigin('https://evil.example'),'')
  assert.equal(context.authorizedStudioOrigin('https://emote-forge.itschase.workers.dev/path'),'https://emote-forge.itschase.workers.dev')
  assert.equal(context.authorizedStudioOrigin('http://127.0.0.1:5173'),'http://127.0.0.1:5173')
  assert.equal(context.authorizedStudioOrigin('https://127.0.0.1:5173'),'')
})

const session='43941b19-26c2-4b45-b1f6-ff91606b3f51'
const worker='a9ef2bd0-0646-42c5-8e1c-2e52f0251f67'
const studio='https://emote-forge.itschase.workers.dev'
function boot(path,{form=false}={}){
  const location=new URL(path,'https://emoji.gg')
  const navigations=[],messages=[],selectors=[]
  location.replace=target=>navigations.push(target)
  vm.runInNewContext(source,{
    URL,URLSearchParams,location,GM_getValue:()=>null,
    window:{opener:{postMessage:(data,target)=>messages.push({data,target})}},
    document:{querySelector(selector){selectors.push(selector);return form?{}:null}},
  })
  return {navigations,messages,selectors}
}
test('legacy managed launch URLs upgrade, but normal picker and sticker visits are untouched',()=>{
  const qs=new URLSearchParams({browser_studio_session:session,browser_studio_worker:worker,browser_studio_origin:studio})
  const local='?upload_studio_worker='+worker
  assert.deepEqual(boot('/submit?'+qs).navigations,['/submit/emoji?'+qs])
  assert.deepEqual(boot('/submit'+local).navigations,['/submit/emoji'+local])
  assert.deepEqual(boot('/submit').navigations,[])
  assert.deepEqual(boot('/submit/sticker'+local).navigations,[])
  qs.set('browser_studio_origin','https://evil.example')
  assert.deepEqual(boot('/submit?'+qs).navigations,[])
})
test('a probe only succeeds on the dedicated route with the live-style file input',()=>{
  const query='?'+new URLSearchParams({browser_studio_probe:session,browser_studio_origin:studio})
  assert.equal(boot('/submit'+query,{form:true}).messages.length,0)
  assert.equal(boot('/submit/emoji'+query).messages.length,0)
  const actual=boot('/submit/emoji'+query,{form:true})
  assert.equal(actual.messages[0].target,studio)
  assert.equal(actual.messages[0].data.session,session)
  assert.equal(actual.messages[0].data.active,true)
  assert.match(actual.selectors[0],/#media-upload.*\[multiple\]/)
})

const classifier=source.match(/  function readSubmissionOutcome[\s\S]+?(?=\n  function uniqueRetryTitle)/)?.[0]
assert.ok(classifier)
vm.runInNewContext(classifier+';this.readSubmissionOutcome=readSubmissionOutcome',context)
function classify(label,kind,note=''){
  const row={textContent:note,querySelector(selector){
    if(selector==='.eg-upload-result-status')return label?{textContent:label,classList:{contains:type=>type===kind}}:null
    return {textContent:note}
  }}
  return context.readSubmissionOutcome(row,'asset-a')
}

test('new Emoji.gg results preserve accepted, rejected, unconfirmed, and duplicate distinctions',()=>{
  assert.equal(classify('Submitted','is-success','Sent for approval.').status,'submitted')
  assert.equal(classify('Needs attention','is-error','File is too large.').status,'retry')
  assert.equal(classify('Needs attention','is-error','Already exists').status,'uncertain')
  assert.equal(classify('Not confirmed','is-error','Too many attempts.').status,'uncertain')
  assert.equal(classify('Submitted','is-error','Unexpected styling.').status,'uncertain')
  assert.equal(classify(null,null).status,'uncertain')
  assert.equal(classify('Submitted','is-success').assetId,'asset-a')
})
test('a worker reloads the emoji form after each batch and does not redirect via Stickers',()=>{
  assert.doesNotMatch(source,/\/submit\/sticker/)
  assert.match(source,/send\('EMOTE_FORGE_RESULT'.*?location\.reload\(\)/s)
  assert.match(source,/#submission-results #submission-list \.eg-upload-result/)
  assert.match(source,/status=!batch\?\.submittedToSite\?'retry':'uncertain'/)
  assert.match(source,/batch\.submittedToSite = true;\s+document\.querySelector\('#final-submit'\)\.click\(\)/)
})
