/** UI presets never send or change the user’s current search permission. */
export function normalizeAssistantTab(value){return value==='notes'?'notes':'chat';}
const fromPaper='以当前论文已提供的原文片段为依据；请引用本轮可核查来源编号，结论先行，仅在影响判断的地方注明待核对的证据，不补造数据。';
export const questionPresets=[
  {id:'summary',title:'总结论文',detail:'科学问题 · 主要发现 · 局限',prompt:'请总结这篇论文的核心科学问题、研究设计、主要发现、贡献及关键局限。'+fromPaper},
  {id:'outline',title:'梳理论文大纲',detail:'章节关系 · 论证脉络',prompt:'请梳理这篇论文的章节大纲和论证脉络：每部分问题、结论、与下一部分的关系。'+fromPaper},
  {id:'guide',title:'生成学习指南',detail:'重点术语 · 精读顺序',prompt:'请为研究生生成这篇论文的学习指南，包括先备知识、核心术语（中英对照）、推荐精读顺序、图表阅读问题和自测题。'+fromPaper},
  {id:'faq',title:'常见问题解答',detail:'理解方法 · 澄清概念',prompt:'请根据这篇论文列出最值得理解的常见问题及答案，包括概念、为何选择这些方法、如何判读结果。'+fromPaper},
  {id:'evidence',title:'拆解证据链与关键对照',detail:'假说 · 实验 · 支撑强度',prompt:'请把这篇论文的关键结论拆成竞争假说、实验干预、检测指标、关键对照、结果和支持强度；指出替代解释及最需要补充的证据。'+fromPaper},
  {id:'timeline',title:'梳理主题发展时间线',detail:'从本文已有背景出发',prompt:'请仅根据这篇论文已经提供的背景及参考文献信息，梳理研究主题的发展时间线，列出可核实年份、贡献及出处；时间或出处缺失时列为待检索，不发起在线检索。'+fromPaper},
  {id:'review',title:'检索提纲与综述框架',detail:'围绕100+篇筛选规划 · 不代替检索',prompt:'以这篇论文的主题为起点，为后续筛选100篇以上核心文献设计可复现的检索策略（数据库、检索式、时间范围、纳排标准、去重和分组）与综述提纲。此轮仅制定方案，不启动联网检索，不声称已获得或阅读100篇文献，不编造参考文献。'+fromPaper}
];

/**
 * An unsubmitted draft has an explicit offline override or the default
 * (online literature search permitted). Versions 1.6.0/1 forced preset
 * drafts offline and saved only a boolean; that value alone cannot prove
 * the user opted out. Recognize the unchanged leading preset text across
 * prompt revisions. Preserve other active legacy offline drafts rather
 * than unexpectedly enabling search in a manually composed question.
 */
export function restoreReadingSearchChoice(draft){
 if(draft?.onlineChoice==='disabled')return 'disabled';
 if(draft?.onlineChoice==='default')return 'default';
 if(draft?.online!==false)return 'default';
 const question=String(draft?.question||'').trim();
 if(!question&&!draft?.questionAnchor&&!draft?.answerExcerpt)return 'default';
 const presetLike=questionPresets.some(p=>question.startsWith(p.prompt.split(fromPaper)[0]));
 return presetLike?'default':'disabled';
}

/** Each PDF page contributes equal weight, using the current page's visible
 * vertical fraction, independent of translation/cache status. */
export function readingPercent(page,total,within,{atStart=false,atEnd=false}={}){
 if(!Number.isInteger(total)||total<1||!Number.isFinite(page)||!Number.isFinite(within))return null;
 if(atEnd)return 100;
 if(atStart)return 0;
 const n=Math.min(total,Math.max(1,Math.trunc(page)));
 const f=Math.max(0,Math.min(1,within));
 return Math.min(99,Math.max(1,Math.round(100*(n-1+f)/total)));
}
