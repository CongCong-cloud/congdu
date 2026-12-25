import {ReadingRail} from './ReadingRail';
import {ReadingProgress} from './ReadingProgress';
import {QuestionPresets} from './QuestionPresets';
import {SelectedTranslationDialog} from './SelectedTranslationDialog';
import {normalizeAssistantTab,restoreReadingSearchChoice} from './reading-assistant.mjs';
import {PageNumber,readStyle,styleVars,type TextStyle} from './ReadingStyle';
import {FigureShelf} from './FigureShelf';
import {pairSentence,clearPair} from './sentence-pair';
import {ContinueReading,type Session} from './ReaderSession';
import {SmartFilter,type Rule} from './SmartFilter';
import {ruleMatches} from './catalog-review.mjs';
import {LibraryCare} from './LibraryCare';
import {ReadingDesk} from './ReadingDesk';
import {BusyLine,FocusButton,LibraryDisplay,MoreTools} from './WorkspaceTools';
import type {OutlineItem} from './PaperOutline';
import {ReadingLog} from './ReadingLog';
import {PaperFind} from './PaperFind';
import {ReaderControls,type Plan} from './ReaderControls';
import {translatableBlock,orderColumns,batchItems,prioritize} from './reader-helpers.mjs';
import {TranslationUsage} from './TranslationUsage';
import {WorkspaceHero,EmptyLibraryArt} from './WorkspaceHero';
import {isAutoBudgetPause,AUTO_BUDGET_MESSAGE} from '../electron/translation-budget.mjs';
import {normalizePrefetch} from './auto-translation.mjs';
import {catalogText} from "../electron/library-index.mjs";
import {classify,editTranslation,catalogCheck,openBin,offerUndo,fullSearch,evidence,learningTools} from './library-tools.mjs';
import {ReadingToolsDialog,type ReviewItem} from './ReadingToolsDialog';
import {DeviceSyncDialog} from './DeviceSync';
import {ConnectorDialog,CaptureDetails} from './Connector';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type DragEvent,type PointerEvent as ReactPointerEvent} from 'react';
import type {PDFDocumentProxy,PDFPageProxy} from 'pdfjs-dist';
import {BookOpen,Library,Star,Clock3,Settings2,Plus,Search,ArrowUpRight,FileText,ChevronLeft,ChevronRight,AlignLeft,Columns2,Languages,MessageSquare,StickyNote,Download,Trash2,X,Check,LoaderCircle,Link2,RefreshCw,ArrowUp,Minus,ScanText,Pencil,Undo2,Eraser,FolderPlus,Folder,FolderOpen,BookMarked,ShieldCheck,ChevronDown,PanelLeftClose,PanelLeftOpen,LogIn,Sparkles} from 'lucide-react';
import {api,groupHighlights,type HighlightSpan,type Paper,type Block,type Note,type LibraryNote,type ResearchAnswerLink,type Vocab,type Settings,type AutoBudgetStatus,noteTurnId,type ReadingAnswer,type ReadingTurn,type QuestionAnchor,type AuthStatus,type ModelOption,type RememberedProvider,type Collection} from './types';
import {LibraryNotes} from './LibraryNotes';
import {Study,StudyCardEditor,type StudyDraft,type StudySelection,type StudySource} from './Study';
import {waitForStudyQuote} from './study-location';
import {StudyChapter} from './StudyChapter';
import {AppearanceButton,useAppearance} from './Appearance';
import {BatchFolderBar,LibraryFolders,folderName,inFolder,usePaperSelection,type LibraryFolder} from './LibraryFolders';
import {ZoteroImport,type ZoteroDraft} from './ZoteroImport';
import {Updates} from './Updates';
import {loadPdf,readPdfText} from './pdf';
import {extractPage} from './extract.mjs';
import {detectTables,outsideTables} from './table-regions.mjs';
import {extractPageImages} from './figures.mjs';
import {PdfDocument} from './PdfDocument';
import {ReflowReader} from './ReflowReader';
import {Research} from './Research';
import {splitLongBlocks} from './segments.mjs';
import {classifyDocumentPages,DOCUMENT_LAYOUT_PARSER} from '../electron/document-layout.mjs';
import {SelectionLayer,type Picked,type MenuSpot} from './SelectionLayer';
import {AnswerBody} from './AnswerBody';
import {layoutPageWithVisuals,outsideFigures} from './visual-order.mjs';
import {capturePosition,restorePosition,capturePdfPoint,pointVisible,pointFromBlock,pointFromPosition,targetPage as readingTargetPage,type SourcePoint,type ReadingPosition,type ReadingMode} from './reading-position';
import {selectedReadingSegments} from './selection-ranges';
import type {InkStroke} from './InkCanvas';

const errorText=(e:unknown)=>e instanceof Error?e.message:'操作失败，请重试。';

type LayoutPageText={page:number;width:number;height:number;items:Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items']};
type Toast={message:string;error?:boolean};
type Tab='notes'|'chat';

type ObsConfig={enabled:boolean;vault:string;folder:string;vocabLibrary?:string};

function SettingsDialog({close,notify,onSaved}:{close:()=>void;notify:(message:string,error?:boolean)=>void;onSaved:(s:Settings)=>void}){  const [s,setS]=useState<Settings|null>(null),[models,setModels]=useState<ModelOption[]>([]),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[auth,setAuth]=useState<AuthStatus|null>(null),[selectedAccount,setSelectedAccount]=useState(''),[loggingIn,setLoggingIn]=useState(false),[remembered,setRemembered]=useState<Record<string,RememberedProvider>>({});
  const [obs,setObs]=useState<ObsConfig|null>(null),[obsLog,setObsLog]=useState<{at:string;level:string;message:string}[]>([]),[obsError,setObsError]=useState('');
  useEffect(()=>{api<Settings>('settings').then(value=>{setRemembered(value.remembered??{});return value;}).then(value=>setS(value)).catch(e=>notify(errorText(e),true));api<AuthStatus>('authStatus').then(value=>{setAuth(value);setSelectedAccount(value.activeId??value.accounts[0]?.clientId??'');}).catch(e=>setStatus(errorText(e)));},[]);
  function closeDialog(){if(loggingIn)api('authCancel');close();}
  useEffect(()=>{api('obsidian:status').then((value:any)=>{setObs(value?.config??null);setObsLog(Array.isArray(value?.log)?value.log:[]);}).catch(()=>{});},[]);
  async function saveObs(patch:Partial<ObsConfig>){
    try{const next=await api<ObsConfig>('obsidian:saveSettings',patch);setObs(next);setObsError('');notify('Obsidian 同步设置已保存');}
    catch(e){setObsError(errorText(e));}
  }
  async function pickVault(){
    try{const picked=await api<string|null>('obsidian:pickVault');if(picked)await saveObs({vault:picked});}catch(e){setObsError(errorText(e));}
  }
  function chooseProvider(provider:Settings['provider']){
    if(!s)return;
    const openai=provider==='openai',plan=provider==='chatgpt',deepseek=provider==='deepseek';
    // 切换服务时回填该服务上次用的地址、模型与是否已存密钥；不会再动别的服务的密钥。
    const memory=s.remembered?.[provider]??remembered[provider]??{};
    setS({...s,provider,
      apiMode:memory.apiMode??(openai||plan?'responses':'chat'),
      baseUrl:memory.baseUrl??(openai||plan?'https://api.openai.com/v1':deepseek?'https://api.deepseek.com/v1':provider==='local'?'http://127.0.0.1:11434/v1':''),
      model:memory.model??(openai?'gpt-6.1-sol':deepseek?'deepseek-flash':''),
      translationModel:'',qaModel:'',apiKey:'',hasKey:!!memory.hasKey,clearKey:false,allowRemote:plan||!!memory.hasKey});
    setModels([]);setStatus('');
  }
  async function login(){setLoggingIn(true);setStatus('请在系统浏览器中完成 ChatGPT 登录和授权。');try{const result=await api<{status:AuthStatus;settings:Settings;models:ModelOption[];modelError:string}>('authLogin',selectedAccount||null);setAuth(result.status);setSelectedAccount(result.status.activeId??'');setS({...result.settings,apiKey:''});setModels(result.models);onSaved(result.settings);setStatus(!result.status.planEnabled?'已登录，但未获得套餐使用授权。请重新登录并授权，或在 ChatGPT 中检查应用设置。':result.modelError||`已连接 ChatGPT，发现 ${result.models.length} 个可用模型。`);}catch(e){setStatus(errorText(e));setAuth(await api<AuthStatus>('authStatus').catch(()=>null));}finally{setLoggingIn(false);}}
  async function logout(){setBusy(true);try{const result=await api<{status:AuthStatus;revoked:boolean;settings:Settings}>('authLogout');setAuth(result.status);setModels([]);setS({...result.settings,apiKey:''});onSaved(result.settings);setStatus(result.revoked?'已退出当前 ChatGPT 账户，账户记录保留以便下次登录。':'本机已退出，但未确认远端注销。可以在 ChatGPT 设置中断开聪读。');}catch(e){setStatus(errorText(e));}finally{setBusy(false);}}
  async function save(test=false){if(!s)return;setBusy(true);setStatus('');try{const saved=await api<Settings>('saveSettings',s);setS({...saved,apiKey:''});setRemembered(saved.remembered??{});onSaved(saved);if(test){const names=await api<ModelOption[]>('models');setModels(names);setStatus(names.length?`连接成功，发现 ${names.length} 个模型。`:'连接成功，服务尚未提供模型。请先下载模型，或手动填写模型名称。');if(!saved.model&&names[0])setS({...saved,model:names[0].id});}else{notify('模型设置已保存');close();}}catch(e){setStatus(errorText(e));}finally{setBusy(false);}}
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&closeDialog()}><section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <header><div className="small-icon"><Settings2 size={20}/></div><h2 id="settings-title">模型设置</h2><button className="icon-button" onClick={closeDialog} aria-label="关闭设置"><X size={20}/></button></header>
    {s?<><p className="muted">为翻译和问答连接 DeepSeek、GPT、本地模型或自定义 API。</p>
      <label>模型服务<select aria-label="模型服务" value={s.provider} disabled={busy||loggingIn} onChange={e=>chooseProvider(e.target.value as Settings['provider'])}><option value="chatgpt">ChatGPT 登录（使用套餐）</option><option value="deepseek">DeepSeek 官方 API</option><option value="local">本地模型（Ollama / LM Studio）</option><option value="openai">GPT / OpenAI 官方 API</option><option value="compatible">自定义 API（兼容服务）</option></select></label>
      {s.provider==='chatgpt'&&<section className="chatgpt-login-panel" aria-label="ChatGPT 登录面板"><p>使用自己的 ChatGPT 账户登录并授权，无需填写 API 密钥。可用模型和用量取决于账户资格与套餐。</p>
        {!!auth?.accounts.length&&<label>ChatGPT 账户<select aria-label="ChatGPT 账户" value={selectedAccount} disabled={loggingIn||busy} onChange={e=>setSelectedAccount(e.target.value)}><option value="">添加其他账户 / 工作区</option>{auth.accounts.map(account=><option key={account.clientId} value={account.clientId}>{account.label}{account.clientId===auth.activeId?'（当前）':''}</option>)}</select></label>}
        {auth?.connected&&<div className="chatgpt-account-status"><Check size={15}/><span>当前账户：{auth.account?.email}<small>{auth.planEnabled?'已授权使用 ChatGPT 套餐':'尚未授权套餐使用'}</small></span></div>}
        <div className="chatgpt-auth-actions"><button className="button chatgpt-signin" disabled={loggingIn||busy} onClick={login}>{loggingIn?<LoaderCircle size={17} className="spin"/>:<LogIn size={17}/>}Continue with ChatGPT</button>{loggingIn?<button className="text-button" onClick={()=>api('authCancel')}>取消登录</button>:auth?.connected&&<button className="text-button" disabled={busy} onClick={logout}>退出当前账户</button>}</div>
        <button className="text-button" onClick={()=>api('authUsage').catch(e=>setStatus(errorText(e)))}>查看 ChatGPT 应用用量 <ArrowUpRight size={12}/></button>
      </section>}
      {s.provider==='openai'&&<div className="provider-hint">使用你自己的 OpenAI API 密钥，API 用量独立计费。模型可用性取决于该 API 账户。</div>}
      {s.provider==='deepseek'&&<div className="provider-hint">使用 DeepSeek 开放平台（platform.deepseek.com）的 API 密钥，按该账户余额计费。翻译与问答默认使用 <strong>deepseek-chat</strong>；也可填写 <strong>deepseek-reasoner</strong>。密钥只发送到 api.deepseek.com。</div>}
      {s.provider!=='chatgpt'&&<><label>服务地址<input readOnly={s.provider==='openai'||s.provider==='deepseek'} value={s.baseUrl} onChange={e=>setS({...s,baseUrl:e.target.value})} placeholder="http://127.0.0.1:11434/v1"/></label><div className="field-hint">{s.provider==='openai'?'官方地址已预填；第三方中转服务请选择“自定义 API”。':s.provider==='deepseek'?'DeepSeek 官方地址已预填；使用中转服务请选择“自定义 API”。':'填写服务的 /v1 地址。Ollama 默认：http://127.0.0.1:11434/v1'}</div></>}
      <label>模型名称<input aria-label="模型名称" list="available-models" value={s.model} onChange={e=>setS({...s,model:e.target.value})} placeholder={s.provider==='chatgpt'?'登录后选择账户可用的模型':'先测试连接，或输入已安装的模型名称'}/><datalist id="available-models">{models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</datalist></label>
      {s.provider!=='chatgpt'&&<label>{s.provider==='deepseek'?'DeepSeek API 密钥':s.provider==='openai'?'OpenAI API 密钥':'API 密钥（本地服务通常留空）'}<input type="password" autoComplete="off" value={s.apiKey??''} onChange={e=>setS({...s,apiKey:e.target.value,clearKey:false})} placeholder={s.hasKey?'已加密保存；留空保留原密钥':s.provider==='deepseek'?'sk-…，在 DeepSeek 开放平台创建':'仅在服务要求时填写'}/></label>}
      {s.provider!=='chatgpt'&&s.hasKey&&<label className="check-label"><input type="checkbox" checked={!!s.clearKey} onChange={e=>setS({...s,clearKey:e.target.checked})}/>清除已保存的密钥</label>}
      <label>翻译目标语言<select value={s.target} onChange={e=>setS({...s,target:e.target.value})}>{['简体中文','繁體中文','English','日本語'].map(t=><option key={t}>{t}</option>)}</select></label>
      <details className="advanced-model-settings"><summary>高级模型选项</summary><p className="field-hint">分别指定翻译与问答模型，或调整 API 协议和输出长度。</p>
        {s.provider!=='chatgpt'&&<label>接口协议<select aria-label="接口协议" value={s.apiMode} onChange={e=>setS({...s,apiMode:e.target.value as Settings['apiMode']})}><option value="responses">Responses（GPT 推荐）</option><option value="chat">Chat Completions（兼容服务）</option></select></label>}
        <div className="model-pair"><label>翻译模型（可选）<input list="available-models" value={s.translationModel} onChange={e=>setS({...s,translationModel:e.target.value})} placeholder="留空使用上方模型"/></label><label>问答模型（可选）<input list="available-models" value={s.qaModel} onChange={e=>setS({...s,qaModel:e.target.value})} placeholder="留空使用上方模型"/></label></div>
        {s.provider!=='chatgpt'&&<label>最大输出长度（token）<input type="number" min="256" max="32768" step="256" value={s.maxOutputTokens} onChange={e=>setS({...s,maxOutputTokens:Number(e.target.value)})}/></label>}
      </details>
      <details className="advanced-model-settings"><summary>Obsidian 同步</summary>
        <p className="field-hint">打开文献时在 vault 里自动建档，高亮改动实时写回。只改 %%congdu:…%% 标记内的内容，标记外一个字都不动。</p>
        <label className="check-label"><input type="checkbox" checked={!!obs?.enabled} onChange={e=>saveObs({enabled:e.target.checked})}/>启用 Obsidian 同步</label>
        <label>Vault 路径<input value={obs?.vault??''} onChange={e=>setObs(obs?{...obs,vault:e.target.value}:obs)} onBlur={e=>saveObs({vault:e.target.value})} placeholder="选择你的 Obsidian 知识库"/></label>
        <div className="chatgpt-auth-actions"><button className="button secondary" onClick={pickVault}><FolderOpen size={16}/>选择 vault 目录</button></div>
        <label>文献目录<input value={obs?.folder??''} onChange={e=>setObs(obs?{...obs,folder:e.target.value}:obs)} onBlur={e=>saveObs({folder:e.target.value})} placeholder="02_文献"/></label>
        <label>生词本位置<input value={obs?.vocabLibrary??''} onChange={e=>setObs(obs?{...obs,vocabLibrary:e.target.value}:obs)} onBlur={e=>saveObs({vocabLibrary:e.target.value})} placeholder="10_学习/00 生词本.md"/></label>
        {obsError&&<div className="connection-status" role="status">{obsError}</div>}
        {obsLog.length>0&&<details><summary>最近同步记录</summary><ul>{obsLog.slice(0,6).map((item,index)=><li key={index}><small>{item.at.slice(11,19)} {item.level==='error'?'✕':item.level==='warn'?'!':'✓'} {item.message}</small></li>)}</ul></details>}
      </details>
      {s.provider!=='chatgpt'&&<label className="check-label"><input type="checkbox" checked={s.allowRemote} onChange={e=>setS({...s,allowRemote:e.target.checked})}/>允许向所填远程服务发送翻译文本与问答内容</label>}
      <div className="privacy-line"><ShieldCheck size={16}/>文献和笔记默认保存在这台电脑。更换服务地址会清除旧密钥。</div>
      {status&&<div className="connection-status" role="status">{status}</div>}
      <footer><button className="button secondary" onClick={()=>save(true)} disabled={busy||loggingIn||(s.provider==='chatgpt'&&!auth?.planEnabled)}>{busy?<LoaderCircle size={16} className="spin"/>:<Link2 size={16}/>}保存并测试连接</button><button className="button primary" onClick={()=>save()} disabled={busy||loggingIn}>保存设置</button></footer>
    </>:<div className="loading"><LoaderCircle className="spin"/>读取设置…</div>}
    {s?.provider==='chatgpt'&&auth?.needsWelcome&&<div className="plan-welcome-backdrop"><section className="plan-welcome" role="dialog" aria-modal="true" aria-labelledby="plan-welcome-title"><LogIn size={28}/><h3 id="plan-welcome-title">正在使用你的 ChatGPT 套餐</h3><p>聪读中符合资格的翻译和问答会使用此 ChatGPT 账户的套餐或获准使用的额度。你可以在 ChatGPT 设置中管理聪读的用量和访问权限。</p><button className="button primary" onClick={async()=>{try{setAuth(await api<AuthStatus>('authAcknowledge'));}catch(e){setStatus(errorText(e));}}}>知道了</button><button className="text-button" onClick={()=>api('authUsage')}>管理用量 <ArrowUpRight size={12}/></button></section></div>}
  </section></div>;
}

export default function App(){
  const appearance=useAppearance();
  const [grid,setGrid]=useState(()=>{try{return localStorage.getItem('congdu.libraryView')==='grid';}catch{return false;}});
  const [immersive,focusReading]=useState(false);
  const [openingError,showError]=useState('');
  const [libraryState,showLibrary]=useState<'loading'|'ready'|'error'>('loading');
  function changeView(next:boolean){
    setGrid(next);setAssignFor(null);
    try{localStorage.setItem('congdu.libraryView',next?'grid':'list');}catch{}
  }
  const paperSelection=usePaperSelection();
  const [batchBusy,setBatchBusy]=useState(false);
  const [removingPapers,setRemovingPapers]=useState(new Set<string>());
  const paperRemovals=useRef(new Set<string>());
  const [papers,setPapers]=useState<Paper[]>([]),[appVersion,setAppVersion]=useState(''),[collections,setCollections]=useState<Collection[]>([]),[collectionFilter,setCollectionFilter]=useState('all'),[assignFor,setAssignFor]=useState<string|null>(null),[active,setActive]=useState<Paper|null>(null),[pdf,setPdf]=useState<PDFDocumentProxy|null>(null),[blocks,setBlocks]=useState<Block[]>([]),[notes,setNotes]=useState<Note[]>([]);
  const [deviceSyncOpen,setDeviceSyncOpen]=useState(false);
  const [view,setView]=useState<'library'|'research'|'notes'|'study'>('library'),[page,setPage]=useState(1),[zoom,setZoom]=useState(1),[mode,setMode]=useState<'pdf'|'reflow'>('pdf'),[tab,setTab]=useState<Tab>('chat'),[filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[captureInfo,setCaptureInfo]=useState<Paper|null>(null),[connectorOpen,setConnectorOpen]=useState(false),[settingsOpen,setSettingsOpen]=useState(false),[settings,setSettings]=useState<Settings|null>(null),[rightOpen,setRightOpen]=useState(true);
  const [studyDraft,setStudyDraft]=useState<StudyDraft|null>(null),[studySaving,setStudySaving]=useState(false);
  const [chapterOpen,setChapterOpen]=useState(false);
  const [zoteroDraft,setZoteroDraft]=useState<ZoteroDraft|null>(null),[loadingZotero,setLoadingZotero]=useState(false);
  const studyRequest=useRef<string|null>(null),studySaveLock=useRef(false);
  const [researchJump,setResearchJump]=useState<ResearchAnswerLink|null>(null);
  const answerNoteSaving=useRef(false);
  const [noteSearch,setNoteSearch]=useState(''),[noteDocument,setNoteDocument]=useState('');
  const [questionAnchor,setQuestionAnchor]=useState<QuestionAnchor|null>(null);
  const [readingSearchChoice,setReadingSearchChoice]=useState<'default'|'disabled'>('default'),[translationOpen,setTranslationOpen]=useState(false),[translationStatus,setTranslationStatus]=useState('');
  const readingOnline=readingSearchChoice!=='disabled';
  const [questionFocus,setQuestionFocus]=useState<{id:string}|null>(null);
  function openQuestion(id:string){setRightOpen(true);setTab('chat');setQuestionFocus({id});}
  const [selected,setSelected]=useState<Block|null>(null),[quote,setQuote]=useState(''),[translations,setTranslations]=useState<Record<string,string>>({}),[translation,setTranslation]=useState(''),[noteText,setNoteText]=useState(''),[question,setQuestion]=useState(''),[chat,setChat]=useState<ReadingTurn[]>([]),[answerExcerpt,setAnswerExcerpt]=useState(''),[busy,setBusy]=useState(''),[task,setTask]=useState<{id:string;type:'translate'|'chat'}|null>(null),[toast,setToast]=useState<Toast|null>(null),[parserReady,setParserReady]=useState(false);
  useEffect(()=>{
    if(!rightOpen||tab!=='chat'||!questionFocus)return;
    const turn=document.querySelector<HTMLElement>(`[data-qa-turn="${CSS.escape(questionFocus.id)}"]`);
    turn?.scrollIntoView({block:'nearest'});
    turn?.focus({preventScroll:true});
  },[rightOpen,tab,questionFocus,chat.length]);
  const [correction,setCorrection]=useState<{page:number;blocks:Block[]}|null>(null),[correctionVisible,setCorrectionVisible]=useState(false);
  const [reviewOpen,setReviewOpen]=useState(false),[binding,setBinding]=useState<ReviewItem|null>(null);
  const [highlights,setHighlights]=useState<Record<string,HighlightSpan[]>>({}),[highlightOn,setHighlightOn]=useState(true),[highlightBusy,setHighlightBusy]=useState(false),[highlightsLoaded,setHighlightsLoaded]=useState(false);
  const reviewItems=useMemo<ReviewItem[]>(()=>{
    const pending=chat.filter(turn=>turn.anchor?.unresolved);
    return [
      ...pending.map(({id,anchor,question})=>({kind:'question' as const,id,page:anchor!.page,quote:anchor!.originalQuote??anchor!.quote,label:question,target:anchor!.target})),
      ...notes.filter(n=>n.needs_review&&!pending.some(turn=>turn.id===noteTurnId(n))).map(n=>({kind:'note' as const,id:n.id,page:n.page,quote:n.quote,label:n.content})),
      ...Object.values(highlights).flat().filter(span=>span.type==='manual'&&span.blockId.startsWith('unresolved:')).map(span=>({kind:'highlight' as const,id:span.blockId,page:span.page??1,quote:span.originalQuote??span.quote,matchQuote:span.quote,created:span.created,target:span.target??'source'}))
    ];
  },[chat,notes,highlights]);
  const [readingAskError,setReadingAskError]=useState('');
  const questions=useMemo(()=>chat.flatMap(turn=>turn.anchor&&!turn.anchor.unresolved?[{id:turn.id,anchor:turn.anchor}]:[]),[chat]);
  const openGeneration=useRef(0),activeRef=useRef<string|null>(null),requestRef=useRef<string|null>(null),toastTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),pdfRef=useRef<PDFDocumentProxy|null>(null),reflowRef=useRef<HTMLDivElement>(null);
  const [reflowTask,setReflowTask]=useState<{blockId:string;blockIds:string[];done:number;total:number;batch:boolean;automatic?:boolean}|null>(null),[translationErrors,setTranslationErrors]=useState<Record<string,string>>({});
  const [cuts,setCuts]=useState<Record<string,number>>(()=>{
    try{return JSON.parse(localStorage.getItem('congdu.columnCuts')||'{}')||{};}catch{return {};}
  });
  const [finding,find]=useState(false);
  useEffect(()=>{
    if(!active||!pdf)return;
    const keys=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open],[role=dialog],.modal-backdrop'))return;
      if(e.key==='Escape'&&finding){find(false);return;}
      if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.code==='KeyF'){
        if(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('input,textarea,select')&&!e.target.closest('.paper-find')))return;
        e.preventDefault();find(true);document.querySelector<HTMLInputElement>('.paper-find input')?.select();
      }
    };
    window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys);
  },[active?.id,pdf,finding]);
  const [pausedPlan,setPausedPlan]=useState<Plan|null>(null);
  const currentPlan=useRef<Plan|null>(null);
  const reflowJob=useRef<{requests:Set<string>;cancelled:boolean;automatic:boolean;batch:boolean;queue:Block[];activeBlocks:Set<string>;doneBlocks:Set<string>}|null>(null),translationEpoch=useRef(0);
  const [autoTranslate,setAutoTranslate]=useState(()=>{try{return localStorage.getItem('congdu.autoTranslate')!=='off';}catch{return true;}});
  const [prefetch,setPrefetch]=useState(()=>{try{return normalizePrefetch(localStorage.getItem('congdu.prefetch'));}catch{return 4;}});
  const [autoBudget,setAutoBudget]=useState<AutoBudgetStatus>({limit:0,used:0,exhausted:false,revision:-1});
  const budgetRef=useRef(autoBudget);
  const [discarded,setDiscarded]=useState(0),[reloadingCache,setReloadingCache]=useState(false),[termsOpen,setTermsOpen]=useState(false);
  const cacheReloadTicket=useRef(0);
  const [toolsWidth,setToolsWidth]=useState(()=>{try{const value=Number(localStorage.getItem('congdu.toolsWidth'));return value>=260&&value<=560?value:340;}catch{return 340;}});
  function startResize(event:ReactPointerEvent<HTMLDivElement>){
    event.preventDefault();
    const startX=event.clientX,startW=toolsWidth;
    const move=(moveEvent:PointerEvent)=>setToolsWidth(Math.min(560,Math.max(260,Math.round(startW+moveEvent.clientX-startX))));
    const up=()=>{
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
      setToolsWidth(current=>{try{localStorage.setItem('congdu.toolsWidth',String(current));}catch{}return current;});
    };
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
  }
  const [inkOn,setInkOn]=useState(false),[inkColor,setInkColor]=useState('#e0483d'),[inkWidth]=useState(3),[inkStrokes,setInkStrokes]=useState<InkStroke[]>([]);
  function clearAutoQueue(){const job=reflowJob.current;if(!job?.automatic||!job.queue.length)return;const count=job.queue.length;job.queue=[];setDiscarded(n=>n+count);setReflowTask(t=>t?.automatic?{...t,total:t.done+job.activeBlocks.size}:t);}
  useEffect(()=>{
    let alive=true;
    const accept=(next:AutoBudgetStatus)=>{if(!alive||next.revision<=budgetRef.current.revision)return;budgetRef.current=next;setAutoBudget(next);if(next.exhausted)clearAutoQueue();};
    const off=window.paperdesk.onTranslationBudget(accept);
    void api<AutoBudgetStatus>('translationBudgetStatus').then(accept).catch(()=>{});
    return()=>{alive=false;off?.();};
  },[]);
  function changePrefetch(value:number){clearAutoQueue();const next=normalizePrefetch(value);setPrefetch(next);try{localStorage.setItem('congdu.prefetch',String(next));}catch{}}
  function changeAutoTranslate(enabled:boolean){setAutoTranslate(enabled);if(!enabled&&reflowJob.current?.automatic)stopReflow();}
  useEffect(()=>{try{localStorage.setItem('congdu.autoTranslate',autoTranslate?'on':'off');}catch{}},[autoTranslate]);
  useEffect(()=>{if((mode!=='reflow'||settingsOpen||finding||termsOpen||reloadingCache)&&reflowJob.current?.automatic)stopReflow();},[mode,settingsOpen,finding,termsOpen,reloadingCache]);
  const [draggingFiles,setDraggingFiles]=useState(false),[importing,setImporting]=useState(false);
  const dragDepth=useRef(0),importLock=useRef(false);
  useEffect(()=>{
    if(!assignFor)return;
    const close=(event:MouseEvent)=>{
      const target=event.target as HTMLElement|null;
      if(target?.closest('.collection-assign')||target?.closest('.collection-pop'))return;
      setAssignFor(null);
    };
    document.addEventListener('mousedown',close);
    return()=>document.removeEventListener('mousedown',close);
  },[assignFor]);
  useEffect(()=>{
    loadCollections();
    api<Paper[]>('list').then(data=>setPapers(data)).catch(()=>{});
  },[]);
  useEffect(()=>{
    const prevent=(event:globalThis.DragEvent)=>event.preventDefault();
    const reset=()=>{dragDepth.current=0;setDraggingFiles(false);};
    window.addEventListener('dragover',prevent);window.addEventListener('drop',prevent);window.addEventListener('dragend',reset);window.addEventListener('blur',reset);
    return()=>{window.removeEventListener('dragover',prevent);window.removeEventListener('drop',prevent);window.removeEventListener('dragend',reset);window.removeEventListener('blur',reset);};
  },[]);
  useEffect(()=>window.paperdesk.onDeviceSyncChanged(()=>{refresh().catch(()=>{});if(activeRef.current){api<Note[]>('notes',activeRef.current).then(setNotes).catch(()=>{});api<HighlightSpan[]>('highlights',activeRef.current).then(spans=>setHighlights(groupHighlights(spans))).catch(()=>{});}}),[]);
  useEffect(()=>window.paperdesk.onConnectorChanged(()=>{refresh().catch(()=>{});loadCollections().catch(()=>{});}),[]);
  function dragEnter(event:DragEvent){event.preventDefault();if(event.dataTransfer.types.includes('Files')){dragDepth.current++;setDraggingFiles(true);}}
  function dragLeave(event:DragEvent){event.preventDefault();dragDepth.current=Math.max(0,dragDepth.current-1);if(!dragDepth.current)setDraggingFiles(false);}
  function dropFiles(event:DragEvent){event.preventDefault();dragDepth.current=0;setDraggingFiles(false);const files=Array.from(event.dataTransfer.files);if(files.length)importPapers(files);}
  function reloadCurrentTranslations(){
    stopReflow();setTranslations({});setTranslationErrors({});setTranslation('');find(false);
    const docId=activeRef.current,ticket=++cacheReloadTicket.current;setReloadingCache(!!docId);
    if(!docId)return;
    void api<Record<string,string>>('cachedTranslations',docId).then(cache=>{if(ticket===cacheReloadTicket.current&&activeRef.current===docId)setTranslations(cache);}).catch(e=>{if(ticket===cacheReloadTicket.current&&activeRef.current===docId)notify('重新读取译文缓存失败：'+errorText(e),true);}).finally(()=>{if(ticket===cacheReloadTicket.current)setReloadingCache(false);});
  }
  function stopReflow(){translationEpoch.current++;const job=reflowJob.current;if(job){job.cancelled=true;for(const id of job.requests)api('cancel',id).catch(()=>{});}reflowJob.current=null;setReflowTask(null);}
  function notify(message:string,error=false){setToast({message,error});clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(null),error?7500:3500);}
  async function refresh(){
    try{const data=await api<Paper[]>('list');setPapers(data);showLibrary('ready');return data;}
    catch(error){showLibrary(state=>state==='loading'?'error':state);throw error;}
  }
  const [previewBlocks,setPreviewBlocks]=useState<Block[]>([]);
  useEffect(()=>{refresh().catch(e=>notify(errorText(e),true));api<Settings>('settings').then(setSettings).catch(e=>notify(errorText(e),true));api<boolean>('doclingStatus').then(setParserReady);api<string>('appVersion').then(v=>setAppVersion(String(v??''))).catch(()=>{});return()=>{pdfRef.current?.destroy();clearTimeout(toastTimer.current);};},[]);
  useEffect(()=>{activeRef.current=active?.id??null;},[active?.id]);
  useEffect(()=>{const same=selected&&readingBlocks.find(b=>b.id===selected.id)?.text===quote;setTranslation(same?translations[selected!.id]??'':'');},[selected?.id,quote,translations,blocks]);
  async function extractDocument(paper:Paper,loaded:PDFDocumentProxy,generation:number,previewPage:number,showPreview:boolean){
    if(loaded.numPages>1000)throw new Error('原版可以阅读；基础段落提取最多支持 1000 页。');
    const extracted:Block[]=[];
    const documentPages:LayoutPageText[]=[];
    const order=Array.from({length:loaded.numPages},(_,i)=>i+1);
    order.sort((a,b)=>Math.abs(a-previewPage)-Math.abs(b-previewPage)||a-b);
    const priorityCount=showPreview?Math.min(3,order.length):0;
    const previewByPage=new Map<number,Block[]>();
    const publishPreview=()=>{
      const reading=capturePosition(readingRef.current,'reflow',[]);
      if(reading&&!positionPending.current)positionPending.current=reading;
      setPreviewBlocks([...previewByPage.entries()].sort(([a],[b])=>a-b).flatMap(([,sections])=>sections));
    };
    const storePreview=(page:number,draft:Omit<Block,'id'>[])=>previewByPage.set(page,draft.map((block,i)=>({...block,doc_id:paper.id,id:'preview:'+page+':'+i})));
    const cached=await api<Record<number,Block[]>>('readLayoutPages',paper.id).catch(()=>({} as Record<number,Block[]>));
    if(generation!==openGeneration.current)return;
    for(const p of order){
      if(!cached[p])continue;
      extracted.push(...cached[p]);
      if(showPreview)storePreview(p,cached[p]);
    }
    if(showPreview&&cached[previewPage])publishPreview();
    const entirelyCached=order.every(p=>cached[p]);
    const textCache=entirelyCached?{}:await api<Record<number,LayoutPageText>>('readLayoutText',paper.id).catch(()=>({} as Record<number,LayoutPageText>));
    for(const p of entirelyCached?[]:order){
      if(generation!==openGeneration.current)return;
      setBusy(`正在提取全文 ${p} / ${loaded.numPages}`);
      let snapshot=textCache[p];
      if(!snapshot){
        const sheet=await loaded.getPage(p),viewport=sheet.getViewport({scale:1}),content=await readPdfText(sheet,loaded);
        snapshot={page:p,width:viewport.width,height:viewport.height,items:content.items};
        if(generation!==openGeneration.current)return;
        await api('saveLayoutText',paper.id,snapshot).catch(error=>console.warn('page text cache write failed',error));
      }
      documentPages.push(snapshot);
      if(!cached[p]&&documentPages.length<=priorityCount&&generation===openGeneration.current){
        const [sample]=classifyDocumentPages([snapshot]);
        storePreview(p,extractPage(sample.items,sample.width,sample.height,p));
        publishPreview();
      }
    }
    if(generation!==openGeneration.current)return;
    const pages=classifyDocumentPages(documentPages);
    let converted=0;
    for(const {page:p,width,height,items} of pages){
      if(generation!==openGeneration.current)return;
      if(cached[p])continue;
      setBusy(`正在识别版面与重排 ${p} / ${loaded.numPages}`);
      const viewport={width,height};
      const content={items};
      const tables=detectTables(content.items,viewport.width,viewport.height,p) as Block[];
      const proseItems=outsideTables(content.items,viewport.width,viewport.height,tables);
      const parsed=extractPage(proseItems,viewport.width,viewport.height,p) as Block[];
      if(generation!==openGeneration.current)return;
      const columns=parsed.filter(b=>b.bbox[2]<.95&&b.bbox[0]+b.bbox[2]<=1.02);
      const bounds=columns.length?{left:Math.max(.015,Math.min(...columns.map(b=>b.bbox[0]))-.008),right:Math.min(.985,Math.max(...columns.map(b=>b.bbox[0]+b.bbox[2]))+.008)}:undefined;
      let cacheable=true;
      const figures=await extractPageImages(loaded,p,bounds,proseItems).catch(error=>{console.warn('figure extraction failed',error);cacheable=false;return [];});
      const savedFigures=[];
      for(const figure of figures){
        if(generation!==openGeneration.current)return;
        let name='';try{name=await api<string>('saveFigure',paper.id,figure.dataUrl);}catch(error){console.warn('save figure failed',error);cacheable=false;continue;}
        savedFigures.push({...figure,name});
      }
      const visuals=[...tables,...savedFigures.map(figure=>({page:p,kind:'figure',text:figure.name,bbox:figure.bbox,caption:''}))];
      const ordered=visuals.length?layoutPageWithVisuals(outsideFigures(proseItems,width,height,savedFigures),width,height,p,visuals) as Block[]:parsed;
      const clean=ordered.filter(b=>b.kind==='figure'||b.kind==='table'||!/^(downloaded from|this content downloaded from|ip address:)/i.test(b.text.trim()));
      extracted.push(...clean);
      if(generation!==openGeneration.current)return;
      if(cacheable)await api('saveLayoutPage',paper.id,p,clean).catch(error=>console.warn('page cache write failed',error));
      if(generation!==openGeneration.current)return;
      if(showPreview){
        storePreview(p,clean);
        if(++converted<=priorityCount||converted%8===0)publishPreview();
      }
    }
    extracted.sort((a,b)=>a.page-b.page);
    const meta=await loaded.getMetadata().catch(()=>null);const info=meta?.info as Record<string,unknown>|undefined;const title=typeof info?.Title==='string'&&info.Title.trim().length>4?info.Title:undefined;
    // The first heading on page 1 is usually the journal's "HHS Public Access"
    // stamp, not the article title. The title is the largest type on the page.
    let headingAt=-1,headingSize=0;
    for(let i=0;i<extracted.length;i++){
      const block=extracted[i];
      if(block.page!==1||block.kind!=='heading')continue;
      const size=Number(block.fontSize)||Number(Array.isArray(block.bbox)?block.bbox[3]:0)||0;
      if(size>headingSize){headingSize=size;headingAt=i;}
    }
    if(headingAt>=0){
      const run=[extracted[headingAt]];
      for(let i=headingAt+1;i<extracted.length;i++){
        const block=extracted[i],prev=run[run.length-1];
        if(block.page!==1||block.kind!=='heading')break;
        const size=Number(block.fontSize)||Number(Array.isArray(block.bbox)?block.bbox[3]:0)||0;
        if(headingSize&&Math.abs(size-headingSize)>headingSize*0.3)break;
        const gap=block.bbox[1]-(prev.bbox[1]+prev.bbox[3]);
        if(gap>0.008||gap<-0.02)break;
        run.push(block);
      }
      if(run.length>1){
        const bottom=Math.max(...run.map(b=>b.bbox[1]+b.bbox[3]));
        run[0].text=run.map(b=>b.text.trim()).join(' ');
        run[0].bbox=[run[0].bbox[0],run[0].bbox[1],run[0].bbox[2],bottom-run[0].bbox[1]];
        for(const extra of run.slice(1))extracted.splice(extracted.indexOf(extra),1);
      }
      run[0].kind='title';
      const next=extracted.slice(extracted.indexOf(run[0])+1).find(b=>b.page===1&&b.kind==='text');
      if(next){const text=next.text.trim();const commas=(text.match(/,/g)||[]).length;
        if(text.length<400&&commas>=2&&/\d/.test(text)&&!/[.!?]\s*$/.test(text))next.kind='byline';}
    }
    if(generation!==openGeneration.current)return;
    await api('saveBlocks',paper.id,extracted,loaded.numPages,JSON.parse(paper.metadata||'{}').title||title);
    await api('finishLayoutJob',paper.id).catch(error=>console.warn('page cache cleanup failed',error));
  }
  async function reparse(){
    if(!active||!pdf||busy||correction)return;
    let confirmed=false;try{confirmed=await api<boolean>('confirmReparse',active.id);}catch(e){notify(errorText(e),true);return;}
    if(!confirmed)return;
    const docId=active.id,generation=openGeneration.current;
    setBusy('正在重新解析文字与图片…');
    try{
      await api('startLayoutJob',docId);
      await extractDocument(active,pdf,generation,page,false);
      if(generation!==openGeneration.current)return;
      const [updatedBlocks,updatedNotes,turns,spans,cached]=await Promise.all([api<Block[]>('blocks',docId),api<Note[]>('notes',docId),api<ReadingTurn[]>('readingHistory',docId),api<HighlightSpan[]>('highlights',docId),api<Record<string,string>>('cachedTranslations',docId)]);
      if(generation!==openGeneration.current)return;
      setBlocks(updatedBlocks);setNotes(updatedNotes);setChat(turns);
      setHighlights(groupHighlights(spans));setHighlightsLoaded(true);
      setSelected(null);setQuote('');setTranslation('');setTranslations(cached);
      const list=await refresh();setActive(list.find(p=>p.id===docId)??active);
      if(generation!==openGeneration.current)return;
      notify('已重新解析。可在「标记核对」中查看需要重新关联的标记。');
    }catch(e){if(generation===openGeneration.current)notify(errorText(e),true);}finally{if(generation===openGeneration.current)setBusy('');}
  }
  const [backingUp,setBackingUp]=useState(false);
  async function restoreLibrary(){
    setBackingUp(true);
    try{
      const result=await api('restoreCopy');
      if(result&&window.confirm('已恢复 '+result.documents+' 篇文献到独立目录，当前文献库未改变。\n'+result.target+'\n是否在新窗口打开恢复副本？'))await api('openCopy');
    }catch(e){notify('恢复或打开副本失败 · '+errorText(e),true);}
    finally{setBackingUp(false);}
  }
  async function backup(){
    setBackingUp(true);
    try{
      const result=await api('backupLibrary');
      if(result)notify(`已备份 ${result.documents} 篇文献，校验 ${result.files} 个文件 · ${result.target}`);
    }catch(e){notify('备份失败 · '+errorText(e),true);}
    finally{setBackingUp(false);}
  }
  const [noteAnchor,setNoteAnchor]=useState<{block:Block|null,quote:string,page:number}|null>(null);
  const noteSource=noteAnchor??{block:selected,quote,page:selected?.page??page};
  type ReaderDraft={notePage?:number,noteText:string,selected:Block|null,quote:string,question:string,questionAnchor:QuestionAnchor|null,answerExcerpt:string,online?:boolean,onlineChoice?:'default'|'disabled'};
  const drafts=useRef(new Map<string,ReaderDraft>());
  const [resume,setResume]=useState<Session|null>(null);
  const [draftStatus,draftLabel]=useState('');
  const draftRevision=useRef(0),unreadable=useRef(new Set<string>());
  const sending=useRef('');
  useLayoutEffect(()=>{
    const id=active?.id;
    if(!id||activeRef.current!==id)return;
    const revision=++draftRevision.current;
    const text=question||sending.current;
    const hasDraftContent=!!(noteText||text||questionAnchor||answerExcerpt);
    const data=hasDraftContent||readingSearchChoice==='disabled'?
      {noteText,notePage:noteText?noteSource.page:undefined,selected:noteText?noteSource.block:null,quote:noteText?noteSource.quote:'',question:text,questionAnchor,answerExcerpt,online:readingOnline,onlineChoice:readingSearchChoice}:null;
    const old=drafts.current.get(id);
    if(data)drafts.current.set(id,data);else drafts.current.delete(id);
    if(!data&&!old){draftLabel('');return;}
    if(unreadable.current.has(id)){draftLabel('草稿读取失败，仅本次会话保留');return;}
    draftLabel(hasDraftContent?'正在暂存…':'');
    api('readerDraftWrite',id,data).then(()=>{
      if(revision===draftRevision.current)draftLabel(hasDraftContent?'草稿已暂存':'');
    }).catch(()=>{if(revision===draftRevision.current){draftLabel('暂存失败');notify('草稿未能写入本机，请及时保存笔记或复制输入内容。',true);}});
  },[active?.id,noteText,noteAnchor,selected,quote,question,questionAnchor,answerExcerpt,readingSearchChoice,task?.id]);
  const recentPages=useRef(new Map<string,number>());
  async function openPaper(paper:Paper,targetPage?:number,session?:Session,forcePdf=false){
    const generation=++openGeneration.current;
    let draft=drafts.current.get(paper.id);
    if(!draft&&(!paper.source_type||paper.source_type==='pdf')){
      try{draft=await api<ReaderDraft>('readerDraftRead',paper.id);unreadable.current.delete(paper.id);}
      catch{unreadable.current.add(paper.id);notify('未能读取上次草稿，已保留原文件。',true);}
      if(generation!==openGeneration.current)return;
    }
    sending.current='';
    setResume(session??null);
    setTab(session?normalizeAssistantTab(session.tab):draft?.noteText?'notes':'chat');
    if(session){setRightOpen(session.tools);}
    else if(draft&&!targetPage&&!active){setRightOpen(true);}
    setReadingSearchChoice(restoreReadingSearchChoice(draft));setTranslationOpen(false);setTranslationStatus('');
    showError('');focusReading(false);find(false);setPausedPlan(null);currentPlan.current=null;setPick(null);setPickMenu(null);

    if(active){
      // A tab switch can occur during the 600 ms layout stabilization window.
      // Capture the visible reader before replacing it, including its current mode.
      if(pdf&&readingRef.current)positionPending.current=null;
      saveReadingPosition();
    }
    let position:ReadingPosition|null=null;
    try{position=JSON.parse(localStorage.getItem('congdu.position.'+paper.id)??'null');}catch{}
    if(session&&Number.isInteger(session.page)&&session.page>0){
      paper={...paper,page:session.page};
      const savedMode=session.mode==='reflow'?'reflow':'pdf';
      if(position?.page!==session.page||position.mode!==savedMode)position={mode:savedMode,page:session.page,y:0,ratio:0};
      if(session.zoom>=.6&&session.zoom<=2)position.zoom=session.zoom;
    }
    if(!targetPage&&active&&position&&recentPages.current.get(paper.id)===position.page)paper={...paper,page:position.page};
    if(position&&position.page!==(paper.page||1))position=null;
    const startPage=targetPage??(paper.page||1);
    positionPending.current=targetPage
      ? {mode:forcePdf?'pdf':position?.mode??mode,page:startPage,y:0,ratio:0}
      : position??{mode:'pdf',page:startPage,y:0,ratio:0};
    pdfAnchor.current=!targetPage&&position?.mode==='pdf'?pointFromPosition(position):null;
    updateOutlinePosition(positionPending.current);
    lastPositionPage.current=paper.page||1;
    if(forcePdf)setMode('pdf');else if(position)setMode(position.mode);

    setCorrection(null);setReviewOpen(false);setBinding(null);
    ++cacheReloadTicket.current;setReloadingCache(false);stopReflow();setTranslations({});setTranslationErrors({});
    if(requestRef.current)api('cancel',requestRef.current);requestRef.current=null;setTask(null);
    setActive(paper);activeRef.current=paper.id;setHighlights({});setHighlightsLoaded(false);setSelected(null);setQuote('');setTranslation('');setChat([]);setReadingAskError('');setQuestionAnchor(null);setQuestionFocus(null);setAnswerExcerpt('');setNoteAnchor(null);setNoteText('');setQuestion('');
    if(draft){setNoteText(draft.noteText);setQuestion(draft.question);setQuestionAnchor(draft.questionAnchor);setAnswerExcerpt(draft.answerExcerpt);if(draft.noteText){setNoteAnchor({block:draft.selected,quote:draft.quote,page:draft.notePage??draft.selected?.page??targetPage??1});setSelected(draft.selected);setQuote(draft.quote);}}
    setPage(startPage);setZoom(position?.zoom??1);setBlocks([]);setPreviewBlocks([]);setNotes([]);setPdf(null);setBusy('正在打开文献…');
    api<ReadingTurn[]>('readingHistory',paper.id).then(turns=>{if(generation===openGeneration.current)setChat(current=>[...turns,...current.filter(turn=>!turns.some(saved=>saved.id===turn.id))]);}).catch(()=>{});
    setInkStrokes([]);api<InkStroke[]>('inkGet',paper.id).then(list=>{if(activeRef.current===paper.id)setInkStrokes(Array.isArray(list)?list:[]);}).catch(()=>{});
    // 打开文献即检查 Obsidian 档案：没有就按模板建档，有就补齐托管块。失败只在界面提示一行，不打断阅读。
    api('obsidian:ensure',paper.id).then(result=>{if(result&&result.ok===false&&result.reason&&!/未开启/.test(result.reason)&&generation===openGeneration.current)notify(`Obsidian：${result.reason}`,true);}).catch(()=>{});
    const old=pdfRef.current;pdfRef.current=null;old?.destroy();
    try{
      if(paper.source_type&&paper.source_type!=='pdf'){const updated=await api<Paper>('update',paper.id,{last_opened:new Date().toISOString()});if(generation!==openGeneration.current)return;setActive(updated);await refresh();return;}
      const [bytes,savedBlocks,savedNotes]=await Promise.all([api<Uint8Array>('readPdf',paper.id),api<Block[]>('blocks',paper.id),api<Note[]>('notes',paper.id)]);
      if(generation!==openGeneration.current)return;
      const loading=loadPdf(bytes);const loaded=await loading.promise;
      if(generation!==openGeneration.current){loaded.destroy();return;}
      const openPage=Math.min(startPage,loaded.numPages);
      if(positionPending.current)positionPending.current.page=openPage;
      if(targetPage&&!savedBlocks.some(block=>block.page===openPage&&!block.repeat))setMode('pdf');
      pdfRef.current=loaded;setPdf(loaded);setBlocks(savedBlocks);setNotes(savedNotes);
      api<HighlightSpan[]>('highlights',paper.id).then(spans=>{if(generation===openGeneration.current){setHighlights(groupHighlights(spans));setHighlightsLoaded(true);}}).catch(()=>{if(generation===openGeneration.current)setHighlightsLoaded(true);});setPage(openPage);
      const updated=await api<Paper>('update',paper.id,{last_opened:new Date().toISOString()});if(generation!==openGeneration.current)return;setActive(updated);await refresh();
      const resuming=await api<boolean>('layoutResuming',paper.id).catch(()=>false);
      if(generation!==openGeneration.current)return;
      if(resuming||paper.parser==='pending'||(/^pdfjs-/.test(paper.parser)&&paper.parser!==DOCUMENT_LAYOUT_PARSER&&paper.parser!=='pdfjs-layout-v9')){
        await extractDocument(paper,loaded,generation,openPage,!savedBlocks.length);if(generation!==openGeneration.current)return;
        const [readyBlocks,readyNotes,turns]=await Promise.all([api<Block[]>('blocks',paper.id),api<Note[]>('notes',paper.id),api<ReadingTurn[]>('readingHistory',paper.id)]);
        if(generation!==openGeneration.current)return;
        const reading=capturePosition(readingRef.current,'reflow',[]);
        if(reading)positionPending.current={...reading,mode:'pdf',blockId:undefined};
        setBlocks(readyBlocks);setPreviewBlocks([]);setNotes(readyNotes);setChat(turns);
        setHighlights(groupHighlights(await api<HighlightSpan[]>('highlights',paper.id)));setHighlightsLoaded(true);
        const list=await refresh();setActive(list.find(p=>p.id===paper.id)??paper);
      }
      const epoch=translationEpoch.current;const cached=await api<Record<string,string>>('cachedTranslations',paper.id);
      if(generation===openGeneration.current&&epoch===translationEpoch.current){
        setTranslations(cached);
        const saved=await api<Plan|null>('readerPlanRead',paper.id).catch(()=>null);
        if(saved&&generation===openGeneration.current&&epoch===translationEpoch.current){
          if(saved.from<=loaded.numPages){
            const plan={...saved,to:Math.min(saved.to,loaded.numPages)};
            currentPlan.current=plan;setPausedPlan(plan);setAutoTranslate(false);
          }else void persistPlan(paper.id,null);
        }
      }
    }catch(e){if(generation===openGeneration.current){if(!pdfRef.current)showError(/ENOENT|no such file/i.test(errorText(e))?'找不到本地 PDF。请检查文件是否已移走或存储设备是否已连接，恢复文件后重试。':errorText(e));else notify(errorText(e),true);}}finally{if(generation===openGeneration.current){setBusy('');setPreviewBlocks([]);}}
  }
  async function jumpFromObsidian(target:{doc:string;block?:string;page?:number}){
    if(!target?.doc)return;
    const paper=papers.find(p=>p.id===target.doc);
    if(!paper){notify('Obsidian 里指向的这篇文献不在当前库中。',true);return;}
    await openPaper(paper);
    if(target.page)setPage(Math.max(1,target.page));
    if(target.block)setTimeout(()=>{
      const node=document.querySelector(`[data-block-id="${String(target.block).replace(/"/g,'\\"')}"]`) as HTMLElement|null;
      node?.scrollIntoView({behavior:'smooth',block:'center'});
    },300);
  }
  useEffect(()=>{
    const off=window.paperdesk.onCongduOpen?.((target:any)=>{jumpFromObsidian(target).catch(()=>{});});
    return ()=>{off?.();};
  },[papers]);
  useEffect(()=>{
    if(!active||!highlightOn||!highlightsLoaded||highlightBusy)return;
    if(Object.keys(highlights).length||!settings?.model)return;
    if(blocks.length<60)return;
    toggleHighlight(true,true);
  },[active?.id,highlightOn,highlightsLoaded,settings?.model,blocks.length]);
  async function importPapers(files?:File[]){
    if(importLock.current){notify('正在导入文献，请稍候');return;}
    importLock.current=true;setImporting(true);
    try{
      const result=await api<{document?:Paper;error?:string}[]>(files?'importDroppedFiles':'importFiles',...(files?[files]:[]));
      if(!result.length)return;
      const errors=result.filter(r=>r.error),documents=result.flatMap(r=>r.document?[r.document]:[]);
      await refresh();if(documents[0])await openPaper(documents[0]);
      if(errors.length)notify(`${documents.length?`已处理 ${documents.length} 篇文献。\n`:''}${errors.map(r=>r.error).join('\n')}`,true);
      else if(documents.length===1)notify(documents[0].duplicate?'文献已在库中，已为你打开':'文献已导入');
      else notify(`已处理 ${documents.length} 篇文献，其中 ${documents.filter(d=>d.duplicate).length} 篇已在库中`);
    }catch(e){notify(errorText(e),true);}finally{importLock.current=false;setImporting(false);}
  }
  async function demo(){try{const paper=await api<Paper>('openDemo');await refresh();await openPaper(paper);}catch(e){notify(errorText(e),true);}}
  async function openZotero(){
    setLoadingZotero(true);
    try{setZoteroDraft(await api<ZoteroDraft|null>('zoteroOpen'));}
    catch(error){notify(errorText(error),true);}
    finally{setLoadingZotero(false);}
  }
  const [studyJump,setStudyJump]=useState<{docId:string;source:StudySource}|null>(null);
  useEffect(()=>{
    if(!active||active.id!==studyJump?.docId||busy||!readingRef.current)return;
    return waitForStudyQuote(readingRef.current,studyJump.source);
  },[active?.id,studyJump,busy,mode]);
  async function openSource(docId:string,page:number,source?:StudySource){
    const paper=papers.find(p=>p.id===docId);
    setStudyJump(null);
    if(paper){
      await openPaper(paper,page);
      if(source?.quote&&activeRef.current===docId){setMode('reflow');setStudyJump({docId,source});}
    }
  }
  function openLibraryNote(note:LibraryNote){
    if(note.conversation_id&&note.answer_turn_id){
      setResearchJump({conversationId:note.conversation_id,turnId:note.answer_turn_id});
      setView('research');return;
    }
    const paper=papers.find(p=>p.id===note.doc_id);
    if(!paper){notify('这条笔记所在的文献已不在文献库中。',true);return;}
    setTab('notes');
    setRightOpen(true);
    void openPaper(paper,note.page).then(()=>{if(note.answer_turn_id&&activeRef.current===paper.id)openQuestion(note.answer_turn_id);});
  }
  const [textStyle,setTextStyle]=useState(readStyle);
  const [historyStep,stepHistory]=useState(0);
  const previous=useRef<ReadingPosition[]>([]),following=useRef<ReadingPosition[]>([]);
  const searchStarted=useRef(false);
  useLayoutEffect(()=>{
    previous.current=[];following.current=[];searchStarted.current=false;
    stepHistory(n=>n+1);
  },[active?.id]);
  useLayoutEffect(()=>{if(!finding)searchStarted.current=false},[finding]);
  function rememberJump(){
    const here=readCurrentPosition();
    if(!here)return;
    const stack=previous.current,last=stack.at(-1);
    if(!last||last.mode!==here.mode||last.page!==here.page||last.sourceId!==here.sourceId||last.blockId!==here.blockId||Math.abs((last.x??-1)-(here.x??-1))>.01||Math.abs(last.ratio-here.ratio)>.001){
      stack.push(here);
      if(stack.length>50)stack.shift();
    }
    following.current=[];
    stepHistory(n=>n+1);
  }
  function travel(forward:boolean){
    const source=forward?following:previous,destination=forward?previous:following;
    const here=readCurrentPosition();
    if(!here||!source.current.length)return;
    const target=source.current.pop()!;
    destination.current.push(here);
    clearTimeout(positionTimer.current);
    positionPending.current=target;pdfAnchor.current=target.mode==='pdf'?pointFromPosition(target):null;
    find(false);setPick(null);setPickMenu(null);
    setPage(readingTargetPage(target,target.mode,readingBlocks,blocks));setMode(target.mode);stepHistory(n=>n+1);
  }
  const [figureLayoutRevision,bumpFigureLayout]=useState(0);
  function preserveFigureLayout(){preserveLayout();bumpFigureLayout(n=>n+1);}
  function preserveLayout(){
    if(!positionPending.current)positionPending.current=readCurrentPosition();
  }
  function adjustZoom(delta:number){
    const next=delta?Math.max(.6,Math.min(2,Math.round((zoom+delta*.1)*10)/10)):1;
    if(next!==zoom){preserveLayout();setZoom(next)}
  }
  function changeStyle(next:TextStyle){
    if(mode==='reflow')preserveLayout();
    setTextStyle(next);
    try{localStorage.setItem('congdu.textStyle',JSON.stringify(next))}catch{notify('排版偏好仅本次生效')}
  }
  async function goPage(next:number,block?:Block,record=true){
    if(!active||!Number.isFinite(next))return;
    const p=Math.max(1,Math.min(pdf?.numPages||active.pages||1,Math.trunc(next)));
    if(record)rememberJump();
    if(mode==='reflow'&&!displayedBlocks.some(block=>!block.repeat&&block.page===p)){
      switchMode('pdf',p);return;
    }
    positionPending.current=null;
    const point=block?pointFromBlock(block,blocks):null,ratio=mode==='pdf'?(point?.y??block?.bbox[1]??0):0;
    const destination:ReadingPosition={mode,page:p,ratio,y:ratio,...point,blockId:block?.id,within:0,explicitTarget:!!block};
    if(mode==='pdf')pdfAnchor.current=point;
    const actual=restorePosition(readingRef.current,mode,readingBlocks,destination,blocks);
    setPage(actual||p);if(block&&record){positionPending.current=destination;stepHistory(n=>n+1);}updateOutlinePosition(destination);
    try{await api('update',active.id,{page:p});}catch(e){notify(errorText(e),true);}
  }
  function selectBlock(b:Block,text=b.text){setTranslationStatus('');if(task?.type==='translate'&&requestRef.current){api('cancel',requestRef.current);requestRef.current=null;setTask(null);}setSelected(b);setQuote(text);setTranslation(text===b.text&&readingBlocks.find(part=>part.id===b.id)?.text===text?translations[b.id]??'':'');}
  // —— 拖动选择后的浮层与右键菜单 ——
  const [pick,setPick]=useState<Picked|null>(null),[pickMenu,setPickMenu]=useState<MenuSpot|null>(null),[pickTranslation,setPickTranslation]=useState(''),[pickBusy,setPickBusy]=useState(false);
  const readingRef=useRef<HTMLDivElement>(null),pickRequest=useRef<string|null>(null);
  const [languageView,setLanguageView]=useState(()=>localStorage.getItem('congdu.languageView')||'双语');
  useEffect(()=>()=>clearPair(),[active?.id,mode,languageView]);
  const positionPending=useRef<ReadingPosition|null>(null);
  const positionTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const lastPositionPage=useRef<number|null>(null),pdfAnchor=useRef<SourcePoint|null>(null);
  const [outlinePosition,setOutlinePosition]=useState<ReadingPosition|null>(null),outlineShowing=useRef(false);
  function updateOutlinePosition(position:ReadingPosition|null){if(outlineShowing.current)setOutlinePosition(position);}
  function outlineVisibility(open:boolean){outlineShowing.current=open;if(open)setOutlinePosition(readCurrentPosition()??positionPending.current);}
  function readCurrentPosition(){return capturePosition(readingRef.current,mode,readingBlocks,blocks,pdfAnchor.current);}
  function recordPdfPointer(event:React.PointerEvent){
    if(mode!=='pdf'||event.button!==0||inkOn)return;
    const point=capturePdfPoint(readingRef.current,blocks,event.target,event.clientX,event.clientY);
    if(!point)return;
    positionPending.current=null;pdfAnchor.current=point;const current=readCurrentPosition();if(current)updateOutlinePosition(current);
    clearTimeout(positionTimer.current);positionTimer.current=setTimeout(saveReadingPosition,220);
  }
  function saveReadingPosition(){
    clearTimeout(positionTimer.current);
    const id=activeRef.current;
    if(!id||positionPending.current)return;
    const position=readCurrentPosition();
    if(!position)return;
    updateOutlinePosition(position);recentPages.current.set(id,position.page);
    try{localStorage.setItem('congdu.position.'+id,JSON.stringify({...position,zoom}));}catch{}
    if(lastPositionPage.current!==position.page){
      lastPositionPage.current=position.page;
      api('update',id,{page:position.page}).catch(()=>{});
    }
  }
  function handleReadingScroll(event:React.UIEvent){
    if(positionPending.current||!(event.target instanceof HTMLElement)||!event.target.matches('.pdf-scroll,.reflow-scroll'))return;
    if(mode==='pdf'&&pdfAnchor.current&&!pointVisible(readingRef.current,pdfAnchor.current))pdfAnchor.current=null;
    const position=readCurrentPosition();
    if(position&&position.page!==page)setPage(position.page);
    clearTimeout(positionTimer.current);
    positionTimer.current=setTimeout(saveReadingPosition,220);
  }
  function switchMode(next:ReadingMode,targetPage?:number){
    if(next===mode){if(targetPage)void goPage(targetPage);return;}
    const position=readCurrentPosition();
    saveReadingPosition();
    positionPending.current=position&&(!targetPage||position.page===targetPage)?position:{mode:next,page:targetPage??page,ratio:0,y:0};
    pdfAnchor.current=next==='pdf'?pointFromPosition(positionPending.current):null;
    setPage(readingTargetPage(positionPending.current,next,readingBlocks,blocks));setMode(next);setPick(null);setPickMenu(null);
  }
  function jumpFigureMention(block:Block){
    if(mode==='reflow'){void goPage(block.page,block);selectBlock(block);return;}
    rememberJump();saveReadingPosition();find(false);
    positionPending.current={mode:'reflow',page:block.page,ratio:0,y:block.bbox[1]??0,...pointFromBlock(block,blocks),blockId:block.id,within:0,explicitTarget:true};
    setPage(block.page);setMode('reflow');setPick(null);setPickMenu(null);selectBlock(block);
  }
  function jumpOriginal(block:Block){
    const source=block.sourceRanges?.[0];
    const raw=blocks.find(item=>item.id===(source?.blockId??block.id))??block;
    if(mode==='pdf'){void goPage(raw.page,raw);return;}
    rememberJump();saveReadingPosition();find(false);
    const point=pointFromBlock(block,blocks),y=point?.y??raw.bbox[1]??0;
    pdfAnchor.current=point;positionPending.current={mode:'pdf',page:point?.sourcePage??raw.page,ratio:y,y,...point};
    setPick(null);setPickMenu(null);setPage(positionPending.current.page);setMode('pdf');
    if(!raw.id.startsWith('preview:'))selectBlock(raw);
  }
  function jumpOutline(item:OutlineItem){
    if(item.block){void goPage(item.block.page,item.block);return;}
    if(!Number.isFinite(item.y)&&!Number.isFinite(item.x)){void goPage(item.page);return;}
    rememberJump();saveReadingPosition();find(false);setPick(null);setPickMenu(null);
    const y=item.y??0,point=Number.isFinite(item.x)?{sourcePage:item.page,x:item.x!,y}:null;
    const destination:ReadingPosition={mode:'pdf',page:item.page,ratio:y,y,...point};
    pdfAnchor.current=mode==='pdf'?point:null;positionPending.current=destination;setPage(readingTargetPage(destination,mode,readingBlocks,blocks));stepHistory(n=>n+1);updateOutlinePosition(destination);
  }
  async function openCorrection(){
    if(!active||busy)return;
    if(correction){setCorrectionVisible(true);return;}
    const id=active.id,p=page;
    try{
      const contents=await api<Block[]>('correctionPage',id,p);
      if(activeRef.current===id){setCorrection({page:p,blocks:contents});setCorrectionVisible(true);}
    }catch(e){notify(errorText(e),true);}
  }
  async function saveCorrection(draft:Block[]){
    if(!correction||!active)return;
    const docId=active.id,generation=openGeneration.current;
    const editedPage=correction.page;
    await api('savePageCorrection',docId,editedPage,draft);
    const [updatedBlocks,updatedNotes,turns,spans,cache]=await Promise.all([
      api<Block[]>('blocks',docId),api<Note[]>('notes',docId),api<ReadingTurn[]>('readingHistory',docId),
      api<HighlightSpan[]>('highlights',docId),api<Record<string,string>>('cachedTranslations',docId)
    ]);
    if(generation!==openGeneration.current)return;
    const position=readCurrentPosition();
    if(position)positionPending.current=position;
    stopReflow();setBlocks(updatedBlocks);setNotes(updatedNotes);setChat(turns);setHighlights(groupHighlights(spans));setTranslations(cache);
    setTranslationErrors({});setSelected(null);setQuote('');setTranslation('');setCorrection(null);
    notify('第 '+editedPage+' 页的纠错已保存');
  }
  async function bindSelection(){
    if(!active||!binding)return;
    const parts=pick?.segments;
    if(parts?.length!==1||!parts[0].block_id){notify('请在一个重排段落中圈选文字。',true);return;}
    const id=active.id,generation=openGeneration.current;
    try{
      const item=binding;
      await api('rebindAnnotation',id,{...item,quote:item.matchQuote??item.quote},parts[0]);
      const [updatedNotes,turns,spans]=await Promise.all([api<Note[]>('notes',id),api<ReadingTurn[]>('readingHistory',id),api<HighlightSpan[]>('highlights',id)]);
      if(generation!==openGeneration.current)return;
      setNotes(updatedNotes);setChat(turns);setHighlights(groupHighlights(spans));
      setBinding(null);setPick(null);setPickMenu(null);window.getSelection()?.removeAllRanges();
      notify('标记已重新关联');
    }catch(e){notify(errorText(e),true);}
  }
  function readSelection(allowOther=false):Picked|null{
    const selection=window.getSelection();
    const text=selection?.toString().replace(/\s+/g,' ').trim();
    if(!text||!selection||!selection.rangeCount)return null;
    const range=selection.getRangeAt(0);
    const node=range.startContainer;
    if(!node)return null;
    let rect:DOMRect|undefined;
    try{rect=selection.getRangeAt(0).getBoundingClientRect();}catch{return null;}
    if(!rect||(!rect.width&&!rect.height))return null;
    const element=node.nodeType===1?node as HTMLElement:node.parentElement;
    const end=range.endContainer;
    const answer=element?.closest<HTMLElement>('[data-answer-turn]');
    if(answer?.contains(end)&&answer.dataset.answerTurn)return {text:selection.toString().trim(),page,origin:'answer',
      answerTurnId:answer.dataset.answerTurn,conversationId:answer.dataset.conversationId,x:rect.left,y:rect.top,width:rect.width,height:rect.height};
    if(!readingRef.current?.contains(node)||!readingRef.current.contains(end)){
      if(!allowOther||element?.closest('input,textarea,[contenteditable]'))return null;
      return {text:selection.toString().trim(),page,origin:'copy',x:rect.left,y:rect.top,width:rect.width,height:rect.height};
    }
    const blockId=(element?.closest?.('[data-block-id]') as HTMLElement|null)?.dataset.blockId;
    const target=element?.closest?.('.inline-translation')?'translation':'source';
    if(blockId?.startsWith('preview:'))return {text:selection.toString().trim(),page,origin:'copy',x:rect.left,y:rect.top,width:rect.width,height:rect.height};
    const segments=selectedReadingSegments(readingRef.current!,range,page,readingBlocks,blocks);
    const source=segments[0]?.sources?.[0];
    return {segments,text:selection.toString().trim(),blockId:source?.blockId??(blockId?blockId.split('~')[0]:undefined),page:source?.page??segments[0]?.page??page,target,x:rect.left,y:rect.top,width:rect.width,height:rect.height};
  }
  const pickDelay=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  function cancelSelectionTranslation(){
    clearTimeout(pickDelay.current);
    const id=pickRequest.current;
    pickRequest.current=null;
    if(id)void api('cancel',id).catch(()=>{});
  }
  useLayoutEffect(()=>{
    if(!pick){cancelSelectionTranslation();setPickTranslation('');setPickBusy(false)}
  },[pick]);
  useLayoutEffect(()=>()=>cancelSelectionTranslation(),[active?.id,mode,textStyle.instant]);
  function captureSelection(){
    cancelSelectionTranslation();
    const next=readSelection();
    if(!next){setPick(null);setPickMenu(null);return;}
    setPick(next);setPickMenu(null);setPickTranslation('');setPickBusy(false);
    const instant=textStyle.instant??'仅原版';
    const enabled=instant==='原版和重排'||(instant==='仅原版'&&mode==='pdf');
    if(enabled&&!next.origin&&!binding&&!inkOn&&next.target!=='translation'&&
       !next.segments?.some(part=>part.target==='translation')&&next.text.length<=500&&/\p{L}/u.test(next.text)){
      pickDelay.current=setTimeout(()=>{
        if(window.getSelection()?.toString().trim()===next.text)void translatePick(next,true);
      },280);
    }
  }
  useEffect(()=>{
    // Touch handles adjust the selection after the initial pointer event.
    let frame=0;
    const changed=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const selection=window.getSelection();
        if(!selection?.rangeCount||selection.isCollapsed)return;
        const start=selection.getRangeAt(0).startContainer;
        const element=start instanceof Element?start:start.parentElement;
        if(element?.closest('[data-answer-turn]')){
          const next=readSelection();
          if(next?.origin==='answer')setPick(next);
        }
      });
    };
    document.addEventListener('selectionchange',changed);
    return()=>{document.removeEventListener('selectionchange',changed);cancelAnimationFrame(frame);};
  },[active?.id,page,view]);
  function openPickMenu(event:React.MouseEvent){
    if(event.defaultPrevented)return;
    const next=readSelection(true);
    if(!next)return;
    event.preventDefault();
    cancelSelectionTranslation();setPickBusy(false);
    if(next.text!==pick?.text)setPickTranslation('');
    setPick(next);setPickMenu({x:event.clientX,y:event.clientY});
  }
  async function translatePick(target:Picked|null=pick,automatic=false){
    clearTimeout(pickDelay.current);
    if(!target||!active)return;
    // 只是框选时不弹设置窗：没连模型就静默跳过，点「翻译」按钮才提示去配置。
    if(!(settings?.translationModel||settings?.model)){if(!automatic)setSettingsOpen(true);return;}
    if(pickRequest.current){api('cancel',pickRequest.current).catch(()=>{});}
    const requestId=crypto.randomUUID();pickRequest.current=requestId;setPickBusy(true);setPickTranslation('');
    try{
      const result=await api<{text:string}>('translate',{docId:active.id,text:target.text,requestId,automatic});
      if(pickRequest.current===requestId)setPickTranslation(result.text);
    }catch(e){if(pickRequest.current===requestId)notify(errorText(e),true);}
    finally{if(pickRequest.current===requestId){pickRequest.current=null;setPickBusy(false);}}
  }
  async function copyPick(){
    const text=pick?.text??'';
    if(!text)return;
    try{await navigator.clipboard.writeText(text);notify('已复制选中文本');}
    catch{const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();try{document.execCommand('copy');notify('已复制选中文本');}catch{notify('复制失败，请用 Ctrl+C',true);}area.remove();}
    setPickMenu(null);
  }
  async function highlightPick(color:string){
    if(!pick||!active)return;
    try{
      const segments=pick.segments?.length?pick.segments:[{block_id:pick.blockId,page:pick.page,quote:pick.text,target:pick.target??'source'}];
      const result=await api<{spans:HighlightSpan[]}>('addHighlight',{doc_id:active.id,segments,color});
      setHighlights(groupHighlights(result.spans));window.getSelection()?.removeAllRanges();notify('已添加高亮');
    }catch(e){notify(errorText(e),true);}
    setPick(null);setPickMenu(null);
  }
  // —— 手写涂改 ——
  function inkForCurrent(){return inkStrokes.filter(stroke=>mode==='reflow'?stroke.mode==='reflow':stroke.mode==='pdf'&&stroke.page===page);}
  const inkSaveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function saveInk(next:InkStroke[]){
    setInkStrokes(next);
    if(!active)return;
    // 笔画先上屏，写盘合并到 250ms 一次，避免每笔都同步写整库拖慢手感。
    if(inkSaveTimer.current)clearTimeout(inkSaveTimer.current);
    const docId=active.id;
    inkSaveTimer.current=setTimeout(()=>{
      inkSaveTimer.current=null;
      api('inkSave',{doc_id:docId,strokes:next}).catch(e=>notify(errorText(e),true));
    },250);
  }
  function commitInk(stroke:{points:[number,number][];color:string;width:number;page?:number}){
    if(!active)return;
    const entry:InkStroke={...stroke,id:crypto.randomUUID().slice(0,8),mode:mode==='reflow'?'reflow':'pdf',page:mode==='reflow'?1:(stroke.page??page)};
    saveInk([...inkStrokes,entry]);
  }
  function undoInk(){const last=inkForCurrent().at(-1);if(!last)return;saveInk(inkStrokes.filter(stroke=>stroke!==last));}
  function clearInk(){
    if(!active)return;
    saveInk(inkStrokes.filter(stroke=>mode==='reflow'?stroke.mode!=='reflow':!(stroke.mode==='pdf'&&stroke.page===page)));
  }
  function askPick(){
    if(!pick)return;
    const text=pick.text;
    if(question.trim()&&pick.origin!=='answer'&&!window.confirm('用选中的文字替换当前问题草稿？'))return;
    setRightOpen(true);setTab('chat');
    if(pick.origin==='answer'){
      setQuestionAnchor(null);setAnswerExcerpt(text.slice(0,2000));
      requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('[aria-label="文献问题"]')?.focus());
    }else{
      const segment=pick.segments?.at(-1);
      setQuestionAnchor(segment?{page:segment.sources?.at(-1)?.page??segment.page,quote:segment.quote,target:segment.target,block_id:segment.block_id,anchor:segment.anchor,rect:segment.rects?.at(-1),sources:segment.sources}:null);
      setAnswerExcerpt('');setQuestion(text.slice(0,4000));
    }
    window.getSelection()?.removeAllRanges();

    setPick(null);setPickMenu(null);
  }
  /** 圈出的单词/短语存成生词，Obsidian 档案的「## 生词」节会自动刷新。 */
  async function vocabPick(){
    if(!pick||!active)return;
    const target=pick;
    const word=target.text.replace(/\s+/g,' ').trim();
    const block=blocks.find(b=>b.id===target.blockId)??null;
    const sentence=(block?.text??'').replace(/\s+/g,' ').trim().slice(0,600);
    const meaning=pickTranslation&&!/^正在翻译/.test(pickTranslation)?pickTranslation.trim():'';
    setPick(null);setPickMenu(null);
    try{
      const saved=await api<Vocab>('vocabAdd',{doc_id:active.id,block_id:target.blockId??null,page:target.page||page,word,sentence,meaning});
      notify(`已加入生词：${saved.word}`);
    }catch(e){notify(errorText(e),true);}
  }
  function studySelection():StudySelection|null{
    if(!active||!pick||pick.origin||binding)return null;
    const term=pick.text.replace(/\s+/g,' ').trim();
    if(!term||term.length>120||!/[\p{L}\p{N}]/u.test(term))return null;
    return {docId:active.id,page:pick.page,blockId:pick.blockId,term,meaning:pickTranslation.trim()||undefined};
  }
  function clearStudyPick(){
    if(pickRequest.current){void api('cancel',pickRequest.current).catch(()=>{});pickRequest.current=null;}
    setPick(null);setPickMenu(null);setPickBusy(false);setPickTranslation('');
    window.getSelection()?.removeAllRanges();
  }
  async function addStudyWord(){
    const selection=studySelection();
    if(!selection)return;
    clearStudyPick();
    try{
      const {duplicate,pending}=await api<{duplicate:boolean;pending:boolean}>('studyAddWord',selection);
      const message=duplicate?`已在单词复习中：${selection.term}`:`已加入单词复习：${selection.term}`;
      notify(pending?`${message}\n正在后台补充释义和例句。`:message);
    }catch(error){notify(errorText(error),true);}
  }
  async function generateStudyCard(selection:StudySelection){
    if(studyRequest.current)return;
    if(!(settings?.qaModel||settings?.model)){
      setSettingsOpen(true);notify('请先配置用于生成卡片的问答模型。',true);return;
    }
    clearStudyPick();
    const requestId=crypto.randomUUID();
    studyRequest.current=requestId;
    setStudyDraft({selection,front:'',back:'',context:'',loading:true,error:''});
    try{
      const result=await api<{front:string;back:string;context:string}>('studySuggest',{...selection,requestId});
      if(studyRequest.current===requestId)setStudyDraft({selection,...result,loading:false,error:''});
    }catch(error){
      if(studyRequest.current===requestId)setStudyDraft(draft=>draft&&{...draft,loading:false,error:errorText(error)});
    }finally{if(studyRequest.current===requestId)studyRequest.current=null;}
  }
  function closeStudyDraft(){
    if(studySaveLock.current)return;
    if(studyRequest.current){void api('cancel',studyRequest.current).catch(()=>{});studyRequest.current=null;}
    setStudyDraft(null);
  }
  async function saveStudyDraft(){
    if(!studyDraft||studyDraft.loading||studySaveLock.current)return;
    studySaveLock.current=true;setStudySaving(true);
    try{
      const {duplicate}=await api<{duplicate:boolean}>('studyAddConcept',{...studyDraft.selection,front:studyDraft.front,back:studyDraft.back});
      setStudyDraft(null);notify(duplicate?'已存在同一文献的知识点卡片，可在复习页编辑。':'知识点卡片已加入复习');
    }catch(error){setStudyDraft(draft=>draft&&{...draft,error:errorText(error)});}
    finally{studySaveLock.current=false;setStudySaving(false);}
  }
  async function notePick(){
    if(!pick)return;
    if(pick.origin==='answer'&&pick.answerTurnId){
      if(answerNoteSaving.current)return;
      const docId=pick.conversationId?undefined:active?.id;
      if(!docId&&!pick.conversationId)return;
      answerNoteSaving.current=true;
      try{
        const note=await api<Note>('saveAnswerExcerpt',{docId,conversationId:pick.conversationId,turnId:pick.answerTurnId,page:pick.page,quote:pick.text});
        if(docId&&activeRef.current===docId)setNotes(items=>[note,...items]);
        setPick(null);setPickMenu(null);window.getSelection()?.removeAllRanges();
        notify('已加入笔记');
      }catch(e){notify(errorText(e),true);}finally{answerNoteSaving.current=false;}
      return;
    }
    if(!active)return;
    const target=pick;const block=blocks.find(b=>b.id===target.blockId)??null;
    if(pickRequest.current){api('cancel',pickRequest.current).catch(()=>{});pickRequest.current=null;}
    setPickTranslation('');setPickBusy(false);
    setSelected(block);setQuote(target.text);setRightOpen(true);setTab('notes');setPick(null);setPickMenu(null);
    window.getSelection()?.removeAllRanges();
  }
  async function translate(){if(reflowJob.current||requestRef.current||reloadingCache)return;if(!active||!selected||!quote.trim())return;if(!(settings?.translationModel||settings?.model)){setTranslationOpen(false);setSettingsOpen(true);return;}const docId=active.id,requestId=crypto.randomUUID(),blockId=selected.id,source=quote;setTranslationStatus('');setTask({id:requestId,type:'translate'});requestRef.current=requestId;
    try{const result=await api<{text:string;cached:boolean}>('translate',{docId,blockId,text:source,requestId});if(activeRef.current!==docId||requestRef.current!==requestId)return;setTranslation(result.text);if(source===selected.text&&readingBlocks.find(b=>b.id===blockId)?.text===source)setTranslations(t=>({...t,[blockId]:result.text}));if(result.cached)setTranslationStatus('已读取本地译文缓存');}catch(e){if(activeRef.current===docId){setTranslationStatus(errorText(e));notify(errorText(e),true);}}finally{if(requestRef.current===requestId){setTask(null);requestRef.current=null;}}
  }
  async function toggleHighlight(next:boolean,silent=false){
    setHighlightOn(next);
    if(!next||!active)return;
    if(Object.keys(highlights).length)return;
    setHighlightBusy(true);
    try{
      const result=await api<{spans:HighlightSpan[]}>('analyze',active.id);
      setHighlights(groupHighlights(result.spans));
      if(!result.spans.length)notify('没有识别到可高亮的研究目标、方法或结论');
    }catch(e){if(!silent)notify(errorText(e),true);setHighlightOn(false);}
    finally{setHighlightBusy(false);}
  }
  function persistPlan(docId:string,plan:Plan|null){
    return api('readerPlanWrite',docId,plan).catch(()=>{
      if(activeRef.current===docId)notify(plan?'翻译范围暂存失败，重启后需重新选择。':'未能清除已暂存的翻译范围。',true);
    });
  }
  function prioritizeReading(page:number){
    const job=reflowJob.current;
    if(!job?.batch||job.queue.length<2)return;
    const root=readingRef.current?.querySelector('.reflow-scroll');
    const visible=new Set<string>();
    if(root){
      const rect=root.getBoundingClientRect();
      for(const node of root.querySelectorAll<HTMLElement>('[data-block-id]')){
        const box=node.getBoundingClientRect();
        if(box.bottom>rect.top&&box.top<rect.bottom&&node.dataset.blockId)visible.add(node.dataset.blockId);
      }
    }
    job.queue=prioritize(job.queue,page,visible);
  }
  useEffect(()=>{
    if(!reflowTask?.batch)return;
    const timer=setTimeout(()=>prioritizeReading(page),120);
    return()=>clearTimeout(timer);
  },[page,reflowTask?.batch,mode]);
  async function translateReflow(block?:Block|Block[],automatic=false,range?:Plan){
    if(!active||task||busy||reloadingCache)return;
    if(!(settings?.translationModel||settings?.model)){if(!automatic)setSettingsOpen(true);return;}
    if(automatic&&(!autoTranslate||budgetRef.current.exhausted||mode!=='reflow'||settingsOpen||finding||termsOpen||document.hidden||!block))return;
    if(!block)setAutoTranslate(false);
    const docId=active.id,candidates=block?(Array.isArray(block)?block:[block]):readingBlocks;
    const queue:Block[]=range?batchItems(candidates,range,translations):candidates.filter(b=>translatableBlock(b)&&(!automatic||!translationErrors[b.id])&&(!translations[b.id]||!!block&&!automatic));
    const running=reflowJob.current;
    if(running){
      // Keep at most two requests already in flight; replace all waiting work
      // with the current viewport and its look-ahead, rather than draining an
      // obsolete batch after the reader has moved to another page.
      if(automatic&&running.automatic){
        const next=queue.filter(b=>!running.activeBlocks.has(b.id)&&!running.doneBlocks.has(b.id));
        if(next.length!==running.queue.length||next.some((b,i)=>b.id!==running.queue[i]?.id)){
          const retained=new Set(next.map(b=>b.id)),removed=running.queue.filter(b=>!retained.has(b.id)).length;
          if(removed)setDiscarded(n=>n+removed);running.queue=next;
          setReflowTask(t=>t?.automatic?{...t,total:t.done+running.activeBlocks.size+next.length}:t);
        }
      }
      return;
    }
    if(!queue.length){if(!block){setPausedPlan(null);currentPlan.current=null;void persistPlan(docId,null);}if(!automatic)notify(range?'所选范围没有待译段落':'全文译文已就绪');return;}
    if(!block){setPausedPlan(null);currentPlan.current=range||{from:1,to:pdf?.numPages||active.pages,captions:false};}
    const total=queue.length;
    const job={requests:new Set<string>(),cancelled:false,automatic,batch:!block,queue,activeBlocks:new Set<string>(),doneBlocks:new Set<string>()};reflowJob.current=job;
    const activeBlocks=job.activeBlocks;let done=0,failure:Error|null=null;
    const update=()=>{if(reflowJob.current===job&&!job.cancelled)setReflowTask({blockId:[...activeBlocks][0]??'',blockIds:[...activeBlocks],done,total:done+activeBlocks.size+job.queue.length,batch:!block,automatic});};
    const worker=async()=>{
      while(!job.cancelled&&!failure&&activeRef.current===docId){
        const b=job.queue.shift();if(!b)return;
        const requestId=crypto.randomUUID();job.requests.add(requestId);activeBlocks.add(b.id);update();
        setTranslationErrors(errors=>{const copy={...errors};delete copy[b.id];return copy;});
        try{
          const result=await api<{text:string;cached:boolean}>('translate',{docId,blockId:b.id,text:['figure','table'].includes(b.kind)?(b.caption??''):b.text,requestId,automatic,refresh:!automatic&&!!block&&!!translations[b.id]});
          if(job.cancelled||activeRef.current!==docId)return;
          setTranslations(t=>({...t,[b.id]:result.text}));job.doneBlocks.add(b.id);done++;
        }catch(e){
          if(!job.cancelled&&!failure){failure=e instanceof Error?e:new Error(errorText(e));
            if(automatic&&isAutoBudgetPause(failure)){clearAutoQueue();}
            else{setTranslationErrors(errors=>({...errors,[b.id]:errorText(e)}));for(const id of job.requests)if(id!==requestId)api('cancel',id).catch(()=>{});}
          }
        }finally{job.requests.delete(requestId);activeBlocks.delete(b.id);update();}
      }
    };
    try{
      if(!block){
        prioritizeReading(page);
        update();
        await persistPlan(docId,currentPlan.current);
        if(job.cancelled||activeRef.current!==docId)return;
      }
      await Promise.all(Array.from({length:Math.min(automatic?2:4,total)},worker));
      if(job.cancelled||activeRef.current!==docId)return;
      if(!failure&&!block){currentPlan.current=null;void persistPlan(docId,null);}
      if(failure&&automatic&&isAutoBudgetPause(failure)){notify(AUTO_BUDGET_MESSAGE);}
      else if(failure){if(!block)setPausedPlan(currentPlan.current);if(automatic)setAutoTranslate(false);const message=errorText(failure);notify(automatic?`自动翻译已暂停。${message}`:block?message:`全文翻译已暂停，已完成 ${done} / ${total} 段。${message}`,true);}
      else if(!automatic)notify(block?'段落译文已就绪':range?'批量翻译完成':'全文翻译完成');
    }finally{if(reflowJob.current===job){reflowJob.current=null;setReflowTask(null);}}
  }

  function prepareQuestion(value:string){
    if((question.trim()&&question!==value||questionAnchor||answerExcerpt)&&!window.confirm('使用此预设替换当前草稿与引用？'))return;
    setQuestion(value);setQuestionAnchor(null);setAnswerExcerpt('');setReadingAskError('');
    requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('[aria-label="文献问题"]')?.focus({preventScroll:true}));
  }
  async function ask(value=question){
    if(requestRef.current||!active||!value.trim())return;
    if(!(settings?.qaModel||settings?.model)){setSettingsOpen(true);return;}
    const docId=active.id,requestId=crypto.randomUUID(),excerpt=answerExcerpt,anchor=value===question?questionAnchor:null,online=readingOnline;
    if(reflowJob.current?.automatic)stopReflow();
    sending.current=value===question?value:'';requestRef.current=requestId;setTask({id:requestId,type:'chat'});setReadingAskError('');if(value===question)setQuestion('');
    try{
      const result=await api<ReadingAnswer>('ask',{docId,question:value,requestId,excerpt,anchor,page,online});
      if(activeRef.current!==docId||requestRef.current!==requestId)return;
      setChat(turns=>[...turns,{...result,question:value}]);setAnswerExcerpt(current=>current===excerpt?'':current);
      setQuestionAnchor(current=>current===anchor?null:current);
      // The explicit offline choice belongs to the successfully submitted
      // draft; a fresh question uses the default, including after follow-up.
      setReadingSearchChoice('default');
      void api<Note[]>('notes',docId).then(latest=>{if(activeRef.current===docId)setNotes(latest);}).catch(()=>{});
      void refresh().catch(()=>{});
    }catch(e){if(activeRef.current===docId&&requestRef.current===requestId){setQuestion(draft=>draft||value);setReadingAskError(errorText(e));}}
    finally{if(requestRef.current===requestId){sending.current='';setTask(null);requestRef.current=null;}}
  }
  const savingNote=useRef(false);
  async function saveNote(){
    if(!active||(!noteSource.quote.trim()&&!noteText.trim()))return;
    const docId=active.id;
    if(savingNote.current)return;
    savingNote.current=true;
    try{
      await api('saveNote',{doc_id:docId,block_id:noteSource.block?.id??null,page:noteSource.page,quote:noteSource.quote,content:noteText.trim(),color:'yellow'});
      const latest=await api<Note[]>('notes',docId);
      if(activeRef.current===docId){setNotes(latest);if(drafts.current.get(docId)?.noteText===noteText||!drafts.current.get(docId)?.noteText){setNoteText('');setNoteAnchor(null);if(noteSource.block?.id===selected?.id&&noteSource.quote===quote){setQuote('');setSelected(null);}}}
      notify('笔记已保存在本地');await refresh();
    }catch(e){notify(errorText(e),true);}finally{savingNote.current=false;}
  }
  async function favorite(paper:Paper){try{const updated=await api<Paper>('update',paper.id,{favorite:!paper.favorite});if(active?.id===paper.id)setActive(updated);await refresh();}catch(e){notify(errorText(e),true);}}
  async function remove(paper:Paper){
    if(paperRemovals.current.has(paper.id))return;
    paperRemovals.current.add(paper.id);setRemovingPapers(new Set(paperRemovals.current));
    try{
      if(await api('remove',paper.id)){
        if(active?.id===paper.id)home();
        paperSelection.toggle(paper.id,false);
        setPapers(items=>items.filter(item=>item.id!==paper.id));
        await loadCollections();
        offerUndo(paper.id,async()=>{await refresh();await loadCollections();});
      }
    }catch(e){notify(errorText(e),true);await refresh().catch(()=>{});}
    finally{paperRemovals.current.delete(paper.id);setRemovingPapers(new Set(paperRemovals.current));}
  }
  function home(){setTranslationOpen(false);++cacheReloadTicket.current;setReloadingCache(false);focusReading(false);find(false);sending.current='';setResume(null);setReadingAskError('');setCorrection(null);setReviewOpen(false);setBinding(null);positionPending.current=null;saveReadingPosition();pdfAnchor.current=null;setPick(null);setPickMenu(null);++openGeneration.current;stopReflow();if(requestRef.current)api('cancel',requestRef.current);requestRef.current=null;setTask(null);setBusy('');setActive(null);activeRef.current=null;pdfRef.current?.destroy();pdfRef.current=null;setPdf(null);refresh();}
  async function enhance(){if(!active)return;stopReflow();if(!parserReady){notify('增强解析尚未配置。请按随附说明安装 Docling，并设置 Python 路径。',true);return;}const docId=active.id;setBusy('增强解析中，首次使用可能需要下载模型…');try{await api('enhance',docId);if(activeRef.current===docId){setBlocks(await api<Block[]>('blocks',docId));setSelected(null);setQuote('');setTranslations({});const list=await refresh();setActive(list.find(p=>p.id===docId)??active);}notify('增强解析已完成，原有笔记保留原文和页码');}catch(e){notify(errorText(e),true);}finally{setBusy('');}}
  async function loadCollections(){
    try{const list=await api<Collection[]>('collectionsList');setCollections(Array.isArray(list)?list:[]);}catch{}
  }
  async function createCollection(name:string,parent?:string){
    try{
      const folder=await api<LibraryFolder>('createCollection',{name,parent_id:parent});
      await loadCollections();notify(parent?'二级目录已创建':'分区已创建');
      return folder;
    }catch(e){notify(errorText(e),true);return null;}
  }
  async function toggleCollection(docId:string,collectionId:string,member:boolean){
    try{await api('setCollection',{doc_id:docId,collection_id:collectionId,member});await loadCollections();await refresh();}catch(e){notify(errorText(e),true);}
  }
  async function removeCollection(id:string){
    try{
      const folder=collections.find(folder=>folder.id===id);
      await api('removeCollection',id);
      if(collectionFilter===id)setCollectionFilter(folder?.parent_id??'all');
      await loadCollections();await refresh();notify('分区已删除，文献已保留');
      return true;
    }catch(e){notify(errorText(e),true);return false;}
  }
  const searchText=useMemo(()=>new Map(papers.map(p=>[p.id,catalogText(p).toLowerCase()])),[papers]);
  const [rule,applyRule]=useState<Rule|null>(null);
  const visible=useMemo(()=>{
    const key=search.trim().toLowerCase();
    return papers.filter(p=>(filter!=='favorite'||p.favorite)&&inFolder(p,collectionFilter,collections)&&(searchText.get(p.id)||'').includes(key)&&ruleMatches(p,rule,searchText.get(p.id)||'')).slice(0,filter==='recent'?12:undefined);
  },[papers,search,filter,collectionFilter,collections,searchText,rule]);
  const visibleIds=useMemo(()=>visible.map(paper=>paper.id),[visible]);
  const [shelf,showShelf]=useState(false);
  const tableRef=useRef<HTMLDivElement>(null);
  const [windowRows,setWindowRows]=useState({first:0,columns:1,count:80});
  const virtual=visible.length>80;
  const stride=grid?207:132;
  useLayoutEffect(()=>{
    const table=tableRef.current,root=table?.closest('.library-content');
    if(!table||!root||!virtual)return;
    root.scrollTop=0;
    const refreshWindow=()=>{
      const columns=grid?getComputedStyle(table).gridTemplateColumns.split(' ').length:1;
      const offset=root.getBoundingClientRect().top-table.getBoundingClientRect().top;
      const count=Math.max(80,Math.ceil(root.clientHeight/stride)*columns+columns*10);
      const first=Math.max(0,Math.min(Math.floor(offset/stride)-5,Math.ceil(visible.length/columns)-Math.ceil(count/columns)));
      setWindowRows(prev=>prev.first===first&&prev.columns===columns&&prev.count===count?prev:{first,columns,count});
    };
    refreshWindow();
    const observer=new ResizeObserver(refreshWindow);observer.observe(root);observer.observe(table);
    root.addEventListener('scroll',refreshWindow);
    return()=>{observer.disconnect();root.removeEventListener('scroll',refreshWindow)};
  },[filter,collectionFilter,search,rule,visible.length,grid,active?.id,view,libraryState]);
  const {columns,first,count}=windowRows;
  const startRow=virtual?first*columns:0;
  const endRow=virtual?startRow+Math.ceil(count/columns)*columns:visible.length;
  const spacer=(rows:number)=>rows>0?<div aria-hidden style={{gridColumn:'1/-1',height:rows*stride-(grid?15:0)}}/>:null;
  const pickedIds=visibleIds.filter(id=>paperSelection.picked.has(id));
  async function addSelectedToCollection(collectionId:string){
    if(!pickedIds.length||batchBusy)return;
    setBatchBusy(true);
    try{
      const {count}=await api<{count:number}>('addToCollection',{document_ids:pickedIds,collection_id:collectionId});
      await loadCollections();await refresh();paperSelection.cancel();
      notify(`已将 ${count} 篇文献加入分区`);
    }catch(e){notify(errorText(e),true);}
    finally{setBatchBusy(false);}
  }
  const currentBlocks=blocks.filter(b=>b.page===page);
  // 解析时粘在一起的超长段落按句子边界拆开，用于阅读与翻译。
  const readingBlocks=useMemo(()=>{
    const split:Block[]=splitLongBlocks(blocks);
    const pages=new Map<number,Block[]>();
    for(const b of split){if(!pages.has(b.page))pages.set(b.page,[]);pages.get(b.page)!.push(b);}
    return [...pages].flatMap(([n,group])=>orderColumns(group,cuts[active?.id+'.'+n])) as Block[];
  },[blocks,active?.id,cuts]);
  const displayedBlocks=readingBlocks.length?readingBlocks:previewBlocks;
  useEffect(()=>{
    const pending=positionPending.current;
    if(!active||!pdf||!pending)return;
    const root=readingRef.current;
    if(!root)return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const apply=()=>{
      if(positionPending.current!==pending)return;
      const restored=restorePosition(root,mode,displayedBlocks,pending,blocks);
      if(restored){
        setPage(restored);
        clearTimeout(timer);
        timer=setTimeout(()=>{
          if(positionPending.current===pending){positionPending.current=null;saveReadingPosition()}
        },600);
      }
    };
    const cancel=()=>{if(positionPending.current===pending)positionPending.current=null;};
    const layout=root.querySelector('.pdf-pages,.reflow-document');
    const observer=new ResizeObserver(apply);
    if(layout)observer.observe(layout);
    const frame=requestAnimationFrame(apply);
    root.addEventListener('wheel',cancel,{passive:true});
    root.addEventListener('pointerdown',cancel);
    return()=>{observer.disconnect();cancelAnimationFrame(frame);clearTimeout(timer);root.removeEventListener('wheel',cancel);root.removeEventListener('pointerdown',cancel);};
  },[active?.id,pdf,mode,displayedBlocks,immersive,languageView,historyStep,zoom,textStyle,figureLayoutRevision]);
  const [barsHidden,hideBars]=useState(false);
  const autoBars=!!(textStyle.hideBars&&active&&pdf&&!busy&&!immersive&&!finding&&!inkOn&&!reflowTask?.batch);
  useEffect(()=>{
    hideBars(false);
    if(!autoBars)return;
    const scroller=readingRef.current?.querySelector<HTMLElement>('.pdf-scroll,.reflow-scroll');
    if(!scroller)return;
    let distance=0,last=0;
    const wheel=(e:WheelEvent)=>{
      if(e.ctrlKey||e.shiftKey||e.altKey||e.defaultPrevented||!e.deltaY||document.querySelector('dialog[open],.more-sheet,.modal-backdrop'))return;
      if(document.querySelector('.selection-layer')){setPick(null);setPickMenu(null)}
      const t=performance.now();
      if(t-last>450||Math.sign(distance)!==Math.sign(e.deltaY))distance=0;
      last=t;distance+=e.deltaY*(e.deltaMode===1?16:1);
      if(distance< -16)hideBars(false);
      else if(distance>=80&&scroller.scrollHeight>scroller.clientHeight+160)hideBars(true);
    };
    const reveal=(e:PointerEvent)=>{if(e.clientY<14&&!e.buttons)hideBars(false)};
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open],.more-sheet,.modal-backdrop'))return;
      if(['Tab','Escape','ArrowUp','PageUp','Home'].includes(e.key))hideBars(false);
    };
    scroller.addEventListener('wheel',wheel,{passive:true});
    window.addEventListener('pointermove',reveal);window.addEventListener('keydown',key);
    return()=>{scroller.removeEventListener('wheel',wheel);window.removeEventListener('pointermove',reveal);window.removeEventListener('keydown',key)};
  },[autoBars,active?.id,mode]);
  function toggleFocus(){
    if(!pdf)return;
    const position=readCurrentPosition();
    if(position)positionPending.current=position;
    if(!immersive)setInkOn(false);
    focusReading(v=>!v);
  }
  useEffect(()=>{
    if(!pdf||!active)return;
    const press=(e:KeyboardEvent)=>{
      if(e.altKey&&e.shiftKey&&!e.metaKey&&!e.ctrlKey&&!e.repeat&&!e.defaultPrevented&&!e.isComposing&&
        (e.key==='ArrowLeft'||e.key==='ArrowRight')&&!document.querySelector('dialog[open],[role=dialog],.modal-backdrop,.more-sheet,.pick-menu')&&
        !(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('input,textarea,select,.desk-preview')))){
        e.preventDefault();travel(e.key==='ArrowRight');return;
      }
      if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.repeat||
        document.querySelector('dialog[open],[role=dialog],.modal-backdrop,.more-sheet,.pick-menu,.word-card'))return;
      if(e.key==='Escape'&&immersive&&!finding&&!pick&&!pickMenu){e.preventDefault();toggleFocus();}
      else if(e.key==='F8'&&!(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('input,textarea,select')))){
        e.preventDefault();toggleFocus();
      }
    };
    window.addEventListener('keydown',press);return()=>window.removeEventListener('keydown',press);
  });
  useEffect(()=>{
    window.addEventListener('beforeunload',saveReadingPosition);
    return()=>window.removeEventListener('beforeunload',saveReadingPosition);
  },[active?.id,mode,zoom,readingBlocks]);
  const manualColors=useMemo(()=>{const map:Record<string,string>={};for(const [blockId,spans] of Object.entries(highlights))for(const span of spans)if(span.type==='manual'&&!span.rects?.length&&!span.sources?.length&&span.color&&(span.target??'source')!=='translation')map[blockId]=span.color;return map;},[highlights]);
  const reflowTotal=readingBlocks.filter(translatableBlock).length;
  const reflowDone=readingBlocks.filter(b=>translatableBlock(b)&&translations[b.id]).length;
  function jumpCitation(blockId:string,p:number){const b=blocks.find(b=>b.id===blockId&&b.page===p);goPage(p,b);if(b)selectBlock(b);}
  return <div className={`app-shell ${active?'reading':''}${immersive?' immersive':''}`} onContextMenu={openPickMenu} onDragEnter={dragEnter} onDragLeave={dragLeave} onDragOver={event=>{event.preventDefault();if(event.dataTransfer.types.includes('Files'))event.dataTransfer.dropEffect=importing?'none':'copy';}} onDrop={dropFiles}>
    {draggingFiles&&<div className="pdf-drop-overlay" role="status"><div><FolderOpen size={42} strokeWidth={1.4}/><h2>{importing?'正在导入文献…':'松开鼠标，导入 PDF'}</h2><p>支持一次拖入多个 PDF · 自动去重并保存在本机</p></div></div>}
    {!active&&<aside className="sidebar">
      <button className="brand" onClick={home}><span className="brand-mark"><BookOpen size={25} strokeWidth={1.6}/></span><span>聪读<small>Congdu</small></span></button>
      <button className="button import-button" disabled={importing} onClick={()=>importPapers()}><Plus size={18}/>{importing?'正在导入…':'导入 PDF'}</button>
      <nav aria-label="文献分类"><div className="studio-nav-label">研究与学习</div><button aria-current={view==='research'?'page':undefined} className={`nav-item ${view==='research'?'active':''}`} onClick={()=>{setView('research');home();}}><Sparkles size={18}/><span>研究</span></button><button className={`nav-item ${view==='notes'?'active':''}`} aria-current={view==='notes'?'page':undefined} onClick={()=>{setView('notes');home();}}><StickyNote size={18}/><span>笔记</span></button><button className={`nav-item ${view==='study'?'active':''}`} aria-current={view==='study'?'page':undefined} onClick={()=>{setView('study');home();}}><BookMarked size={18}/><span>复习</span></button><div className="studio-nav-label studio-nav-library">文献</div>{[{id:'all',label:'全部文献',icon:Library,count:papers.length},{id:'favorite',label:'我的收藏',icon:Star,count:papers.filter(p=>p.favorite).length},{id:'recent',label:'最近阅读',icon:Clock3,count:undefined}].map(item=><button key={item.id} className={view==='library'&&filter===item.id?'nav-item active':'nav-item'} aria-current={view==='library'&&filter===item.id?'page':undefined} onClick={()=>{setView('library');setFilter(item.id);home();}}><item.icon size={18}/><span>{item.label}</span>{item.count!==undefined&&<small>{item.count}</small>}</button>)}</nav>
      <div className="sidebar-divider"/>
      <div className="sidebar-bottom"><div className="local-indicator"><span/>保存在这台电脑</div><button className="nav-item settings-nav" onClick={()=>setSettingsOpen(true)}><Settings2 size={18}/><span>模型设置</span></button><AppearanceButton {...appearance}/><button className="nav-item" onClick={()=>setConnectorOpen(true)}><Link2 size={18}/><span>浏览器采集</span></button><button className="nav-item" onClick={()=>setDeviceSyncOpen(true)}><RefreshCw size={18}/><span>手机同步</span></button><Updates notify={notify}/><small className="version">Congdu {appVersion||'—'} · 本地阅读工作台</small></div>
    </aside>}
    <main className="main-area" data-bars-hidden={autoBars&&barsHidden||undefined}>
      {!active?(view==='study'?<Study onOpenSource={openSource} notify={notify}/>:view==='research'?<Research jump={researchJump} onJumpHandled={()=>setResearchJump(null)} papers={papers} settings={settings} onSettings={()=>setSettingsOpen(true)} onOpenSource={openSource} notify={notify}/>:view==='notes'?<LibraryNotes papers={papers} query={noteSearch} onQuery={setNoteSearch} documentId={noteDocument} onDocument={setNoteDocument} onOpen={openLibraryNote} onChanged={()=>{void refresh().catch(e=>notify(errorText(e),true));}}/>:<>
        <header className="library-top"><div className="breadcrumb">我的工作台 <span>/</span> 文献库</div><ContinueReading papers={papers} resume={(paper,s)=>void openPaper(paper,undefined,s)}/><LibraryDisplay theme={appearance} grid={grid} change={changeView}/><div className="top-status"><span className="status-dot"/>{settings?.model?settings.model:'本地优先'}</div></header>
        <section className="library-content">
          <div className="library-heading studio-library-heading"><WorkspaceHero title={filter==='favorite'?'我的收藏':filter==='recent'?'最近阅读':'我的文献库'} description={papers.length?'在一个地方整理、精读和回顾科研文献。':'从导入第一篇论文开始，建立你的阅读空间。'} total={papers.length} favorites={papers.filter(p=>p.favorite).length} opened={papers.filter(p=>p.last_opened).length}/>
            <div className="study-header-actions studio-command-shelf"><span className="studio-command-label">文献工具</span><button className="button secondary" onClick={()=>showShelf(true)}>图表收藏</button>
            {shelf&&<FigureShelf papers={papers} close={()=>showShelf(false)} open={(id,page)=>{
              showShelf(false);setStudyJump(null);
              const paper=papers.find(p=>p.id===id);
              if(paper)void openPaper(paper,page,undefined,true);
            }}/>}<button className="button secondary" onClick={()=>void classify(papers,async()=>{await loadCollections();return refresh();})}>分区建议</button><button className="button secondary" onClick={()=>void learningTools(openSource)}>术语与复习</button><button className="button secondary" onClick={()=>void openZotero()} disabled={loadingZotero}>{loadingZotero?'正在扫描 Zotero…':'从 Zotero 导入'}</button><button className="button secondary" onClick={demo}><BookOpen size={17}/>打开阅读示例</button></div></div>
          <div className="library-controls"><div className="search-field"><Search size={18}/><input aria-label="搜索文献" value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索标题、作者、DOI 或标签"/>{search&&<button onClick={()=>setSearch('')} className="icon-button" aria-label="清除搜索"><X size={15}/></button>}<SmartFilter active={rule} apply={applyRule}/></div><div className="study-header-actions"><button className="button secondary small" onClick={()=>fullSearch((paper:Paper,page?:number)=>void openPaper(paper,page))}>全文搜索</button><button className="button secondary small" onClick={()=>catalogCheck(papers,refresh,(p:Paper,page?:number)=>void openPaper(p,page))}>查重补全</button><button className="button secondary small" onClick={()=>evidence((p:Paper,page:number,source:StudySource|null)=>void openSource(p.id,page,source??undefined),true)}>证据表</button><button className="button secondary small" onClick={()=>openBin(async()=>{await refresh();await loadCollections();})}>回收站</button><span className="document-count">{visible.length} 篇文献</span>{!paperSelection.selecting&&<button className="button secondary small" disabled={!visible.length} onClick={paperSelection.start}>批量分区</button>}</div></div>
          <LibraryFolders folders={collections} selected={collectionFilter} total={papers.length}
            onSelect={id=>{setCollectionFilter(id);paperSelection.cancel();}} onCreate={createCollection} onRemove={removeCollection}/>
          {paperSelection.selecting&&<BatchFolderBar folders={collections} ids={visibleIds} selectedCount={pickedIds.length}
            allSelected={visibleIds.length>0&&pickedIds.length===visibleIds.length} busy={batchBusy}
            onAll={value=>paperSelection.toggleVisible(visibleIds,value)} onCancel={paperSelection.cancel}
            onApply={id=>void addSelectedToCollection(id)}/>}
          {libraryState==='loading'?<div className="library-wait" role="status">正在读取本地文献库…<progress/></div>:libraryState==='error'?<div className="library-wait" role="alert">读取文献库失败<button className="button secondary" onClick={()=>{showLibrary('loading');void refresh().catch(e=>notify(errorText(e),true));}}>重新读取</button></div>:!visible.length?<div className="empty-library"><EmptyLibraryArt/><div className="studio-empty-copy"><h2>{search||rule?'没有找到匹配的文献':filter==='favorite'?'把值得重读的论文收藏在这里':collectionFilter!=='all'?'此分区暂无文献':'为下一次发现，留一张书桌'}</h2><p>{rule?'试试调整筛选条件，或清除筛选。':search?'试试其他关键词。':'将 PDF 拖到窗口，或点击导入，在原文旁翻译、记录。'}</p>{!search&&!rule&&<button className="button primary" onClick={()=>importPapers()}><Plus size={17}/>导入第一篇文献</button>}<button className="text-button" onClick={demo}>先看看阅读示例 <ArrowUpRight size={15}/></button></div></div>:<div ref={tableRef} data-virtual={virtual} className={`paper-table${grid?" paper-grid":""}${paperSelection.selecting?" is-selecting":""}`}><div className="table-heading">{paperSelection.selecting&&<span aria-hidden="true"/>}<span>文献</span><span>阅读进度</span><span>笔记</span><span/></div>{virtual&&spacer(first)}{visible.slice(startRow,endRow).map(p=><article className={`paper-row${paperSelection.picked.has(p.id)?" paper-picked":""}`} key={p.id}>{paperSelection.selecting&&<label className="paper-selection"><input type="checkbox" aria-label={`选择文献：${p.title}`} disabled={batchBusy} checked={paperSelection.picked.has(p.id)} onChange={event=>paperSelection.toggle(p.id,event.target.checked)}/></label>}<button className="paper-open" title={p.title} onClick={()=>openPaper(p)}><span className="document-cover"><FileText size={24}/><small>{p.source_type==='metadata'?'条目':p.source_type&&p.source_type!=='pdf'?'网页':'PDF'}</small></span><span><strong>{p.title}</strong><small>{p.pages?`${p.pages} 页`:p.source_type==='metadata'?'未附 PDF':'等待解析'}<span className="meta-separator"/>{new Date(p.created).toLocaleDateString('zh-CN')}{p.tags&&` · ${p.tags}`}</small></span></button><div className="paper-progress"><span>{p.pages?Math.round((p.page/p.pages)*100):0}%</span><div><i style={{width:(p.pages?p.page/p.pages*100:0)+'%'}}/></div></div><span className="note-count"><StickyNote size={15}/>{p.note_count||0}</span><div className="row-actions">{p.metadata&&p.metadata!=='{}'&&<button className="icon-button" aria-label={`采集信息：${p.title}`} onClick={()=>setCaptureInfo(p)}><FileText size={16}/></button>}<div className="collection-assign"><button type="button" className="icon-button" aria-label={`分区：${p.title}`} onClick={()=>setAssignFor(assignFor===p.id?null:p.id)}><FolderPlus size={16}/></button>{assignFor===p.id&&<div className="collection-pop" role="menu">{collections.length?collections.map(c=><label key={c.id} className="collection-option"><input type="checkbox" checked={!!p.collection_ids?.includes(c.id)} onChange={e=>toggleCollection(p.id,c.id,e.target.checked)}/>{c.parent_id?`${collections.find(parent=>parent.id===c.parent_id)?.name??""} / ${folderName(c,collections)}`:c.name}</label>):<p className="muted">还没有分区</p>}<button type="button" className="text-button" onClick={()=>setAssignFor(null)}>关闭</button></div>}</div><button className={`icon-button ${p.favorite?'starred':''}`} aria-label={p.favorite?'取消收藏':'收藏文献'} onClick={()=>favorite(p)}><Star size={17} fill={p.favorite?'currentColor':'none'}/></button><button className="icon-button subtle-danger" aria-label="移除文献" title="从聪读移除文献" disabled={batchBusy||removingPapers.has(p.id)} onClick={()=>void remove(p)}><Trash2 size={16}/></button></div></article>)}{virtual&&spacer(Math.ceil((visible.length-endRow)/columns))}</div>}
          <div className="library-footer"><ShieldCheck size={15}/><span>PDF、笔记与译文缓存保存在本地。使用模型时，文本只发送至你配置的服务。</span><ReadingLog open={openSource}/><LibraryCare/><button className="text-button" title="导出本地数据库、PDF、插图和网页附件，含回收站。文件未加密，不含账户和设置。" disabled={backingUp} onClick={backup}>{backingUp?"正在备份并校验…":"备份文献库"}</button><button className="text-button" disabled={backingUp} onClick={restoreLibrary}>恢复到新目录</button></div>
        </section>
      </>):active.source_type&&active.source_type!=='pdf'?<CaptureDetails paper={active} home={home} notify={notify}/>:(<>
        {autoBars&&barsHidden&&<button className="restore-bars" aria-label="显示阅读工具栏" onClick={()=>hideBars(false)}>⌄ 工具栏</button>}
        <header className="reader-top"><button className="icon-button" onClick={home} aria-label="返回文献库"><ChevronLeft size={20}/></button><div className="reader-title" title={`${active.title}${active.parser==='docling'?' · Docling 增强解析':' · 基础文字提取'}${busy?` · ${busy}`:''}`}><strong>{active.title}</strong></div><div className="segmented"><button className={mode==='pdf'?'active':''} onClick={()=>switchMode('pdf')}><Columns2 size={15}/>原版</button><button className={mode==='reflow'?'active':''} onClick={()=>switchMode('reflow')}><AlignLeft size={15}/>重排</button></div>

          <div className="reader-ink">
            <button type="button" className={`ink-toggle${inkOn?' on':''}`} aria-pressed={inkOn} aria-label="涂改标注" title="涂改标注：开启后可在页面上自由书写，滚轮与翻页照常可用" onClick={()=>setInkOn(value=>!value)}><Pencil size={13}/>涂改</button>
            {inkOn&&<div className="ink-tools" role="group" aria-label="涂改工具">
              {['#e0483d','#f0a020','#2f8f80','#2f6db0','#7a4fd0','#111827'].map(tone=><button key={tone} type="button" className={`ink-dot${inkColor===tone?' active':''}`} aria-label={`涂改颜色 ${tone}`} title={tone} style={{background:tone}} onClick={()=>setInkColor(tone)}/>)}
              <button type="button" className="text-button" aria-label="撤销涂改" title="撤销上一笔" onClick={undoInk}><Undo2 size={12}/></button>
              <button type="button" className="text-button" aria-label="清除本页涂改" title="清除本页涂改" onClick={clearInk}><Eraser size={12}/></button>
            </div>}
          </div>
          {mode==='reflow'&&<div className="reflow-inline">
            <label className="reflow-auto-toggle" title={prefetch?"可见段落与后 "+prefetch+" 段自动翻译":"仅翻译当前可见段落"}><input type="checkbox" aria-label={prefetch?"自动翻译可见段落及后 "+prefetch+" 段":"自动翻译可见段落"} checked={autoTranslate} onChange={e=>changeAutoTranslate(e.target.checked)}/>自动翻译</label>
            <label className="reflow-auto-toggle"><input type="checkbox" aria-label="重点高亮" checked={highlightOn} onChange={e=>toggleHighlight(e.target.checked)} disabled={highlightBusy}/>重点高亮</label>
            {highlightBusy&&<span className="highlight-busy"><LoaderCircle size={12} className="spin"/>分析中…</span>}
            {reflowTask?<button className="button secondary small" onClick={()=>{setAutoTranslate(false);if(reflowTask?.batch){currentPlan.current=null;void persistPlan(active.id,null);}stopReflow();notify('翻译已停止，已完成的译文已保留');}}>{reflowTask.batch?'停止全文翻译':'取消翻译'}</button>:<button className="button primary small" disabled={!!task||!!busy||settingsOpen||!blocks.length} onClick={()=>translateReflow()}><Languages size={14}/>全文翻译</button>}
            {reflowTask?.batch&&<progress aria-label="翻译进度" value={reflowTask.done} max={reflowTask.total}/>}
            <span className="reflow-status">{reflowTask?(reflowTask.automatic?'翻译中…':`${reflowTask.done} / ${reflowTask.total} 段`):`已译 ${reflowDone}/${reflowTotal}`}</span>
          </div>}
          <div className="page-controls"><button className="icon-button" disabled={page<=1} onClick={()=>goPage(page-1)} aria-label="上一页"><ChevronLeft size={17}/></button><PageNumber key={active.id} page={page} total={pdf?.numPages||active.pages||1} go={goPage}/><span>/ {pdf?.numPages||active.pages||'—'}</span><button className="icon-button" disabled={page>=(pdf?.numPages||1)} onClick={()=>goPage(page+1)} aria-label="下一页"><ChevronRight size={17}/></button></div><div className="zoom-controls"><button className="icon-button" onClick={()=>adjustZoom(-1)} aria-label="缩小"><Minus size={15}/></button><span>{Math.round(zoom*100)}%</span><button className="icon-button" onClick={()=>adjustZoom(1)} aria-label="放大"><Plus size={15}/></button></div><button className={`icon-button ${active.favorite?'starred':''}`} aria-label="收藏当前文献" onClick={()=>favorite(active)}><Star size={18} fill={active.favorite?'currentColor':'none'}/></button><FocusButton toggle={toggleFocus}/><MoreTools theme={appearance} reading={!busy&&!!blocks.length} importing={importing} chapter={()=>setChapterOpen(true)} importPdf={()=>void importPapers()}/><button className="icon-button" aria-label="模型设置" onClick={()=>setSettingsOpen(true)}><Settings2 size={18}/></button><button className="icon-button" onClick={()=>setRightOpen(!rightOpen)} aria-label={rightOpen?'收起工具栏':'展开工具栏'}>{rightOpen?<PanelLeftClose size={19}/>:<PanelLeftOpen size={19}/>}</button></header>
        {pdf&&!openingError&&<ReadingProgress key={'reading-progress:'+active.id} root={readingRef} mode={mode} total={pdf.numPages}/>}
        {immersive&&<FocusButton active toggle={toggleFocus}/>}
        {busy&&pdf&&<BusyLine text={busy}/>}
        {finding&&pdf&&<PaperFind key={active.id} pdf={pdf} mode={mode} language={languageView} area={readingRef} go={n=>{
          if(!searchStarted.current){rememberJump();searchStarted.current=true}
          void goPage(n,undefined,false)
        }} close={()=>find(false)}/>}
        <ReadingDesk mode={mode} zoom={zoom} resume={resume} tab={tab} controls={<>
          {(!!previous.current.length||!!following.current.length)&&<span className="jump-buttons">
            <button aria-label="返回阅读位置" title="返回阅读位置 · Alt + Shift + ←" disabled={!previous.current.length} onClick={()=>travel(false)}>↶</button>
            <button aria-label="前进阅读位置" title="前进阅读位置 · Alt + Shift + →" disabled={!following.current.length} onClick={()=>travel(true)}>↷</button>
          </span>}
          {mode==='reflow'&&<select aria-label="双语显示" title="双语可悬停对照，逐句对照按句序排列。未翻译处保留原文" value={languageView} onChange={e=>{
            if(!finding)positionPending.current=readCurrentPosition()??null;
            setLanguageView(e.target.value);
            try{localStorage.setItem('congdu.languageView',e.target.value)}catch{notify('仅本次生效')}
          }}>{['原文','双语','逐句对照','纯译文'].map(label=><option key={label}>{label}</option>)}</select>}
          <button disabled={!pdf} title="Ctrl + F" onClick={()=>find(v=>!v)}>文内查找</button>
          <button title="点击正文段落后打开；拖选文字也可使用浮层翻译" disabled={!selected||!quote.trim()} onClick={()=>setTranslationOpen(true)}>选段翻译</button>
          <button disabled={!!task||!!reflowTask&&!reflowTask.automatic} onClick={()=>{setTermsOpen(true);void learningTools(openSource,readingBlocks,{onTermsChanged:reloadCurrentTranslations,onClose:()=>setTermsOpen(false)});}}>本文术语</button>
          <TranslationUsage budget={autoBudget} prefetch={prefetch} change={changePrefetch} available={Object.values(translations).filter(Boolean).length} discarded={discarded} waiting={Math.max(0,(reflowTask?.total||0)-(reflowTask?.done||0)-(reflowTask?.blockIds.length||0))} working={reflowTask?.blockIds.length||0} reloading={reloadingCache}/>
          <ReadingLog key={'log'+active.id} docId={active.id} page={page} total={pdf?.numPages} locked={!!busy||!!task||!!reflowTask?.batch}
            open={(id,n)=>{find(false);if(id===active.id)void goPage(n);else void openSource(id,n);}}/>
          <ReaderControls key={active.id} page={page} total={pdf?.numPages||active.pages||1} blocks={readingBlocks} translations={translations}
          cut={cuts[active.id+'.'+page]} layout={value=>{
            const next={...cuts},key=active.id+'.'+page;
            if(value)next[key]=value;else delete next[key];
            setCuts(next);try{localStorage.setItem('congdu.columnCuts',JSON.stringify(next));}catch{notify('排版设置仅在本次会话生效',true);}
            if(mode==='pdf')switchMode('reflow',page);
          }}
          run={range=>void translateReflow(undefined,false,range)}
          disabled={!!task||!!busy||!!reflowTask||settingsOpen||!readingBlocks.length}
          active={!!reflowTask?.batch} paused={pausedPlan} count={reflowTask?.total||0} done={reflowTask?.done||0}
          discard={()=>{currentPlan.current=null;setPausedPlan(null);void persistPlan(active.id,null);}} pause={()=>{setPausedPlan(currentPlan.current);stopReflow();notify('已暂停，继续时会跳过已完成的段落');}}
          navigate={delta=>void goPage(page+delta)} toggle={()=>switchMode(mode==='pdf'?'reflow':'pdf')}
          zoom={adjustZoom} textStyle={textStyle} changeStyle={changeStyle}/></>} active={active} papers={papers} page={page} blocks={blocks} readingBlocks={readingBlocks} pdf={pdf} original={jumpOriginal} mention={jumpFigureMention} outlinePosition={outlinePosition} jumpOutline={jumpOutline} outlineVisibility={outlineVisibility} preserveFigureLayout={preserveFigureLayout} pauseFigureAuto={clearAutoQueue}
          tools={rightOpen} setTools={setRightOpen} translations={translations} home={home} choose={openPaper} disabled={!!busy||!!task||!!reflowTask?.batch}>
          <section className="reading-area" data-journal={textStyle.journal!==false||undefined} data-dots={textStyle.dots!==false||undefined} style={styleVars(textStyle)} data-focus-paragraph={textStyle.focus&&!finding&&!inkOn||undefined} data-width={textStyle.width||undefined} data-spacing={textStyle.spacing||undefined} data-font={textStyle.font==='默认'?undefined:textStyle.font} data-language={languageView} onMouseMove={mode==='reflow'&&languageView==='双语'?pairSentence:undefined} onMouseLeave={clearPair} ref={readingRef} onPointerDownCapture={recordPdfPointer} onScrollCapture={handleReadingScroll} onMouseUp={captureSelection} onContextMenu={openPickMenu}>
            {active.error&&<div className="parser-notice">{active.error}</div>}
            {openingError?<div className="library-wait" role="alert"><strong>无法打开文献</strong><span>{openingError}</span><button className="button secondary" onClick={()=>void openPaper(active)}>重试打开</button></div>:mode==='pdf'?(pdf?<PdfDocument questions={questions} onQuestion={openQuestion} docId={active.id} pdf={pdf} page={page} zoom={zoom} blocks={blocks} notes={notes} selected={selected?.id??null} highlightColors={manualColors} manualHighlights={Object.values(highlights).flat().filter(span=>span.type==='manual'&&(span.target??'source')==='source')} inkStrokes={inkStrokes.filter(stroke=>stroke.mode==='pdf')} inkActive={inkOn} inkColor={inkColor} inkWidth={inkWidth} onInkCommit={commitInk} onSelect={selectBlock}/>:<div className="reader-loading"><LoaderCircle size={26} className="spin"/><p>{busy||'正在准备阅读页面…'}</p></div>):<ReflowReader academic={textStyle.academic!==false} finding={finding} sentenceMode={!finding&&languageView==='逐句对照'} onWidth={width=>changeStyle({...textStyle,width})} questions={questions} onQuestion={openQuestion} docId={active.id} pdf={pdf} onOriginal={jumpOriginal} container={reflowRef} zoom={zoom} inkStrokes={inkStrokes.filter(stroke=>stroke.mode==='reflow')} inkActive={inkOn} inkColor={inkColor} inkWidth={inkWidth} onInkCommit={commitInk} blocks={displayedBlocks} preview={!readingBlocks.length&&previewBlocks.length>0} notes={notes} selected={selected?.id??null} translations={translations} errors={translationErrors} task={reflowTask} disabled={!!task||!!busy||settingsOpen||termsOpen||reloadingCache} busy={busy} settings={settings} autoTranslate={autoTranslate} budgetPaused={autoBudget.exhausted} prefetch={prefetch} onAutoQueueClear={clearAutoQueue} onAutoChange={changeAutoTranslate} highlights={highlights} highlightOn={highlightOn} highlightBusy={highlightBusy} onHighlightChange={toggleHighlight} onSelect={b=>{if(b.id.startsWith('preview:'))return;selectBlock(b);if(page!==b.page){setPage(b.page);api('update',active.id,{page:b.page});}}} onEdit={b=>{const docId=active.id;void editTranslation(docId,b,translations[b.id],(text:string)=>{
                if(activeRef.current!==docId)return;
                translationEpoch.current++;
                setTranslations(old=>({...old,[b.id]:text}));
                if(selected?.id===b.id&&quote===b.text)setTranslation(text);
              });}} onTranslate={translateReflow} onStop={()=>{setAutoTranslate(false);if(reflowTask?.batch){currentPlan.current=null;void persistPlan(active.id,null);}stopReflow();notify('翻译已停止，已完成的译文已保留');}} onUsage={()=>api('authUsage')}/>}
            {binding&&<div className="reading-bind-banner" role="status">在重排{binding.target==='translation'?'译文':'正文'}中圈选位置，再点「绑定到此处」。<button className="text-button" onClick={()=>setBinding(null)}>取消绑定</button></div>}
            {pdf&&pdf.numPages>1&&!openingError&&<ReadingRail key={active.id} docId={active.id} pdf={pdf} blocks={displayedBlocks} page={page} notes={notes}
              jump={n=>{find(false);void goPage(n)}}/>}
            <footer className="reader-bottom">{draftStatus&&<span className="draft-status" role="status">{draftStatus}</span>}<span><span className="status-dot"/>{blocks.length} 个内容块 · {notes.length} 条笔记</span><button className="text-button" disabled={!!busy||active.parser==='pending'} onClick={openCorrection}><Pencil size={14}/>{correction?'继续纠错':'纠正本页'}</button><button className="text-button" disabled={!!busy} onClick={()=>setReviewOpen(true)}>标记核对{reviewItems.length>0&&<strong className="review-count">{reviewItems.length}</strong>}</button><button className="text-button" disabled={!!busy||!!correction} onClick={enhance}><ScanText size={14}/>{parserReady?'增强解析':'配置增强解析'}</button>{active.parser!=='pending'&&<button className="text-button" disabled={!!busy||!!correction} onClick={reparse}><RefreshCw size={14}/>重新解析</button>}</footer>
          </section>
          <aside className={`tools-panel${rightOpen?'':' collapsed'}`} style={rightOpen?{width:toolsWidth}:undefined} id="reader-tools-panel" aria-label="阅读工具">{rightOpen&&<div className="tools-resizer" role="separator" aria-orientation="vertical" aria-label="调整工具栏宽度" title="拖动调整宽度，双击恢复默认" onPointerDown={startResize} onDoubleClick={()=>{setToolsWidth(340);try{localStorage.setItem('congdu.toolsWidth','340');}catch{}}}/>}<div className="tools-panel-heading"><div className="tool-tabs">{[{id:'chat',label:'AI 问答',icon:MessageSquare},{id:'notes',label:'笔记',icon:StickyNote}].map(t=><button className={tab===t.id?'active':''} aria-pressed={tab===t.id} key={t.id} onClick={()=>{setTab(t.id as Tab);setRightOpen(true);}}><t.icon size={16}/><span>{t.label}</span>{t.id==='notes'&&notes.length>0&&<small>{notes.length}</small>}</button>)}</div><button className="icon-button tools-panel-toggle" onClick={()=>setRightOpen(open=>!open)} aria-label={rightOpen?'收起左侧边栏':'展开左侧边栏'} title={rightOpen?'收起左侧边栏':'展开左侧边栏'} aria-expanded={rightOpen} aria-controls="reader-tools-panel">{rightOpen?<PanelLeftClose size={18}/>:<PanelLeftOpen size={18}/>}</button></div>
            {tab==='notes'?<div className="tool-content notes-tool"><div className="notes-toolbar"><h3>阅读笔记 <span>{notes.length}</span></h3><button className="icon-button" aria-label="导出笔记" onClick={async()=>{try{if(await api('exportNotes',active.id))notify('Markdown 笔记已导出');}catch(e){notify(errorText(e),true);}}}><Download size={17}/></button></div><div className="note-composer">{noteSource.quote&&<div className="note-quote-preview"><span>第 {noteSource.page} 页</span><p>{noteSource.quote}</p><button className="icon-button" aria-label="清除选中文本" onClick={()=>{setNoteAnchor(noteText?{block:null,quote:'',page:noteSource.page}:null);setQuote('');setSelected(null);}}><X size={13}/></button></div>}{noteAnchor&&quote&&(quote!==noteAnchor.quote||selected?.id!==noteAnchor.block?.id)&&<button className="text-button" onClick={()=>setNoteAnchor({block:selected,quote,page:selected?.page??page})}>改用当前选文</button>}<textarea aria-label="笔记内容" placeholder="记录你的理解、疑问或下一步想法…" value={noteText} onChange={e=>{setNoteAnchor(e.target.value?noteSource:null);setNoteText(e.target.value)}}/><div><span>保存在第 {noteSource.page} 页</span><button className="button primary small" disabled={!noteSource.quote.trim()&&!noteText.trim()} onClick={saveNote}><Plus size={14}/>保存笔记</button></div></div>{notes.length?<div className="notes-list">{notes.map(n=><article className="note-card" key={n.id}><header><span className={noteTurnId(n)?'note-kind qa':'note-kind'}>{n.answer_turn_id?'问答摘录':noteTurnId(n)?'问答要点':'阅读笔记'}</span><button className="page-link" onClick={()=>jumpCitation(n.block_id??'',n.page)}>第 {n.page} 页 <ArrowUpRight size={12}/></button><button className="icon-button subtle-danger" aria-label="删除笔记" onClick={async()=>{try{await api('deleteNote',n.id);setNotes(await api('notes',active.id));await refresh();}catch(e){notify(errorText(e),true);}}}><Trash2 size={14}/></button></header>{n.quote&&<blockquote>{n.quote}</blockquote>}{n.content&&<p>{n.content}</p>}{chat.some(turn=>turn.id===noteTurnId(n))&&<button className="text-button" onClick={()=>openQuestion(noteTurnId(n)!)}>查看问答 <ArrowUpRight size={12}/></button>}<time>{new Date(n.created).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></article>)}</div>:<div className="empty-tool compact"><StickyNote size={26}/><h3>把阅读变成自己的积累</h3><p>选中原文保存摘录，也可以直接写下想法。</p></div>}</div>:
            <div className="tool-content chat-tool"><div className="assistant-chat-scroll">{!chat.length&&!task&&<div className="chat-intro"><span className="assistant-icon"><Sparkles size={22}/></span><h3>AI 阅读助手</h3><p>从当前论文出发，精读论证、方法与证据。也可手动输入其他问题。</p></div>}{!chat.length&&!task&&<QuestionPresets onChoose={prepareQuestion}/>}{task?.type==='chat'&&<div className="chat-pending"><LoaderCircle size={18} className="spin"/>正在生成回答…<button className="text-button" onClick={()=>api('cancel',task.id)}>取消</button></div>}{chat.map(turn=><div className={`reader-chat-turn${questionFocus?.id===turn.id?' qa-focused':''}`} key={turn.id} data-qa-turn={turn.id} tabIndex={-1}>
              <p className="reader-chat-question">{turn.question}</p>
              <div className="answer"><div className="reader-answer-text" data-answer-turn={turn.id} onMouseUp={captureSelection}>
                <AnswerBody text={turn.answer} sources={turn.citations} onSource={c=>{
                  if(c.block_id){if(c.doc_id&&c.doc_id!==active.id)void openSource(c.doc_id,c.page);else jumpCitation(c.block_id,c.page);}
                  else if(c.url)api('literatureOpen',c.url).catch(e=>notify(errorText(e),true));
                }}/>
              </div>
              {turn.citations.length>0&&<details className="reader-answer-sources"><summary>{turn.citations.length} 条来源</summary>
                {turn.citations.map(c=><button className="citation" key={c.id} onClick={()=>{
                  if(c.block_id){if(c.doc_id&&c.doc_id!==active.id)void openSource(c.doc_id,c.page);else jumpCitation(c.block_id,c.page);}
                  else if(c.url)api('literatureOpen',c.url).catch(e=>notify(errorText(e),true));
                }}><span>[{c.id}] {c.title||(c.page?'第 '+c.page+' 页':'文献')}</span><p>{c.text?.slice(0,150)}</p></button>)}
              </details>}
              <p className="retrieval-note">{turn.method}</p></div>
            </div>)}{settings?.provider==='chatgpt'&&<div className="plan-usage-banner"><span>使用 ChatGPT 套餐</span><button className="text-button" onClick={()=>api('authUsage')}>管理用量 <ArrowUpRight size={11}/></button></div>}{answerExcerpt&&<div className="reader-chat-excerpt"><span>引用回答</span><p>{answerExcerpt}</p><button className="icon-button" aria-label="移除引用回答" onClick={()=>setAnswerExcerpt('')}><X size={13}/></button></div>}{questionAnchor&&<div className="reader-chat-excerpt"><span>引用第 {questionAnchor.page} 页</span><button className="icon-button" aria-label="移除原文关联" onClick={()=>setQuestionAnchor(null)}><X size={13}/></button></div>}{readingAskError&&<p className="research-error" role="alert">{readingAskError}</p>}</div><label className="reading-search-scope" title="默认允许；发送后按问题需要检索文献。取消勾选后，此次问题不发起新的在线文献检索。"><input type="checkbox" checked={readingOnline} onChange={e=>setReadingSearchChoice(e.target.checked?'default':'disabled')} disabled={!!task}/>允许联网检索文献</label><form className="question-composer" onSubmit={e=>{e.preventDefault();ask();}}><textarea aria-label="文献问题" placeholder="输入问题，或继续追问…" value={question} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask();}}}/><button type="submit" aria-label="发送问题" disabled={!question.trim()||!!task}><ArrowUp size={19}/></button></form><p className="chat-disclaimer">AI 可能出错，重要事实请核对来源。</p></div>}
          </aside>
        </ReadingDesk>
      </>)}
    </main>
    {captureInfo&&<div className="image-text-backdrop"><div className="capture-dialog" role="dialog" aria-modal="true" aria-label="采集文献信息"><CaptureDetails paper={captureInfo} home={()=>setCaptureInfo(null)} notify={notify}/></div></div>}
    {deviceSyncOpen&&<DeviceSyncDialog close={()=>setDeviceSyncOpen(false)}/>}
    {connectorOpen&&<ConnectorDialog close={()=>setConnectorOpen(false)}/>}
    {translationOpen&&active&&<SelectedTranslationDialog selected={selected} quote={quote} translation={translation} status={translationStatus} busy={task?.type==='translate'} disabled={!selected||!!task||!!reflowTask||reloadingCache} target={settings?.target||'简体中文'} model={settings?.translationModel||settings?.model} chatgpt={settings?.provider==='chatgpt'} onTranslate={()=>void translate()} onCancel={()=>{if(task?.type==='translate')void api('cancel',task.id)}} onClose={()=>setTranslationOpen(false)} onSettings={()=>{setTranslationOpen(false);setSettingsOpen(true)}} onNote={()=>{setTranslationOpen(false);setRightOpen(true);setTab('notes')}} onUsage={()=>void api('authUsage')}/> }
     {settingsOpen&&<SettingsDialog close={()=>{setSettingsOpen(false);}} notify={notify} onSaved={s=>{if(requestRef.current)api('cancel',requestRef.current);requestRef.current=null;setTask(null);setSettings(s);reloadCurrentTranslations();}}/>}
    {toast&&<div className={`toast ${toast.error?'error':''}`} role="status">{toast.error?<X size={17}/>:<Check size={17}/>}<span>{toast.message}</span>{toast.error&&/用量已达上限|无法使用 ChatGPT 套餐额度/.test(toast.message)&&<button className="button primary small" onClick={()=>api('authUsage')}>管理用量</button>}<button className="icon-button" onClick={()=>setToast(null)} aria-label="关闭提示"><X size={14}/></button></div>}
    {correction&&<ReadingToolsDialog key={correction.page} correction={correction} hidden={!correctionVisible} onClose={()=>setCorrection(null)} onSave={saveCorrection} onSource={block=>{setCorrectionVisible(false);jumpOriginal(block);}}/>}
    {reviewOpen&&<ReadingToolsDialog items={reviewItems} onClose={()=>setReviewOpen(false)} onBind={item=>{setReviewOpen(false);setBinding(item);switchMode('reflow',item.page);}}/>}
    {zoteroDraft&&<ZoteroImport draft={zoteroDraft} onClose={()=>setZoteroDraft(null)} onImported={async(added,duplicates)=>{
      await refresh();await loadCollections();notify(`已新增 ${added} 篇，复用 ${duplicates} 篇已入库文献`);
    }}/>}
    {chapterOpen&&active&&<StudyChapter docId={active.id} page={page} onClose={()=>setChapterOpen(false)} notify={notify}/>}
    {studyDraft&&<StudyCardEditor title="知识点卡片" term={studyDraft.selection.term} context={studyDraft.context} front={studyDraft.front} back={studyDraft.back}
      loading={studyDraft.loading} busy={studySaving} error={studyDraft.error} onClose={closeStudyDraft} onSave={()=>void saveStudyDraft()}
      onChange={(front,back)=>setStudyDraft(draft=>draft&&{...draft,front,back})} onRetry={()=>void generateStudyCard(studyDraft.selection)}/>}
    <SelectionLayer onBind={binding&&mode==='reflow'&&pick?.segments?.length===1&&pick.segments[0].block_id?()=>void bindSelection():undefined} pick={pick} menu={pickMenu} translation={pickTranslation} translating={pickBusy} onTranslate={()=>void translatePick()} onCopy={copyPick} onHighlight={highlightPick} onAsk={pick?.conversationId?undefined:askPick} onNote={()=>void notePick()} onVocab={()=>void vocabPick()}
      onStudyWord={studySelection()?()=>void addStudyWord():undefined} onStudyConcept={studySelection()?()=>{const source=studySelection();if(source)void generateStudyCard(source);}:undefined}
      onClose={()=>{setPick(null);setPickMenu(null);}}/>
  </div>;
}
