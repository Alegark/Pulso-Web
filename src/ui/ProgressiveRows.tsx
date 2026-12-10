import React from 'react';
import {PROGRESSIVE_ROW_CHUNK,PROGRESSIVE_ROW_STEP,progressiveLimit} from '../library/progressive-rows';

/**
 * A changed scope restarts at the first 60 rows synchronously, so a new filter never inherits a long
 * list. Each 60-row step fills in 15 rows per frame to keep every task short.
 */
export function useProgressiveRows(total:number,scope:string){
 const [state,setState]=React.useState({scope,target:PROGRESSIVE_ROW_STEP,shown:PROGRESSIVE_ROW_CHUNK});
 const current=state.scope===scope?state:{scope,target:PROGRESSIVE_ROW_STEP,shown:PROGRESSIVE_ROW_CHUNK};
 const target=progressiveLimit(total,current.target),limit=Math.min(target,Math.max(current.shown,0));
 React.useEffect(()=>{
  if(limit>=target)return;
  let frame=0,timer=0;
  const advance=()=>{cancelAnimationFrame(frame);clearTimeout(timer);setState(old=>{const base=old.scope===scope?old:{scope,target:PROGRESSIVE_ROW_STEP,shown:PROGRESSIVE_ROW_CHUNK};return {...base,shown:Math.min(base.target,base.shown+PROGRESSIVE_ROW_CHUNK)};});};
  frame=requestAnimationFrame(advance);timer=window.setTimeout(advance,120);
  return()=>{cancelAnimationFrame(frame);clearTimeout(timer);};
 },[limit,target,scope]);
 const grow=React.useCallback(()=>setState(old=>{const base=old.scope===scope?old:{scope,target:PROGRESSIVE_ROW_STEP,shown:PROGRESSIVE_ROW_CHUNK};return base.shown<base.target?base:{...base,target:base.target+PROGRESSIVE_ROW_STEP};}),[scope]);
 /** Makes sure the row at `count - 1` exists now (focus follows a moved or removed row). */
 const reveal=React.useCallback((count:number)=>setState(old=>{const base=old.scope===scope?old:{scope,target:PROGRESSIVE_ROW_STEP,shown:PROGRESSIVE_ROW_CHUNK};const target=Math.max(base.target,Math.ceil(count/PROGRESSIVE_ROW_STEP)*PROGRESSIVE_ROW_STEP);return {scope,target,shown:Math.max(base.shown,count)};}),[scope]);
 return {limit,total,hasMore:limit<total,filling:limit<target,grow,reveal};
}
export type ProgressiveRows=ReturnType<typeof useProgressiveRows>;

/** Invisible marker after the last rendered row; reaching it asks for the next 60 rows. */
export function RowsSentinel({rows}:{rows:ProgressiveRows}){
 const node=React.useRef<HTMLDivElement>(null);
 const {limit,hasMore,filling,grow}=rows;
 React.useEffect(()=>{
  const target=node.current;
  // While a step is still filling in, the marker is not at the end of the list yet.
  if(!hasMore||filling||!target)return;
  if(typeof IntersectionObserver==='undefined'){grow();return;}
  // Re-observing after each growth re-reports a marker that is still near the viewport.
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))grow();},{rootMargin:'800px 0px'});
  observer.observe(target);
  return()=>observer.disconnect();
 },[limit,hasMore,filling,grow]);
 return hasMore?<div ref={node} className="rows-sentinel" aria-hidden="true"/>:null;
}

/** Lets the owner of a list read how many rows exist and ask for more (focus follows a moved row). */
export interface RowsController{limit:number;reveal(count:number):void}
/** Rows already committed keep their elements: only a segment that is new renders when the list grows. */
const RowSegment=React.memo(function RowSegment({start,end,render}:{start:number;end:number;render:(start:number,end:number)=>React.ReactNode}){return <>{render(start,end)}</>;});
/** The ordered list of rows; only this component re-renders while rows are added. */
export function ProgressiveList({total,scope,controller,children}:{total:number;scope:string;controller:React.RefObject<RowsController|null>;children:(start:number,end:number)=>React.ReactNode}){
 const rows=useProgressiveRows(total,scope);
 controller.current={limit:rows.limit,reveal:rows.reveal};
 const segments:React.ReactNode[]=[];
 for(let start=0;start<rows.limit;start+=PROGRESSIVE_ROW_CHUNK)segments.push(<RowSegment key={start} start={start} end={Math.min(rows.limit,start+PROGRESSIVE_ROW_CHUNK)} render={children}/>);
 return <><ol className="tracks">{segments}</ol><RowsSentinel rows={rows}/></>;
}
