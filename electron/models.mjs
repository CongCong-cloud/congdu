import {termKey} from './terms.mjs';
import crypto from 'node:crypto';

export const OPENAI_BASE_URL='https://api.openai.com/v1';
export const DEEPSEEK_BASE_URL='https://api.deepseek.com/v1';
export const DEFAULT_SETTINGS={provider:'local',apiMode:'chat',baseUrl:'http://127.0.0.1:11434/v1',model:'',translationModel:'',qaModel:'',maxOutputTokens:8192,target:'简体中文',allowRemote:false};
export function normalizeSettings(input={}){
  const config={...DEFAULT_SETTINGS,...input};
  if(!input.provider){try{const url=new URL(config.baseUrl);config.provider=url.hostname==='api.openai.com'?'openai':url.hostname==='api.deepseek.com'?'deepseek':['localhost','127.0.0.1','[::1]'].includes(url.hostname)?'local':'compatible';}catch{}}
  // Old settings retain their existing Chat Completions protocol.
  return config;
}
export function validateSettings(input){
  const config=normalizeSettings(input);
  let url;try{url=new URL(config.baseUrl);}catch{throw new Error('模型地址不正确。示例：http://127.0.0.1:11434/v1');}
  if(url.username||url.password||url.search||url.hash)throw new Error('模型地址不能包含登录信息、查询参数或片段。');
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if(!['local','openai','chatgpt','deepseek','compatible'].includes(config.provider)||!['chat','responses'].includes(config.apiMode))throw new Error('请选择有效的模型服务和接口协议。');
  if(['openai','chatgpt'].includes(config.provider)&&url.toString().replace(/\/$/,'')!==OPENAI_BASE_URL)throw new Error('GPT / OpenAI 预设仅连接官方地址。其他地址请选择“自定义 API”。');
  if(config.provider==='deepseek'&&url.toString().replace(/\/$/,'')!==DEEPSEEK_BASE_URL)throw new Error('DeepSeek 预设仅连接官方地址。其他地址请选择“自定义 API”。');
  if(config.provider==='deepseek'&&config.apiMode!=='chat')throw new Error('DeepSeek 使用 Chat Completions 协议。');
  if(config.provider==='chatgpt'&&config.apiMode!=='responses')throw new Error('ChatGPT 套餐登录需要使用 Responses 协议。');
  if(!['https:','http:'].includes(url.protocol)||(!local&&url.protocol!=='https:'))throw new Error('远程模型服务需要使用 HTTPS。');
  if(!local&&!config.allowRemote)throw new Error('请确认允许向这个远程模型服务发送所选文本。');
  if(typeof config.model!=='string'||config.model.length>200||!['简体中文','繁體中文','English','日本語'].includes(config.target))throw new Error('模型设置格式不正确。');
  for(const name of ['translationModel','qaModel'])if(typeof config[name]!=='string'||config[name].length>200)throw new Error('模型名称格式不正确。');
  const maxOutputTokens=Number(config.maxOutputTokens);if(!Number.isInteger(maxOutputTokens)||maxOutputTokens<256||maxOutputTokens>32768)throw new Error('最大输出长度需要在 256–32768 token 之间。');
  return {provider:config.provider,apiMode:config.apiMode,baseUrl:url.toString().replace(/\/$/,''),model:config.model.trim(),translationModel:config.translationModel.trim(),qaModel:config.qaModel.trim(),maxOutputTokens,target:config.target,allowRemote:!!config.allowRemote};
}
export function modelFor(config,purpose='qa'){return (purpose==='translation'?config.translationModel:config.qaModel)||config.model;}
/** Long paragraphs are translated in sentence groups so the model keeps track of the argument. */
export const TRANSLATION_CHUNK_CHARS=520;
export function splitForTranslation(text,maxChars=TRANSLATION_CHUNK_CHARS){
  const trimmed=String(text??'').trim();if(!trimmed)return [];
  if(trimmed.length<=maxChars)return [trimmed];
  const sentences=trimmed.match(/[^.!?。！？；;\n]+[.!?。！？；;\n]*\s*/g)??[trimmed];
  const chunks=[];let current='';
  for(const sentence of sentences){
    if(!sentence.trim())continue;
    if(current.length&&current.length+sentence.trim().length>maxChars){chunks.push(current);current='';}
    current+=sentence;
  }
  if(current.trim())chunks.push(current);
  return chunks.flatMap(chunk=>chunk.length<=maxChars?[chunk]:hardSplit(chunk,maxChars));
}
function hardSplit(text,maxChars){
  const parts=[];let rest=text;
  while(rest.length>maxChars){const cut=rest.lastIndexOf(' ',maxChars);const at=cut>maxChars*.5?cut:maxChars;parts.push(rest.slice(0,at).trim());rest=rest.slice(at).trim();}
  if(rest)parts.push(rest);
  return parts;
}
export function cacheKey(config,text){const normalized=normalizeSettings(config);return crypto.createHash('sha256').update(JSON.stringify([normalized.baseUrl,normalized.provider,normalized.apiMode,modelFor(normalized,'translation'),normalized.target,normalized.provider==='chatgpt'?normalized.accountId??'':'','academic-translation-v3',...termKey(normalized,text),text])).digest('hex');}
function streamError(code){
  if(code==='subscription_sharing_usage_limit_exceeded')return 'ChatGPT 套餐的应用用量已达上限。请等待额度恢复，或在 ChatGPT 中查看应用用量设置。';
  if(code==='subscription_sharing_usage_unavailable')return '此账户暂时无法使用 ChatGPT 套餐额度，请检查套餐资格和应用授权。';
  if(code==='subscription_sharing_unsupported_capability')return '当前账户或模型不支持这项请求，请选择可用的文本模型。';
  return 'ChatGPT 生成失败，未保存未完成的内容。请稍后重试。';
}
export async function consumeChatGPTStream(response){
  // Some network paths omit Content-Type even when the body contains valid SSE.
  // Validate event framing and the terminal event instead of relying on MIME.
  if(!response.body)throw new Error('ChatGPT 返回了空响应，请稍后重试。');
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',delta='',completed=null,total=0;
  const event=frame=>{
    const lines=frame.split(/\r?\n/);
    if(lines.some(line=>line.trim()&&!line.startsWith(':')&&!/^(data|event|id|retry)(:|$)/.test(line)))throw new Error('ChatGPT 返回的内容不是有效的事件流。请检查网络代理或稍后重试。');
    const data=lines.filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');if(!data||data==='[DONE]')return;
    let item;try{item=JSON.parse(data);}catch{throw new Error('ChatGPT 返回了无法解析的流式消息。');}
    if(item.type==='response.output_text.delta'&&typeof item.delta==='string')delta+=item.delta;
    if(item.type==='response.failed'||item.type==='error')throw new Error(streamError(item.response?.error?.code??item.error?.code??item.code));
    if(item.type==='response.incomplete')throw new Error('ChatGPT 输出未完成，请缩短文本或重新提问。');
    if(item.type==='response.completed'){if(item.response?.error||item.response?.status&&item.response.status!=='completed')throw new Error(streamError(item.response?.error?.code));completed=item.response??{};}
  };
  try{
    readLoop:while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>8*1024*1024)throw new Error('模型返回内容过大，已停止接收。');buffer+=decoder.decode(value,{stream:true});
      let boundary;while((boundary=/\r\n\r\n|\n\n|\r\r/.exec(buffer))){const frame=buffer.slice(0,boundary.index);buffer=buffer.slice(boundary.index+boundary[0].length);event(frame);if(completed)break readLoop;}
    }
    if(!completed){buffer+=decoder.decode();if(buffer.trim())event(buffer);}
    if(!completed)throw new Error('ChatGPT 响应中断，未收到完成确认。请重试，未完成内容不会缓存。');
    return responseText(completed)||delta.trim();
  }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
export function responseText(result){
  if(result.error||result.status==='failed')throw new Error('模型生成失败，请检查服务状态后重试。');
  if(result.status==='incomplete')throw new Error('模型输出未完成。请在模型设置中提高最大输出长度，或缩短选中文本。');
  const messages=(result.output??[]).filter(item=>item.type==='message');
  const parts=messages.flatMap(item=>item.content??[]);
  const text=parts.filter(part=>part.type==='output_text'&&typeof part.text==='string').map(part=>part.text).join('\n').trim();
  if(!text&&parts.some(part=>part.type==='refusal'))throw new Error('模型未能处理这段内容，请调整问题或文本后重试。');
  return text;
}
export class ModelClient{
  constructor(getConfig,getKey,fetcher=fetch){
    this.getConfig=getConfig;this.getKey=getKey;this.fetcher=fetcher;this.active=new Map();this.running=0;this.waiting=[];
    // 并发上限：API 服务 4 路，ChatGPT 套餐 3 路（避免套餐侧限流）。
    let provider='';try{provider=getConfig()?.provider??'';}catch{}
    this.limit=provider==='chatgpt'?3:4;
  }
  acquire(signal){
    if(signal.aborted)return Promise.reject(new Error('操作已取消。'));
    if(this.running<this.limit){this.running++;return Promise.resolve();}
    return new Promise((resolve,reject)=>{
      const entry={resolve:()=>{signal.removeEventListener('abort',abort);resolve();},signal};
      const abort=()=>{const i=this.waiting.indexOf(entry);if(i>=0)this.waiting.splice(i,1);reject(new Error('操作已取消。'));};
      signal.addEventListener('abort',abort,{once:true});this.waiting.push(entry);
    });
  }
  release(){
    this.running--;
    while(this.waiting.length){const entry=this.waiting.shift();if(entry.signal.aborted)continue;this.running++;entry.resolve();break;}
  }
  async request(route,payload,externalSignal,onDispatch){
    const c=validateSettings(this.getConfig());let key=await this.getKey();if(c.provider==='openai'&&!key)throw new Error('尚未配置 OpenAI API 密钥。请在模型设置中填写后再连接 GPT。');if(c.provider==='deepseek'&&!key)throw new Error('尚未配置 DeepSeek API 密钥。请在模型设置中填写后再连接 DeepSeek。');const headers={'Content-Type':'application/json'};if(c.provider==='chatgpt'&&payload)headers.Accept='text/event-stream';if(key)headers.Authorization=`Bearer ${key}`;
    const signals=[AbortSignal.timeout(payload?180000:10000)];if(externalSignal)signals.push(externalSignal);
    const options={method:payload?'POST':'GET',headers,body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.any(signals),redirect:'error',credentials:'omit',cache:'no-store'};
    let res;try{if(externalSignal?.aborted)throw new Error("操作已取消。");onDispatch?.();res=await this.fetcher(`${c.baseUrl}/${route}`,options);
      if(c.provider==='chatgpt'&&res.status===401){try{await res.body?.cancel();}catch{}key=await this.getKey(true);headers.Authorization=`Bearer ${key}`;if(externalSignal?.aborted)throw new Error('操作已取消。');onDispatch?.();res=await this.fetcher(`${c.baseUrl}/${route}`,options);}
    }catch(e){
      if(externalSignal?.aborted)throw new Error('操作已取消。');
      if(e.name==='TimeoutError')throw new Error('模型响应超时。请减小文本长度或换用更小的模型。');
      if(c.provider==='chatgpt'&&e instanceof Error&&/登录|授权|账户|续期/.test(e.message))throw e;
      throw new Error(c.provider==='deepseek'?'无法连接 DeepSeek。请检查网络、系统代理和模型设置。':['openai','chatgpt'].includes(c.provider)?'无法连接 OpenAI。请检查网络、系统代理和模型设置。':'连接模型失败。请检查模型服务、网络和服务地址。');
    }
    if(c.provider==='chatgpt'&&!res.ok){let error;try{error=await res.json();}catch{}if(res.status===401)throw new Error('ChatGPT 登录已失效，请重新登录。');throw new Error(streamError(error?.error?.code));}
    if(!res.ok)throw new Error(res.status===401?(c.provider==='deepseek'?'DeepSeek 拒绝了 API 密钥，请检查密钥是否正确、是否已过期。':'模型服务拒绝了密钥，请检查设置。'):res.status===402?'模型服务余额不足，请为该 API 账户充值后重试。':res.status===429?'模型服务达到用量或并发限制，请稍后重试。':`模型服务返回错误（HTTP ${res.status}）。请检查模型名称和服务状态。`);
    if(c.provider==='chatgpt'&&payload)return res;
    let data;try{data=await res.json();}catch{throw new Error('模型服务返回了无法解析的数据。');}
    return data;
  }
  async models(){const provider=this.getConfig().provider,data=await this.request('models');if(provider==='chatgpt')return (data.models??[]).filter(m=>m.visibility==='list'&&typeof m.slug==='string').map(m=>({id:m.slug,name:typeof m.display_name==='string'?m.display_name:m.slug})).slice(0,200);return (data.data??[]).filter(x=>typeof x.id==='string').map(x=>({id:x.id,name:x.id})).slice(0,200);}
  async completion(messages,requestId,purpose='qa',onDispatch){
    const c=validateSettings(this.getConfig()),model=modelFor(c,purpose);if(!model)throw new Error('请先在模型设置中选择或输入一个模型名称。');
    if(typeof requestId!=='string'||requestId.length>100||this.active.has(requestId))throw new Error('请求标识不正确或任务正在执行。');
    if(this.active.size>=64)throw new Error('待处理模型任务过多，请等待当前任务完成。');
    const controller=new AbortController();this.active.set(requestId,controller);
    let acquired=false;
    try{
      await this.acquire(controller.signal);acquired=true;
      if(controller.signal.aborted)throw new Error('操作已取消。');
      let content;
      if(c.apiMode==='responses'){
        const instructions=messages.filter(m=>m.role==='system'||m.role==='developer').map(m=>m.content).join('\n\n');
        const input=messages.filter(m=>m.role!=='system'&&m.role!=='developer').map(m=>({role:m.role,content:m.content}));
        if(c.provider==='chatgpt'){
          const response=await this.request('responses',{model,instructions,input,store:false,stream:true},controller.signal,onDispatch);
          content=await consumeChatGPTStream(response);
        }else{const result=await this.request('responses',{model,instructions,input,store:false,max_output_tokens:c.maxOutputTokens},controller.signal,onDispatch);content=responseText(result);}
      }else{
        const body={model,messages,temperature:0.2,stream:false,max_tokens:c.maxOutputTokens};
        // 译文不需要推理过程：DeepSeek 默认开启思考模式，会让输出 token 涨近 3 倍、耗时翻倍。
        if(c.provider==='deepseek'&&purpose==='translation')body.thinking={type:'disabled'};
        const result=await this.request('chat/completions',body,controller.signal,onDispatch);
        if(result.choices?.[0]?.finish_reason==='length')throw new Error('模型输出达到长度上限，请提高最大输出长度或缩短文本。');
        content=result.choices?.[0]?.message?.content;
      }
      if(typeof content!=='string'||!content.trim())throw new Error('模型没有返回文本。请检查模型名称和接口协议。');return content.trim();
    }catch(error){if(controller.signal.aborted)throw new Error('操作已取消。');throw error;}finally{this.active.delete(requestId);if(acquired)this.release();}
  }
  cancel(requestId){this.active.get(requestId)?.abort();}
  cancelAll(){for(const c of this.active.values())c.abort();}
}

export function retrieve(blocks,question,limit=6){
  const terms=[...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[])];
  const english=terms.filter(t=>/^[a-z0-9]+$/.test(t));
  const chinese=question.match(/[\u4e00-\u9fff]{2,}/g)||[];
  for(const sequence of chinese)for(let i=0;i<sequence.length-1;i++)terms.push(sequence.slice(i,i+2));
  const avg=blocks.reduce((sum,b)=>sum+b.text.length,0)/Math.max(blocks.length,1);
  const uniqueTerms=[...new Set([...terms,...english])];
  const frequency=new Map(uniqueTerms.map(term=>[term,blocks.reduce((n,item)=>n+Number(item.text.toLowerCase().includes(term)),0)]));
  const weighted=blocks.filter(b=>b.text.trim().length>20).map((b,index)=>{
    const text=b.text.toLowerCase();let score=0;
    for(const term of uniqueTerms){
      const count=text.split(term).length-1;if(!count)continue;
      const df=frequency.get(term);
      score+=Math.log(1+(blocks.length-df+.5)/(df+.5))*count*2.2/(count+1.2*(.25+.75*text.length/Math.max(avg,1)));
    }
    return {...b,score,index};
  });
  weighted.sort((a,b)=>b.score-a.score||a.index-b.index);
  // Chinese questions about English papers have no lexical overlap: select across the paper.
  if(weighted.length&&!weighted[0].score){
    const candidates=blocks.filter(b=>b.text.length>40);const sampled=[];
    for(let i=0;i<Math.min(limit,candidates.length);i++)sampled.push(candidates[Math.floor(i*candidates.length/Math.min(limit,candidates.length))]);
    return sampled;
  }
  return weighted.slice(0,limit);
}
