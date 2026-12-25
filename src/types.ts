export type Paper={id:string;hash:string;title:string;filename:string;pages:number;created:string;last_opened:string|null;page:number;favorite:number;tags:string;parser:string;error:string;note_count?:number;duplicate?:boolean;source_type?:string;metadata?:string;collection_ids?:string[]};
export type Collection={id:string;name:string;count:number;sort:number;parent_id?:string|null};
export type ReadingSource={blockId:string;page:number;start:number;end:number;offset:number};
export type SourceAnchor={blockId:string;page:number;start:number;end:number;textHash:string};
export type Block={id:string;doc_id?:string;page:number;kind:string;text:string;bbox:number[];position?:number;caption?:string;corrected?:boolean;repeat?:boolean;fontSize?:number;firstIndent?:number;sourceRanges?:ReadingSource[]};
export type Note={id:string;doc_id:string;block_id:string|null;page:number;quote:string;content:string;color:string;created:string;needs_review?:number;answer_turn_id?:string|null};
export type LibraryNote=Note&{document_title:string;conversation_id?:string};
export type ResearchAnswerLink={conversationId:string;turnId:string};
export type Vocab={id:string;doc_id:string;block_id:string|null;page:number;word:string;sentence:string;meaning:string;created:string};
export type RememberedProvider={model?:string;baseUrl?:string;apiMode?:'chat'|'responses';hasKey?:boolean};
export type AutoBudgetStatus={limit:number;used:number;exhausted:boolean;revision:number};
export type Settings={provider:'local'|'openai'|'chatgpt'|'deepseek'|'compatible';apiMode:'chat'|'responses';baseUrl:string;model:string;translationModel:string;qaModel:string;maxOutputTokens:number;target:string;allowRemote:boolean;hasKey:boolean;apiKey?:string;clearKey?:boolean;remembered?:Record<string,RememberedProvider>};
export type HighlightSpan={blockId:string;type:'objective'|'method'|'conclusion'|'manual';quote:string;originalQuote?:string;color?:string;page?:number;target?:'source'|'translation';created?:string;anchor?:{renderId:string;start:number;end:number;textHash:string};rects?:number[][];sources?:SourceAnchor[]};
export function groupHighlights(spans:HighlightSpan[]){return (spans||[]).reduce<Record<string,HighlightSpan[]>>((map,span)=>{(map[span.blockId]??=[]).push(span);return map;},{});}
export type ModelOption={id:string;name:string};
export type ChatGPTAccount={clientId:string;email:string;label:string;connected:boolean;planEnabled:boolean;expiresAt:number|null};
export type AuthStatus={pending:boolean;activeId:string|null;connected:boolean;planEnabled:boolean;needsWelcome:boolean;account:ChatGPTAccount|null;accounts:ChatGPTAccount[]};
export type Citation={id:number;block_id:string;page:number;text:string;kind?:'local'|'external';doc_id?:string;title?:string;url?:string};
export type Answer={answer:string;citations:Citation[];method:string};
export type QuestionAnchor={page:number;quote:string;originalQuote?:string;target:'source'|'translation';block_id?:string;anchor?:HighlightSpan['anchor'];rect?:number[];sources?:SourceAnchor[];unresolved?:boolean};
export type ReadingAnswer=Answer&{id:string;anchor:QuestionAnchor|null};
export type ReadingTurn=ReadingAnswer&{question:string};
export function noteTurnId(note:Note){return note.answer_turn_id??/^qa-([0-9a-f-]{36})$/i.exec(note.id)?.[1];}
declare global{interface Window{paperdesk:Record<string,(...args:any[])=>any>}}
export async function api<T=any>(method:string,...args:any[]):Promise<T>{const result=await window.paperdesk[method](...args);if(!result.ok)throw new Error(result.error||'操作失败。');return result.data;}
