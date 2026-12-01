import {artworkPriority} from '../cache/artwork-policy';
import type {ArtworkRead} from '../library/artwork';

export async function resolveWindowArtwork(readLocal:()=>Promise<ArtworkRead>,readOfficial:()=>Promise<Blob|undefined>,signal:AbortSignal):Promise<Blob|'hidden'|null>{
 const local=await readLocal(),priority=artworkPriority(local);
 if(signal.aborted)return null;
 if(priority==='hidden')return 'hidden';
 if(priority==='local'&&local.state==='ready')return local.blob;
 let official:Blob|undefined;try{official=await readOfficial();}catch{/* A cache read failure still permits local embedded artwork. */}
 if(signal.aborted)return null;
 const latest=await readLocal(),latestPriority=artworkPriority(latest);
 if(signal.aborted)return null;
 if(latestPriority==='hidden')return 'hidden';
 if(latestPriority==='local'&&latest.state==='ready')return latest.blob;
 return official??(latest.state==='ready'?latest.blob:null);
}

/** Bounded ownership of object URLs for the current queue neighbourhood. */
export class MediaSessionArtworkWindow {
 private generation=0;
 private entries=new Map<string,{blob:Blob;image:MediaImage}|{hidden:true}>();
 private desired=new Set<string>();
 get(id:string){return this.entries.get(id);}
 fallback(id:string,blob:Blob){
  const existing=this.entries.get(id);if(existing)return existing;
  if(!this.desired.has(id))this.generation++;
  while(this.entries.size>=3){const oldest=this.entries.keys().next().value as string,entry=this.entries.get(oldest)!;if('image' in entry)URL.revokeObjectURL(entry.image.src);this.entries.delete(oldest);}
  const entry={blob,image:{src:URL.createObjectURL(blob),type:blob.type}};this.entries.set(id,entry);return entry;
 }
 clear(){this.generation++;this.desired.clear();for(const entry of this.entries.values())if('image' in entry)URL.revokeObjectURL(entry.image.src);this.entries.clear();}
 async retain(ids:readonly string[],resolver:(id:string)=>Promise<Blob|'hidden'|null>,onReady?:()=>void){
  const generation=++this.generation,keep=new Set([...new Set(ids)].slice(0,3));this.desired=keep;
  for(const [id,entry] of this.entries)if(!keep.has(id)){if('image' in entry)URL.revokeObjectURL(entry.image.src);this.entries.delete(id);}
  await Promise.all([...keep].map(async id=>{
   try{
    const blob=await resolver(id);if(generation!==this.generation)return;
    const old=this.entries.get(id);if(!blob){if(old){if('image' in old)URL.revokeObjectURL(old.image.src);this.entries.delete(id);onReady?.();}return;}
    if(blob==='hidden'){if(old&&'hidden' in old)return;this.entries.set(id,{hidden:true});onReady?.();if(old&&'image' in old)URL.revokeObjectURL(old.image.src);return;}
    if(old&&'blob' in old&&old.blob===blob)return;
    const image={src:URL.createObjectURL(blob),type:blob.type};this.entries.set(id,{blob,image});
    onReady?.();if(old&&'image' in old)URL.revokeObjectURL(old.image.src);
   }catch{/* Optional artwork. */}
  }));
 }
}

/** Resolve the first synchronous metadata write without bypassing an explicit hide. */
export function mediaSessionImages(window:MediaSessionArtworkWindow,id:string,current:MediaImage|undefined,readCached:()=>Blob|undefined):MediaImage[]{
 let entry=window.get(id);if(entry&&'hidden' in entry)return [];
 let image=entry?.image??current;
 if(!entry&&!image){const blob=readCached();if(blob){entry=window.fallback(id,blob);if('image' in entry)image=entry.image;}}
 return image?[image]:[];
}
