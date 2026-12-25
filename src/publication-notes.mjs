/** Publication notes are kept in the DOM for find/copy and native accessibility.
 * Only an explicit target (search hit, exact saved position, deliberate jump)
 * may reveal a closed group. Never use a broad "open all notes" operation.
 */
export function foldedPublicationRegion(element){
  const group=element?.closest?.('details[data-publication-notes]');
  return group&&!group.open?group:null;
}
export function revealPublicationTarget(element){
  const group=foldedPublicationRegion(element);
  if(!group)return false;
  group.open=true;
  return true;
}
export function visibleReadingElements(elements){
  return Array.from(elements).filter(el=>!foldedPublicationRegion(el));
}
