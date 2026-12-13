const {contextBridge,ipcRenderer,webUtils}=require('electron');
const invoke=(channel)=>(...args)=>ipcRenderer.invoke(channel,...args);
contextBridge.exposeInMainWorld('paperdesk',{
  learningRead:invoke('learning:read'),learningWrite:invoke('learning:write'),
  draftRead:invoke('draft:read'),draftPut:invoke('draft:put'),draftClear:invoke('draft:clear'),
  evidenceAI:invoke('evidence:ai'),evidenceRead:invoke('evidence:read'),evidenceWrite:invoke('evidence:write'),evidenceExport:invoke('evidence:export'),
  exportAnnotations:invoke('reading:export'),readingLog:invoke('reading:log'),recordPage:invoke('reading:record'),allNotes:invoke('notes:list-all'),saveAnswerExcerpt:invoke('notes:save-answer-excerpt'),
  updatesStatus:invoke('updates:status'),updatesCheck:invoke('updates:check'),updatesDownload:invoke('updates:download'),updatesApply:invoke('updates:apply'),
  updatesAutoDownload:invoke('updates:auto-download'),
  onUpdatesChanged:callback=>{const listener=(_event,status)=>callback(status);ipcRenderer.on('updates:changed',listener);return ()=>ipcRenderer.removeListener('updates:changed',listener);},
  studyList:invoke('study:list'),studyAddWord:invoke('study:add-word'),studySuggest:invoke('study:suggest'),
  studyEnrichWord:invoke('study:enrich-word'),
  studyWordSource:invoke('study:word-source'),
  studySourceAnchor:invoke('study:source-anchor'),
  studyChapters:invoke('study:chapters'),studySuggestChapter:invoke('study:suggest-chapter'),studySaveChapter:invoke('study:save-chapter'),
  studySpeak:invoke('study:speak'),
  studyOpenImport:invoke('study:open-import'),studySaveImport:invoke('study:save-import'),
  onStudyChanged:callback=>{const listener=()=>callback();ipcRenderer.on('study:changed',listener);return ()=>ipcRenderer.removeListener('study:changed',listener);},
  studyAddConcept:invoke('study:add-concept'),studyEdit:invoke('study:edit'),studyPreview:invoke('study:preview'),studyGrade:invoke('study:grade'),
  readingHistory:invoke('models:reading-history'),
  literatureSave:invoke('literature:save'),
  onLiteratureProgress:callback=>{const listener=(_event,update)=>callback(update);ipcRenderer.on('literature:progress',listener);return ()=>ipcRenderer.removeListener('literature:progress',listener);},
  deviceSyncStatus:invoke('device-sync:status'),deviceSyncStart:invoke('device-sync:start'),deviceSyncStop:invoke('device-sync:stop'),deviceSyncRotate:invoke('device-sync:rotate'),deviceSyncPairing:invoke('device-sync:pairing'),deviceSyncCopyCode:invoke('device-sync:copy-code'),
  onDeviceSyncChanged:callback=>{const listener=()=>callback();ipcRenderer.on('device-sync:changed',listener);return ()=>ipcRenderer.removeListener('device-sync:changed',listener);},
  alignHighlights:invoke('highlights:align-translation'),
  connectorStatus:invoke('connector:status'),connectorPairing:invoke('connector:pairing'),connectorRevoke:invoke('connector:revoke'),captureDetails:invoke('capture:details'),captureFetchPdf:invoke('capture:fetchPdf'),captureOpen:invoke('capture:open'),captureDownload:invoke('capture:download'),
  onConnectorChanged:callback=>{const listener=()=>callback();ipcRenderer.on('connector:changed',listener);return ()=>ipcRenderer.removeListener('connector:changed',listener);},
  termReview:invoke('library:termReview'),citationLinks:invoke('library:links'),catalogPreview:invoke('library:preview'),catalogApply:invoke('library:apply'),openCopy:invoke('library:openCopy'),restoreCopy:invoke('library:restoreCopy'),revision:invoke('models:revision'),backupLibrary:invoke('library:backup'),list:invoke('library:list'),enrich:invoke('library:enrich'),searchBatch:invoke('library:searchBatch'),searchBlocks:invoke('library:searchBlocks'),importFiles:invoke('library:import'),openDemo:invoke('library:demo'),
  zoteroOpen:invoke('zotero:open'),zoteroSave:invoke('zotero:save'),
  importDroppedFiles:files=>{
    try{
      if(!Array.isArray(files)||!files.length||files.length>100)throw new Error('请一次拖入 1–100 个 PDF 文件。');
      const paths=files.map(file=>webUtils.getPathForFile(file));
      if(paths.some(file=>!file))throw new Error('无法读取拖入文件的位置，请从文件资源管理器拖入本地 PDF。');
      return ipcRenderer.invoke('library:import-paths',paths);
    }catch(error){return Promise.resolve({ok:false,error:error.message});}
  },
  correctionPage:invoke('library:correction-page'),savePageCorrection:invoke('library:save-page-correction'),rebindAnnotation:invoke('library:rebind-annotation'),
  readLayoutText:invoke('layout:read-text'),saveLayoutText:invoke('layout:save-text'),
  readLayoutPages:invoke('layout:read'),saveLayoutPage:invoke('layout:save'),startLayoutJob:invoke('layout:begin'),layoutResuming:invoke('layout:resuming'),finishLayoutJob:invoke('layout:finish'),
  readPdf:invoke('library:pdf'),blocks:invoke('library:blocks'),saveBlocks:invoke('library:save-blocks'),
  recognizeImage:invoke('images:recognize'),
  saveFigure:invoke('library:figure-save'),figure:invoke('library:figure'),
  update:invoke('library:update'),remove:invoke('library:remove'),trashList:invoke('library:trashList'),restore:invoke('library:restore'),purge:invoke('library:purge'),notes:invoke('notes:list'),saveNote:invoke('notes:save'),deleteNote:invoke('notes:delete'),exportNotes:invoke('notes:export'),
  settings:invoke('models:settings'),saveSettings:invoke('models:save-settings'),models:invoke('models:list'),
  translate:invoke('models:translate'),analyze:invoke('models:analyze'),highlights:invoke('library:highlights'),addHighlight:invoke('highlights:add'),inkGet:invoke('ink:get'),collectionsList:invoke('collections:list'),createCollection:invoke('collections:add'),renameCollection:invoke('collections:rename'),removeCollection:invoke('collections:remove'),setCollection:invoke('collections:set'),addToCollection:invoke('collections:batch-add'),inkSave:invoke('ink:save'),removeHighlight:invoke('highlights:remove'),vocabList:invoke('vocab:list'),vocabAdd:invoke('vocab:add'),vocabRemove:invoke('vocab:remove'),researchSearch:invoke('research:search'),researchAsk:invoke('research:ask'),researchResume:invoke('research:resume'),cachedTranslations:invoke('models:cached-translations'),ask:invoke('models:ask'),cancel:invoke('models:cancel'),
  doclingStatus:invoke('parser:status'),enhance:invoke('parser:enhance'),confirmReparse:invoke('parser:reparse-confirm'),
  authStatus:invoke('auth:status'),authLogin:invoke('auth:login'),authCancel:invoke('auth:cancel'),authLogout:invoke('auth:logout'),authUsage:invoke('auth:usage'),
  authAcknowledge:invoke('auth:acknowledge'),
  researchConversations:invoke('research:conversations'),researchCreate:invoke('research:create'),researchConversation:invoke('research:conversation'),researchJobs:invoke('research:jobs'),researchExport:invoke('research:export'),
  jcrStatus:invoke('jcr:status'),jcrPreview:invoke('jcr:preview'),jcrCommit:invoke('jcr:commit'),jcrYear:invoke('jcr:year'),jcrRemove:invoke('jcr:remove'),
  literatureSites:invoke('literature:sites'),literatureSearch:invoke('literature:search'),literatureCancel:invoke('literature:cancel'),literatureOpenSite:invoke('literature:open-site'),literatureOpen:invoke('literature:open'),
  obsidianStatus:invoke('obsidian:status'),obsidianSettings:invoke('obsidian:settings'),obsidianSaveSettings:invoke('obsidian:save-settings'),obsidianPickVault:invoke('obsidian:pick-vault'),obsidianEnsure:invoke('obsidian:ensure'),obsidianSync:invoke('obsidian:sync'),
  appVersion:invoke('app:version'),
  agentRun:invoke('agent:run'),agentCancel:invoke('agent:cancel'),agentChanges:invoke('agent:changes'),agentApply:invoke('agent:apply'),agentDiscard:invoke('agent:discard'),
  onCongduOpen:callback=>{const listener=(_event,target)=>callback(target);ipcRenderer.on('congdu:open',listener);return ()=>ipcRenderer.removeListener('congdu:open',listener);},
});
