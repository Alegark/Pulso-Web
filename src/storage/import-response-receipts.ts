const empty:ReadonlySet<string>=new Set();

export class ImportResponseReceipts {
 private readonly accounts=new Map<string|null,Set<string>>();

 pending(accountId:string|null):ReadonlySet<string>{
  return this.accounts.get(accountId)??empty;
 }
 mark(accountId:string|null,operationId:string){
  let pending=this.accounts.get(accountId);
  if(!pending){pending=new Set();this.accounts.set(accountId,pending);}
  pending.add(operationId);
 }
 confirm(accountId:string|null,operationId:string){
  const pending=this.accounts.get(accountId);
  if(pending?.delete(operationId)&&pending.size===0)this.accounts.delete(accountId);
 }
}
