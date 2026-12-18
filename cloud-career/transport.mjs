import { Upload } from 'tus-js-client';
export class SyncConflict extends Error {}
export class CloudRequestError extends Error {
 constructor(step,error){
  super('Bulut kayıt işlemi tamamlanamadı.');
  const raw=String(error?.code??error?.statusCode??error?.status??'');
  this.label=step+(/^[a-z0-9_]{2,36}$/i.test(raw)?': '+raw:'');
 }
}
const LIMIT=50_000_000, CHUNK=6*1024*1024, BUCKET='football-careers';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
async function checksum(blob){
  const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
}
export function careerTransport(api,userId,endpoint,key){
 if(!uuid.test(userId))throw new Error('Geçersiz bulut hesabı.');
 const directory=api.storage.from(BUCKET);
 const path=revision=>userId+'/'+revision+'.gz';
 async function current(){
  const {data,error}=await api.from('football_career_head').select('revision,checksum').eq('user_id',userId).maybeSingle();
  if(error)throw new CloudRequestError('kayıt sorgusu',error);
  return data;
 }
 async function upload(blob,objectName){
  if(blob.size<=CHUNK){
   // The SDK wraps Blob uploads in FormData and then uses the Blob's MIME,
   // ignoring contentType. Raw bytes use the bucket's allowed octet-stream.
   const body=await blob.arrayBuffer();
   const {error}=await directory.upload(objectName,body,{contentType:'application/octet-stream',cacheControl:'0',upsert:false});
   if(error)throw new CloudRequestError('dosya gönderimi',error);
   return;
  }
  const {data,error}=await api.auth.getSession();
  if(error||!data?.session)throw new Error('Bulut oturumu açık değil.');
  const url=new URL(endpoint);
  url.hostname=url.hostname.replace(/\.supabase\.co$/i,'.storage.supabase.co');
  url.pathname='/storage/v1/upload/resumable';
  const input=typeof XMLHttpRequest==="undefined" && typeof Buffer!=="undefined"?Buffer.from(await blob.arrayBuffer()):blob;
  await new Promise((resolve,reject)=>{
   const task=new Upload(input,{
    endpoint:url.href,chunkSize:CHUNK,retryDelays:[0,1000,3000,5000],
    headers:{authorization:'Bearer '+data.session.access_token,apikey:key},
    storeFingerprintForResuming:false,
    metadata:{bucketName:BUCKET,objectName,contentType:'application/octet-stream',cacheControl:'0'},
    onError:error=>reject(new CloudRequestError('büyük dosya gönderimi',{status:error?.originalResponse?.getStatus?.()})),onSuccess:resolve,
   });
   task.start();
  });
 }
 let pending;
 return {
  async latest(){return (await current())?.revision??null;},
  async pull(){
   for(let retry=0;retry<2;retry++){
    const head=await current();
    if(!head)return null;
    if(!uuid.test(head.revision))throw new Error('Bulut kayıt sürümü geçersiz.');
    const {data:blob,error}=await directory.download(path(head.revision));
    if(error){if(retry===0&&(await current())?.revision!==head.revision)continue;throw new CloudRequestError('dosya açma',error);}
    if(!blob?.size||blob.size>LIMIT||await checksum(blob)!==head.checksum)
      throw new Error('Bulut kaydı doğrulanamadı. Cihazdaki kariyer korunuyor.');
    return {blob,version:head.revision};
   }
   throw new Error('Bulut kaydı değişiyor. Biraz sonra tekrar dene.');
  },
  async push(blob,expected){
   if(!blob?.size||blob.size>LIMIT)throw new Error('Kayıt bulut dosya sınırını aştı. Bu cihazdaki kayıt korunuyor.');
   const hash=await checksum(blob);
   // Retry an uploaded object if the response to the previous commit was lost.
   // Never reuse an object for different bytes or a different expected cloud head.
   if(!pending||pending.hash!==hash||pending.expected!==expected){
    // Confirm an earlier pending commit before publishing descendants of those local bytes.
    if(pending){
     const old=pending;
     const confirmed=await current();
     if(confirmed?.revision===old.revision)
      throw new SyncConflict('Bulut önceki kaydı aldı; güvenli eşitleme için seçim gerekiyor.');
     pending=undefined;
     await directory.remove([path(old.revision)]).catch(()=>{});
    }
    const revision=crypto.randomUUID();
    await upload(blob,path(revision));
    pending={revision,hash,expected};
   }
   const revision=pending.revision;
   const {data,error}=await api.rpc('commit_football_career',{p_expected:expected,p_revision:revision,p_checksum:hash});
   if(error)throw new CloudRequestError('kayıt onayı',error);
   pending=undefined;
   if(!data?.ok){
    await directory.remove([path(revision)]).catch(()=>{});
    throw new SyncConflict('Bulutta bir başka kayıt var.');
   }
   if(uuid.test(data.prune??''))await directory.remove([path(data.prune)]).catch(()=>{});
   return revision;
  },
 };
}
