import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GitHubUpdates,newerVersion,releaseAsset,UPDATE_REPOSITORY} from '../electron/github-updates.mjs';

const blob=Buffer.from('local update test');
const digest=createHash('sha256').update(blob).digest('hex');
const configuredAsset={
  name:'Congdu-1.1.5-win-x64.zip',state:'uploaded',
  browser_download_url:`https://github.com/${UPDATE_REPOSITORY}/releases/download/v1.1.5/Congdu-1.1.5-win-x64.zip`,
  size:blob.length,digest:'sha256:'+digest
};
const release={tag_name:'v1.1.5',draft:false,prerelease:false,assets:[configuredAsset]};

test('latest releases require a newer stable version and a pinned digest-bearing asset',()=>{
  assert.equal(newerVersion('1.10.0','1.9.9'),true);
  assert.equal(newerVersion('1.1.4','1.1.4'),false);
  assert.equal(newerVersion('1.1.5-beta','1.1.4'),false);
  assert.equal(releaseAsset(release,'1.1.5'),null);
  assert.equal(releaseAsset({...release,prerelease:true},'1.1.4'),null);
  assert.equal(releaseAsset(release,'1.1.4').sha256,digest);
  assert.throws(()=>releaseAsset({...release,assets:[{...configuredAsset,digest:null}]},'1.1.4'),/可校验/);
  assert.throws(()=>releaseAsset({...release,assets:[{...configuredAsset,browser_download_url:'https://example.com/test.zip'}]},'1.1.4'),/可校验/);
});

test('updates reject altered bytes and untrusted redirects before staging',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-updates-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  let target='https://release-assets.githubusercontent.com/test',data=Buffer.alloc(blob.length);
  const service=new GitHubUpdates({version:'1.1.4',enabled:true,folder,fetcher:async url=>{
    if(url.startsWith('https://api.github.com/'))return Response.json(release);
    if(url===configuredAsset.browser_download_url)return new Response(null,{status:302,headers:{location:target}});
    assert.equal(url,'https://release-assets.githubusercontent.com/test');
    return new Response(data);
  }});
  assert.equal((await service.check()).phase,'available');
  assert.match((await service.download()).error,/校验失败/);
  assert.deepEqual(fs.readdirSync(folder),[]);
  target='https://example.com/test';
  assert.match((await service.download()).error,/不属于 GitHub/);
  target='https://release-assets.githubusercontent.com/test';data=blob;
  assert.equal((await service.download()).phase,'ready');
  assert.deepEqual(fs.readFileSync(service.readyFile),blob);
});
