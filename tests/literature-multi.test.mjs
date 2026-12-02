import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchLiterature,SEARCH_PROVIDERS,literatureFailure} from '../electron/literature.mjs';

test('six sources preserve metadata and abstracts, merge duplicate DOIs and advance independent cursors',async()=>{
 const calls=[],progress=[];
 const fetcher=async(value,options)=>{
  const u=new URL(value);calls.push({u,options});
  if(u.hostname==='api.crossref.org')return Response.json({message:{items:[{DOI:'10.1/shared',title:['Shared evidence'],published:{'date-parts':[[2026,9,1]]}}]}});
  if(u.hostname==='www.ebi.ac.uk')return Response.json({nextCursorMark:'cursor2',resultList:{result:[{doi:'10.1/shared',title:'Shared evidence',abstractText:'<p>Measured evidence.</p>'}]}});
  if(u.pathname.endsWith('esearch.fcgi'))return Response.json({esearchresult:{idlist:['123']}});
  if(u.pathname.endsWith('esummary.fcgi'))return Response.json({result:{123:{title:'Shared evidence',authors:[{name:'A Scientist'}],articleids:[{idtype:'doi',value:'10.1/shared'}],pubdate:'2026 Sep 1',sortpubdate:'2026/09/01 00:00'}}});
  if(u.hostname==='export.arxiv.org')return new Response('<feed><entry><id>http://arxiv.org/abs/2601.12345v1</id><title>Preprint &amp; evidence</title><published>2026-01-10T00:00:00Z</published><summary>Measured results.</summary><author><name>A Researcher</name></author></entry></feed>');
  if(u.hostname==='api.semanticscholar.org')return Response.json({next:8,data:[{title:'Semantic evidence',paperId:'abc',year:2026,externalIds:{DOI:'10.1/semantic'},authors:[{name:'B Scientist'}],abstract:'Semantic abstract.'}]});
  if(u.hostname==='api.openalex.org')return Response.json({results:[{id:'https://openalex.org/W123',title:'Shared evidence',doi:'https://doi.org/10.1/shared',publication_date:'2026-09-01',abstract_inverted_index:{Open:[0],evidence:[1]},authorships:[{author:{display_name:'C Scientist'}}]}]});
  throw new Error('Unexpected host');
 };
 const first=await searchLiterature('phage & NAD+',fetcher,{limit:8,fromDate:'2025-01-01',toDate:'2026-10-27',onProgress:e=>progress.push(e)});
 assert.deepEqual(first.providers,SEARCH_PROVIDERS);assert.deepEqual(first.warnings,[]);assert.equal(calls.length,7);
 assert.equal(first.papers.length,3);assert.match(first.papers.find(p=>p.doi==='10.1/shared').provider,/PubMed.*OpenAlex/);
 assert.equal(first.papers.find(p=>p.provider==='arXiv').title,'Preprint & evidence');
 assert.equal(first.papers.find(p=>p.provider==='arXiv').url,'https://arxiv.org/abs/2601.12345v1');
 assert.ok(calls.every(c=>!c.options.headers.Authorization));assert.equal(progress.filter(e=>e.status==='completed').length,6);
 calls.length=0;
 await searchLiterature('phage & NAD+',fetcher,{limit:8,next:first.next,offset:first.next.crossrefOffset,cursorMark:first.next.europePmcCursor});
 assert.equal(calls.find(c=>c.u.pathname.endsWith('esearch.fcgi')).u.searchParams.get('retstart'),'1');
 assert.equal(calls.find(c=>c.u.hostname==='export.arxiv.org').u.searchParams.get('start'),'1');
 assert.equal(calls.find(c=>c.u.hostname==='api.openalex.org').u.searchParams.get('page'),'2');
 assert.equal(calls.find(c=>c.u.hostname==='api.semanticscholar.org').u.searchParams.get('offset'),'8');
});

test('rate limits and malformed sources retain good results and cancellation reaches all adapters',async()=>{
 const result=await searchLiterature('phage',async url=>url.includes('crossref')?Response.json({message:{items:[{title:['Available evidence'],DOI:'10.1/one'}]}}):Response.json({}, {status:429}));
 assert.equal(result.papers.length,1);assert.equal(result.warnings.length,5);assert.ok(result.warnings.some(w=>w.startsWith('OpenAlex')));
 const controller=new AbortController();let started=0;
 const pending=searchLiterature('phage',async(_,options)=>{started++;return new Promise((_,reject)=>{options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});});},{signal:controller.signal});
 assert.equal(started,6);controller.abort();await assert.rejects(pending,/取消/);
});

test('successful source is reported before a stalled source finishes and survives its failure',async()=>{
 let release;const slow=new Promise(resolve=>{release=resolve;});const progress=[];
 const pending=searchLiterature('mycobacterium',async value=>{
  if(value.includes('crossref'))return Response.json({message:{items:[{DOI:'10.1/early',title:['Early paper']}]}});
  await slow;return Response.json({}, {status:502});
 },{providers:['Crossref','Europe PMC'],onProgress:update=>progress.push(update)});
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok(progress.some(p=>p.provider==='Crossref'&&p.status==='completed'&&p.papers[0].title==='Early paper'));
 assert.ok(!progress.some(p=>p.provider==='Europe PMC'&&p.status==='failed'));
 release();const result=await pending;
 assert.equal(result.papers.length,1);assert.match(result.warnings[0],/Europe PMC.*HTTP 502/);
 assert.match(progress.find(p=>p.status==='failed').warning,/HTTP 502/);
});

test('provider diagnostics distinguish failures without echoing raw errors',()=>{
 assert.match(literatureFailure('Source',{status:429}),/限流.*429/);
 assert.match(literatureFailure('Source',{status:403}),/拒绝访问.*403/);
 assert.match(literatureFailure('Source',{name:'TimeoutError'}),/超时/);
 assert.match(literatureFailure('Source',new SyntaxError('bad payload')),/格式异常/);
 assert.ok(!literatureFailure('Source',new Error('secret query or token')).includes('secret'));
});

test('a DOI link uses exact provider lookups and excludes unrelated records',async()=>{
  const doi='10.1038/nature12373',calls=[];
  const result=await searchLiterature('https://doi.org/10.1038/Nature12373',async url=>{
    const u=new URL(url);calls.push(u);
    if(u.hostname==='api.crossref.org'){
      assert.equal(decodeURIComponent(u.pathname),'/works/'+doi);
      return Response.json({message:{DOI:doi,title:['Matching work']}});
    }
    if(u.hostname==='www.ebi.ac.uk'){
      assert.equal(u.searchParams.get('query'),'DOI:"'+doi+'"');
      return Response.json({resultList:{result:[{doi:'10.9999/other',title:'Unrelated result'},{doi,title:'Matching work',abstractText:'An abstract'}]}});
    }
    throw new Error('Unexpected URL');
  },{providers:['Crossref','Europe PMC']});
  assert.equal(calls.length,2);
  assert.equal(result.papers.length,1);
  assert.equal(result.papers[0].doi,doi);
  assert.equal(result.papers[0].abstract,'An abstract');
});

test('an unregistered DOI is an empty exact lookup while malformed provider output is an error',async()=>{
  const empty=await searchLiterature('DOI: 10.9999/absent',async()=>Response.json({}, {status:404}),{providers:['Crossref']});
  assert.deepEqual(empty.papers,[]);
  assert.deepEqual(empty.warnings,[]);
  await assert.rejects(searchLiterature('example',async()=>Response.json({message:'unavailable'}),{providers:['Crossref']}),/格式异常/);
});
