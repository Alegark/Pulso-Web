const musicIdentityText=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function botDurationToleranceSeconds(expectedDurationSeconds:number,alias=false):number {
 return alias
  ?Math.min(5,Math.max(1,Math.floor(expectedDurationSeconds*0.1)))
  :Math.min(15,Math.max(5,Math.floor(expectedDurationSeconds*0.2)));
}
const albumVersion=/\s+\(album version\)$/iu;
const validDuration=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=86400;
const fullText=(s:string)=>s.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('es');
const validAlbum=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
const remasterMarker=String.raw`(?:(?:19|20)\d{2}\s+)?remaster(?:ed)?(?:\s+(?:19|20)\d{2})?`;
const pureRemasterSuffix=new RegExp(String.raw`(?:\s*\(${remasterMarker}\)|\s*\[${remasterMarker}\]|\s+[–—−-]\s+${remasterMarker})\s*$`,'iu');
export function stripPureRemasterSuffix(title:string):string {
 return title.replace(pureRemasterSuffix,'');
}

export function isPureRemasterAlias(actual:string,expected:string):boolean {
 if(musicIdentityText(actual)===musicIdentityText(expected))return false;
 const base=musicIdentityText(stripPureRemasterSuffix(actual));
 return !!base&&base===musicIdentityText(stripPureRemasterSuffix(expected));
}

/** Equality retains existing title normalization. A remaster alias needs a known catalogue duration. */
export function recordingTitleCandidate(actual:string,expected:string,expectedAlbum:string|null|undefined,expectedDuration:number|null|undefined):boolean {
 if(!actual.trim()||!expected.trim())return false;
 if(musicIdentityText(actual)===musicIdentityText(expected))return true;
 if(isPureRemasterAlias(actual,expected))return validDuration(expectedDuration);
 if(!validAlbum(expectedAlbum)||!validDuration(expectedDuration))return false;
 const left=albumVersion.test(actual),right=albumVersion.test(expected);if(left===right)return false;
 const baseLeft=left?actual.replace(albumVersion,''):actual,baseRight=right?expected.replace(albumVersion,''):expected;
 return !!musicIdentityText(baseLeft)&&musicIdentityText(baseLeft)===musicIdentityText(baseRight);
}
export function recordingTitlesEquivalent(actual:string,expected:string,context:{actualAlbum:string|null|undefined;expectedAlbum:string|null|undefined;actualDurationSeconds:number|null|undefined;expectedDurationSeconds:number|null|undefined}):boolean {
 if(!actual.trim()||!expected.trim())return false;
 if(musicIdentityText(actual)===musicIdentityText(expected))return true;
 if(isPureRemasterAlias(actual,expected)){
  return validDuration(context.actualDurationSeconds)&&validDuration(context.expectedDurationSeconds)&&
   Math.abs(context.actualDurationSeconds-context.expectedDurationSeconds)<=botDurationToleranceSeconds(context.expectedDurationSeconds);
 }
 return recordingTitleCandidate(actual,expected,context.expectedAlbum,context.expectedDurationSeconds)&&validAlbum(context.actualAlbum)&&validAlbum(context.expectedAlbum)&&fullText(context.actualAlbum)===fullText(context.expectedAlbum)&&validDuration(context.actualDurationSeconds)&&validDuration(context.expectedDurationSeconds)&&Math.abs(context.actualDurationSeconds-context.expectedDurationSeconds)<=botDurationToleranceSeconds(context.expectedDurationSeconds,true);
}

function extractCollaboratorCredit(title:string):[string,string] {
 const edition=title.match(albumVersion)?.[0]??'';
 const match=title.replace(albumVersion,'').match(/^(.*?)\s*(?:\((?:feat\.?|ft\.?|featuring)\s+([^()]*)\)|\[(?:feat\.?|ft\.?|featuring)\s+([^\[\]]*)\]|\s+(?:feat\.?|ft\.?|featuring)\s+(.+))\s*$/iu);
 return match?[match[1].trim()+edition,match[2]??match[3]??match[4]]:[title,''];
}

export function isRemasterAliasWithCollaborators(actual:string,expected:string):boolean {
 const [left]=extractCollaboratorCredit(actual),[right]=extractCollaboratorCredit(expected);
 return isPureRemasterAlias(left,right);
}

/** Compare version markers independently of the placement of verified credits. */
export function isAlbumVersionAlias(actual:string,expected:string):boolean {
 const [left]=extractCollaboratorCredit(actual),[right]=extractCollaboratorCredit(expected);
 return albumVersion.test(left)!==albumVersion.test(right)&&
  !!musicIdentityText(left.replace(albumVersion,''))&&
  musicIdentityText(left.replace(albumVersion,''))===musicIdentityText(right.replace(albumVersion,''));
}

export function recordingTitleEvidenceMatches(actual:string,expected:string,album:string|null|undefined,duration:number|null|undefined):boolean {
 return recordingTitleCandidate(actual,expected,album,duration)||
  validAlbum(album)&&validDuration(duration)&&isAlbumVersionAlias(actual,expected);
}

/** Match only pure collaborator credits; preserve every recording-version word. */
export function collaboratorRecordingMatch(actualTitle:string,actualArtist:string,expectedTitle:string,expectedArtist:string,album:string|null|undefined,duration:number|null|undefined):boolean {
 const [left,lc]=extractCollaboratorCredit(actualTitle),[right,rc]=extractCollaboratorCredit(expectedTitle);
 if(!lc&&!rc||!recordingTitleCandidate(left,right,album,duration))return false;
 const credits=(artist:string,extra:string)=>[artist,extra].flatMap(value=>value.split(/\s*(?:,|&|\band\b)\s*/iu)).map(musicIdentityText).filter(Boolean);
 const a=credits(actualArtist,lc),b=credits(expectedArtist,rc);
 if(!a.length||!b.length||a[0]!==b[0])return false;
 const aa=new Set(a),bb=new Set(b);
 return aa.size===bb.size&&[...aa].every(value=>bb.has(value));
}
