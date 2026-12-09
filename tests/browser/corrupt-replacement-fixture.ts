import {readRecord,writeRecord} from '../../src/storage/database';
import {verifiedAsset,type LocalAsset,type Track} from '../../src/library/library';

// A distinct synthetic file keeps the corrupt published generation isolated.
export async function checkCorruptReplacement(file:File,load:(file:File)=>Promise<{track:Track}>):Promise<void>{
 const initial=await load(file),old=await readRecord<LocalAsset>('assets',initial.track.assetId);
 if(!old||old.backend!=='idb')throw Error('fixture asset must be IDB');
 const key=[old.storageKey,0],chunk=await readRecord<Uint8Array>('chunks',key);
 if(!chunk)throw Error('missing fixture chunk');
 const corrupt=chunk.slice();corrupt[0]^=255;await writeRecord('chunks',key,corrupt);
 if(await verifiedAsset(old.id,true))throw Error('corrupt asset accepted');
 const replacement=await load(file),preserved=await readRecord<Uint8Array>('chunks',key),manifest=await readRecord<LocalAsset>('assets',old.id);
 if(replacement.track.assetId===old.id||!await verifiedAsset(replacement.track.assetId,true))throw Error('replacement identity or integrity');
 if(!preserved||preserved.length!==corrupt.length||!preserved.every((b,i)=>b===corrupt[i])||JSON.stringify(manifest)!==JSON.stringify(old))throw Error('corrupt generation changed');
}
