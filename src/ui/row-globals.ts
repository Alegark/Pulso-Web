import React from 'react';
import type {Playlist} from '../library/library';

/**
 * Flags that are true or false for the whole list at once (a song is saving, copies are being removed).
 * Rows do not receive them as props, so a change never re-renders every mounted row: only the parts
 * that show them (an open menu, the play button) subscribe.
 */
export interface RowGlobals{canOrganize:boolean;canQueue:boolean;canAppend:boolean;playDisabled:boolean;playlists:readonly Playlist[]}
let value:RowGlobals={canOrganize:false,canQueue:false,canAppend:false,playDisabled:false,playlists:[]};
let published:RowGlobals=value;
const listeners=new Set<()=>void>();
/** Called while the owner renders: later children already read the new value. */
export function setRowGlobals(next:RowGlobals){
 if(next.canOrganize!==value.canOrganize||next.canQueue!==value.canQueue||next.canAppend!==value.canAppend||next.playDisabled!==value.playDisabled||next.playlists!==value.playlists)value=next;
}
/** Called after commit: wakes the subscribers whose snapshot changed. */
export function notifyRowGlobals(){
 if(published===value)return;
 published=value;
 for(const listener of [...listeners])listener();
}
const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
const snapshot=()=>value;
export const useRowGlobals=()=>React.useSyncExternalStore(subscribe,snapshot,snapshot);
