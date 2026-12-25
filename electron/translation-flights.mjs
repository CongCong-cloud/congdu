import crypto from 'node:crypto';
import {AUTO_BUDGET_MESSAGE} from './translation-budget.mjs';

const cancelled=()=>new Error('操作已取消。');
const valid=waiter=>{try{return !waiter.signal.aborted&&waiter.isValid();}catch{return false;}};

/** One ModelClient operation per exact, unrefreshed prompt. Each caller has
 * its own abort signal; a flight belongs to its remaining subscribers, not its
 * first caller. No translation/cache writes occur here.
 */
export class TranslationFlights{
  constructor({client,onJoin,onDispatch,onAbandon}){
    this.client=client;this.onJoin=onJoin;this.onDispatch=onDispatch;this.onAbandon=onAbandon;
    this.byKey=new Map();this.live=new Set();
  }
  releaseEntry(entry){
    entry.closed=true;this.live.delete(entry);
    if(this.byKey.get(entry.key)===entry)this.byKey.delete(entry.key);
  }
  settle(entry,waiter,error,value){
    if(waiter.done)return;
    waiter.done=true;waiter.signal.removeEventListener('abort',waiter.abort);
    entry.waiters.delete(waiter);
    if(error)waiter.reject(error);else waiter.resolve(value);
    // A departed subscriber must never cancel work still needed by another.
    if(!entry.closed&&!entry.waiters.size){
      this.releaseEntry(entry);
      if(entry.started){this.onAbandon(entry.dispatched);this.client.cancel(entry.id);}
    }
  }
  finish(entry,error,value){
    if(entry.closed)return; // an abandoned, late response has no subscribers
    this.releaseEntry(entry);
    for(const waiter of [...entry.waiters])
      this.settle(entry,waiter,valid(waiter)?error:cancelled(),value);
  }
  subscribe({key,ownerId,signal,isValid,messages,refresh=false,automatic=false}){
    if(!valid({signal,isValid}))return Promise.reject(cancelled());
    let entry=!refresh?this.byKey.get(key):undefined;
    const joined=!!entry,sameParent=joined&&[...entry.waiters].some(w=>w.ownerId===ownerId);
    if(!entry){
      entry={key,id:crypto.randomUUID(),waiters:new Set(),started:false,dispatched:false,closed:false};
      this.live.add(entry);
      if(!refresh)this.byKey.set(key,entry);
    }
    const promise=new Promise((resolve,reject)=>{
      const waiter={ownerId,signal,isValid,automatic,resolve,reject,done:false,abort:null};
      waiter.abort=()=>this.settle(entry,waiter,cancelled());
      entry.waiters.add(waiter);signal.addEventListener('abort',waiter.abort,{once:true});
      if(!valid(waiter))waiter.abort();
    });
    if(entry.closed)return promise;
    if(joined){this.onJoin(sameParent);return promise;}
    entry.started=true;
    const beforeDispatch=()=>{
      // A configuration or term hint can change while the shared ModelClient
      // waits for a slot or credentials. Remove only invalid subscriptions.
      for(const waiter of [...entry.waiters])if(!valid(waiter))this.settle(entry,waiter,cancelled());
      if(entry.closed||!entry.waiters.size)throw cancelled();
      // If any current subscriber explicitly requested the translation, this
      // HTTP attempt would also be needed without automatic reading.
      const automaticAttempt=[...entry.waiters].every(waiter=>waiter.automatic);
      if(this.onDispatch(automaticAttempt)===false){
        for(const waiter of [...entry.waiters])this.settle(entry,waiter,new Error(AUTO_BUDGET_MESSAGE));
        throw cancelled();
      }
      entry.dispatched=true;
    };
    try{
      Promise.resolve(this.client.completion(messages,entry.id,'translation',beforeDispatch))
        .then(value=>this.finish(entry,null,value),error=>this.finish(entry,error));
    }catch(error){this.finish(entry,error);}
    return promise;
  }
}
