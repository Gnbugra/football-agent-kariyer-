import {SyncConflict} from './transport.mjs';

export class CareerCloudSession {
 #busy=false;
 // Store only the committed mapping, not a local clock treated as a cloud version.
 // local.read() yields {revision, blob}. local.replace(blob, expected) validates,
 // writes atomically and returns the new revision or null on concurrent local edits.
 constructor(transport, local, binding=null) {
  this.transport=transport;
  this.local=local;
  this.binding=binding;
 }
 async #one(fn) {
  if(this.#busy)return {state:'busy'};
  this.#busy=true;
  try{return await fn();}finally{this.#busy=false;}
 }
 async initialize() {
  return this.#one(async()=>{
   if(this.binding)throw new Error('Bu tarayıcı zaten bir kariyere bağlı.');
   const local=await this.local.read();
   const etag=await this.transport.push(local.blob,null);
   this.binding={etag,localRevision:local.revision,lineage:local.lineage};
   return {state:'uploaded',binding:this.binding};
  });
 }
 // Called only after an explicit "use cloud career" choice when pairing or resolving a conflict.
 async acceptCloud() {
  return this.#one(async()=>{
   const before=await this.local.read(false);
   const remote=await this.transport.pull();
   if(!remote)throw new Error('Bulutta bir kariyer bulunamadı.');
   const revision=await this.local.replace(remote.blob,before.revision);
   if(revision==null)return {state:'conflict'};
   this.binding={etag:remote.version,localRevision:revision,lineage:(await this.local.read(false)).lineage};
   return {state:'downloaded',binding:this.binding};
  });
 }
 async keepLocal(expected) {
  return this.#one(async()=>{
   if(!expected)throw new Error('Bulut sürümü doğrulanamadı.');
   const local=await this.local.read();
   const etag=await this.transport.push(local.blob,expected);
   this.binding={etag,localRevision:local.revision,lineage:local.lineage};
   return {state:'uploaded',binding:this.binding};
  });
 }
 async synchronize() {
  return this.#one(async()=>{
   const checked=this.binding;
   if(!checked)return {state:'not-linked'};
   const local=await this.local.read(false);
   const latest=await this.transport.latest();
   if(latest==null)return {state:'missing-remote'};
   const dirty=local.revision!==checked.localRevision;
   if(checked.lineage!=null && checked.lineage!==local.lineage)return {state:'conflict',remoteRevision:latest};
   if(latest!==checked.etag){
    if(dirty)return {state:'conflict',remoteRevision:latest};
    const remote=await this.transport.pull();
    if(!remote)return {state:'missing-remote'};
    const revision=await this.local.replace(remote.blob,local.revision);
    if(revision==null)return {state:'conflict'};
    this.binding={etag:remote.version,localRevision:revision,lineage:(await this.local.read(false)).lineage};
    return {state:'downloaded',binding:this.binding};
   }
   if(!dirty)return {state:'up-to-date'};
   try{
    const snapshot=await this.local.read(true);
    if(checked.lineage!=null && checked.lineage!==snapshot.lineage)return {state:'conflict',remoteRevision:latest};
    const etag=await this.transport.push(snapshot.blob,checked.etag);
    this.binding={etag,localRevision:snapshot.revision,lineage:snapshot.lineage};
    return {state:'uploaded',binding:this.binding};
   }catch(error){
    if(error instanceof SyncConflict)return {state:'conflict',remoteRevision:await this.transport.latest()};
    throw error; // Local revision stays dirty and can be retried on reconnect.
   }
  });
 }
}
