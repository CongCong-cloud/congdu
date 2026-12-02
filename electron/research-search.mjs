import {exactDoi} from './literature.mjs';

export function researchToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
const findRequest=text=>/(检索|查找|查阅|搜[索寻]|帮.{0,4}找|找.{0,60}(文献|论文|文章)|(?:推荐|列出|提供|给我).{0,30}(论文|文献|篇)|文献.{0,6}(推荐|查找)|(?:search|find|retrieve).{0,30}(paper|literature|stud))/i.test(text)&&!/(如何|怎样|怎么).{0,8}(检索|查找)|检索式|检索策略/.test(text);
export const limitsSearchToLocal=question=>/(?:不要|无需|不必|禁止|不用|不|别)\s*(?:进行|使用)?\s*(?:联网|在线检索)|(?:只|仅).{0,8}(本地|文献库)|在.{0,4}本地文献库/.test(question);
export function needsLiteratureSearch(question,recent){
  if(limitsSearchToLocal(question))return false;
  if(exactDoi(question)||findRequest(question))return true;
  const continuation=/(继续查|继续找|继续搜|再查|再找|再搜|下一批|下一页|更多文献|扩大|缩小|筛选|[0-9]+\s*篇|\bIF\s*[≥><=]|影响因子|近[一两二三0-9]+年)/i.test(question);
  return continuation&&recent.some(t=>t.search?.query||findRequest(t.question));
}
export async function planLiteratureSearch(client,question,recent,requestId,today=researchToday()){
  const doi=exactDoi(question);
  if(doi)return {query:doi,limit:1,fromDate:'',toDate:'',minImpactFactor:null,continuing:false,next:{crossrefOffset:0,europePmcCursor:'*'}};
  const previous=[...recent].reverse().find(t=>t.search?.query)?.search;
  if(previous&&/^(继续查|继续找|继续搜|下一批|下一页|再查|再找|再搜)[吧啊呀。！!\s]*$/.test(question.trim()))return {...previous,continuing:true,warnings:[],count:0};
  const userContext=[...recent.map(t=>t.question),question].join('\n');
  const prior=previous?JSON.stringify({query:previous.query,limit:previous.limit,fromDate:previous.fromDate,toDate:previous.toDate,minImpactFactor:previous.minImpactFactor}):'无';
  const raw=await client.completion([{role:'system',content:`你是文献检索词转换器。今天是 ${today}，时区 Asia/Hong_Kong。把最新要求结合已有检索条件、此前用户问题，转换为适合 PubMed、Europe PMC、Crossref、arXiv、Semantic Scholar 和 OpenAlex 的英文主题关键词。只输出 JSON：{"query":"英文主题关键词，不要把篇数、影响因子或日期混进关键词","limit":20,"fromDate":"YYYY-MM-DD或空串","toDate":"YYYY-MM-DD或空串","minImpactFactor":null}。limit 为用户最新要求的篇数，最大50，默认20。近一年以今天向前一年计算。保留物种、疾病、药物、机制等主题；query不得为空，不要回答研究问题，不编造文献。影响因子只记录条件，不表示可以从接口取得。`},{role:'user',content:`已有检索主题与条件：${prior}\n\n用户请求（按时间顺序）：\n${userContext}`}],requestId,'qa');
  let parsed;try{const start=raw.indexOf('{'),end=raw.lastIndexOf('}');parsed=JSON.parse(raw.slice(start,end+1));}catch{throw new Error('模型未生成有效的检索词，请将课题或关键词写得更具体后重试。');}
  if(typeof parsed.query!=='string'||!parsed.query.trim()||parsed.query.length>700)throw new Error('未识别到具体检索主题，请补充课题或关键词。');
  const counts=[...userContext.matchAll(/(\d{1,3})\s*篇/g)];const requested=counts.length?Number(counts.at(-1)[1]):Number(parsed.limit)||20;
  let fromDate=String(parsed.fromDate??''),toDate=String(parsed.toDate??'');
  const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'));
  if(!validDate(fromDate))fromDate='';if(!validDate(toDate))toDate='';if(toDate>today)toDate=today;
  const timeQuestion=[...recent.map(t=>t.question),question].reverse().find(q=>/(?:近|最近|过去)(?:一|二|两|三|\d+)年|(?:last|past).{0,12}year|20\d\d(?:[-/年]|\b)/i.test(q))??'';
  const relative=/(?:近|最近|过去)(一|二|两|三|\d+)年/i.exec(timeQuestion);
  const years=relative?({一:1,二:2,两:2,三:3}[relative[1]]??Number(relative[1])):/last\s+(?:one\s+)?year|past\s+year/i.test(timeQuestion)?1:0;
  if(years>0&&years<=10){toDate=today;const start=new Date(today+'T00:00:00Z');start.setUTCFullYear(start.getUTCFullYear()-years);fromDate=start.toISOString().slice(0,10);}
  if(fromDate&&toDate&&fromDate>toDate)throw new Error('检索日期范围不正确，请重新指定时间。');
  const impacts=[...userContext.matchAll(/(?:\bIF|影响因子)\s*(?:≥|>=|>|大于等于|不少于|至少)\s*(\d+(?:\.\d+)?)/gi)];
  const impact=impacts.length?Number(impacts.at(-1)[1]):Number(parsed.minImpactFactor)||null;
  return {query:parsed.query.trim(),limit:Math.min(50,Math.max(1,requested)),fromDate,toDate,minImpactFactor:impact&&impact>0&&impact<1000?impact:null,continuing:false,next:{crossrefOffset:0,europePmcCursor:'*'}};
}
