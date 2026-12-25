const segmenter=new Intl.Segmenter('en',{granularity:'sentence'});
// Retain every code unit and keep common academic abbreviations with the next phrase.
export function cuts(text){
  const ends=[];
  for(const part of segmenter.segment(text)){
    const end=part.index+part.segment.length;
    if(end<text.length&&/\b(?:figs?|eqs?|refs?|dr|prof|mr|mrs|vs|e\.g|i\.e|et al)\.\s*$/i.test(part.segment))continue;
    ends.push(end);
  }
  return ends;
}
export function pairedCuts(a,b){
  const source=cuts(a),translation=cuts(b);
  if(!source.length||source.length!==translation.length)return null;
  return {source,translation};
}
