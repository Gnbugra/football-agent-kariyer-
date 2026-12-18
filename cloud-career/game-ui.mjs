import { createClient } from '@supabase/supabase-js';
import { careerTransport,SyncConflict,CloudRequestError } from './transport.mjs';
import { CareerCloudSession } from './session.mjs';

const settingsKey='football-agent-supabase-link-v1';
const messages={
 uploaded:'Kariyer buluta kaydedildi.',downloaded:'Buluttaki kayıt açıldı.',
 conflict:'Kayıtlar farklı. Bir seçim yapana kadar hiçbir kaydın üzerine yazılmayacak.',
 'missing-remote':'Bulutta kayıt yok. Bu cihazdaki kayıt korunuyor.',busy:'İşlem devam ediyor.', 'up-to-date':'Kariyer güncel.',
};
export function installCareerCloud(endpoint,key,root,local){
 if(!endpoint||!root||!key)return null;
 const api=createClient(endpoint,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'football-agent-cloud-auth-v1'}});
 const badge=document.createElement('small');
 badge.id='cloud-career-summary';badge.hidden=true;badge.setAttribute('role','status');
 document.querySelector('.topbar')?.after(badge);
 let user=null,session=null,busy=false,timer,conflict=null,remoteVersion=null,notice='',loggedInHere=false;
 function binding(){
  try {const saved=JSON.parse(localStorage.getItem(settingsKey));return saved?.userId===user?.id?saved.binding:null;}catch{return null;}
 }
 function persist(value){
  localStorage.setItem(settingsKey,JSON.stringify({userId:user.id,binding:value}));
 }
 function status(msg){
  notice=msg;
  const area=root.querySelector('[data-cloud-status]');
  if(area)area.textContent=msg;
  badge.hidden=!session?.binding || !msg;
  badge.textContent=badge.hidden?'':'☁ '+msg;
 }
 function controls(){
  root.innerHTML=`<h3>Bulut kayıt</h3>
   ${session?.binding?`<p>Bu cihaz bağlı. Normal oyun kayıtları otomatik eşitlenir.</p>
    <button type="button" data-cloud="sync">Eşitlemeyi kontrol et</button>
    ${conflict?`<button type="button" data-cloud="accept">Buluttaki kariyeri kullan</button>
      ${conflict.version?'<button type="button" data-cloud="keep">Bu cihazdaki kariyeri kullan</button>':''}`:''}
    <button type="button" data-cloud="detach">Bu cihazda çıkış yap</button>`:
    user?`<p>Bulut eşitlemesi henüz bu cihaza bağlanmadı.</p>
    ${remoteVersion?'<button type="button" data-cloud="accept">Buluttaki kariyeri aç</button>':
    '<button type="button" data-cloud="first">Bu kariyeri buluta bağla</button><button type="button" data-cloud="check">Bulut kaydını kontrol et</button>'}
    <button type="button" data-cloud="detach">Çıkış yap</button>`:
    `<form data-cloud-login>
      <label>E-posta <input type="email" name="email" autocomplete="username" required></label>
      <label>Oyun parolası <input type="password" name="password" autocomplete="current-password" required></label>
      <button type="submit">Giriş yap</button>
    </form>`}
    <p role="status" data-cloud-status></p>`;
  status(notice);
  root.querySelectorAll('button').forEach(button=>button.disabled=busy);
 }
 async function start(authUser){
  user=authUser;
  const state=binding();
  session=new CareerCloudSession(careerTransport(api,user.id,endpoint,key),local,state);
  if(!state){
    remoteVersion=await session.transport.latest();
    status(remoteVersion?'Bulutta kariyer var. Açmak için onayla.':'Bu hesapta henüz bulut kariyeri yok.');
  }
 }
 async function run(action, credentials){
  if(busy)return;
  busy=true;
  root.querySelectorAll('button').forEach(button=>button.disabled=true);
  try{
   if(action==='login'){
    const {data,error}=await api.auth.signInWithPassword(credentials);
    if(error||!data?.user)throw new Error('Giriş olmadı. Oyun e-postanı ve parolanı kontrol et.');
    loggedInHere=true;await start(data.user);return;
   }
   if(action==='detach'){
    await api.auth.signOut({scope:'local'});
    localStorage.removeItem(settingsKey);clearTimeout(timer);
    user=null;session=null;conflict=null;remoteVersion=null;loggedInHere=false;
    status('Çıkış yapıldı. Bu cihazdaki kayıt silinmedi.');
    return;
   }
   if(!session)return;
   if(navigator.onLine===false){
    status('İnternet yok. Kayıt bu cihazda; bağlantı gelince eşitlenecek.');
    return;
   }
   if(action==='check'){remoteVersion=await session.transport.latest();status(remoteVersion?'Bulut kariyeri bulundu.':'Bu hesapta henüz bulut kariyeri yok.');return;}
   // A second tab may have linked a different career. Never overwrite its decision.
   if(session.binding && (binding()?.etag!==session.binding.etag || binding()?.localRevision!==session.binding.localRevision)){
    status('Eşitleme başka sekmede değişti. Bu sekmeyi yenilemeden buluta yazılmayacak.');
    return;
   }
   const done=action==='first'?await session.initialize():
     action==='accept'?await session.acceptCloud():
     action==='keep'?await session.keepLocal(conflict?.version):await session.synchronize();
   if(done.binding)persist(done.binding);
   conflict=done.state==='conflict'?{version:done.remoteRevision||null}:null;
   status(messages[done.state]??'');
  }catch(error){
   if(error instanceof SyncConflict){
    try{remoteVersion=await session?.transport.latest();}catch{}
    if(session?.binding)conflict={version:remoteVersion||null};
    status('Bulut kaydı değişti. Hiçbir kaydın üzerine yazılmadı.');
   }else if(error instanceof CloudRequestError){
    status('Bulut işlemi tamamlanamadı ('+error.label+'). Kayıt bu cihazda korunuyor.');
   }else if(error?.message?.startsWith('Giriş olmadı')|| error?.message?.includes('korunuyor')){
    status(error.message);
   }else{
    status('Şu an buluta ulaşılamıyor. Kayıt bu cihazda korunuyor.');
   }
  }finally{busy=false;controls();}
 }
 function schedule(delay=1250){
  clearTimeout(timer);
  timer=setTimeout(()=>{if(!busy&&session?.binding)void run('sync');},delay);
 }
 root.hidden=false;controls();
 root.addEventListener('submit',event=>{
  if(!event.target.matches('[data-cloud-login]'))return;
  event.preventDefault();
  const data=new FormData(event.target);
  const credentials={email:String(data.get('email')).trim(),password:String(data.get('password'))};
  event.target.reset();
  void run('login',credentials).then(()=>{if(session?.binding)schedule(0)});
 });
 root.addEventListener('click',event=>{
  const action=event.target.closest('button[data-cloud]')?.dataset.cloud;
  if(!action||busy)return;
  if(action==='accept'&&!confirm('Bulut kariyeri bu cihazdaki aktif kariyerin yerine açılsın mı?'))return;
  if(action==='first'&&!confirm('Bu kariyer Supabase’e kopyalansın ve bu hesabın otomatik bulut kaydı açılsın mı?'))return;
  if(action==='keep'&&!confirm('Bu cihazdaki kariyer bulutta güncel kayıt olsun mu? Önceki bulut kaydı yedek olarak kalır.'))return;
  void run(action);
 });
 addEventListener('storage',event=>{
  if(event.key==='football-agent-cloud-auth-v1'&&!event.newValue&&user){
   user=null;session=null;conflict=null;clearTimeout(timer);controls();status('Diğer sekmede çıkış yapıldı.');
  }
 });
 addEventListener('focus',()=>{if(!root.contains(document.activeElement))schedule(0);});
 addEventListener('online',()=>schedule(0));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(0);});
 setInterval(()=>{if(session?.binding&&!document.hidden&&!root.contains(document.activeElement))schedule(0);},20000);
 // getSession is not authorization: every remote request uses server-verified JWT and RLS.
 void api.auth.getSession().then(async({data})=>{
  if(loggedInHere||busy||!data?.session?.user)return;
  busy=true;controls();
  try{await start(data.session.user);}catch(error){status(error instanceof CloudRequestError?'Bulut kaydı kontrol edilemedi ('+error.label+').':'Bulut kaydı şu anda kontrol edilemedi.');}
  finally{busy=false;controls();if(session?.binding)schedule(0);}
 }).catch(()=>{});
 return {afterLocalSave:()=>{if(session?.binding){
  if(!conflict)status(navigator.onLine===false?'İnternet yok. Kayıt bu cihazda.':'Cihaza kaydedildi. Bulut eşitlemesi bekleniyor.');
  schedule();
 }}};
}
