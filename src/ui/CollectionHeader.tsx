import React from 'react';
import type {ReactNode} from 'react';
import {collectionSummary} from '../library/collection-summary';
import './collection-detail.css';

export interface CollectionHeaderProps {
 title:string;kind:string;/** Singular noun for accessible labels: "álbum", "playlist", "favoritos". */noun:string;
 subtitle?:string|null;/** null while the catalog has not said how many songs there are (loading or failed): no count is shown. */count:number|null;duration:number|null;downloaded?:number|null;artwork:ReactNode;
 playing:boolean;canPlay:boolean;busy:boolean;onPlay:()=>void;
 shuffle:boolean;canShuffle:boolean;onShuffle:()=>void;download:ReactNode;options:ReactNode;
 /** Play and shuffle cannot work here (a catalog page without local copies): they are left out, not shown disabled. */hidePlayback?:boolean;
 headingId?:string;headingRef?:React.Ref<HTMLHeadingElement>;headingLevel?:2|3;
}
/** One header for albums and playlists: same structure, same actions. */
export function CollectionHeader(props:CollectionHeaderProps){
 const Heading=props.headingLevel===2?'h2':'h3';
 return <div className="collection-header">
  <div className="collection-header__art">{props.artwork}</div>
  <div className="collection-header__info"><p className="collection-header__kind">{props.kind}</p><Heading id={props.headingId} ref={props.headingRef} tabIndex={-1}>{props.title}</Heading>{props.subtitle&&<p className="collection-header__artist">{props.subtitle}</p>}{props.count!==null&&<p className="collection-header__meta">{collectionSummary(props.count,props.duration,props.downloaded??null)}</p>}</div>
  <div className="collection-header__controls">
   <span className="pulso-visually-hidden" role="status">{props.busy?'Preparando audio…':null}</span>
   {!props.hidePlayback&&<button className="collection-play" type="button" aria-label={`${props.playing?'Pausar':'Reproducir'} ${props.noun}`} disabled={!props.canPlay} onClick={props.onPlay}><svg viewBox="0 0 24 24" aria-hidden="true" fill={props.playing?'none':'currentColor'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d={props.playing?'M8 5v14M16 5v14':'m8 4 12 8-12 8Z'}/></svg></button>}
   {!props.hidePlayback&&<button className="collection-shuffle" type="button" aria-label="Reproducción aleatoria" aria-pressed={props.shuffle} disabled={!props.canShuffle} onClick={props.onShuffle}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 5h4c4 0 5 14 10 14h4m-4-4 4 4-4 4M3 19h4c1 0 2-1 3-3m4-8c1-2 2-3 4-3h3m-4-4 4 4-4 4"/></svg></button>}
   {props.download}
   {props.options}
  </div>
 </div>;
}
