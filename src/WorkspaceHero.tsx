import {BookOpen,Clock3,Library,Star} from 'lucide-react';
type HeroProps={title:string;description:string;total:number;favorites:number;opened:number};

/** A local, decorative drawing of paper, light and orbital paths. No assets,
 * shaders, third-party effects, network or fake data. */
function ReadingSpectrum(){
  return <svg className="studio-spectrum" viewBox="0 0 580 232" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeWidth="1">
      <ellipse cx="352" cy="121" rx="214" ry="81" transform="rotate(-12 352 121)" opacity=".38"/>
      <ellipse cx="352" cy="121" rx="200" ry="66" transform="rotate(18 352 121)" opacity=".24"/>
      <path className="studio-orbit-line" d="M62 197C188 213 282 21 489 32S585 137 506 207" strokeDasharray="3 6" opacity=".52"/>
      <circle cx="195" cy="57" r="29" opacity=".12"/><circle cx="195" cy="57" r="20" opacity=".18"/>
      <circle cx="195" cy="57" r="10" opacity=".24"/>
      <path d="M463 10v44m-22-22h44M123 154v30m-15-15h30" opacity=".28"/>
    </g>
    <g className="studio-orbit-doc" transform="translate(325 39) rotate(-13 63 77)">
      <rect x="14" y="12" width="115" height="149" rx="12" fill="currentColor" fillOpacity=".045" stroke="currentColor" strokeOpacity=".28"/>
      <rect x="0" y="0" width="115" height="149" rx="12" fill="#101d35" fillOpacity=".58" stroke="currentColor" strokeOpacity=".72"/>
      <path d="M19 24h51M19 37h71M19 49h56M19 123h76M19 134h44" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity=".5"/>
      <path d="M20 64v44h74M24 97l17-19 11 7 15-18 22 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" opacity=".78"/>
      <g fill="currentColor"><circle cx="41" cy="78" r="3"/><circle cx="67" cy="67" r="3"/><circle cx="89" cy="82" r="3"/></g>
    </g>
    <g fill="currentColor">
      <circle cx="166" cy="112" r="3.5" opacity=".75"/><circle cx="487" cy="66" r="4" opacity=".9"/><circle cx="94" cy="194" r="2.8" opacity=".5"/>
      <circle cx="518" cy="148" r="2.6" opacity=".76"/><circle cx="230" cy="32" r="1.5"/><circle cx="251" cy="189" r="1.6"/>
    </g>
  </svg>;
}
export function WorkspaceHero({title,description,total,favorites,opened}:HeroProps){
  return <section className="studio-hero" aria-label="文献工作台概览">
    <div className="studio-aurora" aria-hidden="true"/>
    <ReadingSpectrum/>
    <div className="studio-hero-copy">
      <div className="studio-hero-label"><BookOpen size={16} strokeWidth={1.8}/><span>科研阅读工作台</span></div>
      <h1 className="studio-title" key={title}>{title}</h1>
      <p>{description}</p>
    </div>
    <dl className="studio-hero-metrics" aria-label="文献库统计">
      {([{key:'library',label:'库内文献',value:total,icon:Library},{key:'favorites',label:'已收藏',value:favorites,icon:Star},{key:'opened',label:'已打开',value:opened,icon:Clock3}]).map(item=>
        <div key={item.key}><dt><item.icon size={14} strokeWidth={1.8}/>{item.label}</dt><dd data-studio-metric={item.key}>{item.value.toLocaleString('zh-CN')}</dd></div>)}
    </dl>
  </section>;
}
export function EmptyLibraryArt(){
  return <svg className="studio-empty-art" viewBox="0 0 300 220" aria-hidden="true" focusable="false">
    <rect x="34" y="26" width="232" height="170" rx="32" fill="currentColor" fillOpacity=".045"/>
    <g fill="none" stroke="currentColor" opacity=".18"><ellipse cx="150" cy="110" rx="136" ry="55" transform="rotate(-20 150 110)"/><ellipse cx="150" cy="110" rx="124" ry="39" transform="rotate(22 150 110)" strokeDasharray="4 7"/></g>
    <g transform="translate(76 39) rotate(-11 75 75)">
      <rect x="11" y="6" width="126" height="156" rx="14" fill="currentColor" fillOpacity=".11" stroke="currentColor" strokeOpacity=".30"/>
      <rect x="0" y="0" width="126" height="156" rx="14" className="studio-paper-face" stroke="currentColor" strokeOpacity=".42" strokeWidth="1.4"/>
      <path d="M18 26h56M18 39h86M18 50h69M18 124h88M18 136h56" fill="none" stroke="currentColor" strokeOpacity=".47" strokeWidth="3" strokeLinecap="round"/>
      <rect x="18" y="63" width="88" height="46" rx="6" fill="currentColor" fillOpacity=".10"/>
      <path d="M26 101l18-18 16 9 19-20 19 11" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      <circle cx="44" cy="83" r="3" fill="currentColor"/><circle cx="79" cy="72" r="3" fill="currentColor"/>
    </g>
    <g transform="translate(191 131)">
      <circle cx="0" cy="0" r="31" className="studio-paper-face" stroke="currentColor" strokeOpacity=".4" strokeWidth="1.5"/>
      <circle cx="0" cy="0" r="25" fill="currentColor" fillOpacity=".12"/>
      <path d="M0-11v22m-11-11h22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    </g>
    <g fill="currentColor"><circle cx="46" cy="70" r="3.5" opacity=".6"/><circle cx="241" cy="52" r="2.4" opacity=".7"/><circle cx="238" cy="169" r="3.2" opacity=".45"/></g>
  </svg>;
}
