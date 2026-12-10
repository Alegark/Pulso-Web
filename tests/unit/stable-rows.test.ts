import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reuseRows,reuseMap,reuseSet,reuseValue,sameForGrouping,stableList} from '../../src/library/stable-rows';
const row=(i:number,extra:object={})=>({id:`t${i}`,title:`Pista ${i}`,favorite:false,revision:1,catalogRelease:{id:i,names:['a','b']},...extra});
test('refresh reuses unchanged rows and returns the same array when nothing changed',()=>{
 const before=Array.from({length:1000},(_,i)=>row(i));
 const clone=JSON.parse(JSON.stringify(before)) as typeof before;
 assert.equal(reuseRows(before,clone),before);
 const edited=JSON.parse(JSON.stringify(before)) as typeof before;edited[5]={...edited[5],favorite:true,revision:2};
 const result=reuseRows(before,edited);
 assert.notEqual(result,before);assert.equal(result[4],before[4]);assert.equal(result[5],edited[5]);assert.equal(result[6],before[6]);
 assert.notEqual(reuseRows(before,clone.slice(1)),before);
});
test('maps and sets keep identity when equal',()=>{
 const map=new Map([['a',{generation:'g',state:'available'}]]);
 assert.equal(reuseMap(map,new Map([['a',{generation:'g',state:'available'}]])),map);
 const changed=new Map([['a',{generation:'g',state:'missing'}]]);assert.equal(reuseMap(map,changed),changed);
 const set=new Set(['a','b']);assert.equal(reuseSet(set,new Set(['b','a'])),set);
 const other=new Set(['a']);assert.equal(reuseSet(set,other),other);
});
test('a favorite toggle keeps grouping inputs stable; a title edit does not',()=>{
 const base=[row(1),row(2)];
 const toggled=[row(1),row(2,{favorite:true,revision:2})];
 assert.equal(stableList(base,toggled,sameForGrouping),base);
 const renamed=[row(1),row(2,{title:'Otra',revision:2})];
 assert.equal(stableList(base,renamed,sameForGrouping),renamed);
});
test('equal maps and plain values keep identity across refreshes',()=>{
 const aliases=new Map([['a',{title:'x',ids:[1,2]}]]);
 assert.equal(reuseValue(aliases,new Map([['a',{title:'x',ids:[1,2]}]])),aliases);
 const changed=new Map([['a',{title:'y',ids:[1,2]}]]);assert.equal(reuseValue(aliases,changed),changed);
 const albums=[{id:1,tracks:[{t:1}]}];assert.equal(reuseValue(albums,[{id:1,tracks:[{t:1}]}]),albums);
 assert.equal(reuseValue(null,null),null);
});
