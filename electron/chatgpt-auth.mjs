import crypto from 'node:crypto';
import http from 'node:http';
import {createLocalJWKSet,jwtVerify} from 'jose';

const ISSUER='https://auth.openai.com';
const TOKEN_URL=ISSUER+'/api/accounts/oauth/token';
const AUTHORIZE_URL=ISSUER+'/api/accounts/authorize';
const RESOURCE='https://api.openai.com/v1';
const SCOPES='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE='chatgpt.tokens.use.direct';
const random=()=>crypto.randomBytes(32).toString('base64url');
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const canUsePlan=r=>Array.isArray(r?.scopes)&&r.scopes.includes(PLAN_SCOPE);
function publicRecord(r){return {clientId:r.client_id,email:r.email||'ChatGPT 账户',label:`${r.email||'ChatGPT 账户'} · ${r.client_id.slice(-6)}`,connected:!!(r.access_token||r.refresh_token||r.id_token),planEnabled:canUsePlan(r),expiresAt:r.expires_at??null};}

/** An isolated OAuth client: no Codex credentials, browser cookies, or API keys are read. */
export class ChatGPTAuth{
  constructor({readStore,writeStore,readHost,writeHost,openBrowser,fetcher=fetch,loginTimeout=300000}){
    Object.assign(this,{readStore,writeStore,readHost,writeHost,openBrowser,fetcher,loginTimeout});
    this.pending=null;this.refreshes=new Map();this.jwks=null;
  }
  load(){const value=this.readStore();return value&&Array.isArray(value.registrations)?value:{active_id:null,registrations:[]};}
  status(){const state=this.load(),active=state.registrations.find(r=>r.client_id===state.active_id);return {pending:!!this.pending,activeId:state.active_id,connected:!!(active?.access_token||active?.refresh_token||active?.id_token),planEnabled:canUsePlan(active),needsWelcome:canUsePlan(active)&&!active?.welcomed,account:active?publicRecord(active):null,accounts:state.registrations.map(publicRecord)};}
  acknowledgeWelcome(){const state=this.load();state.registrations=state.registrations.map(r=>r.client_id===state.active_id?{...r,welcomed:true}:r);this.writeStore(state);return this.status();}
  active(){const state=this.load();return state.registrations.find(r=>r.client_id===state.active_id)??null;}
  host(){let host=this.readHost();if(!host){host=`urn:uuid:${crypto.randomUUID()}`;this.writeHost(host);}return host;}
  async fetchJSON(url,options={}){
    let response;try{response=await this.fetcher(url,{...options,signal:options.signal??AbortSignal.timeout(20000),redirect:'error',credentials:'omit',cache:'no-store'});}catch{throw new Error('无法连接 ChatGPT 登录服务，请检查网络或系统代理。');}
    let data;try{data=await response.json();}catch{throw new Error('ChatGPT 登录服务返回了无法识别的数据。');}
    if(!response.ok){
      const code=typeof data.error==='string'?data.error:data.error?.code;
      if(code==='invalid_grant')throw Object.assign(new Error('ChatGPT 登录已失效，请重新登录。'),{code:'invalid_grant'});
      if(code==='invalid_client')throw new Error('ChatGPT 应用注册不可用，请选择添加其他账户重新授权。');
      throw new Error(`ChatGPT 登录服务拒绝了请求（HTTP ${response.status}）。请重新登录或稍后重试。`);
    }
    return data;
  }
  async metadata(){
    if(this.metadataCache)return this.metadataCache;
    const data=await this.fetchJSON(ISSUER+'/.well-known/openid-configuration');
    if(data.issuer!==ISSUER)throw new Error('登录服务身份不匹配，已停止连接。');
    for(const key of ['jwks_uri','revocation_endpoint']){
      let url;try{url=new URL(data[key]);}catch{throw new Error('登录服务配置不完整。');}
      if(url.origin!==ISSUER||url.username||url.password||url.hash)throw new Error('登录服务地址不符合官方配置。');
    }
    this.metadataCache=data;return data;
  }
  async verifyIdentity(token,clientId,{nonce,subject}={}){
    if(typeof token!=='string'||token.length>50000)throw new Error('未收到有效的 ChatGPT 身份凭据。');
    const metadata=await this.metadata();
    const loadKeys=async()=>{const keys=await this.fetchJSON(metadata.jwks_uri);this.jwks=createLocalJWKSet(keys);this.jwksAt=Date.now();};
    if(!this.jwks||Date.now()-this.jwksAt>600000)await loadKeys();
    const options={issuer:ISSUER,audience:clientId,algorithms:['RS256','ES256'],requiredClaims:['sub','exp','iat',...(nonce?['nonce']:[])],clockTolerance:30};
    let payload;try{({payload}=await jwtVerify(token,this.jwks,options));}catch(error){
      if(error.code==='ERR_JWKS_NO_MATCHING_KEY'){await loadKeys();try{({payload}=await jwtVerify(token,this.jwks,options));}catch{throw new Error('ChatGPT 身份验证失败，请重新登录。');}}
      else throw new Error('ChatGPT 身份验证失败，请重新登录。');
    }
    if((nonce&&!equal(payload.nonce,nonce))||(subject&&payload.sub!==subject))throw new Error('登录账户或授权校验不匹配，未替换已有账户。');
    return payload;
  }
  tokenRecord(tokens,identity,clientId,previous={}){
    const scopes=typeof tokens.scope==='string'?tokens.scope.split(/\s+/).filter(Boolean):previous.scopes??[];
    const expires=Number(tokens.expires_in??Math.max(1,(identity.exp*1000-Date.now())/1000));
    if((scopes.includes(PLAN_SCOPE)&&!tokens.access_token)||(tokens.access_token!==undefined&&(typeof tokens.access_token!=='string'||tokens.access_token.length>100000))||!Number.isFinite(expires)||expires<=0||expires>86400||(tokens.token_type&&tokens.token_type.toLowerCase()!=='bearer'))throw new Error('ChatGPT 授权返回的凭据不完整。');
    if(tokens.refresh_token!==undefined&&(typeof tokens.refresh_token!=='string'||tokens.refresh_token.length>100000))throw new Error('ChatGPT 续期凭据格式不正确。');
    const earliest=typeof tokens.earliest_refresh_at==='number'?tokens.earliest_refresh_at*(tokens.earliest_refresh_at<1e12?1000:1):Date.parse(tokens.earliest_refresh_at||'');
    return {...previous,client_id:clientId,issuer:ISSUER,subject:identity.sub,email:typeof identity.email==='string'?identity.email:previous.email??'',access_token:tokens.access_token,refresh_token:tokens.refresh_token??previous.refresh_token??null,id_token:tokens.id_token??previous.id_token??null,scopes,expires_at:Date.now()+expires*1000,earliest_refresh_at:Number.isFinite(earliest)?earliest:null,saved_at:new Date().toISOString()};
  }
  async login(clientId=null){
    if(this.signingOut)throw new Error('正在退出账户，请稍后再登录。');
    if(this.pending)throw new Error('已有登录正在进行，请在浏览器完成或先取消。');
    const state=this.load();const previous=clientId?state.registrations.find(r=>r.client_id===clientId):null;
    if(clientId&&!previous)throw new Error('账户记录不存在，请添加新的 ChatGPT 账户。');
    // Check protected storage before opening a browser, without changing the active account.
    this.writeStore(state);
    const host=this.host(),csrf=random(),nonce=random(),verifier=random();
    const challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
    const controller=new AbortController();
    let resolveLogin,rejectLogin;
    const result=new Promise((resolve,reject)=>{resolveLogin=resolve;rejectLogin=reject;});
    // Install a rejection handler before any awaited browser/network operation.
    result.catch(()=>{});
    const pending={csrf,nonce,verifier,previous,host,controller,server:null,timer:null,consumed:false,finish:null};
    const finish=(error)=>{
      if(this.pending!==pending)return;
      clearTimeout(pending.timer);this.pending=null;controller.abort();pending.server?.close();
      error?rejectLogin(error):resolveLogin(this.status());
    };
    pending.finish=finish;this.pending=pending;
    const reply=(response,status,text)=>{response.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});response.end(text);};
    const server=http.createServer(async(request,response)=>{
      let url;try{url=new URL(request.url,pending.redirectUri);}catch{return reply(response,400,'无效请求。');}
      if(request.method!=='GET'||url.pathname!=='/auth/callback')return reply(response,404,'未找到。');
      if(!equal(url.searchParams.get('state'),csrf))return reply(response,400,'授权校验不匹配。请返回聪读重新登录。');
      if(this.pending!==pending||pending.consumed)return reply(response,409,'此授权已经处理。');
      if(url.searchParams.has('error')){reply(response,400,'登录或授权未完成。请返回聪读重试。');return finish(new Error('登录已取消或未获授权。'));}
      const code=url.searchParams.get('code'),issued=url.searchParams.get('client_id')||previous?.client_id;
      if(!code||code.length>10000||!issued||issued==='dynamic_agent_client'||issued.length>500||(previous&&issued!==previous.client_id)){
        reply(response,400,'授权注册信息不完整。请返回聪读重新登录。');return finish(new Error('ChatGPT 应用注册信息不完整或不匹配。'));
      }
      pending.consumed=true;
      try{
        const form=new URLSearchParams({grant_type:'authorization_code',client_id:issued,code,code_verifier:verifier,redirect_uri:pending.redirectUri,resource:RESOURCE});
        const tokens=await this.fetchJSON(TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form.toString(),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
        const identity=await this.verifyIdentity(tokens.id_token,issued,{nonce,subject:previous?.subject});
        if(this.pending!==pending||controller.signal.aborted)return reply(response,409,'登录已取消，请返回聪读。');
        const record=this.tokenRecord(tokens,identity,issued,previous??{});
        const latest=this.load();latest.registrations=latest.registrations.filter(r=>r.client_id!==issued);latest.registrations.push(record);latest.active_id=issued;this.writeStore(latest);
        reply(response,200,canUsePlan(record)?'聪读已完成 ChatGPT 登录与套餐授权。可以关闭此页面，返回聪读选择模型。':'聪读已登录，但尚未获得使用 ChatGPT 套餐的权限。请返回聪读查看说明。');
        finish();
      }catch(error){reply(response,400,'登录验证未完成。请返回聪读查看提示。');finish(error);}
    });
    pending.server=server;
    try{
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
      if(this.pending!==pending){server.close();return result;}
      pending.redirectUri=`http://127.0.0.1:${server.address().port}/auth/callback`;
      pending.timer=setTimeout(()=>finish(new Error('等待登录超时，请重新点击 Continue with ChatGPT。')),this.loginTimeout);
      const params=new URLSearchParams({client_id:previous?.client_id??'dynamic_agent_client',ext_agent_host_id:host,response_type:'code',redirect_uri:pending.redirectUri,scope:SCOPES,resource:RESOURCE,state:csrf,nonce,code_challenge_method:'S256',code_challenge:challenge});
      if(previous){if(previous.id_token)params.set('id_token_hint',previous.id_token);if(previous.email)params.set('login_hint',previous.email);if(!canUsePlan(previous))params.set('prompt','consent');}
      else params.set('agent_name_hint','聪读');
      await this.openBrowser(AUTHORIZE_URL+'?'+params.toString());
    }catch{finish(new Error('无法打开浏览器或启动本地登录回调，请检查系统浏览器后重试。'));}
    return result;
  }
  cancel(){this.pending?.finish(new Error('登录已取消。'));}
  async accessToken(force=false){
    if(this.signingOut)throw new Error('正在退出 ChatGPT 账户，请稍后操作。');
    const record=this.active();if(!record?.access_token&&!record?.refresh_token)throw new Error('请先使用 ChatGPT 登录。');
    if(!canUsePlan(record))throw new Error('此账户尚未授权使用 ChatGPT 套餐，请重新登录并允许套餐使用。');
    if(!force&&record.access_token&&record.expires_at>Date.now()+60000)return record.access_token;
    if(record.earliest_refresh_at>Date.now()){
      if(record.access_token&&record.expires_at>Date.now()&&!force)return record.access_token;
      throw new Error('登录服务暂未允许续期，请稍后重试或重新登录。');
    }
    if(!record.refresh_token)throw new Error('ChatGPT 登录已过期，请重新登录。');
    const clientId=record.client_id;
    if(this.refreshes.has(clientId))return this.refreshes.get(clientId);
    const operation=(async()=>{
      try{
        const form=new URLSearchParams({grant_type:'refresh_token',client_id:clientId,refresh_token:record.refresh_token,resource:RESOURCE});
        const tokens=await this.fetchJSON(TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()});
        const identity=tokens.id_token?await this.verifyIdentity(tokens.id_token,clientId,{subject:record.subject}):{sub:record.subject,email:record.email};
        const latest=this.load(),current=latest.registrations.find(r=>r.client_id===clientId);
        if(!current||current.refresh_token!==record.refresh_token||latest.active_id!==clientId)throw new Error('账户已退出或切换，请重新执行操作。');
        const updated=this.tokenRecord(tokens,identity,clientId,current);
        latest.registrations=latest.registrations.map(r=>r.client_id===clientId?updated:r);this.writeStore(latest);
        if(!canUsePlan(updated))throw new Error('套餐使用授权已变化，请重新登录。');
        return updated.access_token;
      }catch(error){if(error.code==='invalid_grant'){const latest=this.load();latest.registrations=latest.registrations.map(r=>r.client_id===clientId?this.withoutTokens(r):r);this.writeStore(latest);}throw error;}
    })();
    this.refreshes.set(clientId,operation);
    try{return await operation;}finally{this.refreshes.delete(clientId);}
  }
  withoutTokens(r){const {access_token,refresh_token,id_token,expires_at,earliest_refresh_at,scopes,...mapping}=r;return mapping;}
  async logout(){
    if(this.signingOut)throw new Error('正在退出账户，请稍候。');
    this.signingOut=true;this.cancel();
    try{
    const activeId=this.active()?.client_id;const refreshing=this.refreshes.get(activeId);if(refreshing)try{await refreshing;}catch{}
    const record=this.active();if(!record)return {status:this.status(),revoked:true};
    let revoked=!record.refresh_token;
    if(record.refresh_token){
      for(let attempt=0;attempt<3;attempt++)try{
        const metadata=await this.metadata();const body=new URLSearchParams({token:record.refresh_token,token_type_hint:'refresh_token',client_id:record.client_id}).toString();
        const response=await this.fetcher(metadata.revocation_endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(8000),redirect:'error',credentials:'omit'});
        if(response.status===200){revoked=true;break;}if(response.status<500)break;
        await delay(200*(attempt+1));
      }catch{if(attempt<2)await delay(200*(attempt+1));}
    }
    const latest=this.load();latest.registrations=latest.registrations.map(r=>r.client_id===record.client_id?this.withoutTokens(r):r);if(latest.active_id===record.client_id)latest.active_id=null;this.writeStore(latest);
    return {status:this.status(),revoked};
    }finally{this.signingOut=false;}
  }
}
